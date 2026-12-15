-- ==============================================================================
-- 20270160020000 — BMG-Services, Fase 0: semente de org_perfil e org_modulos para as 4 empresas do Grupo BMLar
-- ==============================================================================
-- Plano: vault/olyvia-edificios/plano-implementacao-rh-pessoas.md (Fase 0). RASCUNHO (15/12/2026): ainda não aprovado.
-- Só dados, só nas 4 organizações da árvore Grupo BMLar → BMGest → (BM24, BMClean). A Mudelar (independente) NÃO recebe
-- nenhuma linha: mantém o menu e o tema de hoje.
--
-- Perfil:            tipo_negocio   tema  cor_acento
--   Grupo BMLar      holding        bmg   (nulo: o azul do tema)
--   BMGest           gestao_fm      bmg   (nulo: o azul do tema)
--   BM24             manutencao     bmg   #3FA9F5
--   BMClean          limpeza        bmg   #2FC6A0
--
-- Módulos: ids de src/components/sidebar/menuConfig.ts (itens de topo + secções) e chaves bmg_*, a partir do mapa MODS do
-- protótipo (Grupo = menu completo do protótipo). Escreve-se uma linha por chave conhecida (true ou false), para o estado
-- ficar explícito; uma chave nova de menuConfig sem linha fica ligada por omissão (org_modulo_ativo).
--   chave              Grupo BMGest BM24 BMClean
--   home                 T     T     T     T
--   dashboard            T     T     F     F
--   atividades           T     T     T     T
--   operacao             F     F     F     F      (obra)
--   equipas-obra         F     F     F     F      (obra)
--   cerebro              T     T     F     F
--   controlo-gestao      T     T     F     F
--   tecnicos             F     F     F     F      (obra)
--   organizations        T     F     F     F
--   catalogo             T     T     F     F
--   ativos               F     F     F     F      (não está no protótipo BMG)
--   crm                  T     T     F     F
--   marketing            T     T     F     F
--   inventory            T     T     T     T
--   frota                T     F     T     F
--   rh-exemplo           T     T     T     T
--   rh-exemplo-eu        T     T     T     T      (BMGest: desvio ao protótipo, que a omitia; o pessoal do concierge é da BMGest)
--   users                T     T     F     F
--   settings             T     T     F     F
--   platform             T     T     T     T      (não modelado no protótipo; administração da plataforma, fica como hoje)
--   bmg_edificios        T     T     T     T
--   bmg_comercial        T     T     F     F
--   bmg_contratos        T     T     T     T
--   bmg_faturacao        T     T     F     F
--   bmg_portal           T     T     F     F
--   bmg_metodo           T     T     F     F
--   Itens do menu com chave própria no frontend (visíveis por omissão; nas BMG desligados — fluxo de obra/venda da Mudelar):
--   negocios, orcamentos, propostas, venda-direta, contratos-cliente, encomendas-cliente,
--   modelos-contrato, modelos-orcamento, modelos-proposta                 F     F     F     F
-- Esconder um módulo não é segurança (as permissões e o RLS continuam a decidir).
-- Reversão: DELETE FROM org_modulos / org_perfil WHERE organization_id IN (as 4).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $semente$
DECLARE
  v_grupo   uuid;
  v_bmgest  uuid;
  v_bm24    uuid;
  v_bmclean uuid;
  v_mudelar uuid;
  v_arvore  uuid[];
  v_n       integer;
BEGIN
  IF to_regclass('public.org_perfil') IS NULL OR to_regclass('public.org_modulos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270160000000 (org_perfil/org_modulos).';
  END IF;

  -- ---- as 4 organizações: pelo nome E pela posição na árvore
  SELECT count(*) INTO v_n FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  IF v_n <> 1 THEN RAISE EXCEPTION 'S1: % «Grupo BMLar» holding de topo (esperado 1).', v_n; END IF;
  SELECT o.id INTO v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);

  SELECT count(*) INTO v_n FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  IF v_n <> 1 THEN RAISE EXCEPTION 'S2: % BMGest filhas do Grupo (esperado 1).', v_n; END IF;
  SELECT o.id INTO v_bmgest FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;

  SELECT count(*) INTO v_n FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;
  IF v_n <> 1 THEN RAISE EXCEPTION 'S3: % BM24 filhas da BMGest (esperado 1).', v_n; END IF;
  SELECT o.id INTO v_bm24 FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;

  SELECT count(*) INTO v_n FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;
  IF v_n <> 1 THEN RAISE EXCEPTION 'S4: % BMClean filhas da BMGest (esperado 1).', v_n; END IF;
  SELECT o.id INTO v_bmclean FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;

  -- a árvore completa tem de ser exatamente estas 4
  WITH RECURSIVE arv AS (
    SELECT v_grupo AS id
    UNION
    SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id
  )
  SELECT array_agg(id) INTO v_arvore FROM arv;
  IF array_length(v_arvore, 1) <> 4
     OR NOT (v_arvore @> ARRAY[v_grupo, v_bmgest, v_bm24, v_bmclean])
     OR cardinality(ARRAY(SELECT DISTINCT unnest(ARRAY[v_grupo, v_bmgest, v_bm24, v_bmclean]))) <> 4 THEN
    RAISE EXCEPTION 'S5: a árvore do Grupo BMLar não é exatamente Grupo, BMGest, BM24 e BMClean.';
  END IF;

  -- a Mudelar nunca
  SELECT count(*) INTO v_n FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_n <> 1 THEN RAISE EXCEPTION 'S6: % organizações «Mudelar» (esperado 1).', v_n; END IF;
  SELECT o.id INTO v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_mudelar = ANY (v_arvore) THEN
    RAISE EXCEPTION 'S7: a Mudelar seria apanhada pela semente.';
  END IF;

  -- tabelas vazias para estas organizações (não sobrepor uma configuração feita à mão)
  IF EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = ANY (v_arvore))
     OR EXISTS (SELECT 1 FROM public.org_modulos WHERE organization_id = ANY (v_arvore)) THEN
    RAISE EXCEPTION 'S8: já há perfil/módulos para empresas do Grupo BMLar.';
  END IF;

  -- ---- perfil
  INSERT INTO public.org_perfil (organization_id, tipo_negocio, tema, cor_acento) VALUES
    (v_grupo,   'holding',    'bmg', NULL),
    (v_bmgest,  'gestao_fm',  'bmg', NULL),
    (v_bm24,    'manutencao', 'bmg', '#3FA9F5'),
    (v_bmclean, 'limpeza',    'bmg', '#2FC6A0');

  -- ---- módulos (colunas: grupo, bmgest, bm24, bmclean)
  INSERT INTO public.org_modulos (organization_id, modulo, ativo)
  SELECT e.org, m.modulo,
         CASE e.k WHEN 'grupo' THEN m.grupo WHEN 'bmgest' THEN m.bmgest WHEN 'bm24' THEN m.bm24 ELSE m.bmclean END
    FROM (VALUES
      ('home',            true,  true,  true,  true),
      ('dashboard',       true,  true,  false, false),
      ('atividades',      true,  true,  true,  true),
      ('operacao',        false, false, false, false),
      ('equipas-obra',    false, false, false, false),
      ('cerebro',         true,  true,  false, false),
      ('controlo-gestao', true,  true,  false, false),
      ('tecnicos',        false, false, false, false),
      ('organizations',   true,  false, false, false),
      ('catalogo',        true,  true,  false, false),
      ('ativos',          false, false, false, false),
      ('crm',             true,  true,  false, false),
      ('marketing',       true,  true,  false, false),
      ('inventory',       true,  true,  true,  true),
      ('frota',           true,  false, true,  false),
      ('rh-exemplo',      true,  true,  true,  true),
      ('rh-exemplo-eu',   true,  true,  true,  true),
      ('users',           true,  true,  false, false),
      ('settings',        true,  true,  false, false),
      ('platform',        true,  true,  true,  true),
      ('bmg_edificios',   true,  true,  true,  true),
      ('bmg_comercial',   true,  true,  false, false),
      ('bmg_contratos',   true,  true,  true,  true),
      ('bmg_faturacao',   true,  true,  false, false),
      ('bmg_portal',      true,  true,  false, false),
      ('bmg_metodo',      true,  true,  false, false),
      -- itens com chave própria (menuConfig: campo modulo), todos desligados nas BMG
      ('negocios',           false, false, false, false),
      ('orcamentos',         false, false, false, false),
      ('propostas',          false, false, false, false),
      ('venda-direta',       false, false, false, false),
      ('contratos-cliente',  false, false, false, false),
      ('encomendas-cliente', false, false, false, false),
      ('modelos-contrato',   false, false, false, false),
      ('modelos-orcamento',  false, false, false, false),
      ('modelos-proposta',   false, false, false, false)
    ) AS m(modulo, grupo, bmgest, bm24, bmclean)
    CROSS JOIN (VALUES ('grupo', v_grupo), ('bmgest', v_bmgest), ('bm24', v_bm24), ('bmclean', v_bmclean)) AS e(k, org);

  -- ---- verificação final
  IF EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_mudelar)
     OR EXISTS (SELECT 1 FROM public.org_modulos WHERE organization_id = v_mudelar) THEN
    RAISE EXCEPTION 'V1: a Mudelar ficou com linhas.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.org_perfil WHERE NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.org_modulos WHERE NOT (organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'V2: há linhas fora do Grupo BMLar.';
  END IF;
  SELECT count(*) INTO v_n FROM public.org_perfil WHERE organization_id = ANY (v_arvore);
  IF v_n <> 4 THEN RAISE EXCEPTION 'V3: % perfis (esperado 4).', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.org_modulos WHERE organization_id = ANY (v_arvore);
  IF v_n <> 4 * 35 THEN RAISE EXCEPTION 'V4: % linhas de módulos (esperado 140).', v_n; END IF;
END;
$semente$;

COMMIT;
