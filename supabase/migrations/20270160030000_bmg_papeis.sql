-- ==============================================================================
-- 20270160030000 — BMG-Services, Fase 0: papéis próprios das empresas BMG (BMGest, BM24, BMClean)
-- ==============================================================================
-- Pedido do utilizador (15/12/2026, via coordenador): papéis BMG próprios, porque os papéis do Grupo BMLar são partilhados com a
-- Mudelar (20270160010000 só pôde dar bmg.* a org_admin/org_editor). RASCUNHO: ainda não aprovado. Depende de 20270160000000 a
-- 20270160020000 (lê org_perfil para confirmar a empresa).
--
-- Cria 9 papéis de organização, como o ecrã Perfis os cria (rpc_create_role): code (= gerarCodigo(nome) do frontend: sem
-- acentos, minúsculas, «_»), name, description, can_sign_contracts=false, organization_id = a empresa BMG; is_system=false,
-- is_default=false, status='active' (predefinições). created_by NULL (migração, como os papéis do Grupo).
-- NINGUÉM é associado aos papéis novos: a passagem das pessoas faz-se em Utilizadores, pelo administrador.
--
--   empresa  code                   bmg.*                                                       outras (mínimo para os módulos ligados)
--   BMGest   comercial_bmg          comercial ver/editar, metodo ver/editar, edificios.ver,     A + agenda (items create/edit) + CRM
--                                   contratos.ver, ocorrencias.ver                              (pessoas.view, clients.view, leads view/
--                                                                                               create/edit) + catálogo (services/products view)
--   BMGest   gestor_fm              edificios ver/editar; ocorrencias ver/criar/editar/          A + agenda (items create/edit, resources.view)
--                                   aprovar_estimativa/ver_grupo_edificio; manutencao.ver;      + dashboard.view + inventory.view, warehouses.view
--                                   limpeza.ver; fm ver/editar/avaliacao; contratos.ver;        + clients.view
--                                   relatorio ver/publicar; portal.gerir
--   BMGest   financeiro_bmg         contratos ver/editar; faturacao ver/editar/ver_grupo;       A + dashboard.view + clients.view
--                                   custos.ver; edificios.ver
--   BMGest   concierge              concierge ver/registar; edificios.ver; ocorrencias ver/criar A
--   BMGest   direcao_bmg            todas as 33                                                 A + dashboard.view + controlo_gestao.view + CRM só ver
--                                                                                               (pessoas.view, clients.view, leads.view) + catálogo
--                                                                                               (services/products view) + inventory.view,
--                                                                                               warehouses.view + hr.pessoas.view
--   BM24     tecnico_de_manutencao  edificios.ver; ocorrencias ver/criar/editar;                A + inventory.view, warehouses.view + fleet.self
--                                   manutencao ver/editar
--   BM24     responsavel_bm24       as do técnico + contratos.ver + relatorio.ver               as do técnico + fleet.view + chefia de RH
--                                                                                               (hr.assiduidade.equipa.view, hr.ausencias.aprovar.chefia)
--   BMClean  tecnico_de_limpeza     edificios.ver; ocorrencias ver/criar; limpeza ver/registar  A + inventory.view, warehouses.view
--   BMClean  responsavel_bmclean    limpeza ver/editar/registar; ocorrencias ver/criar/editar;  as do técnico de limpeza + chefia de RH
--                                   contratos.ver; relatorio.ver; + edificios.ver (*)
--   A = «Eu» do RH + Atividades: hr.pessoas.view.own, hr.pessoas.documentos.view.own, hr.ausencias.view.own, hr.ausencias.pedir,
--       hr.assiduidade.view.own, hr.assiduidade.picar (= papel «colaborador» da Mudelar) + scheduling.items.view (Atividades).
--   (*) edificios.ver acrescentado ao Responsável BMClean (não estava no pedido): o técnico dele tem-no e sem ele não abre a
--       carteira dos edifícios onde trabalha. Retirar se não for para ter.
--   bmg.contratos.editar só em direcao_bmg e financeiro_bmg (BMGest). Nenhum papel da BM24/BMClean o recebe.
--   Sem inventory.edit nos técnicos: o material das ocorrências sairá pela RPC bmg_aplicar_material (Fase 1, verifica
--   bmg.ocorrencias.editar), não por rpc_decrement_stock (que pede inventory.edit e deixaria mexer no stock todo).
--   Sem permissões perigosas fora de bmg.* (nenhuma das escolhidas tem is_dangerous).
-- Reversão: DELETE FROM anew_roles WHERE organization_id IN (BMGest, BM24, BMClean) AND code IN (os 9) (sem associações).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $papeis$
DECLARE
  k_a constant text[] := ARRAY['hr.pessoas.view.own', 'hr.pessoas.documentos.view.own', 'hr.ausencias.view.own', 'hr.ausencias.pedir',
                               'hr.assiduidade.view.own', 'hr.assiduidade.picar', 'scheduling.items.view'];
  k_chefia constant text[] := ARRAY['hr.assiduidade.equipa.view', 'hr.ausencias.aprovar.chefia'];
  k_tec_man_bmg constant text[] := ARRAY['bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.ocorrencias.criar', 'bmg.ocorrencias.editar',
                                         'bmg.manutencao.ver', 'bmg.manutencao.editar'];
  k_tec_lim_bmg constant text[] := ARRAY['bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.ocorrencias.criar', 'bmg.limpeza.ver',
                                         'bmg.limpeza.registar'];
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_mudelar uuid;
  v_arvore uuid[];
  v_n integer;
  v_r record;
  v_id uuid;
  v_falta text;
BEGIN
  -- ---- dependências
  IF to_regclass('public.org_perfil') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270160000000 (org_perfil).';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions WHERE code LIKE 'bmg.%') <> 33 THEN
    RAISE EXCEPTION 'G1: falta 20270160010000 (33 permissões bmg.*).';
  END IF;

  -- ---- as empresas: nome + posição na árvore (como em 20270160020000) + perfil semeado. INTO STRICT: aborta com 0 ou >1.
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bm24 FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmclean FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;

  WITH RECURSIVE arv AS (
    SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id
  ) SELECT array_agg(id) INTO v_arvore FROM arv;
  SELECT o.id INTO STRICT v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_mudelar = ANY (v_arvore) THEN RAISE EXCEPTION 'S6: a Mudelar está na árvore do Grupo BMLar.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_bmgest  AND tipo_negocio = 'gestao_fm')
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_bm24    AND tipo_negocio = 'manutencao')
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_bmclean AND tipo_negocio = 'limpeza') THEN
    RAISE EXCEPTION 'S7: falta a semente 20270160020000 (org_perfil das empresas).';
  END IF;

  -- ---- definição dos papéis
  CREATE TEMP TABLE t_bmg_papeis (org uuid, code text, name text, description text, perms text[]) ON COMMIT DROP;
  INSERT INTO t_bmg_papeis VALUES
    (v_bmgest, 'comercial_bmg', 'Comercial BMG',
     'BMGest: oportunidades de edifícios, orçamentos pelo Método BMG e agenda comercial.',
     ARRAY['bmg.comercial.ver', 'bmg.comercial.editar', 'bmg.metodo.ver', 'bmg.metodo.editar', 'bmg.edificios.ver',
           'bmg.contratos.ver', 'bmg.ocorrencias.ver',
           'scheduling.items.create', 'scheduling.items.edit', 'pessoas.view', 'clients.view', 'leads.view', 'leads.create',
           'leads.edit', 'services.view', 'products.view'] || k_a),
    (v_bmgest, 'gestor_fm', 'Gestor FM',
     'BMGest: gestão dos edifícios (FM), ocorrências de todas as empresas nos edifícios que gere, relatório e portal do cliente.',
     ARRAY['bmg.edificios.ver', 'bmg.edificios.editar', 'bmg.ocorrencias.ver', 'bmg.ocorrencias.criar', 'bmg.ocorrencias.editar',
           'bmg.ocorrencias.aprovar_estimativa', 'bmg.ocorrencias.ver_grupo_edificio', 'bmg.manutencao.ver', 'bmg.limpeza.ver',
           'bmg.fm.ver', 'bmg.fm.editar', 'bmg.fm.avaliacao', 'bmg.contratos.ver', 'bmg.relatorio.ver', 'bmg.relatorio.publicar',
           'bmg.portal.gerir',
           'scheduling.items.create', 'scheduling.items.edit', 'scheduling.resources.view', 'dashboard.view', 'inventory.view',
           'warehouses.view', 'clients.view'] || k_a),
    (v_bmgest, 'financeiro_bmg', 'Financeiro BMG',
     'BMGest: contratos-avença, faturação mensal e extras de todas as empresas do grupo, custos e margens.',
     ARRAY['bmg.contratos.ver', 'bmg.contratos.editar', 'bmg.faturacao.ver', 'bmg.faturacao.editar', 'bmg.faturacao.ver_grupo',
           'bmg.custos.ver', 'bmg.edificios.ver',
           'dashboard.view', 'clients.view'] || k_a),
    (v_bmgest, 'concierge', 'Concierge',
     'BMGest: porteiro/rececionista; livro da portaria, visitas e abertura de ocorrências.',
     ARRAY['bmg.concierge.ver', 'bmg.concierge.registar', 'bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.ocorrencias.criar'] || k_a),
    (v_bmgest, 'direcao_bmg', 'Direção BMG',
     'BMGest: Direção; todas as permissões BMG (inclui validar o Método e autorizar margens) e leitura dos módulos ligados.',
     ARRAY(SELECT p.code FROM public.anew_permissions p WHERE p.code LIKE 'bmg.%')
       || ARRAY['dashboard.view', 'controlo_gestao.view', 'pessoas.view', 'clients.view', 'leads.view', 'services.view',
                'products.view', 'inventory.view', 'warehouses.view', 'hr.pessoas.view'] || k_a),
    (v_bm24, 'tecnico_de_manutencao', 'Técnico de manutenção',
     'BM24: ocorrências e manutenção nos edifícios, material da carrinha, registo na própria viatura.',
     k_tec_man_bmg || ARRAY['inventory.view', 'warehouses.view', 'fleet.self'] || k_a),
    (v_bm24, 'responsavel_bm24', 'Responsável BM24',
     'BM24: o que o técnico faz, mais contratos e relatório (só leitura), a frota e a chefia de RH da equipa.',
     k_tec_man_bmg || ARRAY['bmg.contratos.ver', 'bmg.relatorio.ver', 'inventory.view', 'warehouses.view', 'fleet.self', 'fleet.view']
       || k_chefia || k_a),
    (v_bmclean, 'tecnico_de_limpeza', 'Técnico de limpeza',
     'BMClean: registo da limpeza e abertura de ocorrências nos edifícios; consumíveis da arrecadação (ver).',
     k_tec_lim_bmg || ARRAY['inventory.view', 'warehouses.view'] || k_a),
    (v_bmclean, 'responsavel_bmclean', 'Responsável BMClean',
     'BMClean: planos e registo de limpeza, ocorrências, contratos e relatório (só leitura) e a chefia de RH da equipa.',
     ARRAY['bmg.limpeza.ver', 'bmg.limpeza.editar', 'bmg.limpeza.registar', 'bmg.ocorrencias.ver', 'bmg.ocorrencias.criar',
           'bmg.ocorrencias.editar', 'bmg.contratos.ver', 'bmg.relatorio.ver', 'bmg.edificios.ver',
           'inventory.view', 'warehouses.view'] || k_chefia || k_a);

  -- ---- guardas
  FOR v_r IN SELECT * FROM t_bmg_papeis LOOP
    IF v_r.org IS NULL OR NOT (v_r.org = ANY (v_arvore)) OR v_r.org = v_mudelar OR v_r.org = v_grupo THEN
      RAISE EXCEPTION 'P1: o papel % seria criado fora da BMGest/BM24/BMClean.', v_r.code;
    END IF;
    IF v_r.code !~ '^[a-z0-9_]{1,100}$' OR lower(v_r.code) IN ('system_admin', 'super_admin', 'client') THEN
      RAISE EXCEPTION 'P2: código inválido ou reservado: %.', v_r.code;
    END IF;
    IF EXISTS (SELECT 1 FROM public.anew_roles r WHERE r.organization_id = v_r.org AND r.code = v_r.code AND r.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'P3: já existe o papel % nessa empresa.', v_r.code;
    END IF;
    SELECT string_agg(c, ', ') INTO v_falta FROM unnest(v_r.perms) c
     WHERE NOT EXISTS (SELECT 1 FROM public.anew_permissions p WHERE p.code = c);
    IF v_falta IS NOT NULL THEN
      RAISE EXCEPTION 'P4: permissões inexistentes em %: %.', v_r.code, v_falta;
    END IF;
    IF 'system.manage' = ANY (v_r.perms) THEN
      RAISE EXCEPTION 'P5: system.manage nunca.';
    END IF;
    IF 'bmg.contratos.editar' = ANY (v_r.perms) AND v_r.org <> v_bmgest THEN
      RAISE EXCEPTION 'P6: bmg.contratos.editar fora da BMGest (%).', v_r.code;
    END IF;
  END LOOP;

  -- ---- criação (as mesmas colunas de rpc_create_role)
  FOR v_r IN SELECT * FROM t_bmg_papeis ORDER BY org, code LOOP
    INSERT INTO public.anew_roles (code, name, description, can_sign_contracts, organization_id, created_by)
    VALUES (v_r.code, v_r.name, v_r.description, false, v_r.org, NULL)
    RETURNING id INTO v_id;
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_id, c, NULL::uuid FROM (SELECT DISTINCT unnest(v_r.perms) AS c) x
    ON CONFLICT (role_id, permission_code) DO NOTHING;
  END LOOP;

  -- ---- verificação final
  SELECT count(*) INTO v_n FROM public.anew_roles r JOIN t_bmg_papeis t ON t.org = r.organization_id AND t.code = r.code
   WHERE r.deleted_at IS NULL AND r.is_system IS NOT TRUE AND r.is_default IS NOT TRUE AND r.status = 'active';
  IF v_n <> 9 THEN RAISE EXCEPTION 'V1: % papéis criados (esperado 9).', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.anew_roles r JOIN t_bmg_papeis t ON t.org = r.organization_id AND t.code = r.code
              JOIN public.anew_memberships m ON m.role_id = r.id) THEN
    RAISE EXCEPTION 'V2: um papel novo tem associações.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_roles r WHERE r.organization_id = v_mudelar AND r.code IN (SELECT code FROM t_bmg_papeis)) THEN
    RAISE EXCEPTION 'V3: papel BMG na Mudelar.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
              WHERE rp.permission_code = 'bmg.contratos.editar' AND r.organization_id IN (v_bm24, v_bmclean)) THEN
    RAISE EXCEPTION 'V4: bmg.contratos.editar num papel da BM24/BMClean.';
  END IF;
  IF EXISTS (SELECT 1 FROM t_bmg_papeis t JOIN public.anew_roles r ON r.organization_id = t.org AND r.code = t.code
              WHERE (SELECT count(*) FROM public.anew_role_permissions rp WHERE rp.role_id = r.id)
                    <> (SELECT count(DISTINCT c) FROM unnest(t.perms) c)) THEN
    RAISE EXCEPTION 'V5: permissões de um papel novo não batem com a definição.';
  END IF;
END;
$papeis$;

COMMIT;
