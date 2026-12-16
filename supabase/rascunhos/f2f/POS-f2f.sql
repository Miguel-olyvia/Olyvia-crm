-- =============================================================================
-- POS-f2f.sql — verificação de 20270163500000 (sistemas de manutenção). Só base RH, via rhq.ps1.
-- =============================================================================
-- Corre dentro de BEGIN … ROLLBACK: não escreve nada. Simula os perfis como POS-f2c (o papel da Catarina na BMGest muda
-- TEMPORARIAMENTE: comercial_bmg → gestor_fm), usa o administrador de sistema mais antigo como Direção e a conta Mudelar
-- 38519017…. Leads [DEMO] LD-2026-0008 (Orçamento, 7 pisos, residencial) e LD-2026-0010 (Follow-up, 16 pisos, corporate) e
-- o rascunho [DEMO] v2 do questionário, no estado de 16/12/2026.
-- Casos: «a verificar» (aceite, não entra no preço = igual a «não», ficha igual, aviso no «o que falta», só nos sistemas),
-- sugestões (aparecem, não são respostas, seguem a versão em vigor), «+ Outro sistema» (entra no cálculo, ficha, repetido,
-- editar, RPC antiga não o apaga, remover, bloqueado com a proposta apresentada, vira equipamento no «Ganha» — e o «a
-- verificar» não), lista da Direção (sistema e área novos, tipo e regra validados, protegidos não se apagam, catálogo,
-- sistema novo entra no cálculo de uma lead nova), permissões (Gestor FM, Mudelar) e «a Mudelar não vê nada».
-- Devolve uma linha JSON {caso: "OK …" | "FALHOU …"}.
-- =============================================================================
BEGIN;
CREATE TEMP TABLE t_res (ord serial, caso text, res text) ON COMMIT DROP;
GRANT ALL ON t_res TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE t_res_ord_seq TO authenticated;

DO $t$
DECLARE
  v_bmgest uuid; v_cat uuid; v_mem uuid; v_adm uuid; v_mud uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';
  l8 uuid; l10 uuid; v_nova uuid;
  v1 uuid; v2 uuid; s1 uuid; s2 uuid;
  q_existe uuid; q_unid uuid; q_exec uuid; q_vis uuid; q_horas uuid; q_euro uuid;
  j jsonb; j2 jsonb; j3 jsonb; o_true jsonb; o_false jsonb; o_verif jsonb;
  v_t text; v_n bigint; v_m bigint; v_id uuid; v_ed uuid; v_hoje date := public.bmg_hoje();

BEGIN
  SELECT id INTO STRICT v_bmgest FROM public.anew_organizations WHERE name ILIKE 'BMGest,%' AND deleted_at IS NULL;
  SELECT u.auth_user_id, m.id INTO STRICT v_cat, v_mem
    FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.email = 'catarina.ferreira@bmlar.pt' AND m.organization_id = v_bmgest;
  SELECT u.auth_user_id INTO STRICT v_adm FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles ro ON ro.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND ro.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  SELECT id INTO STRICT l8  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0008';
  SELECT id INTO STRICT l10 FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0010';
  v1 := public.bmg_quest_em_vigor(v_bmgest);
  SELECT id INTO v2 FROM public.bmg_quest_versoes WHERE organization_id = v_bmgest AND estado = 'rascunho';
  s1 := public.bmg_quest_seccao_grupo(v1, 'sistemas');
  s2 := public.bmg_quest_seccao_grupo(v2, 'sistemas');
  SELECT id INTO q_existe FROM public.bmg_quest_perguntas WHERE versao_id = v1 AND variavel = 'sistemas.existe';
  SELECT id INTO q_unid   FROM public.bmg_quest_perguntas WHERE versao_id = v1 AND variavel = 'sistemas.unidades';
  SELECT id INTO q_exec   FROM public.bmg_quest_perguntas WHERE versao_id = v1 AND variavel = 'sistemas.executa';
  SELECT id INTO q_vis    FROM public.bmg_quest_perguntas WHERE versao_id = v1 AND variavel = 'sistemas.visitas_ano';
  SELECT id INTO q_horas  FROM public.bmg_quest_perguntas WHERE versao_id = v1 AND variavel = 'sistemas.horas_visita';
  SELECT id INTO q_euro   FROM public.bmg_quest_perguntas WHERE versao_id = v1 AND variavel = 'sistemas.euro_visita';

  -- 0) privilégios e imutabilidade
  INSERT INTO t_res(caso,res) VALUES ('00.privilegios',
    CASE WHEN has_function_privilege('authenticated', 'public.bmg_quest_sistemas_sugestoes(uuid)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'public.bmg_quest_sistemas_catalogo(uuid, uuid)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'public.bmg_quest_sistema_adicionar(uuid, jsonb)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'public.bmg_quest_sistema_editar(uuid, uuid, jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.bmg_quest_sistema_adicionar(uuid, jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public.bmg_quest_sugerir_avaliar(uuid, jsonb)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public.bmg_quest_por_verificar(uuid)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public.bmg_quest_linhas_lead(uuid, text)', 'EXECUTE')
         THEN 'OK' ELSE 'FALHOU' END);
  INSERT INTO t_res(caso,res) VALUES ('01.v1_validada_sem_problemas_e_sem_regras',
    CASE WHEN jsonb_array_length(public.bmg_quest_validacao(v1)) = 0
          AND NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE versao_id = v1 AND meta ? 'sugerir')
          AND (SELECT count(*) FROM public.bmg_quest_linhas WHERE seccao_id = s2 AND meta ? 'sugerir') = 18
         THEN 'OK' ELSE 'FALHOU' END);

  -- ============================================================ Comercial BMG (Catarina)
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'comercial_bmg')
   WHERE id = v_mem;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 1) «a verificar»: aceite, conta como respondida, não entra no preço (igual a «não»), aparece como aviso
  o_true := public.bmg_ler_orcamento(l8);
  j := public.bmg_quest_ler_lead(l8);
  v_t := j -> 'estados' -> 'ficha' ->> 'pct';
  PERFORM public.bmg_quest_responder(l8, q_existe, '"não"'::jsonb, 'elevadores');
  o_false := public.bmg_ler_orcamento(l8);
  j2 := public.bmg_quest_responder(l8, q_existe, '"A verificar"'::jsonb, 'elevadores');
  o_verif := public.bmg_ler_orcamento(l8);
  INSERT INTO t_res(caso,res) VALUES ('10.verificar_aceite',
    CASE WHEN j2 -> 'valor' = '"verificar"'::jsonb THEN 'OK' ELSE 'FALHOU ' || j2::text END);
  INSERT INTO t_res(caso,res) VALUES ('11.verificar_nao_entra_no_preco',
    CASE WHEN o_verif = o_false AND o_verif <> o_true
              AND (o_verif -> 'servicos') @> '[{"codigo": "S2"}]'::jsonb
         THEN 'OK S2 ' || (SELECT x::text FROM jsonb_array_elements(o_true -> 'servicos') x WHERE x ->> 'codigo' = 'S2')
                       || ' → ' || (SELECT x::text FROM jsonb_array_elements(o_verif -> 'servicos') x WHERE x ->> 'codigo' = 'S2')
         ELSE 'FALHOU' END);
  j := public.bmg_quest_ler_lead(l8);
  INSERT INTO t_res(caso,res) VALUES ('12.ficha_igual_e_aviso',
    CASE WHEN j -> 'estados' -> 'ficha' ->> 'pct' = v_t
              AND j -> 'estados' -> 'ficha' -> 'por_verificar' = '["Elevadores"]'::jsonb
              AND j -> 'estados' -> 'ficha' -> 'avisos' ->> 0 LIKE '1 sistema por verificar na visita (Elevadores)%'
         THEN 'OK ' || (j -> 'estados' -> 'ficha' -> 'avisos')::text ELSE 'FALHOU ' || (j -> 'estados' -> 'ficha')::text END);
  j := public.bmg_ler_lead(l8);
  INSERT INTO t_res(caso,res) VALUES ('13.o_que_falta_aviso',
    CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'bloqueios_avancar') x
                       WHERE x ->> 'codigo' = 'por_verificar' AND (x ->> 'duro')::boolean = false
                         AND x ->> 'texto' LIKE '1 sistema por verificar na visita%')
         THEN 'OK' ELSE 'FALHOU ' || (j -> 'bloqueios_avancar')::text END);
  -- sem «a verificar», o aviso desaparece e tudo volta ao que era
  PERFORM public.bmg_quest_responder(l8, q_existe, 'true'::jsonb, 'elevadores');
  j := public.bmg_ler_lead(l8);
  INSERT INTO t_res(caso,res) VALUES ('14.sem_verificar_sem_aviso',
    CASE WHEN public.bmg_ler_orcamento(l8) = o_true
              AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'bloqueios_avancar') x WHERE x ->> 'codigo' = 'por_verificar')
              AND NOT (public.bmg_quest_ler_lead(l8) -> 'estados' -> 'ficha' ? 'avisos')
         THEN 'OK' ELSE 'FALHOU' END);
  BEGIN PERFORM public.bmg_quest_responder(l8, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v1 AND variavel = 'conc.seguranca_noturna'),
                                           '"verificar"'::jsonb, NULL);
    INSERT INTO t_res(caso,res) VALUES ('15.verificar_so_nos_sistemas', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('15.verificar_so_nos_sistemas', CASE WHEN SQLERRM LIKE 'BMG005%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 60)); END;

  -- 2) sugestões
  v_n := (SELECT count(*) FROM public.bmg_op_respostas);
  j := public.bmg_quest_sistemas_sugestoes(l8);   -- 7 pisos, 1 cave, residencial, «Residências estudantes/sénior»
  j2 := public.bmg_quest_sistemas_sugestoes(l10); -- 16 pisos, 3 caves, corporate
  INSERT INTO t_res(caso,res) VALUES ('20.sugestoes_aparecem',
    CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'elevadores' AND x -> 'motivos' ->> 0 = 'Pisos > 4'
                                                                                AND x ->> 'origem' = 'fabrica')
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'esgoto')
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'legionela')
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'gas')
              AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' IN ('chillers', 'ria'))
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'sugestoes') x WHERE x ->> 'linha' = 'chillers')
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'sugestoes') x WHERE x ->> 'linha' = 'ria' AND x -> 'motivos' ->> 0 = 'Pisos > 8')
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'sugestoes') x WHERE x ->> 'linha' = 'portoes')
              AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'sugestoes') x WHERE x ->> 'linha' = 'gas')
              AND (j ->> 'visivel')::boolean
         THEN 'OK LD-0008: ' || (SELECT string_agg(x ->> 'linha', ',') FROM jsonb_array_elements(j -> 'sugestoes') x)
              || ' · LD-0010: ' || (SELECT string_agg(x ->> 'linha', ',') FROM jsonb_array_elements(j2 -> 'sugestoes') x)
         ELSE 'FALHOU ' || j::text END);
  INSERT INTO t_res(caso,res) VALUES ('21.sugestao_nao_e_resposta',
    CASE WHEN (SELECT count(*) FROM public.bmg_op_respostas) = v_n
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'elevadores' AND NOT (x ->> 'pendente')::boolean)
         THEN 'OK' ELSE 'FALHOU' END);

  -- 3) «+ Outro sistema» (LD-0008, em Orçamento, sem proposta apresentada): entra no cálculo como as linhas da lista
  j := public.bmg_quest_sistema_adicionar(l8, '{"rotulo": "Piscina", "grupo": "Lazer", "equipamento_tipo": "bomba_agua", "existe": true}'::jsonb);
  v_id := (j ->> 'id')::uuid;
  PERFORM public.bmg_quest_responder(l8, q_unid, '1'::jsonb, v_id::text);
  PERFORM public.bmg_quest_responder(l8, q_exec, '"bm24"'::jsonb, v_id::text);
  PERFORM public.bmg_quest_responder(l8, q_vis, '12'::jsonb, v_id::text);
  PERFORM public.bmg_quest_responder(l8, q_horas, '2'::jsonb, v_id::text);
  j2 := public.bmg_ler_orcamento(l8);
  INSERT INTO t_res(caso,res) VALUES ('30.outro_sistema_entra_no_calculo',
    CASE WHEN (SELECT split_part(x ->> 'base', ' ', 1)::integer FROM jsonb_array_elements(j2 -> 'servicos') x WHERE x ->> 'codigo' = 'S2')
            = (SELECT split_part(x ->> 'base', ' ', 1)::integer FROM jsonb_array_elements(o_true -> 'servicos') x WHERE x ->> 'codigo' = 'S2') + 24
              AND (SELECT (x ->> 'custo_proprio')::numeric FROM jsonb_array_elements(j2 -> 'servicos') x WHERE x ->> 'codigo' = 'S2')
                > (SELECT (x ->> 'custo_proprio')::numeric FROM jsonb_array_elements(o_true -> 'servicos') x WHERE x ->> 'codigo' = 'S2')
         THEN 'OK ' || (SELECT x::text FROM jsonb_array_elements(j2 -> 'servicos') x WHERE x ->> 'codigo' = 'S2') ELSE 'FALHOU ' || j2::text END);
  j3 := public.bmg_quest_ler_lead(l8);
  INSERT INTO t_res(caso,res) VALUES ('31.outro_sistema_na_ficha',
    CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(j3 -> 'questionarios') qq, jsonb_array_elements(qq -> 'seccoes') s,
                                    jsonb_array_elements(s -> 'linhas') l
                       WHERE (s ->> 'aceita_outros')::boolean AND (l ->> 'outro')::boolean AND l ->> 'rotulo' = 'Piscina'
                         AND l -> 'respostas' -> 'sist_existe' -> 'valor' = 'true'::jsonb)
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j3 -> 'estados' -> 'ficha' -> 'itens') x
                           WHERE x ->> 'item' = 'Manutenção · Piscina' AND (x ->> 'ok')::boolean)
         THEN 'OK' ELSE 'FALHOU ' || coalesce((SELECT string_agg(l::text, ' | ') FROM jsonb_array_elements(j3 -> 'questionarios') qq, jsonb_array_elements(qq -> 'seccoes') s,
                                    jsonb_array_elements(s -> 'linhas') l WHERE l::text LIKE '%Piscina%'), 'sem linha') || ' ITENS ' || (j3 -> 'estados' -> 'ficha' -> 'itens')::text END);
  BEGIN PERFORM public.bmg_quest_sistema_adicionar(l8, '{"rotulo": "ELEVADORES"}'::jsonb);
    INSERT INTO t_res(caso,res) VALUES ('32.repetido_recusado', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('32.repetido_recusado', CASE WHEN SQLERRM LIKE 'BMG121%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 60)); END;
  j := public.bmg_quest_sistema_editar(l8, v_id, '{"rotulo": "Piscina exterior", "equipamento_tipo": "outro"}'::jsonb);
  INSERT INTO t_res(caso,res) VALUES ('33.editar',
    CASE WHEN j ->> 'rotulo' = 'Piscina exterior' AND j -> 'meta' ->> 'equipamento_tipo' = 'outro' AND j ->> 'grupo' = 'Lazer' THEN 'OK' ELSE 'FALHOU ' || j::text END);
  -- a RPC antiga (lista de sistemas) não apaga o «outro sistema»
  EXECUTE 'RESET ROLE';
  PERFORM public.bmg_guardar_levantamento(l8, '{"sistemas": [{"sistema": "gas", "existe": "nao"}]}'::jsonb);
  INSERT INTO t_res(caso,res) VALUES ('34.rpc_antiga_nao_apaga_outros',
    CASE WHEN (SELECT count(*) FROM public.bmg_op_respostas WHERE linha_id = v_id) = 5 THEN 'OK' ELSE 'FALHOU' END);
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM public.bmg_quest_linha_remover(l8, v_id);
  INSERT INTO t_res(caso,res) VALUES ('35.remover',
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.bmg_op_linhas WHERE id = v_id) THEN 'OK' ELSE 'FALHOU' END);
  BEGIN PERFORM public.bmg_quest_sistema_adicionar(l10, '{"rotulo": "Piscina"}'::jsonb);
    INSERT INTO t_res(caso,res) VALUES ('36.proposta_apresentada_bloqueia', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('36.proposta_apresentada_bloqueia', CASE WHEN SQLERRM LIKE 'BMG055%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 60)); END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);

  -- 4) lead ganha: o «outro sistema» vira equipamento, o «a verificar» não (LD-0010, como a CAPTURA S2, pelo administrador)
  INSERT INTO public.bmg_op_linhas (oportunidade_id, organization_id, seccao_id, ordem, demo, rotulo, grupo, meta)
  VALUES (l10, v_bmgest, s1, 1, true, 'Painéis solares', 'Energia', '{"equipamento_tipo": "quadro_eletrico", "espaco_tipo": "cobertura"}')
  RETURNING id INTO v_id;
  INSERT INTO public.bmg_op_respostas (oportunidade_id, organization_id, versao_id, pergunta_id, linha_chave, linha_id, valor, so_custos, demo)
  VALUES (l10, v_bmgest, v1, q_existe, '', v_id, 'true', false, true), (l10, v_bmgest, v1, q_unid, '', v_id, '2', false, true),
         (l10, v_bmgest, v1, q_exec, '', v_id, '"subcontrato"', false, true), (l10, v_bmgest, v1, q_vis, '', v_id, '4', false, true),
         (l10, v_bmgest, v1, q_euro, '', v_id, '150', true, true);
  UPDATE public.bmg_op_respostas SET valor = '"verificar"' WHERE oportunidade_id = l10 AND pergunta_id = q_existe AND linha_chave = 'elevadores';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  v_n := 0;
  WHILE (SELECT etapa FROM public.bmg_oportunidades WHERE id = l10) <> 'fecho' AND v_n < 5 LOOP
    PERFORM public.bmg_avancar_lead(l10, true);
    v_n := v_n + 1;
  END LOOP;
  j := public.bmg_fechar_lead(l10, 'ganha', '{"motivo": "POS-f2f"}'::jsonb);
  EXECUTE 'RESET ROLE';
  v_ed := (SELECT edificio_id FROM public.bmg_oportunidades WHERE id = l10);
  INSERT INTO t_res(caso,res) VALUES ('40.ganha_cria_equipamento_do_outro_sistema',
    CASE WHEN (j ->> 'ok')::boolean
              AND EXISTS (SELECT 1 FROM public.bmg_equipamentos e JOIN public.bmg_espacos s ON s.id = e.espaco_id
                           WHERE e.edificio_id = v_ed AND e.nome = 'Painéis solares (2)' AND e.tipo = 'quadro_eletrico'
                             AND s.tipo = 'cobertura' AND e.subcontratado AND e.custo_visita = 150 AND e.visitas_ano = 4)
         THEN 'OK ' || (j ->> 'equipamentos') || ' equipamentos' ELSE 'FALHOU ' || j::text END);
  INSERT INTO t_res(caso,res) VALUES ('41.ganha_sem_o_a_verificar',
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos e WHERE e.edificio_id = v_ed AND e.nome LIKE 'Elevadores%') THEN 'OK' ELSE 'FALHOU' END);

  -- ============================================================ Direção (administrador): lista-padrão editável
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  j := public.bmg_quest_guardar_linha(v2, jsonb_build_object('seccao_id', s2, 'rotulo', 'Painéis solares', 'grupo', 'Energia renovável',
         'meta', jsonb_build_object('equipamento_tipo', 'quadro_eletrico',
                                    'sugerir', '{"condicoes": [{"campo": "modelo", "op": "igual", "valor": "residencial"}], "motivo": "Habitação nova"}'::jsonb)));
  INSERT INTO t_res(caso,res) VALUES ('50.direcao_acrescenta_sistema_e_area',
    CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'linhas') x WHERE x ->> 'chave' = 'paineis_solares' AND x ->> 'grupo' = 'Energia renovável'
                                                                         AND x -> 'meta' ->> 'equipamento_tipo' = 'quadro_eletrico')
         THEN 'OK' ELSE 'FALHOU ' || j::text END);
  BEGIN PERFORM public.bmg_quest_guardar_linha(v2, jsonb_build_object('seccao_id', s2, 'rotulo', 'ETAR', 'meta', '{"equipamento_tipo": "etar"}'::jsonb));
    INSERT INTO t_res(caso,res) VALUES ('51.tipo_invalido', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('51.tipo_invalido', CASE WHEN SQLERRM LIKE 'BMG122%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_quest_guardar_linha(v2, jsonb_build_object('seccao_id', s2, 'rotulo', 'ETAR',
                  'meta', '{"sugerir": {"condicoes": [{"campo": "andares", "op": "maior", "valor": 2}]}}'::jsonb));
    INSERT INTO t_res(caso,res) VALUES ('52.regra_invalida', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('52.regra_invalida', CASE WHEN SQLERRM LIKE 'BMG122%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 80)); END;
  -- protegidos
  BEGIN PERFORM public.bmg_quest_apagar(v2, 'pergunta', (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v2 AND variavel = 'sistemas.unidades'));
    INSERT INTO t_res(caso,res) VALUES ('53.coluna_do_calculo_protegida', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('53.coluna_do_calculo_protegida', CASE WHEN SQLERRM LIKE 'BMG120%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_quest_apagar(v2, 'seccao', s2);
    INSERT INTO t_res(caso,res) VALUES ('54.seccao_do_calculo_protegida', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('54.seccao_do_calculo_protegida', CASE WHEN SQLERRM LIKE 'BMG120%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 60)); END;
  PERFORM public.bmg_quest_apagar(v2, 'linha', (SELECT id FROM public.bmg_quest_linhas WHERE seccao_id = s2 AND chave = 'caldeiras'));
  INSERT INTO t_res(caso,res) VALUES ('55.linha_da_lista_apaga_se',
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = s2 AND chave = 'caldeiras') THEN 'OK' ELSE 'FALHOU' END);
  j := public.bmg_quest_sistemas_catalogo(v_bmgest, v2);
  j2 := public.bmg_quest_sistemas_catalogo(v_bmgest, NULL);
  INSERT INTO t_res(caso,res) VALUES ('56.catalogo',
    CASE WHEN (j ->> 'editavel')::boolean AND j -> 'areas' ? 'Energia renovável'
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'linhas') x WHERE x ->> 'chave' = 'elevadores' AND x ->> 'sugerir_origem' = 'versao')
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'linhas') x WHERE x ->> 'chave' = 'elevadores' AND x ->> 'sugerir_origem' = 'fabrica')
              AND NOT (j2 ->> 'editavel')::boolean
              AND (SELECT count(*) FROM jsonb_array_elements(j -> 'colunas') x WHERE (x ->> 'protegida')::boolean) = 6
         THEN 'OK' ELSE 'FALHOU ' || left(j::text, 400) END);
  -- a Direção muda a regra dos elevadores e valida: as sugestões passam a seguir a versão em vigor
  PERFORM public.bmg_quest_guardar_linha(v2, jsonb_build_object('id', (SELECT id FROM public.bmg_quest_linhas WHERE seccao_id = s2 AND chave = 'elevadores'),
           'meta', '{"equipamento_tipo": "elevador", "espaco_tipo": "elevador", "sugerir": {"condicoes": [{"campo": "pisos", "op": "maior", "valor": 20}]}}'::jsonb));
  BEGIN
    j := public.bmg_quest_validar(v2, 'POS-f2f');
    j := public.bmg_quest_sistemas_sugestoes(l8);
    INSERT INTO t_res(caso,res) VALUES ('57.regra_da_direcao_em_vigor',
      CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'elevadores')
                AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'esgoto' AND x ->> 'origem' = 'versao')
                AND (j -> 'versao_regras' ->> 'id')::uuid = v2
           THEN 'OK' ELSE 'FALHOU ' || j::text END);
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('57.regra_da_direcao_em_vigor', 'FALHOU ' || left(SQLERRM, 300)); END;
  -- uma lead nova fica na versão nova: o sistema da Direção entra no cálculo
  BEGIN
    v_nova := public.bmg_guardar_lead(jsonb_build_object('organization_id', v_bmgest, 'nome', '[POS] Lead F2f', 'contacto_nome', 'Teste',
                                                         'servicos', '["S2"]'::jsonb, 'modelo', 'residencial'));
    PERFORM public.bmg_quest_responder(v_nova, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v2 AND variavel = 'sistemas.existe'), 'true'::jsonb, 'paineis_solares');
    PERFORM public.bmg_quest_responder(v_nova, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v2 AND variavel = 'sistemas.unidades'), '3'::jsonb, 'paineis_solares');
    PERFORM public.bmg_quest_responder(v_nova, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v2 AND variavel = 'sistemas.visitas_ano'), '2'::jsonb, 'paineis_solares');
    PERFORM public.bmg_quest_responder(v_nova, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v2 AND variavel = 'sistemas.horas_visita'), '4'::jsonb, 'paineis_solares');
    j := public.bmg_quest_sistemas_sugestoes(v_nova);
    EXECUTE 'RESET ROLE';
    UPDATE public.bmg_oportunidades SET visita_em = v_hoje - 1 WHERE id = v_nova;
    j2 := public.bmg_op_calcular(v_nova);
    INSERT INTO t_res(caso,res) VALUES ('58.sistema_da_direcao_no_calculo',
      CASE WHEN public.bmg_quest_versao_lead(v_nova) = v2
                AND (SELECT x ->> 'base' FROM jsonb_array_elements(j2 -> 'servicos') x WHERE x ->> 'codigo' = 'S2') = '24 h/ano BM24'
                AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'sugestoes') x WHERE x ->> 'linha' = 'paineis_solares'
                                                                                AND x -> 'motivos' ->> 0 = 'Habitação nova')
           THEN 'OK' ELSE 'FALHOU ' || coalesce(j2::text, '') || ' ' || coalesce(j::text, '') END);
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('58.sistema_da_direcao_no_calculo', 'FALHOU ' || left(SQLERRM, 300)); END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);

  -- ============================================================ permissões: Gestor FM e Mudelar
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'gestor_fm')
   WHERE id = v_mem;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.bmg_quest_sistemas_sugestoes(l8);
    INSERT INTO t_res(caso,res) VALUES ('60.gestor_fm_sugestoes', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('60.gestor_fm_sugestoes', 'OK ' || left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_quest_sistema_adicionar(l8, '{"rotulo": "Piscina"}'::jsonb);
    INSERT INTO t_res(caso,res) VALUES ('61.gestor_fm_adicionar', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('61.gestor_fm_adicionar', 'OK ' || left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_quest_sistemas_catalogo(v_bmgest, NULL);
    INSERT INTO t_res(caso,res) VALUES ('62.gestor_fm_catalogo', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('62.gestor_fm_catalogo', 'OK ' || left(SQLERRM, 60)); END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mud, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.bmg_quest_sistemas_sugestoes(l8);
    INSERT INTO t_res(caso,res) VALUES ('63.mudelar_sugestoes', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('63.mudelar_sugestoes', 'OK ' || left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_quest_sistema_adicionar(l8, '{"rotulo": "Piscina"}'::jsonb);
    INSERT INTO t_res(caso,res) VALUES ('64.mudelar_adicionar', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('64.mudelar_adicionar', 'OK ' || left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_quest_sistemas_catalogo(v_bmgest, NULL);
    INSERT INTO t_res(caso,res) VALUES ('65.mudelar_catalogo', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('65.mudelar_catalogo', 'OK ' || left(SQLERRM, 60)); END;
  SELECT count(*) INTO v_n FROM public.bmg_op_linhas;
  SELECT count(*) INTO v_m FROM public.bmg_op_respostas;
  INSERT INTO t_res(caso,res) VALUES ('66.mudelar_nao_ve_nada',
    CASE WHEN v_n = 0 AND v_m = 0 AND (SELECT count(*) FROM public.bmg_quest_linhas) = 0 THEN 'OK' ELSE 'FALHOU ' || v_n || '/' || v_m END);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END;
$t$;

SELECT jsonb_object_agg(caso, res ORDER BY ord) AS resultado FROM t_res;
ROLLBACK;
