-- =============================================================================
-- TESTE-bmg-mudelar-intacta.sql — «a Mudelar não mudou», antes e depois de cada migração BMG (só leitura)
-- =============================================================================
-- Só base de RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Corre dentro de BEGIN … ROLLBACK (a personificação usa SET LOCAL ROLE / set_config locais); não escreve nada.
-- Devolve UMA linha (a última instrução antes do ROLLBACK):
--   fn_n, fn_md5    funções de public (prokind f/p) EXCETO as da BMG: nome bmg_* / rpc_bmg_* e as org_* criadas pela BMG
--                   (org_minhas_organizacoes, org_modulo_ativo, rpc_org_contexto). As org_* que já existiam
--                   (org_has_active_access, org_is_own_unparented) CONTAM. Ao criar funções org_* novas, juntá-las à lista.
--   pol_n, pol_md5  pg_policies (todos os esquemas) EXCETO tabelas bmg_* e org_perfil/org_modulos.
--   utilizadores    para 3 contas só da Mudelar (comercial, supervisor de obra, técnico de obra), como authenticated:
--                   contagens visíveis por RLS em warehouses, stocks, stock_movements, purchase_orders, suppliers, products,
--                   pessoas, fleet_vehicles, anew_leads, negocios (tabela inexistente = ignorada) e md5 de get_user_context().
-- Comparar com BASELINE-mudelar-fase0.txt: tudo igual = Mudelar intacta. Nota: o ramo RH é partilhado com outras sessões;
-- uma diferença em fn_md5/pol_md5 pode vir de outra migração aplicada entretanto (ver supabase_migrations.schema_migrations).
-- Fase 1 (20270160100000/110000/120000): todas as funções novas chamam-se bmg_* e todas as tabelas novas bmg_*, por isso
-- já ficam fora pelos padrões acima (sem org_* novas). TESTE-bmg-fase1.sql repete esta mesma medição antes/depois dentro
-- da sua transação. Valores no ramo RH a 15/12/2026, antes da Fase 1: fn_n=2412, pol_n=1477,
-- fn_md5=bc0586b5965d2c0a61ca1fd83d5d4318, pol_md5=65559b36d9dfc80ef3a6239d4017484c.
-- =============================================================================
BEGIN;

CREATE TEMP TABLE t_intacta_users (ord int, uid uuid, papel text, contagens jsonb, ctx_md5 text, ctx_n_perm int) ON COMMIT DROP;

DO $intacta$
DECLARE
  k_tabelas constant text[] := ARRAY['warehouses', 'stocks', 'stock_movements', 'purchase_orders', 'suppliers', 'products',
                                      'pessoas', 'fleet_vehicles', 'anew_leads', 'negocios'];
  v_u    record;
  v_t    text;
  v_n    bigint;
  v_cont jsonb;
  v_ctx  jsonb;
BEGIN
  FOR v_u IN
    SELECT * FROM (VALUES
      (1, '38519017-6ac9-4712-a80a-300a70e9d4e8'::uuid, 'Mudelar/comercial'),
      (2, 'eb32a180-a155-40cb-bb68-a60840a9d24d'::uuid, 'Mudelar/supervisor_de_obra'),
      (3, '7e50ab74-b226-4839-b23c-8ea87d003241'::uuid, 'Mudelar/tecnico_de_obra')
    ) AS x(ord, uid, papel)
  LOOP
    -- a conta tem de continuar a ser só da Mudelar (senão o teste deixa de provar o que diz)
    IF EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
                JOIN public.anew_organizations o ON o.id = m.organization_id
               WHERE u.auth_user_id = v_u.uid AND o.name <> 'Mudelar') THEN
      RAISE EXCEPTION 'A conta % já não é só da Mudelar: escolher outra.', v_u.uid;
    END IF;

    PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u.uid, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    v_cont := '{}'::jsonb;
    FOREACH v_t IN ARRAY k_tabelas LOOP
      IF to_regclass('public.' || v_t) IS NOT NULL THEN
        EXECUTE format('SELECT count(*) FROM public.%I', v_t) INTO v_n;
        v_cont := v_cont || jsonb_build_object(v_t, v_n);
      END IF;
    END LOOP;
    v_ctx := public.get_user_context();
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claims', '', true);

    INSERT INTO t_intacta_users VALUES
      (v_u.ord, v_u.uid, v_u.papel, v_cont, md5(v_ctx::text), jsonb_array_length(coalesce(v_ctx -> 'permissions', '[]'::jsonb)));
  END LOOP;
END;
$intacta$;

SELECT
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
      AND p.proname NOT LIKE 'bmg\_%' AND p.proname NOT LIKE 'rpc\_bmg\_%'
      AND p.proname NOT IN ('org_minhas_organizacoes', 'org_modulo_ativo', 'rpc_org_contexto'))                         AS fn_n,
  (SELECT md5(string_agg(pg_get_functiondef(p.oid), E'\n' ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)))
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
      AND p.proname NOT LIKE 'bmg\_%' AND p.proname NOT LIKE 'rpc\_bmg\_%'
      AND p.proname NOT IN ('org_minhas_organizacoes', 'org_modulo_ativo', 'rpc_org_contexto'))                         AS fn_md5,
  (SELECT count(*) FROM pg_policies
    WHERE tablename NOT LIKE 'bmg\_%' AND tablename NOT IN ('org_perfil', 'org_modulos'))                                AS pol_n,
  (SELECT md5(string_agg(concat_ws('|', schemaname, tablename, policyname, permissive, roles::text, cmd,
                                   coalesce(qual, ''), coalesce(with_check, '')), E'\n'
                         ORDER BY schemaname, tablename, policyname))
     FROM pg_policies
    WHERE tablename NOT LIKE 'bmg\_%' AND tablename NOT IN ('org_perfil', 'org_modulos'))                                AS pol_md5,
  (SELECT jsonb_agg(jsonb_build_object('uid', uid, 'papel', papel, 'contagens', contagens, 'ctx_md5', ctx_md5,
                                       'ctx_n_perm', ctx_n_perm) ORDER BY ord)
     FROM t_intacta_users)                                                                                               AS utilizadores;

ROLLBACK;
