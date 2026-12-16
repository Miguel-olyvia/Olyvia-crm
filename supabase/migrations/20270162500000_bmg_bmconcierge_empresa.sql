-- ==============================================================================
-- 20270162500000 — BMG-Services: BMConcierge como EMPRESA, filha da BMGest (organização, perfil, módulos, papéis)
-- ==============================================================================
-- Decisão do utilizador (16/12/2026, via coordenador; substitui a regra de 15/12 «só três empresas; a Concierge é uma linha
-- de serviço da BMGest»): a BMConcierge é uma empresa, ao nível da BMClean e da BM24, filha da BMGest, e fica montada
-- exatamente como elas. Depende de 20270160000000…030000 (org_perfil/org_modulos, 33 bmg.*, papéis) e 20270160130000
-- (bmg.ocorrencias.executar).
--
-- O que faz:
--  1. org_perfil.tipo_negocio passa a aceitar 'concierge' (CHECK alargado; nada mais muda na tabela).
--  2. Organização «BMConcierge» em anew_organizations com as mesmas colunas das irmãs copiadas (type 'empresa', status 'active',
--     is_fiscal false, is_work_org true, sector/description/phone nulos, created_by nulo). Sem NIF: as irmãs também não têm
--     entidade fiscal (fica para o utilizador em Definições). Sem logótipo. O gatilho ensure_organization_entity_identity
--     cria a ficha (anew_entities) e os gatilhos de criação semeiam negocio_workflow_config e hr_ausencias_tipos, como em
--     qualquer organização nova.
--     Porque não rpc_create_organization: exige uma conta autenticada e chama bootstrap_org_creator, que cria na empresa nova
--     os papéis org_admin (com TODAS as permissões, incluindo bmg.contratos.editar) e viewer e associa quem cria. A BMClean e
--     a BM24 não têm nada disso (usam os papéis do Grupo e os papéis BMG) e a regra «contratos só de leitura nas filhas»
--     ficaria furada. Aqui reproduz-se o que essa RPC escreve na organização e na hierarquia, sem o bootstrap.
--  3. anew_hierarchy: BMGest → BMConcierge com relationship_type 'PARENT_OF' e is_primary true (iguais às irmãs).
--  4. org_perfil: tipo_negocio 'concierge', tema 'bmg', cor_acento #E92063 (o 340 82% 52% do modelo, secção 8; editável).
--  5. org_modulos: as 35 linhas da BMClean, com os mesmos valores (edifícios, contratos só leitura, inventário, RH, Eu).
--  6. Papéis (como 20270160030000/130000 para a BMClean, trocando limpeza por concierge):
--       tecnico_de_concierge     «Técnico de concierge»     = tecnico_de_limpeza  com bmg.limpeza.* → bmg.concierge.*
--       responsavel_bmconcierge  «Responsável BMConcierge»  = responsavel_bmclean com bmg.limpeza.* → bmg.concierge.*
--     Guarda: os dois papéis da BMClean têm de ter hoje exatamente as listas esperadas (se mudaram, aborta: decidir à mão).
--     Ninguém é associado aos papéis novos nem à empresa (a passagem das pessoas faz-se em Utilizadores).
--     O papel «concierge» da BMGest (20270160030000, sem associações) NÃO é tocado.
-- Mudelar: não é tocada (guardas S6/V*). Nenhuma política, função ou tabela existente é alterada além do CHECK do ponto 1.
-- Reversão: supabase/rascunhos/REVERTER-bmconcierge.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.org_perfil') IS NULL OR to_regclass('public.org_modulos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270160000000 (org_perfil/org_modulos).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.ocorrencias.executar')
     OR NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.concierge.editar') THEN
    RAISE EXCEPTION 'G1: falta 20270160010000/20270160130000 (bmg.concierge.*, bmg.ocorrencias.executar).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.org_perfil'::regclass AND conname = 'org_perfil_tipo_negocio_check') THEN
    RAISE EXCEPTION 'G1: o CHECK org_perfil_tipo_negocio_check não existe com esse nome.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_perfil WHERE tipo_negocio = 'concierge')
     OR EXISTS (SELECT 1 FROM public.anew_organizations WHERE name ILIKE 'BMConcierge%' OR name ILIKE 'BMG Concierge%') THEN
    RAISE EXCEPTION 'G2: a BMConcierge já existe.';
  END IF;
END;
$guardas$;

-- ---- 1. CHECK do tipo de negócio (só acrescenta 'concierge')
ALTER TABLE public.org_perfil DROP CONSTRAINT org_perfil_tipo_negocio_check;
ALTER TABLE public.org_perfil ADD CONSTRAINT org_perfil_tipo_negocio_check
  CHECK (tipo_negocio IN ('obras', 'limpeza', 'manutencao', 'concierge', 'gestao_fm', 'holding'));

DO $empresa$
DECLARE
  k_a constant text[] := ARRAY['hr.pessoas.view.own', 'hr.pessoas.documentos.view.own', 'hr.ausencias.view.own', 'hr.ausencias.pedir',
                               'hr.assiduidade.view.own', 'hr.assiduidade.picar', 'scheduling.items.view'];
  k_chefia constant text[] := ARRAY['hr.assiduidade.equipa.view', 'hr.ausencias.aprovar.chefia'];
  k_inv constant text[] := ARRAY['inventory.view', 'warehouses.view'];
  -- BMClean hoje (20270160030000 + 20270160130000)
  k_tec_lim constant text[] := ARRAY['bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.ocorrencias.executar', 'bmg.limpeza.ver',
                                     'bmg.limpeza.registar'];
  k_resp_lim constant text[] := ARRAY['bmg.limpeza.ver', 'bmg.limpeza.editar', 'bmg.limpeza.registar', 'bmg.ocorrencias.ver',
                                      'bmg.ocorrencias.criar', 'bmg.ocorrencias.editar', 'bmg.ocorrencias.executar', 'bmg.contratos.ver',
                                      'bmg.relatorio.ver', 'bmg.edificios.ver'];
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_mudelar uuid; v_conc uuid;
  v_arvore uuid[];
  v_r record; v_id uuid; v_n integer; v_esperado text[]; v_tem text[];
BEGIN
  -- ---- empresas (como em 20270160030000): nome + posição na árvore; INTO STRICT aborta com 0 ou >1
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bm24 FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmclean FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';

  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;
  IF cardinality(v_arvore) <> 4 OR NOT (v_arvore @> ARRAY[v_grupo, v_bmgest, v_bm24, v_bmclean]) THEN
    RAISE EXCEPTION 'S5: a árvore do Grupo BMLar não é exatamente Grupo, BMGest, BM24 e BMClean.';
  END IF;
  IF v_mudelar = ANY (v_arvore) THEN RAISE EXCEPTION 'S6: a Mudelar está na árvore do Grupo BMLar.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_bmclean AND tipo_negocio = 'limpeza')
     OR (SELECT count(*) FROM public.org_modulos WHERE organization_id = v_bmclean) <> 35 THEN
    RAISE EXCEPTION 'S7: a BMClean não tem o perfil/módulos da semente 20270160020000 (35 linhas).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id IN (v_bm24, v_bmclean)
                AND (h.parent_org_id <> v_bmgest OR h.relationship_type <> 'PARENT_OF' OR h.is_primary IS NOT TRUE)) THEN
    RAISE EXCEPTION 'S8: a ligação das irmãs à BMGest não é PARENT_OF/primária (rever antes de copiar).';
  END IF;

  -- os papéis da BMClean têm de ser os esperados (é deles que se copia)
  FOR v_r IN SELECT * FROM (VALUES ('tecnico_de_limpeza', k_tec_lim || k_inv || k_a),
                                   ('responsavel_bmclean', k_resp_lim || k_inv || k_chefia || k_a)) AS x(code, perms) LOOP
    v_esperado := ARRAY(SELECT DISTINCT c FROM unnest(v_r.perms) c ORDER BY 1);
    v_tem := ARRAY(SELECT rp.permission_code FROM public.anew_roles r JOIN public.anew_role_permissions rp ON rp.role_id = r.id
                    WHERE r.organization_id = v_bmclean AND r.code = v_r.code AND r.deleted_at IS NULL ORDER BY 1);
    IF v_tem IS DISTINCT FROM v_esperado THEN
      RAISE EXCEPTION 'S9: o papel % da BMClean mudou desde 20270160130000 (tem %, esperado %).', v_r.code, v_tem, v_esperado;
    END IF;
  END LOOP;

  -- ---- 2. organização (colunas que rpc_create_organization escreve; valores iguais aos das irmãs)
  INSERT INTO public.anew_organizations (name, type, description, status, sector, phone, is_fiscal, created_by, is_work_org, metadata)
  VALUES ('BMConcierge', 'empresa', NULL, 'active', NULL, NULL, false, NULL, true, '{}'::jsonb)
  RETURNING id INTO v_conc;

  -- ---- 3. hierarquia
  INSERT INTO public.anew_hierarchy (parent_org_id, child_org_id, relationship_type, is_primary, created_by)
  VALUES (v_bmgest, v_conc, 'PARENT_OF', true, NULL);

  -- ---- 4. perfil
  INSERT INTO public.org_perfil (organization_id, tipo_negocio, tema, cor_acento)
  VALUES (v_conc, 'concierge', 'bmg', '#E92063');

  -- ---- 5. módulos: cópia da BMClean
  INSERT INTO public.org_modulos (organization_id, modulo, ativo)
  SELECT v_conc, m.modulo, m.ativo FROM public.org_modulos m WHERE m.organization_id = v_bmclean;

  -- ---- 6. papéis (as mesmas colunas de rpc_create_role, como 20270160030000)
  FOR v_r IN SELECT * FROM (VALUES
      ('tecnico_de_concierge', 'Técnico de concierge',
       'BMConcierge: portaria e receção nos edifícios (livro, visitas, encomendas) e execução das ocorrências da empresa.',
       ARRAY(SELECT replace(c, 'bmg.limpeza.', 'bmg.concierge.') FROM unnest(k_tec_lim) c) || k_inv || k_a),
      ('responsavel_bmconcierge', 'Responsável BMConcierge',
       'BMConcierge: portaria e turnos, ocorrências, contratos e relatório (só leitura) e a chefia de RH da equipa.',
       ARRAY(SELECT replace(c, 'bmg.limpeza.', 'bmg.concierge.') FROM unnest(k_resp_lim) c) || k_inv || k_chefia || k_a)
    ) AS x(code, name, description, perms) LOOP
    IF EXISTS (SELECT 1 FROM unnest(v_r.perms) c WHERE NOT EXISTS (SELECT 1 FROM public.anew_permissions p WHERE p.code = c)) THEN
      RAISE EXCEPTION 'P4: permissões inexistentes em %.', v_r.code;
    END IF;
    IF 'bmg.contratos.editar' = ANY (v_r.perms) OR 'system.manage' = ANY (v_r.perms) OR EXISTS (SELECT 1 FROM unnest(v_r.perms) c WHERE c LIKE 'bmg.limpeza.%') THEN
      RAISE EXCEPTION 'P6: permissão proibida em %.', v_r.code;
    END IF;
    INSERT INTO public.anew_roles (code, name, description, can_sign_contracts, organization_id, created_by)
    VALUES (v_r.code, v_r.name, v_r.description, false, v_conc, NULL)
    RETURNING id INTO v_id;
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_id, c, NULL::uuid FROM (SELECT DISTINCT unnest(v_r.perms) AS c) x
    ON CONFLICT (role_id, permission_code) DO NOTHING;
  END LOOP;

  -- ---- verificação final
  IF NOT EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = v_conc AND o.entity_id IS NOT NULL AND o.is_work_org) THEN
    RAISE EXCEPTION 'V1: a organização ficou sem ficha (entity_id) ou sem is_work_org.';
  END IF;
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;
  IF cardinality(v_arvore) <> 5 OR NOT (v_conc = ANY (v_arvore)) OR v_mudelar = ANY (v_arvore) THEN
    RAISE EXCEPTION 'V2: a árvore do Grupo BMLar não ficou com 5 empresas (ou apanhou a Mudelar).';
  END IF;
  IF (SELECT count(*) FROM public.org_modulos WHERE organization_id = v_conc) <> 35
     OR EXISTS (SELECT 1 FROM public.org_modulos a JOIN public.org_modulos b ON b.modulo = a.modulo AND b.organization_id = v_bmclean
                 WHERE a.organization_id = v_conc AND a.ativo IS DISTINCT FROM b.ativo)
     OR NOT public.org_modulo_ativo(v_conc, 'bmg_edificios') THEN
    RAISE EXCEPTION 'V3: os módulos da BMConcierge não ficaram iguais aos da BMClean.';
  END IF;
  -- mesmas permissões da BMClean, com limpeza → concierge
  FOR v_r IN SELECT * FROM (VALUES ('tecnico_de_limpeza', 'tecnico_de_concierge'), ('responsavel_bmclean', 'responsavel_bmconcierge')) AS x(de, para) LOOP
    v_esperado := ARRAY(SELECT replace(rp.permission_code, 'bmg.limpeza.', 'bmg.concierge.') FROM public.anew_roles r
                          JOIN public.anew_role_permissions rp ON rp.role_id = r.id
                         WHERE r.organization_id = v_bmclean AND r.code = v_r.de AND r.deleted_at IS NULL ORDER BY 1);
    v_tem := ARRAY(SELECT rp.permission_code FROM public.anew_roles r JOIN public.anew_role_permissions rp ON rp.role_id = r.id
                    WHERE r.organization_id = v_conc AND r.code = v_r.para AND r.deleted_at IS NULL ORDER BY 1);
    IF v_tem IS DISTINCT FROM v_esperado THEN RAISE EXCEPTION 'V4: % não bate com %.', v_r.para, v_r.de; END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM public.anew_roles WHERE organization_id = v_conc;
  IF v_n <> 2 THEN RAISE EXCEPTION 'V5: % papéis na BMConcierge (esperado 2).', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.anew_memberships WHERE organization_id = v_conc) THEN
    RAISE EXCEPTION 'V6: há associações na BMConcierge.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_mudelar) OR EXISTS (SELECT 1 FROM public.org_modulos WHERE organization_id = v_mudelar) THEN
    RAISE EXCEPTION 'V7: a Mudelar ficou com linhas.';
  END IF;
  RAISE NOTICE 'BMConcierge criada: %', v_conc;
END;
$empresa$;

COMMIT;
