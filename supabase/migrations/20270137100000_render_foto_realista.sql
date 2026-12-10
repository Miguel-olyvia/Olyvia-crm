-- ============================================================
-- 20270137100000 render_foto_realista
-- ============================================================
-- 10/12/2026 (Rúben: «Ligo o render à Olyvia, com um botão no Estúdio e uma fila no Supabase?» «Sim, avança»).
--
-- «Ver em foto realista» no Estúdio da obra: a app manda a cena do antes e do depois (já resolvida, em JSON) para uma fila; um
-- computador com placa gráfica (o Blender, D:\Olyvia\olyvia-render) pega no pedido, desenha as duas fotos e envia-as para o Storage.
--
-- O que cria:
--   1. render_pedidos: um pedido por cena (organização, negócio, divisão, impressão digital SHA-256 da cena). RLS ligada e sem
--      políticas: só se lê e escreve pelas funções abaixo. Os tokens de envio ficam aqui e nunca voltam ao browser.
--   2. render_trabalhadores: os computadores que fazem as fotos. Cada um tem um código secreto; aqui fica só o SHA-256 dele.
--      Os computadores registam-se à parte (um INSERT com o SHA-256, fora desta migration: o código nunca entra no repositório).
--   3. O bucket privado `olyvia-renders` ({organização}/{pedido}/antes.webp e depois.webp). Políticas para authenticated:
--      INSERT só num caminho de um pedido à espera, de um negócio que a pessoa vê (é o que deixa o browser criar o link assinado de
--      envio, createSignedUploadUrl, válido 2 horas); SELECT só nos caminhos de pedidos de negócios que a pessoa vê (links de leitura).
--      Sem UPDATE nem DELETE.
--   4. Para o browser (authenticated): render_estado, render_pedir, render_assinar. Quem vê: as regras de obra_historico_ler
--      (20270134600000), que são as de obra_ler_negocios: o técnico só as obras onde trabalha; os outros com pessoas.view e o âmbito.
--   5. Para o trabalhador (anon, com o código secreto): render_trabalho_pegar (FOR UPDATE SKIP LOCKED), render_trabalho_concluir
--      (confere que as duas fotos estão no bucket) e render_trabalho_falhar.
--
-- Como corre um pedido: render_pedir (estado por_assinar) → o browser cria os dois links de envio e chama render_assinar (na_fila)
-- → o trabalhador pega (a_fazer), desenha, envia pelos links e conclui (pronto) ou falha (erro). Os links valem 2 horas: um pedido
-- na fila há mais de 100 minutos volta a pedir links ao browser (precisa_assinar) e o trabalhador só pega nos que têm links com
-- menos de 110 minutos. Um pedido a_fazer há mais de 15 minutos (o computador desligou-se) volta à fila; à terceira, erro.
--
-- Reversão (só como migration nova): DROP FUNCTION das 9 funções; DROP POLICY render_fotos_criar, render_fotos_ler ON storage.objects;
-- DROP TABLE render_pedidos, render_trabalhadores; o bucket esvazia-se e apaga-se pelo painel do Storage.
-- ============================================================
SET lock_timeout = '5s';
SET statement_timeout = '60s';

DO $g$ BEGIN
  IF to_regprocedure('public.fn_neg_so_execucao(uuid,text)') IS NULL OR to_regprocedure('public.fn_neg_ids_do_tecnico(uuid)') IS NULL
     OR to_regprocedure('public.fn_neg_ambito_tudo(uuid,text)') IS NULL OR to_regprocedure('public.fn_neg_ids_com_tarefa(uuid)') IS NULL
     OR to_regprocedure('public.fn_cat_pode(uuid,text)') IS NULL OR to_regprocedure('public.fn_cat_exigir(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Faltam as funções de âmbito de obra_ler_negocios: rever antes de aplicar 20270137100000.';
  END IF;
END $g$;

-- ---------------------------------------------------------------- 1 e 2. as tabelas
CREATE TABLE IF NOT EXISTS public.render_trabalhadores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome          text NOT NULL CHECK (length(nome) BETWEEN 1 AND 80),
  token_sha256  text NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
  ativo         boolean NOT NULL DEFAULT true,
  visto_em      timestamptz,
  criado_em     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.render_trabalhadores IS 'Os computadores que desenham as fotos realistas (Blender). Só o SHA-256 do código secreto. 20270137100000.';
ALTER TABLE public.render_trabalhadores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.render_trabalhadores FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.render_trabalhadores TO service_role;

CREATE TABLE IF NOT EXISTS public.render_pedidos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  negocio_id      uuid NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
  divisao         text NOT NULL DEFAULT '' CHECK (length(divisao) <= 80),
  impressao       text NOT NULL CHECK (impressao ~ '^[0-9a-f]{64}$'),
  cena            jsonb NOT NULL CHECK (jsonb_typeof(cena) = 'object' AND octet_length(cena::text) <= 600000),
  estado          text NOT NULL DEFAULT 'por_assinar' CHECK (estado IN ('por_assinar', 'na_fila', 'a_fazer', 'pronto', 'erro')),
  caminho_antes   text NOT NULL,
  caminho_depois  text NOT NULL,
  token_antes     text,
  token_depois    text,
  assinado_em     timestamptz,
  pedido_por      uuid,
  pedido_em       timestamptz NOT NULL DEFAULT now(),
  trabalhador_id  uuid REFERENCES public.render_trabalhadores(id) ON DELETE SET NULL,
  comecou_em      timestamptz,
  acabou_em       timestamptz,
  segundos        numeric(8,2),
  tentativas      int NOT NULL DEFAULT 0,
  erro            text
);
CREATE INDEX IF NOT EXISTS render_pedidos_fila_idx ON public.render_pedidos (pedido_em) WHERE estado = 'na_fila';
CREATE INDEX IF NOT EXISTS render_pedidos_neg_idx ON public.render_pedidos (negocio_id, divisao, impressao);
-- um só pedido vivo por cena (dois cliques ou duas abas não fazem o desenho duas vezes)
CREATE UNIQUE INDEX IF NOT EXISTS render_pedidos_um_vivo_idx ON public.render_pedidos (negocio_id, divisao, impressao) WHERE estado <> 'erro';
CREATE INDEX IF NOT EXISTS render_pedidos_antes_idx ON public.render_pedidos (caminho_antes);
CREATE INDEX IF NOT EXISTS render_pedidos_depois_idx ON public.render_pedidos (caminho_depois);
COMMENT ON TABLE public.render_pedidos IS 'Pedidos de foto realista (antes e depois) do Estúdio da obra. Só pelas funções render_*. 20270137100000.';
ALTER TABLE public.render_pedidos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.render_pedidos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.render_pedidos TO service_role;

-- ---------------------------------------------------------------- quem vê o negócio (as regras de obra_historico_ler)
CREATE OR REPLACE FUNCTION public.fn_render_ve(p_org uuid, p_neg uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_neg negocios%ROWTYPE;
BEGIN
  IF p_org IS NULL OR p_neg IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  SELECT * INTO v_neg FROM negocios WHERE id = p_neg AND organization_id = p_org AND deleted_at IS NULL;
  IF v_neg.id IS NULL THEN RETURN false; END IF;
  IF public.fn_neg_so_execucao(p_org, 'pessoas.view') THEN
    RETURN v_neg.id = ANY (public.fn_neg_ids_do_tecnico(p_org));
  END IF;
  IF NOT public.fn_cat_pode(p_org, 'pessoas.view') THEN RETURN false; END IF;
  RETURN coalesce(public.fn_neg_ambito_tudo(p_org, 'pessoas.view')
      OR public.fn_ambito_casa(public.crm_scope_keys('pessoas.view'), v_neg.organization_id, ARRAY[v_neg.assigned_to, v_neg.created_by])
      OR v_neg.id = ANY (public.fn_neg_ids_com_tarefa(p_org)), false);
END $f$;
REVOKE ALL ON FUNCTION public.fn_render_ve(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_render_ve(uuid, uuid) TO authenticated, service_role;

/** O negócio pelo número, se a pessoa o vê (senão, erro RD003). */
CREATE OR REPLACE FUNCTION public.fn_render_negocio(p_org uuid, p_numero integer) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM negocios WHERE organization_id = p_org AND numero = p_numero AND deleted_at IS NULL;
  IF v_id IS NULL OR NOT public.fn_render_ve(p_org, v_id) THEN
    RAISE EXCEPTION 'Sem acesso a este negócio.' USING ERRCODE = 'RD003';
  END IF;
  RETURN v_id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_render_negocio(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_render_negocio(uuid, integer) TO authenticated, service_role;

/** O que o browser vê de um pedido (nunca os tokens nem a cena). */
CREATE OR REPLACE FUNCTION public.fn_render_json(r public.render_pedidos) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT jsonb_build_object(
    'id', r.id, 'estado', r.estado, 'impressao', r.impressao, 'caminho_antes', r.caminho_antes, 'caminho_depois', r.caminho_depois,
    'pedido_em', r.pedido_em, 'comecou_em', r.comecou_em, 'acabou_em', r.acabou_em, 'segundos', r.segundos, 'erro', r.erro,
    'precisa_assinar', r.estado = 'por_assinar' OR (r.estado = 'na_fila' AND (r.assinado_em IS NULL OR r.assinado_em < now() - interval '100 minutes')))
$f$;
REVOKE ALL ON FUNCTION public.fn_render_json(public.render_pedidos) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_render_json(public.render_pedidos) TO authenticated, service_role;

-- ---------------------------------------------------------------- 3. o bucket e as políticas
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('olyvia-renders', 'olyvia-renders', false, 8388608, ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.fn_render_caminho_pode(p_nome text, p_enviar boolean) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE r render_pedidos%ROWTYPE;
BEGIN
  IF p_nome IS NULL OR p_nome !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/(antes|depois)\.webp$' THEN RETURN false; END IF;
  SELECT * INTO r FROM render_pedidos WHERE caminho_antes = p_nome OR caminho_depois = p_nome LIMIT 1;
  IF r.id IS NULL THEN RETURN false; END IF;
  IF p_enviar AND r.estado NOT IN ('por_assinar', 'na_fila') THEN RETURN false; END IF;
  RETURN public.fn_render_ve(r.organization_id, r.negocio_id);
END $f$;
REVOKE ALL ON FUNCTION public.fn_render_caminho_pode(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_render_caminho_pode(text, boolean) TO authenticated, service_role;

DROP POLICY IF EXISTS render_fotos_criar ON storage.objects;
CREATE POLICY render_fotos_criar ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'olyvia-renders' AND public.fn_render_caminho_pode(name, true));
DROP POLICY IF EXISTS render_fotos_ler ON storage.objects;
CREATE POLICY render_fotos_ler ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'olyvia-renders' AND public.fn_render_caminho_pode(name, false));

-- ---------------------------------------------------------------- 4. o browser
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

/** Um pedido novo (ou o que já há para esta cena, se não falhou). Os caminhos das fotos saem daqui. */
CREATE OR REPLACE FUNCTION public.render_pedir(p_org uuid, p_numero integer, p_divisao text, p_impressao text, p_cena jsonb) RETURNS jsonb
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
    INSERT INTO render_pedidos (id, organization_id, negocio_id, divisao, impressao, cena, caminho_antes, caminho_depois, pedido_por)
    VALUES (v_id, p_org, v_neg, coalesce(p_divisao, ''), p_impressao, p_cena, p_org || '/' || v_id || '/antes.webp', p_org || '/' || v_id || '/depois.webp', auth.uid())
    RETURNING * INTO r;
  EXCEPTION WHEN unique_violation THEN
    -- outro pedido igual entrou ao mesmo tempo: devolve-se esse
    SELECT * INTO r FROM render_pedidos WHERE negocio_id = v_neg AND divisao = coalesce(p_divisao, '') AND impressao = p_impressao AND estado <> 'erro';
  END;
  RETURN public.fn_render_json(r);
END $f$;
REVOKE ALL ON FUNCTION public.render_pedir(uuid, integer, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_pedir(uuid, integer, text, text, jsonb) TO authenticated, service_role;

/** Os dois tokens de envio (createSignedUploadUrl, 2 horas) que o trabalhador usa: o pedido entra na fila. */
CREATE OR REPLACE FUNCTION public.render_assinar(p_org uuid, p_id uuid, p_token_antes text, p_token_depois text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE r render_pedidos%ROWTYPE;
BEGIN
  SELECT * INTO r FROM render_pedidos WHERE id = p_id AND organization_id = p_org FOR UPDATE;
  IF r.id IS NULL OR NOT public.fn_render_ve(r.organization_id, r.negocio_id) THEN RAISE EXCEPTION 'Sem acesso a este pedido.' USING ERRCODE = 'RD003'; END IF;
  IF p_token_antes IS NULL OR p_token_depois IS NULL OR length(p_token_antes) > 4000 OR length(p_token_depois) > 4000
     OR p_token_antes !~ '^[A-Za-z0-9._-]+$' OR p_token_depois !~ '^[A-Za-z0-9._-]+$' THEN
    RAISE EXCEPTION 'Token de envio inválido.' USING ERRCODE = 'RD002';
  END IF;
  IF r.estado IN ('por_assinar', 'na_fila') THEN
    UPDATE render_pedidos SET token_antes = p_token_antes, token_depois = p_token_depois, assinado_em = now(), estado = 'na_fila'
    WHERE id = r.id RETURNING * INTO r;
  END IF;
  RETURN public.fn_render_json(r);
END $f$;
REVOKE ALL ON FUNCTION public.render_assinar(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.render_assinar(uuid, uuid, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------- 5. o trabalhador (anon, com o código secreto)
CREATE OR REPLACE FUNCTION public.fn_render_trabalhador(p_token text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_id uuid;
BEGIN
  IF p_token IS NULL OR length(p_token) < 32 OR length(p_token) > 200 THEN RAISE EXCEPTION 'Trabalhador desconhecido.' USING ERRCODE = 'RD001'; END IF;
  SELECT id INTO v_id FROM render_trabalhadores WHERE ativo AND token_sha256 = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  IF v_id IS NULL THEN RAISE EXCEPTION 'Trabalhador desconhecido.' USING ERRCODE = 'RD001'; END IF;
  UPDATE render_trabalhadores SET visto_em = now() WHERE id = v_id AND (visto_em IS NULL OR visto_em < now() - interval '20 seconds');
  RETURN v_id;
END $f$;
REVOKE ALL ON FUNCTION public.fn_render_trabalhador(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_render_trabalhador(text) TO service_role;

/** O pedido mais antigo da fila (ou null). Devolve a cena e os dois links de envio. */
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
  RETURN jsonb_build_object('id', r.id, 'cena', r.cena, 'bucket', 'olyvia-renders',
    'antes', jsonb_build_object('caminho', r.caminho_antes, 'token', r.token_antes),
    'depois', jsonb_build_object('caminho', r.caminho_depois, 'token', r.token_depois));
END $f$;
REVOKE ALL ON FUNCTION public.render_trabalho_pegar(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.render_trabalho_pegar(text) TO anon, authenticated, service_role;

/** O computador ainda está a desenhar este pedido (de 30 em 30 s): não volta à fila aos 15 minutos. */
CREATE OR REPLACE FUNCTION public.render_trabalho_vivo(p_token text, p_id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_t uuid;
BEGIN
  v_t := public.fn_render_trabalhador(p_token);
  UPDATE render_pedidos SET comecou_em = now() WHERE id = p_id AND estado = 'a_fazer' AND trabalhador_id = v_t;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado ou já tratado.' USING ERRCODE = 'RD002'; END IF;
  RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.render_trabalho_vivo(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.render_trabalho_vivo(text, uuid) TO anon, authenticated, service_role;

/** As duas fotos estão no bucket: o pedido fica pronto (e os tokens apagam-se). */
CREATE OR REPLACE FUNCTION public.render_trabalho_concluir(p_token text, p_id uuid, p_segundos numeric) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_t uuid; r render_pedidos%ROWTYPE; v_n int;
BEGIN
  v_t := public.fn_render_trabalhador(p_token);
  SELECT * INTO r FROM render_pedidos WHERE id = p_id AND estado = 'a_fazer' AND trabalhador_id = v_t FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Pedido não encontrado ou já tratado.' USING ERRCODE = 'RD002'; END IF;
  SELECT count(*) INTO v_n FROM storage.objects WHERE bucket_id = 'olyvia-renders' AND name IN (r.caminho_antes, r.caminho_depois);
  IF v_n < 2 THEN RAISE EXCEPTION 'As duas fotos ainda não estão no Storage.' USING ERRCODE = 'RD005'; END IF;
  UPDATE render_pedidos SET estado = 'pronto', acabou_em = now(), segundos = least(greatest(coalesce(p_segundos, 0), 0), 999999), erro = NULL,
         token_antes = NULL, token_depois = NULL
   WHERE id = r.id RETURNING * INTO r;
  RETURN jsonb_build_object('id', r.id, 'estado', r.estado);
END $f$;
REVOKE ALL ON FUNCTION public.render_trabalho_concluir(text, uuid, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.render_trabalho_concluir(text, uuid, numeric) TO anon, authenticated, service_role;

/** O desenho falhou: o pedido fica com o erro (o browser pode pedir de novo). */
CREATE OR REPLACE FUNCTION public.render_trabalho_falhar(p_token text, p_id uuid, p_erro text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_t uuid; r render_pedidos%ROWTYPE;
BEGIN
  v_t := public.fn_render_trabalhador(p_token);
  UPDATE render_pedidos SET estado = 'erro', acabou_em = now(), erro = left(coalesce(nullif(trim(p_erro), ''), 'O desenho falhou.'), 500),
         token_antes = NULL, token_depois = NULL
   WHERE id = p_id AND estado = 'a_fazer' AND trabalhador_id = v_t RETURNING * INTO r;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Pedido não encontrado ou já tratado.' USING ERRCODE = 'RD002'; END IF;
  RETURN jsonb_build_object('id', r.id, 'estado', r.estado);
END $f$;
REVOKE ALL ON FUNCTION public.render_trabalho_falhar(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.render_trabalho_falhar(text, uuid, text) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------- conferir
DO $c$
BEGIN
  IF has_function_privilege('anon', 'public.render_estado(uuid,integer,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.render_pedir(uuid,integer,text,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_render_trabalhador(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: uma função do browser ficou aberta a anon';
  END IF;
  IF has_table_privilege('anon', 'public.render_pedidos', 'SELECT') OR has_table_privilege('authenticated', 'public.render_pedidos', 'SELECT')
     OR has_table_privilege('authenticated', 'public.render_trabalhadores', 'SELECT') THEN
    RAISE EXCEPTION 'CONFERIR: as tabelas do render ficaram legíveis fora das funções';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'olyvia-renders' AND public = false) THEN
    RAISE EXCEPTION 'CONFERIR: o bucket olyvia-renders não existe ou é público';
  END IF;
  RAISE NOTICE 'Render: tabelas, bucket privado, 2 políticas e 9 funções criadas.';
END $c$;
