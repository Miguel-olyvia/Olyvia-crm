-- 20270166800000 — BMG: «Utilizadores e Perfis» também nas filhas da BMGest (BMClean, BM24, BMConcierge).
-- Pedido do utilizador (18/12): criar utilizadores dentro de cada empresa, como nas outras. A semente (20270160020000 / 20270162500000)
-- só tinha o módulo `users` ligado na BMGest. Só dados de org_modulos; sem tabelas, permissões nem papéis. As empresas «… Beta»
-- (ramo BMG Beta, outra sessão) ficam como estão. Quem vê o menu continua a depender de users.view / roles.view na empresa.
-- Reversão: UPDATE public.org_modulos SET ativo = false WHERE modulo = 'users' AND organization_id IN (as 3).
DO $$
DECLARE
  v_bmgest uuid;
  v_filhas uuid[];
  v_n int;
BEGIN
  SELECT count(*) INTO v_n FROM public.anew_organizations o
   WHERE o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  IF v_n <> 1 THEN RAISE EXCEPTION 'U1: % BMGest (esperado 1).', v_n; END IF;
  SELECT o.id INTO v_bmgest FROM public.anew_organizations o WHERE o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;

  SELECT array_agg(o.id) INTO v_filhas
    FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.deleted_at IS NULL
     AND (o.name ILIKE 'BMClean,%' OR o.name ILIKE 'BM24,%' OR o.name = 'BMConcierge');
  IF coalesce(array_length(v_filhas, 1), 0) <> 3 THEN
    RAISE EXCEPTION 'U2: % filhas (BMClean, BM24, BMConcierge) da BMGest (esperado 3).', coalesce(array_length(v_filhas, 1), 0);
  END IF;

  INSERT INTO public.org_modulos (organization_id, modulo, ativo)
  SELECT unnest(v_filhas), 'users', true
  ON CONFLICT (organization_id, modulo) DO UPDATE SET ativo = true, updated_at = now();
END $$;
