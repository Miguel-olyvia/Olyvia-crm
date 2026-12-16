-- ==============================================================================
-- POS-f2b.sql — verificação da Fase 2b (perguntas configuráveis) depois de aplicada. SÓ LEITURA: corre em BEGIN … ROLLBACK.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. Como TESTE-f2-permissoes.sql, muda DENTRO da transação o papel da
-- associação da Catarina na BMGest (direcao_bmg, comercial_bmg, financeiro_bmg e um papel de teste «só comercial», criado
-- aqui, sem custos nem Método) para simular os perfis; usa a conta Mudelar/comercial como estranha. O ROLLBACK desfaz tudo.
-- Uma linha por verificação: {t, ok, d}.
-- ==============================================================================
BEGIN;

CREATE TEMP TABLE t_pos (ord serial, teste text, ok boolean, detalhe text) ON COMMIT DROP;
GRANT ALL ON t_pos TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE t_pos_ord_seq TO authenticated;

CREATE FUNCTION pg_temp.quem(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  IF p_uid IS NULL THEN PERFORM set_config('request.jwt.claims', '', true); RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$f$;
CREATE FUNCTION pg_temp.erro(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'sem erro';
EXCEPTION WHEN OTHERS THEN
  RETURN left(SQLERRM, 6);
END;
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.erro(text) TO authenticated;

DO $pos$
DECLARE
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';   -- Mudelar/comercial
  v_org uuid; v_cat uuid; v_mem uuid; v_r_dir uuid; v_r_com uuid; v_r_fin uuid; v_r_so uuid;
  v_v1 uuid; v_v2 uuid; v_sec uuid; v_q uuid; v_lead uuid; v_nova uuid; v_ganha uuid; v_oe uuid; v_lin uuid;
  v_n bigint; v_n2 bigint; j jsonb; j2 jsonb; v_e text; v_t text;
BEGIN
  SELECT id INTO STRICT v_org FROM public.anew_organizations WHERE name ILIKE 'BMGest,%' AND deleted_at IS NULL;
  SELECT u.auth_user_id, m.id INTO STRICT v_cat, v_mem
    FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.email = 'catarina.ferreira@bmlar.pt' AND m.organization_id = v_org;
  SELECT id INTO STRICT v_r_dir FROM public.anew_roles WHERE organization_id = v_org AND code = 'direcao_bmg' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_r_com FROM public.anew_roles WHERE organization_id = v_org AND code = 'comercial_bmg' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_r_fin FROM public.anew_roles WHERE organization_id = v_org AND code = 'financeiro_bmg' AND deleted_at IS NULL;
  INSERT INTO public.anew_roles (code, name, organization_id) VALUES ('teste_so_comercial_f2b', 'Teste F2b (só comercial)', v_org)
  RETURNING id INTO v_r_so;
  INSERT INTO public.anew_role_permissions (role_id, permission_code) VALUES (v_r_so, 'bmg.comercial.ver'), (v_r_so, 'bmg.comercial.editar');
  SELECT id INTO STRICT v_v1 FROM public.bmg_quest_versoes WHERE organization_id = v_org AND versao = 1;
  SELECT id INTO STRICT v_lead  FROM public.bmg_oportunidades WHERE nome = '[DEMO] Residência de Estudantes Arroios';
  SELECT id INTO STRICT v_ganha FROM public.bmg_oportunidades WHERE nome = '[DEMO] Residência Sénior Restelo';
  SELECT id INTO STRICT v_oe    FROM public.bmg_oportunidades WHERE nome = '[DEMO] Parque Empresarial Oeiras';

  -- ------------------------------------------------------------ objetos e migração
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P01 8 tabelas novas com RLS e sem escrita para clientes', count(*) = 8 AND bool_and(c.relrowsecurity)
         AND NOT bool_or(has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') OR has_table_privilege('anon', c.oid, 'SELECT')),
         count(*)::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname IN ('bmg_quest_variaveis', 'bmg_quest_versoes', 'bmg_quest_seccoes', 'bmg_quest_linhas',
         'bmg_quest_perguntas', 'bmg_op_questionario', 'bmg_op_linhas', 'bmg_op_respostas');
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P02 13 RPC bmg_quest_* para authenticated, internas fechadas',
         count(*) FILTER (WHERE has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 13
         AND NOT bool_or(has_function_privilege('anon', p.oid, 'EXECUTE')),
         count(*) FILTER (WHERE has_function_privilege('authenticated', p.oid, 'EXECUTE')) || ' de ' || count(*)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_quest\_%';
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P03 v1 validada (43 perguntas, 18 linhas) e todas as leads presas à v1',
         (SELECT estado FROM public.bmg_quest_versoes WHERE id = v_v1) = 'validada'
         AND (SELECT count(*) FROM public.bmg_quest_perguntas WHERE versao_id = v_v1) = 43
         AND (SELECT count(*) FROM public.bmg_quest_linhas WHERE versao_id = v_v1) = 18
         AND (SELECT count(*) FROM public.bmg_op_questionario WHERE versao_id = v_v1) = (SELECT count(*) FROM public.bmg_oportunidades),
         (SELECT count(*) FROM public.bmg_op_questionario) || ' leads, ' || (SELECT count(*) FROM public.bmg_op_respostas) || ' respostas, '
         || (SELECT count(*) FROM public.bmg_op_linhas) || ' linhas';
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P04 respostas de custo marcadas (só € por visita)', bool_and(q.variavel = 'sistemas.euro_visita') AND count(*) > 0, count(*)::text
    FROM public.bmg_op_respostas r JOIN public.bmg_quest_perguntas q ON q.id = r.pergunta_id WHERE r.so_custos;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P05 versão validada não se altera nem diretamente (gatilho)',
    pg_temp.erro(format('UPDATE public.bmg_quest_perguntas SET rotulo = %L WHERE versao_id = %L AND chave = %L', 'x', v_v1, 'nicho')) = 'BMG102', NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P06 as 9 funções ligadas já não leem as tabelas antigas',
    NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
                 AND p.prosrc ~ 'bmg_lev_|bmg_levantamentos|bmg_op_checklist[^_]|bmg_checklist_def|diag_(problemas|solucao|resultado) *(=|,|\))'
                 AND p.proname NOT IN ('bmg_guardar_lead', 'bmg_quest_semear_v1')), NULL);

  -- ------------------------------------------------------------ Mudelar (estranha)
  PERFORM pg_temp.quem(k_mud);
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_ler(%L)', v_org));
  v_t := pg_temp.erro(format('SELECT public.bmg_quest_ler_lead(%L)', v_lead));
  SELECT (SELECT count(*) FROM public.bmg_quest_versoes) + (SELECT count(*) FROM public.bmg_quest_perguntas)
       + (SELECT count(*) FROM public.bmg_op_respostas) + (SELECT count(*) FROM public.bmg_op_linhas) INTO v_n;
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P10 Mudelar: não lê o questionário nem as respostas (RPC e RLS)',
    v_e LIKE 'BMG%' AND v_t LIKE 'BMG%' AND v_n = 0, v_e || '/' || v_t || '/' || v_n);

  -- ------------------------------------------------------------ financeiro_bmg (custos, sem comercial)
  UPDATE public.anew_memberships SET role_id = v_r_fin WHERE id = v_mem;
  PERFORM pg_temp.quem(v_cat);
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_ler_lead(%L)', v_lead));
  SELECT count(*) INTO v_n FROM public.bmg_op_respostas;
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P11 financeiro (sem comercial): sem leads nem respostas', v_e LIKE 'BMG%' AND v_n = 0, v_e || '/' || v_n);

  -- ------------------------------------------------------------ papel «só comercial» (sem custos nem Método)
  UPDATE public.anew_memberships SET role_id = v_r_so WHERE id = v_mem;
  PERFORM pg_temp.quem(v_cat);
  SELECT count(*) FILTER (WHERE so_custos), count(*) INTO v_n, v_n2 FROM public.bmg_op_respostas;
  j := public.bmg_quest_ler_lead(v_lead);
  j2 := public.bmg_ler_lead(v_lead);
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_responder(%L, %L, %L, %L)', v_lead,
           (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'sist_euro'), '100', 'ria'));
  v_t := pg_temp.erro(format('SELECT public.bmg_quest_criar_rascunho(%L)', v_org));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P12 só comercial: RLS esconde as respostas de custo', v_n = 0 AND v_n2 > 0, v_n || ' de ' || v_n2);
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P13 só comercial: bmg_quest_ler_lead devolve o € por visita oculto; bmg_ler_lead sem euro_visita',
         count(*) FILTER (WHERE (x.r -> 'sist_euro' ->> 'oculta')::boolean) > 0
         AND count(*) FILTER (WHERE x.r -> 'sist_euro' -> 'valor' <> 'null'::jsonb) = 0
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'levantamento' -> 'sistemas') s WHERE s -> 'euro_visita' <> 'null'::jsonb),
         count(*) FILTER (WHERE (x.r -> 'sist_euro' ->> 'oculta')::boolean) || ' ocultas'
    FROM jsonb_array_elements(j -> 'questionarios') qq, jsonb_array_elements(qq -> 'seccoes') s, jsonb_array_elements(s -> 'linhas') l,
         LATERAL (SELECT l -> 'respostas' AS r) x
   WHERE s ->> 'chave' = 'manutencao';
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P14 só comercial: não responde a custos (BMG106) nem cria versões', v_e = 'BMG106' AND v_t = 'BMG002', v_e || '/' || v_t);

  -- ------------------------------------------------------------ comercial_bmg (Método: editar, sem validar)
  UPDATE public.anew_memberships SET role_id = v_r_com WHERE id = v_mem;
  PERFORM pg_temp.quem(v_cat);
  j := public.bmg_quest_ler(v_org);
  v_v2 := public.bmg_quest_criar_rascunho(v_org, NULL, 'Teste POS');
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_validar(%L)', v_v2));
  v_t := pg_temp.erro(format('SELECT public.bmg_quest_criar_rascunho(%L)', v_org));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P20 comercial: lê (pode editar, não validar), cria rascunho; validar = BMG002; 2.º rascunho = BMG101',
    (j ->> 'pode_editar')::boolean AND NOT (j ->> 'pode_validar')::boolean AND j -> 'versao' ->> 'estado' = 'validada'
    AND (SELECT count(*) FROM public.bmg_quest_perguntas WHERE versao_id = v_v2) = 43 AND v_e = 'BMG002' AND v_t = 'BMG101',
    v_e || '/' || v_t || ' rascunho com ' || (SELECT count(*) FROM public.bmg_quest_perguntas WHERE versao_id = v_v2) || ' perguntas');

  -- ------------------------------------------------------------ Direção: editar o rascunho e validar
  UPDATE public.anew_memberships SET role_id = v_r_dir WHERE id = v_mem;
  PERFORM pg_temp.quem(v_cat);
  SELECT id INTO v_sec FROM public.bmg_quest_seccoes WHERE versao_id = v_v2 AND chave = 'icp';
  j := public.bmg_quest_guardar_pergunta(v_v2, jsonb_build_object('seccao_id', v_sec, 'chave', 'orcamento', 'rotulo', 'Tem orçamento aprovado',
         'tipo', 'sim_nao', 'papel_gate', 'icp'));
  -- pergunta nova na operação de limpeza, só visível se houver garagem (condição simples)
  SELECT id INTO v_sec FROM public.bmg_quest_seccoes WHERE versao_id = v_v2 AND chave = 'limpeza_operacao';
  j := public.bmg_quest_guardar_pergunta(v_v2, jsonb_build_object('seccao_id', v_sec, 'chave', 'oper_lavagens', 'rotulo', 'Lavagens da garagem por ano',
         'tipo', 'numero', 'unidade', 'vezes/ano', 'minimo', 0, 'maximo', 52, 'decimais', 0, 'papel_gate', 'ficha',
         'visivel_se', jsonb_build_object('pergunta', 'oper_garagem', 'op', 'preenchida')));
  j := public.bmg_quest_guardar_pergunta(v_v2, jsonb_build_object('id', (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v2 AND chave = 'nicho'),
         'ajuda', 'Os nichos estão no manual.'));
  PERFORM public.bmg_quest_ordenar(v_v2, 'pergunta', ARRAY(SELECT id FROM public.bmg_quest_perguntas p
                                                            WHERE p.seccao_id = (SELECT id FROM public.bmg_quest_seccoes WHERE versao_id = v_v2 AND chave = 'icp')
                                                            ORDER BY p.ordem DESC));
  -- tirar uma variável do cálculo tem de impedir a validação
  v_q := (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v2 AND chave = 'sist_euro');
  PERFORM public.bmg_quest_apagar(v_v2, 'pergunta', v_q);
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_validar(%L)', v_v2));
  j := public.bmg_quest_ler(v_org, v_v2);
  PERFORM public.bmg_quest_guardar_pergunta(v_v2, jsonb_build_object('seccao_id', (SELECT id FROM public.bmg_quest_seccoes WHERE versao_id = v_v2 AND chave = 'manutencao'),
         'chave', 'sist_euro', 'rotulo', '€ por visita (subcontrato)', 'tipo', 'numero', 'papel_gate', 'ficha', 'exige_positivo', true, 'unidade', '€',
         'minimo', 0, 'maximo', 1000000, 'decimais', 2, 'so_custos', true, 'variavel', 'sistemas.euro_visita', 'ordem', 6,
         'visivel_se', '{"pergunta": "sist_executa", "op": "igual", "valor": "subcontrato"}'::jsonb));
  -- condição em ciclo também impede
  PERFORM public.bmg_quest_guardar_pergunta(v_v2, jsonb_build_object('id', (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v2 AND chave = 'oper_garagem'),
         'visivel_se', jsonb_build_object('pergunta', 'oper_lavagens', 'op', 'preenchida')));
  v_t := pg_temp.erro(format('SELECT public.bmg_quest_validar(%L)', v_v2));
  PERFORM public.bmg_quest_guardar_pergunta(v_v2, jsonb_build_object('id', (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v2 AND chave = 'oper_garagem'),
         'visivel_se', NULL));
  j2 := public.bmg_quest_validar(v_v2, 'Teste POS: 6.ª pergunta ICP');
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P21 Direção: sem a variável do € por visita não valida (BMG103) e o problema é listado',
    v_e = 'BMG103' AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'versao' -> 'problemas') x WHERE x ->> 'codigo' = 'variavel_em_falta'), v_e);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P22 Direção: condição em ciclo não valida (BMG103)', v_t = 'BMG103', v_t);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P23 Direção valida a v2: v1 substituída, v2 em vigor, ordem nova no ICP',
    j2 ->> 'estado' = 'validada' AND (SELECT estado FROM public.bmg_quest_versoes WHERE id = v_v1) = 'substituida'
    AND public.bmg_quest_em_vigor(v_org) = v_v2
    AND (SELECT chave FROM public.bmg_quest_perguntas WHERE versao_id = v_v2 AND papel_gate = 'icp' ORDER BY ordem LIMIT 1) = 'orcamento',
    j2 ->> 'versao' || ' ' || (j2 ->> 'validado_por_nome'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P24 as leads antigas ficam na v1 (o ICP continua com cinco perguntas)',
    (SELECT count(*) FROM public.bmg_op_questionario WHERE versao_id = v_v1) = (SELECT count(*) FROM public.bmg_oportunidades)
    AND public.bmg_op_bloqueios(v_lead, 1) = '[]'::jsonb
    AND (SELECT count(*) FROM public.bmg_quest_gate((SELECT id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Clínica Saldanha 12'), 'icp')) = 5,
    NULL);

  -- ------------------------------------------------------------ lead nova responde à v2 (comercial)
  UPDATE public.anew_memberships SET role_id = v_r_com WHERE id = v_mem;
  PERFORM pg_temp.quem(v_cat);
  v_nova := public.bmg_guardar_lead(jsonb_build_object('organization_id', v_org, 'nome', '[TESTE F2b] Lead nova', 'contacto_nome', 'Teste',
                                                       'servicos', '["S3"]'::jsonb));
  j := public.bmg_quest_ler_lead(v_nova);
  j2 := public.bmg_responder_checklist(v_nova, 'icp', '{"nicho": "sim", "dimensao": "sim", "necessidade": "sim", "localizacao": "sim", "contacto": "sim"}');
  v_t := (public.bmg_avancar_lead(v_nova) -> 'bloqueios' -> 0 ->> 'texto');
  j := public.bmg_quest_responder(v_nova, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v2 AND chave = 'orcamento'), 'true'::jsonb);
  v_e := (public.bmg_avancar_lead(v_nova) ->> 'ok');
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P30 lead nova: presa à v2, o ICP pede as seis («As seis perguntas…») e avança com a 6.ª',
    (SELECT versao_id FROM public.bmg_op_questionario WHERE oportunidade_id = v_nova) = v_v2 AND j2 ->> 'icp' = 'por'
    AND v_t LIKE 'As seis perguntas do filtro ICP%' AND j -> 'estados' ->> 'icp' = 'ok' AND v_e = 'true', v_t);

  -- ------------------------------------------------------------ responder: visibilidade, linhas repetíveis, normalização, lead fechada
  PERFORM pg_temp.quem(v_cat);
  -- Oeiras (v1, S2+S3+S4): um sistema que não existe fica completo sem mais respostas
  j := public.bmg_quest_responder(v_oe, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'sist_existe'), 'false'::jsonb, 'gas');
  j2 := public.bmg_quest_responder(v_oe, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'sist_existe'), '"sim"'::jsonb, 'elevadores');
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P31 visibilidade: «gás» = não fica completo; «elevadores» = sim fica por completar (unidades, visitas, horas)',
         EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'estados' -> 'ficha' -> 'itens') x WHERE x ->> 'item' = 'Manutenção · ' || (SELECT rotulo FROM public.bmg_quest_linhas WHERE versao_id = v_v1 AND chave = 'gas') AND (x ->> 'ok')::boolean)
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'estados' -> 'ficha' -> 'itens') x WHERE x ->> 'item' = 'Manutenção · ' || (SELECT rotulo FROM public.bmg_quest_linhas WHERE versao_id = v_v1 AND chave = 'elevadores') AND NOT (x ->> 'ok')::boolean)
         AND j2 -> 'valor' = 'true'::jsonb,
         (j2 -> 'estados' -> 'ficha' ->> 'pct') || ' %';
  j := public.bmg_quest_linha_adicionar(v_oe, (SELECT id FROM public.bmg_quest_seccoes WHERE versao_id = v_v1 AND chave = 'limpeza_zonas'));
  v_lin := (j ->> 'id')::uuid;
  j2 := public.bmg_quest_responder(v_oe, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'zona_area'), '"120,456"'::jsonb, v_lin::text);
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_responder(%L, %L, %L, %L)', v_oe,
           (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'zona_area'), '120.456', v_lin));
  j2 := public.bmg_quest_responder(v_oe, (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'zona_area'), '120.456'::jsonb, v_lin::text);
  v_t := pg_temp.erro(format('SELECT public.bmg_quest_responder(%L, %L, %L, %L)', v_oe,
           (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'zona_vezes'), '30', v_lin));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P32 linha repetível: nova zona, área arredondada a 2 casas, 30 vezes/semana recusado (BMG005)',
    j2 -> 'valor' = '120.46'::jsonb AND v_e = 'sem erro' AND v_t = 'BMG005', (j2 ->> 'valor') || ' ' || v_t);
  j := public.bmg_quest_linha_remover(v_oe, v_lin);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P33 remover a linha apaga as respostas dela',
    NOT EXISTS (SELECT 1 FROM public.bmg_op_respostas WHERE linha_id = v_lin), NULL);
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_responder(%L, %L, %L)', v_ganha,
           (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v1 AND chave = 'nicho'), 'false'));
  v_t := pg_temp.erro(format('SELECT public.bmg_quest_responder(%L, %L, %L)', v_lead,
           (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v_v2 AND chave = 'orcamento'), 'true'));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P34 lead ganha não aceita respostas (BMG054); pergunta de outra versão recusada (BMG105)',
    v_e = 'BMG054' AND v_t = 'BMG105', v_e || '/' || v_t);

  -- ------------------------------------------------------------ apagar rascunho
  PERFORM pg_temp.quem(v_cat);
  v_v2 := public.bmg_quest_criar_rascunho(v_org);
  PERFORM public.bmg_quest_apagar_rascunho(v_v2);
  v_e := pg_temp.erro(format('SELECT public.bmg_quest_apagar_rascunho(%L)', v_v1));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P35 apagar rascunho (versão 3) e não apagar uma validada (BMG102)',
    NOT EXISTS (SELECT 1 FROM public.bmg_quest_versoes WHERE id = v_v2) AND v_e = 'BMG102', v_e);
END;
$pos$;

SELECT jsonb_build_object(
  'testes_falhados', (SELECT count(*) FROM t_pos WHERE NOT ok OR ok IS NULL),
  'testes', (SELECT jsonb_agg(jsonb_build_object('t', teste, 'ok', ok, 'd', detalhe) ORDER BY ord) FROM t_pos)) AS pos_f2b;

ROLLBACK;
