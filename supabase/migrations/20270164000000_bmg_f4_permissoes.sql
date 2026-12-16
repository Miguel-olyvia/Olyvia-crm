-- ==============================================================================
-- 20270164000000 — BMG-Services, Fase 4 (1/5): permissões das Equipas (+ leitura do Concierge para o Gestor FM)
-- ==============================================================================
-- Pedido do utilizador (16/12/2026, via coordenador): Fase 4 — limpeza, concierge, FM, consumíveis, agenda operacional e
-- equipas. Desenho: vault/olyvia-edificios/f4-desenho-bd.md.
--
-- O que muda (só o catálogo bmg.* e as permissões de papéis BMG; nenhuma chave fora de bmg.* é tocada):
--  1. Duas chaves novas (categoria 'bmg'):
--       bmg.equipas.ver     ver as equipas: horário (do RH), telefone de trabalho, edifícios atribuídos, carga semanal e
--                           certificação das pessoas da empresa (e, na gestora, das empresas ligadas aos seus edifícios);
--       bmg.equipas.editar  atribuir pessoas a edifícios (afeta, substituta, concierge…) e registar a certificação/formação.
--  2. Papéis:
--       BMGest  direcao_bmg          + equipas.ver, + equipas.editar
--       BMGest  gestor_fm            + equipas.ver, + equipas.editar, + concierge.ver (lê a portaria dos seus edifícios, como
--                                    já lê a limpeza; só leitura entre empresas)
--       BM24    responsavel_bm24     + equipas.ver, + equipas.editar
--       BMClean responsavel_bmclean  + equipas.ver, + equipas.editar
--       BMConcierge: o papel não-sistema da empresa filha da BMGest com org_perfil.tipo_negocio = 'concierge' que tem
--                    bmg.concierge.editar (o Responsável BMConcierge, criado por outra sessão a 16/12) + equipas.ver/editar
--       Grupo BMLar org_admin / org_editor (os papéis que já receberam bmg.* em 20270160010000) + equipas.ver/editar
--       super_admin / system_admin globais (como 20270160140000: claim service_role local à transação) + equipas.ver/editar
--     Técnicos, Concierge, Comercial e Financeiro BMG: nada muda.
-- Guardas: aborta se as chaves já existirem, se algum papel alvo não for exatamente o esperado, ou se algum papel alvo
-- (não global) tiver associações fora do Grupo BMLar (a Mudelar nunca é tocada).
-- Reversão: supabase/rascunhos/f4/REVERTER-f4.sql (secção 1).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $f4perm$
DECLARE
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_mudelar uuid; v_arvore uuid[];
  v_r record; v_n integer; v_ord integer; v_prev_claim text; v_outros_antes bigint; v_outros_depois bigint;
  k_novas constant text[] := ARRAY['bmg.equipas.ver', 'bmg.equipas.editar'];
BEGIN
  -- ---- dependências
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.ocorrencias.executar')
     OR NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.concierge.editar')
     OR to_regclass('public.bmg_ocorrencias') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as Fases 0/1 (catálogo bmg.* / bmg_ocorrencias).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = ANY (k_novas))
     OR EXISTS (SELECT 1 FROM public.anew_role_permissions WHERE permission_code = ANY (k_novas)) THEN
    RAISE EXCEPTION 'G2: bmg.equipas.* já existe.';
  END IF;

  -- ---- empresas (como em 20270160030000)
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bm24 FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmclean FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;
  SELECT o.id INTO STRICT v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_mudelar = ANY (v_arvore) THEN RAISE EXCEPTION 'S6: a Mudelar está na árvore do Grupo BMLar.'; END IF;

  -- ---- papéis alvo de organização (exatamente 1 por empresa/código; nenhum de sistema; sem associações fora do grupo)
  CREATE TEMP TABLE t_f4_alvo (org uuid, code text, por text[], role_id uuid) ON COMMIT DROP;
  INSERT INTO t_f4_alvo (org, code, por) VALUES
    (v_bmgest,  'direcao_bmg',         k_novas),
    (v_bmgest,  'gestor_fm',           k_novas || ARRAY['bmg.concierge.ver']),
    (v_bm24,    'responsavel_bm24',    k_novas),
    (v_bmclean, 'responsavel_bmclean', k_novas),
    (v_grupo,   'org_admin',           k_novas),
    (v_grupo,   'org_editor',          k_novas);
  FOR v_r IN SELECT * FROM t_f4_alvo LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.organization_id = v_r.org AND r.code = v_r.code AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
    IF v_n <> 1 THEN RAISE EXCEPTION 'P2: o papel % devia existir uma vez na sua empresa (há %).', v_r.code, v_n; END IF;
    UPDATE t_f4_alvo t SET role_id = r.id FROM public.anew_roles r
     WHERE t.code = v_r.code AND t.org = v_r.org AND r.organization_id = v_r.org AND r.code = v_r.code
       AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
  END LOOP;
  -- Responsável BMConcierge (papel não-sistema da empresa de concierge com bmg.concierge.editar)
  INSERT INTO t_f4_alvo (org, code, por, role_id)
  SELECT r.organization_id, r.code, k_novas, r.id FROM public.anew_roles r
    JOIN public.anew_hierarchy h ON h.child_org_id = r.organization_id AND h.parent_org_id = v_bmgest
    JOIN public.org_perfil op ON op.organization_id = r.organization_id AND op.tipo_negocio = 'concierge'
   WHERE r.deleted_at IS NULL AND r.is_system IS NOT TRUE AND r.organization_id = ANY (v_arvore)
     AND EXISTS (SELECT 1 FROM public.anew_role_permissions rp WHERE rp.role_id = r.id AND rp.permission_code = 'bmg.concierge.editar');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'P5: esperado 1 papel Responsável na BMConcierge (com bmg.concierge.editar); há %.', v_n; END IF;
  IF EXISTS (SELECT 1 FROM t_f4_alvo t JOIN public.anew_memberships m ON m.role_id = t.role_id
              WHERE NOT (m.organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'P3: um papel alvo tem associações fora do Grupo BMLar.';
  END IF;
  -- os org_admin/org_editor do Grupo têm de ser os da Fase 0 (já com bmg.*)
  IF EXISTS (SELECT 1 FROM t_f4_alvo t WHERE t.code IN ('org_admin', 'org_editor')
                AND NOT EXISTS (SELECT 1 FROM public.anew_role_permissions rp WHERE rp.role_id = t.role_id AND rp.permission_code = 'bmg.edificios.ver')) THEN
    RAISE EXCEPTION 'P4: os org_admin/org_editor do Grupo BMLar não têm as bmg.* da Fase 0.';
  END IF;

  -- ---- 1. catálogo
  SELECT coalesce(max(display_order), 900) + 1 INTO v_ord FROM public.anew_permissions WHERE code LIKE 'bmg.%';
  INSERT INTO public.anew_permissions (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
  VALUES
    ('bmg.equipas.ver', 'BMG: ver equipas',
     'Ver as equipas: horário (do RH), telefone de trabalho, edifícios atribuídos, carga semanal e certificação das pessoas da empresa (na gestora, também das empresas ligadas aos seus edifícios).',
     'bmg', 'bmg.edificios.ver', v_ord, false, 'organization', false),
    ('bmg.equipas.editar', 'BMG: gerir equipas',
     'Atribuir pessoas da empresa a edifícios (afeta, substituta, concierge, técnico) e registar a certificação e a formação no edifício.',
     'bmg', 'bmg.equipas.ver', v_ord + 1, false, 'organization', false);

  -- ---- 2. papéis de organização
  SELECT count(*) INTO v_outros_antes FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code LIKE 'bmg.%' AND rp.role_id NOT IN (SELECT role_id FROM t_f4_alvo)
     AND NOT (r.code IN ('super_admin', 'system_admin') AND r.is_system AND r.organization_id IS NULL);
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT t.role_id, c, NULL::uuid FROM t_f4_alvo t CROSS JOIN LATERAL unnest(t.por) c
  ON CONFLICT (role_id, permission_code) DO NOTHING;

  -- ---- 3. papéis globais de sistema (caminho de 20270160140000)
  FOR v_r IN SELECT r.id, r.code FROM public.anew_roles r
              WHERE r.code IN ('super_admin', 'system_admin') AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL LOOP
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_r.id, c, NULL::uuid FROM unnest(k_novas) c
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;

  -- ---- verificação
  SELECT count(*) INTO v_n FROM public.anew_roles r
   WHERE r.code IN ('super_admin', 'system_admin') AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V0: esperados 2 papéis globais de sistema (há %).', v_n; END IF;
  IF (SELECT count(*) FROM public.anew_role_permissions WHERE permission_code = 'bmg.equipas.ver') <> 9
     OR (SELECT count(*) FROM public.anew_role_permissions WHERE permission_code = 'bmg.equipas.editar') <> 9 THEN
    RAISE EXCEPTION 'V1: bmg.equipas.ver/editar deviam estar em 9 papéis cada.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
              WHERE rp.permission_code = ANY (k_novas)
                AND NOT (r.organization_id = ANY (v_arvore) OR (r.organization_id IS NULL AND r.is_system AND r.code IN ('super_admin', 'system_admin')))) THEN
    RAISE EXCEPTION 'V2: bmg.equipas.* num papel fora do Grupo BMLar.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM t_f4_alvo t JOIN public.anew_role_permissions rp ON rp.role_id = t.role_id
                  WHERE t.code = 'gestor_fm' AND rp.permission_code = 'bmg.concierge.ver') THEN
    RAISE EXCEPTION 'V3: gestor_fm sem bmg.concierge.ver.';
  END IF;
  SELECT count(*) INTO v_outros_depois FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code LIKE 'bmg.%' AND rp.role_id NOT IN (SELECT role_id FROM t_f4_alvo)
     AND NOT (r.code IN ('super_admin', 'system_admin') AND r.is_system AND r.organization_id IS NULL);
  IF v_outros_depois <> v_outros_antes THEN
    RAISE EXCEPTION 'V4: mudaram permissões bmg.* de outros papéis (% → %).', v_outros_antes, v_outros_depois;
  END IF;
  IF current_setting('request.jwt.claims', true) LIKE '%service_role%' THEN
    RAISE EXCEPTION 'V5: a claim service_role ficou posta.';
  END IF;
END;
$f4perm$;

COMMIT;
