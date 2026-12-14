-- 14/12: a partida passa a ser invisível (Rúben, pela sessão-mãe: «não pode haver nenhum botão no ecrã», «tem de parecer que o render
-- saiu assim sozinho»). Substitui o painel do modo de teste da 20270138920000.
--
-- NOTA INTERNA, para o Rúben: Ctrl+clique (Cmd no Mac) em «Gerar 3D realista», «Apagar e gerar de novo», no «Gerar 3D realista»
-- depois de apagar, ou em «Pedir de novo», pede o render com partida = true: o Blender põe um vulto com olhos no sítio de quem vê,
-- que só aparece no reflexo do espelho. Só vale para o super admin (fn_super_admin_de); para os outros o pedido sai normal, sem erro
-- nem aviso. A partida é o próprio 360 da divisão: mesmo ecrã, mesmo texto, mesmos nomes de ficheiro. Para voltar ao render limpo:
-- «Apagar e gerar de novo» com clique normal. Se a divisão já tem um 360 para o projeto atual, o Ctrl+clique em «Gerar 3D realista»
-- só abre esse; usa-se o Ctrl+clique em «Apagar e gerar de novo». O portal do cliente não tem o 3D realista.
--
-- O que muda: render_pedir ganha p_partida (só o super admin a liga); render_estado volta a ver todos os pedidos (a partida é o 360
-- normal); saem render_pedir_partida e render_estado_partida. Cópia antes: copias.render_funcoes_2026_12_14_ctrl.

DROP FUNCTION IF EXISTS public.render_pedir_partida(uuid, integer, text, text, jsonb);
DROP FUNCTION IF EXISTS public.render_estado_partida(uuid, integer, text);
DROP FUNCTION IF EXISTS public.render_pedir(uuid, integer, text, text, jsonb);

/** O pedido desta cena (pela impressão digital), a última foto pronta desta divisão e se há computador ligado. */
CREATE OR REPLACE FUNCTION public.render_estado(p_org uuid, p_numero integer, p_divisao text, p_impressao text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid; r render_pedidos%ROWTYPE; a render_pedidos%ROWTYPE; v_fila int;
BEGIN
  v_neg := public.fn_render_negocio(p_org, p_numero);
  SELECT * INTO r FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND impressao = p_impressao
    ORDER BY pedido_em DESC LIMIT 1;
  SELECT * INTO a FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND estado = 'pronto' AND impressao <> coalesce(p_impressao, '')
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

/** Um pedido novo (ou o que já há para esta cena, se não falhou). p_partida: ver a nota acima. */
CREATE OR REPLACE FUNCTION public.render_pedir(p_org uuid, p_numero integer, p_divisao text, p_impressao text, p_cena jsonb, p_partida boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid; r render_pedidos%ROWTYPE; v_id uuid := gen_random_uuid(); v_n int;
BEGIN
  v_neg := public.fn_render_negocio(p_org, p_numero);
  IF p_impressao IS NULL OR p_impressao !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Impressão digital inválida.' USING ERRCODE = 'RD002'; END IF;
  IF p_cena IS NULL OR jsonb_typeof(p_cena) <> 'object' OR octet_length(p_cena::text) > 600000 THEN RAISE EXCEPTION 'Cena inválida ou grande demais.' USING ERRCODE = 'RD002'; END IF;
  -- o computador das fotos é um só para todas as empresas: uma divisão com mais de 120 peças por estado não se desenha
  IF jsonb_typeof(p_cena->'antes'->'pecas') <> 'array' OR jsonb_typeof(p_cena->'depois'->'pecas') <> 'array'
     OR jsonb_array_length(p_cena->'antes'->'pecas') > 120 OR jsonb_array_length(p_cena->'depois'->'pecas') > 120 THEN
    RAISE EXCEPTION 'A divisão tem peças a mais para o 3D realista.' USING ERRCODE = 'RD002';
  END IF;
  SELECT * INTO r FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND impressao = p_impressao AND estado <> 'erro'
    ORDER BY pedido_em DESC LIMIT 1 FOR UPDATE;
  IF r.id IS NOT NULL THEN RETURN public.fn_render_json(r); END IF;
  -- um travão: no máximo 40 pedidos por hora por organização
  SELECT count(*) INTO v_n FROM render_pedidos WHERE organization_id = p_org AND pedido_em > now() - interval '1 hour';
  IF v_n >= 40 THEN RAISE EXCEPTION 'Muitos pedidos de fotos na última hora. Tente daqui a pouco.' USING ERRCODE = 'RD004'; END IF;
  -- e no máximo 5 à espera de uma vez por organização (a fila não fica tomada por uma só)
  SELECT count(*) INTO v_n FROM render_pedidos WHERE organization_id = p_org AND estado IN ('por_assinar', 'na_fila', 'a_fazer');
  IF v_n >= 5 THEN RAISE EXCEPTION 'Já há 5 pedidos de 3D realista à espera nesta empresa. Espere que acabem.' USING ERRCODE = 'RD004'; END IF;
  BEGIN
    INSERT INTO render_pedidos (id, organization_id, negocio_id, divisao, impressao, cena, caminho_antes, caminho_depois, pedido_por, partida)
    VALUES (v_id, p_org, v_neg, coalesce(p_divisao, ''), p_impressao, p_cena, p_org || '/' || v_id || '/antes.webp', p_org || '/' || v_id || '/depois.webp', auth.uid(),
            coalesce(p_partida, false) AND public.fn_super_admin_de(auth.uid(), p_org))
    RETURNING * INTO r;
  EXCEPTION WHEN unique_violation THEN
    -- outro pedido igual entrou ao mesmo tempo: devolve-se esse
    SELECT * INTO r FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND impressao = p_impressao AND estado <> 'erro';
  END;
  RETURN public.fn_render_json(r);
END $f$;
REVOKE ALL ON FUNCTION public.render_pedir(uuid, integer, text, text, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_pedir(uuid, integer, text, text, jsonb, boolean) TO authenticated, service_role;
