-- 14/12 (PM): duas mudanças no RH › Pessoas.
--
-- 1. Estado do acesso «Inativo». Desativar um utilizador em Utilizadores (rpc_delete_user) põe anew_users.status = 'inactive' e
--    deleted_at, mas deixa a ligação pessoas_contas 'activa' e as associações ativas: a lista do RH mostrava «Ativo». Quem lê a
--    lista do RH não lê, em geral, anew_users (a policy só mostra contas com associação ativa nas organizações visíveis, e não é
--    essa a pergunta), por isso há uma leitura própria: rpc_hr_pessoas_estado_acesso devolve SÓ pessoa_id + 'ativo'/'inativo'
--    das ligações ativas, com a mesma guarda da policy de SELECT de pessoas_contas (hr.pessoas.view na organização, ou
--    hr.pessoas.view.own para a própria ficha).
--
-- 2. Eliminar pessoa (soft delete). rpc_hr_pessoa_eliminar põe pessoas.deleted_at/deleted_by (a ficha sai de todas as listas: a
--    policy de SELECT de pessoas exige deleted_at IS NULL) e revoga a ligação à conta (estado 'revogada'). NÃO desativa a conta
--    de utilizador (isso é em Utilizadores) e NÃO apaga nada: contratos, lançamentos, obras, documentos e processamentos ficam.
--    Recusa: sem a permissão nova hr.pessoas.eliminar na organização da pessoa; a própria ficha; com um contrato vivo
--    (activo, suspenso ou futuro) — «Termine primeiro o contrato»; sem motivo. Fica uma linha em entity_audit_log.

-- ==============================================================================
-- 0. Guardas
-- ==============================================================================
DO $g$
BEGIN
  IF to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL THEN
    RAISE EXCEPTION 'G0: falta public.has_anew_permission_in_org(uuid, text, uuid).';
  END IF;
  IF to_regprocedure('public.hr_pessoa_do_utilizador(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'G0: falta public.hr_pessoa_do_utilizador(uuid, uuid).';
  END IF;
  IF to_regprocedure('public.fn_manual_audit_log(text, uuid, uuid, text, jsonb, text, uuid)') IS NULL THEN
    RAISE EXCEPTION 'G0: falta public.fn_manual_audit_log.';
  END IF;
  IF to_regprocedure('public.rpc_hr_pessoa_eliminar(uuid, text)') IS NOT NULL
     OR to_regprocedure('public.rpc_hr_pessoas_estado_acesso(uuid, uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'G0: as funções desta migração já existem.';
  END IF;
END;
$g$;

-- ==============================================================================
-- 1. Permissão nova e quem a recebe
-- ==============================================================================
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('hr.pessoas.eliminar', 'RH: eliminar pessoas',
   'Eliminar a ficha de uma pessoa sem contrato em vigor: deixa de aparecer nas listas e a ligação à conta é revogada. O histórico (contratos, lançamentos, obras, documentos) fica. Não desativa a conta de utilizador.',
   'hr', 'hr.pessoas.view', 65, true, 'organization', false)
ON CONFLICT (code) DO NOTHING;

DO $conceder$
DECLARE
  v_papel      text;
  v_role       uuid;
  v_n          integer;
  v_prev_claim text;
BEGIN
  -- os papéis globais de sistema (protect_system_role_permissions pede a claim de service_role: LOCAL e reposta logo a seguir)
  FOREACH v_papel IN ARRAY ARRAY['super_admin', 'system_admin'] LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'CONCEDER: % papéis % globais de sistema (esperado 1).', v_n, v_papel;
    END IF;
    SELECT r.id INTO v_role FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    VALUES (v_role, 'hr.pessoas.eliminar', NULL::uuid)
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;

  -- os papéis que hoje gerem as pessoas ao nível de administração do RH: criam fichas E gerem contratos
  -- (hr.pessoas.create + hr.pessoas.vinculos.edit)
  v_prev_claim := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT r.id, 'hr.pessoas.eliminar', NULL::uuid
    FROM public.anew_roles r
   WHERE r.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.anew_role_permissions a WHERE a.role_id = r.id AND a.permission_code = 'hr.pessoas.create')
     AND EXISTS (SELECT 1 FROM public.anew_role_permissions b WHERE b.role_id = r.id AND b.permission_code = 'hr.pessoas.vinculos.edit')
  ON CONFLICT (role_id, permission_code) DO NOTHING;
  PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
END;
$conceder$;

-- ==============================================================================
-- 2. Estado do acesso das pessoas com conta ligada (ativo / inativo)
-- ==============================================================================
CREATE FUNCTION public.rpc_hr_pessoas_estado_acesso(p_organization_id uuid, p_pessoa_id uuid DEFAULT NULL)
RETURNS TABLE (pessoa_id uuid, estado text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_todas   boolean;
  v_propria uuid;
BEGIN
  IF v_uid IS NULL OR p_organization_id IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege: e preciso uma sessao autenticada.' USING ERRCODE = '42501';
  END IF;

  -- A mesma guarda da policy pessoas_contas_select: a lista toda com hr.pessoas.view; só a própria ficha com view.own.
  v_todas := public.has_anew_permission_in_org(v_uid, 'hr.pessoas.view', p_organization_id);
  IF NOT v_todas THEN
    IF NOT public.has_anew_permission_in_org(v_uid, 'hr.pessoas.view.own', p_organization_id) THEN
      RAISE EXCEPTION 'insufficient_privilege: sem hr.pessoas.view nesta organizacao.' USING ERRCODE = '42501';
    END IF;
    v_propria := public.hr_pessoa_do_utilizador(v_uid, p_organization_id);
    IF v_propria IS NULL THEN
      RETURN;
    END IF;
  END IF;

  RETURN QUERY
  SELECT pc.pessoa_id,
         CASE WHEN u.deleted_at IS NOT NULL OR u.status IS DISTINCT FROM 'active' THEN 'inativo' ELSE 'ativo' END
    FROM public.pessoas_contas pc
    JOIN public.pessoas p    ON p.id = pc.pessoa_id AND p.deleted_at IS NULL
    JOIN public.anew_users u ON u.id = pc.anew_user_id
   WHERE pc.organization_id = p_organization_id
     AND pc.estado = 'activa'
     AND (p_pessoa_id IS NULL OR pc.pessoa_id = p_pessoa_id)
     AND (v_todas OR pc.pessoa_id = v_propria);
END;
$function$;

COMMENT ON FUNCTION public.rpc_hr_pessoas_estado_acesso(uuid, uuid) IS
  'RH › Pessoas: das ligações ativas a uma conta, se a conta está ativa ou foi desativada em Utilizadores (status/deleted_at). Só pessoa_id + estado; guarda igual à policy de SELECT de pessoas_contas.';

REVOKE ALL ON FUNCTION public.rpc_hr_pessoas_estado_acesso(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_hr_pessoas_estado_acesso(uuid, uuid) TO authenticated;

-- ==============================================================================
-- 3. Eliminar pessoa (soft delete)
-- ==============================================================================
CREATE FUNCTION public.rpc_hr_pessoa_eliminar(p_pessoa_id uuid, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  c_motivo_max constant integer := 500;
  v_uid        uuid := auth.uid();
  v_actor      uuid;
  v_org        uuid;
  v_nome       text;
  v_motivo     text := NULLIF(btrim(coalesce(p_motivo, '')), '');
  v_agora      timestamptz := now();
  v_contas     integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege: e preciso uma sessao autenticada.' USING ERRCODE = '42501';
  END IF;

  -- Pessoa que não existe (ou de outra organização) e falta de permissão dão a MESMA resposta.
  SELECT p.organization_id, p.nome_completo INTO v_org, v_nome
    FROM public.pessoas p
   WHERE p.id = p_pessoa_id AND p.deleted_at IS NULL
     FOR UPDATE;
  IF NOT FOUND OR NOT public.has_anew_permission_in_org(v_uid, 'hr.pessoas.eliminar', v_org) THEN
    RAISE EXCEPTION 'insufficient_privilege: a pessoa nao existe, ou nao tem permissao para a eliminar (hr.pessoas.eliminar).'
      USING ERRCODE = '42501';
  END IF;

  IF v_motivo IS NULL THEN
    RAISE EXCEPTION 'motivo_obrigatorio: indique o motivo da eliminacao.' USING ERRCODE = 'HRE01';
  END IF;
  IF char_length(v_motivo) > c_motivo_max THEN
    RAISE EXCEPTION 'motivo_obrigatorio: o motivo nao pode ter mais de % caracteres.', c_motivo_max USING ERRCODE = 'HRE01';
  END IF;

  -- A própria ficha (ligada à conta de quem pede, em qualquer organização) nunca.
  IF EXISTS (
    SELECT 1 FROM public.pessoas_contas pc
      JOIN public.anew_users au ON au.id = pc.anew_user_id
     WHERE pc.pessoa_id = p_pessoa_id AND pc.estado = 'activa' AND au.auth_user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'propria_ficha: nao pode eliminar a sua propria ficha.' USING ERRCODE = 'HRE02';
  END IF;

  -- Um contrato vivo (em curso, suspenso ou por iniciar) tem de terminar primeiro: eliminar não termina contratos.
  IF EXISTS (
    SELECT 1 FROM public.pessoas_vinculos v
     WHERE v.pessoa_id = p_pessoa_id AND v.deleted_at IS NULL
       AND v.estado IN ('activo', 'suspenso', 'futuro')
  ) THEN
    RAISE EXCEPTION 'contrato_vivo: Termine primeiro o contrato desta pessoa (em curso, suspenso ou por iniciar).'
      USING ERRCODE = 'HRE03';
  END IF;

  SELECT au.id INTO v_actor FROM public.anew_users au WHERE au.auth_user_id = v_uid LIMIT 1;

  UPDATE public.pessoas
     SET deleted_at = v_agora,
         deleted_by = v_actor,
         updated_by = v_actor
   WHERE id = p_pessoa_id;

  -- A ligação à conta deixa de valer (a conta de utilizador fica como está: desativá-la é em Utilizadores).
  UPDATE public.pessoas_contas
     SET estado           = 'revogada',
         revogada_em      = v_agora,
         revogada_por     = v_actor,
         motivo_revogacao = left('Pessoa eliminada: ' || v_motivo, 1000),
         updated_at       = v_agora
   WHERE pessoa_id = p_pessoa_id
     AND estado = 'activa';
  GET DIAGNOSTICS v_contas = ROW_COUNT;

  PERFORM public.fn_manual_audit_log(
    'pessoas', p_pessoa_id, v_org, 'DELETE',
    jsonb_build_object(
      'deleted_at', jsonb_build_object('old', NULL, 'new', to_jsonb(v_agora)),
      'deleted_by', jsonb_build_object('old', NULL, 'new', to_jsonb(v_actor)),
      'nome_completo', to_jsonb(v_nome),
      'motivo', to_jsonb(v_motivo),
      'contas_revogadas', to_jsonb(v_contas)
    ),
    'web_app'
  );

  RETURN jsonb_build_object('pessoa_id', p_pessoa_id, 'contas_revogadas', v_contas);
END;
$function$;

COMMENT ON FUNCTION public.rpc_hr_pessoa_eliminar(uuid, text) IS
  'RH › Pessoas: elimina (soft delete) a ficha de uma pessoa sem contrato vivo e revoga a ligação à conta. Exige hr.pessoas.eliminar; nunca a própria ficha; o histórico fica.';

REVOKE ALL ON FUNCTION public.rpc_hr_pessoa_eliminar(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_hr_pessoa_eliminar(uuid, text) TO authenticated;
