-- ==============================================================================
-- 20270138810000 — Controlo de Gestão: comissões comerciais configuráveis · fatia S2 (cálculo)
-- ==============================================================================
-- Funcionalidade aprovada pelo utilizador («comissões comerciais configuráveis», fatias S1+S2 backend).
-- Depende de 20270138800000_cg_comissoes_regras.sql. Só funções NOVAS do Controlo de Gestão (cg_*); lê os outros módulos
-- (negócios, orçamentos, contratos, POs, faturas, pagamentos, obras, pessoas, frota, processamento RH), não lhes mexe.
--
-- FUNÇÕES INTERNAS (sem EXECUTE para ninguém; correm dentro das RPCs SECURITY DEFINER)
--  · cg_comissao_fracao(...)            fração vencida F(t) de um negócio (função pura).
--  · cg_comissoes_total_visivel(v[], ret) total só com a retribuição ou com ≥ 3 pessoas com comissão (função pura).
--  · cg_comissao_estado(calc, conf, regra) estado da comissão do mês (função pura).
--  · cg_comissoes_negocios(p_org)       uma linha por negócio com orçamento aceite (fluxo_emylia, estado 'aceite', sem adenda,
--        versão mais alta): comercial (assigned_to → pessoas_contas, activa senão a mais recente), perfil «comercial»,
--        validade (regras de motivoNeg da maquete: TESTE, demo, título sem significado, cliente colaborador, custo 0, aceite sem
--        preço), venda = preco_final senão Σ linhas, custo = Σ custo das linhas (CTE qs de cg_ler_base), total_com_iva,
--        data de fecho (negGanhoEm: ganho_em; senão a 1.ª assinatura de contrato principal assinado não substituído; senão,
--        venda direta, a aceitação da proposta; data de Lisboa), data de anulação (anulado_em senão perdido_em), ganho
--        (negGanho), obra concluída (data), custo real guardado ao concluir (estado_emylia.real.custoReal > 0) e compras acima
--        do orçamentado (max(0, POs não canceladas dos contratos do principal − custo de materiais)).
--  · cg_comissoes_pagamentos(p_org)     pagamentos validados e não recusados de faturas não anuladas e não de adenda (dia de Lisboa).
--  · cg_comissoes_recebido(p_org, p_ate) Σ desses pagamentos até ao dia (com IVA).
--  · cg_comissoes_periodo(p_org, p_de, p_ate, p_regra) linhas de comissão de cada mês do intervalo (núcleo do cálculo).
--  · cg_comissoes_do_mes(p_org, p_mes, p_regra) o mesmo para um mês.
--   Regras do cálculo: só negócios válidos de pessoas com o perfil «comercial». Versão = a de maior em_vigor_desde ≤ mês da
--   data de fecho (com p_regra, a do simulador para todos). Exceção da versão para a pessoa troca só os escalões.
--   T = cg_comissao_aplicar(...).valor, com margem € = venda − custo (proposta) ou venda − custo real − compras acima (real).
--   F(t): 0 antes do fecho; fecho → 1; pagamento → min(1, recebido(t) / total_com_iva); fim_obra → 1 com a obra concluída ≤ t;
--   anulado ≤ t → 0 com estorno, congelado em F(anulação) sem estorno.
--   valor do mês = round(T × F(fim do mês), 2) − round(T × F(fim do mês anterior), 2) (a soma dos meses bate ao cêntimo).
--   Linhas com valor ≠ 0 ou pendentes: sem_regra (no mês do fecho, sem versão aplicável), sem_data_fecho (negócio ganho sem
--   data; todos os meses), sem_margem_real (margem real, obra concluída sem custo real; todos os meses desde a conclusão).
--
-- RPCs (EXECUTE só authenticated; SECURITY DEFINER, search_path vazio)
--  · cg_ler_comissoes(p_org, 'AAAA-MM')  guarda cg_contexto; valores de comissão, linhas e viatura só com 'ret'.
--  · cg_comissoes_rh(p_org, 'AAAA-MM', p_pessoa) guarda hr.pessoas.retribuicao.view NA organização (42501); confirmada = Σ
--        lançamentos manuais não anulados com o código da versão em vigor no mês, no período de processamento desse mês.
--        Margens só com fn_quote_custos_pode(p_org) (se a função existir).
--  · cg_comissoes_simular(p_org, p_regra, p_exemplo) guarda cg_contexto; exemplo + os 6 meses completos anteriores.
--
-- Reversão: DROP FUNCTION das 13 funções desta migração.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $g$
DECLARE
  v_x text;
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public'
     AND p.proname IN ('cg_comissao_fracao', 'cg_comissoes_total_visivel', 'cg_comissao_estado', 'cg_comissoes_negocios',
                       'cg_comissoes_pagamentos', 'cg_comissoes_recebido', 'cg_comissoes_periodo', 'cg_comissoes_do_mes',
                       'cg_ler_comissoes', 'cg_comissoes_rh', 'cg_comissoes_simular');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'G1: já existem % função(ões) com nomes desta migração. Investigar.', v_n;
  END IF;
  FOREACH v_x IN ARRAY ARRAY['cg_comissao_regras', 'cg_comissao_excecoes', 'negocios', 'quotes', 'quote_lines', 'client_contracts',
                             'purchase_orders', 'ops_obra', 'faturas', 'pagamentos', 'quote_prestacoes', 'anew_entities',
                             'anew_entity_emails', 'anew_memberships', 'anew_roles', 'anew_users', 'pessoas', 'pessoas_contas',
                             'fleet_assignments', 'fleet_drivers', 'fleet_vehicles', 'fleet_expenses', 'hr_codigos_processamento',
                             'hr_periodos_processamento', 'hr_processamento_lancamentos'] LOOP
    IF to_regclass('public.' || v_x) IS NULL THEN
      RAISE EXCEPTION 'G2: falta a tabela public.%.', v_x;
    END IF;
  END LOOP;
  FOREACH v_x IN ARRAY ARRAY['public.cg_contexto(uuid)', 'public.cg_comissao_aplicar(jsonb, text, text, numeric, numeric)',
                             'public.cg_comissao_regra_erro(jsonb)', 'public.has_anew_permission_in_org(uuid, text, uuid)', 'auth.uid()'] LOOP
    IF to_regprocedure(v_x) IS NULL THEN
      RAISE EXCEPTION 'G3: falta a função %.', v_x;
    END IF;
  END LOOP;
END;
$g$;

-- ==============================================================================
-- 1. Funções puras
-- ==============================================================================
CREATE FUNCTION public.cg_comissao_fracao(p_venc text, p_estorno boolean, p_fecho date, p_anul date, p_obra date,
                                          p_tci numeric, p_t date, p_rec_t numeric, p_rec_anul numeric)
RETURNS numeric
LANGUAGE plpgsql IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_t date := p_t;
  v_rec numeric := p_rec_t;
BEGIN
  IF p_fecho IS NULL OR p_t IS NULL OR p_fecho > p_t THEN RETURN 0; END IF;
  IF p_anul IS NOT NULL AND p_anul <= p_t THEN
    -- anulado: com estorno volta a 0; sem estorno fica o que estava vencido no dia da anulação
    IF coalesce(p_estorno, true) OR p_fecho > p_anul THEN RETURN 0; END IF;
    v_t := p_anul;
    v_rec := p_rec_anul;
  END IF;
  RETURN CASE p_venc
    WHEN 'fecho' THEN 1::numeric
    WHEN 'pagamento' THEN CASE WHEN p_tci > 0 THEN least(1::numeric, greatest(0::numeric, coalesce(v_rec, 0) / p_tci)) ELSE 0::numeric END
    WHEN 'fim_obra' THEN CASE WHEN p_obra IS NOT NULL AND p_obra <= v_t THEN 1::numeric ELSE 0::numeric END
    ELSE 0::numeric END;
END;
$$;

-- Total de comissões: com a retribuição sempre; sem ela, só se 3 ou mais pessoas tiverem comissão (não se deduz a de ninguém).
CREATE FUNCTION public.cg_comissoes_total_visivel(p_valores numeric[], p_ret boolean)
RETURNS numeric
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_ret THEN coalesce((SELECT sum(x) FROM unnest(p_valores) x), 0)
    WHEN (SELECT count(*) FROM unnest(p_valores) x WHERE x <> 0) >= 3 THEN (SELECT sum(x) FROM unnest(p_valores) x)
  END
$$;

CREATE FUNCTION public.cg_comissao_estado(p_calculada numeric, p_confirmada numeric, p_tem_regra boolean)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_confirmada IS NOT NULL AND p_confirmada = coalesce(p_calculada, 0) THEN 'confirmada'
    WHEN p_confirmada IS NOT NULL THEN 'diferente'
    WHEN coalesce(p_calculada, 0) <> 0 THEN 'por_confirmar'
    WHEN NOT p_tem_regra THEN 'sem_regra'
    ELSE 'sem_comissao'
  END
$$;

-- ==============================================================================
-- 2. Leituras internas
-- ==============================================================================
CREATE FUNCTION public.cg_comissoes_negocios(p_org uuid)
RETURNS TABLE(negocio_id uuid, numero integer, titulo text, cliente text, assigned_to uuid, pessoa_id uuid, perfil_comercial boolean,
              valido boolean, motivo text, quote_id uuid, venda numeric, custo numeric, total_com_iva numeric, data_fecho date,
              data_anulacao date, ganho boolean, obra_concluida date, custo_real numeric, compras_acima numeric)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH n AS MATERIALIZED (
    SELECT n.id, n.numero, n.titulo, n.entity_id, n.assigned_to, n.fase, n.estado, coalesce(n.venda_direta, false) AS vd,
           n.ganho_em, n.anulado_em, n.perdido_em
      FROM public.negocios n
     WHERE n.organization_id = p_org AND n.deleted_at IS NULL),
  q AS MATERIALIZED (
    SELECT DISTINCT ON (q.negocio_id) q.negocio_id, q.id, q.preco_final, q.total_com_iva, q.accepted_at
      FROM public.quotes q JOIN n ON n.id = q.negocio_id
     WHERE q.deleted_at IS NULL AND q.fluxo_emylia AND q.estado = 'aceite' AND q.adenda_id IS NULL
     ORDER BY q.negocio_id, q.versao DESC NULLS LAST, q.accepted_at DESC NULLS LAST, q.id),
  -- como o CTE qs de cg_ler_base (20270136900000)
  qs AS MATERIALIZED (
    SELECT l.quote_id,
           round(sum(coalesce(l.preco_un_exato, 0) * coalesce(l.quantidade_exata, l.qt, 0)), 2) AS preco_linhas,
           round(sum(coalesce(l.custo_un_exato, l.cost_price, 0) * coalesce(l.quantidade_exata, l.qt, 0)), 2) AS custo_linhas,
           round(sum(CASE WHEN coalesce(l.tipo_emylia, '') <> 'servico'
                          THEN coalesce(l.custo_un_exato, l.cost_price, 0) * coalesce(l.quantidade_exata, l.qt, 0) ELSE 0 END), 2) AS custo_materiais
      FROM public.quote_lines l JOIN q ON q.id = l.quote_id
     GROUP BY l.quote_id),
  colab AS MATERIALIZED (
    SELECT DISTINCT lower(btrim(u.email)) AS em
      FROM public.anew_memberships am JOIN public.anew_users u ON u.id = am.user_id
     WHERE am.organization_id = p_org AND am.status = 'active' AND am.role_is_client IS NOT TRUE
       AND u.deleted_at IS NULL AND nullif(btrim(u.email), '') IS NOT NULL),
  -- contratos do orçamento principal (sem adenda): os do negócio e, na venda direta, os ligados pela proposta
  ct AS MATERIALIZED (
    SELECT c.id, c.negocio_id, c.status, c.signature_date, c.replaced_by_contract_id
      FROM public.client_contracts c JOIN n ON n.id = c.negocio_id
     WHERE c.deleted_at IS NULL AND c.adenda_id IS NULL
    UNION ALL
    SELECT c.id, qv.negocio_id, c.status, c.signature_date, c.replaced_by_contract_id
      FROM public.client_contracts c
      JOIN public.quotes qv ON qv.id = c.quote_id
      JOIN n ON n.id = qv.negocio_id
     WHERE c.negocio_id IS NULL AND c.deleted_at IS NULL AND c.adenda_id IS NULL
       AND qv.fluxo_emylia AND qv.venda_direta AND qv.adenda_id IS NULL AND qv.deleted_at IS NULL),
  fc AS MATERIALIZED (
    SELECT ct.negocio_id, min(ct.signature_date) AS assinado
      FROM ct
     WHERE ct.replaced_by_contract_id IS NULL AND ct.status IN ('signed', 'assinado', 'active')
     GROUP BY ct.negocio_id),
  -- POs dos contratos do principal (os substituídos incluídos, como a maquete), não canceladas
  po AS MATERIALIZED (
    SELECT ct.negocio_id, sum(coalesce(p.total_value, 0)) AS total
      FROM ct JOIN public.purchase_orders p ON p.source_id = ct.id AND p.source_type = 'contract' AND p.deleted_at IS NULL
                                           AND p.organization_id = p_org
     WHERE coalesce(p.status, '') NOT IN ('cancelled', 'canceled', 'cancelada', 'cancelado', 'anulada')
     GROUP BY ct.negocio_id),
  ob AS MATERIALIZED (
    SELECT DISTINCT ON (o.negocio_id) o.negocio_id, o.estado, o.concluida_em, o.estado_emylia -> 'real' ->> 'custoReal' AS cr
      FROM public.ops_obra o JOIN n ON n.id = o.negocio_id
     WHERE o.organization_id = p_org
     ORDER BY o.negocio_id, (o.estado = 'concluida') DESC, o.criada_em, o.id),
  pc AS MATERIALIZED (
    SELECT DISTINCT ON (x.anew_user_id) x.anew_user_id, x.pessoa_id
      FROM public.pessoas_contas x
     WHERE x.organization_id = p_org AND x.anew_user_id IN (SELECT n.assigned_to FROM n)
     ORDER BY x.anew_user_id, (x.estado = 'activa') DESC, x.ligada_em DESC NULLS LAST, x.created_at DESC),
  perfil AS MATERIALIZED (
    SELECT DISTINCT m.user_id
      FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
     WHERE m.organization_id = p_org AND m.status = 'active' AND m.role_is_client IS NOT TRUE
       AND r.code = 'comercial' AND r.deleted_at IS NULL)
  SELECT n.id, n.numero, n.titulo, e.display_name, n.assigned_to, pc.pessoa_id, (pf.user_id IS NOT NULL),
         (mt.motivo IS NULL), mt.motivo, q.id, v.venda, qs.custo_linhas, q.total_com_iva, df.data_fecho,
         (coalesce(n.anulado_em, n.perdido_em) AT TIME ZONE 'Europe/Lisbon')::date,
         (n.estado IS DISTINCT FROM 'perdido' AND n.anulado_em IS NULL
          AND (coalesce(n.fase, 0) >= 4 OR fc.negocio_id IS NOT NULL OR (n.vd AND q.accepted_at IS NOT NULL))),
         CASE WHEN ob.estado = 'concluida' THEN (ob.concluida_em AT TIME ZONE 'Europe/Lisbon')::date END,
         CASE WHEN ob.estado = 'concluida' AND pg_catalog.pg_input_is_valid(ob.cr, 'numeric') AND ob.cr::numeric > 0
              THEN round(ob.cr::numeric, 2) END,
         greatest(0::numeric, round(coalesce(po.total, 0) - coalesce(qs.custo_materiais, 0), 2))
    FROM n
    JOIN q ON q.negocio_id = n.id
    LEFT JOIN qs ON qs.quote_id = q.id
    LEFT JOIN public.anew_entities e ON e.id = n.entity_id
    LEFT JOIN fc ON fc.negocio_id = n.id
    LEFT JOIN po ON po.negocio_id = n.id
    LEFT JOIN ob ON ob.negocio_id = n.id
    LEFT JOIN pc ON pc.anew_user_id = n.assigned_to
    LEFT JOIN perfil pf ON pf.user_id = n.assigned_to
    CROSS JOIN LATERAL (SELECT coalesce(q.preco_final, qs.preco_linhas) AS venda) v
    CROSS JOIN LATERAL (SELECT coalesce((n.ganho_em AT TIME ZONE 'Europe/Lisbon')::date,
                                        (fc.assinado AT TIME ZONE 'Europe/Lisbon')::date,
                                        CASE WHEN n.vd THEN (q.accepted_at AT TIME ZONE 'Europe/Lisbon')::date END) AS data_fecho) df
    -- motivoNeg da maquete (maquete.js), pela mesma ordem
    CROSS JOIN LATERAL (SELECT CASE
        WHEN (coalesce(n.titulo, '') || ' ' || coalesce(e.display_name, '')) ~* 'teste' THEN 'teste'
        WHEN (coalesce(n.titulo, '') || ' ' || coalesce(e.display_name, '')) ~* '\mdemo\M' THEN 'demo'
        WHEN btrim(coalesce(n.titulo, '')) ~ '^[a-z]{4,8}$' THEN 'titulo_sem_significado'
        WHEN EXISTS (SELECT 1 FROM public.anew_entities ce JOIN colab ON colab.em = lower(btrim(ce.email)) WHERE ce.id = n.entity_id)
          OR EXISTS (SELECT 1 FROM public.anew_entity_emails cx JOIN colab ON colab.em = lower(btrim(cx.email)) WHERE cx.entity_id = n.entity_id)
          THEN 'cliente_colaborador'
        WHEN qs.quote_id IS NOT NULL AND v.venda > 0 AND qs.custo_linhas <= 0 THEN 'custo_zero'
        WHEN NOT coalesce(v.venda > 0, false) THEN 'aceite_sem_preco'
      END AS motivo) mt
$$;

CREATE FUNCTION public.cg_comissoes_pagamentos(p_org uuid)
RETURNS TABLE(negocio_id uuid, dia date, valor numeric)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT f.negocio_id, (pg.validado_em AT TIME ZONE 'Europe/Lisbon')::date, pg.valor
    FROM public.faturas f
    JOIN public.pagamentos pg ON pg.fatura_id = f.id
   WHERE f.organization_id = p_org AND f.negocio_id IS NOT NULL
     AND f.estado IS DISTINCT FROM 'anulada' AND f.adenda_id IS NULL
     AND pg.validado_em IS NOT NULL AND pg.recusado_motivo IS NULL AND pg.valor IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.quote_prestacoes qp JOIN public.quotes qa ON qa.id = qp.quote_id
                      WHERE qp.id = f.quote_prestacao_id AND qa.adenda_id IS NOT NULL)
$$;

CREATE FUNCTION public.cg_comissoes_recebido(p_org uuid, p_ate date)
RETURNS TABLE(negocio_id uuid, recebido numeric)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT p.negocio_id, sum(p.valor) FROM public.cg_comissoes_pagamentos(p_org) p WHERE p.dia <= p_ate GROUP BY p.negocio_id
$$;

-- ==============================================================================
-- 3. Núcleo do cálculo
-- ==============================================================================
CREATE FUNCTION public.cg_comissoes_periodo(p_org uuid, p_de date, p_ate date, p_regra jsonb DEFAULT NULL)
RETURNS TABLE(mes date, pessoa_id uuid, negocio_id uuid, numero integer, regra_id uuid, excecao boolean, evento text,
              base_valor numeric, venda numeric, margem_eur numeric, margem_pct numeric, escalao jsonb, partes jsonb,
              comissao_total numeric, fracao_antes numeric, fracao_ate numeric, valor numeric, pendente text)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH ng AS MATERIALIZED (
    SELECT x.* FROM public.cg_comissoes_negocios(p_org) x
     WHERE x.valido AND x.perfil_comercial AND x.pessoa_id IS NOT NULL),
  versoes AS MATERIALIZED (
    SELECT r.id, r.em_vigor_desde AS desde, r.base, r.margem, r.modo, r.vencimento, r.estorno, r.escaloes
      FROM public.cg_comissao_regras r
     WHERE p_regra IS NULL AND r.organization_id = p_org
    UNION ALL
    SELECT '00000000-0000-0000-0000-000000000000'::uuid, '-infinity'::date, p_regra ->> 'base', p_regra ->> 'margem',
           p_regra ->> 'modo', p_regra ->> 'vencimento', coalesce((p_regra ->> 'estorno')::boolean, true), p_regra -> 'escaloes'
     WHERE p_regra IS NOT NULL),
  exc AS MATERIALIZED (
    SELECT x.regra_id, x.pessoa_id, x.escaloes
      FROM public.cg_comissao_excecoes x JOIN versoes v ON v.id = x.regra_id
     WHERE p_regra IS NULL
    UNION ALL
    SELECT '00000000-0000-0000-0000-000000000000'::uuid, (e ->> 'pessoa_id')::uuid, e -> 'escaloes'
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_regra -> 'excecoes') = 'array' THEN p_regra -> 'excecoes' ELSE '[]'::jsonb END) e
     WHERE p_regra IS NOT NULL),
  calc AS MATERIALIZED (
    SELECT ng.*, v.id AS v_id, v.base AS v_base, v.margem AS v_margem, v.modo AS v_modo, v.vencimento AS v_venc,
           v.estorno AS v_estorno, (x.pessoa_id IS NOT NULL) AS v_exc, coalesce(x.escaloes, v.escaloes) AS v_esc,
           CASE WHEN v.margem = 'real'
                THEN CASE WHEN ng.custo_real > 0 THEN ng.venda - ng.custo_real - coalesce(ng.compras_acima, 0) END
                ELSE ng.venda - coalesce(ng.custo, 0) END AS m_eur
      FROM ng
      LEFT JOIN LATERAL (SELECT vv.* FROM versoes vv
                          WHERE ng.data_fecho IS NOT NULL AND vv.desde <= date_trunc('month', ng.data_fecho)::date
                          ORDER BY vv.desde DESC LIMIT 1) v ON true
      LEFT JOIN exc x ON x.regra_id = v.id AND x.pessoa_id = ng.pessoa_id),
  ap AS MATERIALIZED (
    SELECT c.*, CASE WHEN c.v_id IS NOT NULL AND c.m_eur IS NOT NULL
                     THEN public.cg_comissao_aplicar(c.v_esc, c.v_modo, c.v_base, c.venda, c.m_eur) END AS a
      FROM calc c),
  pg AS MATERIALIZED (
    SELECT p.negocio_id, p.dia, p.valor FROM public.cg_comissoes_pagamentos(p_org) p
     WHERE p.negocio_id IN (SELECT ng.negocio_id FROM ng)),
  meses AS (
    SELECT gs::date AS m, (gs + interval '1 month' - interval '1 day')::date AS t1, (gs - interval '1 day')::date AS t0
      FROM generate_series(date_trunc('month', p_de)::timestamp, date_trunc('month', p_ate)::timestamp, interval '1 month') gs),
  linhas AS (
    SELECT ms.m, ms.t0, ms.t1, ap.*, (ap.a ->> 'valor')::numeric AS t,
           public.cg_comissao_fracao(ap.v_venc, ap.v_estorno, ap.data_fecho, ap.data_anulacao, ap.obra_concluida, ap.total_com_iva, ms.t1, r.r1, r.ra) AS f1,
           public.cg_comissao_fracao(ap.v_venc, ap.v_estorno, ap.data_fecho, ap.data_anulacao, ap.obra_concluida, ap.total_com_iva, ms.t0, r.r0, r.ra) AS f0
      FROM ap CROSS JOIN meses ms
      LEFT JOIN LATERAL (SELECT coalesce(sum(pg.valor) FILTER (WHERE pg.dia <= ms.t1), 0) AS r1,
                                coalesce(sum(pg.valor) FILTER (WHERE pg.dia <= ms.t0), 0) AS r0,
                                coalesce(sum(pg.valor) FILTER (WHERE pg.dia <= ap.data_anulacao), 0) AS ra
                           FROM pg WHERE pg.negocio_id = ap.negocio_id) r ON true),
  fin AS (
    SELECT l.*,
           CASE
             WHEN l.data_fecho IS NULL THEN CASE WHEN l.ganho THEN 'sem_data_fecho' END
             WHEN l.v_id IS NULL THEN CASE WHEN l.data_fecho > l.t0 AND l.data_fecho <= l.t1 THEN 'sem_regra' END
             WHEN l.v_margem = 'real' AND l.m_eur IS NULL THEN
               CASE WHEN l.data_fecho <= l.t1 AND l.obra_concluida <= l.t1 AND NOT coalesce(l.data_anulacao <= l.t1, false)
                    THEN 'sem_margem_real' END
           END AS pend,
           CASE WHEN l.t IS NOT NULL THEN round(l.t * l.f1, 2) - round(l.t * l.f0, 2) END AS val
      FROM linhas l)
  SELECT f.m, f.pessoa_id, f.negocio_id, f.numero,
         CASE WHEN p_regra IS NULL THEN f.v_id END,
         coalesce(f.v_exc, false),
         CASE WHEN f.pend IS NOT NULL THEN NULL WHEN f.val < 0 THEN 'estorno' ELSE f.v_venc END,
         CASE WHEN f.v_base = 'margem' THEN f.m_eur WHEN f.v_base = 'venda' THEN f.venda END,
         f.venda, f.m_eur, (f.a ->> 'margem_pct')::numeric, f.a -> 'escalao', f.a -> 'partes',
         f.t, round(f.f0, 4), round(f.f1, 4), coalesce(f.val, 0), f.pend
    FROM fin f
   WHERE f.pend IS NOT NULL OR coalesce(f.val, 0) <> 0
$$;

CREATE FUNCTION public.cg_comissoes_do_mes(p_org uuid, p_mes date, p_regra jsonb DEFAULT NULL)
RETURNS TABLE(pessoa_id uuid, negocio_id uuid, numero integer, regra_id uuid, excecao boolean, evento text,
              base_valor numeric, venda numeric, margem_eur numeric, margem_pct numeric, escalao jsonb, partes jsonb,
              comissao_total numeric, fracao_antes numeric, fracao_ate numeric, valor numeric, pendente text)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT p.pessoa_id, p.negocio_id, p.numero, p.regra_id, p.excecao, p.evento, p.base_valor, p.venda, p.margem_eur, p.margem_pct,
         p.escalao, p.partes, p.comissao_total, p.fracao_antes, p.fracao_ate, p.valor, p.pendente
    FROM public.cg_comissoes_periodo(p_org, p_mes, p_mes, p_regra) p
$$;

-- ==============================================================================
-- 4. RPCs
-- ==============================================================================
-- Painel do mês. Sem 'ret' (hr.pessoas.retribuicao.view): comissao, linhas e viatura = null; total só com ≥ 3 pessoas.
CREATE FUNCTION public.cg_ler_comissoes(p_org uuid, p_mes text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ctx jsonb;
  v_ret boolean;
  v_m date;
  v_t1 date;
  v_regra public.cg_comissao_regras%ROWTYPE;
  v_tem boolean;
  v_periodo uuid;
BEGIN
  v_ctx := public.cg_contexto(p_org);
  v_ret := coalesce((v_ctx ->> 'ret')::boolean, false);
  IF p_mes IS NULL OR p_mes !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'mes_invalido' USING ERRCODE = '22023', HINT = 'O mês é AAAA-MM.';
  END IF;
  v_m := (p_mes || '-01')::date;
  v_t1 := (v_m + interval '1 month' - interval '1 day')::date;
  SELECT * INTO v_regra FROM public.cg_comissao_regras r
   WHERE r.organization_id = p_org AND r.em_vigor_desde <= v_m ORDER BY r.em_vigor_desde DESC LIMIT 1;
  v_tem := FOUND;
  SELECT pp.id INTO v_periodo FROM public.hr_periodos_processamento pp
   WHERE pp.organization_id = p_org AND pp.ano = extract(year FROM v_m) AND pp.mes = extract(month FROM v_m)
   ORDER BY pp.transicao, pp.data_inicio LIMIT 1;

  RETURN (
    WITH ng AS MATERIALIZED (SELECT * FROM public.cg_comissoes_negocios(p_org)),
    li AS MATERIALIZED (SELECT * FROM public.cg_comissoes_do_mes(p_org, v_m, NULL)),
    fech AS MATERIALIZED (SELECT * FROM ng WHERE ng.valido AND ng.data_fecho BETWEEN v_m AND v_t1),
    com0 AS (
      SELECT p.id AS pessoa_id
        FROM public.pessoas p
        JOIN public.pessoas_contas pc ON pc.pessoa_id = p.id AND pc.organization_id = p_org AND pc.estado = 'activa' AND pc.revogada_em IS NULL
       WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= v_m)
         AND EXISTS (SELECT 1 FROM public.anew_users u WHERE u.id = pc.anew_user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL)
         AND EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
                      WHERE m.user_id = pc.anew_user_id AND m.organization_id = p_org AND m.status = 'active'
                        AND m.role_is_client IS NOT TRUE AND r.code = 'comercial' AND r.deleted_at IS NULL)
      UNION SELECT fech.pessoa_id FROM fech WHERE fech.perfil_comercial AND fech.pessoa_id IS NOT NULL
      UNION SELECT li.pessoa_id FROM li),
    com AS MATERIALIZED (
      SELECT c.pessoa_id, p.nome_completo AS nome, cu.anew_user_id,
             EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
                      WHERE m.user_id = cu.anew_user_id AND m.organization_id = p_org AND m.status = 'active'
                        AND m.role_is_client IS NOT TRUE AND r.code = 'comercial' AND r.deleted_at IS NULL) AS perfil,
             (v_tem AND EXISTS (SELECT 1 FROM public.cg_comissao_excecoes x WHERE x.regra_id = v_regra.id AND x.pessoa_id = c.pessoa_id)) AS excecao,
             coalesce((SELECT sum(li.valor) FROM li WHERE li.pessoa_id = c.pessoa_id), 0) AS calculada,
             CASE WHEN v_tem AND v_regra.codigo_processamento_id IS NOT NULL AND v_periodo IS NOT NULL THEN
               (SELECT sum(l.valor) FROM public.hr_processamento_lancamentos l
                 WHERE l.periodo_id = v_periodo AND l.organization_id = p_org AND l.pessoa_id = c.pessoa_id
                   AND l.codigo_processamento_id = v_regra.codigo_processamento_id AND l.tipo = 'manual' AND l.anulado_em IS NULL)
             END AS confirmada
        FROM (SELECT DISTINCT com0.pessoa_id FROM com0 WHERE com0.pessoa_id IS NOT NULL) c
        JOIN public.pessoas p ON p.id = c.pessoa_id
        LEFT JOIN LATERAL (SELECT x.anew_user_id FROM public.pessoas_contas x
                            WHERE x.pessoa_id = c.pessoa_id AND x.organization_id = p_org
                            ORDER BY (x.estado = 'activa') DESC, x.ligada_em DESC NULLS LAST LIMIT 1) cu ON true)
    SELECT jsonb_build_object(
      'mes', p_mes,
      'ver_valores', v_ret,
      'regra', CASE WHEN v_tem THEN jsonb_build_object(
                 'id', v_regra.id, 'em_vigor_desde', v_regra.em_vigor_desde, 'base', v_regra.base, 'margem', v_regra.margem,
                 'modo', v_regra.modo, 'vencimento', v_regra.vencimento, 'estorno', v_regra.estorno, 'escaloes', v_regra.escaloes,
                 'codigo_processamento_id', v_regra.codigo_processamento_id) END,
      'comerciais', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'pessoa_id', c.pessoa_id, 'nome', c.nome, 'anew_user_id', c.anew_user_id, 'perfil_comercial', c.perfil,
                 'excecao', c.excecao,
                 'fechados', coalesce((SELECT jsonb_agg(jsonb_build_object(
                                  'negocio_id', f.negocio_id, 'numero', f.numero, 'cliente', f.cliente, 'data_fecho', f.data_fecho,
                                  'venda', f.venda, 'margem_eur', round(f.venda - coalesce(f.custo, 0), 2),
                                  'margem_pct', CASE WHEN f.venda > 0 THEN round(100 * (f.venda - coalesce(f.custo, 0)) / f.venda, 2) END)
                                  ORDER BY f.data_fecho, f.numero)
                                 FROM fech f WHERE f.pessoa_id = c.pessoa_id AND f.perfil_comercial), '[]'::jsonb),
                 'margem_gerada', coalesce((SELECT round(sum(f.venda - coalesce(f.custo, 0)), 2) FROM fech f
                                             WHERE f.pessoa_id = c.pessoa_id AND f.perfil_comercial), 0),
                 'comissao', CASE WHEN v_ret THEN jsonb_build_object(
                                'calculada', c.calculada, 'confirmada', c.confirmada,
                                'estado', public.cg_comissao_estado(c.calculada, c.confirmada, v_tem)) END,
                 'linhas', CASE WHEN v_ret THEN coalesce((SELECT jsonb_agg(to_jsonb(li) - 'pessoa_id' ORDER BY li.numero, li.evento)
                                                            FROM li WHERE li.pessoa_id = c.pessoa_id), '[]'::jsonb) END,
                 'viatura', CASE WHEN v_ret THEN coalesce((
                     SELECT jsonb_agg(jsonb_build_object(
                              'matricula', fv.plate, 'kind', a.kind, 'renda_mes', fv.monthly_rent,
                              'despesas_mes', (SELECT coalesce(round(sum(x.amount), 2), 0) FROM public.fleet_expenses x
                                                WHERE x.vehicle_id = fv.id AND x.organization_id = p_org AND x.spent_on BETWEEN v_m AND v_t1))
                              ORDER BY fv.plate)
                       FROM (SELECT DISTINCT ON (fa.vehicle_id) fa.vehicle_id, fa.kind
                               FROM public.fleet_assignments fa
                               JOIN public.fleet_drivers d ON d.id = fa.driver_id
                              WHERE d.pessoa_id = c.pessoa_id AND d.organization_id = p_org AND d.deleted_at IS NULL
                                AND fa.organization_id = p_org AND fa.cancelled_at IS NULL
                                AND fa.starts_on <= v_t1 AND coalesce(fa.returned_on, fa.ends_on, 'infinity'::date) >= v_m
                              ORDER BY fa.vehicle_id, (fa.kind = 'permanent') DESC, fa.starts_on DESC) a
                       JOIN public.fleet_vehicles fv ON fv.id = a.vehicle_id AND fv.deleted_at IS NULL), '[]'::jsonb) END)
               ORDER BY c.perfil DESC, c.nome)
          FROM com c), '[]'::jsonb),
      'totais', jsonb_build_object(
        'margem_gerada', coalesce((SELECT round(sum(f.venda - coalesce(f.custo, 0)), 2) FROM fech f
                                    WHERE f.perfil_comercial AND f.pessoa_id IS NOT NULL), 0),
        'comissao', public.cg_comissoes_total_visivel((SELECT array_agg(c.calculada) FROM com c), v_ret)),
      'pendentes', jsonb_build_object(
        'sem_data_fecho', (SELECT count(DISTINCT li.negocio_id) FROM li WHERE li.pendente = 'sem_data_fecho'),
        'sem_margem_real', (SELECT count(DISTINCT li.negocio_id) FROM li WHERE li.pendente = 'sem_margem_real'),
        'sem_regra', (SELECT count(DISTINCT li.negocio_id) FROM li WHERE li.pendente = 'sem_regra')),
      'sem_comercial', coalesce((SELECT jsonb_agg(f.numero ORDER BY f.numero) FROM fech f
                                  WHERE NOT f.perfil_comercial OR f.pessoa_id IS NULL), '[]'::jsonb))
  );
END;
$$;

-- Para o processamento salarial (RH): calculado vs confirmado por pessoa no mês.
CREATE FUNCTION public.cg_comissoes_rh(p_org uuid, p_mes text, p_pessoa uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_m date;
  v_regra public.cg_comissao_regras%ROWTYPE;
  v_tem boolean;
  v_per record;
  v_custos boolean := false;
  v_codigo jsonb;
BEGIN
  IF v_uid IS NULL OR p_org IS NULL
     OR NOT coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.view', p_org), false) THEN
    RAISE EXCEPTION 'Sem permissão para ver as comissões.'
      USING ERRCODE = '42501', DETAIL = 'É precisa a permissão hr.pessoas.retribuicao.view nesta organização.';
  END IF;
  IF p_mes IS NULL OR p_mes !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
    RAISE EXCEPTION 'mes_invalido' USING ERRCODE = '22023', HINT = 'O mês é AAAA-MM.';
  END IF;
  v_m := (p_mes || '-01')::date;
  SELECT * INTO v_regra FROM public.cg_comissao_regras r
   WHERE r.organization_id = p_org AND r.em_vigor_desde <= v_m ORDER BY r.em_vigor_desde DESC LIMIT 1;
  v_tem := FOUND;
  SELECT pp.id, pp.estado INTO v_per FROM public.hr_periodos_processamento pp
   WHERE pp.organization_id = p_org AND pp.ano = extract(year FROM v_m) AND pp.mes = extract(month FROM v_m)
   ORDER BY pp.transicao, pp.data_inicio LIMIT 1;
  IF v_tem AND v_regra.codigo_processamento_id IS NOT NULL THEN
    SELECT jsonb_build_object('id', c.id, 'codigo', c.codigo, 'nome', c.nome, 'activo', c.activo) INTO v_codigo
      FROM public.hr_codigos_processamento c WHERE c.id = v_regra.codigo_processamento_id AND c.organization_id = p_org;
  END IF;
  IF to_regprocedure('public.fn_quote_custos_pode(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT coalesce(public.fn_quote_custos_pode($1), false)' INTO v_custos USING p_org;
  END IF;

  RETURN (
    WITH li AS MATERIALIZED (
      SELECT * FROM public.cg_comissoes_do_mes(p_org, v_m, NULL) d WHERE p_pessoa IS NULL OR d.pessoa_id = p_pessoa),
    lc AS MATERIALIZED (
      SELECT l.pessoa_id, l.id, l.valor, l.descricao, l.created_at
        FROM public.hr_processamento_lancamentos l
       WHERE v_codigo IS NOT NULL AND v_per.id IS NOT NULL
         AND l.periodo_id = v_per.id AND l.organization_id = p_org
         AND l.codigo_processamento_id = v_regra.codigo_processamento_id AND l.tipo = 'manual' AND l.anulado_em IS NULL
         AND (p_pessoa IS NULL OR l.pessoa_id = p_pessoa)),
    ps AS (
      SELECT z.pessoa_id,
             coalesce((SELECT sum(li.valor) FROM li WHERE li.pessoa_id = z.pessoa_id), 0) AS calculada,
             (SELECT sum(lc.valor) FROM lc WHERE lc.pessoa_id = z.pessoa_id) AS confirmada
        FROM (SELECT li.pessoa_id FROM li UNION SELECT lc.pessoa_id FROM lc) z)
    SELECT jsonb_build_object(
      'mes', p_mes,
      'codigo', v_codigo,
      'periodo', CASE WHEN v_per.id IS NOT NULL THEN jsonb_build_object('id', v_per.id, 'estado', v_per.estado) END,
      'pessoas', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'pessoa_id', ps.pessoa_id, 'calculada', ps.calculada,
                 'confirmada', CASE WHEN ps.confirmada IS NOT NULL THEN jsonb_build_object(
                                 'valor', ps.confirmada,
                                 'lancamento_ids', (SELECT jsonb_agg(lc.id ORDER BY lc.created_at) FROM lc WHERE lc.pessoa_id = ps.pessoa_id),
                                 'detalhe', (SELECT jsonb_agg(jsonb_build_object('id', lc.id, 'valor', lc.valor, 'descricao', lc.descricao,
                                                                                 'criado_em', lc.created_at) ORDER BY lc.created_at)
                                               FROM lc WHERE lc.pessoa_id = ps.pessoa_id)) END,
                 'estado', public.cg_comissao_estado(ps.calculada, ps.confirmada, v_tem),
                 'linhas', coalesce((SELECT jsonb_agg(CASE WHEN v_custos THEN to_jsonb(li) - 'pessoa_id'
                                                           ELSE to_jsonb(li) - 'pessoa_id' - 'margem_eur' - 'margem_pct' - 'base_valor' - 'escalao' - 'partes' END
                                                      ORDER BY li.numero, li.evento)
                                       FROM li WHERE li.pessoa_id = ps.pessoa_id), '[]'::jsonb))
               ORDER BY p.nome_completo NULLS LAST, ps.pessoa_id)
          FROM ps LEFT JOIN public.pessoas p ON p.id = ps.pessoa_id), '[]'::jsonb))
  );
END;
$$;

-- Simulador: valida a regra, aplica-a a um exemplo e aos 6 meses completos anteriores ao mês corrente (todos os negócios
-- com a regra simulada, exceções incluídas se vierem em p_regra). Total por mês com a regra dos ≥ 3; por comercial só com 'ret'.
CREATE FUNCTION public.cg_comissoes_simular(p_org uuid, p_regra jsonb, p_exemplo jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ctx jsonb;
  v_ret boolean;
  v_err text;
  v_ex jsonb;
  v_venda numeric;
  v_meur numeric;
  v_cur date := date_trunc('month', (now() AT TIME ZONE 'Europe/Lisbon'))::date;
BEGIN
  v_ctx := public.cg_contexto(p_org);
  v_ret := coalesce((v_ctx ->> 'ret')::boolean, false);
  v_err := public.cg_comissao_regra_erro(p_regra);
  IF v_err IS NOT NULL THEN
    RETURN jsonb_build_object('erro', v_err, 'exemplo', NULL, 'meses', '[]'::jsonb);
  END IF;
  IF jsonb_typeof(p_exemplo -> 'venda') = 'number' AND jsonb_typeof(p_exemplo -> 'margem_pct') = 'number' THEN
    v_venda := (p_exemplo ->> 'venda')::numeric;
    v_meur := round(v_venda * (p_exemplo ->> 'margem_pct')::numeric / 100, 2);
    v_ex := jsonb_build_object('venda', v_venda, 'margem_eur', v_meur)
            || public.cg_comissao_aplicar(p_regra -> 'escaloes', p_regra ->> 'modo', p_regra ->> 'base', v_venda, v_meur);
  END IF;

  RETURN (
    WITH li AS MATERIALIZED (
      SELECT * FROM public.cg_comissoes_periodo(p_org, (v_cur - interval '6 months')::date, (v_cur - interval '1 month')::date, p_regra)),
    pp AS MATERIALIZED (SELECT li.mes, li.pessoa_id, sum(li.valor) AS v FROM li GROUP BY li.mes, li.pessoa_id),
    ms AS (SELECT gs::date AS mes FROM generate_series((v_cur - interval '6 months')::timestamp, (v_cur - interval '1 month')::timestamp, interval '1 month') gs)
    SELECT jsonb_build_object(
      'erro', NULL,
      'exemplo', v_ex,
      'meses', coalesce(jsonb_agg(jsonb_build_object(
          'mes', to_char(ms.mes, 'YYYY-MM'),
          'total', public.cg_comissoes_total_visivel((SELECT array_agg(pp.v) FROM pp WHERE pp.mes = ms.mes), v_ret),
          'n_negocios', (SELECT count(DISTINCT li.negocio_id) FROM li WHERE li.mes = ms.mes AND li.valor <> 0),
          'por_comercial', CASE WHEN v_ret THEN coalesce((
              SELECT jsonb_agg(jsonb_build_object('pessoa_id', pp.pessoa_id, 'nome', p.nome_completo, 'valor', pp.v) ORDER BY pp.v DESC, p.nome_completo)
                FROM pp LEFT JOIN public.pessoas p ON p.id = pp.pessoa_id
               WHERE pp.mes = ms.mes AND pp.v <> 0), '[]'::jsonb) END)
        ORDER BY ms.mes), '[]'::jsonb))
      FROM ms
  );
END;
$$;

-- ==============================================================================
-- 5. Direitos
-- ==============================================================================
REVOKE ALL ON FUNCTION
  public.cg_comissao_fracao(text, boolean, date, date, date, numeric, date, numeric, numeric),
  public.cg_comissoes_total_visivel(numeric[], boolean),
  public.cg_comissao_estado(numeric, numeric, boolean),
  public.cg_comissoes_negocios(uuid),
  public.cg_comissoes_pagamentos(uuid),
  public.cg_comissoes_recebido(uuid, date),
  public.cg_comissoes_periodo(uuid, date, date, jsonb),
  public.cg_comissoes_do_mes(uuid, date, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.cg_ler_comissoes(uuid, text), public.cg_comissoes_rh(uuid, text, uuid), public.cg_comissoes_simular(uuid, jsonb, jsonb)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_comissoes(uuid, text), public.cg_comissoes_rh(uuid, text, uuid), public.cg_comissoes_simular(uuid, jsonb, jsonb)
  TO authenticated;

-- ==============================================================================
-- 6. Conferir
-- ==============================================================================
DO $conferir$
DECLARE
  v_n integer;
  v_f text;
BEGIN
  FOREACH v_f IN ARRAY ARRAY['public.cg_ler_comissoes(uuid, text)', 'public.cg_comissoes_rh(uuid, text, uuid)', 'public.cg_comissoes_simular(uuid, jsonb, jsonb)'] LOOP
    IF NOT has_function_privilege('authenticated', v_f, 'EXECUTE') OR has_function_privilege('anon', v_f, 'EXECUTE')
       OR has_function_privilege('service_role', v_f, 'EXECUTE') THEN
      RAISE EXCEPTION 'C1: direitos de execução errados em %.', v_f;
    END IF;
  END LOOP;
  FOREACH v_f IN ARRAY ARRAY['public.cg_comissoes_negocios(uuid)', 'public.cg_comissoes_pagamentos(uuid)', 'public.cg_comissoes_recebido(uuid, date)',
                             'public.cg_comissoes_periodo(uuid, date, date, jsonb)', 'public.cg_comissoes_do_mes(uuid, date, jsonb)'] LOOP
    IF has_function_privilege('authenticated', v_f, 'EXECUTE') OR has_function_privilege('anon', v_f, 'EXECUTE')
       OR has_function_privilege('service_role', v_f, 'EXECUTE') THEN
      RAISE EXCEPTION 'C2: função interna % executável por anon/authenticated/service_role.', v_f;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.oid IN (to_regprocedure('public.cg_ler_comissoes(uuid, text)'), to_regprocedure('public.cg_comissoes_rh(uuid, text, uuid)'),
                   to_regprocedure('public.cg_comissoes_simular(uuid, jsonb, jsonb)'))
     AND p.prosecdef AND p.provolatile = 's' AND 'search_path=""' = ANY (p.proconfig);
  IF v_n <> 3 THEN RAISE EXCEPTION 'C3: % de 3 RPCs são STABLE SECURITY DEFINER com search_path vazio.', v_n; END IF;
END;
$conferir$;

NOTIFY pgrst, 'reload schema';

COMMIT;
