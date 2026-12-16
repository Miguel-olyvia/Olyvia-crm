-- =============================================================================
-- POS-f2g.sql — verificação de 20270163600000 (nível único) e 20270163610000 (indicadores de controlo). Só base RH, via rhq.ps1.
-- =============================================================================
-- Corre dentro de BEGIN … ROLLBACK: não escreve nada. Usa a Catarina (passada a comercial_bmg na BMGest, só na transação), o administrador de sistema
-- mais antigo como Direção e a conta Mudelar 38519017…. Leads [DEMO] no estado de 16/12/2026 depois da DEMO-f2g:
-- 0006 (Visita, sem ficha), 0007 (Diagnóstico, S3+S4, Premium), 0008 (Orçamento, S2+S3+S4), 0009 (Fecho, proposta
-- apresentada), 0010 (Follow-up, proposta apresentada); Método v1 [DEMO] validada (sem os ctl*) e v2 [DEMO] em rascunho.
-- Devolve uma linha JSON {caso: "OK …" | "FALHOU …"}.
-- =============================================================================
BEGIN;
CREATE TEMP TABLE t_res (ord serial, caso text, res text) ON COMMIT DROP;
GRANT ALL ON t_res TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE t_res_ord_seq TO authenticated;

DO $t$
DECLARE
  v_bmgest uuid; v_cat uuid; v_mem uuid; v_adm uuid; v_mud uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';
  l6 uuid; l7 uuid; l8 uuid; l9 uuid; l10 uuid;
  q_nivel uuid; v1 uuid; v2 uuid;
  j jsonb; j2 jsonb; c jsonb; v_n integer; v_txt text;
  k_estados constant text[] := ARRAY['dentro', 'abaixo', 'acima', 'sem_dados'];
BEGIN
  SELECT id INTO STRICT v_bmgest FROM public.anew_organizations WHERE name ILIKE 'BMGest,%' AND deleted_at IS NULL;
  -- a Catarina passa TEMPORARIAMENTE a comercial_bmg na BMGest (como POS-f2c; o ROLLBACK final desfaz)
  SELECT u.auth_user_id, m.id INTO STRICT v_cat, v_mem FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.email = 'catarina.ferreira@bmlar.pt' AND m.organization_id = v_bmgest;
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'comercial_bmg')
   WHERE id = v_mem;
  SELECT u.auth_user_id INTO STRICT v_adm FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles ro ON ro.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND ro.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  SELECT id INTO STRICT l6  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0006';
  SELECT id INTO STRICT l7  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0007';
  SELECT id INTO STRICT l8  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0008';
  SELECT id INTO STRICT l9  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0009';
  SELECT id INTO STRICT l10 FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0010';
  SELECT id INTO STRICT q_nivel FROM public.bmg_quest_perguntas WHERE versao_id = public.bmg_quest_versao_lead(l8) AND variavel = 'trans.nivel';
  SELECT id INTO STRICT v1 FROM public.bmg_metodo_versoes WHERE organization_id = v_bmgest AND estado = 'validada';
  SELECT id INTO v2 FROM public.bmg_metodo_versoes WHERE organization_id = v_bmgest AND estado = 'rascunho';

  -- 0) privilégios e estado de partida
  INSERT INTO t_res(caso,res) VALUES ('00.privilegios',
    CASE WHEN NOT has_function_privilege('authenticated', 'public.bmg_op_trg_nivel_da_ficha()', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public.bmg_op_trg_nivel_para_ficha()', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.bmg_op_trg_nivel_da_ficha()', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public.bmg_op_ctl_indicador(text, text, numeric, text, numeric, numeric, boolean, integer)', 'EXECUTE')
          AND has_function_privilege('authenticated', 'public.bmg_ler_lead(uuid)', 'EXECUTE')
         THEN 'OK' ELSE 'FALHOU' END);
  SELECT count(*) INTO v_n FROM public.bmg_oportunidades o
   WHERE (public.bmg_quest_var(o.id, 'trans.nivel') #>> '{}') IS NOT NULL
     AND (public.bmg_quest_var(o.id, 'trans.nivel') #>> '{}') IS DISTINCT FROM o.nivel;
  INSERT INTO t_res(caso,res) VALUES ('01.um_so_nivel_em_todas', CASE WHEN v_n = 0 THEN 'OK' ELSE 'FALHOU ' || v_n END);
  SELECT count(*) INTO v_n FROM public.bmg_oportunidades o, LATERAL public.bmg_op_calcular(o.id) x
   WHERE (x ->> 'disponivel')::boolean AND x ->> 'nivel' IS DISTINCT FROM o.nivel;
  INSERT INTO t_res(caso,res) VALUES ('02.calculo_usa_nivel_da_lead', CASE WHEN v_n = 0 THEN 'OK' ELSE 'FALHOU ' || v_n END);

  -- ------------------------------------------------------------------ B: nível único (como a Catarina)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  -- 10) lead → ficha: mudar o nível da lead (0008, Standard → Premium) muda a resposta da ficha e o preço (+10 %)
  j := public.bmg_ler_orcamento(l8);
  PERFORM public.bmg_guardar_lead(jsonb_build_object('id', l8, 'nivel', 'Premium'));
  j2 := public.bmg_ler_lead(l8);
  INSERT INTO t_res(caso,res) VALUES ('10.lead_para_ficha',
    CASE WHEN j2 #>> '{lead,nivel}' = 'Premium' AND j2 #>> '{levantamento,trans,nivel}' = 'Premium'
          AND j2 #>> '{orcamento,calculo,nivel}' = 'Premium' AND (j2 #>> '{orcamento,calculo,uplift_pct}')::numeric = 10
          AND (j2 #>> '{orcamento,calculo,preco_escolhido}')::numeric > (j ->> 'preco_escolhido')::numeric
         THEN 'OK ' || (j ->> 'preco_escolhido') || ' → ' || (j2 #>> '{orcamento,calculo,preco_escolhido}')
         ELSE 'FALHOU ' || coalesce(j2 #>> '{lead,nivel}', '?') || '/' || coalesce(j2 #>> '{levantamento,trans,nivel}', '?') END);
  -- 11) ficha → lead: responder «Nível do edifício» = Luxury na ficha (RPC nova) muda o nível da lead e fica no histórico
  PERFORM public.bmg_quest_responder(l8, q_nivel, '"luxury"'::jsonb);
  j2 := public.bmg_ler_lead(l8);
  INSERT INTO t_res(caso,res) VALUES ('11.ficha_para_lead',
    CASE WHEN j2 #>> '{lead,nivel}' = 'Luxury' AND j2 #>> '{orcamento,calculo,nivel}' = 'Luxury'
          AND (j2 #>> '{orcamento,calculo,uplift_pct}')::numeric = 20
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(j2 -> 'historico') h WHERE h ->> 'texto' LIKE 'Nível de serviço: Premium → Luxury%')
         THEN 'OK' ELSE 'FALHOU ' || coalesce(j2 #>> '{lead,nivel}', '?') END);
  -- 12) RPC antiga da ficha (trans.nivel) também sincroniza
  PERFORM public.bmg_guardar_levantamento(l8, '{"trans": {"nivel": "Standard"}}'::jsonb);
  EXECUTE 'RESET ROLE';
  INSERT INTO t_res(caso,res) VALUES ('12.rpc_antiga_sincroniza',
    CASE WHEN (SELECT nivel FROM public.bmg_oportunidades WHERE id = l8) = 'Standard' THEN 'OK' ELSE 'FALHOU' END);
  EXECUTE 'SET LOCAL ROLE authenticated';
  -- 13) lead sem resposta na ficha (0006): mudar o nível da lead não responde pela ficha (o gate continua por cumprir)
  PERFORM public.bmg_guardar_lead(jsonb_build_object('id', l6, 'nivel', 'Premium'));
  EXECUTE 'RESET ROLE';
  INSERT INTO t_res(caso,res) VALUES ('13.nao_responde_pela_ficha',
    CASE WHEN (SELECT nivel FROM public.bmg_oportunidades WHERE id = l6) = 'Premium' AND public.bmg_quest_var(l6, 'trans.nivel') IS NULL
         THEN 'OK' ELSE 'FALHOU' END);
  EXECUTE 'SET LOCAL ROLE authenticated';
  -- 14) proposta apresentada (0010): nem a lead nem a ficha mudam de nível (BMG055)
  BEGIN
    PERFORM public.bmg_guardar_lead(jsonb_build_object('id', l10, 'nivel', 'Luxury'));
    INSERT INTO t_res(caso,res) VALUES ('14.bloqueado_lead', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('14.bloqueado_lead', CASE WHEN SQLERRM LIKE 'BMG055%' THEN 'OK' ELSE 'FALHOU ' || SQLERRM END); END;
  BEGIN
    PERFORM public.bmg_quest_responder(l10, q_nivel, '"Luxury"'::jsonb);
    INSERT INTO t_res(caso,res) VALUES ('15.bloqueado_ficha', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('15.bloqueado_ficha', CASE WHEN SQLERRM LIKE 'BMG055%' THEN 'OK' ELSE 'FALHOU ' || SQLERRM END); END;
  -- 16) o orçamento congelado não muda com o nível (0010 lê o congelado)
  INSERT INTO t_res(caso,res) VALUES ('16.congelado_igual',
    CASE WHEN (public.bmg_ler_orcamento(l10) ->> 'congelado')::boolean AND NOT (public.bmg_ler_orcamento(l10) ? 'controlo')
         THEN 'OK ' || (public.bmg_ler_orcamento(l10) ->> 'preco_escolhido') ELSE 'FALHOU' END);
  EXECUTE 'RESET ROLE';

  -- 17) «Ganha» (0009, como a Direção): o edifício nasce com o nível da lead
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    j := public.bmg_fechar_lead(l9, 'ganha', '{"motivo": "POS-f2g"}'::jsonb);
    EXECUTE 'RESET ROLE';
    INSERT INTO t_res(caso,res) VALUES ('17.ganha_nivel_da_lead',
      CASE WHEN (j ->> 'ok')::boolean
                AND (SELECT e.nivel FROM public.bmg_edificios e WHERE e.id = (j ->> 'edificio_id')::uuid)
                    = (SELECT nivel FROM public.bmg_oportunidades WHERE id = l9)
           THEN 'OK ' || (SELECT nivel FROM public.bmg_oportunidades WHERE id = l9) ELSE 'FALHOU ' || j::text END);
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    INSERT INTO t_res(caso,res) VALUES ('17.ganha_nivel_da_lead', 'FALHOU ' || SQLERRM);
  END;

  -- ------------------------------------------------------------------ C: indicadores de controlo
  c := public.bmg_op_calcular(l7);
  INSERT INTO t_res(caso,res) VALUES ('20.controlo_no_calculo',
    CASE WHEN c ? 'controlo' AND (c #>> '{controlo,horas_eti}')::numeric = 160
          AND (c #>> '{controlo,intervalos_por_omissao}')::boolean
          AND (SELECT string_agg(s ->> 'codigo', ',' ORDER BY o) FROM jsonb_array_elements(c #> '{controlo,servicos}') WITH ORDINALITY t(s, o)) = 'S1,S3,S4'
          AND (SELECT bool_and(i ->> 'estado' = ANY (k_estados)) FROM jsonb_array_elements(c #> '{controlo,servicos}') s,
                      LATERAL jsonb_array_elements(s -> 'indicadores') i)
         THEN 'OK' ELSE 'FALHOU ' || coalesce((c -> 'controlo')::text, 'sem controlo') END);
  INSERT INTO t_res(caso,res) VALUES ('21.indicadores_esperados',
    CASE WHEN (SELECT string_agg(s ->> 'codigo' || ':' || (SELECT string_agg(i ->> 'chave', '+' ORDER BY oi) FROM jsonb_array_elements(s -> 'indicadores') WITH ORDINALITY ti(i, oi)), ' ' ORDER BY o)
                 FROM jsonb_array_elements(c #> '{controlo,servicos}') WITH ORDINALITY t(s, o))
              = 'S1:eur_mes_1000m2 S3:horas_mes+eti+preco_m2+custo_m2 S4:horas_mes+eti+eur_h_faturado'
         THEN 'OK' ELSE 'FALHOU' END);
  -- 22) ETI = horas ÷ 160; €/m² = preço do serviço ÷ área; estado bate com o intervalo
  SELECT s INTO j FROM jsonb_array_elements(c #> '{controlo,servicos}') s WHERE s ->> 'codigo' = 'S3';
  INSERT INTO t_res(caso,res) VALUES ('22.contas_s3',
    CASE WHEN abs((j #>> '{indicadores,1,valor}')::numeric - (j #>> '{indicadores,0,valor}')::numeric / 160) < 0.01
          AND abs((j #>> '{indicadores,2,valor}')::numeric
                  - (SELECT (x ->> 'valor_mensal')::numeric FROM jsonb_array_elements(c -> 'contratos_previstos') x WHERE x ->> 'servico_codigo' = 'S3')
                    / (j ->> 'area_m2')::numeric) < 0.01
          AND (j #>> '{indicadores,1,estado}') = CASE WHEN (j #>> '{indicadores,1,valor}')::numeric < (j #>> '{indicadores,1,min}')::numeric THEN 'abaixo'
                                                    WHEN (j #>> '{indicadores,1,valor}')::numeric > (j #>> '{indicadores,1,max}')::numeric THEN 'acima' ELSE 'dentro' END
         THEN 'OK ' || (j -> 'indicadores')::text ELSE 'FALHOU ' || j::text END);
  -- 23) só aviso: apertar todos os intervalos (tudo «acima»/«abaixo») não muda preços, cores, gates nem o resto do cálculo
  BEGIN
    UPDATE public.bmg_metodo_param_def SET valor_omissao = minimo WHERE chave LIKE 'ctl%Max';
    j := public.bmg_op_calcular(l7);
    RAISE EXCEPTION 'SIM' USING DETAIL = jsonb_build_object('c', j,
      'b', (SELECT jsonb_agg(public.bmg_op_bloqueios(l7, k) ORDER BY k) FROM generate_series(0, 10) k))::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_txt = PG_EXCEPTION_DETAIL;
    j := v_txt::jsonb;
    INSERT INTO t_res(caso,res) VALUES ('23.so_aviso',
      CASE WHEN (j -> 'c') - 'controlo' - 'calculado_em' = c - 'controlo' - 'calculado_em'
            AND j -> 'b' = (SELECT jsonb_agg(public.bmg_op_bloqueios(l7, k) ORDER BY k) FROM generate_series(0, 10) k)
            AND (j #> '{c,controlo}') IS DISTINCT FROM (c -> 'controlo')
           THEN 'OK' ELSE 'FALHOU' END);
  END;
  -- 24) sem custos: calc_publico tira os de custo; com custos ficam
  INSERT INTO t_res(caso,res) VALUES ('24.calc_publico',
    CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_op_calc_publico(c, false) #> '{controlo,servicos}') s,
                                 LATERAL jsonb_array_elements(s -> 'indicadores') i WHERE (i ->> 'custo')::boolean)
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_op_calc_publico(c, true) #> '{controlo,servicos}') s,
                             LATERAL jsonb_array_elements(s -> 'indicadores') i WHERE i ->> 'chave' = 'custo_m2')
          AND (SELECT count(*) FROM jsonb_array_elements(public.bmg_op_calc_publico(c, false) #> '{controlo,servicos}') s,
                      LATERAL jsonb_array_elements(s -> 'indicadores') i) = 7
         THEN 'OK' ELSE 'FALHOU' END);
  -- 25) pela RPC: a Catarina (comercial, vê custos pelo bmg.metodo.ver) vê o custo; sem bmg.metodo.ver deixa de ver
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  j := public.bmg_ler_lead(l7);
  EXECUTE 'RESET ROLE';
  DELETE FROM public.anew_role_permissions rp USING public.anew_roles r
   WHERE rp.role_id = r.id AND r.organization_id = v_bmgest AND r.code = 'comercial_bmg' AND rp.permission_code = 'bmg.metodo.ver';
  EXECUTE 'SET LOCAL ROLE authenticated';
  j2 := public.bmg_ler_lead(l7);
  EXECUTE 'RESET ROLE';
  INSERT INTO t_res(caso,res) VALUES ('25.rpc_respeita_custos',
    CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(j #> '{orcamento,calculo,controlo,servicos}') s,
                             LATERAL jsonb_array_elements(s -> 'indicadores') i WHERE i ->> 'chave' = 'custo_m2')
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j2 #> '{orcamento,calculo,controlo,servicos}') s,
                                 LATERAL jsonb_array_elements(s -> 'indicadores') i WHERE (i ->> 'custo')::boolean)
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(j2 #> '{orcamento,calculo,controlo,servicos}') s,
                             LATERAL jsonb_array_elements(s -> 'indicadores') i WHERE i ->> 'chave' = 'preco_m2')
          AND (j2 #>> '{orcamento,calculo,custos_ocultos}')::boolean
         THEN 'OK' ELSE 'FALHOU' END);
  PERFORM set_config('request.jwt.claims', '', true);

  -- ------------------------------------------------------------------ C: parâmetros do Método (como a Direção)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_adm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  j := public.bmg_ler_metodo(v_bmgest, v1);
  INSERT INTO t_res(caso,res) VALUES ('30.validada_usa_omissao',
    CASE WHEN jsonb_array_length(j #> '{versao,parametros}') = 34 AND (j #>> '{versao,em_falta}')::integer = 0
          AND (SELECT bool_and((p ->> 'por_omissao')::boolean AND p -> 'valor' = 'null'::jsonb AND (p ->> 'valor_efetivo')::numeric = (p ->> 'omissao')::numeric)
                 FROM jsonb_array_elements(j #> '{versao,parametros}') p WHERE p ->> 'chave' LIKE 'ctl%')
          AND (SELECT count(*) FROM jsonb_array_elements(j #> '{versao,parametros}') p WHERE p ->> 'grupo' = 'Intervalos de controlo') = 13
         THEN 'OK' ELSE 'FALHOU ' || (j #>> '{versao,em_falta}') END);
  IF v2 IS NOT NULL THEN
    j := public.bmg_ler_metodo(v_bmgest, v2);
    INSERT INTO t_res(caso,res) VALUES ('31.rascunho_tem_os_valores',
      CASE WHEN (SELECT count(*) FROM jsonb_array_elements(j #> '{versao,parametros}') p
                  WHERE p ->> 'chave' LIKE 'ctl%' AND NOT (p ->> 'por_omissao')::boolean AND p ->> 'valor' IS NOT NULL) = 13
           THEN 'OK' ELSE 'FALHOU' END);
    -- 32) fora dos limites do catálogo: recusado
    BEGIN
      PERFORM public.bmg_guardar_parametros(v2, '{"ctlHorasEti": 50}'::jsonb);
      INSERT INTO t_res(caso,res) VALUES ('32.limites_catalogo', 'FALHOU (passou)');
    EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('32.limites_catalogo', CASE WHEN SQLERRM LIKE 'BMG005%' THEN 'OK' ELSE 'FALHOU ' || SQLERRM END); END;
    -- 33) mínimo acima do máximo: não valida
    PERFORM public.bmg_guardar_parametros(v2, '{"ctlS4EurHMin": 30}'::jsonb);
    BEGIN
      PERFORM public.bmg_validar_metodo(v2, 'POS-f2g');
      INSERT INTO t_res(caso,res) VALUES ('33.min_max', 'FALHOU (validou)');
    EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('33.min_max', CASE WHEN SQLERRM LIKE 'BMG053%Intervalos%' THEN 'OK' ELSE 'FALHOU ' || SQLERRM END); END;
    -- 34) apagar um intervalo do rascunho e validar: entra com o valor por omissão; a Direção mudou o máximo do €/h e o
    --     indicador da Embaixada passa a «dentro»; a versão nova deixa de usar valores por omissão
    PERFORM public.bmg_guardar_parametros(v2, '{"ctlS4EurHMin": 14, "ctlS4EurHMax": 30, "ctlS3EtiMax": null}'::jsonb);
    j := public.bmg_validar_metodo(v2, 'POS-f2g');
    EXECUTE 'RESET ROLE';
    c := public.bmg_op_calcular(l7);
    INSERT INTO t_res(caso,res) VALUES ('34.validar_preenche_e_aplica',
      CASE WHEN j ->> 'estado' = 'validada'
            AND (SELECT valor FROM public.bmg_metodo_parametros WHERE versao_id = v2 AND chave = 'ctlS3EtiMax') = 8
            AND (SELECT count(*) FROM public.bmg_metodo_parametros WHERE versao_id = v2) = 34
            AND NOT (c #>> '{controlo,intervalos_por_omissao}')::boolean
            AND (SELECT i ->> 'estado' FROM jsonb_array_elements(c #> '{controlo,servicos}') s, LATERAL jsonb_array_elements(s -> 'indicadores') i
                  WHERE s ->> 'codigo' = 'S4' AND i ->> 'chave' = 'eur_h_faturado') = 'dentro'
            AND (SELECT count(*) FROM public.bmg_metodo_parametros WHERE versao_id = v1) = 21
           THEN 'OK' ELSE 'FALHOU ' || coalesce((c -> 'controlo')::text, '') END);
    EXECUTE 'SET LOCAL ROLE authenticated';
    -- 35) versão nova (copiada da validada) nasce com os 34
    v_n := NULL;
    j := to_jsonb(public.bmg_criar_versao_metodo(v_bmgest, NULL, 'POS-f2g'));
    EXECUTE 'RESET ROLE';
    INSERT INTO t_res(caso,res) VALUES ('35.versao_nova_completa',
      CASE WHEN (SELECT count(*) FROM public.bmg_metodo_parametros WHERE versao_id = (j #>> '{}')::uuid) = 34 THEN 'OK' ELSE 'FALHOU' END);
    EXECUTE 'SET LOCAL ROLE authenticated';
  ELSE
    INSERT INTO t_res(caso,res) VALUES ('31-35.rascunho', 'SALTADO (sem rascunho do Método)');
  END IF;
  EXECUTE 'RESET ROLE';

  -- ------------------------------------------------------------------ Mudelar não vê nada
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mud, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.bmg_ler_lead(l7);
    INSERT INTO t_res(caso,res) VALUES ('40.mudelar_ler_lead', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('40.mudelar_ler_lead', 'OK ' || left(SQLERRM, 60)); END;
  BEGIN
    PERFORM public.bmg_ler_metodo(v_bmgest, NULL);
    INSERT INTO t_res(caso,res) VALUES ('41.mudelar_metodo', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('41.mudelar_metodo', 'OK ' || left(SQLERRM, 60)); END;
  SELECT count(*) INTO v_n FROM public.bmg_metodo_param_def;
  INSERT INTO t_res(caso,res) VALUES ('42.mudelar_catalogo', CASE WHEN v_n = 0 THEN 'OK' ELSE 'FALHOU ' || v_n END);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END;
$t$;

SELECT jsonb_object_agg(caso, res ORDER BY ord) AS resultado FROM t_res;
ROLLBACK;
