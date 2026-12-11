-- ============================================================
-- 20270138400000 desempenho: ler os negócios e as obras por partes (primeiro os ativos)
-- ============================================================
-- 11/12/2026 (Rúben: «mais de 10 s a carregar as Operações, e ao entrar no Hoje mais 5 s. Não pode.»).
--
-- Das 563 obras do testarh, 413 estão concluídas (410 são o histórico do Infraspeak). A página dos negócios (Hoje, Operações, Negócios)
-- lia sempre todas, e os negócios delas, antes de mostrar alguma coisa. Agora lê primeiro os ativos (fica pronta) e as concluídas a
-- seguir, por trás, só para juntar.
--
-- O que muda (funções NOVAS; as antigas ficam iguais):
--   1. neg_ler_negocios_parte(p_org, p_concluidas): a leitura de neg_ler_negocios (as mesmas permissões, o mesmo âmbito, a leitura
--      reduzida do técnico), feita por troca de texto sobre a definição VIVA. Muda só:
--        - p_concluidas = false: só os negócios sem obra concluída; true: só os com obra concluída; null: todos.
--   2. obra_ler_negocios_parte(p_org, p_desde, p_concluidas): a leitura de obra_ler_negocios_desde ({agora, obras}), com o mesmo corte
--      pelo estado da obra (ops_obra.estado = 'concluida').
-- Os dois cortes usam a mesma regra (a obra do negócio está concluída), por isso cada negócio e a sua obra caem na mesma parte.
-- Permissões: SECURITY DEFINER e search_path iguais aos das funções de origem; EXECUTE só para authenticated e service_role.
--
-- Reversão (só como migration nova): DROP FUNCTION public.neg_ler_negocios_parte(uuid, boolean);
-- DROP FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean). O ecrã volta sozinho à leitura de tudo.
-- ============================================================
SET lock_timeout = '5s';

-- ---------------------------------------------------------------- uma substituição exata (o texto antigo tem de aparecer n vezes)
CREATE OR REPLACE FUNCTION pg_temp.trocar(p_def text, p_antes text, p_depois text, p_vezes int, p_onde text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF (length(p_def) - length(replace(p_def, p_antes, ''))) / greatest(length(p_antes), 1) <> p_vezes THEN
    RAISE EXCEPTION 'Troca %: o texto antigo não aparece exatamente % vez(es) na definição viva; a função mudou. Rever antes de aplicar 20270138400000.', p_onde, p_vezes;
  END IF;
  RETURN replace(p_def, p_antes, p_depois);
END $f$;

-- ---------------------------------------------------------------- 1. neg_ler_negocios_parte
DO $m$
DECLARE
  d text := replace(pg_get_functiondef('public.neg_ler_negocios(uuid)'::regprocedure), chr(13) || chr(10), chr(10));
  v_where text := 'WHERE n.organization_id = p_org AND n.deleted_at IS NULL AND n.numero IS NOT NULL';
  v_filtro text := ' AND (p_concluidas IS NULL OR EXISTS (SELECT 1 FROM public.ops_obra oc WHERE oc.negocio_id = n.id AND oc.estado = ''concluida'') = p_concluidas) /* 20270138400000 */';
BEGIN
  d := pg_temp.trocar(d, 'FUNCTION public.neg_ler_negocios(p_org uuid)',
                         'FUNCTION public.neg_ler_negocios_parte(p_org uuid, p_concluidas boolean)', 1, 'nome dos negócios');
  -- as duas leituras (a reduzida do técnico e a completa)
  d := pg_temp.trocar(d, v_where, v_where || v_filtro, 2, 'filtro dos negócios');
  EXECUTE d;
END $m$;

-- ---------------------------------------------------------------- 2. obra_ler_negocios_parte
DO $m$
DECLARE
  d text := replace(pg_get_functiondef('public.obra_ler_negocios_desde(uuid,timestamp with time zone)'::regprocedure), chr(13) || chr(10), chr(10));
  v_desde text := 'AND (p_desde IS NULL OR o.atualizada_em >= p_desde) /* 20270125500000 */';
  v_filtro text := ' AND (p_concluidas IS NULL OR (o.estado IS NOT DISTINCT FROM ''concluida'') = p_concluidas) /* 20270138400000 */';
BEGIN
  d := pg_temp.trocar(d, 'FUNCTION public.obra_ler_negocios_desde(p_org uuid, p_desde timestamp with time zone)',
                         'FUNCTION public.obra_ler_negocios_parte(p_org uuid, p_desde timestamp with time zone, p_concluidas boolean)', 1, 'nome das obras');
  d := pg_temp.trocar(d, v_desde, v_desde || v_filtro, 2, 'filtro das obras');
  EXECUTE d;
END $m$;

COMMENT ON FUNCTION public.neg_ler_negocios_parte(uuid, boolean) IS 'Negócio da Emylia: neg_ler_negocios por partes: p_concluidas false, só os negócios sem obra concluída; true, só os com obra concluída; null, todos. 20270138400000.';
COMMENT ON FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean) IS 'Negócio da Emylia: obra_ler_negocios_desde por partes ({agora, obras}): p_concluidas false, só as obras não concluídas; true, só as concluídas; null, todas. 20270138400000.';
REVOKE ALL ON FUNCTION public.neg_ler_negocios_parte(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_ler_negocios_parte(uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------- conferir
DO $c$
DECLARE
  a text := pg_get_functiondef('public.neg_ler_negocios_parte(uuid,boolean)'::regprocedure);
  b text := pg_get_functiondef('public.obra_ler_negocios_parte(uuid,timestamp with time zone,boolean)'::regprocedure);
BEGIN
  IF (length(a) - length(replace(a, '20270138400000', ''))) / length('20270138400000') <> 2 THEN
    RAISE EXCEPTION 'CONFERIR: neg_ler_negocios_parte sem os dois filtros de 20270138400000';
  END IF;
  IF (length(b) - length(replace(b, '20270138400000', ''))) / length('20270138400000') <> 2 THEN
    RAISE EXCEPTION 'CONFERIR: obra_ler_negocios_parte sem os dois filtros de 20270138400000';
  END IF;
  IF position('SECURITY DEFINER' IN a) = 0 OR position('SECURITY DEFINER' IN b) = 0 THEN
    RAISE EXCEPTION 'CONFERIR: as funções novas perderam o SECURITY DEFINER';
  END IF;
END $c$;
