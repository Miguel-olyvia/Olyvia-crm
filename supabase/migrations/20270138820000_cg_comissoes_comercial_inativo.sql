-- ==============================================================================
-- 20270138820000 — Controlo de Gestão: comissões · comercial desativado em Utilizadores
-- ==============================================================================
-- Pedido do coordenador (14/12/2026), em cima de 20270138800000 + 20270138810000 (funções só do CG, criadas nestas migrações).
-- Uma conta desativada em Utilizadores (rpc_delete_user: anew_users.status = 'inactive' e deleted_at = now(); associações e
-- pessoas_contas ficam iguais) deixa de contar como comercial ATUAL:
--  · cg_comissoes_negocios: perfil_comercial exige a conta ativa; coluna nova comercial_inativo (tem o perfil «comercial» mas a
--    conta está inativa/apagada).
--  · cg_comissoes_periodo: decisão «os comerciais que saíram continuam com a comissão dos negócios que fecharam» → as linhas
--    contam para perfil_comercial OU comercial_inativo.
--  · cg_ler_comissoes: a lista de comerciais do mês só põe por omissão quem tem a conta ativa; quem saiu aparece se tiver negócios
--    fechados no mês ou linhas de comissão, com 'inativo': true (e perfil_comercial false). Os negócios dele não vão para
--    sem_comercial.
--  · cg_comissao_regras_ler: pessoas (para as exceções) só com conta ativa; perfil_comercial também.
-- Nada fora do CG muda. Reversão: repor as 4 funções de 20270138800000/20270138810000 (DROP + CREATE de cg_comissoes_negocios).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $g$
BEGIN
  IF to_regprocedure('public.cg_comissoes_negocios(uuid)') IS NULL OR to_regprocedure('public.cg_ler_comissoes(uuid, text)') IS NULL
     OR to_regprocedure('public.cg_comissoes_periodo(uuid, date, date, jsonb)') IS NULL OR to_regprocedure('public.cg_comissao_regras_ler(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as funções de 20270138800000/20270138810000.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'anew_users' AND column_name = 'status') THEN
    RAISE EXCEPTION 'G2: falta anew_users.status.';
  END IF;
END;
$g$;

-- ---- 1. cg_comissao_regras_ler (CREATE OR REPLACE; mantém os GRANTs)
CREATE OR REPLACE FUNCTION public.cg_comissao_regras_ler(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mes date := date_trunc('month', (now() AT TIME ZONE 'Europe/Lisbon'))::date;
BEGIN
  PERFORM public.cg_contexto(p_org);
  RETURN jsonb_build_object(
    'pode_gerir', coalesce(public.has_anew_permission_in_org_or_ancestor(auth.uid(), 'controlo_gestao.comissoes.gerir', p_org), false),
    'em_vigor_id', (SELECT r.id FROM public.cg_comissao_regras r
                     WHERE r.organization_id = p_org AND r.em_vigor_desde <= v_mes
                     ORDER BY r.em_vigor_desde DESC LIMIT 1),
    'versoes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', r.id, 'em_vigor_desde', r.em_vigor_desde, 'base', r.base, 'margem', r.margem, 'modo', r.modo,
               'vencimento', r.vencimento, 'estorno', r.estorno, 'escaloes', r.escaloes,
               'codigo_processamento_id', r.codigo_processamento_id, 'nota', r.nota, 'criado_em', r.criado_em, 'criado_por', r.criado_por,
               'excecoes', coalesce((SELECT jsonb_agg(jsonb_build_object('pessoa_id', x.pessoa_id, 'nome', p.nome_completo, 'escaloes', x.escaloes)
                                                      ORDER BY p.nome_completo NULLS LAST, x.pessoa_id)
                                       FROM public.cg_comissao_excecoes x
                                       LEFT JOIN public.pessoas p ON p.id = x.pessoa_id
                                      WHERE x.regra_id = r.id), '[]'::jsonb))
             ORDER BY r.em_vigor_desde DESC)
        FROM public.cg_comissao_regras r
       WHERE r.organization_id = p_org), '[]'::jsonb),
    'codigos', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'codigo', c.codigo, 'nome', c.nome, 'activo', c.activo) ORDER BY c.codigo, c.nome)
        FROM public.hr_codigos_processamento c
       WHERE c.organization_id = p_org), '[]'::jsonb),
    'pessoas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('pessoa_id', z.id, 'nome', z.nome_completo, 'perfil_comercial', z.perfil)
                       ORDER BY z.perfil DESC, z.nome_completo)
        FROM (SELECT p.id, p.nome_completo,
                     bool_or(EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles ro ON ro.id = m.role_id
                                      JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.status IS DISTINCT FROM 'inactive'
                                      WHERE m.user_id = pc.anew_user_id AND m.organization_id = p_org AND m.status = 'active'
                                        AND m.role_is_client IS NOT TRUE AND ro.code = 'comercial' AND ro.deleted_at IS NULL)) AS perfil
                FROM public.pessoas p
                JOIN public.pessoas_contas pc ON pc.pessoa_id = p.id AND pc.organization_id = p_org
                                             AND pc.estado = 'activa' AND pc.revogada_em IS NULL
               WHERE p.organization_id = p_org AND p.deleted_at IS NULL
                 -- 20270138820000: conta desativada em Utilizadores (anew_users inativa/apagada) não conta
                 AND EXISTS (SELECT 1 FROM public.anew_users u WHERE u.id = pc.anew_user_id AND u.deleted_at IS NULL AND u.status IS DISTINCT FROM 'inactive')
                 AND (p.data_saida IS NULL OR p.data_saida >= (now() AT TIME ZONE 'Europe/Lisbon')::date)
               GROUP BY p.id, p.nome_completo) z), '[]'::jsonb)
  );
END;
$$;

-- ---- 2. cg_comissoes_negocios (coluna nova: DROP + CREATE; interna, sem EXECUTE)
DROP FUNCTION public.cg_comissoes_negocios(uuid);
CREATE FUNCTION public.cg_comissoes_negocios(p_org uuid)
RETURNS TABLE(negocio_id uuid, numero integer, titulo text, cliente text, assigned_to uuid, pessoa_id uuid, perfil_comercial boolean, comercial_inativo boolean,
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
  -- 20270138820000: perfil «comercial» só com a conta ativa (anew_users não apagada nem 'inactive'); quem foi desativado em
  -- Utilizadores (rpc_delete_user não mexe nas associações) fica comercial_inativo: continua com a comissão do que fechou
  perfil AS MATERIALIZED (
    SELECT m.user_id, bool_or(u.deleted_at IS NULL AND u.status IS DISTINCT FROM 'inactive') AS ativo
      FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
      JOIN public.anew_users u ON u.id = m.user_id
     WHERE m.organization_id = p_org AND m.status = 'active' AND m.role_is_client IS NOT TRUE
       AND r.code = 'comercial' AND r.deleted_at IS NULL
     GROUP BY m.user_id)
  SELECT n.id, n.numero, n.titulo, e.display_name, n.assigned_to, pc.pessoa_id, coalesce(pf.ativo, false), coalesce(NOT pf.ativo, false),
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

REVOKE ALL ON FUNCTION public.cg_comissoes_negocios(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ---- 3. cg_comissoes_periodo (CREATE OR REPLACE)
CREATE OR REPLACE FUNCTION public.cg_comissoes_periodo(p_org uuid, p_de date, p_ate date, p_regra jsonb DEFAULT NULL)
RETURNS TABLE(mes date, pessoa_id uuid, negocio_id uuid, numero integer, regra_id uuid, excecao boolean, evento text,
              base_valor numeric, venda numeric, margem_eur numeric, margem_pct numeric, escalao jsonb, partes jsonb,
              comissao_total numeric, fracao_antes numeric, fracao_ate numeric, valor numeric, pendente text)
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  WITH ng AS MATERIALIZED (
    SELECT x.* FROM public.cg_comissoes_negocios(p_org) x
     WHERE x.valido AND (x.perfil_comercial OR x.comercial_inativo) AND x.pessoa_id IS NOT NULL),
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

-- ---- 4. cg_ler_comissoes (CREATE OR REPLACE; mantém os GRANTs)
CREATE OR REPLACE FUNCTION public.cg_ler_comissoes(p_org uuid, p_mes text)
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
         AND EXISTS (SELECT 1 FROM public.anew_users u WHERE u.id = pc.anew_user_id AND u.deleted_at IS NULL AND u.status IS DISTINCT FROM 'inactive' AND u.auth_user_id IS NOT NULL)
         AND EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
                      WHERE m.user_id = pc.anew_user_id AND m.organization_id = p_org AND m.status = 'active'
                        AND m.role_is_client IS NOT TRUE AND r.code = 'comercial' AND r.deleted_at IS NULL)
      UNION SELECT fech.pessoa_id FROM fech WHERE (fech.perfil_comercial OR fech.comercial_inativo) AND fech.pessoa_id IS NOT NULL
      UNION SELECT li.pessoa_id FROM li),
    com AS MATERIALIZED (
      SELECT c.pessoa_id, p.nome_completo AS nome, cu.anew_user_id,
             (EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
                       WHERE m.user_id = cu.anew_user_id AND m.organization_id = p_org AND m.status = 'active'
                         AND m.role_is_client IS NOT TRUE AND r.code = 'comercial' AND r.deleted_at IS NULL)
              AND NOT coalesce(ua.inativo, true)) AS perfil,
             coalesce(ua.inativo, true) AS inativo,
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
                            ORDER BY (x.estado = 'activa') DESC, x.ligada_em DESC NULLS LAST LIMIT 1) cu ON true
        LEFT JOIN LATERAL (SELECT NOT (u.deleted_at IS NULL AND u.status IS DISTINCT FROM 'inactive') AS inativo
                             FROM public.anew_users u WHERE u.id = cu.anew_user_id) ua ON true)
    SELECT jsonb_build_object(
      'mes', p_mes,
      'ver_valores', v_ret,
      'regra', CASE WHEN v_tem THEN jsonb_build_object(
                 'id', v_regra.id, 'em_vigor_desde', v_regra.em_vigor_desde, 'base', v_regra.base, 'margem', v_regra.margem,
                 'modo', v_regra.modo, 'vencimento', v_regra.vencimento, 'estorno', v_regra.estorno, 'escaloes', v_regra.escaloes,
                 'codigo_processamento_id', v_regra.codigo_processamento_id) END,
      'comerciais', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'pessoa_id', c.pessoa_id, 'nome', c.nome, 'anew_user_id', c.anew_user_id, 'perfil_comercial', c.perfil, 'inativo', c.inativo,
                 'excecao', c.excecao,
                 'fechados', coalesce((SELECT jsonb_agg(jsonb_build_object(
                                  'negocio_id', f.negocio_id, 'numero', f.numero, 'cliente', f.cliente, 'data_fecho', f.data_fecho,
                                  'venda', f.venda, 'margem_eur', round(f.venda - coalesce(f.custo, 0), 2),
                                  'margem_pct', CASE WHEN f.venda > 0 THEN round(100 * (f.venda - coalesce(f.custo, 0)) / f.venda, 2) END)
                                  ORDER BY f.data_fecho, f.numero)
                                 FROM fech f WHERE f.pessoa_id = c.pessoa_id AND (f.perfil_comercial OR f.comercial_inativo)), '[]'::jsonb),
                 'margem_gerada', coalesce((SELECT round(sum(f.venda - coalesce(f.custo, 0)), 2) FROM fech f
                                             WHERE f.pessoa_id = c.pessoa_id AND (f.perfil_comercial OR f.comercial_inativo)), 0),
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
               ORDER BY c.inativo, c.perfil DESC, c.nome)
          FROM com c), '[]'::jsonb),
      'totais', jsonb_build_object(
        'margem_gerada', coalesce((SELECT round(sum(f.venda - coalesce(f.custo, 0)), 2) FROM fech f
                                    WHERE (f.perfil_comercial OR f.comercial_inativo) AND f.pessoa_id IS NOT NULL), 0),
        'comissao', public.cg_comissoes_total_visivel((SELECT array_agg(c.calculada) FROM com c), v_ret)),
      'pendentes', jsonb_build_object(
        'sem_data_fecho', (SELECT count(DISTINCT li.negocio_id) FROM li WHERE li.pendente = 'sem_data_fecho'),
        'sem_margem_real', (SELECT count(DISTINCT li.negocio_id) FROM li WHERE li.pendente = 'sem_margem_real'),
        'sem_regra', (SELECT count(DISTINCT li.negocio_id) FROM li WHERE li.pendente = 'sem_regra')),
      'sem_comercial', coalesce((SELECT jsonb_agg(f.numero ORDER BY f.numero) FROM fech f
                                  WHERE NOT (f.perfil_comercial OR f.comercial_inativo) OR f.pessoa_id IS NULL), '[]'::jsonb))
  );
END;
$$;

DO $conferir$
BEGIN
  IF has_function_privilege('authenticated', 'public.cg_comissoes_negocios(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_comissoes_negocios(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.cg_comissoes_negocios(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C1: cg_comissoes_negocios executável.';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_comissoes(uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_ler_comissoes(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.cg_comissao_regras_ler(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_comissao_regras_ler(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C2: direitos das RPCs mudaram.';
  END IF;
END;
$conferir$;

NOTIFY pgrst, 'reload schema';

COMMIT;
