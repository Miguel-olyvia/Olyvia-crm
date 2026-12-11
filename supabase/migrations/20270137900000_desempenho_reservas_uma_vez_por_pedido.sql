-- ============================================================
-- 20270137900000 · desempenho: as reservas por armazém uma vez por pedido de leitura (11/12/2026)
--
-- Medido no testarh (Mudelar, como o Rúben): neg_ler_encomendas_varias (as encomendas dos negócios) leva em média 0,9 s e chega
-- a 5,9 s. Para cada contrato (até 20) chama rpc_get_client_order_document, que chama
-- fn_client_order_line_reservations_wh(org, produtos do contrato). Essa função faz SEMPRE a conta FIFO da organização inteira
-- (1 224 linhas, 0,1 a 0,2 s) e só no fim deixa passar os produtos pedidos. Ou seja: a mesma conta, 20 vezes no mesmo pedido.
--
-- O que muda: a função passa a lembrar a conta inteira (sem filtro) durante o pedido em que foi feita e só filtra os produtos.
-- A conta continua a ser a de antes: a função de antes fica com o nome ..._base e é ela que responde da primeira vez.
-- Só lembra quando é seguro:
--   - a transação ainda não escreveu nada (txid_current_if_assigned() IS NULL). Uma função que dá baixa de stock ou pede
--     o que falta e depois volta a ler faz sempre a conta de novo;
--   - no mesmo comando (statement_timestamp), para a mesma pessoa e organização. O pedido seguinte faz a conta de novo.
-- A ordem das linhas é a de antes (a da conta).
--
-- Conferido ao aplicar: para todos os contratos da organização com mais linhas, o resultado da função nova (com e sem
-- produtos, chamada duas vezes no mesmo comando) é igual ao da _base, linha a linha e pela mesma ordem.
--
-- Reversão (só como migration nova):
--   DROP FUNCTION public.fn_client_order_line_reservations_wh(uuid, uuid[]);
--   ALTER FUNCTION public.fn_client_order_line_reservations_wh_base(uuid, uuid[]) RENAME TO fn_client_order_line_reservations_wh;
--   (a definição de antes está em copias.funcoes_2026_12_10, funcao like '%reservations_wh%').
-- ============================================================
SET lock_timeout = '5s';

DO $g$ BEGIN
  IF to_regprocedure('public.fn_client_order_line_reservations_wh_base(uuid,uuid[])') IS NOT NULL THEN
    RAISE EXCEPTION '20270137900000 já foi aplicada (existe fn_client_order_line_reservations_wh_base).';
  END IF;
  IF to_regprocedure('public.fn_client_order_line_reservations_wh(uuid,uuid[])') IS NULL THEN
    RAISE EXCEPTION 'Falta fn_client_order_line_reservations_wh(uuid,uuid[]): rever antes de aplicar 20270137900000.';
  END IF;
END $g$;

-- ---------------------------------------------------------------- 0. cópia da definição de antes
INSERT INTO copias.funcoes_2026_12_10 (funcao, definicao, copiada_em)
VALUES ('public.fn_client_order_line_reservations_wh(uuid,uuid[]) (antes de 20270137900000)',
        pg_get_functiondef('public.fn_client_order_line_reservations_wh(uuid,uuid[])'::regprocedure), now())
ON CONFLICT (funcao) DO NOTHING;

-- ---------------------------------------------------------------- 1. a conta de antes, com outro nome
ALTER FUNCTION public.fn_client_order_line_reservations_wh(uuid, uuid[]) RENAME TO fn_client_order_line_reservations_wh_base;
COMMENT ON FUNCTION public.fn_client_order_line_reservations_wh_base(uuid, uuid[]) IS
  'A conta das reservas por armazém (FIFO da organização). Chama-se por fn_client_order_line_reservations_wh, que a lembra no pedido de leitura (20270137900000).';

-- ---------------------------------------------------------------- 2. a mesma conta, lembrada no pedido
CREATE FUNCTION public.fn_client_order_line_reservations_wh(p_organization_id uuid, p_product_ids uuid[] DEFAULT NULL::uuid[])
RETURNS TABLE(contract_id uuid, quote_line_id uuid, component_index integer, product_id uuid, seq bigint, is_served boolean,
  is_sold boolean, qty_needed numeric, qty_served numeric, qty_ordered numeric, qty_received numeric, qty_reserved numeric,
  qty_missing numeric, warehouse_id uuid, warehouse_alloc jsonb, ec_warehouse_id uuid, ec_plan text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_marca text; k_marca text; k_valor text; v jsonb;
BEGIN
  -- numa transação que já escreveu, ou sem organização: a conta de antes, sempre
  IF p_organization_id IS NULL OR txid_current_if_assigned() IS NOT NULL THEN
    RETURN QUERY SELECT * FROM public.fn_client_order_line_reservations_wh_base(p_organization_id, p_product_ids);
    RETURN;
  END IF;
  v_marca := statement_timestamp()::text || '|' || coalesce(auth.uid()::text, '-');
  k_marca := 'olyvia.rsv_m_' || replace(p_organization_id::text, '-', '');
  k_valor := 'olyvia.rsv_v_' || replace(p_organization_id::text, '-', '');
  IF current_setting(k_marca, true) IS DISTINCT FROM v_marca THEN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.o), '[]'::jsonb) INTO v
    FROM (SELECT b.*, row_number() OVER () AS o FROM public.fn_client_order_line_reservations_wh_base(p_organization_id, NULL) b) x;
    PERFORM set_config(k_valor, v::text, true);
    PERFORM set_config(k_marca, v_marca, true);
  ELSE
    v := current_setting(k_valor)::jsonb;
  END IF;
  RETURN QUERY
    SELECT r.contract_id, r.quote_line_id, r.component_index, r.product_id, r.seq, r.is_served, r.is_sold, r.qty_needed,
      r.qty_served, r.qty_ordered, r.qty_received, r.qty_reserved, r.qty_missing, r.warehouse_id, r.warehouse_alloc,
      r.ec_warehouse_id, r.ec_plan
    FROM jsonb_to_recordset(v) AS r(contract_id uuid, quote_line_id uuid, component_index integer, product_id uuid, seq bigint,
      is_served boolean, is_sold boolean, qty_needed numeric, qty_served numeric, qty_ordered numeric, qty_received numeric,
      qty_reserved numeric, qty_missing numeric, warehouse_id uuid, warehouse_alloc jsonb, ec_warehouse_id uuid, ec_plan text, o bigint)
    WHERE p_product_ids IS NULL OR r.product_id = ANY (p_product_ids)
    ORDER BY r.o;
END $f$;
COMMENT ON FUNCTION public.fn_client_order_line_reservations_wh(uuid, uuid[]) IS
  'As reservas por armazém (fn_client_order_line_reservations_wh_base), lembradas no mesmo comando de leitura para a mesma pessoa e organização; filtra os produtos. 20270137900000.';

-- os mesmos acessos que a de antes
REVOKE ALL ON FUNCTION public.fn_client_order_line_reservations_wh(uuid, uuid[]) FROM PUBLIC, anon, authenticated, service_role;
DO $a$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_function_privilege(r, 'public.fn_client_order_line_reservations_wh_base(uuid,uuid[])', 'EXECUTE') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_client_order_line_reservations_wh(uuid, uuid[]) TO %I', r);
    END IF;
  END LOOP;
END $a$;

-- ---------------------------------------------------------------- 3. conferir: a nova dá o mesmo que a _base
-- (dentro desta migration a transação já escreveu, por isso a nova faz sempre a conta: aqui confere-se o filtro. A memória
-- confere-se a seguir, num pedido só de leitura, com a mesma função: SELECT ... FROM pg_temp.fn_rsv_diferencas.)
CREATE FUNCTION pg_temp.fn_rsv_diferencas(p_org uuid, p_prods uuid[]) RETURNS TABLE(lado text, i bigint) LANGUAGE sql AS $d$
  WITH n AS (SELECT row_number() OVER () AS i, x.* FROM public.fn_client_order_line_reservations_wh(p_org, p_prods) x),
       b AS (SELECT row_number() OVER () AS i, x.* FROM public.fn_client_order_line_reservations_wh_base(p_org, p_prods) x)
  SELECT 'nova', i FROM (SELECT * FROM n EXCEPT ALL SELECT * FROM b) d
  UNION ALL SELECT 'antes', i FROM (SELECT * FROM b EXCEPT ALL SELECT * FROM n) d
$d$;
DO $c$
DECLARE
  o record; c record; v_n int := 0; v_dif int;
BEGIN
  FOR o IN SELECT DISTINCT cc.organization_id AS id FROM client_contracts cc WHERE cc.deleted_at IS NULL AND cc.status IN ('signed', 'assinado') LOOP
    -- sem filtro, duas vezes no mesmo comando (a segunda vem da memória)
    FOR c IN SELECT 1 AS k UNION ALL SELECT 2 LOOP
      SELECT count(*) INTO v_dif FROM pg_temp.fn_rsv_diferencas(o.id, NULL);
      IF v_dif > 0 THEN RAISE EXCEPTION 'CONFERIR: % linhas diferentes (org %, sem filtro, vez %)', v_dif, o.id, c.k; END IF;
    END LOOP;
    -- com os produtos de cada contrato
    FOR c IN SELECT DISTINCT l.contract_id AS id, array_agg(DISTINCT l.product_id) AS prods
             FROM public.fn_client_order_line_reservations_wh_base(o.id, NULL) l GROUP BY l.contract_id LOOP
      SELECT count(*) INTO v_dif FROM pg_temp.fn_rsv_diferencas(o.id, c.prods);
      IF v_dif > 0 THEN RAISE EXCEPTION 'CONFERIR: % linhas diferentes (org %, contrato %)', v_dif, o.id, c.id; END IF;
      v_n := v_n + 1;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'fn_client_order_line_reservations_wh: % contratos iguais à conta de antes', v_n;
END $c$;
