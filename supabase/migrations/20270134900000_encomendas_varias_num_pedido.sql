-- ============================================================
-- 20270134900000 encomendas_varias_num_pedido
-- ============================================================
-- 04/12/2026 (Rúben: «sinto que a plataforma está lenta»; «Sim, faz»).
--
-- Abrir /negocios lia a encomenda de cliente de cada contrato com dois pedidos (rpc_get_client_order_document e
-- neg_ler_encomendas_fornecedor): 74 pedidos na Mudelar, um a um. Medido na base (4/12, uma encomenda de 10 linhas): as permissões
-- levam cerca de 45 ms, o documento 100 a 370 ms, as encomendas a fornecedor 40 ms; o resto do tempo de cada pedido (200 a 300 ms
-- vistos da app) é o próprio pedido.
--
-- O que muda: neg_ler_encomendas_varias(p_org, p_contratos) lê vários contratos num pedido só, chamando as MESMAS duas funções para
-- cada um (as regras de quem vê não mudam: corre com os direitos de quem chama, SECURITY INVOKER, e cada função confere como antes).
-- Devolve { contrato: { doc, pos } } e, para um contrato que a função recusa, { contrato: { erro } }: um não impede os outros.
-- No máximo 20 contratos por pedido (a app manda 6, para ficar longe do limite de 8 segundos).
--
-- A app usa-a quando existe; sem ela, um pedido por contrato como antes.
--
-- Reversão (só como migration nova): DROP FUNCTION public.neg_ler_encomendas_varias(uuid, uuid[]);
-- ============================================================
SET lock_timeout = '5s';

DO $g$ BEGIN
  IF to_regprocedure('public.rpc_get_client_order_document(uuid)') IS NULL OR to_regprocedure('public.neg_ler_encomendas_fornecedor(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Faltam rpc_get_client_order_document(uuid) ou neg_ler_encomendas_fornecedor(uuid,uuid): rever antes de aplicar 20270134900000.';
  END IF;
END $g$;

CREATE OR REPLACE FUNCTION public.neg_ler_encomendas_varias(p_org uuid, p_contratos uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  c uuid; v_out jsonb := '{}'::jsonb; v_doc jsonb; v_pos jsonb; v_erro text;
BEGIN
  IF p_org IS NULL OR p_contratos IS NULL THEN RETURN v_out; END IF;
  IF cardinality(p_contratos) > 20 THEN
    RAISE EXCEPTION 'No máximo 20 contratos por pedido.' USING ERRCODE = '22023';
  END IF;
  FOREACH c IN ARRAY p_contratos LOOP
    CONTINUE WHEN c IS NULL OR v_out ? c::text;
    BEGIN
      v_doc := public.rpc_get_client_order_document(c);
      v_pos := public.neg_ler_encomendas_fornecedor(p_org, c);
      v_out := v_out || jsonb_build_object(c::text, jsonb_build_object('doc', v_doc, 'pos', coalesce(v_pos, '[]'::jsonb)));
    EXCEPTION WHEN OTHERS THEN
      -- a recusa ou o erro deste contrato (sem permissão, contrato apagado); o tempo esgotado não se apanha aqui e corta o pedido
      GET STACKED DIAGNOSTICS v_erro = MESSAGE_TEXT;
      v_out := v_out || jsonb_build_object(c::text, jsonb_build_object('erro', v_erro));
    END;
  END LOOP;
  RETURN v_out;
END $f$;
COMMENT ON FUNCTION public.neg_ler_encomendas_varias(uuid, uuid[]) IS 'Vários contratos num pedido: { contrato: { doc: rpc_get_client_order_document, pos: neg_ler_encomendas_fornecedor } } ou { contrato: { erro } }. No máximo 20. 20270134900000.';
REVOKE ALL ON FUNCTION public.neg_ler_encomendas_varias(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_ler_encomendas_varias(uuid, uuid[]) TO authenticated, service_role;

-- ---------------------------------------------------------------- conferir
DO $c$ BEGIN
  IF has_function_privilege('anon', 'public.neg_ler_encomendas_varias(uuid,uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: neg_ler_encomendas_varias ficou aberta a anon';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.neg_ler_encomendas_varias(uuid,uuid[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: authenticated sem EXECUTE em neg_ler_encomendas_varias';
  END IF;
  IF public.neg_ler_encomendas_varias(NULL, ARRAY[gen_random_uuid()]) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'CONFERIR: sem organização devia responder {}';
  END IF;
  RAISE NOTICE 'neg_ler_encomendas_varias pronta.';
END $c$;
