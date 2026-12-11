-- ============================================================
-- 20270138000000 · desempenho: as reservas lembradas por produto (11/12/2026)
--
-- 20270137900000 passou a fazer a conta das reservas por armazém uma vez por pedido. Mas guardava a conta inteira num só valor
-- (637 KB na Mudelar) e cada contrato voltava a ler esse valor todo para ficar com os seus produtos. Medido no testarh
-- (neg_ler_encomendas_varias, 20 contratos, como o Rúben): a conta leva 148 ms uma vez, e ler a memória 20 vezes leva 333 ms.
--
-- O que muda: a memória guarda-se por produto (um valor por produto, com as linhas desse produto). Cada contrato lê só os seus.
-- A conta é a mesma (fn_client_order_line_reservations_wh_base), com as mesmas regras de segurança:
--   - só lembra se a transação ainda não escreveu nada (txid_current_if_assigned() IS NULL);
--   - só no mesmo comando (statement_timestamp), para a mesma pessoa e organização. Cada valor leva a marca do comando:
--     um valor de um comando anterior não conta (a conta faz-se de novo).
-- Sem produtos (p_product_ids nulo), faz a conta de antes, sem memória (quem pede tudo pede uma vez).
-- A ordem das linhas é a da conta.
--
-- Conferido ao aplicar: com os produtos de cada contrato, igual à _base, linha a linha e pela mesma ordem. A memória confere-se
-- a seguir, num pedido só de leitura (pg_temp.fn_rsv_diferencas, no fim deste ficheiro).
--
-- Reversão (só como migration nova): voltar a pôr a definição de 20270137900000 (está em copias.funcoes_2026_12_10).
-- ============================================================
SET lock_timeout = '5s';

DO $g$ BEGIN
  IF to_regprocedure('public.fn_client_order_line_reservations_wh_base(uuid,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'Falta fn_client_order_line_reservations_wh_base: aplicar primeiro 20270137900000.';
  END IF;
END $g$;

-- ---------------------------------------------------------------- 0. cópia da definição de antes
INSERT INTO copias.funcoes_2026_12_10 (funcao, definicao, copiada_em)
VALUES ('public.fn_client_order_line_reservations_wh(uuid,uuid[]) (antes de 20270138000000)',
        pg_get_functiondef('public.fn_client_order_line_reservations_wh(uuid,uuid[])'::regprocedure), now())
ON CONFLICT (funcao) DO NOTHING;

-- ---------------------------------------------------------------- 1. a mesma conta, lembrada por produto
CREATE OR REPLACE FUNCTION public.fn_client_order_line_reservations_wh(p_organization_id uuid, p_product_ids uuid[] DEFAULT NULL::uuid[])
RETURNS TABLE(contract_id uuid, quote_line_id uuid, component_index integer, product_id uuid, seq bigint, is_served boolean,
  is_sold boolean, qty_needed numeric, qty_served numeric, qty_ordered numeric, qty_received numeric, qty_reserved numeric,
  qty_missing numeric, warehouse_id uuid, warehouse_alloc jsonb, ec_warehouse_id uuid, ec_plan text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_marca text; k_marca text; k_prod text;
BEGIN
  -- numa transação que já escreveu, sem organização ou sem produtos: a conta de antes, sempre
  IF p_organization_id IS NULL OR p_product_ids IS NULL OR txid_current_if_assigned() IS NOT NULL THEN
    RETURN QUERY SELECT * FROM public.fn_client_order_line_reservations_wh_base(p_organization_id, p_product_ids);
    RETURN;
  END IF;
  v_marca := statement_timestamp()::text || '|' || coalesce(auth.uid()::text, '-') || '#';
  k_marca := 'olyvia.rsv_m_' || replace(p_organization_id::text, '-', '');
  k_prod := 'olyvia.rsv_p_' || replace(p_organization_id::text, '-', '') || '_';
  IF current_setting(k_marca, true) IS DISTINCT FROM v_marca THEN
    -- a conta inteira, uma vez neste comando: um valor por produto, com a marca do comando à frente
    PERFORM set_config(k_prod || replace(g.product_id::text, '-', ''), v_marca || g.v::text, true)
    FROM (SELECT x.product_id, jsonb_agg(to_jsonb(x) ORDER BY x.o) AS v
          FROM (SELECT b.*, row_number() OVER () AS o FROM public.fn_client_order_line_reservations_wh_base(p_organization_id, NULL) b) x
          WHERE x.product_id IS NOT NULL
          GROUP BY x.product_id) g;
    PERFORM set_config(k_marca, v_marca, true);
  END IF;
  RETURN QUERY
    SELECT r.contract_id, r.quote_line_id, r.component_index, r.product_id, r.seq, r.is_served, r.is_sold, r.qty_needed,
      r.qty_served, r.qty_ordered, r.qty_received, r.qty_reserved, r.qty_missing, r.warehouse_id, r.warehouse_alloc,
      r.ec_warehouse_id, r.ec_plan
    FROM (SELECT DISTINCT u.pid FROM unnest(p_product_ids) AS u(pid) WHERE u.pid IS NOT NULL) p
    CROSS JOIN LATERAL (SELECT current_setting(k_prod || replace(p.pid::text, '-', ''), true) AS t) s
    CROSS JOIN LATERAL jsonb_to_recordset(
      CASE WHEN left(s.t, length(v_marca)) = v_marca THEN substr(s.t, length(v_marca) + 1)::jsonb ELSE '[]'::jsonb END
    ) AS r(contract_id uuid, quote_line_id uuid, component_index integer, product_id uuid, seq bigint,
      is_served boolean, is_sold boolean, qty_needed numeric, qty_served numeric, qty_ordered numeric, qty_received numeric,
      qty_reserved numeric, qty_missing numeric, warehouse_id uuid, warehouse_alloc jsonb, ec_warehouse_id uuid, ec_plan text, o bigint)
    ORDER BY r.o;
END $f$;
COMMENT ON FUNCTION public.fn_client_order_line_reservations_wh(uuid, uuid[]) IS
  'As reservas por armazém (fn_client_order_line_reservations_wh_base), lembradas por produto no mesmo comando de leitura para a mesma pessoa e organização. 20270137900000, 20270138000000.';

-- ---------------------------------------------------------------- 2. conferir: com os produtos de cada contrato, igual à _base
-- (aqui a transação já escreveu, por isso a nova faz sempre a conta. A memória confere-se depois, num pedido só de leitura:
--  SELECT * FROM pg_temp.fn_rsv_conferir();  -- tem de devolver 0 diferenças)
CREATE FUNCTION pg_temp.fn_rsv_diferencas(p_org uuid, p_prods uuid[]) RETURNS TABLE(lado text, i bigint) LANGUAGE sql AS $d$
  WITH n AS (SELECT row_number() OVER () AS i, x.* FROM public.fn_client_order_line_reservations_wh(p_org, p_prods) x),
       b AS (SELECT row_number() OVER () AS i, x.* FROM public.fn_client_order_line_reservations_wh_base(p_org, p_prods) x)
  SELECT 'nova', i FROM (SELECT * FROM n EXCEPT ALL SELECT * FROM b) d
  UNION ALL SELECT 'antes', i FROM (SELECT * FROM b EXCEPT ALL SELECT * FROM n) d
$d$;
DO $c$
DECLARE o record; c record; v_n int := 0; v_dif int;
BEGIN
  FOR o IN SELECT DISTINCT cc.organization_id AS id FROM client_contracts cc WHERE cc.deleted_at IS NULL AND cc.status IN ('signed', 'assinado') LOOP
    FOR c IN SELECT l.contract_id AS id, array_agg(DISTINCT l.product_id) AS prods
             FROM public.fn_client_order_line_reservations_wh_base(o.id, NULL) l GROUP BY l.contract_id LOOP
      SELECT count(*) INTO v_dif FROM pg_temp.fn_rsv_diferencas(o.id, c.prods);
      IF v_dif > 0 THEN RAISE EXCEPTION 'CONFERIR: % linhas diferentes (org %, contrato %)', v_dif, o.id, c.id; END IF;
      v_n := v_n + 1;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'fn_client_order_line_reservations_wh: % contratos iguais à conta de antes', v_n;
END $c$;
