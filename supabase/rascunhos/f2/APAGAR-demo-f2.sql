-- ==============================================================================
-- APAGAR-demo-f2.sql — remove SÓ a demonstração da Fase 2 BMG (leads e Método BMG [DEMO]) — com aprovação
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal.
-- Apaga: as leads com demo = true (e tudo o que lhes pertence, em cascata: questionários, ficha de levantamento, autorizações,
-- orçamentos congelados, propostas, follow-ups, reativações, histórico), o que a lead ganha de demonstração criou (contratos
-- pelo gancho da F3, equipamentos do levantamento, o edifício, os espaços e as ligações) e as versões do Método BMG com demo = true.
-- Com a F2b aplicada: as respostas, linhas e versão presa de cada lead vão em cascata com a lead; as versões do questionário
-- das leads com demo = true (rascunhos de DEMO-f2b.sql) são apagadas (secções, linhas e perguntas em cascata).
-- Acerta os contadores LD e CT. Os outros dados (Fases 0, 1, 3 e 4) ficam.
-- Guardas (abortam sem apagar nada):
--  A1 há linhas a apagar fora do Grupo BMLar (a Mudelar incluída);
--  A2 o edifício criado pela lead ganha já tem trabalho de outras fases (ocorrências, inspeções, faturas, avenças, …): nesse caso
--     apague primeiro com APAGAR-demo-f3.sql e APAGAR-demo-fase1.sql (que apagam os edifícios de demonstração e o seu trabalho);
--  A3 um orçamento congelado de uma lead REAL usa uma versão [DEMO] do Método BMG;
--  A4 (F2b) uma versão [DEMO] do questionário já não é rascunho, ou tem uma lead real presa a ela.
-- Ordem (chaves estrangeiras): contratos → equipamentos → edifício (espaços e ligações em cascata) → leads (filhas em cascata) →
-- versões do Método (parâmetros e pacotes em cascata) → contadores.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $apagar_f2$
DECLARE
  v_grupo uuid; v_arvore uuid[];
  v_ops uuid[]; v_eds uuid[]; v_cts uuid[]; v_mts uuid[]; v_esps uuid[]; v_eqs uuid[];
  r record;
  v_n bigint;
  v_qvs uuid[] := '{}';
BEGIN
  IF to_regclass('public.bmg_oportunidades') IS NULL THEN RAISE EXCEPTION 'A0: a Fase 2 não está aplicada.'; END IF;
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;

  v_ops := ARRAY(SELECT id FROM public.bmg_oportunidades WHERE demo);
  v_eds := ARRAY(SELECT edificio_id FROM public.bmg_oportunidades WHERE id = ANY (v_ops) AND edificio_id IS NOT NULL);
  v_cts := ARRAY(SELECT id FROM public.bmg_contratos WHERE oportunidade_id = ANY (v_ops) OR edificio_id = ANY (v_eds));
  v_mts := ARRAY(SELECT id FROM public.bmg_metodo_versoes WHERE demo);
  IF to_regclass('public.bmg_quest_versoes') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(array_agg(id), ''{}'') FROM public.bmg_quest_versoes WHERE demo' INTO v_qvs;
    EXECUTE 'SELECT count(*) FROM public.bmg_quest_versoes v WHERE v.id = ANY ($1) AND (v.estado <> ''rascunho''
               OR NOT (v.organization_id = ANY ($2))
               OR EXISTS (SELECT 1 FROM public.bmg_op_questionario q WHERE q.versao_id = v.id AND NOT (q.oportunidade_id = ANY ($3))))'
      INTO v_n USING v_qvs, v_arvore, v_ops;
    IF v_n > 0 THEN
      RAISE EXCEPTION 'A4: há versões [DEMO] do questionário das leads validadas, fora do Grupo ou com leads reais. Nada foi apagado.';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades WHERE id = ANY (v_ops) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_contratos WHERE id = ANY (v_cts) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_edificios WHERE id = ANY (v_eds) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE id = ANY (v_mts) AND NOT (organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'A1: há linhas a apagar fora do Grupo BMLar. Nada foi apagado.';
  END IF;

  -- A2: qualquer tabela que aponte para o edifício, os seus espaços/equipamentos ou os contratos, além das que a lead ganha cria
  v_esps := ARRAY(SELECT id FROM public.bmg_espacos WHERE edificio_id = ANY (v_eds));
  v_eqs := ARRAY(SELECT id FROM public.bmg_equipamentos WHERE edificio_id = ANY (v_eds));
  FOR r IN SELECT c.conrelid::regclass AS t, a.attname AS col, c.confrelid::regclass AS alvo
             FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
            WHERE c.contype = 'f'
              AND c.confrelid IN ('public.bmg_edificios'::regclass, 'public.bmg_contratos'::regclass,
                                  'public.bmg_espacos'::regclass, 'public.bmg_equipamentos'::regclass)
              AND c.conrelid NOT IN ('public.bmg_espacos'::regclass, 'public.bmg_edificio_orgs'::regclass, 'public.bmg_equipamentos'::regclass,
                                     'public.bmg_contratos'::regclass, 'public.bmg_oportunidades'::regclass,
                                     'public.bmg_contrato_atualizacoes'::regclass, 'public.bmg_contrato_eventos'::regclass) LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE %I = ANY ($1)', r.t, r.col)
      INTO v_n USING CASE r.alvo WHEN 'public.bmg_edificios'::regclass THEN v_eds WHEN 'public.bmg_contratos'::regclass THEN v_cts
                                 WHEN 'public.bmg_espacos'::regclass THEN v_esps ELSE v_eqs END;
    IF v_n > 0 THEN
      RAISE EXCEPTION 'A2: o edifício da lead ganha de demonstração já tem % linha(s) em %. Corra antes APAGAR-demo-f3.sql e APAGAR-demo-fase1.sql. Nada foi apagado.', v_n, r.t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.bmg_op_orcamentos WHERE metodo_versao_id = ANY (v_mts) AND NOT (oportunidade_id = ANY (v_ops))) THEN
    RAISE EXCEPTION 'A3: há orçamentos de leads reais feitos com uma versão [DEMO] do Método BMG. Nada foi apagado.';
  END IF;

  DELETE FROM public.bmg_contratos WHERE id = ANY (v_cts);                -- atualizações e eventos em cascata
  DELETE FROM public.bmg_equipamentos WHERE edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_edificios WHERE id = ANY (v_eds);                -- espaços e ligações em cascata
  DELETE FROM public.bmg_oportunidades WHERE id = ANY (v_ops);             -- filhas em cascata
  DELETE FROM public.bmg_metodo_versoes WHERE id = ANY (v_mts);           -- parâmetros e pacotes em cascata
  IF cardinality(v_qvs) > 0 THEN                                         -- F2b: secções, linhas e perguntas em cascata
    EXECUTE 'DELETE FROM public.bmg_quest_versoes WHERE id = ANY ($1)' USING v_qvs;
  END IF;

  -- contadores LD e CT: o maior número que sobra por empresa/ano (ou nenhum)
  UPDATE public.bmg_contadores c SET ultimo = coalesce((SELECT max(split_part(k.numero, '-', 3)::integer) FROM public.bmg_contratos k
                                                         WHERE k.organization_id = c.organization_id AND split_part(k.numero, '-', 2)::integer = c.ano), 0)
   WHERE c.serie = 'CT';
  UPDATE public.bmg_contadores c SET ultimo = coalesce((SELECT max(split_part(k.numero, '-', 3)::integer) FROM public.bmg_oportunidades k
                                                         WHERE k.organization_id = c.organization_id AND split_part(k.numero, '-', 2)::integer = c.ano), 0)
   WHERE c.serie = 'LD';
  DELETE FROM public.bmg_contadores WHERE serie IN ('CT', 'LD') AND ultimo = 0;

  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_op_historico WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_lev_zonas WHERE demo) THEN
    RAISE EXCEPTION 'V1: ficaram linhas de demonstração da F2.';
  END IF;
  IF to_regclass('public.bmg_op_respostas') IS NOT NULL THEN
    EXECUTE 'SELECT (SELECT count(*) FROM public.bmg_op_respostas WHERE demo) + (SELECT count(*) FROM public.bmg_op_linhas WHERE demo)
                  + (SELECT count(*) FROM public.bmg_op_questionario WHERE demo) + (SELECT count(*) FROM public.bmg_quest_versoes WHERE demo)'
      INTO v_n;
    IF v_n > 0 THEN RAISE EXCEPTION 'V1: ficaram linhas de demonstração da F2b.'; END IF;
  END IF;
  RAISE NOTICE 'demo F2 apagada: % leads, % edifício(s), % contratos, % versões do Método, % versões do questionário',
    cardinality(v_ops), cardinality(v_eds), cardinality(v_cts), cardinality(v_mts), cardinality(v_qvs);
END;
$apagar_f2$;

COMMIT;
