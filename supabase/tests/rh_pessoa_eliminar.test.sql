-- ============================================================
-- Testes: 20270139100000_hr_pessoa_eliminar_e_acesso_inativo.sql (base RH)
-- ============================================================
-- Corre DEPOIS de aplicar a migration. Tudo dentro de BEGIN … ROLLBACK: cria pessoas próprias (apelido "Teste 391000"),
-- desativa uma conta só dentro da transação e desfaz tudo no fim.
--
-- Correr (o resultado útil é o último SELECT; qualquer falha rebenta com 'FALHOU: …'):
--   powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Olyvia\vault\auditoria-permissoes\rhq.ps1" -SqlFile supabase/tests/rh_pessoa_eliminar.test.sql
--
-- Cobre:
--   1. rpc_hr_pessoas_estado_acesso: conta desativada em Utilizadores → 'inativo'; conta ativa → 'ativo'; filtro por pessoa
--   2. rpc_hr_pessoa_eliminar recusa: sem hr.pessoas.eliminar (42501), pessoa de outra organização (42501), sem motivo (HRE01),
--      a própria ficha (HRE02), contrato vivo (HRE03, «Termine primeiro o contrato»)
--   3. Sucesso: deleted_at/deleted_by gravados, ligação à conta 'revogada' (a conta de utilizador fica como estava), linha em
--      entity_audit_log, e a pessoa deixa de aparecer a quem lê pela policy
--   4. Grants: anon sem EXECUTE
-- ============================================================

BEGIN;

-- ─── Fixtures (como postgres, sem sessão) ──────────────────────────────────
DO $fx$
DECLARE
  v_auth uuid; v_user uuid; v_org uuid;
  v_auth_sem uuid; v_org_sem uuid;
  v_org_outra uuid;
  v_u2 uuid;
  v_propria uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);

  -- quem elimina: hr.pessoas.eliminar e hr.pessoas.view na organização
  SELECT u.auth_user_id, u.id, am.organization_id INTO v_auth, v_user, v_org
    FROM anew_users u JOIN anew_memberships am ON am.user_id = u.id AND am.status = 'active'
   WHERE u.auth_user_id IS NOT NULL AND u.deleted_at IS NULL
     AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.pessoas.eliminar', am.organization_id)
     AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.pessoas.view', am.organization_id)
     AND NOT public.is_system_admin_user(u.auth_user_id)
     -- e que NÃO a tem noutra organização (para o caso «outra organização»)
     AND EXISTS (SELECT 1 FROM anew_organizations o WHERE NOT public.has_anew_permission_in_org(u.auth_user_id, 'hr.pessoas.eliminar', o.id))
   ORDER BY u.created_at NULLS LAST, u.id LIMIT 1;
  IF v_auth IS NULL THEN RAISE EXCEPTION 'FALHOU: sem utilizador com hr.pessoas.eliminar'; END IF;

  -- quem vê as pessoas mas não as pode eliminar (noutra organização qualquer)
  SELECT u.auth_user_id, am.organization_id INTO v_auth_sem, v_org_sem
    FROM anew_users u JOIN anew_memberships am ON am.user_id = u.id AND am.status = 'active'
   WHERE u.auth_user_id IS NOT NULL AND u.deleted_at IS NULL
     AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.pessoas.view', am.organization_id)
     AND NOT public.has_anew_permission_in_org(u.auth_user_id, 'hr.pessoas.eliminar', am.organization_id)
   ORDER BY u.created_at NULLS LAST, u.id LIMIT 1;
  IF v_auth_sem IS NULL THEN RAISE EXCEPTION 'FALHOU: sem utilizador com hr.pessoas.view e sem hr.pessoas.eliminar'; END IF;

  -- uma organização onde quem elimina NÃO tem a permissão
  SELECT o.id INTO v_org_outra FROM anew_organizations o
   WHERE NOT public.has_anew_permission_in_org(v_auth, 'hr.pessoas.eliminar', o.id)
   ORDER BY o.created_at NULLS LAST, o.id LIMIT 1;
  IF v_org_outra IS NULL THEN RAISE EXCEPTION 'FALHOU: sem organização fora do alcance de quem elimina'; END IF;

  -- outra conta, sem ligação ativa nesta organização (vai ser desativada só aqui dentro)
  SELECT u.id INTO v_u2 FROM anew_users u
   WHERE u.id <> v_user AND u.deleted_at IS NULL AND u.status = 'active'
     AND NOT EXISTS (SELECT 1 FROM pessoas_contas pc WHERE pc.anew_user_id = u.id AND pc.organization_id = v_org AND pc.estado = 'activa')
   ORDER BY u.created_at NULLS LAST, u.id LIMIT 1;
  IF v_u2 IS NULL THEN RAISE EXCEPTION 'FALHOU: sem segunda conta para ligar'; END IF;

  INSERT INTO pessoas (id, organization_id, primeiro_nome, apelido) VALUES
    ('39100000-0000-4000-8000-000000000001', v_org,       'Elimina',  'Teste 391000'),  -- sem contrato, conta desativada
    ('39100000-0000-4000-8000-000000000002', v_org,       'Contrato', 'Teste 391000'),  -- contrato em curso
    ('39100000-0000-4000-8000-000000000003', v_org_outra, 'Outra',    'Teste 391000'),  -- outra organização
    ('39100000-0000-4000-8000-000000000004', v_org_sem,   'Semperm',  'Teste 391000'),  -- org de quem não tem a permissão
    ('39100000-0000-4000-8000-000000000005', v_org,       'Semmotivo','Teste 391000');  -- sem contrato, sem conta

  INSERT INTO pessoas_contas (pessoa_id, organization_id, anew_user_id, estado, ligada_em)
  VALUES ('39100000-0000-4000-8000-000000000001', v_org, v_u2, 'activa', now());

  INSERT INTO pessoas_vinculos (pessoa_id, organization_id, tipo_contrato, data_inicio, estado)
  VALUES ('39100000-0000-4000-8000-000000000002', v_org, 'sem_termo', current_date - 30, 'activo');

  -- a própria ficha de quem elimina: a que já tem, senão uma nova ligada à sua conta
  v_propria := public.hr_pessoa_do_utilizador(v_auth, v_org);
  IF v_propria IS NULL THEN
    v_propria := '39100000-0000-4000-8000-000000000006';
    INSERT INTO pessoas (id, organization_id, primeiro_nome, apelido) VALUES (v_propria, v_org, 'Propria', 'Teste 391000');
    INSERT INTO pessoas_contas (pessoa_id, organization_id, anew_user_id, estado, ligada_em)
    VALUES (v_propria, v_org, v_user, 'activa', now());
  END IF;

  -- a conta da pessoa 1 é desativada como em Utilizadores (rpc_delete_user): status + deleted_at, associações intactas
  UPDATE anew_users SET status = 'inactive', deleted_at = now() WHERE id = v_u2;

  PERFORM set_config('teste.org', v_org::text, true);
  PERFORM set_config('teste.u2', v_u2::text, true);
  PERFORM set_config('teste.propria', v_propria::text, true);
  PERFORM set_config('teste.claims', json_build_object('sub', v_auth, 'role', 'authenticated')::text, true);
  PERFORM set_config('teste.claims_sem', json_build_object('sub', v_auth_sem, 'role', 'authenticated')::text, true);
END $fx$;

-- ─── 1. Estado do acesso ───────────────────────────────────────────────────
SELECT set_config('request.jwt.claims', current_setting('teste.claims'), true);
SET LOCAL ROLE authenticated;
DO $t1$
DECLARE v_org uuid := current_setting('teste.org')::uuid; v text; v_n integer;
BEGIN
  SELECT estado INTO v FROM public.rpc_hr_pessoas_estado_acesso(v_org) WHERE pessoa_id = '39100000-0000-4000-8000-000000000001';
  IF v IS DISTINCT FROM 'inativo' THEN RAISE EXCEPTION 'FALHOU 1a: conta desativada devia dar inativo, deu %', v; END IF;
  SELECT estado INTO v FROM public.rpc_hr_pessoas_estado_acesso(v_org) WHERE pessoa_id = current_setting('teste.propria')::uuid;
  IF v IS DISTINCT FROM 'ativo' THEN RAISE EXCEPTION 'FALHOU 1b: conta ativa devia dar ativo, deu %', v; END IF;
  SELECT count(*) INTO v_n FROM public.rpc_hr_pessoas_estado_acesso(v_org, '39100000-0000-4000-8000-000000000001');
  IF v_n <> 1 THEN RAISE EXCEPTION 'FALHOU 1c: filtro por pessoa devolveu % linhas', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.rpc_hr_pessoas_estado_acesso(v_org) WHERE pessoa_id = '39100000-0000-4000-8000-000000000005';
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHOU 1d: pessoa sem conta não devia aparecer'; END IF;
END $t1$;
RESET ROLE;

-- ─── 2. Recusas ────────────────────────────────────────────────────────────
-- 2a. sem a permissão (quem só vê as pessoas)
SELECT set_config('request.jwt.claims', current_setting('teste.claims_sem'), true);
SET LOCAL ROLE authenticated;
DO $t2a$
BEGIN
  PERFORM public.rpc_hr_pessoa_eliminar('39100000-0000-4000-8000-000000000004', 'Teste');
  RAISE EXCEPTION 'FALHOU 2a: eliminou sem hr.pessoas.eliminar';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $t2a$;
RESET ROLE;

SELECT set_config('request.jwt.claims', current_setting('teste.claims'), true);
SET LOCAL ROLE authenticated;
DO $t2$
DECLARE v_estado text; v_msg text;
BEGIN
  -- 2b. outra organização
  BEGIN
    PERFORM public.rpc_hr_pessoa_eliminar('39100000-0000-4000-8000-000000000003', 'Teste');
    RAISE EXCEPTION 'FALHOU 2b: eliminou uma pessoa de outra organização';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- 2c. sem motivo (vazio ou só espaços)
  BEGIN
    PERFORM public.rpc_hr_pessoa_eliminar('39100000-0000-4000-8000-000000000005', '   ');
    RAISE EXCEPTION 'FALHOU 2c: eliminou sem motivo';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
    IF v_estado <> 'HRE01' THEN RAISE EXCEPTION 'FALHOU 2c: esperado HRE01, veio % (%)', v_estado, SQLERRM; END IF;
  END;
  -- 2d. a própria ficha
  BEGIN
    PERFORM public.rpc_hr_pessoa_eliminar(current_setting('teste.propria')::uuid, 'Teste');
    RAISE EXCEPTION 'FALHOU 2d: eliminou a própria ficha';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE;
    IF v_estado <> 'HRE02' THEN RAISE EXCEPTION 'FALHOU 2d: esperado HRE02, veio % (%)', v_estado, SQLERRM; END IF;
  END;
  -- 2e. contrato vivo
  BEGIN
    PERFORM public.rpc_hr_pessoa_eliminar('39100000-0000-4000-8000-000000000002', 'Teste');
    RAISE EXCEPTION 'FALHOU 2e: eliminou com contrato em curso';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_estado = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
    IF v_estado <> 'HRE03' OR v_msg NOT LIKE '%Termine primeiro o contrato%' THEN
      RAISE EXCEPTION 'FALHOU 2e: esperado HRE03 «Termine primeiro o contrato», veio % (%)', v_estado, v_msg;
    END IF;
  END;
END $t2$;

-- ─── 3. Sucesso ────────────────────────────────────────────────────────────
DO $t3$
DECLARE r jsonb; v_n integer;
BEGIN
  r := public.rpc_hr_pessoa_eliminar('39100000-0000-4000-8000-000000000001', '  Ficha criada por engano  ');
  IF (r ->> 'contas_revogadas')::int <> 1 THEN RAISE EXCEPTION 'FALHOU 3a: esperada 1 conta revogada, %', r; END IF;
  -- a policy de SELECT deixa de a mostrar
  SELECT count(*) INTO v_n FROM public.pessoas WHERE id = '39100000-0000-4000-8000-000000000001';
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHOU 3b: a pessoa eliminada continua visível'; END IF;
  -- e já não sai no estado do acesso
  SELECT count(*) INTO v_n FROM public.rpc_hr_pessoas_estado_acesso(current_setting('teste.org')::uuid, '39100000-0000-4000-8000-000000000001');
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHOU 3c: a pessoa eliminada continua no estado do acesso'; END IF;
  -- eliminar outra vez: já não existe
  BEGIN
    PERFORM public.rpc_hr_pessoa_eliminar('39100000-0000-4000-8000-000000000001', 'Outra vez');
    RAISE EXCEPTION 'FALHOU 3d: eliminou duas vezes';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $t3$;
RESET ROLE;

DO $t3b$
DECLARE p record; c record; v_n integer; v_u record;
BEGIN
  SELECT deleted_at, deleted_by INTO p FROM pessoas WHERE id = '39100000-0000-4000-8000-000000000001';
  IF p.deleted_at IS NULL OR p.deleted_by IS NULL THEN RAISE EXCEPTION 'FALHOU 3e: deleted_at/deleted_by por gravar'; END IF;
  SELECT estado, revogada_em, revogada_por, motivo_revogacao INTO c FROM pessoas_contas WHERE pessoa_id = '39100000-0000-4000-8000-000000000001';
  IF c.estado <> 'revogada' OR c.revogada_em IS NULL OR c.revogada_por IS NULL OR c.motivo_revogacao <> 'Pessoa eliminada: Ficha criada por engano' THEN
    RAISE EXCEPTION 'FALHOU 3f: ligação mal revogada: %', row_to_json(c);
  END IF;
  -- a conta de utilizador não se mexe aqui (continua como estava: desativada pela fixture)
  SELECT status, deleted_at INTO v_u FROM anew_users WHERE id = current_setting('teste.u2')::uuid;
  IF v_u.status <> 'inactive' THEN RAISE EXCEPTION 'FALHOU 3g: a conta de utilizador mudou'; END IF;
  SELECT count(*) INTO v_n FROM entity_audit_log
   WHERE table_name = 'pessoas' AND entity_id = '39100000-0000-4000-8000-000000000001' AND operation = 'DELETE'
     AND changed_fields ->> 'motivo' = 'Ficha criada por engano';
  IF v_n <> 1 THEN RAISE EXCEPTION 'FALHOU 3h: sem linha de auditoria'; END IF;
  -- as recusas não mexeram em nada
  SELECT count(*) INTO v_n FROM pessoas WHERE id IN ('39100000-0000-4000-8000-000000000002', '39100000-0000-4000-8000-000000000003',
    '39100000-0000-4000-8000-000000000004', '39100000-0000-4000-8000-000000000005') AND deleted_at IS NULL;
  IF v_n <> 4 THEN RAISE EXCEPTION 'FALHOU 3i: uma recusa apagou uma pessoa'; END IF;
END $t3b$;

-- ─── 4. Grants ─────────────────────────────────────────────────────────────
DO $t4$
BEGIN
  IF has_function_privilege('anon', 'public.rpc_hr_pessoa_eliminar(uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.rpc_hr_pessoas_estado_acesso(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FALHOU 4: anon pode executar';
  END IF;
END $t4$;

ROLLBACK;

SELECT 'OK: rh_pessoa_eliminar (estado do acesso + eliminar pessoa)' AS resultado;
