-- ==============================================================================
-- 20270160130000 — BMG-Services, Fase 1 (4/4): o técnico executa, o Responsável cria
-- ==============================================================================
-- Regra do utilizador (15/12/2026, via coordenador): «só o Responsável cria ocorrências; o técnico só as executa».
-- Depende de 20270160030000 (papéis BMG) e de 20270160120000 (as RPC já aceitam bmg.ocorrencias.executar OU editar).
--
-- O que muda (só o catálogo bmg.* e as permissões dos papéis BMG criados na Fase 0):
--  1. Chave nova bmg.ocorrencias.executar em anew_permissions (categoria 'bmg', filha de bmg.ocorrencias.ver):
--     mudar o estado no sentido do fluxo (aberta → em curso → resolvida), registar material e notas, nas ocorrências da
--     própria empresa. A descrição de bmg.ocorrencias.editar passa a dizer o que só o editar faz (era «Atribuir, mudar o
--     estado, registar material e fechar»). Nenhuma chave fora de bmg.* é tocada.
--  2. Papéis (anew_role_permissions):
--       BM24     tecnico_de_manutencao  − bmg.ocorrencias.criar, − bmg.ocorrencias.editar, + bmg.ocorrencias.executar
--       BMClean  tecnico_de_limpeza     − bmg.ocorrencias.criar, + bmg.ocorrencias.executar (bmg.limpeza.registar mantém-se)
--       BM24     responsavel_bm24       + bmg.ocorrencias.executar (mantém criar e editar)
--       BMClean  responsavel_bmclean    + bmg.ocorrencias.executar (mantém criar e editar)
--       BMGest   gestor_fm              + bmg.ocorrencias.executar (mantém criar e editar)
--       BMGest   direcao_bmg            + bmg.ocorrencias.executar (continua com todas as bmg.*)
--       BMGest   concierge              sem mudanças: mantém criar (o porteiro comunica avarias ao FM)
--     Os papéis org_admin/org_editor do Grupo BMLar (20270160010000) não são tocados: têm editar, que já inclui executar.
-- Guardas: aborta se faltar a Fase 0/1, se a chave já existir, se algum papel alvo não for exatamente um papel não-sistema
-- da BMGest/BM24/BMClean, ou se algum papel alvo tiver associações fora do Grupo BMLar (a Mudelar nunca é tocada).
-- Reversão: DELETE FROM anew_role_permissions WHERE permission_code = 'bmg.ocorrencias.executar'; repor criar/editar nos
--           2 técnicos; DELETE FROM anew_permissions WHERE code = 'bmg.ocorrencias.executar'.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $execucao$
DECLARE
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_mudelar uuid; v_arvore uuid[];
  v_r record; v_n integer; v_esperado text; v_tem text;
BEGIN
  -- ---- dependências
  IF to_regclass('public.bmg_ocorrencias') IS NULL OR to_regprocedure('public.bmg_exigir_executar(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270160120000.';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions WHERE code LIKE 'bmg.%') <> 33 THEN
    RAISE EXCEPTION 'G1: o catálogo bmg.* não tem as 33 chaves da Fase 0 (já aplicada? alterada?).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.ocorrencias.executar')
     OR EXISTS (SELECT 1 FROM public.anew_role_permissions WHERE permission_code = 'bmg.ocorrencias.executar') THEN
    RAISE EXCEPTION 'G2: bmg.ocorrencias.executar já existe.';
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

  -- ---- papéis alvo (exatamente 1 por empresa/código; nenhum de sistema; sem associações fora do grupo)
  CREATE TEMP TABLE t_alvo (org uuid, code text, tirar text[], por text[], role_id uuid) ON COMMIT DROP;
  INSERT INTO t_alvo (org, code, tirar, por) VALUES
    (v_bm24,    'tecnico_de_manutencao', ARRAY['bmg.ocorrencias.criar', 'bmg.ocorrencias.editar'], ARRAY['bmg.ocorrencias.executar']),
    (v_bmclean, 'tecnico_de_limpeza',    ARRAY['bmg.ocorrencias.criar'],                           ARRAY['bmg.ocorrencias.executar', 'bmg.limpeza.registar']),
    (v_bm24,    'responsavel_bm24',      ARRAY[]::text[], ARRAY['bmg.ocorrencias.executar']),
    (v_bmclean, 'responsavel_bmclean',   ARRAY[]::text[], ARRAY['bmg.ocorrencias.executar']),
    (v_bmgest,  'gestor_fm',             ARRAY[]::text[], ARRAY['bmg.ocorrencias.executar']),
    (v_bmgest,  'direcao_bmg',           ARRAY[]::text[], ARRAY['bmg.ocorrencias.executar']);
  FOR v_r IN SELECT * FROM t_alvo LOOP
    IF NOT (v_r.org = ANY (ARRAY[v_bmgest, v_bm24, v_bmclean])) THEN
      RAISE EXCEPTION 'P1: o papel % estaria fora da BMGest/BM24/BMClean.', v_r.code;
    END IF;
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.organization_id = v_r.org AND r.code = v_r.code AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
    IF v_n <> 1 THEN RAISE EXCEPTION 'P2: o papel % devia existir uma vez na sua empresa (há %).', v_r.code, v_n; END IF;
    UPDATE t_alvo t SET role_id = r.id FROM public.anew_roles r
     WHERE t.code = v_r.code AND t.org = v_r.org AND r.organization_id = v_r.org AND r.code = v_r.code
       AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
  END LOOP;
  IF EXISTS (SELECT 1 FROM t_alvo t JOIN public.anew_memberships m ON m.role_id = t.role_id
              WHERE NOT (m.organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'P3: um papel alvo tem associações fora do Grupo BMLar.';
  END IF;
  -- concierge: confirmar que existe e que fica como está (com criar)
  IF NOT EXISTS (SELECT 1 FROM public.anew_roles r JOIN public.anew_role_permissions rp ON rp.role_id = r.id
                  WHERE r.organization_id = v_bmgest AND r.code = 'concierge' AND r.deleted_at IS NULL
                    AND rp.permission_code = 'bmg.ocorrencias.criar') THEN
    RAISE EXCEPTION 'P4: o papel concierge da BMGest não tem bmg.ocorrencias.criar (Fase 0 diferente do esperado).';
  END IF;

  -- ---- 1. catálogo
  INSERT INTO public.anew_permissions (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
  VALUES ('bmg.ocorrencias.executar', 'BMG: executar ocorrências',
          'Executar as ocorrências da empresa: mudar o estado no sentido do fluxo (aberta, em curso, resolvida), registar material e notas. Não cria nem altera os dados.',
          'bmg', 'bmg.ocorrencias.ver', 904, false, 'organization', false);
  UPDATE public.anew_permissions
     SET description = 'Alterar os dados das ocorrências (título, prioridade, espaço, responsável, SLA), reabrir e preparar estimativas. Inclui executar.',
         updated_at = now()
   WHERE code = 'bmg.ocorrencias.editar';

  -- ---- 2. papéis
  DELETE FROM public.anew_role_permissions rp USING t_alvo t
   WHERE rp.role_id = t.role_id AND rp.permission_code = ANY (t.tirar);
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT t.role_id, c, NULL::uuid FROM t_alvo t CROSS JOIN LATERAL unnest(t.por) c
  ON CONFLICT (role_id, permission_code) DO NOTHING;

  -- ---- verificação: bmg.ocorrencias.* de cada papel alvo exatamente como pedido
  FOR v_r IN SELECT * FROM (VALUES
      ('tecnico_de_manutencao', 'bmg.ocorrencias.executar,bmg.ocorrencias.ver'),
      ('tecnico_de_limpeza',    'bmg.ocorrencias.executar,bmg.ocorrencias.ver'),
      ('responsavel_bm24',      'bmg.ocorrencias.criar,bmg.ocorrencias.editar,bmg.ocorrencias.executar,bmg.ocorrencias.ver'),
      ('responsavel_bmclean',   'bmg.ocorrencias.criar,bmg.ocorrencias.editar,bmg.ocorrencias.executar,bmg.ocorrencias.ver'),
      ('gestor_fm',             'bmg.ocorrencias.aprovar_estimativa,bmg.ocorrencias.criar,bmg.ocorrencias.editar,bmg.ocorrencias.executar,bmg.ocorrencias.ver,bmg.ocorrencias.ver_grupo_edificio'),
      ('direcao_bmg',           'bmg.ocorrencias.aprovar_estimativa,bmg.ocorrencias.criar,bmg.ocorrencias.editar,bmg.ocorrencias.executar,bmg.ocorrencias.ver,bmg.ocorrencias.ver_grupo_edificio')
    ) AS x(code, perms) LOOP
    SELECT string_agg(rp.permission_code, ',' ORDER BY rp.permission_code) INTO v_tem
      FROM t_alvo t JOIN public.anew_role_permissions rp ON rp.role_id = t.role_id
     WHERE t.code = v_r.code AND rp.permission_code LIKE 'bmg.ocorrencias.%';
    IF v_tem IS DISTINCT FROM v_r.perms THEN
      RAISE EXCEPTION 'V1: % ficou com % (esperado %).', v_r.code, v_tem, v_r.perms;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM t_alvo t JOIN public.anew_role_permissions rp ON rp.role_id = t.role_id
                  WHERE t.code = 'tecnico_de_limpeza' AND rp.permission_code = 'bmg.limpeza.registar') THEN
    RAISE EXCEPTION 'V2: tecnico_de_limpeza sem bmg.limpeza.registar.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
              WHERE rp.permission_code = 'bmg.ocorrencias.executar'
                AND NOT (r.organization_id = ANY (ARRAY[v_bmgest, v_bm24, v_bmclean]))) THEN
    RAISE EXCEPTION 'V3: bmg.ocorrencias.executar fora das empresas BMG.';
  END IF;
  IF (SELECT count(*) FROM public.anew_role_permissions WHERE permission_code = 'bmg.ocorrencias.executar') <> 6 THEN
    RAISE EXCEPTION 'V4: bmg.ocorrencias.executar devia estar em 6 papéis.';
  END IF;
END;
$execucao$;

COMMIT;
