-- =============================================================================
-- POS-f2c.sql — verificação de 20270163200000 (leads avançam com o que falta como aviso). Só base RH, via rhq.ps1.
-- =============================================================================
-- Corre dentro de BEGIN … ROLLBACK: não escreve nada. Para simular os perfis, muda TEMPORARIAMENTE o papel da associação da
-- Catarina na BMGest (comercial_bmg → gestor_fm), como o TESTE-f2-permissoes.sql; o ROLLBACK final desfaz tudo.
-- Usa as leads [DEMO] LD-2026-0001/0002/0004/0006/0009/0010/0011 no estado de 16/12/2026.
-- Devolve uma linha JSON {caso: "OK …" | "FALHOU …"}. Tudo OK = aplicado como desenhado.
-- =============================================================================
BEGIN;
CREATE TEMP TABLE t_res (ord serial, caso text, res text) ON COMMIT DROP;
GRANT ALL ON t_res TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE t_res_ord_seq TO authenticated;

DO $t$
DECLARE
  v_bmgest uuid; v_cat uuid; v_mem uuid; v_mud uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';
  l1 uuid; l2 uuid; l4 uuid; l6 uuid; l9 uuid; l10 uuid; l11 uuid;
  j jsonb; v_t text; v_n bigint; h record; v_hoje date := public.bmg_hoje();

BEGIN
  SELECT id INTO STRICT v_bmgest FROM public.anew_organizations WHERE name ILIKE 'BMGest,%' AND deleted_at IS NULL;
  SELECT u.auth_user_id, m.id INTO STRICT v_cat, v_mem
    FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.email = 'catarina.ferreira@bmlar.pt' AND m.organization_id = v_bmgest;
  SELECT id INTO STRICT l1  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0001';
  SELECT id INTO STRICT l2  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0002';
  SELECT id INTO STRICT l4  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0004';
  SELECT id INTO STRICT l6  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0006';
  SELECT id INTO STRICT l9  FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0009';
  SELECT id INTO STRICT l10 FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0010';
  SELECT id INTO STRICT l11 FROM public.bmg_oportunidades WHERE numero = 'LD-2026-0011';

  -- 0) assinatura e privilégios
  SELECT count(*) INTO v_n FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'bmg_avancar_lead';
  INSERT INTO t_res(caso,res) VALUES ('00.uma_so_assinatura',
    CASE WHEN v_n = 1 AND to_regprocedure('public.bmg_avancar_lead(uuid, boolean)') IS NOT NULL THEN 'OK' ELSE 'FALHOU ' || v_n END);
  INSERT INTO t_res(caso,res) VALUES ('01.privilegios',
    CASE WHEN has_function_privilege('authenticated', 'public.bmg_avancar_lead(uuid, boolean)', 'EXECUTE')
          AND NOT has_function_privilege('anon', 'public.bmg_avancar_lead(uuid, boolean)', 'EXECUTE')
          AND NOT has_function_privilege('authenticated', 'public.bmg_op_bloqueios(uuid, integer)', 'EXECUTE')
         THEN 'OK' ELSE 'FALHOU' END);

  -- Comercial BMG
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'comercial_bmg')
   WHERE id = v_mem;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- 1) LD-0002 (Visita, ficha incompleta): sem o parâmetro recusa e lista
  j := public.bmg_avancar_lead(p_id => l2);
  INSERT INTO t_res(caso,res) VALUES ('10.sem_parametro_recusa_e_lista',
    CASE WHEN (j ->> 'ok')::boolean = false AND (j ->> 'pode_avancar_mesmo_assim')::boolean
              AND j -> 'bloqueios' -> 0 ->> 'codigo' = 'ficha' AND (j -> 'bloqueios' -> 0 ->> 'duro')::boolean = false
              AND (SELECT etapa FROM public.bmg_oportunidades WHERE id = l2) = 'visita_levantamento'
         THEN 'OK ' ELSE 'FALHOU ' END || (j -> 'bloqueios')::text);
  j := public.bmg_ler_lead(l2);
  INSERT INTO t_res(caso,res) VALUES ('11.ler_lead_traz_duro',
    CASE WHEN (j -> 'bloqueios_avancar' -> 0 ->> 'duro') = 'false' THEN 'OK' ELSE 'FALHOU ' || (j -> 'bloqueios_avancar')::text END);

  -- 2) com o parâmetro avança e regista no histórico (utilizador e data)
  j := public.bmg_avancar_lead(l2, true);
  SELECT * INTO h FROM public.bmg_op_historico WHERE oportunidade_id = l2 ORDER BY em DESC LIMIT 1;
  INSERT INTO t_res(caso,res) VALUES ('20.com_parametro_avanca',
    CASE WHEN (j ->> 'ok')::boolean AND j ->> 'etapa' = 'diagnostico' AND jsonb_array_length(j -> 'avisos') = 1
              AND (SELECT etapa FROM public.bmg_oportunidades WHERE id = l2) = 'diagnostico'
         THEN 'OK' ELSE 'FALHOU ' || j::text END);
  INSERT INTO t_res(caso,res) VALUES ('21.historico',
    CASE WHEN h.tipo = 'etapa' AND h.texto LIKE '%avançou com 1 condição por cumprir: Ficha de levantamento%'
              AND h.por = v_cat AND h.por_nome IS NOT NULL AND h.em::date = now()::date
              AND h.etapa_de = 'visita_levantamento' AND h.etapa_para = 'diagnostico'
         THEN 'OK ' ELSE 'FALHOU ' END || coalesce(h.texto, '') || ' · ' || coalesce(h.por_nome, ''));

  -- 3) LD-0006 (visita no futuro + ficha): para o Diagnóstico são avisos; para o Orçamento a visita é dura
  j := public.bmg_avancar_lead(l6, true);
  INSERT INTO t_res(caso,res) VALUES ('30.visita_futura_e_aviso_para_diagnostico',
    CASE WHEN (j ->> 'ok')::boolean AND jsonb_array_length(j -> 'avisos') = 2 THEN 'OK' ELSE 'FALHOU ' || j::text END);
  j := public.bmg_avancar_lead(l6, true);
  INSERT INTO t_res(caso,res) VALUES ('31.visita_dura_para_orcamento',
    CASE WHEN (j ->> 'ok')::boolean = false AND (j ->> 'pode_avancar_mesmo_assim')::boolean = false
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'bloqueios') x WHERE x ->> 'codigo' = 'visita' AND (x ->> 'duro')::boolean)
              AND (SELECT etapa FROM public.bmg_oportunidades WHERE id = l6) = 'diagnostico'
         THEN 'OK' ELSE 'FALHOU ' || j::text END);

  -- 4) ganhar fora do Fecho continua recusado (LD-0010 em Follow-up)
  j := public.bmg_fechar_lead(l10, 'ganha', '{}'::jsonb);
  INSERT INTO t_res(caso,res) VALUES ('40.ganhar_fora_do_fecho',
    CASE WHEN (j ->> 'ok')::boolean = false AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'bloqueios') x WHERE x ->> 'codigo' = 'etapa')
              AND (SELECT resultado FROM public.bmg_oportunidades WHERE id = l10) IS NULL
         THEN 'OK' ELSE 'FALHOU ' || j::text END);

  -- 5) saltar etapas continua recusado
  j := public.bmg_avancar_lead(l1, true);
  INSERT INTO t_res(caso,res) VALUES ('50.mesmo_assim_so_um_passo',
    CASE WHEN j ->> 'etapa' = 'mql' AND (SELECT etapa FROM public.bmg_oportunidades WHERE id = l1) = 'mql' THEN 'OK' ELSE 'FALHOU ' || j::text END);
  BEGIN PERFORM public.bmg_guardar_lead(jsonb_build_object('id', l1, 'etapa', 'fecho'));
    INSERT INTO t_res(caso,res) VALUES ('51.etapa_pelo_guardar_lead', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('51.etapa_pelo_guardar_lead', 'OK ' || left(SQLERRM, 50)); END;
  BEGIN UPDATE public.bmg_oportunidades SET etapa = 'fecho' WHERE id = l1;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    INSERT INTO t_res(caso,res) VALUES ('52.update_direto', CASE WHEN v_n = 0 THEN 'OK 0 linhas' ELSE 'FALHOU (passou)' END);
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('52.update_direto', 'OK ' || left(SQLERRM, 50)); END;
  BEGIN PERFORM public.bmg_avancar_lead(l11, true);
    INSERT INTO t_res(caso,res) VALUES ('53.alem_do_fecho', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('53.alem_do_fecho', CASE WHEN SQLERRM LIKE 'BMG057%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 50)); END;

  -- 6) congelamento na R2: Follow-up sem a proposta apresentada continua recusado, mesmo assim (LD-0009 em Proposta)
  j := public.bmg_avancar_lead(l9, true);
  v_t := j ->> 'etapa';
  j := public.bmg_avancar_lead(l9, true);
  INSERT INTO t_res(caso,res) VALUES ('60.followup_sem_apresentar',
    CASE WHEN v_t = 'r2' AND (j ->> 'ok')::boolean = false
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'bloqueios') x WHERE x ->> 'codigo' = 'apresentada' AND (x ->> 'duro')::boolean)
              AND (SELECT etapa FROM public.bmg_oportunidades WHERE id = l9) = 'r2'
         THEN 'OK' ELSE 'FALHOU ' || v_t || ' ' || j::text END);

  -- 7) SQL como aviso: a visita agenda-se depois de avançar mesmo assim (LD-0004 em R1 com critérios SQL em falta)
  BEGIN PERFORM public.bmg_guardar_lead(jsonb_build_object('id', l4, 'visita_em', v_hoje));
    INSERT INTO t_res(caso,res) VALUES ('70.visita_antes_de_sql', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('70.visita_antes_de_sql', CASE WHEN SQLERRM LIKE 'BMG058%' THEN 'OK ' ELSE 'FALHOU ' END || left(SQLERRM, 50)); END;
  j := public.bmg_avancar_lead(l4, true);
  PERFORM public.bmg_guardar_lead(jsonb_build_object('id', l4, 'visita_em', v_hoje));
  INSERT INTO t_res(caso,res) VALUES ('71.visita_depois_de_avancar',
    CASE WHEN (j ->> 'etapa') = 'sql' AND (SELECT visita_em FROM public.bmg_oportunidades WHERE id = l4) = v_hoje
              AND (public.bmg_ler_lead(l4) -> 'qualificacao' ->> 'pode_agendar_visita')::boolean
         THEN 'OK' ELSE 'FALHOU ' || j::text END);
  EXECUTE 'RESET ROLE';

  -- 8) sem permissão continua recusado (Gestor FM e Mudelar)
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'gestor_fm')
   WHERE id = v_mem;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.bmg_avancar_lead(l6, true);
    INSERT INTO t_res(caso,res) VALUES ('80.gestor_fm', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('80.gestor_fm', 'OK ' || left(SQLERRM, 60)); END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mud, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.bmg_avancar_lead(l6, true);
    INSERT INTO t_res(caso,res) VALUES ('81.mudelar', 'FALHOU (passou)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('81.mudelar', 'OK ' || left(SQLERRM, 60)); END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_res(caso,res) VALUES ('82.ld0006_nao_mexeu',
    CASE WHEN (SELECT etapa FROM public.bmg_oportunidades WHERE id = l6) = 'diagnostico' THEN 'OK' ELSE 'FALHOU' END);
END;
$t$;

SELECT jsonb_object_agg(caso, res ORDER BY ord) FROM t_res;
ROLLBACK;
