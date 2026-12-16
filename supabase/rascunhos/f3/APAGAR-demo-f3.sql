-- ==============================================================================
-- APAGAR-demo-f3.sql — remove SÓ a demonstração da Fase 3 BMG (contratos, avenças, faturas, extras, cobranças) — com aprovação
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal.
-- Apaga: as linhas da F3 com demo = true e TODAS as linhas da F3 dos edifícios de demonstração (incluindo as criadas depois por
-- utilizadores a testar), as notas «Extra faturado» / «Registo da fatura … anulado» que o registo de faturas deixou nas
-- ocorrências, e acerta os contadores CT. Os edifícios e as ocorrências da Fase 1 ficam.
-- Para apagar TUDO (Fase 1 + Fase 3): APAGAR-demo-fase1.sql, que já trata a F3 primeiro (secção «F3»).
-- 16/12: inclui os contratos S4 da BMConcierge (empresa desde 20270162500000; a árvore do Grupo já a apanha) e acerta o
-- contador CT dela; as ligações 'concierge' aos edifícios ficam (são da Fase 1, como as da BM24/BMClean).
-- Guarda: aborta sem apagar se alguma linha a apagar for de uma organização fora do Grupo BMLar (a Mudelar incluída).
-- Ordem (chaves estrangeiras): cobranças → extras faturados → avenças → faturas → contratos (atualizações e eventos em cascata).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $apagar_f3$
DECLARE
  v_grupo uuid; v_arvore uuid[]; v_eds uuid[]; v_cts uuid[]; v_fts uuid[];
BEGIN
  IF to_regclass('public.bmg_contratos') IS NULL THEN RAISE EXCEPTION 'A0: a Fase 3 não está aplicada.'; END IF;
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;

  v_eds := ARRAY(SELECT id FROM public.bmg_edificios WHERE demo);
  v_cts := ARRAY(SELECT id FROM public.bmg_contratos WHERE demo OR edificio_id = ANY (v_eds));
  v_fts := ARRAY(SELECT id FROM public.bmg_faturas WHERE demo OR edificio_id = ANY (v_eds));

  IF EXISTS (SELECT 1 FROM public.bmg_contratos WHERE id = ANY (v_cts) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_faturas WHERE id = ANY (v_fts) AND NOT (organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'A1: há linhas a apagar fora do Grupo BMLar. Nada foi apagado.';
  END IF;

  DELETE FROM public.bmg_ocorrencia_eventos WHERE (dados ->> 'fatura_id')::uuid = ANY (v_fts);
  DELETE FROM public.bmg_cobrancas WHERE fatura_id = ANY (v_fts) OR demo;
  DELETE FROM public.bmg_fatura_extras WHERE fatura_id = ANY (v_fts) OR demo;
  DELETE FROM public.bmg_avencas WHERE contrato_id = ANY (v_cts) OR fatura_id = ANY (v_fts) OR demo;
  DELETE FROM public.bmg_faturas WHERE id = ANY (v_fts);
  DELETE FROM public.bmg_contratos WHERE id = ANY (v_cts);              -- atualizações e eventos em cascata
  DELETE FROM public.bmg_contrato_atualizacoes WHERE demo;
  DELETE FROM public.bmg_contrato_eventos WHERE demo;

  -- contadores CT: o maior número que sobra por empresa/ano (ou nenhum)
  UPDATE public.bmg_contadores c SET ultimo = coalesce((SELECT max(split_part(k.numero, '-', 3)::integer) FROM public.bmg_contratos k
                                                         WHERE k.organization_id = c.organization_id AND split_part(k.numero, '-', 2)::integer = c.ano), 0)
   WHERE c.serie = 'CT';
  DELETE FROM public.bmg_contadores WHERE serie = 'CT' AND ultimo = 0;

  IF EXISTS (SELECT 1 FROM public.bmg_contratos WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_faturas WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_avencas WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_cobrancas WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_fatura_extras WHERE demo) THEN
    RAISE EXCEPTION 'V1: ficaram linhas de demonstração da F3.';
  END IF;
  RAISE NOTICE 'demo F3 apagada: % contratos, % faturas', cardinality(v_cts), cardinality(v_fts);
END;
$apagar_f3$;

COMMIT;
