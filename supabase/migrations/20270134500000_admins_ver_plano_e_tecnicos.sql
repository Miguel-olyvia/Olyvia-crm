-- 03/12/2026: as permissões de 20270134400000 (negocios.obra.ver «Ver o plano de obra», negocios.tecnicos.ver «Ver o ecrã dos
-- técnicos») não apareciam no editor de perfis: quem não é administrador de sistema só vê (e dá) as permissões que ele próprio tem
-- (useCatalogoPermissoes / permissoesVisiveis), e os papéis de administrador não as tinham. Dão-se a super_admin e system_admin
-- (papéis de sistema: o gatilho protect_system_role_permissions só deixa com a claim service_role, local à transação, como em
-- 20270105600000) e aos org_admin de cada organização. Só dados.
DO $$
DECLARE
  v_prev_claim text;
BEGIN
  v_prev_claim := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);

  INSERT INTO public.anew_role_permissions (role_id, permission_code)
  SELECT r.id, c.code
  FROM public.anew_roles r
  CROSS JOIN (VALUES ('negocios.obra.ver'), ('negocios.tecnicos.ver')) AS c(code)
  WHERE r.deleted_at IS NULL
    AND ((r.code IN ('super_admin', 'system_admin') AND r.is_system = true AND r.organization_id IS NULL) OR r.code = 'org_admin')
  ON CONFLICT (role_id, permission_code) DO NOTHING;

  PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
END $$;
