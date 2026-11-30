-- 20270132350000: as permissões novas dos Ativos ficam só no Super Admin (decisão do dono, 30/11: «as permissões só dás ao super admin»).
--
-- Só base de RH. A 20270132100000 deu ativos.custos.view, ativos.licencas.view/edit e ativos.linhas.view/edit ao Super Admin e ao
-- System Admin. Esta tira-as do System Admin (papel global de sistema, 3 utilizadores em 30/11, nenhum na nike). Efeito: quem só tem o
-- System Admin continua a ver a lista de ativos (ativos.view), mas sem valores, e deixa de registar e editar ativos (exigem ver custos).
-- ativos.view e ativos.edit do System Admin não se tocam. As permissões de papéis de sistema estão protegidas por gatilho: tal como a
-- 20270132100000, a escrita faz-se com request.jwt.claims de service_role só à volta do DELETE, reposto logo a seguir.
-- Reverter: voltar a inserir as 5 linhas em anew_role_permissions (mesmo padrão).

BEGIN;

DO $so_super$
DECLARE
  c_novas      constant text[] := ARRAY['ativos.custos.view', 'ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit'];
  v_sys        uuid;
  v_super      uuid;
  v_n          integer;
  v_prev_claim text;
BEGIN
  SELECT count(*) INTO v_n FROM public.anew_roles r
   WHERE r.code IN ('system_admin', 'super_admin') AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'PSA01: papeis globais de sistema system_admin e super_admin: % (esperado 2)', v_n;
  END IF;
  SELECT r.id INTO v_sys FROM public.anew_roles r
   WHERE r.code = 'system_admin' AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
  SELECT r.id INTO v_super FROM public.anew_roles r
   WHERE r.code = 'super_admin' AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;

  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp WHERE rp.role_id = v_super AND rp.permission_code = ANY (c_novas);
  IF v_n <> 5 THEN
    RAISE EXCEPTION 'PSA02: o Super Admin nao tem as 5 permissoes novas (tem %)', v_n;
  END IF;

  v_prev_claim := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  DELETE FROM public.anew_role_permissions rp WHERE rp.role_id = v_sys AND rp.permission_code = ANY (c_novas);
  PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);

  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp WHERE rp.role_id = v_sys AND rp.permission_code = ANY (c_novas);
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'PSA03: o System Admin ainda tem permissoes novas (%)', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp WHERE rp.role_id = v_sys AND rp.permission_code IN ('ativos.view', 'ativos.edit');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'PSA04: o System Admin perdeu ativos.view ou ativos.edit (tem %)', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp WHERE rp.permission_code = ANY (c_novas);
  IF v_n <> 5 THEN
    RAISE EXCEPTION 'PSA05: as permissoes novas deviam estar so no Super Admin (ha %)', v_n;
  END IF;
END
$so_super$;

COMMIT;
