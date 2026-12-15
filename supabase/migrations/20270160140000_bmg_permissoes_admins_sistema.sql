-- ==============================================================================
-- 20270160140000 — BMG-Services: todas as permissões bmg.* nos papéis GLOBAIS de sistema super_admin e system_admin
-- ==============================================================================
-- Pedido do utilizador (15/12/2026, via coordenador, «sim avança com a b»): um membro da BMGest com o papel de sistema
-- super_admin não via o menu Edifícios — os papéis globais super_admin e system_admin (organization_id NULL, is_system) tinham
-- 0 chaves bmg.*. Dá-lhes as 34 (as 33 da Fase 0 + bmg.ocorrencias.executar), pelo código, idempotente.
--
-- Caminho suportado (o mesmo de 20270131100000 / 20270134500000 / 20270138800000): protect_system_role_permissions só deixa
-- escrever em papéis de sistema com a claim service_role, por isso a claim é posta LOCAL à transação e reposta logo a seguir.
-- Nenhum gatilho é desligado; nenhuma proteção muda. Nenhum outro papel é tocado.
--
-- Efeito noutras organizações (ex.: Mudelar): as permissões valem por associação (has_anew_permission_in_org), e o módulo
-- bmg_edificios só está ativo na BMGest/BM24/BMClean; numa organização sem o módulo as RPC recusam (BMG003) e as políticas
-- não mostram nada (nenhum edifício está ligado a ela). Muda apenas a lista de permissões de get_user_context dos membros
-- super_admin/system_admin (aceite pelo utilizador).
-- Reversão: (com a mesma claim local) DELETE FROM anew_role_permissions WHERE permission_code LIKE 'bmg.%' AND role_id IN
--           (os 2 papéis globais).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $conceder$
DECLARE
  v_papel text;
  v_role uuid;
  v_n integer;
  v_prev_claim text;
  v_outros_antes bigint;
  v_outros_depois bigint;
BEGIN
  IF (SELECT count(*) FROM public.anew_permissions WHERE code LIKE 'bmg.%') <> 34
     OR NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.ocorrencias.executar') THEN
    RAISE EXCEPTION 'G1: o catálogo bmg.* devia ter 34 chaves (falta 20270160130000?).';
  END IF;
  SELECT count(*) INTO v_outros_antes FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code LIKE 'bmg.%'
     AND NOT (r.code IN ('super_admin', 'system_admin') AND r.is_system AND r.organization_id IS NULL);

  FOREACH v_papel IN ARRAY ARRAY['super_admin', 'system_admin'] LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'G2: % papéis % globais de sistema (esperado 1).', v_n, v_papel;
    END IF;
    SELECT r.id INTO v_role FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_role, p.code, NULL::uuid FROM public.anew_permissions p WHERE p.code LIKE 'bmg.%'
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);

    IF (SELECT count(*) FROM public.anew_role_permissions WHERE role_id = v_role AND permission_code LIKE 'bmg.%') <> 34 THEN
      RAISE EXCEPTION 'V1: % não ficou com as 34 bmg.*.', v_papel;
    END IF;
  END LOOP;

  SELECT count(*) INTO v_outros_depois FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code LIKE 'bmg.%'
     AND NOT (r.code IN ('super_admin', 'system_admin') AND r.is_system AND r.organization_id IS NULL);
  IF v_outros_depois <> v_outros_antes THEN
    RAISE EXCEPTION 'V2: mudaram permissões bmg.* de outros papéis (% → %).', v_outros_antes, v_outros_depois;
  END IF;
  IF current_setting('request.jwt.claims', true) LIKE '%service_role%' THEN
    RAISE EXCEPTION 'V3: a claim service_role ficou posta.';
  END IF;
END;
$conceder$;

COMMIT;
