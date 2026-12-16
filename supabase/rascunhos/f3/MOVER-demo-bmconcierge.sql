-- ==============================================================================
-- MOVER-demo-bmconcierge.sql — passa a demonstração de concierge da BMGest para a BMConcierge (16/12/2026, com aprovação)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270162500000 + 20270162510000 (BMConcierge e papel 'concierge'), de DADOS-demo-fase1.sql e de DEMO-f3.sql.
-- Corre UMA vez sobre a demonstração que já existe. Uma demonstração nova (DADOS-demo-fase1 + DEMO-f3 de 16/12) já nasce assim.
--
-- O que faz (só linhas de demonstração, demo = true):
--  1. Liga a BMConcierge (papel 'concierge') a cada edifício de demonstração com bmg_edificios.concierge = true, com a mesma
--     data «desde» da ligação da dona.
--  2. Ocorrências da BMGest nos edifícios de demonstração (as três da portaria: «Encomenda danificada à chegada», «Visitante
--     sem registo à noite», «Porteiro em falta no turno da noite») passam para a BMConcierge, com a linha do tempo, as
--     estimativas e o material (se houver). Renumeradas na série OC da BMConcierge (pela ordem antiga).
--  3. Contratos S4 (Concierge) da BMGest: Torre Oriente (ativo) e Roma 80 (proposta) passam para a BMConcierge, com os
--     eventos, as atualizações, as avenças e as faturas/cobranças que só tenham avenças destes contratos (uma fatura que
--     misture avenças de outros contratos ou extras aborta tudo). Renumerados na série CT da BMConcierge.
--  4. Contadores OC/CT da BMGest e da BMConcierge acertados para o maior número em uso (como os APAGAR-*).
-- Guardas: aborta sem mudar nada se faltar a BMConcierge, se já houver dados dela, se alguma linha a mover não for de
-- demonstração, ou se o edifício de uma linha a mover não tiver portaria (concierge = false).
-- Reversão: REVERTER-bmconcierge.sql (secção «dados»).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $mover$
DECLARE
  v_bmgest uuid; v_conc uuid;
  v_eds uuid[]; v_ocs uuid[]; v_cts uuid[]; v_fts uuid[];
  v_r record; v_n integer; v_lig integer; v_noc integer; v_nct integer; v_nft integer;
BEGIN
  SELECT organization_id INTO STRICT v_bmgest FROM public.org_perfil WHERE tipo_negocio = 'gestao_fm';
  SELECT organization_id INTO STRICT v_conc   FROM public.org_perfil WHERE tipo_negocio = 'concierge';
  IF NOT EXISTS (SELECT 1 FROM public.anew_hierarchy WHERE parent_org_id = v_bmgest AND child_org_id = v_conc) THEN
    RAISE EXCEPTION 'M1: a BMConcierge não é filha da BMGest.';
  END IF;
  IF NOT public.bmg_servico_da_empresa('S4', v_conc) THEN RAISE EXCEPTION 'M1: falta 20270162510000.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE organization_id = v_conc)
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE organization_id = v_conc)
     OR EXISTS (SELECT 1 FROM public.bmg_contratos WHERE organization_id = v_conc) THEN
    RAISE EXCEPTION 'M2: a BMConcierge já tem dados (já corrido?).';
  END IF;

  v_eds := ARRAY(SELECT id FROM public.bmg_edificios WHERE demo AND deleted_at IS NULL AND organization_id = v_bmgest);
  v_ocs := ARRAY(SELECT id FROM public.bmg_ocorrencias WHERE organization_id = v_bmgest AND edificio_id = ANY (v_eds) ORDER BY numero);
  v_cts := ARRAY(SELECT id FROM public.bmg_contratos WHERE organization_id = v_bmgest AND servico_codigo = 'S4' AND edificio_id = ANY (v_eds) ORDER BY numero);
  v_fts := ARRAY(SELECT DISTINCT a.fatura_id FROM public.bmg_avencas a WHERE a.contrato_id = ANY (v_cts) AND a.fatura_id IS NOT NULL);

  IF EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE id = ANY (v_ocs) AND NOT demo)
     OR EXISTS (SELECT 1 FROM public.bmg_contratos WHERE id = ANY (v_cts) AND NOT demo) THEN
    RAISE EXCEPTION 'M3: há linhas a mover que não são de demonstração. Nada foi mudado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_ocorrencias o JOIN public.bmg_edificios e ON e.id = o.edificio_id WHERE o.id = ANY (v_ocs) AND NOT e.concierge)
     OR EXISTS (SELECT 1 FROM public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id WHERE c.id = ANY (v_cts) AND NOT e.concierge) THEN
    RAISE EXCEPTION 'M4: há uma linha a mover num edifício sem portaria (concierge = false). Nada foi mudado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_avencas a WHERE a.fatura_id = ANY (v_fts) AND NOT (a.contrato_id = ANY (v_cts)))
     OR EXISTS (SELECT 1 FROM public.bmg_fatura_extras x WHERE x.fatura_id = ANY (v_fts) AND NOT (x.ocorrencia_id = ANY (v_ocs)))
     OR EXISTS (SELECT 1 FROM public.bmg_fatura_extras x WHERE x.ocorrencia_id = ANY (v_ocs) AND NOT (x.fatura_id = ANY (v_fts))) THEN
    RAISE EXCEPTION 'M5: há faturas que misturam concierge com outros serviços. Nada foi mudado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE id = ANY (v_ocs) AND responsavel_pessoa_id IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencia_material WHERE ocorrencia_id = ANY (v_ocs)) THEN
    RAISE EXCEPTION 'M6: ocorrências a mover com responsável ou material da BMGest (pessoas/armazéns não mudam de empresa). Decidir à mão.';
  END IF;

  -- ---------------------------------------------------------------- 1. ligações
  INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, desde, demo)
  SELECT e.id, e.organization_id, v_conc, 'concierge', g.desde, true
    FROM public.bmg_edificios e
    JOIN public.bmg_edificio_orgs g ON g.edificio_id = e.id AND g.organization_id = e.organization_id AND g.papel = 'gestor'
   WHERE e.id = ANY (v_eds) AND e.concierge;
  GET DIAGNOSTICS v_lig = ROW_COUNT;

  -- ---------------------------------------------------------------- 2. ocorrências (números novos pela ordem antiga)
  CREATE TEMP TABLE t_mov (tabela text, id uuid, numero_novo text) ON COMMIT DROP;
  FOR v_r IN SELECT id, numero FROM public.bmg_ocorrencias WHERE id = ANY (v_ocs) ORDER BY numero LOOP
    INSERT INTO t_mov VALUES ('oc', v_r.id, 'OC-' || split_part(v_r.numero, '-', 2) || '-'
            || lpad(public.bmg_proximo_numero(v_conc, 'OC', split_part(v_r.numero, '-', 2)::integer)::text, 4, '0'));
  END LOOP;
  FOR v_r IN SELECT id, numero FROM public.bmg_contratos WHERE id = ANY (v_cts) ORDER BY numero LOOP
    INSERT INTO t_mov VALUES ('ct', v_r.id, 'CT-' || split_part(v_r.numero, '-', 2) || '-'
            || lpad(public.bmg_proximo_numero(v_conc, 'CT', split_part(v_r.numero, '-', 2)::integer)::text, 4, '0'));
  END LOOP;

  -- Uma só instrução por família: as chaves estrangeiras compostas (id, organization_id, edificio_id) verificam-se no fim.
  WITH o AS (UPDATE public.bmg_ocorrencias x SET organization_id = v_conc, numero = m.numero_novo
               FROM t_mov m WHERE m.tabela = 'oc' AND m.id = x.id RETURNING x.id),
       e AS (UPDATE public.bmg_ocorrencia_eventos SET organization_id = v_conc WHERE ocorrencia_id = ANY (v_ocs) RETURNING 1),
       s AS (UPDATE public.bmg_estimativas SET organization_id = v_conc WHERE ocorrencia_id = ANY (v_ocs) RETURNING 1)
  SELECT count(*) INTO v_noc FROM o;

  -- ---------------------------------------------------------------- 3. contratos, avenças, faturas, cobranças
  WITH c AS (UPDATE public.bmg_contratos x SET organization_id = v_conc, numero = m.numero_novo
               FROM t_mov m WHERE m.tabela = 'ct' AND m.id = x.id RETURNING x.id),
       ev AS (UPDATE public.bmg_contrato_eventos SET organization_id = v_conc WHERE contrato_id = ANY (v_cts) RETURNING 1),
       at AS (UPDATE public.bmg_contrato_atualizacoes SET organization_id = v_conc WHERE contrato_id = ANY (v_cts) RETURNING 1),
       av AS (UPDATE public.bmg_avencas SET organization_id = v_conc WHERE contrato_id = ANY (v_cts) RETURNING 1),
       ft AS (UPDATE public.bmg_faturas SET organization_id = v_conc WHERE id = ANY (v_fts) RETURNING 1),
       cb AS (UPDATE public.bmg_cobrancas SET organization_id = v_conc WHERE fatura_id = ANY (v_fts) RETURNING 1),
       fx AS (UPDATE public.bmg_fatura_extras SET organization_id = v_conc WHERE fatura_id = ANY (v_fts) RETURNING 1)
  SELECT count(*) INTO v_nct FROM c;
  v_nft := cardinality(v_fts);

  -- ---------------------------------------------------------------- 4. contadores da BMGest: o maior número que sobra (ou nenhum)
  UPDATE public.bmg_contadores c SET ultimo = coalesce((
           SELECT max(split_part(k.numero, '-', 3)::integer) FROM (
             SELECT numero, organization_id FROM public.bmg_ocorrencias WHERE c.serie = 'OC'
             UNION ALL SELECT numero, organization_id FROM public.bmg_contratos WHERE c.serie = 'CT') k
            WHERE k.organization_id = c.organization_id AND split_part(k.numero, '-', 2)::integer = c.ano), 0)
   WHERE c.organization_id = v_bmgest AND c.serie IN ('OC', 'CT');
  DELETE FROM public.bmg_contadores WHERE organization_id = v_bmgest AND serie IN ('OC', 'CT') AND ultimo = 0;

  -- ---------------------------------------------------------------- verificação
  IF EXISTS (SELECT 1 FROM public.bmg_contratos WHERE organization_id = v_bmgest AND servico_codigo = 'S4')
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE organization_id = v_bmgest AND edificio_id = ANY (v_eds))
     OR EXISTS (SELECT 1 FROM public.bmg_avencas a JOIN public.bmg_contratos k ON k.id = a.contrato_id WHERE a.organization_id <> k.organization_id)
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencia_eventos v JOIN public.bmg_ocorrencias k ON k.id = v.ocorrencia_id WHERE v.organization_id <> k.organization_id)
     OR EXISTS (SELECT 1 FROM public.bmg_contrato_eventos v JOIN public.bmg_contratos k ON k.id = v.contrato_id WHERE v.organization_id <> k.organization_id) THEN
    RAISE EXCEPTION 'V1: ficaram linhas de concierge na BMGest ou filhas noutra empresa.';
  END IF;
  RAISE NOTICE 'BMConcierge: % ligações, % ocorrências, % contratos, % faturas', v_lig, v_noc, v_nct, v_nft;
END;
$mover$;

-- resumo (uma linha; é o que a rhq.ps1 devolve)
SELECT jsonb_build_object(
  'ligacoes', (SELECT jsonb_agg(e.nome ORDER BY e.nome) FROM public.bmg_edificio_orgs l JOIN public.bmg_edificios e ON e.id = l.edificio_id
                JOIN public.org_perfil p ON p.organization_id = l.organization_id AND p.tipo_negocio = 'concierge'),
  'ocorrencias', (SELECT jsonb_agg(o.numero || ' ' || o.titulo ORDER BY o.numero) FROM public.bmg_ocorrencias o
                   JOIN public.org_perfil p ON p.organization_id = o.organization_id AND p.tipo_negocio = 'concierge'),
  'contratos', (SELECT jsonb_agg(c.numero || ' ' || c.estado || ' ' || c.valor_mensal_inicial ORDER BY c.numero) FROM public.bmg_contratos c
                 JOIN public.org_perfil p ON p.organization_id = c.organization_id AND p.tipo_negocio = 'concierge'),
  'avencas', (SELECT count(*) FROM public.bmg_avencas a JOIN public.org_perfil p ON p.organization_id = a.organization_id AND p.tipo_negocio = 'concierge'),
  'contadores', (SELECT jsonb_object_agg(public.bmg_nome_curto(organization_id) || ' ' || serie || ' ' || ano, ultimo) FROM public.bmg_contadores)
) AS mover_bmconcierge;

COMMIT;
