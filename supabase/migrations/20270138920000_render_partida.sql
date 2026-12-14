-- 14/12: a partida do 3D realista. Rúben: «no reflexo do espelho metermos no lugar do espectador um fantasma, algo distorcido
-- com olhos, a dar a entender que a AI está a meter-se ali».
--
-- O fantasma só sai num pedido marcado como partida, e só um super admin o marca (fn_super_admin_de). O botão está no modo de teste.
-- Uma partida nunca passa pelo 360 normal da divisão:
--   · tem uma impressão digital própria (não se confunde com o pedido da cena);
--   · render_estado não a vê (nem como pedido nem como «a última vista»);
--   · só render_estado_partida a lê, e também só para o super admin.
-- O trabalhador recebe partida = true em render_trabalho_pegar e só então põe o fantasma (e só se a divisão tiver espelho).
-- Cópia das funções antes: copias.render_funcoes_2026_12_14_partida.

ALTER TABLE public.render_pedidos ADD COLUMN IF NOT EXISTS partida boolean NOT NULL DEFAULT false;

/** O 360 normal: as partidas ficam de fora (pedido e «a última vista»). */
CREATE OR REPLACE FUNCTION public.render_estado(p_org uuid, p_numero integer, p_divisao text, p_impressao text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid; r render_pedidos%ROWTYPE; a render_pedidos%ROWTYPE; v_fila int;
BEGIN
  v_neg := public.fn_render_negocio(p_org, p_numero);
  SELECT * INTO r FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND impressao = p_impressao AND NOT partida
    ORDER BY pedido_em DESC LIMIT 1;
  SELECT * INTO a FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND estado = 'pronto' AND impressao <> coalesce(p_impressao, '') AND NOT partida
    ORDER BY acabou_em DESC LIMIT 1;
  IF r.id IS NOT NULL AND r.estado = 'na_fila' THEN
    SELECT count(*) INTO v_fila FROM render_pedidos WHERE estado IN ('na_fila', 'a_fazer') AND pedido_em < r.pedido_em;
  END IF;
  RETURN jsonb_build_object(
    'pedido', CASE WHEN r.id IS NULL THEN NULL ELSE public.fn_render_json(r) END,
    'anterior', CASE WHEN a.id IS NULL THEN NULL ELSE public.fn_render_json(a) END,
    'a_frente', v_fila,
    'trabalhador_visto_em', (SELECT max(visto_em) FROM render_trabalhadores WHERE ativo));
END $f$;
REVOKE ALL ON FUNCTION public.render_estado(uuid, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_estado(uuid, integer, text, text) TO authenticated, service_role;

/** Uma partida nova para a divisão (sempre nova: a impressão leva o id). Só super admin; os travões de sempre valem. */
CREATE OR REPLACE FUNCTION public.render_pedir_partida(p_org uuid, p_numero integer, p_divisao text, p_impressao text, p_cena jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid; r render_pedidos%ROWTYPE; v_id uuid := gen_random_uuid(); v_n int;
BEGIN
  v_neg := public.fn_render_negocio(p_org, p_numero);
  IF NOT public.fn_super_admin_de(auth.uid(), p_org) THEN
    RAISE EXCEPTION 'A partida do 3D realista é só para o super admin.' USING ERRCODE = 'RD006';
  END IF;
  IF p_impressao IS NULL OR p_impressao !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Impressão digital inválida.' USING ERRCODE = 'RD002'; END IF;
  IF p_cena IS NULL OR jsonb_typeof(p_cena) <> 'object' OR octet_length(p_cena::text) > 600000 THEN RAISE EXCEPTION 'Cena inválida ou grande demais.' USING ERRCODE = 'RD002'; END IF;
  IF jsonb_typeof(p_cena->'antes'->'pecas') <> 'array' OR jsonb_typeof(p_cena->'depois'->'pecas') <> 'array'
     OR jsonb_array_length(p_cena->'antes'->'pecas') > 120 OR jsonb_array_length(p_cena->'depois'->'pecas') > 120 THEN
    RAISE EXCEPTION 'A divisão tem peças a mais para o 3D realista.' USING ERRCODE = 'RD002';
  END IF;
  SELECT count(*) INTO v_n FROM render_pedidos WHERE organization_id = p_org AND pedido_em > now() - interval '1 hour';
  IF v_n >= 40 THEN RAISE EXCEPTION 'Muitos pedidos de fotos na última hora. Tente daqui a pouco.' USING ERRCODE = 'RD004'; END IF;
  SELECT count(*) INTO v_n FROM render_pedidos WHERE organization_id = p_org AND estado IN ('por_assinar', 'na_fila', 'a_fazer');
  IF v_n >= 5 THEN RAISE EXCEPTION 'Já há 5 pedidos de 3D realista à espera nesta empresa. Espere que acabem.' USING ERRCODE = 'RD004'; END IF;
  INSERT INTO render_pedidos (id, organization_id, negocio_id, divisao, impressao, cena, caminho_antes, caminho_depois, pedido_por, partida)
  VALUES (v_id, p_org, v_neg, coalesce(p_divisao, ''), encode(sha256(convert_to(p_impressao || ':partida:' || v_id, 'UTF8')), 'hex'), p_cena,
          p_org || '/' || v_id || '/antes.webp', p_org || '/' || v_id || '/depois.webp', auth.uid(), true)
  RETURNING * INTO r;
  RETURN public.fn_render_json(r);
END $f$;
REVOKE ALL ON FUNCTION public.render_pedir_partida(uuid, integer, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_pedir_partida(uuid, integer, text, text, jsonb) TO authenticated, service_role;

/** A última partida da divisão (ou null). Só super admin. */
CREATE OR REPLACE FUNCTION public.render_estado_partida(p_org uuid, p_numero integer, p_divisao text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid; r render_pedidos%ROWTYPE; v_fila int;
BEGIN
  v_neg := public.fn_render_negocio(p_org, p_numero);
  IF NOT public.fn_super_admin_de(auth.uid(), p_org) THEN
    RAISE EXCEPTION 'A partida do 3D realista é só para o super admin.' USING ERRCODE = 'RD006';
  END IF;
  SELECT * INTO r FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND partida
    ORDER BY pedido_em DESC LIMIT 1;
  IF r.id IS NOT NULL AND r.estado = 'na_fila' THEN
    SELECT count(*) INTO v_fila FROM render_pedidos WHERE estado IN ('na_fila', 'a_fazer') AND pedido_em < r.pedido_em;
  END IF;
  RETURN jsonb_build_object(
    'pedido', CASE WHEN r.id IS NULL THEN NULL ELSE public.fn_render_json(r) END,
    'anterior', NULL,
    'a_frente', v_fila,
    'trabalhador_visto_em', (SELECT max(visto_em) FROM render_trabalhadores WHERE ativo));
END $f$;
REVOKE ALL ON FUNCTION public.render_estado_partida(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_estado_partida(uuid, integer, text) TO authenticated, service_role;

/** O trabalhador: igual, mais «partida». */
CREATE OR REPLACE FUNCTION public.render_trabalho_pegar(p_token text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_t uuid; r render_pedidos%ROWTYPE;
BEGIN
  v_t := public.fn_render_trabalhador(p_token);
  -- os que ficaram a meio (o computador desligou-se): voltam à fila; à terceira, erro
  UPDATE render_pedidos SET estado = CASE WHEN tentativas >= 3 THEN 'erro' ELSE 'na_fila' END,
         erro = CASE WHEN tentativas >= 3 THEN 'O computador das fotos não acabou o desenho (3 tentativas).' ELSE erro END,
         trabalhador_id = NULL
   WHERE estado = 'a_fazer' AND comecou_em < now() - interval '15 minutes';
  SELECT * INTO r FROM render_pedidos
   WHERE estado = 'na_fila' AND token_antes IS NOT NULL AND token_depois IS NOT NULL AND assinado_em > now() - interval '110 minutes'
   ORDER BY (SELECT count(*) FROM render_pedidos f WHERE f.organization_id = render_pedidos.organization_id AND f.comecou_em > now() - interval '1 hour'),
            pedido_em
   LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF r.id IS NULL THEN RETURN NULL; END IF;
  UPDATE render_pedidos SET estado = 'a_fazer', comecou_em = now(), tentativas = tentativas + 1, trabalhador_id = v_t WHERE id = r.id;
  RETURN jsonb_build_object('id', r.id, 'cena', r.cena, 'bucket', 'olyvia-renders', 'partida', r.partida,
    'antes', jsonb_build_object('caminho', r.caminho_antes, 'token', r.token_antes),
    'depois', jsonb_build_object('caminho', r.caminho_depois, 'token', r.token_depois));
END $f$;
REVOKE ALL ON FUNCTION public.render_trabalho_pegar(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.render_trabalho_pegar(text) TO anon, authenticated, service_role;
