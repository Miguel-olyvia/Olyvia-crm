-- ==============================================================================
-- 20270168700000 — Catálogo nas empresas BMG filhas: services.view + services.edit aos responsáveis
-- ==============================================================================
-- Pedido do utilizador (21/12/2026): depois de 20270168600000 (módulo Catálogo ligado na BM24, BMClean e BMConcierge),
-- dar services.view e services.edit APENAS a:
--   responsavel_bm24        (BM24        872abff2-043f-41e1-99dd-0a8e305ddecb)
--   responsavel_bmclean     (BMClean     d6e58e5c-dcc8-4915-b674-ac5aaa384016)
--   responsavel_bmconcierge (BMConcierge 6b218c28-0916-4a81-82a0-f4bcf3d93103)
-- Técnicos e todos os outros papéis/empresas ficam iguais. Nada além destas 2 permissões.
--
-- Como em 20270160030000 (bmg_papeis): os papéis são da própria empresa (organization_id), não de sistema, e a permissão
-- vale para quem tem o papel; por isso ABORTA se o papel não existir exatamente nessa empresa, for de sistema/apagado,
-- ou tiver alguma associação noutra organização (não pode chegar à Mudelar).
-- Idempotente: ON CONFLICT (role_id, permission_code) DO NOTHING; created_by NULL (migração).
-- Reversão: DELETE FROM anew_role_permissions WHERE permission_code IN ('services.view','services.edit')
--           AND role_id IN (os 3 papéis acima).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $conceder$
DECLARE
  v_r record;
  v_id uuid;
  v_n integer := 0;
BEGIN
  IF (SELECT count(*) FROM public.anew_permissions WHERE code IN ('services.view', 'services.edit')) <> 2 THEN
    RAISE EXCEPTION 'G1: faltam as permissões services.view / services.edit.';
  END IF;

  FOR v_r IN SELECT * FROM (VALUES
      ('872abff2-043f-41e1-99dd-0a8e305ddecb'::uuid, 'responsavel_bm24'),
      ('d6e58e5c-dcc8-4915-b674-ac5aaa384016'::uuid, 'responsavel_bmclean'),
      ('6b218c28-0916-4a81-82a0-f4bcf3d93103'::uuid, 'responsavel_bmconcierge')) t(org, code)
  LOOP
    SELECT r.id INTO v_id FROM public.anew_roles r
     WHERE r.organization_id = v_r.org AND r.code = v_r.code AND r.deleted_at IS NULL
       AND r.is_system IS NOT TRUE AND r.status = 'active';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'P1: papel % não encontrado (ativo, não de sistema) na empresa %.', v_r.code, v_r.org;
    END IF;
    IF EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.role_id = v_id AND m.organization_id <> v_r.org) THEN
      RAISE EXCEPTION 'P2: o papel % tem associações fora da sua empresa.', v_r.code;
    END IF;

    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    VALUES (v_id, 'services.view', NULL), (v_id, 'services.edit', NULL)
    ON CONFLICT (role_id, permission_code) DO NOTHING;

    v_n := v_n + (SELECT count(*) FROM public.anew_role_permissions rp
                   WHERE rp.role_id = v_id AND rp.permission_code IN ('services.view', 'services.edit'));
  END LOOP;

  IF v_n <> 6 THEN
    RAISE EXCEPTION 'V1: % atribuições services.view/edit nos 3 responsáveis (esperado 6).', v_n;
  END IF;
END;
$conceder$;

COMMIT;
