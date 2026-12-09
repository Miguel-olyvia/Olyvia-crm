-- 20270136800000 — Operações à parte nas obras importadas (9/12/2026)
--
-- Rúben (9/12): «tratar o módulo de operações como um módulo à parte que não depende de tudo o que vem antes». Uma obra vendida fora
-- da Olyvia (Importar obra: neg_importar_venda_fechada) entra direta na gestão da obra: o plano aprova-se, a obra arranca e o auto
-- envia-se sem esperar pelo pagamento, pelas medidas retificadas, pelo contrato nem pela encomenda de cliente. A fatura e os
-- pagamentos continuam no Financeiro, mas não seguram nada.
--
--   1. negocios.ops_independente (boolean, false): só o servidor o põe (gatilho: o papel authenticated não o muda à mão).
--   2. fn_neg_fase_minima: 5 (Obra) com ops_independente. Daí fn_neg_medidas_e_plano_abertos (= fase mínima >= 5) abre o plano e as
--      medidas, e as leituras (neg_ler_negocios) dão a fase Obra.
--   3. fn_neg_falta_para_arrancar: com ops_independente, só o plano aprovado e gravado segura o arranque.
--   4. neg_ler_negocios devolve ops_independente no negócio (o ecrã: Negocio.opsIndependente, faltaParaArrancar, parcelas).
--   5. As obras já importadas (orçamento aceite e a linha da importação no histórico, ou contrato «IMPORTADO ·») ficam marcadas.
-- neg_importar_venda_fechada (20270136700000) marca as novas.

-- 1. a coluna e quem a pode mudar
ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS ops_independente boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.negocios.ops_independente IS
  'Obra importada (vendida fora da Olyvia): as Operações não esperam pelo Financeiro, pelas medidas, pelo contrato nem pela encomenda de cliente. Só o servidor o põe (neg_importar_venda_fechada).';

CREATE OR REPLACE FUNCTION public.fn_negocios_ops_independente_so_servidor()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- dentro das funções SECURITY DEFINER o current_user é o dono (postgres); só o PostgREST direto chega como authenticated/anon
  IF current_user IN ('authenticated', 'anon')
     AND NEW.ops_independente IS DISTINCT FROM (CASE WHEN TG_OP = 'INSERT' THEN false ELSE OLD.ops_independente END) THEN
    RAISE EXCEPTION 'As Operações à parte só as dá a importação da obra.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fn_negocios_ops_independente_so_servidor() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_negocios_23_ops_independente ON public.negocios;
CREATE TRIGGER trg_negocios_23_ops_independente
  BEFORE INSERT OR UPDATE OF ops_independente ON public.negocios
  FOR EACH ROW EXECUTE FUNCTION public.fn_negocios_ops_independente_so_servidor();

-- 2. a fase mínima (a de 20270116000000, com a obra importada à frente)
CREATE OR REPLACE FUNCTION public.fn_neg_fase_minima(p_negocio uuid)
 RETURNS smallint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- 20270116000000 (Rúben, 12/11: «a validação das medidas e do plano da obra só vêm depois do Financeiro»): a proposta aceite já é
  -- Financeiro (4); o pagamento validado da 1.ª prestação já é Obra (5), sem contrato (assina-se lá, depois das medidas e do plano);
  -- a encomenda emitida também (5). É a regra de 20270112300000 (9/11), que a 20270112700000 e a 20270112800000 tinham mudado.
  -- 20270136800000 (9/12): a obra importada (ops_independente) é Obra (5): as Operações não dependem do que vem antes.
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM negocios n WHERE n.id = p_negocio AND n.ops_independente) THEN 5
    WHEN EXISTS (SELECT 1 FROM client_contracts c WHERE c.id = public.fn_neg_contrato_ec(p_negocio) AND c.ec_emitida_em IS NOT NULL) THEN 5
    WHEN EXISTS (SELECT 1 FROM quotes q
                 JOIN quote_prestacoes p ON p.quote_id = q.id
                 JOIN faturas f ON f.quote_prestacao_id = p.id AND f.estado <> 'anulada'
                 JOIN pagamentos pg ON pg.fatura_id = f.id AND pg.validado_em IS NOT NULL
                 WHERE q.negocio_id = p_negocio AND q.fluxo_emylia AND q.adenda_id IS NULL AND q.deleted_at IS NULL AND q.estado = 'aceite'
                   AND p.ordem = (SELECT min(p2.ordem) FROM quote_prestacoes p2 WHERE p2.quote_id = q.id)) THEN 5
    WHEN public.fn_neg_contrato_ec(p_negocio) IS NOT NULL
      OR EXISTS (SELECT 1 FROM quotes q WHERE q.negocio_id = p_negocio AND q.fluxo_emylia AND q.adenda_id IS NULL
                 AND q.deleted_at IS NULL AND q.estado = 'aceite') THEN 4
    ELSE 0
  END::smallint
$function$;
REVOKE ALL ON FUNCTION public.fn_neg_fase_minima(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_neg_fase_minima(uuid) TO service_role;

-- 3. o que falta para arrancar (a de 20270126270000, com a obra importada à frente)
CREATE OR REPLACE FUNCTION public.fn_neg_falta_para_arrancar(p_negocio uuid, p_plano_gravado text)
 RETURNS text[]
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  -- 20270123030000: a 1.ª prestação do orçamento principal paga (fatura paga ou com o pagamento validado), a fase mínima Obra (5) e o
  -- plano aprovado já gravado. Só nos negócios da Emylia.
  -- 20270126270000: e, com o pagamento, a encomenda de cliente do contrato principal emitida (fn_neg_contrato_ec: o contrato assinado ou,
  --   na venda direta, o contrato de suporte). A das adendas (emitida com o pagamento de cada adenda) não segura o arranque.
  -- 20270136800000 (9/12): na obra importada (ops_independente) só o plano aprovado e gravado.
  WITH pago AS (
    SELECT EXISTS (
      SELECT 1 FROM quotes q
      JOIN quote_prestacoes p ON p.quote_id = q.id
      JOIN faturas f ON f.quote_prestacao_id = p.id AND f.estado <> 'anulada'
      WHERE q.negocio_id = p_negocio AND q.fluxo_emylia AND q.adenda_id IS NULL AND q.deleted_at IS NULL AND q.estado = 'aceite'
        AND p.ordem = (SELECT min(p2.ordem) FROM quote_prestacoes p2 WHERE p2.quote_id = q.id)
        AND (f.estado = 'paga' OR EXISTS (SELECT 1 FROM pagamentos pg WHERE pg.fatura_id = f.id AND pg.validado_em IS NOT NULL))) AS ok
  ), plano AS (
    SELECT CASE WHEN coalesce(p_plano_gravado, '') NOT IN ('aprovado', 'em curso', 'concluída')
                THEN 'aprovar o plano da obra (e gravá-lo) antes de a arrancar' END AS falta
  )
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM negocios n WHERE n.id = p_negocio AND coalesce(n.fluxo_emylia, false)) THEN '{}'::text[]
    WHEN EXISTS (SELECT 1 FROM negocios n WHERE n.id = p_negocio AND n.ops_independente)
      THEN array_remove(ARRAY[(SELECT falta FROM plano)], NULL)
    ELSE array_remove(ARRAY[
      CASE WHEN NOT (SELECT ok FROM pago) THEN 'receber e validar o pagamento da 1.ª prestação' END,
      CASE WHEN (SELECT ok FROM pago) AND public.fn_neg_fase_minima(p_negocio) < 5 THEN 'o negócio passar à fase Obra' END,
      CASE WHEN (SELECT ok FROM pago) AND NOT EXISTS (SELECT 1 FROM client_contracts c
                                                      WHERE c.id = public.fn_neg_contrato_ec(p_negocio) AND c.ec_emitida_em IS NOT NULL)
           THEN 'a encomenda de cliente emitida (sai sozinha com as medidas aceites no local, o plano aprovado e o contrato assinado)' END,
      (SELECT falta FROM plano)
    ], NULL)
  END
$function$;
ALTER FUNCTION public.fn_neg_falta_para_arrancar(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_neg_falta_para_arrancar(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_neg_falta_para_arrancar(uuid, text) TO service_role;

-- 4. as leituras dos negócios devolvem ops_independente (junto de anulado_em, nas duas leituras: a completa e a só de obra)
DO $do$
DECLARE
  r record; v_def text; v_novo text; v_n int := 0;
  c_antes  constant text := '''anulado_em'', n.anulado_em,';
  c_depois constant text := '''anulado_em'', n.anulado_em, ''ops_independente'', coalesce(n.ops_independente, false),';
BEGIN
  FOR r IN SELECT p.oid FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
           WHERE s.nspname = 'public' AND p.proname = 'neg_ler_negocios' LOOP
    v_def := pg_get_functiondef(r.oid);
    IF position('ops_independente' IN v_def) > 0 THEN CONTINUE; END IF;
    IF position(c_antes IN v_def) = 0 THEN
      RAISE EXCEPTION 'neg_ler_negocios mudou: não tem «%».', c_antes;
    END IF;
    v_novo := replace(v_def, c_antes, c_depois);
    EXECUTE v_novo;
    v_n := v_n + 1;
  END LOOP;
  IF v_n = 0 AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname = 'neg_ler_negocios'
                               AND position('ops_independente' IN pg_get_functiondef(p.oid)) > 0) THEN
    RAISE EXCEPTION 'neg_ler_negocios não encontrada.';
  END IF;
END
$do$;

-- 5. as obras já importadas
UPDATE public.negocios n SET ops_independente = true, updated_at = now()
 WHERE NOT n.ops_independente AND n.deleted_at IS NULL AND coalesce(n.fluxo_emylia, false)
   AND EXISTS (SELECT 1 FROM quotes q
                WHERE q.negocio_id = n.id AND q.adenda_id IS NULL AND q.deleted_at IS NULL AND q.estado = 'aceite')
   -- o registo (entity_audit_log) só guarda a criação do orçamento: a marca da importação é a linha que o motor escreve no histórico
   -- (importarObra em src/emylia/motor.ts) ou a referência do contrato importado
   AND (EXISTS (SELECT 1 FROM negocio_historico h WHERE h.negocio_id = n.id
                  AND (h.texto LIKE 'Venda aceite fora da Olyvia%' OR h.texto LIKE 'Proposta aceite e contrato assinado fora da Olyvia%'))
        OR EXISTS (SELECT 1 FROM client_contracts c WHERE c.negocio_id = n.id AND c.deleted_at IS NULL
                     AND c.signature_reference LIKE 'IMPORTADO ·%'));
