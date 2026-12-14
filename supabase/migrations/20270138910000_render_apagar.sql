-- ============================================================
-- 20270138910000 render_apagar
-- ============================================================
-- 14/12/2026 (Rúben: «ter opção para apagar o 3d realista para gerar de novo»).
--
-- Apagar o 3D realista de uma divisão: as fotos saem do bucket `olyvia-renders` e os pedidos saem de render_pedidos. Depois disso
-- o «Gerar 3D realista» volta a pedir uma vista nova (a impressão digital já não encontra o pedido antigo).
--
-- Quem: quem vê o negócio (fn_render_ve, 20270137100000) E tem negocios.obra.planear (o Gestor de obra, a Direção).
-- Só se apagam pedidos acabados (pronto ou erro). O que está na fila ou a ser desenhado fica: assim não há corrida com um pedido
-- novo da mesma divisão (revisão de segurança de 14/12).
--
-- Como (o Storage só apaga ficheiros pela API, nunca por SQL; senão o ficheiro ficava no disco sem linha):
--   1. render_apagar_caminhos(org, número, divisão): os caminhos das fotos da divisão.
--   2. o browser apaga-os pelo Storage (storage.remove), que a política render_fotos_apagar deixa fazer nesses caminhos.
--   3. render_apagar(org, número, divisão): apaga os pedidos da divisão cujas fotos já não estão no bucket.
--
-- Reversão (só como migration nova): DROP POLICY render_fotos_apagar ON storage.objects; DROP FUNCTION render_apagar(uuid,integer,text),
-- render_apagar_caminhos(uuid,integer,text), fn_render_negocio_apagar(uuid,integer), fn_render_caminho_apagar(text), fn_render_pode_apagar(uuid,uuid).
-- ============================================================
SET lock_timeout = '5s';
SET statement_timeout = '60s';

DO $g$ BEGIN
  IF to_regprocedure('public.fn_render_ve(uuid,uuid)') IS NULL OR to_regprocedure('public.fn_render_negocio(uuid,integer)') IS NULL
     OR to_regprocedure('public.fn_cat_pode(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Falta a fila das fotos (20270137100000) ou fn_cat_pode: aplicar antes de 20270138910000.';
  END IF;
END $g$;

/** Pode apagar o 3D realista deste negócio: vê-o e planeia a obra. */
CREATE OR REPLACE FUNCTION public.fn_render_pode_apagar(p_org uuid, p_neg uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT coalesce(public.fn_cat_pode(p_org, 'negocios.obra.planear') AND public.fn_render_ve(p_org, p_neg), false)
$f$;
REVOKE ALL ON FUNCTION public.fn_render_pode_apagar(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_render_pode_apagar(uuid, uuid) TO authenticated, service_role;

/** A política de DELETE do bucket: uma foto de um pedido que não está a ser desenhado, de um negócio que a pessoa pode apagar. */
CREATE OR REPLACE FUNCTION public.fn_render_caminho_apagar(p_nome text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE r render_pedidos%ROWTYPE;
BEGIN
  IF p_nome IS NULL OR p_nome !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/(antes|depois)\.webp$' THEN RETURN false; END IF;
  SELECT * INTO r FROM render_pedidos WHERE caminho_antes = p_nome OR caminho_depois = p_nome LIMIT 1;
  IF r.id IS NULL OR r.estado NOT IN ('pronto', 'erro') THEN RETURN false; END IF;
  RETURN public.fn_render_pode_apagar(r.organization_id, r.negocio_id);
END $f$;
REVOKE ALL ON FUNCTION public.fn_render_caminho_apagar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_render_caminho_apagar(text) TO authenticated, service_role;

DROP POLICY IF EXISTS render_fotos_apagar ON storage.objects;
CREATE POLICY render_fotos_apagar ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'olyvia-renders' AND public.fn_render_caminho_apagar(name));

/** O negócio pelo número, se a pessoa o vê (senão RD003) e planeia a obra (senão RD006, com a mensagem da permissão). */
CREATE OR REPLACE FUNCTION public.fn_render_negocio_apagar(p_org uuid, p_numero integer) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid;
BEGIN
  v_neg := public.fn_render_negocio(p_org, p_numero);
  IF NOT public.fn_render_pode_apagar(p_org, v_neg) THEN
    RAISE EXCEPTION 'Sem permissão (negocios.obra.planear): só quem planeia a obra apaga o 3D realista.' USING ERRCODE = 'RD006';
  END IF;
  RETURN v_neg;
END $f$;
REVOKE ALL ON FUNCTION public.fn_render_negocio_apagar(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_render_negocio_apagar(uuid, integer) TO authenticated, service_role;

/** 1. Os caminhos das fotos da divisão que se podem apagar, e quantos pedidos o Blender está a desenhar (esses ficam). */
CREATE OR REPLACE FUNCTION public.render_apagar_caminhos(p_org uuid, p_numero integer, p_divisao text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid;
BEGIN
  v_neg := public.fn_render_negocio_apagar(p_org, p_numero);
  RETURN jsonb_build_object(
    'caminhos', coalesce((SELECT jsonb_agg(c ORDER BY c) FROM render_pedidos r, LATERAL (VALUES (r.caminho_antes), (r.caminho_depois)) v(c)
                          WHERE r.negocio_id = v_neg AND r.divisao = coalesce(p_divisao, '') AND r.estado IN ('pronto', 'erro')), '[]'::jsonb),
    'a_desenhar', (SELECT count(*) FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND estado NOT IN ('pronto', 'erro')));
END $f$;
REVOKE ALL ON FUNCTION public.render_apagar_caminhos(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_apagar_caminhos(uuid, integer, text) TO authenticated, service_role;

/** 3. Apaga os pedidos da divisão cujas fotos já saíram do bucket. Devolve quantos saíram e quantos ficaram (com fotos ou a desenhar). */
CREATE OR REPLACE FUNCTION public.render_apagar(p_org uuid, p_numero integer, p_divisao text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg uuid; v_apagados int; v_com_fotos int; v_a_desenhar int;
BEGIN
  v_neg := public.fn_render_negocio_apagar(p_org, p_numero);
  DELETE FROM render_pedidos r
   WHERE r.negocio_id = v_neg AND r.divisao = coalesce(p_divisao, '') AND r.estado IN ('pronto', 'erro')
     AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'olyvia-renders' AND o.name IN (r.caminho_antes, r.caminho_depois));
  GET DIAGNOSTICS v_apagados = ROW_COUNT;
  SELECT count(*) FILTER (WHERE estado IN ('pronto', 'erro')), count(*) FILTER (WHERE estado NOT IN ('pronto', 'erro')) INTO v_com_fotos, v_a_desenhar
    FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '');
  RETURN jsonb_build_object('apagados', v_apagados, 'com_fotos', v_com_fotos, 'a_desenhar', v_a_desenhar);
END $f$;
REVOKE ALL ON FUNCTION public.render_apagar(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_apagar(uuid, integer, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.render_apagar(uuid, integer, text) IS 'Apaga o 3D realista de uma divisão (depois de o browser apagar as fotos do bucket). negocios.obra.planear. 20270138910000.';
