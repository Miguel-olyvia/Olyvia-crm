-- =============================================================================
-- TESTE-f2-permissoes.sql — permissões das RPC da Fase 2 com utilizadores reais (só leitura: corre dentro de BEGIN … ROLLBACK)
-- =============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1, DEPOIS de DEMO-f2.sql. Para simular os perfis BMG (ainda sem pessoas
-- associadas), muda TEMPORARIAMENTE o papel da associação da Catarina na BMGest (assistente_comercial → comercial_bmg →
-- gestor_fm); o ROLLBACK final desfaz tudo. Devolve uma linha JSON {caso: resultado}.
-- =============================================================================
BEGIN;
CREATE TEMP TABLE t_res (ord serial, caso text, res text) ON COMMIT DROP;
GRANT ALL ON t_res TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE t_res_ord_seq TO authenticated;

DO $t$
DECLARE
  v_bmgest uuid; v_cat uuid; v_mud uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';
  v_mem uuid; v_role_orig uuid; v_lead uuid; v_v1 uuid;
  v_n bigint; j jsonb;
BEGIN
  SELECT id INTO STRICT v_bmgest FROM public.anew_organizations WHERE name ILIKE 'BMGest,%' AND deleted_at IS NULL;
  SELECT u.auth_user_id, m.id, m.role_id INTO STRICT v_cat, v_mem, v_role_orig
    FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.email = 'catarina.ferreira@bmlar.pt' AND m.organization_id = v_bmgest;
  SELECT id INTO STRICT v_lead FROM public.bmg_oportunidades WHERE demo AND nome LIKE '%Arroios%';
  SELECT id INTO STRICT v_v1 FROM public.bmg_metodo_versoes WHERE demo AND estado = 'rascunho';

  -- 1) Catarina com o papel atual (assistente_comercial, sem bmg.*)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.bmg_ler_leads(v_bmgest); INSERT INTO t_res(caso,res) VALUES ('sem_bmg.ler_leads', 'PASSOU (mal)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('sem_bmg.ler_leads', left(SQLERRM, 60)); END;
  SELECT count(*) INTO v_n FROM public.bmg_oportunidades; INSERT INTO t_res(caso,res) VALUES ('sem_bmg.select_oportunidades', v_n::text);
  EXECUTE 'RESET ROLE';

  -- 2) Mudelar (comercial)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_mud, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.bmg_ler_lead(v_lead); INSERT INTO t_res(caso,res) VALUES ('mudelar.ler_lead', 'PASSOU (mal)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('mudelar.ler_lead', left(SQLERRM, 60)); END;
  SELECT (SELECT count(*) FROM public.bmg_oportunidades) + (SELECT count(*) FROM public.bmg_metodo_versoes)
       + (SELECT count(*) FROM public.bmg_op_orcamentos) + (SELECT count(*) FROM public.bmg_lev_zonas) INTO v_n;
  INSERT INTO t_res(caso,res) VALUES ('mudelar.select_tabelas_f2', v_n::text);
  EXECUTE 'RESET ROLE';

  -- 3) Comercial BMG
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'comercial_bmg')
   WHERE id = v_mem;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  j := public.bmg_ler_leads(v_bmgest);
  INSERT INTO t_res(caso,res) VALUES ('comercial.ler_leads', jsonb_array_length(j -> 'leads') || ' leads, kpis ' || (j -> 'kpis')::text);
  j := public.bmg_ler_lead(v_lead);
  INSERT INTO t_res(caso,res) VALUES ('comercial.ler_lead', 'permissoes ' || (j -> 'permissoes')::text);
  SELECT count(*) INTO v_n FROM public.bmg_oportunidades; INSERT INTO t_res(caso,res) VALUES ('comercial.select_oportunidades', v_n::text);
  BEGIN PERFORM public.bmg_autorizar_margem(v_lead, 'Good', false); INSERT INTO t_res(caso,res) VALUES ('comercial.autorizar_margem', 'PASSOU (mal)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('comercial.autorizar_margem', left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_validar_metodo(v_v1); INSERT INTO t_res(caso,res) VALUES ('comercial.validar_metodo', 'PASSOU (mal)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('comercial.validar_metodo', left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_guardar_parametros(v_v1, '{"desc2": 2.5}'); INSERT INTO t_res(caso,res) VALUES ('comercial.editar_rascunho_metodo', 'ok');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('comercial.editar_rascunho_metodo', left(SQLERRM, 60)); END;
  j := public.bmg_avancar_lead(v_lead);
  INSERT INTO t_res(caso,res) VALUES ('comercial.avancar_arroios', (j ->> 'ok') || ' ' || coalesce((SELECT string_agg(b ->> 'codigo', ',') FROM jsonb_array_elements(j -> 'bloqueios') b), ''));
  BEGIN UPDATE public.bmg_oportunidades SET etapa = 'fecho' WHERE id = v_lead; INSERT INTO t_res(caso,res) VALUES ('comercial.update_direto', 'PASSOU (mal)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('comercial.update_direto', left(SQLERRM, 60)); END;
  BEGIN PERFORM public.bmg_op_calcular(v_lead); INSERT INTO t_res(caso,res) VALUES ('comercial.funcao_interna', 'PASSOU (mal)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('comercial.funcao_interna', left(SQLERRM, 60)); END;
  EXECUTE 'RESET ROLE';

  -- 4) Gestor FM (sem comercial)
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'gestor_fm')
   WHERE id = v_mem;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_cat, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN PERFORM public.bmg_ler_leads(v_bmgest); INSERT INTO t_res(caso,res) VALUES ('gestor_fm.ler_leads', 'PASSOU (mal)');
  EXCEPTION WHEN OTHERS THEN INSERT INTO t_res(caso,res) VALUES ('gestor_fm.ler_leads', left(SQLERRM, 60)); END;
  SELECT count(*) INTO v_n FROM public.bmg_op_orcamentos; INSERT INTO t_res(caso,res) VALUES ('gestor_fm.select_orcamentos', v_n::text);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END;
$t$;

SELECT jsonb_object_agg(caso, res) FROM t_res;
ROLLBACK;
