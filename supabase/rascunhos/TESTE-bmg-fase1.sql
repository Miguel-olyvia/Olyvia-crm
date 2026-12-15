-- =============================================================================
-- TESTE-bmg-fase1.sql — provas da Fase 1 BMG, tudo dentro de BEGIN … ROLLBACK (nada fica gravado)
-- =============================================================================
-- Só base de RH (uetjghdkwbywbftedtth), via rhq.ps1. Montado por TESTE-bmg-fase1.correr.sh, que substitui os marcadores:
--   @@MIGRACOES@@  → os 4 rascunhos NOVO-2027016010/110/120/130 (sem BEGIN/COMMIT)
--   @@DADOS@@      → DADOS-demo-fase1.sql (sem BEGIN/COMMIT)
--   @@APAGAR@@     → APAGAR-demo-fase1.sql (sem BEGIN/COMMIT)
-- Devolve UMA linha: {falhas, total, resultados[], intacta{antes, depois, igual}}.
-- Personificação: set_config('request.jwt.claims') + SET LOCAL ROLE authenticated (como TESTE-bmg-mudelar-intacta.sql).
-- Contas: 5 contas só da organização de teste «nike» recebem, DENTRO da transação, uma associação BMG com os papéis novos
-- (gestor_fm na BMGest, tecnico_de_manutencao e responsavel_bm24 na BM24, tecnico_de_limpeza e responsavel_bmclean na
-- BMClean); uma 6.ª conta só da nike é a «de fora»; a conta Mudelar/comercial do teste da Mudelar intacta é a Mudelar.
-- Regra provada (20270160130000): só o Responsável (e o FM/concierge da dona) cria; o técnico executa (estado no fluxo,
-- material, notas) mas não cria, não altera campos, não reabre e não prepara estimativas.
-- =============================================================================
BEGIN;

CREATE TEMP TABLE t_res (n serial, teste text, ok boolean, detalhe text) ON COMMIT DROP;
CREATE TEMP TABLE t_snap (fase text, fn_n bigint, fn_md5 text, pol_n bigint, pol_md5 text, utilizadores jsonb) ON COMMIT DROP;
CREATE TEMP TABLE t_ids (k text PRIMARY KEY, v uuid) ON COMMIT DROP;

-- executa p_sql como a conta p_uid (role authenticated); devolve o resultado em texto ou 'ERRO: <mensagem>'
CREATE FUNCTION pg_temp.como(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE p_sql INTO r;
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claims', '{}', true);
    RETURN coalesce(r, '(null)');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'ERRO: ' || SQLERRM;
  END;
END $f$;

CREATE FUNCTION pg_temp.ok(p_teste text, p_ok boolean, p_det text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO t_res (teste, ok, detalhe) VALUES (p_teste, coalesce(p_ok, false), left(p_det, 400));
$f$;

CREATE FUNCTION pg_temp.id(p_k text) RETURNS uuid LANGUAGE sql AS $f$ SELECT v FROM t_ids WHERE k = p_k $f$;

-- «Mudelar intacta» (mesma conta que TESTE-bmg-mudelar-intacta.sql; exclusões bmg_* e org_* da Fase 0)
CREATE FUNCTION pg_temp.snap(p_fase text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  k_tabelas constant text[] := ARRAY['warehouses', 'stocks', 'stock_movements', 'purchase_orders', 'suppliers', 'products',
                                      'pessoas', 'fleet_vehicles', 'anew_leads', 'negocios'];
  v_u record; v_t text; v_n bigint; v_cont jsonb; v_ctx jsonb; v_users jsonb := '[]'::jsonb;
BEGIN
  FOR v_u IN SELECT * FROM (VALUES
      (1, '38519017-6ac9-4712-a80a-300a70e9d4e8'::uuid, 'Mudelar/comercial'),
      (2, 'eb32a180-a155-40cb-bb68-a60840a9d24d'::uuid, 'Mudelar/supervisor_de_obra'),
      (3, '7e50ab74-b226-4839-b23c-8ea87d003241'::uuid, 'Mudelar/tecnico_de_obra')) AS x(ord, uid, papel) ORDER BY 1 LOOP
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
    PERFORM set_config('request.jwt.claims', '{}', true);
    v_users := v_users || jsonb_build_array(jsonb_build_object('uid', v_u.uid, 'papel', v_u.papel, 'contagens', v_cont,
                 'ctx_md5', md5(v_ctx::text), 'ctx_n_perm', jsonb_array_length(coalesce(v_ctx -> 'permissions', '[]'::jsonb))));
  END LOOP;
  INSERT INTO t_snap
  SELECT p_fase,
    (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p') AND p.proname NOT LIKE 'bmg\_%' AND p.proname NOT LIKE 'rpc\_bmg\_%'
        AND p.proname NOT IN ('org_minhas_organizacoes', 'org_modulo_ativo', 'rpc_org_contexto')),
    (SELECT md5(string_agg(pg_get_functiondef(p.oid), E'\n' ORDER BY p.proname, pg_get_function_identity_arguments(p.oid)))
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p') AND p.proname NOT LIKE 'bmg\_%' AND p.proname NOT LIKE 'rpc\_bmg\_%'
        AND p.proname NOT IN ('org_minhas_organizacoes', 'org_modulo_ativo', 'rpc_org_contexto')),
    (SELECT count(*) FROM pg_policies WHERE tablename NOT LIKE 'bmg\_%' AND tablename NOT IN ('org_perfil', 'org_modulos')),
    (SELECT md5(string_agg(concat_ws('|', schemaname, tablename, policyname, permissive, roles::text, cmd, coalesce(qual, ''),
                                     coalesce(with_check, '')), E'\n' ORDER BY schemaname, tablename, policyname))
       FROM pg_policies WHERE tablename NOT LIKE 'bmg\_%' AND tablename NOT IN ('org_perfil', 'org_modulos')),
    v_users;
END $f$;

SELECT pg_temp.snap('antes');

-- @@MIGRACOES@@

-- =============================================================================
-- Parte B: edifícios, visibilidade, ocorrências, gate, material, Mudelar, paginação
-- =============================================================================
DO $b$
DECLARE
  k_fm  constant uuid := 'c49d5947-f11d-4115-94c2-7008714b2f63';   -- nike → gestor_fm (BMGest)
  k_m24 constant uuid := 'cdf7f5f6-d3e6-4034-8331-1a3fd2bd05d7';   -- nike → tecnico_de_manutencao (BM24)
  k_cl  constant uuid := '2cb022af-e95b-4b5a-acad-65336333a908';   -- nike → tecnico_de_limpeza (BMClean)
  k_out constant uuid := '460560eb-0b48-4d25-b5ed-97c61f68a963';   -- só nike
  k_r24 constant uuid := '37069e32-c4ce-47f1-f42f-9e2a89eb92a3';   -- nike → responsavel_bm24 (BM24)
  k_rcl constant uuid := '007a341a-4bce-9626-1efa-4593c7804ea7';   -- nike → responsavel_bmclean (BMClean)
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';   -- Mudelar/comercial
  v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_mudelar uuid; v_nike uuid;
  r text; r2 text; v_ed uuid; v_oc1 uuid; v_oc2 uuid; v_oc3 uuid; v_est uuid;
  v_w24 uuid; v_wcl uuid; v_p uuid; v_p2 uuid; v_un uuid; v_actor uuid; v_mov record; j jsonb;
BEGIN
  SELECT id INTO STRICT v_bmgest  FROM public.anew_organizations WHERE name ILIKE 'BMGest,%' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bm24    FROM public.anew_organizations WHERE name ILIKE 'BM24,%' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bmclean FROM public.anew_organizations WHERE name ILIKE 'BMClean,%' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_mudelar FROM public.anew_organizations WHERE name = 'Mudelar';
  INSERT INTO t_ids VALUES ('bmgest', v_bmgest), ('bm24', v_bm24), ('bmclean', v_bmclean), ('mudelar', v_mudelar);

  -- as 4 contas de teste têm de ser só da nike (senão o teste não prova o que diz)
  IF EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id JOIN public.anew_organizations o ON o.id = m.organization_id
              WHERE u.auth_user_id IN (k_fm, k_m24, k_cl, k_out, k_r24, k_rcl) AND o.name <> 'nike') THEN
    RAISE EXCEPTION 'As contas de teste já não são só da nike: escolher outras.';
  END IF;
  INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status)
  SELECT u.id, x.org, r.id, 'active'
    FROM (VALUES (k_fm, v_bmgest, 'gestor_fm'), (k_m24, v_bm24, 'tecnico_de_manutencao'), (k_cl, v_bmclean, 'tecnico_de_limpeza'),
                 (k_r24, v_bm24, 'responsavel_bm24'), (k_rcl, v_bmclean, 'responsavel_bmclean')) AS x(uid, org, code)
    JOIN public.anew_users u ON u.auth_user_id = x.uid
    JOIN public.anew_roles r ON r.organization_id = x.org AND r.code = x.code AND r.deleted_at IS NULL;
  PERFORM pg_temp.ok('B00 5 associações de teste criadas', (SELECT count(*) FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id
                                                            WHERE u.auth_user_id IN (k_fm, k_m24, k_cl, k_r24, k_rcl) AND m.organization_id IN (v_bmgest, v_bm24, v_bmclean)) = 5, '');
  PERFORM pg_temp.ok('B00b papéis: técnicos com executar e sem criar/editar; responsáveis com criar+editar; concierge com criar',
    (SELECT string_agg(r.code || '=' || (SELECT string_agg(replace(rp.permission_code, 'bmg.ocorrencias.', ''), '+' ORDER BY rp.permission_code)
                                           FROM public.anew_role_permissions rp WHERE rp.role_id = r.id AND rp.permission_code LIKE 'bmg.ocorrencias.%'), ' ' ORDER BY r.code)
       FROM public.anew_roles r WHERE r.organization_id IN (v_bmgest, v_bm24, v_bmclean)
        AND r.code IN ('tecnico_de_manutencao', 'tecnico_de_limpeza', 'responsavel_bm24', 'responsavel_bmclean', 'concierge'))
    = 'concierge=criar+ver responsavel_bm24=criar+editar+executar+ver responsavel_bmclean=criar+editar+executar+ver tecnico_de_limpeza=executar+ver tecnico_de_manutencao=executar+ver',
    (SELECT string_agg(r.code || '=' || (SELECT string_agg(replace(rp.permission_code, 'bmg.ocorrencias.', ''), '+' ORDER BY rp.permission_code)
                                           FROM public.anew_role_permissions rp WHERE rp.role_id = r.id AND rp.permission_code LIKE 'bmg.ocorrencias.%'), ' ' ORDER BY r.code)
       FROM public.anew_roles r WHERE r.organization_id IN (v_bmgest, v_bm24, v_bmclean)
        AND r.code IN ('tecnico_de_manutencao', 'tecnico_de_limpeza', 'responsavel_bm24', 'responsavel_bmclean', 'concierge')));

  -- ---------------------------------------------------------------- edifício
  r := pg_temp.como(k_fm, format('SELECT public.bmg_guardar_edificio(%L::jsonb)::text', jsonb_build_object(
         'organization_id', v_bmgest, 'nome', 'TESTE Edifício Fase 1', 'morada', 'Rua de Teste 1, Lisboa', 'pisos', 3, 'caves', 1,
         'nivel', 'Premium', 'tipo', 'Escritórios', 'concierge', true, 'lat', 38.72, 'lng', -9.14)));
  PERFORM pg_temp.ok('B01 FM cria edifício', r !~ '^ERRO', r);
  v_ed := CASE WHEN r ~ '^ERRO' THEN NULL ELSE r::uuid END;
  INSERT INTO t_ids VALUES ('ed', v_ed);
  PERFORM pg_temp.ok('B02 espaços base (1 cave + rc + 3 pisos + cobertura + máquinas + elevador = 8)',
                     (SELECT count(*) FROM public.bmg_espacos WHERE edificio_id = v_ed) = 8,
                     (SELECT count(*)::text FROM public.bmg_espacos WHERE edificio_id = v_ed));
  r := pg_temp.como(k_fm, format('SELECT public.bmg_ligar_empresa(%L, %L, %L)::text', v_ed, v_bmclean, 'manutencao'));
  PERFORM pg_temp.ok('B03 ligar BMClean como manutenção é recusado (BMG007)', r LIKE 'ERRO: BMG007%', r);
  r := pg_temp.como(k_fm, format('SELECT public.bmg_ligar_empresa(%L, %L, %L)::text', v_ed, v_bm24, 'manutencao'));
  r2 := pg_temp.como(k_fm, format('SELECT public.bmg_ligar_empresa(%L, %L, %L)::text', v_ed, v_bmclean, 'limpeza'));
  PERFORM pg_temp.ok('B04 FM liga BM24 (manutenção) e BMClean (limpeza)', r !~ '^ERRO' AND r2 !~ '^ERRO', r || ' / ' || r2);
  r := pg_temp.como(k_fm, format('SELECT public.bmg_desligar_empresa(%L, %L)::text', v_ed, v_bmgest));
  PERFORM pg_temp.ok('B05 desligar a dona é recusado (BMG008)', r LIKE 'ERRO: BMG008%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_guardar_edificio(%L::jsonb)::text', jsonb_build_object('organization_id', v_bmgest, 'nome', 'X', 'morada', 'Y')));
  PERFORM pg_temp.ok('B06 técnico BM24 não cria edifícios (BMG002)', r LIKE 'ERRO: BMG002%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_guardar_edificio(%L::jsonb)::text', jsonb_build_object('id', v_ed, 'nome', 'Mudado')));
  PERFORM pg_temp.ok('B07 técnico BM24 não altera o edifício (BMG002)', r LIKE 'ERRO: BMG002%', r);

  -- ---------------------------------------------------------------- visibilidade dos edifícios (RLS e carteira)
  PERFORM pg_temp.ok('B10 FM vê o edifício (RLS)', pg_temp.como(k_fm, 'SELECT count(*)::text FROM public.bmg_edificios') = '1', pg_temp.como(k_fm, 'SELECT count(*)::text FROM public.bmg_edificios'));
  PERFORM pg_temp.ok('B11 BM24 vê o edifício ligado (RLS)', pg_temp.como(k_m24, 'SELECT count(*)::text FROM public.bmg_edificios') = '1', '');
  PERFORM pg_temp.ok('B12 BMClean vê o edifício ligado (RLS)', pg_temp.como(k_cl, 'SELECT count(*)::text FROM public.bmg_edificios') = '1', '');
  PERFORM pg_temp.ok('B13 Mudelar não vê nada (RLS edifícios/espaços)',
                     pg_temp.como(k_mud, 'SELECT (SELECT count(*) FROM public.bmg_edificios) + (SELECT count(*) FROM public.bmg_espacos) + (SELECT count(*) FROM public.bmg_edificio_orgs)')::int = 0, '');
  PERFORM pg_temp.ok('B14 conta de fora não vê nada (RLS)', pg_temp.como(k_out, 'SELECT count(*)::text FROM public.bmg_edificios') = '0', '');
  r := pg_temp.como(k_m24, format('SELECT (public.bmg_ler_carteira(%L) ->> ''total'')', v_bm24));
  PERFORM pg_temp.ok('B15 carteira BM24 = 1', r = '1', r);
  r := pg_temp.como(k_mud, format('SELECT (public.bmg_ler_carteira(%L) ->> ''total'') || ''/'' || (public.bmg_ler_carteira(%L) ->> ''total'')', v_mudelar, v_bmgest));
  PERFORM pg_temp.ok('B16 carteira Mudelar = 0 (na Mudelar e pedindo a BMGest)', r = '0/0', r);
  r := pg_temp.como(k_cl, format('SELECT jsonb_array_length(public.bmg_ler_carteira(%L) -> ''itens'' -> 0 -> ''empresas'')::text || '' '' || (public.bmg_ler_carteira(%L) -> ''itens'' -> 0 -> ''servicos'')::text', v_bmclean, v_bmclean));
  PERFORM pg_temp.ok('B17 carteira traz 3 empresas e serviços limpeza/manutencao/concierge', r = '3 ["concierge", "limpeza", "manutencao"]', r);

  -- ---------------------------------------------------------------- ocorrências
  r := pg_temp.como(k_fm, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object(
         'edificio_id', v_ed, 'organization_id', v_bm24, 'titulo', 'Elevador parado (teste)', 'tipo', 'corretiva', 'prioridade', 'alta',
         'origem', 'concierge', 'sla_horas', 4)));
  PERFORM pg_temp.ok('B20 FM despacha uma corretiva para a BM24', r !~ '^ERRO', r);
  v_oc1 := CASE WHEN r ~ '^ERRO' THEN NULL ELSE r::uuid END;
  r := pg_temp.como(k_m24, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object(
         'edificio_id', v_ed, 'organization_id', v_bm24, 'titulo', 'Lâmpada fundida (teste)', 'sla_horas', 48)));
  PERFORM pg_temp.ok('B21 técnico BM24 NÃO cria ocorrências (BMG002)', r LIKE 'ERRO: BMG002%', r);
  r := pg_temp.como(k_r24, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object(
         'edificio_id', v_ed, 'organization_id', v_bm24, 'titulo', 'Lâmpada fundida (teste)', 'sla_horas', 48)));
  PERFORM pg_temp.ok('B21b Responsável BM24 cria a ocorrência da BM24', r !~ '^ERRO', r);
  v_oc2 := CASE WHEN r ~ '^ERRO' THEN NULL ELSE r::uuid END;
  r := pg_temp.como(k_cl, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object(
         'edificio_id', v_ed, 'organization_id', v_bmclean, 'titulo', 'X')));
  PERFORM pg_temp.ok('B22 técnico BMClean NÃO cria ocorrências (BMG002)', r LIKE 'ERRO: BMG002%', r);
  r := pg_temp.como(k_rcl, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object(
         'edificio_id', v_ed, 'organization_id', v_bmclean, 'titulo', 'Mancha no hall (teste)', 'prioridade', 'baixa')));
  PERFORM pg_temp.ok('B22b Responsável BMClean cria a ocorrência da BMClean', r !~ '^ERRO', r);
  v_oc3 := CASE WHEN r ~ '^ERRO' THEN NULL ELSE r::uuid END;
  INSERT INTO t_ids VALUES ('oc1', v_oc1), ('oc2', v_oc2), ('oc3', v_oc3);
  r := pg_temp.como(k_rcl, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object(
         'edificio_id', v_ed, 'organization_id', v_bm24, 'titulo', 'X')));
  PERFORM pg_temp.ok('B23 Responsável BMClean não abre ocorrências em nome da BM24 (BMG002)', r LIKE 'ERRO: BMG002%', r);
  PERFORM pg_temp.ok('B24 numeração OC-AAAA-nnnn por empresa', (SELECT numero FROM public.bmg_ocorrencias WHERE id = v_oc3) ~ '^OC-[0-9]{4}-0001$'
                     AND (SELECT numero FROM public.bmg_ocorrencias WHERE id = v_oc2) ~ '^OC-[0-9]{4}-0002$',
                     (SELECT string_agg(numero, ',' ORDER BY numero) FROM public.bmg_ocorrencias));

  PERFORM pg_temp.ok('B25 BMClean só vê a sua ocorrência (RLS)', pg_temp.como(k_cl, 'SELECT count(*)::text FROM public.bmg_ocorrencias') = '1', '');
  PERFORM pg_temp.ok('B26 BM24 só vê as suas 2 (RLS)', pg_temp.como(k_m24, 'SELECT count(*)::text FROM public.bmg_ocorrencias') = '2', '');
  PERFORM pg_temp.ok('B27 FM (dona) vê as 3 (ver_grupo_edificio)', pg_temp.como(k_fm, 'SELECT count(*)::text FROM public.bmg_ocorrencias') = '3', '');
  PERFORM pg_temp.ok('B28 Mudelar e de fora não veem ocorrências',
                     pg_temp.como(k_mud, 'SELECT count(*)::text FROM public.bmg_ocorrencias') = '0' AND pg_temp.como(k_out, 'SELECT count(*)::text FROM public.bmg_ocorrencias') = '0', '');
  r := pg_temp.como(k_fm, format('SELECT (SELECT string_agg((x ->> ''empresa'') || '':'' || (x ->> ''pode_editar''), '','' ORDER BY x ->> ''empresa'') FROM jsonb_array_elements(public.bmg_ler_edificio(%L) -> ''ocorrencias'') x)', v_ed));
  PERFORM pg_temp.ok('B29 FM vê as das filhas só de leitura (pode_editar=false)', r = 'BM24:false,BM24:false,BMClean:false', r);
  r := pg_temp.como(k_cl, format('SELECT jsonb_array_length(public.bmg_ler_edificio(%L) -> ''ocorrencias'')::text', v_ed));
  PERFORM pg_temp.ok('B30 ficha do edifício na BMClean: 1 ocorrência', r = '1', r);
  r := pg_temp.como(k_fm, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''resolvida'')::text', v_oc3));
  PERFORM pg_temp.ok('B31 FM não muda o estado da ocorrência da BMClean (BMG002)', r LIKE 'ERRO: BMG002%', r);

  -- só leitura com ver_grupo_edificio dado à BM24 (dentro da transação) e retirado a seguir
  INSERT INTO public.anew_role_permissions (role_id, permission_code)
  SELECT id, 'bmg.ocorrencias.ver_grupo_edificio' FROM public.anew_roles WHERE organization_id = v_bm24 AND code = 'tecnico_de_manutencao';
  r := pg_temp.como(k_m24, format('SELECT (public.bmg_ler_ocorrencias(%L, ''{"estado":"todas"}''::jsonb) ->> ''total'') || '' '' || (SELECT string_agg((x ->> ''empresa'') || '':'' || (x ->> ''pode_executar'') || ''/'' || (x ->> ''pode_editar''), '','' ORDER BY x ->> ''empresa'', x ->> ''numero'') FROM jsonb_array_elements(public.bmg_ler_ocorrencias(%L, ''{"estado":"todas"}''::jsonb) -> ''itens'') x)', v_bm24, v_bm24));
  PERFORM pg_temp.ok('B32 BM24 com ver_grupo_edificio vê a da BMClean só de leitura (executar/editar)', r = '3 BM24:true/false,BM24:true/false,BMClean:false/false', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''resolvida'')::text', v_oc3));
  PERFORM pg_temp.ok('B33 … e não a pode alterar (BMG002)', r LIKE 'ERRO: BMG002%', r);
  DELETE FROM public.anew_role_permissions WHERE permission_code = 'bmg.ocorrencias.ver_grupo_edificio'
     AND role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bm24 AND code = 'tecnico_de_manutencao');
  PERFORM pg_temp.ok('B34 sem a permissão volta a não ver a da BMClean', pg_temp.como(k_m24, 'SELECT count(*)::text FROM public.bmg_ocorrencias') = '2', '');

  -- ---------------------------------------------------------------- gate da corretiva
  r := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc1));
  PERFORM pg_temp.ok('B40 corretiva sem estimativa aprovada não passa a em curso (BMG010)', r LIKE 'ERRO: BMG010%', r);
  BEGIN
    UPDATE public.bmg_ocorrencias SET estado = 'resolvida', resolvida_em = now() WHERE id = v_oc1;
    PERFORM pg_temp.ok('B41 gatilho bloqueia UPDATE direto (como postgres)', false, 'passou');
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.ok('B41 gatilho bloqueia UPDATE direto (como postgres)', SQLERRM LIKE 'BMG010%', SQLERRM);
  END;
  r := pg_temp.como(k_r24, format('SELECT public.bmg_guardar_estimativa(%L::jsonb)::text', jsonb_build_object('ocorrencia_id', v_oc2, 'valor', 10)));
  PERFORM pg_temp.ok('B42 estimativa num pedido é recusada (BMG013)', r LIKE 'ERRO: BMG013%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_guardar_estimativa(%L::jsonb)::text', jsonb_build_object('ocorrencia_id', v_oc1, 'valor', 480, 'enviar', true)));
  PERFORM pg_temp.ok('B42b técnico não prepara estimativas (BMG002)', r LIKE 'ERRO: BMG002%', r);
  r := pg_temp.como(k_r24, format('SELECT public.bmg_guardar_estimativa(%L::jsonb)::text', jsonb_build_object('ocorrencia_id', v_oc1, 'valor', 480, 'enviar', true)));
  PERFORM pg_temp.ok('B43 Responsável BM24 envia a estimativa', r !~ '^ERRO', r);
  v_est := CASE WHEN r ~ '^ERRO' THEN NULL ELSE r::uuid END;
  r := pg_temp.como(k_m24, format('SELECT public.bmg_aprovar_estimativa(%L, true)::text', v_est));
  PERFORM pg_temp.ok('B44 técnico BM24 não regista a aprovação do cliente (BMG002)', r LIKE 'ERRO: BMG002%', r);
  r := pg_temp.como(k_fm, format('SELECT (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_aprovar'')', v_oc1));
  PERFORM pg_temp.ok('B45 FM vê pode_aprovar=true', r = 'true', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc1));
  PERFORM pg_temp.ok('B46 estimativa só enviada continua a bloquear (BMG010)', r LIKE 'ERRO: BMG010%', r);
  r := pg_temp.como(k_fm, format('SELECT public.bmg_aprovar_estimativa(%L, true, ''Aprovada por email'')::text', v_est));
  PERFORM pg_temp.ok('B47 FM (dona) regista a aprovação', r !~ '^ERRO', r);
  r := pg_temp.como(k_r24, format('SELECT public.bmg_guardar_estimativa(%L::jsonb)::text', jsonb_build_object('id', v_est, 'valor', 1)));
  PERFORM pg_temp.ok('B48 estimativa aprovada não muda (BMG011)', r LIKE 'ERRO: BMG011%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'', ''Arranque'')::text', v_oc1));
  PERFORM pg_temp.ok('B49 com a estimativa aprovada passa a em curso', r !~ '^ERRO' AND (SELECT estado FROM public.bmg_ocorrencias WHERE id = v_oc1) = 'em_curso', r);
  PERFORM pg_temp.ok('B50 eventos registados (criada, estimativa, aprovação, estado)',
                     (SELECT count(DISTINCT tipo) FROM public.bmg_ocorrencia_eventos WHERE ocorrencia_id = v_oc1) = 4,
                     (SELECT string_agg(tipo, ',' ORDER BY em) FROM public.bmg_ocorrencia_eventos WHERE ocorrencia_id = v_oc1));

  -- ---------------------------------------------------------------- executar vs editar
  r := pg_temp.como(k_m24, format('SELECT public.bmg_editar_ocorrencia(%L, ''{"titulo":"Mudado","prioridade":"baixa"}''::jsonb)::text', v_oc1));
  PERFORM pg_temp.ok('B51 técnico BM24 não altera campos (BMG002)', r LIKE 'ERRO: BMG002%', r);
  r := pg_temp.como(k_r24, format('SELECT public.bmg_editar_ocorrencia(%L, ''{"prioridade":"alta","sla_horas":8}''::jsonb)::text', v_oc2));
  PERFORM pg_temp.ok('B52 Responsável BM24 altera campos', r !~ '^ERRO' AND (SELECT sla_horas FROM public.bmg_ocorrencias WHERE id = v_oc2) = 8, r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_nota_ocorrencia(%L, ''Peça encomendada'')::text', v_oc1));
  PERFORM pg_temp.ok('B53 técnico BM24 regista nota', r !~ '^ERRO' AND EXISTS (SELECT 1 FROM public.bmg_ocorrencia_eventos WHERE ocorrencia_id = v_oc1 AND tipo = 'nota'), r);
  r := pg_temp.como(k_m24, format('SELECT (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_executar'') || ''/'' || (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_editar'')', v_oc1, v_oc1));
  PERFORM pg_temp.ok('B54 técnico: pode_executar=true, pode_editar=false', r = 'true/false', r);
  r := pg_temp.como(k_r24, format('SELECT (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_executar'') || ''/'' || (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_editar'')', v_oc1, v_oc1));
  PERFORM pg_temp.ok('B55 Responsável: pode_executar=true, pode_editar=true', r = 'true/true', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc2));
  r2 := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''aberta'')::text', v_oc2));
  PERFORM pg_temp.ok('B56 técnico avança no fluxo mas não recua (BMG002 «reabrir»)', r !~ '^ERRO' AND r2 LIKE 'ERRO: BMG002%reabrir%', r || ' / ' || r2);
  r := pg_temp.como(k_r24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''aberta'', ''Afinal falta peça'')::text', v_oc2));
  PERFORM pg_temp.ok('B57 Responsável recua o estado', r !~ '^ERRO' AND (SELECT estado FROM public.bmg_ocorrencias WHERE id = v_oc2) = 'aberta', r);
  r := pg_temp.como(k_cl, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc3));
  r2 := pg_temp.como(k_cl, format('SELECT public.bmg_editar_ocorrencia(%L, ''{"titulo":"X"}''::jsonb)::text', v_oc3));
  PERFORM pg_temp.ok('B58 técnico BMClean executa (em curso) mas não altera campos', r !~ '^ERRO' AND r2 LIKE 'ERRO: BMG002%', r || ' / ' || r2);
  r := pg_temp.como(k_r24, format('SELECT (public.bmg_ler_edificio(%L) -> ''permissoes'')::text', v_ed));
  r2 := pg_temp.como(k_m24, format('SELECT (public.bmg_ler_edificio(%L) -> ''permissoes'' ->> ''criar_ocorrencia'')', v_ed));
  PERFORM pg_temp.ok('B59 ficha: Responsável pode criar, técnico não', r LIKE '%"criar_ocorrencia": true%' AND r2 = 'false', r2);

  -- ---------------------------------------------------------------- material (armazéns temporários, criados aqui)
  v_actor := (SELECT u.id FROM public.anew_users u WHERE u.auth_user_id = k_m24);
  INSERT INTO public.uom (code, description, organization_id) VALUES ('un', 'teste', v_bm24) RETURNING id INTO v_un;
  INSERT INTO public.products (sku, name, organization_id, created_by, uom_id, manages_stock) VALUES ('TESTE-BMG-P1', 'Peça de teste', v_bm24, v_actor, v_un, true) RETURNING id INTO v_p;
  INSERT INTO public.products (sku, name, organization_id, created_by, manages_stock) VALUES ('TESTE-BMG-P2', 'Membrana de teste (m²)', v_bm24, v_actor, true) RETURNING id INTO v_p2;
  INSERT INTO public.warehouses (organization_id, name, code, is_active, serves_customers, is_vehicle, created_by)
  VALUES (v_bm24, 'Carrinha de teste', 'TESTE-W24', true, false, true, v_actor) RETURNING id INTO v_w24;
  INSERT INTO public.warehouses (organization_id, name, code, is_active, serves_customers, is_vehicle, created_by)
  VALUES (v_bmclean, 'Arrecadação de teste', 'TESTE-WCL', true, false, false, v_actor) RETURNING id INTO v_wcl;
  INSERT INTO public.stock_movements (organization_id, product_id, warehouse_id, movement_type, quantity, document_number, document_type, unit_cost_at_time, created_by)
  VALUES (v_bm24, v_p, v_w24, 'entrada', 10, 'TESTE-ENT', 'ajuste', 5, v_actor), (v_bm24, v_p2, v_w24, 'entrada', 5, 'TESTE-ENT', 'ajuste', 12.4, v_actor);
  INSERT INTO t_ids VALUES ('w24', v_w24), ('p', v_p);

  r := pg_temp.como(k_m24, format('SELECT (SELECT string_agg(x ->> ''codigo'', '','') FROM jsonb_array_elements(public.bmg_armazens_ocorrencia(%L)) x)', v_oc1));
  PERFORM pg_temp.ok('B60 armazéns da ocorrência = os da BM24', r = 'TESTE-W24', r);
  r := pg_temp.como(k_cl, format('SELECT public.bmg_armazens_ocorrencia(%L)::text', v_oc1));
  PERFORM pg_temp.ok('B61 BMClean não lista armazéns numa ocorrência da BM24', r = '[]', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 2)::text', v_oc1, v_w24, v_p));
  PERFORM pg_temp.ok('B62 técnico BM24 (sem inventory.edit) aplica 2 un.', r !~ '^ERRO', r);
  SELECT * INTO v_mov FROM public.stock_movements WHERE reference_id = v_oc1 ORDER BY created_at DESC LIMIT 1;
  PERFORM pg_temp.ok('B63 movimento igual ao do inventário: saida/ajuste, documento OC-…, referência = ocorrência, org BM24',
                     v_mov.movement_type = 'saida' AND v_mov.document_type = 'ajuste' AND v_mov.document_number = (SELECT numero FROM public.bmg_ocorrencias WHERE id = v_oc1)
                     AND v_mov.quantity = 2 AND v_mov.organization_id = v_bm24 AND v_mov.balance_after = 8,
                     concat_ws(' ', v_mov.movement_type, v_mov.document_type, v_mov.document_number, v_mov.quantity, v_mov.balance_after));
  PERFORM pg_temp.ok('B64 stock desceu de 10 para 8', (SELECT quantity FROM public.stocks WHERE product_id = v_p AND warehouse_id = v_w24) = 8, '');
  PERFORM pg_temp.ok('B65 material com custo médio 5 e ligado ao movimento',
                     (SELECT custo_unit = 5 AND stock_movement_id = v_mov.id FROM public.bmg_ocorrencia_material WHERE ocorrencia_id = v_oc1 AND product_id = v_p), '');
  r := pg_temp.como(k_m24, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 1)::text', v_oc1, v_wcl, v_p));
  PERFORM pg_temp.ok('B66 armazém de outra empresa recusado (BMG020)', r LIKE 'ERRO: BMG020%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 100)::text', v_oc1, v_w24, v_p));
  PERFORM pg_temp.ok('B67 mais do que o stock recusado (BMG021)', r LIKE 'ERRO: BMG021%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 1.5)::text', v_oc1, v_w24, v_p));
  PERFORM pg_temp.ok('B68 decimais numa unidade contável recusados (BMG022)', r LIKE 'ERRO: BMG022%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 1.5)::text', v_oc1, v_w24, v_p2));
  PERFORM pg_temp.ok('B69 decimais aceites numa unidade mensurável', r !~ '^ERRO', r);
  r := pg_temp.como(k_cl, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 1)::text', v_oc1, v_w24, v_p));
  PERFORM pg_temp.ok('B70 BMClean não aplica material numa ocorrência da BM24 (BMG002)', r LIKE 'ERRO: BMG002%', r);
  r := pg_temp.como(k_m24, 'SELECT count(custo_unit)::text FROM public.bmg_ocorrencia_material');
  PERFORM pg_temp.ok('B71 custo_unit não se lê diretamente', r LIKE 'ERRO:%permission denied%', r);
  r := pg_temp.como(k_m24, format('SELECT (public.bmg_ler_ocorrencia(%L) -> ''material'' -> 0 ->> ''custo_unit'') IS NULL', v_oc1));
  PERFORM pg_temp.ok('B72 RPC não devolve custo sem bmg.custos.ver', r = 'true', r);
  r := pg_temp.como(k_m24, format('SELECT (public.bmg_stock_armazem(%L, %L) -> ''itens'')::text', v_oc1, v_w24));
  PERFORM pg_temp.ok('B73 stock do armazém: livre 8 e inteiro', r LIKE '%"livre": 8%' AND r LIKE '%"inteiro": true%', r);
  r := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''resolvida'')::text', v_oc1));
  r2 := pg_temp.como(k_m24, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 1)::text', v_oc1, v_w24, v_p));
  PERFORM pg_temp.ok('B74 resolvida: sem material (BMG023)', r !~ '^ERRO' AND r2 LIKE 'ERRO: BMG023%', r || ' / ' || r2);

  -- ---------------------------------------------------------------- Mudelar e de fora não escrevem
  r := pg_temp.como(k_mud, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object('edificio_id', v_ed, 'organization_id', v_mudelar, 'titulo', 'X')));
  PERFORM pg_temp.ok('B80 Mudelar não cria ocorrências (BMG00x)', r ~ '^ERRO: BMG00[234]', r);
  r := pg_temp.como(k_mud, format('INSERT INTO public.bmg_edificios (organization_id, nome, morada) VALUES (%L, ''X'', ''Y'') RETURNING id::text', v_mudelar));
  PERFORM pg_temp.ok('B81 Mudelar: INSERT direto recusado', r LIKE 'ERRO:%permission denied%', r);
  r := pg_temp.como(k_mud, format('SELECT public.bmg_guardar_edificio(%L::jsonb)::text', jsonb_build_object('organization_id', v_mudelar, 'nome', 'X', 'morada', 'Y')));
  PERFORM pg_temp.ok('B82 Mudelar: criar edifício na Mudelar recusado (BMG003)', r LIKE 'ERRO: BMG003%', r);
  r := pg_temp.como(k_mud, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 1)::text', v_oc2, v_w24, v_p));
  PERFORM pg_temp.ok('B83 Mudelar: material recusado', r ~ '^ERRO: BMG00[23]', r);
  BEGIN
    INSERT INTO public.bmg_edificios (organization_id, nome, morada) VALUES (v_mudelar, 'X', 'Y');
    PERFORM pg_temp.ok('B84 gatilho do módulo recusa a Mudelar mesmo como postgres', false, 'passou');
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.ok('B84 gatilho do módulo recusa a Mudelar mesmo como postgres', SQLERRM LIKE 'BMG003%', SQLERRM);
  END;
  r := pg_temp.como(k_out, format('SELECT public.bmg_ler_edificio(%L)::text', v_ed));
  PERFORM pg_temp.ok('B85 conta de fora: ficha do edifício = não encontrado (BMG004)', r LIKE 'ERRO: BMG004%', r);
  r := pg_temp.como(k_out, 'SELECT public.bmg_pessoas_resumo(' || quote_literal(v_bm24) || ')::text');
  PERFORM pg_temp.ok('B86 conta de fora: pessoas da BM24 = []', r = '[]', r);

  -- ---------------------------------------------------------------- paginação das ocorrências
  r  := pg_temp.como(k_fm, format('SELECT (public.bmg_ler_ocorrencias(%L, ''{"estado":"todas"}''::jsonb, 1, 0) -> ''itens'' -> 0 ->> ''id'')', v_bmgest));
  r2 := pg_temp.como(k_fm, format('SELECT (public.bmg_ler_ocorrencias(%L, ''{"estado":"todas"}''::jsonb, 1, 1) -> ''itens'' -> 0 ->> ''id'')', v_bmgest));
  PERFORM pg_temp.ok('B90 paginação 1+1 dá ocorrências diferentes', r IS DISTINCT FROM r2 AND r !~ '^ERRO' AND r2 !~ '^ERRO', r || ' / ' || r2);
  r := pg_temp.como(k_fm, format('SELECT (public.bmg_ler_ocorrencias(%L, ''{"estado":"todas"}''::jsonb, 500, 0) ->> ''limite'') || '' '' || (public.bmg_ler_ocorrencias(%L, ''{"estado":"todas"}''::jsonb) ->> ''total'')', v_bmgest, v_bmgest));
  PERFORM pg_temp.ok('B91 limite máximo 200; total 3', r = '200 3', r);
END;
$b$;

-- =============================================================================
-- Parte C: dados de demonstração
-- =============================================================================
-- @@DADOS@@

DO $c$
DECLARE
  k_fm  constant uuid := 'c49d5947-f11d-4115-94c2-7008714b2f63';
  k_m24 constant uuid := 'cdf7f5f6-d3e6-4034-8331-1a3fd2bd05d7';
  k_cl  constant uuid := '2cb022af-e95b-4b5a-acad-65336333a908';
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';
  r text; r2 text; r3 text; v_oc uuid; v_wh uuid; v_p uuid; v_q0 numeric;
BEGIN
  PERFORM pg_temp.ok('C01 demo: 5 edifícios, 20 equipamentos, 10 inspeções, 19 ocorrências',
    (SELECT count(*) FROM public.bmg_edificios WHERE demo) = 5 AND (SELECT count(*) FROM public.bmg_equipamentos WHERE demo) = 20
    AND (SELECT count(*) FROM public.bmg_inspecoes WHERE demo) = 10 AND (SELECT count(*) FROM public.bmg_ocorrencias WHERE demo) = 19,
    concat_ws(' ', (SELECT count(*) FROM public.bmg_edificios WHERE demo), (SELECT count(*) FROM public.bmg_equipamentos WHERE demo),
              (SELECT count(*) FROM public.bmg_inspecoes WHERE demo), (SELECT count(*) FROM public.bmg_ocorrencias WHERE demo)));
  PERFORM pg_temp.ok('C02 demo: os 3 estados, 2 corretivas com estimativa enviada e 2 aprovadas',
    (SELECT count(DISTINCT estado) FROM public.bmg_ocorrencias WHERE demo) = 3
    AND (SELECT count(*) FROM public.bmg_estimativas WHERE demo AND estado = 'enviada') = 2
    AND (SELECT count(*) FROM public.bmg_estimativas WHERE demo AND estado = 'aprovada') = 2, '');
  PERFORM pg_temp.ok('C03 demo: 4 armazéns, 8 produtos, 11 linhas de stock, registadas',
    (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'warehouses') = 4 AND (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'products') = 8
    AND (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'stocks') = 11,
    (SELECT string_agg(tabela || '=' || n, ' ') FROM (SELECT tabela, count(*) n FROM public.bmg_demo_registos GROUP BY 1) x));
  r  := pg_temp.como(k_fm,  format('SELECT public.bmg_ler_carteira(%L) ->> ''total''', pg_temp.id('bmgest')));
  r2 := pg_temp.como(k_m24, format('SELECT public.bmg_ler_carteira(%L) ->> ''total''', pg_temp.id('bm24')));
  r3 := pg_temp.como(k_cl,  format('SELECT public.bmg_ler_carteira(%L) ->> ''total''', pg_temp.id('bmclean')));
  PERFORM pg_temp.ok('C04 carteira: BMGest 6, BM24 5 (Roma 80 não tem BM24), BMClean 6', r = '6' AND r2 = '5' AND r3 = '6', r || '/' || r2 || '/' || r3);
  PERFORM pg_temp.ok('C05 Mudelar continua sem ver nada', pg_temp.como(k_mud, 'SELECT ((SELECT count(*) FROM public.bmg_edificios) + (SELECT count(*) FROM public.bmg_ocorrencias))::text') = '0', '');
  r := pg_temp.como(k_fm, format('SELECT string_agg(x ->> ''id'', '','') FROM (SELECT jsonb_array_elements(public.bmg_ler_carteira(%L, 2, 0) -> ''itens'') x UNION ALL SELECT jsonb_array_elements(public.bmg_ler_carteira(%L, 2, 2) -> ''itens'') UNION ALL SELECT jsonb_array_elements(public.bmg_ler_carteira(%L, 2, 4) -> ''itens'')) y',
                                  pg_temp.id('bmgest'), pg_temp.id('bmgest'), pg_temp.id('bmgest')));
  PERFORM pg_temp.ok('C06 paginação da carteira 2+2+2 = 6 distintos', (SELECT count(DISTINCT t) FROM unnest(string_to_array(r, ',')) t) = 6, r);

  -- material numa ocorrência de demonstração, da carrinha de demonstração
  SELECT o.id INTO v_oc FROM public.bmg_ocorrencias o WHERE o.demo AND o.titulo = 'Lâmpada fundida no patamar';
  SELECT w.id INTO v_wh FROM public.warehouses w WHERE w.code = 'DEMO-VIA-87PL03';
  SELECT p.id INTO v_p FROM public.products p WHERE p.sku = 'DEMO-BMG-24-002';
  SELECT quantity INTO v_q0 FROM public.stocks WHERE warehouse_id = v_wh AND product_id = v_p;
  r := pg_temp.como(k_m24, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 2)::text', v_oc, v_wh, v_p));
  PERFORM pg_temp.ok('C10 material na demo: movimento OC- e stock 14 → 12', r !~ '^ERRO'
                     AND (SELECT quantity FROM public.stocks WHERE warehouse_id = v_wh AND product_id = v_p) = v_q0 - 2
                     AND EXISTS (SELECT 1 FROM public.stock_movements WHERE reference_id = v_oc AND document_number LIKE 'OC-%'), r);
  SELECT o.id INTO v_oc FROM public.bmg_ocorrencias o WHERE o.demo AND o.titulo = 'Elevador parado entre o 3.º e o 4.º piso';
  r := pg_temp.como(k_m24, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc));
  PERFORM pg_temp.ok('C11 demo: corretiva com estimativa enviada fica bloqueada (BMG010)', r LIKE 'ERRO: BMG010%', r);
  r := pg_temp.como(k_fm, format('SELECT (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_aprovar'')', v_oc));
  PERFORM pg_temp.ok('C12 demo: FM pode aprovar a estimativa enviada', r = 'true', r);
  -- um utilizador «a testar» cria uma ocorrência normal (demo=false) num edifício de demonstração: o APAGAR também a leva
  r := pg_temp.como('007a341a-4bce-9626-1efa-4593c7804ea7', format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text', jsonb_build_object(
         'edificio_id', (SELECT id FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Roma 80'), 'organization_id', pg_temp.id('bmclean'), 'titulo', 'Criada a testar')));
  PERFORM pg_temp.ok('C13 ocorrência criada a testar num edifício demo (herda demo=true)', r !~ '^ERRO' AND (SELECT demo FROM public.bmg_ocorrencias WHERE id = r::uuid), r);
END;
$c$;

-- =============================================================================
-- Parte D: apagar a demonstração
-- =============================================================================
-- @@APAGAR@@

DO $d$
BEGIN
  PERFORM pg_temp.ok('D01 nenhuma linha demo nas tabelas bmg_*',
    NOT EXISTS (SELECT 1 FROM public.bmg_edificios WHERE demo) AND NOT EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE demo)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE demo) AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE demo)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_inspecoes WHERE demo) AND NOT EXISTS (SELECT 1 FROM public.bmg_estimativas WHERE demo)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_ocorrencia_eventos WHERE demo) AND NOT EXISTS (SELECT 1 FROM public.bmg_ocorrencia_material WHERE demo)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_arrecadacoes WHERE demo) AND NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE demo)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_demo_registos), '');
  PERFORM pg_temp.ok('D02 inventário de demonstração removido (armazéns, produtos, stock, movimentos DEMO e OC-)',
    NOT EXISTS (SELECT 1 FROM public.warehouses WHERE code LIKE 'DEMO-%') AND NOT EXISTS (SELECT 1 FROM public.products WHERE sku LIKE 'DEMO-BMG-%')
    AND NOT EXISTS (SELECT 1 FROM public.stock_movements WHERE document_number LIKE 'DEMO-BMG-%')
    AND NOT EXISTS (SELECT 1 FROM public.uom WHERE description = 'Unidade (demo BMG)'), '');
  PERFORM pg_temp.ok('D03 o que não é demo ficou (edifício de teste, 3 ocorrências, material e movimentos OC- da carrinha de teste)',
    EXISTS (SELECT 1 FROM public.bmg_edificios WHERE id = pg_temp.id('ed')) AND (SELECT count(*) FROM public.bmg_ocorrencias) = 3
    AND (SELECT count(*) FROM public.bmg_ocorrencia_material) = 2
    AND (SELECT count(*) FROM public.stock_movements WHERE warehouse_id = pg_temp.id('w24') AND document_number LIKE 'OC-%') = 2
    AND (SELECT quantity FROM public.stocks WHERE warehouse_id = pg_temp.id('w24') AND product_id = pg_temp.id('p')) = 8,
    concat_ws(' ', (SELECT count(*) FROM public.bmg_ocorrencias), (SELECT count(*) FROM public.bmg_ocorrencia_material)));
  PERFORM pg_temp.ok('D04 contador OC da BM24 voltou ao maior número que sobra (2)',
    (SELECT ultimo FROM public.bmg_contadores WHERE organization_id = pg_temp.id('bm24') AND serie = 'OC') = 2, '');
END;
$d$;

SELECT pg_temp.snap('depois');

SELECT jsonb_build_object(
  'falhas', (SELECT count(*) FROM t_res WHERE NOT ok),
  'total', (SELECT count(*) FROM t_res),
  'resultados', (SELECT jsonb_agg(jsonb_build_object('t', teste, 'ok', ok, 'd', detalhe) ORDER BY n) FROM t_res),
  'intacta', jsonb_build_object(
     'antes', (SELECT to_jsonb(s) - 'utilizadores' FROM t_snap s WHERE fase = 'antes'),
     'depois', (SELECT to_jsonb(s) - 'utilizadores' FROM t_snap s WHERE fase = 'depois'),
     'utilizadores_antes', (SELECT utilizadores FROM t_snap WHERE fase = 'antes'),
     'igual', (SELECT (a.fn_n, a.fn_md5, a.pol_n, a.pol_md5, a.utilizadores) IS NOT DISTINCT FROM (d.fn_n, d.fn_md5, d.pol_n, d.pol_md5, d.utilizadores)
                 FROM t_snap a, t_snap d WHERE a.fase = 'antes' AND d.fase = 'depois'))
) AS resultado;

ROLLBACK;
