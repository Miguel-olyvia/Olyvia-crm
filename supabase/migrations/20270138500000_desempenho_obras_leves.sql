-- ============================================================
-- 20270138500000 desempenho: as obras leves na lista dos negócios
-- ============================================================
-- 11/12/2026 (Rúben: «mais de 10 s a carregar as Operações»; foco total na otimização).
--
-- A página dos negócios (Hoje, Operações, Negócios) lê o estado de todas as obras ativas: 7,6 MB no testarh. Dois campos são quase metade
-- e a lista quase não os usa:
--   - aprendizagem (2,1 MB): os registos do plano gerado contra o validado. A lista e os agentes só usam o último «aprovado»
--     (aprendizagemMotor: o que o gestor corrigiu na última validação). Na leve vai só esse (0,5 MB).
--   - mudancasPlano (1,9 MB): as 40 alterações mais recentes ao plano (o resto já está em ops_obra_historico, 20270134600000). Os agentes
--     só contam os tipos. Na leve cada entrada vai sem o antes, o depois e o detalhe, e marcada com "_leve": true.
-- A obra leve vem marcada com "_leve": true. O painel do Estúdio que mostra tudo (O plano gerado e o validado) lê a obra inteira.
--
-- O que muda:
--   1. Cópias: copias.ops_obra_estado_20261211 (o estado_emylia de todas as obras) e copias.funcoes_20261211 (a definição de
--      obra_guardar_negocio e de obra_ler_negocios_parte antes desta migration).
--   2. fn_obra_leve(estado) e fn_obra_leve_se(leve, estado): a obra leve.
--   3. fn_obra_juntar_leve(nova, base): o que se grava de uma obra leve, junto POR CHAVE ao que a base tem (nunca por cima):
--        - aprendizagem: a da base, mais os registos novos (os que a base não tem: mesma hora «q» e mesmo motivo = o mesmo registo);
--        - mudancasPlano: as da base, mais as entradas novas; as marcadas "_leve" são cópias resumidas das da base e nunca se gravam;
--        - tira a marca "_leve" da obra. O resto da obra é o que chegou (como sempre).
--   4. obra_guardar_negocio: uma obra marcada "_leve" junta-se à da base (fn_obra_juntar_leve) logo depois de a ler, antes de tudo o resto.
--      Uma obra sem a marca grava-se exatamente como antes (o Estúdio, o servidor dos agentes, versões antigas do ecrã).
--   5. obra_ler_negocios_parte passa a aceitar p_leve (a obra leve) e p_numero (só a obra desse negócio). Os parâmetros novos têm valor
--      por omissão: quem a chama com três parâmetros (o ecrã de 20270138400000) recebe o mesmo que antes.
--
-- Reversão (só como migration nova): repor as duas funções a partir de copias.funcoes_20261211; DROP FUNCTION fn_obra_juntar_leve,
-- fn_obra_leve_se, fn_obra_leve. Uma obra gravada com a junção nunca perdeu nada: tem o da base e o novo.
-- ============================================================
SET lock_timeout = '5s';
SET statement_timeout = '120s';

DO $g$ BEGIN
  IF to_regprocedure('public.obra_ler_negocios_parte(uuid,timestamp with time zone,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Falta obra_ler_negocios_parte (20270138400000): aplicar essa antes de 20270138500000.';
  END IF;
  IF to_regprocedure('public.fn_obra_juntar_leve(jsonb,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'fn_obra_juntar_leve já existe: rever antes de aplicar 20270138500000.';
  END IF;
END $g$;

-- ---------------------------------------------------------------- 1. cópias
CREATE SCHEMA IF NOT EXISTS copias;
CREATE TABLE copias.ops_obra_estado_20261211 AS
  SELECT id, organization_id, negocio_id, estado, atualizada_em, estado_emylia, now() AS copiada_em FROM public.ops_obra;
CREATE TABLE copias.funcoes_20261211 AS
  SELECT p.oid::regprocedure::text AS funcao, pg_get_functiondef(p.oid) AS definicao, now() AS copiada_em
  FROM pg_proc p WHERE p.oid IN ('public.obra_guardar_negocio(uuid,uuid,jsonb)'::regprocedure,
                                 'public.obra_ler_negocios_parte(uuid,timestamp with time zone,boolean)'::regprocedure);
REVOKE ALL ON copias.ops_obra_estado_20261211, copias.funcoes_20261211 FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- 2. a obra leve
CREATE OR REPLACE FUNCTION public.fn_obra_leve(e jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$
  SELECT CASE WHEN e IS NULL OR jsonb_typeof(e) <> 'object' THEN e ELSE
    (e - 'aprendizagem' - 'mudancasPlano') || jsonb_build_object('_leve', true)
    -- a aprendizagem: só o último registo «aprovado» (inteiro)
    || CASE WHEN jsonb_typeof(e->'aprendizagem') = 'array' THEN jsonb_build_object('aprendizagem', coalesce((
         SELECT jsonb_agg(u.x) FROM (
           SELECT a.x FROM jsonb_array_elements(e->'aprendizagem') WITH ORDINALITY a(x, i)
           WHERE jsonb_typeof(a.x) = 'object' AND a.x->>'motivo' = 'aprovado' ORDER BY a.i DESC LIMIT 1) u), '[]'::jsonb))
       ELSE '{}'::jsonb END
    -- as alterações ao plano: cada uma sem o antes, o depois e o detalhe das mudanças, marcada "_leve"
    || CASE WHEN jsonb_typeof(e->'mudancasPlano') = 'array' THEN jsonb_build_object('mudancasPlano', coalesce((
         SELECT jsonb_agg(CASE WHEN jsonb_typeof(m.x) = 'object' THEN
                  (m.x - 'mudancas') || jsonb_build_object('_leve', true, 'mudancas', coalesce((
                    SELECT jsonb_agg(CASE WHEN jsonb_typeof(z.y) = 'object'
                                          THEN jsonb_strip_nulls(jsonb_build_object('tipo', z.y->'tipo', 'tarefa', z.y->'tarefa')) ELSE z.y END
                                     ORDER BY z.k)
                    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(m.x->'mudancas') = 'array' THEN m.x->'mudancas' ELSE '[]'::jsonb END)
                         WITH ORDINALITY z(y, k)), '[]'::jsonb))
                ELSE m.x END ORDER BY m.i)
         FROM jsonb_array_elements(e->'mudancasPlano') WITH ORDINALITY m(x, i)), '[]'::jsonb))
       ELSE '{}'::jsonb END
  END
$f$;
COMMENT ON FUNCTION public.fn_obra_leve(jsonb) IS 'A obra leve da lista dos negócios: a aprendizagem só com o último «aprovado», as alterações ao plano resumidas (marcadas _leve) e a marca _leve na obra. 20270138500000.';

CREATE OR REPLACE FUNCTION public.fn_obra_leve_se(p_leve boolean, e jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$
  SELECT CASE WHEN coalesce(p_leve, false) THEN public.fn_obra_leve(e) ELSE e END
$f$;

-- ---------------------------------------------------------------- 3. gravar uma obra leve: junta por chave ao que a base tem
CREATE OR REPLACE FUNCTION public.fn_obra_juntar_leve(p_nova jsonb, p_base jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $f$
DECLARE
  r jsonb;
  b jsonb := CASE WHEN jsonb_typeof(p_base) = 'object' THEN p_base ELSE '{}'::jsonb END;
  lista jsonb;
  x jsonb;
BEGIN
  IF p_nova IS NULL OR jsonb_typeof(p_nova) <> 'object' THEN RETURN p_nova; END IF;
  r := p_nova - '_leve';

  -- a aprendizagem: a da base e os registos que ela não tem (o mesmo registo = a mesma hora e o mesmo motivo)
  IF b ? 'aprendizagem' OR r ? 'aprendizagem' THEN
    lista := CASE WHEN jsonb_typeof(b->'aprendizagem') = 'array' THEN b->'aprendizagem' ELSE '[]'::jsonb END;
    FOR x IN SELECT v FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r->'aprendizagem') = 'array' THEN r->'aprendizagem' ELSE '[]'::jsonb END) v LOOP
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(lista) y
                     WHERE y = x OR (jsonb_typeof(y) = 'object' AND jsonb_typeof(x) = 'object' AND x ? 'q'
                                     AND y->>'q' = x->>'q' AND y->>'motivo' IS NOT DISTINCT FROM x->>'motivo')) THEN
        lista := lista || jsonb_build_array(x);
      END IF;
    END LOOP;
    r := jsonb_set(r, '{aprendizagem}', lista);
  END IF;

  -- as alterações ao plano: as da base e as novas; as "_leve" são cópias resumidas das da base (nunca se gravam)
  IF b ? 'mudancasPlano' OR r ? 'mudancasPlano' THEN
    lista := CASE WHEN jsonb_typeof(b->'mudancasPlano') = 'array' THEN b->'mudancasPlano' ELSE '[]'::jsonb END;
    FOR x IN SELECT v FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r->'mudancasPlano') = 'array' THEN r->'mudancasPlano' ELSE '[]'::jsonb END) v LOOP
      CONTINUE WHEN jsonb_typeof(x) = 'object' AND x ? '_leve';
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(lista) y
                     WHERE y = x OR (jsonb_typeof(y) = 'object' AND jsonb_typeof(x) = 'object' AND x ? 'q'
                                     AND y->>'q' = x->>'q' AND y->>'quem' IS NOT DISTINCT FROM x->>'quem'
                                     AND y->>'acao' IS NOT DISTINCT FROM x->>'acao')) THEN
        lista := lista || jsonb_build_array(x);
      END IF;
    END LOOP;
    r := jsonb_set(r, '{mudancasPlano}', lista);
  END IF;
  RETURN r;
END $f$;
COMMENT ON FUNCTION public.fn_obra_juntar_leve(jsonb, jsonb) IS 'Gravar uma obra leve (_leve): a aprendizagem e as alterações ao plano da base mais as novas, sem as cópias resumidas; tira a marca. 20270138500000.';
REVOKE ALL ON FUNCTION public.fn_obra_leve(jsonb), public.fn_obra_leve_se(boolean, jsonb), public.fn_obra_juntar_leve(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_obra_leve(jsonb), public.fn_obra_leve_se(boolean, jsonb), public.fn_obra_juntar_leve(jsonb, jsonb) TO authenticated, service_role;

-- ---------------------------------------------------------------- uma substituição exata (o texto antigo tem de aparecer n vezes)
CREATE OR REPLACE FUNCTION pg_temp.trocar(p_def text, p_antes text, p_depois text, p_vezes int, p_onde text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF (length(p_def) - length(replace(p_def, p_antes, ''))) / greatest(length(p_antes), 1) <> p_vezes THEN
    RAISE EXCEPTION 'Troca %: o texto antigo não aparece exatamente % vez(es) na definição viva; a função mudou. Rever antes de aplicar 20270138500000.', p_onde, p_vezes;
  END IF;
  RETURN replace(p_def, p_antes, p_depois);
END $f$;

-- ---------------------------------------------------------------- 4. obra_guardar_negocio junta a obra leve
DO $m$
DECLARE d text := replace(pg_get_functiondef('public.obra_guardar_negocio(uuid,uuid,jsonb)'::regprocedure), chr(13) || chr(10), chr(10));
BEGIN
  d := pg_temp.trocar(d, 'v_existe := FOUND;', 'v_existe := FOUND;
  -- 20270138500000: a obra leve (a lista dos negócios lê-a sem a aprendizagem inteira nem o detalhe das alterações ao plano) junta-se,
  -- por chave, ao que a base tem: nunca se grava por cima do que a leitura leve não trouxe
  IF jsonb_typeof(p_obra->''emylia'') = ''object'' AND (p_obra->''emylia'') ? ''_leve'' THEN
    p_obra := jsonb_set(p_obra, ''{emylia}'', public.fn_obra_juntar_leve(p_obra->''emylia'', CASE WHEN v_existe THEN v_obra.estado_emylia END));
  END IF;', 1, 'obra_guardar_negocio');
  EXECUTE d;
END $m$;

-- ---------------------------------------------------------------- 5. obra_ler_negocios_parte com p_leve e p_numero
DO $m$
DECLARE
  d text := replace(pg_get_functiondef('public.obra_ler_negocios_desde(uuid,timestamp with time zone)'::regprocedure), chr(13) || chr(10), chr(10));
  v_desde text := 'AND (p_desde IS NULL OR o.atualizada_em >= p_desde) /* 20270125500000 */';
  v_filtro text := ' AND (p_concluidas IS NULL OR (o.estado IS NOT DISTINCT FROM ''concluida'') = p_concluidas) /* 20270138400000 */'
                || ' AND (p_numero IS NULL OR n.numero = p_numero) /* 20270138500000 */';
BEGIN
  DROP FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean);
  d := pg_temp.trocar(d, 'FUNCTION public.obra_ler_negocios_desde(p_org uuid, p_desde timestamp with time zone)',
                         'FUNCTION public.obra_ler_negocios_parte(p_org uuid, p_desde timestamp with time zone, p_concluidas boolean DEFAULT NULL, p_leve boolean DEFAULT false, p_numero integer DEFAULT NULL)', 1, 'nome das obras');
  d := pg_temp.trocar(d, v_desde, v_desde || v_filtro, 2, 'filtros das obras');
  -- a obra leve nas duas leituras (a reduzida do técnico e a completa)
  d := pg_temp.trocar(d, '''emylia'', ', '''emylia'', public.fn_obra_leve_se(p_leve, ', 2, 'obra leve (início)');
  d := pg_temp.trocar(d, ') ORDER BY o.criada_em)', ')) /* 20270138500000 */ ORDER BY o.criada_em)', 2, 'obra leve (fim)');
  EXECUTE d;
END $m$;
COMMENT ON FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean, boolean, integer) IS 'Negócio da Emylia: obra_ler_negocios_desde por partes ({agora, obras}): p_concluidas false, só as não concluídas; true, só as concluídas; null, todas. p_leve: a obra leve (fn_obra_leve). p_numero: só a obra desse negócio. 20270138400000, 20270138500000.';
REVOKE ALL ON FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obra_ler_negocios_parte(uuid, timestamp with time zone, boolean, boolean, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------- conferir
DO $c$
DECLARE
  a text := pg_get_functiondef('public.obra_guardar_negocio(uuid,uuid,jsonb)'::regprocedure);
  b text := pg_get_functiondef('public.obra_ler_negocios_parte(uuid,timestamp with time zone,boolean,boolean,integer)'::regprocedure);
BEGIN
  IF position('fn_obra_juntar_leve' IN a) = 0 OR position('SECURITY DEFINER' IN a) = 0 THEN
    RAISE EXCEPTION 'CONFERIR: obra_guardar_negocio sem a junção da obra leve';
  END IF;
  IF (length(b) - length(replace(b, 'fn_obra_leve_se', ''))) / length('fn_obra_leve_se') <> 2 OR position('SECURITY DEFINER' IN b) = 0 THEN
    RAISE EXCEPTION 'CONFERIR: obra_ler_negocios_parte sem a obra leve nas duas leituras';
  END IF;
  IF (SELECT count(*) FROM copias.ops_obra_estado_20261211) <> (SELECT count(*) FROM public.ops_obra) THEN
    RAISE EXCEPTION 'CONFERIR: a cópia do estado das obras não tem todas';
  END IF;
END $c$;
