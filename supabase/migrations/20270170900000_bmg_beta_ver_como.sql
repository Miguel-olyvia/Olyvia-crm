-- ==============================================================================
-- 20270170900000 — BMG Beta: «Ver como», só para administradores (23/12/2026)
-- ==============================================================================
-- 1. bmg_beta_ver_como_lista(org): quem tem conta na BMG Services e nas empresas dela, com o papel de cada um.
-- 2. bmg_beta_ver_como(org, conta): as permissões dessa pessoa, tal como as páginas as leem quando é ela a entrar. Não dá sessão nem acesso
--    a nada: o ecrã é que passa a esconder o que ela não vê. Os dados continuam a ser lidos com a conta de quem está a ver.
-- 3. bmg_beta_parceiro_ver_como(fornecedor): o portal de um fornecedor, visto pela equipa sem precisar da ligação secreta.
-- Não cria tabelas, não apaga nem altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_parceiro_vista(uuid,uuid,timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 14».';
  END IF;
  IF to_regprocedure('public.bmg_beta_ver_como(uuid,uuid,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
  IF to_regprocedure('public.get_user_context(uuid)') IS NULL OR to_regprocedure('public.get_permission_scope_context(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G3: faltam as funções das permissões.';
  END IF;
END;
$guardas$;

-- Quem pode ver como os outros: o administrador da plataforma e o administrador da BMG Services (os mesmos do menu).
CREATE FUNCTION public.bmg_beta_pode_ver_como(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org AND op.tipo_negocio = 'gestao_fm') AND public.org_modulo_ativo(p_org, 'bmg_crm')
     AND (public.is_system_admin_user((SELECT auth.uid()))
          OR EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL JOIN public.anew_roles r ON r.id = m.role_id
                      WHERE u.auth_user_id = (SELECT auth.uid()) AND m.organization_id = p_org AND m.status = 'active' AND r.code = 'super_admin'))
$function$;

-- A BMG Services e as empresas logo abaixo dela.
CREATE FUNCTION public.bmg_beta_ver_como_empresas(p_org uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p_org UNION SELECT h.child_org_id FROM public.anew_hierarchy h WHERE h.parent_org_id = p_org AND lower(h.relationship_type) = 'parent_of'
$function$;

CREATE FUNCTION public.bmg_beta_ver_como_lista(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NOT public.bmg_beta_pode_ver_como(p_org) THEN
    RAISE EXCEPTION 'BMS104: só um administrador vê como os outros.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'email', x.email, 'sou_eu', x.sou_eu, 'papeis', x.papeis) ORDER BY x.nome)
    FROM (SELECT u.id, coalesce(nullif(btrim(coalesce(u.name, '')), ''), u.email, 'Sem nome') AS nome, u.email, u.auth_user_id = (SELECT auth.uid()) AS sou_eu,
                 jsonb_agg(jsonb_build_object('empresa_id', o.id, 'empresa', o.name, 'papel', r.name, 'codigo', r.code) ORDER BY (o.id <> p_org), o.name) AS papeis
            FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
            JOIN public.anew_roles r ON r.id = m.role_id JOIN public.anew_organizations o ON o.id = m.organization_id
           WHERE m.organization_id IN (SELECT public.bmg_beta_ver_como_empresas(p_org)) AND m.status = 'active' AND m.role_is_client IS NOT TRUE
           GROUP BY u.id LIMIT 1000) x), '[]'::jsonb);
END;
$function$;

-- As duas leituras de permissões das páginas, feitas em nome da pessoa. São só leituras; a identidade de quem pediu volta logo ao sítio.
CREATE FUNCTION public.bmg_beta_ver_como(p_org uuid, p_conta uuid, p_empresa uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_empresa uuid := coalesce(p_empresa, p_org);
  v_antes   text := current_setting('request.jwt.claims', true);
  v_dela    uuid;
  v_nome    text;
  v_ctx     jsonb;
  v_escopo  jsonb;
BEGIN
  IF NOT public.bmg_beta_pode_ver_como(p_org) THEN
    RAISE EXCEPTION 'BMS104: só um administrador vê como os outros.' USING ERRCODE = '42501';
  END IF;
  SELECT u.auth_user_id, coalesce(nullif(btrim(coalesce(u.name, '')), ''), u.email) INTO v_dela, v_nome
    FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id AND m.status = 'active' AND m.role_is_client IS NOT TRUE AND m.organization_id = v_empresa
   WHERE u.id = p_conta AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND v_empresa IN (SELECT public.bmg_beta_ver_como_empresas(p_org)) LIMIT 1;
  IF v_dela IS NULL THEN
    RAISE EXCEPTION 'BMS801: esta pessoa não tem conta nessa empresa.' USING ERRCODE = '23514';
  END IF;
  -- quem administra só a BMG Services não abre os ecrãs de quem administra a plataforma toda
  IF public.is_system_admin_user(v_dela) AND NOT public.is_system_admin_user((SELECT auth.uid())) THEN
    RAISE EXCEPTION 'BMS801: esta pessoa administra a plataforma toda. Só outro administrador da plataforma a pode ver.' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_dela, 'role', 'authenticated')::text, true);
  IF auth.uid() IS DISTINCT FROM v_dela THEN
    RAISE EXCEPTION 'BMS801: não foi possível ler as permissões desta pessoa.' USING ERRCODE = '23514';
  END IF;
  v_ctx := public.get_user_context(v_dela);
  v_escopo := public.get_permission_scope_context(v_empresa);
  PERFORM set_config('request.jwt.claims', coalesce(v_antes, ''), true);
  RETURN jsonb_build_object('id', p_conta, 'nome', v_nome, 'empresa_id', v_empresa, 'permissoes', coalesce(v_ctx -> 'permissions', '[]'::jsonb),
    'administrador', coalesce((v_ctx ->> 'is_system_admin')::boolean, false), 'escopo', v_escopo);
END;
$function$;

CREATE FUNCTION public.bmg_beta_parceiro_ver_como(p_fornecedor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT f.organization_id INTO v_org FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor AND f.deleted_at IS NULL;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver este fornecedor.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_parceiro_vista(v_org, p_fornecedor, now() + interval '365 days');
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_pode_ver_como(uuid), public.bmg_beta_ver_como_empresas(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_ver_como_lista(uuid), public.bmg_beta_ver_como(uuid, uuid, uuid), public.bmg_beta_parceiro_ver_como(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ver_como_lista(uuid), public.bmg_beta_ver_como(uuid, uuid, uuid), public.bmg_beta_parceiro_ver_como(uuid) TO authenticated;

-- ==============================================================================
-- Ensaio: só leituras
-- ==============================================================================
DO $ensaio$
DECLARE
  q record; v_org uuid; v_admin uuid; v_outro record; r jsonb; v_ok boolean;
BEGIN
  FOR q IN SELECT DISTINCT op.organization_id, u.auth_user_id FROM public.org_perfil op
      JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
      JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
     WHERE op.tipo_negocio = 'gestao_fm' LIMIT 200
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', q.auth_user_id, 'role', 'authenticated')::text, true);
    IF public.bmg_beta_pode_ver_como(q.organization_id) THEN v_org := q.organization_id; v_admin := q.auth_user_id; EXIT; END IF;
  END LOOP;
  IF v_admin IS NULL THEN
    PERFORM set_config('request.jwt.claims', '', true);
    RAISE NOTICE 'Ensaio saltado: a BMG Services não tem nenhum administrador.'; RETURN;
  END IF;
  r := public.bmg_beta_ver_como_lista(v_org);
  IF jsonb_array_length(r) = 0 THEN RAISE EXCEPTION 'E1: a lista veio vazia'; END IF;
  FOR v_outro IN SELECT (x ->> 'id')::uuid AS id, (x #>> '{papeis,0,empresa_id}')::uuid AS empresa FROM jsonb_array_elements(r) x JOIN public.anew_users u ON u.id = (x ->> 'id')::uuid
      WHERE public.is_system_admin_user(v_admin) OR NOT public.is_system_admin_user(u.auth_user_id) LIMIT 5 LOOP
    r := public.bmg_beta_ver_como(v_org, v_outro.id, v_outro.empresa);
    IF jsonb_typeof(r -> 'permissoes') <> 'array' OR (r #>> '{escopo,anew_user_id}')::uuid IS DISTINCT FROM v_outro.id THEN RAISE EXCEPTION 'E2: as permissões não são as dessa pessoa'; END IF;
    IF auth.uid() IS DISTINCT FROM v_admin THEN RAISE EXCEPTION 'E3: quem pediu ficou com a identidade de outra pessoa'; END IF;
  END LOOP;
  -- quem não é administrador não passa
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  v_ok := false;
  BEGIN PERFORM public.bmg_beta_ver_como_lista(v_org); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'E4: a lista abriu a quem não é administrador'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
END;
$ensaio$;

DO $verificar$
BEGIN
  IF has_function_privilege('anon', 'public.bmg_beta_ver_como(uuid,uuid,uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public.bmg_beta_ver_como_lista(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_pode_ver_como(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: há funções do «Ver como» abertas a mais.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
