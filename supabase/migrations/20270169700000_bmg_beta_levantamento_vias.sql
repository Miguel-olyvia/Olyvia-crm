-- ==============================================================================
-- 20270169700000 — BMG Beta: a chamada e o levantamento por duas vias (22/12/2026)
-- ==============================================================================
-- 1. bmg_beta_negocios: de onde veio a lead (canal), o tipo de edifício, e a via do levantamento: «visita» (dia, hora, onde e quem vai) ou
--    «cliente» (pedido, enviado, validado, e o que a BMG disse que falta).
-- 2. bmg_beta_levantamento_pedir(negócio): dá ao possível cliente acesso ao portal para inserir os imóveis dele.
-- 3. bmg_beta_envios e o bucket privado bmg-beta-envios: as imagens que o cliente manda. Sem conta só se consegue carregar para um
--    caminho já autorizado pela base, uma vez e durante uma hora. Ler, só a equipa da BMG Services.
-- 4. bmg_beta_portal_levantamento(código, ação, dados): o que o possível cliente faz (imóveis, imagens, lista, enviar). Cada ação
--    confirma que o negócio é desse cliente e que ainda não foi entregue. Nada disto conta para o contrato: a BMG valida primeiro.
-- Cada imóvel é um negócio: o primeiro usa o que já existia, os outros nascem ao lado, com o mesmo contacto e os mesmos serviços.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_portal_do_codigo(text)') IS NULL OR to_regprocedure('public.bmg_beta_portal_link(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 5» (20270169600000).';
  END IF;
  IF to_regclass('public.bmg_beta_envios') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-beta-envios') THEN
    RAISE EXCEPTION 'G3: já existe um espaço de ficheiros chamado bmg-beta-envios.';
  END IF;
END;
$guardas$;

-- ---------- 1. O negócio ----------
ALTER TABLE public.bmg_beta_negocios
  ADD COLUMN canal                    text NULL CHECK (canal IS NULL OR canal IN ('site', 'redes', 'formulario', 'recomendacao', 'direto')),
  ADD COLUMN tipo_edificio            text NULL CHECK (tipo_edificio IS NULL OR tipo_edificio IN
                                        ('escritorio', 'predio', 'escola', 'ginasio', 'hotel', 'saude', 'comercio', 'restaurante', 'industria', 'outro')),
  ADD COLUMN levantamento_via         text NULL CHECK (levantamento_via IS NULL OR levantamento_via IN ('visita', 'cliente')),
  ADD COLUMN visita_em                timestamptz NULL,
  ADD COLUMN visita_quem              text NULL CHECK (visita_quem IS NULL OR length(visita_quem) <= 200),
  ADD COLUMN visita_onde              text NULL CHECK (visita_onde IS NULL OR length(visita_onde) <= 500),
  ADD COLUMN levantamento_pedido_em   timestamptz NULL,
  ADD COLUMN levantamento_enviado_em  timestamptz NULL,
  ADD COLUMN levantamento_validado_em timestamptz NULL,
  ADD COLUMN levantamento_nota        text NULL CHECK (levantamento_nota IS NULL OR length(levantamento_nota) <= 2000),
  ADD COLUMN levantamento_falta       text NULL CHECK (levantamento_falta IS NULL OR length(levantamento_falta) <= 1000),
  ADD CONSTRAINT bmg_beta_negocios_visita CHECK (levantamento_via IS DISTINCT FROM 'visita' OR visita_em IS NOT NULL);
COMMENT ON COLUMN public.bmg_beta_negocios.levantamento_nota IS 'O que o cliente escreveu ao entregar o levantamento.';
COMMENT ON COLUMN public.bmg_beta_negocios.levantamento_falta IS 'O que a BMG Services pediu a mais; o cliente lê no portal.';

-- ---------- 2. As imagens do cliente ----------
CREATE TABLE public.bmg_beta_envios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  negocio_id       uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  origem           text NOT NULL CHECK (origem IN ('planta', 'foto', 'video')),
  caminho          text NOT NULL UNIQUE,
  carregado_em     timestamptz NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_beta_envios_caminho CHECK (caminho = organization_id::text || '/' || edificio_id::text || '/' || id::text || '.jpg'),
  CONSTRAINT bmg_beta_envios_negocio_fkey FOREIGN KEY (negocio_id, organization_id) REFERENCES public.bmg_beta_negocios (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_envios_edificio_fkey FOREIGN KEY (edificio_id, organization_id) REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_envios_negocio_idx ON public.bmg_beta_envios (negocio_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_envios_edificio_idx ON public.bmg_beta_envios (edificio_id);
CREATE INDEX bmg_beta_envios_org_idx ON public.bmg_beta_envios (organization_id);
COMMENT ON TABLE public.bmg_beta_envios IS 'BMG Beta: as imagens que o possível cliente manda pelo portal. Uma linha é a autorização para carregar um ficheiro.';
ALTER TABLE public.bmg_beta_envios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_envios FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_beta_envios TO authenticated;
GRANT ALL ON public.bmg_beta_envios TO service_role;
CREATE POLICY bmg_beta_envios_ler ON public.bmg_beta_envios FOR SELECT TO authenticated USING (public.bmg_beta_membro(organization_id));

-- Carregar: só um caminho que a base acabou de autorizar e que ainda não tem ficheiro confirmado.
CREATE FUNCTION public.bmg_beta_envio_permitido(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bmg_beta_envios v
                   JOIN public.bmg_beta_negocios x ON x.id = v.negocio_id AND x.levantamento_via = 'cliente' AND x.fase = 'orcamento' AND x.levantamento_enviado_em IS NULL AND x.deleted_at IS NULL
                  WHERE v.caminho = p_nome AND v.carregado_em IS NULL AND v.deleted_at IS NULL AND v.created_at > now() - interval '1 hour'
                    AND EXISTS (SELECT 1 FROM public.bmg_beta_portal_ligacoes l WHERE l.cliente_id = x.cliente_id AND l.revogada_em IS NULL AND l.ate > now()))
$function$;
-- Ler: só quem é da BMG Services.
CREATE FUNCTION public.bmg_beta_envio_ver(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bmg_beta_envios v WHERE v.caminho = p_nome AND public.bmg_beta_membro(v.organization_id))
$function$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('bmg-beta-envios', 'bmg-beta-envios', false, 2097152, ARRAY['image/jpeg']);

CREATE POLICY bmg_beta_envios_carregar ON storage.objects AS PERMISSIVE FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'bmg-beta-envios' AND public.bmg_beta_envio_permitido(name));
CREATE POLICY bmg_beta_envios_ver ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
  USING (bucket_id = 'bmg-beta-envios' AND public.bmg_beta_envio_ver(name));
-- RESTRICTIVE: uma política larga de outro espaço não abre este. O CASE faz com que as funções só corram nas linhas dele.
CREATE POLICY bmg_beta_envios_fechado ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (CASE WHEN bucket_id = 'bmg-beta-envios' THEN (SELECT auth.uid()) IS NOT NULL AND public.bmg_beta_envio_ver(name) ELSE true END)
  WITH CHECK (CASE WHEN bucket_id = 'bmg-beta-envios' THEN public.bmg_beta_envio_permitido(name) ELSE true END);

-- ---------- 3. Pedir ao cliente ----------
-- O cliente só muda o nome ou tira um edifício em que ainda não se trabalha e que não é de mais nenhum negócio.
CREATE FUNCTION public.bmg_beta_edificio_por_estrear(p_edificio uuid, p_negocio uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT NOT EXISTS (SELECT 1 FROM public.bmg_beta_negocios x WHERE x.edificio_id = p_edificio AND x.id <> p_negocio AND x.deleted_at IS NULL)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_ativos a WHERE a.edificio_id = p_edificio AND a.deleted_at IS NULL AND (a.incluido_contrato OR a.negocio_id IS DISTINCT FROM p_negocio))
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_rotinas x WHERE x.edificio_id = p_edificio)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas x WHERE x.edificio_id = p_edificio)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_pedidos x WHERE x.edificio_id = p_edificio)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_levantamentos x WHERE x.edificio_id = p_edificio)
$function$;

CREATE FUNCTION public.bmg_beta_levantamento_pedir(p_negocio uuid, p_cliente uuid DEFAULT NULL, p_nova boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  n          public.bmg_beta_negocios%ROWTYPE;
  v_cliente  uuid;
  v_codigo   text;
BEGIN
  SELECT * INTO n FROM public.bmg_beta_negocios WHERE id = p_negocio AND deleted_at IS NULL;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(n.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services pede levantamentos.' USING ERRCODE = '42501';
  END IF;
  -- o cliente antes do negócio, pela mesma ordem do portal: assim os dois nunca ficam à espera um do outro
  PERFORM 1 FROM public.bmg_beta_clientes c WHERE c.id = coalesce(n.cliente_id, p_cliente) AND c.organization_id = n.organization_id FOR UPDATE;
  SELECT * INTO n FROM public.bmg_beta_negocios WHERE id = p_negocio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR n.fase NOT IN ('lead', 'qualificacao', 'orcamento') THEN
    RAISE EXCEPTION 'BMS303: este negócio já passou o levantamento.' USING ERRCODE = '23514';
  END IF;
  v_cliente := coalesce(n.cliente_id, p_cliente);
  IF v_cliente IS NULL THEN
    INSERT INTO public.bmg_beta_clientes (organization_id, nome, contacto_nome, contacto_email, contacto_telefone)
    VALUES (n.organization_id, n.titulo, n.contacto_nome, n.contacto_email, n.contacto_telefone) RETURNING id INTO v_cliente;
  ELSIF NOT EXISTS (SELECT 1 FROM public.bmg_beta_clientes c WHERE c.id = v_cliente AND c.organization_id = n.organization_id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMS303: esse cliente não é desta empresa.' USING ERRCODE = '23514';
  END IF;
  -- quem já tem o portal fica com a ligação que tem; só se faz outra a pedido, porque a antiga deixa de abrir
  IF p_nova OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_portal_ligacoes l WHERE l.cliente_id = v_cliente AND l.revogada_em IS NULL AND l.ate > now()) THEN
    v_codigo := public.bmg_beta_portal_link(v_cliente);
  END IF;
  UPDATE public.bmg_beta_negocios
     SET cliente_id = v_cliente, fase = 'orcamento', proximo_contacto = NULL, levantamento_via = 'cliente',
         levantamento_pedido_em = CASE WHEN levantamento_via = 'cliente' THEN coalesce(levantamento_pedido_em, now()) ELSE now() END,
         levantamento_enviado_em = CASE WHEN levantamento_via = 'cliente' THEN levantamento_enviado_em END,
         levantamento_validado_em = CASE WHEN levantamento_via = 'cliente' THEN levantamento_validado_em END
   WHERE id = n.id;
  RETURN jsonb_build_object('cliente_id', v_cliente, 'codigo', v_codigo);
END;
$function$;

-- ---------- 4. O possível cliente no portal ----------
CREATE FUNCTION public.bmg_beta_portal_levantamento(p_codigo text, p_acao text DEFAULT 'ver', p_dados jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c_max_imoveis  constant integer := 20;
  c_max_imagens  constant integer := 60;
  c_max_ativos   constant integer := 600;
  -- por cliente e à prova de apagar e recomeçar
  c_max_ficheiros constant integer := 1000;
  c_novos_dia    constant integer := 40;
  l         public.bmg_beta_portal_ligacoes%ROWTYPE;
  n         public.bmg_beta_negocios%ROWTYPE;
  d         jsonb := coalesce(p_dados, '{}'::jsonb);
  v_nome    text;
  v_ed      uuid;
  v_n       integer;
  v_novos   integer;
  r         jsonb := '{}'::jsonb;
BEGIN
  SELECT * INTO l FROM public.bmg_beta_portal_do_codigo(p_codigo);
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'BMS401: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(d) <> 'object' THEN
    RAISE EXCEPTION 'BMS402: não se percebeu o pedido.' USING ERRCODE = '22023';
  END IF;

  IF p_acao <> 'ver' THEN
    -- um pedido de cada vez por cliente: os limites contam-se sem corridas
    PERFORM 1 FROM public.bmg_beta_clientes c WHERE c.id = l.cliente_id FOR UPDATE;
    IF p_acao = 'imovel' AND nullif(d ->> 'negocio_id', '') IS NULL THEN
      -- outro imóvel: nasce ao lado do primeiro que ainda está por entregar
      SELECT * INTO n FROM public.bmg_beta_negocios x
       WHERE x.cliente_id = l.cliente_id AND x.organization_id = l.organization_id AND x.levantamento_via = 'cliente' AND x.levantamento_enviado_em IS NULL
         AND x.levantamento_validado_em IS NULL AND x.fase = 'orcamento' AND x.deleted_at IS NULL
       ORDER BY x.edificio_id IS NOT NULL, x.created_at LIMIT 1;
    ELSE
      SELECT * INTO n FROM public.bmg_beta_negocios x
       WHERE x.id = nullif(d ->> 'negocio_id', '')::uuid AND x.cliente_id = l.cliente_id AND x.organization_id = l.organization_id
         AND x.levantamento_via = 'cliente' AND x.fase = 'orcamento' AND x.deleted_at IS NULL FOR UPDATE;
    END IF;
    IF n.id IS NULL THEN
      RAISE EXCEPTION 'BMS403: este imóvel já não está à espera de si. Atualize a página.' USING ERRCODE = '42501';
    END IF;
    IF n.levantamento_enviado_em IS NOT NULL OR n.levantamento_validado_em IS NOT NULL THEN
      RAISE EXCEPTION 'BMS405: já recebemos este imóvel. Para mudar alguma coisa, fale com a BMG Services.' USING ERRCODE = '23514';
    END IF;
    IF n.edificio_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = n.edificio_id AND e.deleted_at IS NULL) THEN
      n.edificio_id := NULL;  -- a equipa apagou-o: é como se ainda não se tivesse dito que imóvel é
    END IF;
    IF p_acao NOT IN ('imovel', 'enviar') AND n.edificio_id IS NULL THEN
      RAISE EXCEPTION 'BMS402: diga primeiro o nome do imóvel.' USING ERRCODE = '23514';
    END IF;

    IF p_acao = 'imovel' THEN
      v_nome := btrim(coalesce(d ->> 'nome', ''));
      IF length(v_nome) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION 'BMS402: escreva o nome do imóvel (até 120 letras).' USING ERRCODE = '23514';
      END IF;
      IF n.edificio_id IS NOT NULL AND nullif(d ->> 'negocio_id', '') IS NOT NULL THEN
        IF NOT public.bmg_beta_edificio_por_estrear(n.edificio_id, n.id) THEN
          RAISE EXCEPTION 'BMS405: já trabalhamos neste edifício. Para mudar o nome ou a morada, fale com a BMG Services.' USING ERRCODE = '23514';
        END IF;
        UPDATE public.bmg_beta_edificios SET nome = v_nome, morada = nullif(left(btrim(coalesce(d ->> 'morada', '')), 500), '') WHERE id = n.edificio_id;
        UPDATE public.bmg_beta_negocios SET tipo_edificio = coalesce(nullif(d ->> 'tipo', ''), tipo_edificio) WHERE id = n.id;
      ELSE
        SELECT count(*) INTO v_n FROM public.bmg_beta_edificios e WHERE e.cliente_id = l.cliente_id AND e.created_at > now() - interval '1 day';
        IF v_n >= c_novos_dia THEN
          RAISE EXCEPTION 'BMS405: já juntou muitos imóveis hoje. Volte amanhã, ou fale com a BMG Services.' USING ERRCODE = '23514';
        END IF;
        IF n.edificio_id IS NOT NULL THEN
          SELECT count(*) INTO v_n FROM public.bmg_beta_negocios x
           WHERE x.cliente_id = l.cliente_id AND x.levantamento_via = 'cliente' AND x.fase = 'orcamento' AND x.deleted_at IS NULL;
          IF v_n >= c_max_imoveis THEN
            RAISE EXCEPTION 'BMS405: já tem % imóveis. Para juntar mais, fale com a BMG Services.', c_max_imoveis USING ERRCODE = '23514';
          END IF;
          INSERT INTO public.bmg_beta_negocios (organization_id, cliente_id, titulo, contacto_nome, contacto_email, contacto_telefone, servicos, fase, canal, levantamento_via, levantamento_pedido_em)
          SELECT n.organization_id, n.cliente_id, left(c.nome || ': ' || v_nome, 200), n.contacto_nome, n.contacto_email, n.contacto_telefone, n.servicos, 'orcamento', n.canal, 'cliente', now()
            FROM public.bmg_beta_clientes c WHERE c.id = n.cliente_id
          RETURNING * INTO n;
        END IF;
        INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla, morada)
        VALUES (n.organization_id, n.cliente_id, v_nome,
                coalesce(nullif(left(regexp_replace(upper(coalesce(d ->> 'sigla', '')), '[^A-Z0-9]', '', 'g'), 8), ''), 'EDIF'), nullif(left(btrim(coalesce(d ->> 'morada', '')), 500), ''))
        RETURNING id INTO v_ed;
        UPDATE public.bmg_beta_negocios SET edificio_id = v_ed, tipo_edificio = coalesce(nullif(d ->> 'tipo', ''), tipo_edificio) WHERE id = n.id;
      END IF;
      r := jsonb_build_object('negocio_id', n.id);

    ELSIF p_acao = 'tirar_imovel' THEN
      IF EXISTS (SELECT 1 FROM public.bmg_beta_ativos a WHERE a.edificio_id = n.edificio_id AND a.deleted_at IS NULL)
         OR EXISTS (SELECT 1 FROM public.bmg_beta_envios v WHERE v.negocio_id = n.id AND v.carregado_em IS NOT NULL AND v.deleted_at IS NULL)
         OR EXISTS (SELECT 1 FROM public.bmg_beta_plantas p WHERE p.edificio_id = n.edificio_id) OR NOT public.bmg_beta_edificio_por_estrear(n.edificio_id, n.id) THEN
        RAISE EXCEPTION 'BMS405: este imóvel já tem coisas lá dentro. Para o tirar, fale com a BMG Services.' USING ERRCODE = '23514';
      END IF;
      SELECT count(*) INTO v_n FROM public.bmg_beta_negocios x
       WHERE x.cliente_id = l.cliente_id AND x.levantamento_via = 'cliente' AND x.fase = 'orcamento' AND x.levantamento_enviado_em IS NULL AND x.deleted_at IS NULL;
      v_ed := n.edificio_id;
      -- o último fica à espera de outro imóvel: é o negócio que a BMG abriu
      UPDATE public.bmg_beta_negocios SET edificio_id = NULL, deleted_at = CASE WHEN v_n > 1 THEN now() END WHERE id = n.id;
      UPDATE public.bmg_beta_edificios SET deleted_at = now() WHERE id = v_ed;

    ELSIF p_acao = 'envios' THEN
      IF jsonb_typeof(d -> 'origens') IS DISTINCT FROM 'array' OR jsonb_array_length(d -> 'origens') NOT BETWEEN 1 AND 20 THEN
        RAISE EXCEPTION 'BMS402: escolha entre 1 e 20 imagens de cada vez.' USING ERRCODE = '22023';
      END IF;
      -- contam as que chegaram e as que ainda podem chegar
      SELECT count(*) INTO v_n FROM public.bmg_beta_envios v
       WHERE v.negocio_id = n.id AND v.deleted_at IS NULL AND (v.carregado_em IS NOT NULL OR v.created_at > now() - interval '1 hour');
      IF v_n + jsonb_array_length(d -> 'origens') > c_max_imagens THEN
        RAISE EXCEPTION 'BMS405: cada imóvel leva até % imagens.', c_max_imagens USING ERRCODE = '23514';
      END IF;
      -- e, por cliente, tudo o que ocupa espaço, mesmo o que nunca se confirmou ou era de um imóvel já tirado
      SELECT count(*) INTO v_n FROM public.bmg_beta_envios v JOIN public.bmg_beta_negocios x ON x.id = v.negocio_id
       WHERE x.cliente_id = l.cliente_id AND (v.created_at > now() - interval '1 day' OR EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'bmg-beta-envios' AND o.name = v.caminho));
      IF v_n + jsonb_array_length(d -> 'origens') > c_max_ficheiros THEN
        RAISE EXCEPTION 'BMS405: já recebemos muitas imagens suas. Para mandar mais, fale com a BMG Services.' USING ERRCODE = '23514';
      END IF;
      WITH novas AS (
        INSERT INTO public.bmg_beta_envios (id, organization_id, negocio_id, edificio_id, origem, caminho)
        SELECT q.id, n.organization_id, n.id, n.edificio_id, q.origem, n.organization_id::text || '/' || n.edificio_id::text || '/' || q.id::text || '.jpg'
          FROM (SELECT gen_random_uuid() AS id, o.v AS origem FROM jsonb_array_elements_text(d -> 'origens') AS o(v)) q
        RETURNING id, origem, caminho)
      SELECT jsonb_build_object('envios', jsonb_agg(jsonb_build_object('id', x.id, 'origem', x.origem, 'caminho', x.caminho))) INTO r FROM novas x;
      RETURN r;

    ELSIF p_acao = 'envios_feitos' THEN
      -- só conta o que chegou mesmo ao espaço de ficheiros
      UPDATE public.bmg_beta_envios v SET carregado_em = now()
       WHERE v.negocio_id = n.id AND v.carregado_em IS NULL AND v.deleted_at IS NULL AND v.created_at > now() - interval '1 hour'
         AND v.id::text IN (SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(d -> 'ids') = 'array' THEN d -> 'ids' ELSE '[]'::jsonb END))
         AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'bmg-beta-envios' AND o.name = v.caminho);
      GET DIAGNOSTICS v_n = ROW_COUNT;
      r := jsonb_build_object('chegaram', v_n);

    ELSIF p_acao = 'lista' THEN
      SELECT count(*) INTO v_n FROM public.bmg_beta_ativos a WHERE a.edificio_id = n.edificio_id AND (a.deleted_at IS NULL OR a.created_at > now() - interval '1 day');
      WITH linhas AS (
        SELECT left(btrim(x.nome), 190) AS nome, x.tipo, x.area_m2, x.uso
          FROM jsonb_to_recordset(CASE WHEN jsonb_typeof(d -> 'linhas') = 'array' THEN d -> 'linhas' ELSE '[]'::jsonb END) AS x(nome text, tipo text, area_m2 numeric, uso text)
         WHERE length(btrim(coalesce(x.nome, ''))) > 0 AND x.tipo IN ('espaco', 'equipamento') AND (x.area_m2 IS NULL OR x.area_m2 BETWEEN 0 AND 100000)
         LIMIT 301), postas AS (
        INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, negocio_id, nome, tipo, area_m2, uso, incluido_contrato)
        SELECT n.organization_id, n.edificio_id, n.id, i.nome, i.tipo, CASE WHEN i.tipo = 'espaco' THEN i.area_m2 END, CASE WHEN i.tipo = 'espaco' THEN nullif(left(i.uso, 60), '') END, false
          FROM linhas i RETURNING 1)
      SELECT count(*) INTO v_novos FROM postas;
      IF v_novos = 0 THEN
        RAISE EXCEPTION 'BMS402: junte pelo menos uma área ou um equipamento.' USING ERRCODE = '23514';
      ELSIF v_novos > 300 OR v_n + v_novos > c_max_ativos THEN
        RAISE EXCEPTION 'BMS405: são linhas a mais de uma vez. Junte menos, ou fale com a BMG Services.' USING ERRCODE = '23514';
      END IF;

    ELSIF p_acao = 'tirar' THEN
      UPDATE public.bmg_beta_ativos a SET deleted_at = now()
       WHERE a.id = nullif(d ->> 'ativo_id', '')::uuid AND a.negocio_id = n.id AND a.edificio_id = n.edificio_id AND NOT a.incluido_contrato AND a.deleted_at IS NULL;

    ELSIF p_acao = 'enviar' THEN
      -- entrega tudo o que tem alguma coisa dentro; um imóvel vazio diz-se qual é
      SELECT e.nome INTO v_nome FROM public.bmg_beta_negocios x JOIN public.bmg_beta_edificios e ON e.id = x.edificio_id AND e.deleted_at IS NULL
       WHERE x.cliente_id = l.cliente_id AND x.levantamento_via = 'cliente' AND x.fase = 'orcamento' AND x.levantamento_enviado_em IS NULL AND x.levantamento_validado_em IS NULL AND x.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_ativos a WHERE a.edificio_id = e.id AND a.deleted_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_envios v WHERE v.negocio_id = x.id AND v.carregado_em IS NOT NULL AND v.deleted_at IS NULL)
       ORDER BY x.created_at LIMIT 1;
      IF v_nome IS NOT NULL THEN
        RAISE EXCEPTION 'BMS402: falta mostrar «%». Junte imagens ou a lista do que lá há.', v_nome USING ERRCODE = '23514';
      END IF;
      UPDATE public.bmg_beta_negocios x
         SET levantamento_enviado_em = now(), levantamento_falta = NULL, levantamento_nota = nullif(left(btrim(coalesce(d ->> 'nota', '')), 2000), '')
       WHERE x.cliente_id = l.cliente_id AND x.levantamento_via = 'cliente' AND x.fase = 'orcamento' AND x.levantamento_enviado_em IS NULL AND x.levantamento_validado_em IS NULL
         AND x.deleted_at IS NULL AND EXISTS (SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = x.edificio_id AND e.deleted_at IS NULL);
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n = 0 THEN
        RAISE EXCEPTION 'BMS402: junte primeiro um imóvel.' USING ERRCODE = '23514';
      END IF;
    ELSE
      RAISE EXCEPTION 'BMS402: ação desconhecida.' USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN r || jsonb_build_object('imoveis', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
        'negocio_id', x.id, 'servicos', to_jsonb(x.servicos), 'tipo', x.tipo_edificio, 'enviado_em', x.levantamento_enviado_em, 'validado_em', x.levantamento_validado_em, 'falta', x.levantamento_falta,
        'edificio', CASE WHEN e.id IS NOT NULL THEN jsonb_build_object('id', e.id, 'nome', e.nome, 'morada', e.morada) END,
        'imagens', (SELECT count(*) FROM public.bmg_beta_envios v WHERE v.negocio_id = x.id AND v.carregado_em IS NOT NULL AND v.deleted_at IS NULL),
        'ativos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'nome', a.nome, 'tipo', a.tipo, 'area_m2', a.area_m2, 'uso', a.uso) ORDER BY a.tipo DESC, a.created_at, a.nome)
                              FROM public.bmg_beta_ativos a WHERE a.edificio_id = x.edificio_id AND a.negocio_id = x.id AND a.deleted_at IS NULL), '[]'::jsonb))
      ORDER BY x.created_at, x.id)
      FROM public.bmg_beta_negocios x LEFT JOIN public.bmg_beta_edificios e ON e.id = x.edificio_id AND e.deleted_at IS NULL
     WHERE x.cliente_id = l.cliente_id AND x.organization_id = l.organization_id AND x.levantamento_via = 'cliente'
       AND x.fase = 'orcamento' AND x.deleted_at IS NULL), '[]'::jsonb));
END;
$function$;

-- ---------- 5. Permissões ----------
REVOKE ALL ON FUNCTION public.bmg_beta_levantamento_pedir(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_levantamento_pedir(uuid, uuid, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_beta_portal_levantamento(text, text, jsonb), public.bmg_beta_envio_permitido(text), public.bmg_beta_envio_ver(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bmg_beta_edificio_por_estrear(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_portal_levantamento(text, text, jsonb), public.bmg_beta_envio_permitido(text) TO anon, authenticated, service_role;
-- o anónimo passa pela política fechada, que a chama: sem isto, ler dava erro em vez de nada
GRANT EXECUTE ON FUNCTION public.bmg_beta_envio_ver(text) TO anon, authenticated, service_role;

-- ---------- 6. Ensaio com dados inventados, desfeito no fim ----------
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_neg uuid; v_neg2 uuid; v_neg3 uuid; v_cod text; r jsonb; v_ok boolean; v_cam text; v_txt text;
BEGIN
  SELECT m.organization_id, u.auth_user_id INTO v_org, v_user
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'E0: não há ninguém na BMG Services para o ensaio.'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, servicos, fase, canal, tipo_edificio) VALUES (v_org, 'ENSAIO VIAS', ARRAY['limpeza', 'manutencao'], 'lead', 'site', 'escola') RETURNING id INTO v_neg;
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, servicos, fase) VALUES (v_org, 'ENSAIO VIAS B', ARRAY['limpeza'], 'lead') RETURNING id INTO v_neg3;
    v_cod := public.bmg_beta_levantamento_pedir(v_neg) ->> 'codigo';
    PERFORM public.bmg_beta_levantamento_pedir(v_neg3);
    IF v_cod IS NULL OR public.bmg_beta_levantamento_pedir(v_neg) ->> 'codigo' IS NOT NULL THEN RAISE EXCEPTION 'E1: a ligação devia nascer uma só vez'; END IF;

    -- o cliente, sem sessão
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_levantamento_pedir(v_neg); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E2: o cliente pediu um levantamento'; END IF;
    r := public.bmg_beta_portal_levantamento(v_cod);
    IF jsonb_array_length(r -> 'imoveis') <> 1 OR r #>> '{imoveis,0,edificio}' IS NOT NULL THEN RAISE EXCEPTION 'E3: %', r; END IF;
    PERFORM public.bmg_beta_portal_levantamento(v_cod, 'imovel', '{"nome":"Escola Norte","sigla":"NORTE","tipo":"escola"}');
    r := public.bmg_beta_portal_levantamento(v_cod, 'imovel', '{"nome":"Escola Sul","sigla":"SUL"}');
    v_neg2 := (r ->> 'negocio_id')::uuid;
    IF v_neg2 = v_neg OR jsonb_array_length(r -> 'imoveis') <> 2 THEN RAISE EXCEPTION 'E4: %', r; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_levantamento(v_cod, 'lista', jsonb_build_object('negocio_id', v_neg3, 'linhas', '[{"nome":"x","tipo":"espaco"}]'::jsonb)); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E5: escreveu no negócio de outro cliente'; END IF;
    r := public.bmg_beta_portal_levantamento(v_cod, 'lista', jsonb_build_object('negocio_id', v_neg, 'linhas', '[{"nome":"Sala 1","tipo":"espaco","area_m2":40,"uso":"Sala"},{"nome":"Caldeira","tipo":"equipamento"},{"nome":"Rececionista","tipo":"posto"}]'::jsonb));
    IF (SELECT jsonb_array_length(i -> 'ativos') FROM jsonb_array_elements(r -> 'imoveis') AS i WHERE i ->> 'negocio_id' = v_neg::text) IS DISTINCT FROM 2 OR EXISTS (SELECT 1 FROM public.bmg_beta_ativos a WHERE a.negocio_id = v_neg AND a.incluido_contrato) THEN RAISE EXCEPTION 'E6: %', r; END IF;
    -- um edificio que também é de outro negócio já não se muda daqui
    PERFORM public.bmg_beta_portal_levantamento(v_cod, 'imovel', jsonb_build_object('negocio_id', v_neg, 'nome', 'Escola do Norte', 'tipo', 'escola'));
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, servicos, fase, cliente_id, edificio_id) SELECT x.organization_id, 'ENSAIO VIAS C', x.servicos, 'lead', x.cliente_id, x.edificio_id FROM public.bmg_beta_negocios x WHERE x.id = v_neg;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_levantamento(v_cod, 'imovel', jsonb_build_object('negocio_id', v_neg, 'nome', 'Outro nome')); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E16: mudou o nome a um edifício que também é de outro negócio'; END IF;

    -- as imagens: só o caminho autorizado, e só conta o que chegou
    r := public.bmg_beta_portal_levantamento(v_cod, 'envios', jsonb_build_object('negocio_id', v_neg2, 'origens', '["foto","planta"]'::jsonb));
    v_cam := r #>> '{envios,0,caminho}';
    IF NOT public.bmg_beta_envio_permitido(v_cam) OR public.bmg_beta_envio_permitido(v_cam || 'x') OR public.bmg_beta_envio_ver(v_cam) THEN RAISE EXCEPTION 'E7: as permissões das imagens não batem certo'; END IF;
    r := public.bmg_beta_portal_levantamento(v_cod, 'envios_feitos', jsonb_build_object('negocio_id', v_neg2, 'ids', jsonb_build_array(r #>> '{envios,0,id}')));
    IF (r ->> 'chegaram')::integer <> 0 THEN RAISE EXCEPTION 'E8: contou uma imagem que não chegou'; END IF;

    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_levantamento(v_cod, 'enviar', jsonb_build_object('negocio_id', v_neg)); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E9: entregou com um imóvel vazio'; END IF;
    PERFORM public.bmg_beta_portal_levantamento(v_cod, 'tirar_imovel', jsonb_build_object('negocio_id', v_neg2));
    r := public.bmg_beta_portal_levantamento(v_cod, 'enviar', jsonb_build_object('negocio_id', v_neg, 'nota', 'Ensaio'));
    IF jsonb_array_length(r -> 'imoveis') <> 1 OR r #>> '{imoveis,0,enviado_em}' IS NULL THEN RAISE EXCEPTION 'E10: %', r; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_levantamento(v_cod, 'lista', jsonb_build_object('negocio_id', v_neg, 'linhas', '[{"nome":"x","tipo":"espaco"}]'::jsonb)); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E11: mudou depois de entregar'; END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    IF NOT public.bmg_beta_envio_ver(v_cam) THEN RAISE EXCEPTION 'E12: a equipa não vê as imagens'; END IF;
    UPDATE public.bmg_beta_negocios SET levantamento_validado_em = now() WHERE id = v_neg;
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    IF public.bmg_beta_portal_levantamento(v_cod) #>> '{imoveis,0,validado_em}' IS NULL THEN RAISE EXCEPTION 'E13: o cliente não sabe que já está validado'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_levantamento(v_cod, 'enviar', jsonb_build_object('negocio_id', v_neg)); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E15: entregou outra vez o que já estava validado'; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_negocios WHERE titulo LIKE 'ENSAIO VIAS%') THEN RAISE EXCEPTION 'E14: o ensaio deixou dados'; END IF;
END;
$ensaio$;

DO $verificar$
BEGIN
  IF has_table_privilege('anon', 'public.bmg_beta_envios', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_envios', 'INSERT')
     OR has_function_privilege('anon', 'public.bmg_beta_levantamento_pedir(uuid,uuid,boolean)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.bmg_beta_portal_levantamento(text,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões não ficaram como deviam.';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname IN ('bmg_beta_envios_carregar', 'bmg_beta_envios_ver', 'bmg_beta_envios_fechado')) <> 3
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-beta-envios' AND NOT public) THEN
    RAISE EXCEPTION 'V2: o espaço das imagens não ficou fechado como devia.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
