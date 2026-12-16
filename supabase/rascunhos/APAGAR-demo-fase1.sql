-- ==============================================================================
-- APAGAR-demo-fase1.sql — remove a demonstração da Fase 1 BMG e TUDO o que foi feito em cima dela (aplicar só com aprovação)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1.
--
-- O que apaga:
--  · Âmbito BMG: os edifícios com demo = true e TODAS as linhas bmg_* desses edifícios, incluindo as criadas depois por
--    utilizadores a testar (ocorrências, estimativas, eventos, material, equipamentos, inspeções, espaços, ligações,
--    arrecadações), e qualquer outra linha bmg_* com demo = true.
--  · Inventário: as linhas registadas em bmg_demo_registos (uom, products, product_organizations, warehouses, stocks,
--    stock_movements) e TODOS os movimentos de stock feitos nos armazéns de demonstração (incluindo os OC-… dos testes
--    manuais), e as linhas de stock desses armazéns/produtos.
--  · Contadores OC: volta a pôr cada contador no maior número que sobrar (ou apaga-o se não sobrar nenhum).
--  · bmg_demo_registos fica vazio.
--  · F3 (16/12, se a Fase 3 estiver aplicada): PRIMEIRO os contratos, avenças, faturas, extras faturados e cobranças com
--    demo = true ou dos edifícios de demonstração (DEMO-f3.sql e o que se testou em cima), e acerta os contadores CT. Tem de
--    vir antes das ocorrências e dos edifícios (bmg_fatura_extras → bmg_ocorrencias; bmg_contratos/bmg_faturas →
--    bmg_edificio_orgs, sem cascata). Para apagar só a F3: f3/APAGAR-demo-f3.sql.
--  · BMConcierge (16/12, empresa desde 20270162500000): as suas ligações 'concierge', ocorrências e contratos S4 de
--    demonstração saem pelas mesmas regras (edifício de demonstração / demo = true) e os contadores OC/CT dela são acertados
--    como os das outras. A empresa, os papéis e os módulos NÃO são apagados (são migração, não demonstração).
-- O que NÃO apaga: nada fora disto. Os registos de auditoria (entity_audit_log) das linhas apagadas ficam, como em qualquer
-- remoção na app.
--
-- Guardas (aborta sem apagar nada):
--  A1 alguma linha a apagar pertence a uma organização fora do Grupo BMLar (a Mudelar incluída);
--  A2 há movimentos de stock de produtos de demonstração em armazéns que NÃO são de demonstração, ou de produtos que não são
--     de demonstração em armazéns de demonstração (transferências cruzadas: apagar deixaria stock real incoerente);
--  A3 há material aplicado numa ocorrência de demonstração a partir de um armazém real (o stock real já desceu: decidir à mão
--     com um estorno no Inventário), ou material de um armazém de demonstração numa ocorrência real;
--  A4 há outras tabelas (fora das tratadas aqui) com chaves estrangeiras para os armazéns, produtos, unidades, linhas de
--     stock ou movimentos de demonstração (ex.: viaturas da Frota, encomendas a fornecedor, contagens): lista-as.
-- Ordem: material → movimentos → stock → arrecadações → ocorrências (estimativas/eventos em cascata) → inspeções →
-- equipamentos → edifícios (espaços e ligações em cascata) → armazéns → ligações de produto → produtos → unidades.
-- Os gatilhos do inventário só atuam em INSERT/UPDATE (fn_stock_movements_apply, fn_stocks_guarda_escrita_direta,
-- guarda de warehouses): o DELETE direto como postgres não é bloqueado e não mexe em stock real.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $apagar$
DECLARE
  v_grupo uuid; v_arvore uuid[];
  v_eds uuid[]; v_ocs uuid[]; v_whs uuid[]; v_prods uuid[]; v_uoms uuid[]; v_pos uuid[]; v_movs uuid[]; v_stocks uuid[];
  v_fk record; v_n bigint; v_falhas text := '';
  v_cts uuid[] := '{}'; v_fts uuid[] := '{}';   -- F3
BEGIN
  IF to_regclass('public.bmg_ocorrencias') IS NULL THEN RAISE EXCEPTION 'A0: faltam as migrações da Fase 1.'; END IF;
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;

  -- ---------------------------------------------------------------- conjuntos
  v_eds   := ARRAY(SELECT id FROM public.bmg_edificios WHERE demo);
  v_ocs   := ARRAY(SELECT id FROM public.bmg_ocorrencias WHERE demo OR edificio_id = ANY (v_eds));
  v_whs   := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'warehouses');
  v_prods := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'products');
  v_uoms  := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'uom');
  v_pos   := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'product_organizations');
  v_movs  := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'stock_movements'
                   UNION SELECT id FROM public.stock_movements WHERE warehouse_id = ANY (v_whs)
                   UNION SELECT stock_movement_id FROM public.bmg_ocorrencia_material WHERE ocorrencia_id = ANY (v_ocs) OR demo);
  v_stocks := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'stocks'
                    UNION SELECT id FROM public.stocks WHERE warehouse_id = ANY (v_whs) OR product_id = ANY (v_prods));

  -- ---------------------------------------------------------------- A1: só organizações do Grupo BMLar
  IF EXISTS (SELECT 1 FROM public.bmg_edificios WHERE id = ANY (v_eds) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE id = ANY (v_ocs) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE (demo OR edificio_id = ANY (v_eds)) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_inspecoes WHERE (demo OR edificio_id = ANY (v_eds)) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.warehouses WHERE id = ANY (v_whs) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.products WHERE id = ANY (v_prods) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.uom WHERE id = ANY (v_uoms) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.product_organizations WHERE id = ANY (v_pos) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.stock_movements WHERE id = ANY (v_movs) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.stocks WHERE id = ANY (v_stocks) AND NOT (organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'A1: há linhas a apagar fora do Grupo BMLar. Nada foi apagado.';
  END IF;

  -- ---------------------------------------------------------------- A2: sem cruzamentos com stock real
  SELECT count(*) INTO v_n FROM public.stock_movements
   WHERE (product_id = ANY (v_prods) AND NOT (warehouse_id = ANY (v_whs)))
      OR (warehouse_id = ANY (v_whs) AND NOT (product_id = ANY (v_prods)));
  IF v_n > 0 THEN
    RAISE EXCEPTION 'A2: % movimento(s) de stock cruzam produtos/armazéns de demonstração com reais. Nada foi apagado.', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.stocks
   WHERE (product_id = ANY (v_prods) AND NOT (warehouse_id = ANY (v_whs)))
      OR (warehouse_id = ANY (v_whs) AND NOT (product_id = ANY (v_prods)));
  IF v_n > 0 THEN
    RAISE EXCEPTION 'A2: % linha(s) de stock cruzam produtos/armazéns de demonstração com reais. Nada foi apagado.', v_n;
  END IF;

  -- ---------------------------------------------------------------- A3: material
  SELECT count(*) INTO v_n FROM public.bmg_ocorrencia_material
   WHERE (ocorrencia_id = ANY (v_ocs) AND NOT (warehouse_id = ANY (v_whs)))
      OR (warehouse_id = ANY (v_whs) AND NOT (ocorrencia_id = ANY (v_ocs)));
  IF v_n > 0 THEN
    RAISE EXCEPTION 'A3: % linha(s) de material ligam ocorrências de demonstração a armazéns reais (ou o inverso). Nada foi apagado.', v_n;
  END IF;

  -- ---------------------------------------------------------------- A4: outras referências às linhas partilhadas
  FOR v_fk IN
    SELECT c.conrelid::regclass AS tabela, a.attname AS coluna, c.confrelid::regclass AS alvo
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND cardinality(c.conkey) >= 1
       AND c.confrelid IN ('public.warehouses'::regclass, 'public.products'::regclass, 'public.uom'::regclass,
                           'public.stock_movements'::regclass, 'public.stocks'::regclass)
       AND c.confkey[1] = (SELECT attnum FROM pg_attribute WHERE attrelid = c.confrelid AND attname = 'id')
       AND c.conrelid NOT IN ('public.stocks'::regclass, 'public.stock_movements'::regclass, 'public.product_organizations'::regclass,
                              'public.bmg_ocorrencia_material'::regclass, 'public.bmg_arrecadacoes'::regclass, 'public.products'::regclass,
                              'public.uom'::regclass)
  LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE %I = ANY ($1)', v_fk.tabela, v_fk.coluna)
      INTO v_n USING CASE v_fk.alvo::text WHEN 'warehouses' THEN v_whs WHEN 'products' THEN v_prods
                                          WHEN 'stock_movements' THEN v_movs WHEN 'stocks' THEN v_stocks ELSE v_uoms END;
    IF v_n > 0 THEN v_falhas := v_falhas || format(' %s.%s=%s', v_fk.tabela, v_fk.coluna, v_n); END IF;
  END LOOP;
  -- dentro de products/uom: produtos reais com unidade de demonstração, ou unidades reais com base de demonstração
  SELECT count(*) INTO v_n FROM public.products WHERE uom_id = ANY (v_uoms) AND NOT (id = ANY (v_prods));
  IF v_n > 0 THEN v_falhas := v_falhas || format(' products.uom_id=%s', v_n); END IF;
  SELECT count(*) INTO v_n FROM public.uom WHERE base_uom_id = ANY (v_uoms) AND NOT (id = ANY (v_uoms));
  IF v_n > 0 THEN v_falhas := v_falhas || format(' uom.base_uom_id=%s', v_n); END IF;
  IF v_falhas <> '' THEN
    RAISE EXCEPTION 'A4: há registos reais a usar armazéns/produtos/unidades de demonstração:%. Nada foi apagado.', v_falhas;
  END IF;

  -- ---------------------------------------------------------------- apagar (ordem das FK)
  -- F3 primeiro: cobranças → extras faturados → avenças → faturas → contratos (atualizações e eventos em cascata)
  IF to_regclass('public.bmg_contratos') IS NOT NULL THEN
    v_cts := ARRAY(SELECT id FROM public.bmg_contratos WHERE demo OR edificio_id = ANY (v_eds));
    v_fts := ARRAY(SELECT id FROM public.bmg_faturas WHERE demo OR edificio_id = ANY (v_eds));
    IF EXISTS (SELECT 1 FROM public.bmg_contratos WHERE id = ANY (v_cts) AND NOT (organization_id = ANY (v_arvore)))
       OR EXISTS (SELECT 1 FROM public.bmg_faturas WHERE id = ANY (v_fts) AND NOT (organization_id = ANY (v_arvore))) THEN
      RAISE EXCEPTION 'A1: há contratos/faturas a apagar fora do Grupo BMLar. Nada foi apagado.';
    END IF;
    DELETE FROM public.bmg_cobrancas WHERE fatura_id = ANY (v_fts) OR demo;
    DELETE FROM public.bmg_fatura_extras WHERE fatura_id = ANY (v_fts) OR ocorrencia_id = ANY (v_ocs) OR demo;
    DELETE FROM public.bmg_avencas WHERE contrato_id = ANY (v_cts) OR fatura_id = ANY (v_fts) OR demo;
    DELETE FROM public.bmg_faturas WHERE id = ANY (v_fts);
    DELETE FROM public.bmg_contratos WHERE id = ANY (v_cts);
    DELETE FROM public.bmg_contrato_atualizacoes WHERE demo;
    DELETE FROM public.bmg_contrato_eventos WHERE demo;
    UPDATE public.bmg_contadores c SET ultimo = coalesce((SELECT max(split_part(k.numero, '-', 3)::integer) FROM public.bmg_contratos k
                                                           WHERE k.organization_id = c.organization_id AND split_part(k.numero, '-', 2)::integer = c.ano), 0)
     WHERE c.serie = 'CT';
    DELETE FROM public.bmg_contadores WHERE serie = 'CT' AND ultimo = 0;
    IF EXISTS (SELECT 1 FROM public.bmg_contratos WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_faturas WHERE demo) THEN
      RAISE EXCEPTION 'V1: ficaram contratos/faturas de demonstração.';
    END IF;
  END IF;

  DELETE FROM public.bmg_ocorrencia_material WHERE ocorrencia_id = ANY (v_ocs) OR demo;
  DELETE FROM public.stock_movements WHERE id = ANY (v_movs);
  DELETE FROM public.stocks WHERE id = ANY (v_stocks);
  DELETE FROM public.bmg_arrecadacoes WHERE demo OR edificio_id = ANY (v_eds) OR warehouse_id = ANY (v_whs);
  DELETE FROM public.bmg_ocorrencias WHERE id = ANY (v_ocs);           -- estimativas e eventos em cascata
  DELETE FROM public.bmg_estimativas WHERE demo;
  DELETE FROM public.bmg_ocorrencia_eventos WHERE demo;
  DELETE FROM public.bmg_inspecoes WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_equipamentos WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_edificios WHERE id = ANY (v_eds);             -- espaços e ligações em cascata
  DELETE FROM public.bmg_espacos WHERE demo;
  DELETE FROM public.bmg_edificio_orgs WHERE demo;
  DELETE FROM public.warehouses WHERE id = ANY (v_whs);
  DELETE FROM public.product_organizations WHERE id = ANY (v_pos) OR product_id = ANY (v_prods);
  DELETE FROM public.products WHERE id = ANY (v_prods);
  DELETE FROM public.uom WHERE id = ANY (v_uoms);

  -- contadores OC: o maior número que sobra por empresa/ano (ou nenhum)
  UPDATE public.bmg_contadores c SET ultimo = x.mx
    FROM (SELECT c2.organization_id, c2.serie, c2.ano,
                 coalesce((SELECT max(split_part(o.numero, '-', 3)::integer) FROM public.bmg_ocorrencias o
                            WHERE o.organization_id = c2.organization_id AND split_part(o.numero, '-', 2)::integer = c2.ano), 0) AS mx
            FROM public.bmg_contadores c2 WHERE c2.serie = 'OC') x
   WHERE c.organization_id = x.organization_id AND c.serie = x.serie AND c.ano = x.ano;
  DELETE FROM public.bmg_contadores WHERE serie = 'OC' AND ultimo = 0;

  DELETE FROM public.bmg_demo_registos;

  -- ---------------------------------------------------------------- verificação
  IF EXISTS (SELECT 1 FROM public.bmg_edificios WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_espacos WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_inspecoes WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_estimativas WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencia_eventos WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_ocorrencia_material WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_arrecadacoes WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE demo)
     OR EXISTS (SELECT 1 FROM public.warehouses WHERE id = ANY (v_whs)) OR EXISTS (SELECT 1 FROM public.products WHERE id = ANY (v_prods))
     OR EXISTS (SELECT 1 FROM public.uom WHERE id = ANY (v_uoms)) OR EXISTS (SELECT 1 FROM public.stocks WHERE id = ANY (v_stocks))
     OR EXISTS (SELECT 1 FROM public.stock_movements WHERE id = ANY (v_movs)) OR EXISTS (SELECT 1 FROM public.bmg_demo_registos) THEN
    RAISE EXCEPTION 'V1: ficaram linhas de demonstração.';
  END IF;
  RAISE NOTICE 'demo BMG apagada: % edifícios, % ocorrências, % armazéns, % produtos, % movimentos, % linhas de stock',
    cardinality(v_eds), cardinality(v_ocs), cardinality(v_whs), cardinality(v_prods), cardinality(v_movs), cardinality(v_stocks);
END;
$apagar$;

COMMIT;
