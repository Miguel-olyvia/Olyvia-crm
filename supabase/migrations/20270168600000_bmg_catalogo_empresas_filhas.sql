-- 20270168600000 — BMG-Services: liga o módulo «Catálogo» (org_modulos.modulo = 'catalogo') nas empresas BM24, BMClean e BMConcierge,
-- como já está na BMGest. A semente (20270160020000) tinha-o desligado nas filhas.
--
-- Âmbito estrito: só a chave 'catalogo' destas 3 organizações. Não mexe noutras chaves, na Mudelar, no Grupo BMLar, na BMGest
-- nem nas empresas «Beta». Idempotente (ON CONFLICT … DO UPDATE). As permissões (services.view) não mudam aqui.
--
-- Reverter: UPDATE public.org_modulos SET ativo = false WHERE modulo = 'catalogo' AND organization_id IN (<as 3 abaixo>);

DO $$
DECLARE
  v_orgs uuid[] := ARRAY[
    '872abff2-043f-41e1-99dd-0a8e305ddecb'::uuid,  -- BM24, Manutenção de Edifícios, Lda (manutencao)
    'd6e58e5c-dcc8-4915-b674-ac5aaa384016'::uuid,  -- BMClean, Serviços de Limpeza, Lda. (limpeza)
    '6b218c28-0916-4a81-82a0-f4bcf3d93103'::uuid   -- BMConcierge (concierge)
  ];
  v_n int;
BEGIN
  -- Guarda: as 3 têm de existir, ter o perfil BMG esperado e não ser «Beta».
  SELECT count(*) INTO v_n
    FROM public.anew_organizations o
    JOIN public.org_perfil p ON p.organization_id = o.id
   WHERE o.id = ANY (v_orgs)
     AND p.tipo_negocio IN ('manutencao', 'limpeza', 'concierge')
     AND o.name NOT ILIKE '%beta%';
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'catalogo BMG: esperadas 3 empresas filhas (BM24/BMClean/BMConcierge), encontradas %', v_n;
  END IF;

  INSERT INTO public.org_modulos (organization_id, modulo, ativo)
  SELECT unnest(v_orgs), 'catalogo', true
  ON CONFLICT (organization_id, modulo) DO UPDATE SET ativo = true
   WHERE public.org_modulos.ativo IS DISTINCT FROM true;
END $$;
