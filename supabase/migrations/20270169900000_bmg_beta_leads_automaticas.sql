-- ==============================================================================
-- 20270169900000 — BMG Beta: as leads entram sozinhas no Pipeline (22/12/2026)
-- ==============================================================================
-- 1. bmg_beta_formularios: a página de contacto da BMG Services (uma por empresa). O código vai no endereço e é público: só serve para
--    deixar um pedido de contacto, nunca para ler nada.
-- 2. bmg_beta_entradas: cada pedido que chegou, tal como a pessoa o escreveu. Vários pedidos da mesma pessoa ficam no mesmo negócio.
-- 3. bmg_beta_contacto_ver / bmg_beta_contacto_enviar: o que a página pública usa, sem conta. A empresa sai do código e nunca do visitante,
--    e a resposta é sempre a mesma, seja a pessoa nova ou conhecida.
-- 4. bmg_beta_entradas_trazer(): de 2 em 2 minutos traz os formulários da Olyvia preenchidos nesta empresa (form_submissions). Só lê:
--    não muda nada nas tabelas dos formulários.
-- 5. Avisos no sino para a equipa, que se resolvem sozinhos quando se liga à pessoa.
-- Nasce tudo desligado: liga-se no Pipeline, em «Entrada automática».
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_beta_negocios' AND column_name = 'tipo_edificio') THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 7» (20270169700000).';
  END IF;
  IF to_regclass('public.bmg_beta_entradas') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
  IF to_regclass('public.form_submissions') IS NULL OR to_regclass('public.form_fields') IS NULL OR to_regclass('public.lead_field_definitions') IS NULL
     OR to_regclass('public.anew_entity_emails') IS NULL OR to_regclass('public.anew_entity_phones') IS NULL THEN
    RAISE EXCEPTION 'G3: faltam as tabelas dos formulários da Olyvia.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'notifications_dedup') THEN
    RAISE EXCEPTION 'G4: falta o índice notifications_dedup (os avisos dependem dele).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'G5: falta o pg_cron.';
  END IF;
END;
$guardas$;

-- ---------- 1. A página de contacto ----------
CREATE TABLE public.bmg_beta_formularios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL UNIQUE REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  codigo           text NOT NULL UNIQUE CHECK (codigo ~ '^[0-9a-f]{16}$'),
  ativo            boolean NOT NULL DEFAULT false,
  ligado_em        timestamptz NULL,
  privacidade_url  text NULL CHECK (privacidade_url IS NULL OR (length(privacidade_url) <= 500 AND privacidade_url ~ '^https://[^\s"<>]+$')),
  verificado_em    timestamptz NULL,
  sal              text NOT NULL DEFAULT gen_random_uuid()::text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_formularios_ligado CHECK (NOT ativo OR ligado_em IS NOT NULL)
);
COMMENT ON TABLE public.bmg_beta_formularios IS 'BMG Beta: a página de contacto de cada empresa. Desligada, nem a página nem os formulários da Olyvia trazem leads.';
COMMENT ON COLUMN public.bmg_beta_formularios.ligado_em IS 'Os formulários da Olyvia só contam a partir daqui.';
COMMENT ON COLUMN public.bmg_beta_formularios.verificado_em IS 'A última vez que a tarefa leu os formulários até ao fim. Parada há muito, o ecrã avisa.';
COMMENT ON COLUMN public.bmg_beta_formularios.sal IS 'Baralha o endereço de rede de quem envia, para os limites. Nunca sai da base.';
ALTER TABLE public.bmg_beta_formularios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_formularios FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, organization_id, codigo, ativo, ligado_em, verificado_em, privacidade_url, created_at) ON public.bmg_beta_formularios TO authenticated;
GRANT ALL ON public.bmg_beta_formularios TO service_role;
CREATE POLICY bmg_beta_formularios_ler ON public.bmg_beta_formularios FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));

-- ---------- 2. O que chegou ----------
ALTER TABLE public.bmg_beta_negocios
  ADD COLUMN entrada_em  timestamptz NULL,
  ADD COLUMN entradas    integer NOT NULL DEFAULT 0 CHECK (entradas >= 0);
COMMENT ON COLUMN public.bmg_beta_negocios.entrada_em IS 'A última vez que a pessoa pediu contacto por um formulário. Mais recente do que a última chamada = está à espera.';

CREATE TABLE public.bmg_beta_entradas (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  negocio_id        uuid NULL,
  origem            text NOT NULL CHECK (origem IN ('pagina', 'olyvia')),
  pedido_id         uuid NULL,
  submissao_id      uuid NULL,
  submissao_resumo  text NULL,
  incompleta        boolean NOT NULL DEFAULT false,
  canal             text NOT NULL CHECK (canal IN ('site', 'redes', 'formulario')),
  campanha          text NULL CHECK (length(campanha) <= 200),
  vinda_de          text NULL CHECK (length(vinda_de) <= 200),
  nome              text NULL CHECK (length(nome) <= 200),
  empresa           text NULL CHECK (length(empresa) <= 200),
  email             text NULL CHECK (length(email) <= 200),
  telefone          text NULL CHECK (length(telefone) <= 40),
  tipo_edificio     text NULL CHECK (tipo_edificio IN ('escritorio', 'predio', 'escola', 'ginasio', 'hotel', 'saude', 'comercio', 'restaurante', 'industria', 'outro')),
  servicos          text[] NOT NULL DEFAULT '{}' CHECK (servicos <@ ARRAY['limpeza', 'manutencao', 'concierge']::text[]),
  quando            text NULL CHECK (quando IN ('manha', 'almoco', 'tarde')),
  mensagem          text NULL CHECK (length(mensagem) <= 4000),
  repetida          boolean NOT NULL DEFAULT false,
  por_juntar        text NULL CHECK (por_juntar IN ('robo', 'sem_contacto', 'erro')),
  ip_resumo         text NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz NULL,
  CONSTRAINT bmg_beta_entradas_negocio_fkey FOREIGN KEY (negocio_id, organization_id) REFERENCES public.bmg_beta_negocios (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_entradas_pedido_key UNIQUE (organization_id, pedido_id),
  CONSTRAINT bmg_beta_entradas_submissao_key UNIQUE (submissao_id, submissao_resumo)
);
CREATE INDEX bmg_beta_entradas_org_idx ON public.bmg_beta_entradas (organization_id, created_at DESC);
CREATE INDEX bmg_beta_entradas_negocio_idx ON public.bmg_beta_entradas (negocio_id, organization_id) WHERE negocio_id IS NOT NULL;
CREATE INDEX bmg_beta_entradas_ip_idx ON public.bmg_beta_entradas (created_at) WHERE ip_resumo IS NOT NULL;
COMMENT ON TABLE public.bmg_beta_entradas IS 'BMG Beta: os pedidos de contacto que chegaram sozinhos, como a pessoa os escreveu.';
COMMENT ON COLUMN public.bmg_beta_entradas.por_juntar IS 'Porque é que não virou lead: parecia um robô, não trazia contacto, ou deu erro. A equipa decide.';
COMMENT ON COLUMN public.bmg_beta_entradas.ip_resumo IS 'Só para os limites; apaga-se ao fim de um dia.';
ALTER TABLE public.bmg_beta_entradas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_entradas FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, organization_id, negocio_id, origem, incompleta, canal, campanha, vinda_de, nome, empresa, email, telefone, tipo_edificio, servicos, quando, mensagem,
              repetida, por_juntar, created_at, deleted_at) ON public.bmg_beta_entradas TO authenticated;
GRANT ALL ON public.bmg_beta_entradas TO service_role;
CREATE POLICY bmg_beta_entradas_ler ON public.bmg_beta_entradas FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));

-- ---------- 3. Peças pequenas ----------
-- O mesmo número escrito de várias maneiras: «912 345 678», «+351 912345678», «00351912345678».
CREATE FUNCTION public.bmg_beta_telefone_chave(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN length(d) = 12 AND d LIKE '351%' THEN right(d, 9) WHEN length(d) BETWEEN 9 AND 15 THEN d END
    FROM (SELECT regexp_replace(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '^00', '') AS d) x
$function$;

-- Um texto de fora numa só linha, sem caracteres de controlo, até ao limite do campo.
CREATE FUNCTION public.bmg_beta_linha(p text, p_max integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT nullif(btrim(left(btrim(regexp_replace(coalesce(p, ''), '[\x01-\x1F\x7F\s]+', ' ', 'g')), p_max)), '')
$function$;

CREATE FUNCTION public.bmg_beta_servicos_de(p text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT array_remove(ARRAY[
    CASE WHEN p ~* 'limp|clean|higien' THEN 'limpeza' END,
    CASE WHEN p ~* 'manuten|avac|climatiz|el[eé]tric|canaliz|t[eé]cnic' THEN 'manutencao' END,
    CASE WHEN p ~* 'portari|porteir|rece[pcç]|conc?ierge|vigil' THEN 'concierge' END], NULL)
$function$;

CREATE FUNCTION public.bmg_beta_tipo_edificio_de(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE
    WHEN p ~* 'escrit[oó]r' THEN 'escritorio' WHEN p ~* 'escola|col[eé]gio|creche|universi' THEN 'escola' WHEN p ~* 'gin[aá]si' THEN 'ginasio'
    WHEN p ~* 'hot[eé]l|hostel|alojamento' THEN 'hotel' WHEN p ~* 'cl[ií]nic|hospit|sa[uú]de' THEN 'saude' WHEN p ~* 'restaur' THEN 'restaurante'
    WHEN p ~* 'armaz[eé]|ind[uú]str|f[aá]bric' THEN 'industria' WHEN p ~* '\mlojas?\M|com[eé]rci' THEN 'comercio' WHEN p ~* 'pr[eé]dio|condom[ií]ni' THEN 'predio' END
$function$;

CREATE FUNCTION public.bmg_beta_canal_de(p_utm text, p_base text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_utm ~* 'facebook|instagram|linkedin|tiktok|youtube|pinterest|whatsapp|\m(fb|ig|meta|social)\M' THEN 'redes' ELSE p_base END
$function$;

-- A resposta a um campo, em texto que se lê. Um objeto sem nada legível não conta.
CREATE FUNCTION public.bmg_beta_resposta_texto(p jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE jsonb_typeof(p)
    WHEN 'string' THEN p #>> '{}' WHEN 'number' THEN p #>> '{}' WHEN 'boolean' THEN CASE WHEN p = 'true'::jsonb THEN 'Sim' ELSE 'Não' END
    WHEN 'array' THEN (SELECT string_agg(coalesce(x ->> 'label', x ->> 'name', x ->> 'value', x #>> '{}'), ', ') FROM jsonb_array_elements(p) AS x)
    WHEN 'object' THEN coalesce(p ->> 'label', p ->> 'name', p ->> 'value') END
$function$;

-- ---------- 4. Do pedido ao negócio ----------
-- Os avisos são acessórios: se falharem, a lead entra na mesma.
CREATE FUNCTION public.bmg_beta_entrada_avisar(p_negocio uuid, p_repetida boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  n public.bmg_beta_negocios%ROWTYPE;
BEGIN
  SELECT * INTO n FROM public.bmg_beta_negocios WHERE id = p_negocio;
  INSERT INTO public.notifications (user_id, organization_id, kind, type, title, message, link, entity_type, entity_id, priority, data)
  SELECT DISTINCT u.auth_user_id, n.organization_id, 'notification', CASE WHEN p_repetida THEN 'bmg_beta_lead_repetida' ELSE 'bmg_beta_lead' END,
         CASE WHEN p_repetida THEN 'Voltou a pedir contacto' ELSE 'Lead nova' END,
         '«' || n.titulo || '» ' || CASE WHEN p_repetida THEN 'pediu outra vez para lhe ligarem.' ELSE 'está à espera de uma chamada.' END,
         '/bmg/pipeline', 'bmg_beta_negocio', n.id, 'high', jsonb_build_object('modulo', 'bmg_crm', 'negocio_id', n.id)
    FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE m.organization_id = n.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
  ON CONFLICT (type, entity_id, user_id) WHERE is_resolved = false DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'BMG: aviso da lead % não enviado: %', p_negocio, SQLERRM;
END;
$function$;

-- O que não entrou no Pipeline também avisa a equipa, com um aviso só de cada vez: pode ser uma pessoa a sério. Resolve-se quando já não há nada por decidir.
CREATE FUNCTION public.bmg_beta_entradas_por_ver(p_org uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_form uuid;
BEGIN
  SELECT f.id INTO v_form FROM public.bmg_beta_formularios f WHERE f.organization_id = p_org;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_entradas e WHERE e.organization_id = p_org AND e.por_juntar IS NOT NULL AND e.negocio_id IS NULL AND e.deleted_at IS NULL) THEN
    INSERT INTO public.notifications (user_id, organization_id, kind, type, title, message, link, entity_type, entity_id, priority, data)
    SELECT DISTINCT u.auth_user_id, p_org, 'notification', 'bmg_beta_entrada_por_ver', 'Pedidos por decidir', 'Há pedidos de contacto que não entraram no Pipeline. Vê se são de pessoas a sério.',
           '/bmg/pipeline', 'bmg_beta_formulario', v_form, 'normal', jsonb_build_object('modulo', 'bmg_crm')
      FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
     WHERE m.organization_id = p_org AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    ON CONFLICT (type, entity_id, user_id) WHERE is_resolved = false DO NOTHING;
  ELSE
    UPDATE public.notifications SET is_resolved = true, resolved_at = now(), resolved_reason = 'Já não há pedidos por decidir'
     WHERE type = 'bmg_beta_entrada_por_ver' AND entity_id = v_form AND is_resolved = false;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'BMG: aviso dos pedidos por decidir não enviado: %', SQLERRM;
END;
$function$;

-- Põe um pedido no Pipeline. A mesma pessoa (telefone ou email) com um negócio ainda em conversa fica nesse; o que ela escreveu não muda
-- os contactos que a equipa já lá tinha, só se lê ao lado. Um cliente em serviço, ou um negócio perdido, começa um negócio novo.
CREATE FUNCTION public.bmg_beta_entrada_tratar(p_entrada uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e       public.bmg_beta_entradas%ROWTYPE;
  v_neg   uuid;
  v_tel   text;
  v_mail  text;
BEGIN
  SELECT * INTO e FROM public.bmg_beta_entradas WHERE id = p_entrada FOR UPDATE;
  IF NOT FOUND OR e.negocio_id IS NOT NULL THEN
    RETURN e.negocio_id;
  END IF;
  v_tel := public.bmg_beta_telefone_chave(e.telefone);
  v_mail := lower(e.email);
  SELECT x.id INTO v_neg FROM public.bmg_beta_negocios x
   WHERE x.organization_id = e.organization_id AND x.deleted_at IS NULL AND x.fase NOT IN ('em_servico', 'perdido')
     AND (public.bmg_beta_telefone_chave(x.contacto_telefone) = v_tel OR lower(btrim(x.contacto_email)) = v_mail)
   ORDER BY x.updated_at DESC, x.id LIMIT 1 FOR UPDATE;
  IF v_neg IS NULL THEN
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, contacto_nome, contacto_email, contacto_telefone, servicos, fase, canal, tipo_edificio, entrada_em, entradas)
    VALUES (e.organization_id, coalesce(e.empresa, e.nome, e.email, e.telefone, 'Pedido de contacto'), e.nome, e.email, e.telefone, e.servicos, 'lead', e.canal, e.tipo_edificio, e.created_at, 1)
    RETURNING id INTO v_neg;
    UPDATE public.bmg_beta_entradas SET negocio_id = v_neg, por_juntar = NULL WHERE id = e.id;
    PERFORM public.bmg_beta_entrada_avisar(v_neg, false);
  ELSE
    UPDATE public.bmg_beta_negocios x
       SET entrada_em = greatest(x.entrada_em, e.created_at), entradas = x.entradas + 1,
           -- só se completa o que está vazio, e só enquanto ninguém falou com a pessoa sobre isso
           tipo_edificio = CASE WHEN x.fase IN ('lead', 'qualificacao') THEN coalesce(x.tipo_edificio, e.tipo_edificio) ELSE x.tipo_edificio END,
           servicos = CASE WHEN x.fase IN ('lead', 'qualificacao') AND cardinality(x.servicos) = 0 THEN e.servicos ELSE x.servicos END
     WHERE x.id = v_neg;
    UPDATE public.bmg_beta_entradas SET negocio_id = v_neg, por_juntar = NULL, repetida = true WHERE id = e.id;
    PERFORM public.bmg_beta_entrada_avisar(v_neg, true);
  END IF;
  RETURN v_neg;
END;
$function$;

-- Ligou-se à pessoa, ou o negócio andou: o aviso deixa de estar por resolver.
CREATE FUNCTION public.bmg_beta_trg_negocio_avisos()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  UPDATE public.notifications SET is_resolved = true, resolved_at = now(), resolved_reason = 'Já se tratou desta lead'
   WHERE type IN ('bmg_beta_lead', 'bmg_beta_lead_repetida') AND entity_id = NEW.id AND is_resolved = false;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER bmg_beta_negocios_avisos AFTER UPDATE OF chamadas, fase, deleted_at ON public.bmg_beta_negocios
  FOR EACH ROW WHEN (NEW.entradas > 0 AND (NEW.chamadas IS DISTINCT FROM OLD.chamadas OR NEW.fase IS DISTINCT FROM OLD.fase OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at))
  EXECUTE FUNCTION public.bmg_beta_trg_negocio_avisos();

-- ---------- 5. A página pública ----------
CREATE FUNCTION public.bmg_beta_formulario_vivo(p_codigo text)
RETURNS SETOF public.bmg_beta_formularios LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT f.* FROM public.bmg_beta_formularios f
   WHERE p_codigo ~ '^[0-9a-f]{16}$' AND f.codigo = p_codigo AND f.ativo AND public.org_modulo_ativo(f.organization_id, 'bmg_crm')
     AND EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = f.organization_id AND op.tipo_negocio = 'gestao_fm')
$function$;

CREATE FUNCTION public.bmg_beta_contacto_ver(p_codigo text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f public.bmg_beta_formularios%ROWTYPE;
BEGIN
  SELECT * INTO f FROM public.bmg_beta_formulario_vivo(p_codigo);
  IF f.id IS NULL THEN
    RAISE EXCEPTION 'BMS501: este formulário já não está ativo.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('privacidade_url', f.privacidade_url);
END;
$function$;

CREATE FUNCTION public.bmg_beta_contacto_enviar(p_codigo text, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c_ok       constant jsonb := '{"recebido":true}';
  f          public.bmg_beta_formularios%ROWTYPE;
  d          jsonb := p_dados;
  h          jsonb;
  v_ip       text;
  v_pedido   uuid;
  v_nome     text;
  v_mail     text;
  v_tel      text;
  v_chave    text;
  v_servicos text[];
  v_robo     boolean;
  v_id       uuid;
BEGIN
  SELECT * INTO f FROM public.bmg_beta_formulario_vivo(p_codigo);
  IF f.id IS NULL THEN
    RAISE EXCEPTION 'BMS501: este formulário já não está ativo.' USING ERRCODE = '42501';
  END IF;
  IF d IS NULL OR jsonb_typeof(d) <> 'object' OR octet_length(d::text) > 20000 OR coalesce(d ->> 'pedido_id', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'BMS502: não se percebeu o pedido. Atualize a página e tente outra vez.' USING ERRCODE = '22023';
  END IF;
  v_pedido := (d ->> 'pedido_id')::uuid;
  v_nome := public.bmg_beta_linha(d ->> 'nome', 200);
  v_tel := public.bmg_beta_linha(d ->> 'telefone', 40);
  v_chave := public.bmg_beta_telefone_chave(v_tel);
  v_mail := lower(public.bmg_beta_linha(d ->> 'email', 200));
  IF v_nome IS NULL THEN
    RAISE EXCEPTION 'BMS502: falta o nome.' USING ERRCODE = '22023';
  ELSIF v_chave IS NULL THEN
    RAISE EXCEPTION 'BMS502: o número de telefone não parece completo.' USING ERRCODE = '22023';
  ELSIF v_mail IS NOT NULL AND v_mail !~ '^[^@\s?&<>",;:()/\\%]+@[^@\s?&<>",;:()/\\%]+\.[^@\s?&<>",;:()/\\%.]+$' THEN
    RAISE EXCEPTION 'BMS502: o email não parece completo.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(d -> 'servicos') = 'array' THEN
    v_servicos := ARRAY(SELECT s.x FROM unnest(ARRAY['limpeza', 'manutencao', 'concierge']) AS s(x) WHERE d -> 'servicos' ? s.x);
  END IF;
  v_robo := coalesce(d ->> 'nao_preencher', '') <> '';

  -- um pedido de cada vez por empresa: os limites contam-se sem corridas e a mesma pessoa não abre dois negócios
  PERFORM pg_advisory_xact_lock(hashtextextended('bmg_beta_entradas:' || f.organization_id::text, 0));
  -- o mesmo envio outra vez (a rede caiu depois de gravar): já cá está
  IF EXISTS (SELECT 1 FROM public.bmg_beta_entradas e WHERE e.organization_id = f.organization_id AND e.pedido_id = v_pedido) THEN
    RETURN c_ok;
  END IF;

  -- quem envia: o endereço que a rede do Supabase confirma, e só em último caso o que o próprio pedido diz
  h := nullif(current_setting('request.headers', true), '')::jsonb;
  v_ip := nullif(btrim(coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1))), '');
  -- em IPv6 cada casa tem uma rede inteira de endereços: conta a rede
  BEGIN
    IF family(v_ip::inet) = 6 THEN v_ip := network(set_masklen(v_ip::inet, 64))::text; END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- não é um endereço que se leia: conta tal como veio
  END;
  v_ip := encode(sha256(convert_to(v_ip || f.sal, 'UTF8')), 'hex');
  IF (v_ip IS NOT NULL AND (SELECT count(*) FILTER (WHERE e.created_at > now() - interval '10 minutes') >= 5 OR count(*) >= 30
                              FROM public.bmg_beta_entradas e WHERE e.organization_id = f.organization_id AND e.ip_resumo = v_ip AND e.created_at > now() - interval '1 day'))
     OR (SELECT count(*) FILTER (WHERE e.created_at > now() - interval '10 minutes') >= 40 OR count(*) >= 400
           FROM public.bmg_beta_entradas e WHERE e.organization_id = f.organization_id AND e.origem = 'pagina' AND e.por_juntar IS DISTINCT FROM 'robo' AND e.created_at > now() - interval '1 day')
     -- os robôs têm o seu limite à parte: não podem gastar o das pessoas
     OR (v_robo AND (SELECT count(*) >= 100 FROM public.bmg_beta_entradas e WHERE e.organization_id = f.organization_id AND e.por_juntar = 'robo' AND e.created_at > now() - interval '1 day')) THEN
    RAISE EXCEPTION 'BMS503: recebemos muitos pedidos seguidos. Espere uns minutos e tente outra vez.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.bmg_beta_entradas (organization_id, origem, pedido_id, canal, campanha, vinda_de, nome, empresa, email, telefone, tipo_edificio, servicos, quando, mensagem, por_juntar, ip_resumo)
  VALUES (f.organization_id, 'pagina', v_pedido,
          CASE WHEN d ->> 'canal' IN ('site', 'redes', 'formulario') THEN d ->> 'canal' ELSE public.bmg_beta_canal_de(d ->> 'utm_source', 'site') END,
          public.bmg_beta_linha(d ->> 'campanha', 200), public.bmg_beta_linha(d ->> 'vinda_de', 200),
          v_nome, public.bmg_beta_linha(d ->> 'empresa', 200), v_mail, v_tel,
          CASE WHEN d ->> 'tipo_edificio' IN ('escritorio', 'predio', 'escola', 'ginasio', 'hotel', 'saude', 'comercio', 'restaurante', 'industria', 'outro') THEN d ->> 'tipo_edificio' END,
          coalesce(v_servicos, '{}'), CASE WHEN d ->> 'quando' IN ('manha', 'almoco', 'tarde') THEN d ->> 'quando' END,
          nullif(btrim(left(regexp_replace(coalesce(d ->> 'mensagem', ''), '[\x01-\x09\x0B-\x1F\x7F]', ' ', 'g'), 2000)), ''),
          CASE WHEN v_robo THEN 'robo' END, v_ip)
  RETURNING id INTO v_id;
  -- o que parece um robô fica guardado e à vista da equipa, mas não entra no Pipeline
  IF v_robo THEN
    PERFORM public.bmg_beta_entradas_por_ver(f.organization_id);
  ELSE
    PERFORM public.bmg_beta_entrada_tratar(v_id);
  END IF;
  RETURN c_ok;
END;
$function$;

-- ---------- 6. A equipa ----------
CREATE FUNCTION public.bmg_beta_formulario_ligar(p_org uuid, p_ativo boolean, p_privacidade text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_url text := public.bmg_beta_linha(p_privacidade, 500);
BEGIN
  IF NOT public.bmg_beta_pode_editar(p_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services liga a entrada automática.' USING ERRCODE = '42501';
  END IF;
  IF v_url IS NOT NULL AND v_url !~ '^https://[^\s"<>]+$' THEN
    RAISE EXCEPTION 'BMS504: o endereço da política de privacidade tem de começar por https://.' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_beta_formularios AS f (organization_id, codigo, ativo, ligado_em, privacidade_url)
  VALUES (p_org, left(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex'), 16), coalesce(p_ativo, false), CASE WHEN p_ativo THEN now() END, v_url)
  ON CONFLICT (organization_id) DO UPDATE
     SET ativo = excluded.ativo, privacidade_url = excluded.privacidade_url,
         -- voltar a ligar conta a partir de agora; mudar só o endereço não mexe na data
         ligado_em = CASE WHEN excluded.ativo AND NOT f.ativo THEN now() ELSE f.ligado_em END;
END;
$function$;

CREATE FUNCTION public.bmg_beta_entrada_decidir(p_entrada uuid, p_juntar boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_beta_entradas%ROWTYPE;
  v_neg uuid;
BEGIN
  SELECT * INTO e FROM public.bmg_beta_entradas WHERE id = p_entrada;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(e.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services decide o que entra no Pipeline.' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('bmg_beta_entradas:' || e.organization_id::text, 0));
  IF p_juntar THEN
    v_neg := public.bmg_beta_entrada_tratar(e.id);
  ELSE
    UPDATE public.bmg_beta_entradas SET deleted_at = now() WHERE id = e.id AND negocio_id IS NULL AND deleted_at IS NULL;
  END IF;
  PERFORM public.bmg_beta_entradas_por_ver(e.organization_id);
  RETURN v_neg;
END;
$function$;

-- ---------- 7. Os formulários da Olyvia ----------
-- Lê as respostas de um formulário pelos nomes que quem o fez lhes deu. O NIF não se copia.
CREATE FUNCTION public.bmg_beta_submissao_ler(p_valores jsonb, p_form uuid, p_campanha uuid, p_entidade uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c        record;
  v_nome   text; v_apelido text; v_empresa text; v_mail text; v_tel text;
  v_linhas text[] := '{}';
  v_opcoes text := '';
  t        jsonb := p_valores #> '{_meta,tracking}';
BEGIN
  FOR c IN
    SELECT k.key AS chave, lower(coalesce(nullif(q.mapa, ''), k.key)) AS papel, coalesce(q.rotulo, k.key) AS rotulo, coalesce(q.escolha, false) AS escolha,
           btrim(public.bmg_beta_resposta_texto(k.value)) AS valor
      FROM jsonb_each(CASE WHEN jsonb_typeof(p_valores) = 'object' THEN p_valores ELSE '{}'::jsonb END) k
      LEFT JOIN LATERAL (
        SELECT x.* FROM (
          SELECT ff.contact_field_mapping AS mapa, ff.field_label AS rotulo, coalesce(jsonb_typeof(ff.options) = 'array' AND ff.options <> '[]'::jsonb, false) AS escolha, ff.step_number AS passo, ff.sort_order AS pos
            FROM public.form_fields ff WHERE ff.form_id = p_form AND ff.field_key = k.key
          UNION ALL
          SELECT ld.contact_field_mapping, ld.field_label, coalesce(jsonb_typeof(ld.options) = 'array' AND ld.options <> '[]'::jsonb, false), ld.step_number, ld.sort_order
            FROM public.lead_field_definitions ld WHERE ld.campaign_id = p_campanha AND ld.field_key = k.key) x LIMIT 1) q ON true
     WHERE k.key <> '_meta'
     ORDER BY q.passo NULLS LAST, q.pos NULLS LAST, k.key
  LOOP
    CONTINUE WHEN coalesce(c.valor, '') = '' OR c.valor ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      OR concat_ws(' ', c.chave, c.papel, c.rotulo) ~* '(^|[^a-z])(nif|nipc|vat|vat_?number|contribuinte)([^a-z]|$)' OR c.chave ~ '(Nif|NIF|Vat|VAT)([^a-z]|$)';
    IF c.papel IN ('first_name', 'po_nome', 'nome', 'name', 'full_name') THEN v_nome := coalesce(v_nome, c.valor);
    ELSIF c.papel IN ('last_name', 'po_apelido', 'apelido') THEN v_apelido := coalesce(v_apelido, c.valor);
    ELSIF c.papel IN ('email', 'po_email') THEN v_mail := coalesce(v_mail, c.valor);
    ELSIF c.papel IN ('phone', 'po_telefone', 'telefone', 'telemovel') THEN v_tel := coalesce(v_tel, c.valor);
    ELSIF c.papel IN ('company', 'company_name', 'empresa') THEN v_empresa := coalesce(v_empresa, c.valor);
    ELSE
      v_linhas := v_linhas || (c.rotulo || ': ' || c.valor);
      -- só as respostas de escolha dizem o serviço e o tipo: num texto livre, «não quero limpeza» enganava
      IF c.escolha THEN v_opcoes := v_opcoes || ' ' || c.valor; END IF;
    END IF;
  END LOOP;
  IF v_nome IS NULL THEN
    SELECT x.display_name INTO v_nome FROM public.anew_entities x WHERE x.id = p_entidade;
  ELSIF v_apelido IS NOT NULL THEN
    v_nome := v_nome || ' ' || v_apelido;
  END IF;
  IF v_mail IS NULL THEN
    SELECT x.email INTO v_mail FROM public.anew_entity_emails x WHERE x.entity_id = p_entidade ORDER BY x.is_primary DESC NULLS LAST, x.created_at DESC LIMIT 1;
  END IF;
  IF v_tel IS NULL THEN
    SELECT x.phone_number INTO v_tel FROM public.anew_entity_phones x WHERE x.entity_id = p_entidade ORDER BY x.is_primary DESC NULLS LAST, x.created_at DESC LIMIT 1;
  END IF;
  -- um email que não se lê não serve para escrever à pessoa: fica à vista, com o resto das respostas
  IF lower(public.bmg_beta_linha(v_mail, 200)) !~ '^[^@\s?&<>",;:()/\\%]+@[^@\s?&<>",;:()/\\%]+\.[^@\s?&<>",;:()/\\%.]+$' THEN
    v_linhas := v_linhas || ('Email: ' || v_mail);
    v_mail := NULL;
  END IF;
  RETURN jsonb_build_object(
    'nome', public.bmg_beta_linha(v_nome, 200), 'empresa', public.bmg_beta_linha(v_empresa, 200), 'email', lower(public.bmg_beta_linha(v_mail, 200)), 'telefone', public.bmg_beta_linha(v_tel, 40),
    'mensagem', nullif(left(array_to_string(v_linhas, E'\n'), 4000), ''), 'servicos', to_jsonb(public.bmg_beta_servicos_de(v_opcoes)), 'tipo_edificio', public.bmg_beta_tipo_edificio_de(v_opcoes),
    'canal', public.bmg_beta_canal_de(concat_ws(' ', t ->> 'utm_source', t ->> 'utm_medium'), 'formulario'), 'campanha', public.bmg_beta_linha(t ->> 'utm_campaign', 200));
END;
$function$;

-- Cada envio é uma linha nova, mas quem fica a meio e acaba depois muda a sua: é pelas respostas, e não só pela linha, que se sabe o que é novo.
-- Uma linha de antes de se ligar, ou apagada a pedido da pessoa (fica sem respostas), nunca entra.
CREATE FUNCTION public.bmg_beta_entradas_trazer()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  s        record;
  r        jsonb;
  v_id     uuid;
  v_n      integer := 0;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('bmg_beta_entradas_trazer', 0)) THEN
    RETURN 0;
  END IF;
  UPDATE public.bmg_beta_entradas SET ip_resumo = NULL WHERE ip_resumo IS NOT NULL AND created_at < now() - interval '1 day';
  DELETE FROM public.bmg_beta_entradas WHERE por_juntar = 'robo' AND negocio_id IS NULL AND created_at < now() - interval '30 days';

  FOR s IN
    SELECT fs.id, fs.organization_id, fs.field_values, fs.form_id, fs.campaign_id, fs.entity_id, fs.is_complete, fs.updated_at, z.resumo
      FROM public.bmg_beta_formularios f
      CROSS JOIN LATERAL public.bmg_beta_formulario_vivo(f.codigo) v
      JOIN public.form_submissions fs ON fs.organization_id = v.organization_id AND fs.deleted_at IS NULL AND (fs.form_id IS NOT NULL OR fs.campaign_id IS NOT NULL)
       AND fs.created_at >= v.ligado_em AND fs.updated_at > now() - interval '30 days'
       AND jsonb_typeof(fs.field_values) = 'object' AND fs.field_values <> '{}'::jsonb
       -- quem ficou a meio só conta quando já não está a escrever
       AND (fs.is_complete OR fs.updated_at < now() - interval '20 minutes')
      CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(fs.field_values) = 'object' THEN fs.field_values - '_meta' ELSE '{}'::jsonb END AS respostas) y
      CROSS JOIN LATERAL (SELECT md5(y.respostas::text) AS resumo) z
     WHERE y.respostas <> '{}'::jsonb
       AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_entradas e WHERE e.submissao_id = fs.id AND e.submissao_resumo = z.resumo)
     ORDER BY fs.updated_at LIMIT 100
  LOOP
    -- uma que falhe não pode parar as outras, nem desaparecer: fica «por juntar», à vista da equipa
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtextextended('bmg_beta_entradas:' || s.organization_id::text, 0));
      r := public.bmg_beta_submissao_ler(s.field_values, s.form_id, s.campaign_id, s.entity_id);
      -- tinha ficado a meio e acabou agora: é o mesmo pedido, com o resto das respostas
      UPDATE public.bmg_beta_entradas e
         SET submissao_resumo = s.resumo, incompleta = NOT s.is_complete, mensagem = r ->> 'mensagem', tipo_edificio = r ->> 'tipo_edificio',
             servicos = ARRAY(SELECT jsonb_array_elements_text(r -> 'servicos')),
             nome = coalesce(r ->> 'nome', e.nome), empresa = coalesce(r ->> 'empresa', e.empresa), email = coalesce(r ->> 'email', e.email), telefone = coalesce(r ->> 'telefone', e.telefone)
       WHERE e.id = (SELECT x.id FROM public.bmg_beta_entradas x WHERE x.submissao_id = s.id AND x.incompleta AND x.deleted_at IS NULL AND x.created_at > now() - interval '1 day' ORDER BY x.created_at DESC LIMIT 1)
      RETURNING e.id INTO v_id;
      IF v_id IS NULL THEN
        INSERT INTO public.bmg_beta_entradas (organization_id, origem, submissao_id, submissao_resumo, incompleta, canal, campanha, nome, empresa, email, telefone, tipo_edificio, servicos, mensagem, por_juntar)
        VALUES (s.organization_id, 'olyvia', s.id, s.resumo, NOT s.is_complete, r ->> 'canal', r ->> 'campanha', r ->> 'nome', r ->> 'empresa', r ->> 'email', r ->> 'telefone', r ->> 'tipo_edificio',
                ARRAY(SELECT jsonb_array_elements_text(r -> 'servicos')), r ->> 'mensagem', CASE WHEN r ->> 'email' IS NULL AND public.bmg_beta_telefone_chave(r ->> 'telefone') IS NULL THEN 'sem_contacto' END)
        RETURNING id INTO v_id;
      ELSE
        -- o que ela acabou de dizer completa o que ainda estava vazio no negócio
        UPDATE public.bmg_beta_entradas e SET por_juntar = NULL WHERE e.id = v_id AND e.por_juntar = 'sem_contacto' AND (e.email IS NOT NULL OR public.bmg_beta_telefone_chave(e.telefone) IS NOT NULL);
        UPDATE public.bmg_beta_negocios x SET tipo_edificio = coalesce(x.tipo_edificio, e.tipo_edificio), servicos = CASE WHEN cardinality(x.servicos) = 0 THEN e.servicos ELSE x.servicos END,
               -- os contactos, só quando o negócio nasceu deste pedido
               contacto_nome = CASE WHEN e.repetida THEN x.contacto_nome ELSE coalesce(x.contacto_nome, e.nome) END, contacto_email = CASE WHEN e.repetida THEN x.contacto_email ELSE coalesce(x.contacto_email, e.email) END,
               contacto_telefone = CASE WHEN e.repetida THEN x.contacto_telefone ELSE coalesce(x.contacto_telefone, e.telefone) END
          FROM public.bmg_beta_entradas e WHERE e.id = v_id AND x.id = e.negocio_id AND x.fase IN ('lead', 'qualificacao');
      END IF;
      IF EXISTS (SELECT 1 FROM public.bmg_beta_entradas e WHERE e.id = v_id AND e.por_juntar IS NULL AND e.negocio_id IS NULL AND e.deleted_at IS NULL) THEN
        PERFORM public.bmg_beta_entrada_tratar(v_id);
      END IF;
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'BMG: o formulário % não entrou no Pipeline: %', s.id, SQLERRM;
      -- uma espera ou um cruzamento na base passa sozinho: a próxima volta, daqui a 2 minutos, tenta outra vez
      IF SQLSTATE NOT IN ('40001', '40P01', '55P03') THEN
        INSERT INTO public.bmg_beta_entradas (organization_id, origem, submissao_id, submissao_resumo, canal, nome, email, telefone, por_juntar)
        VALUES (s.organization_id, 'olyvia', s.id, s.resumo, 'formulario', (SELECT public.bmg_beta_linha(x.display_name, 200) FROM public.anew_entities x WHERE x.id = s.entity_id),
                (SELECT lower(public.bmg_beta_linha(x.email, 200)) FROM public.anew_entity_emails x WHERE x.entity_id = s.entity_id ORDER BY x.is_primary DESC NULLS LAST, x.created_at DESC LIMIT 1),
                (SELECT public.bmg_beta_linha(x.phone_number, 40) FROM public.anew_entity_phones x WHERE x.entity_id = s.entity_id ORDER BY x.is_primary DESC NULLS LAST, x.created_at DESC LIMIT 1), 'erro')
        ON CONFLICT DO NOTHING;
      END IF;
    END;
    v_id := NULL;
  END LOOP;
  PERFORM public.bmg_beta_entradas_por_ver(f.organization_id) FROM public.bmg_beta_formularios f;
  UPDATE public.bmg_beta_formularios SET verificado_em = now() WHERE ativo;
  RETURN v_n;
END;
$function$;

-- ---------- 8. Permissões ----------
REVOKE ALL ON FUNCTION public.bmg_beta_telefone_chave(text), public.bmg_beta_linha(text, integer), public.bmg_beta_servicos_de(text), public.bmg_beta_tipo_edificio_de(text), public.bmg_beta_canal_de(text, text),
  public.bmg_beta_resposta_texto(jsonb), public.bmg_beta_entrada_avisar(uuid, boolean), public.bmg_beta_entradas_por_ver(uuid), public.bmg_beta_entrada_tratar(uuid), public.bmg_beta_trg_negocio_avisos(), public.bmg_beta_formulario_vivo(text),
  public.bmg_beta_submissao_ler(jsonb, uuid, uuid, uuid), public.bmg_beta_entradas_trazer() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_formulario_ligar(uuid, boolean, text), public.bmg_beta_entrada_decidir(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_formulario_ligar(uuid, boolean, text), public.bmg_beta_entrada_decidir(uuid, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_beta_contacto_ver(text), public.bmg_beta_contacto_enviar(text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bmg_beta_contacto_ver(text), public.bmg_beta_contacto_enviar(text, jsonb) TO anon, authenticated, service_role;

-- ---------- 9. Ensaio com dados inventados, desfeito no fim ----------
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_cod text; v_neg uuid; v_ent uuid; v_pes uuid; v_sub uuid; r jsonb; v_ok boolean; i integer;
  v_base jsonb := '{"nome":"ENSAIO LEADS","telefone":"+351 919 000 001","email":"Ensaio.Leads@Exemplo.invalid","empresa":"ENSAIO LEADS LDA","tipo_edificio":"escola","servicos":["limpeza","inventado"],"quando":"manha","mensagem":"Olá"}';
BEGIN
  SELECT m.organization_id, u.auth_user_id INTO v_org, v_user
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'E0: não há ninguém na BMG Services para o ensaio.'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    PERFORM public.bmg_beta_formulario_ligar(v_org, true, 'https://exemplo.invalid/privacidade');
    SELECT f.codigo INTO v_cod FROM public.bmg_beta_formularios f WHERE f.organization_id = v_org;

    -- o visitante, sem sessão
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    PERFORM set_config('request.headers', '{"cf-connecting-ip":"192.0.2.1"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_formulario_ligar(v_org, false); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E1: um visitante desligou a página'; END IF;
    IF public.bmg_beta_contacto_ver(v_cod) ->> 'privacidade_url' IS NULL THEN RAISE EXCEPTION 'E2: a página não abre'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contacto_enviar('0000000000000000', v_base); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E3: aceitou um código errado'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contacto_enviar(v_cod, v_base || '{"pedido_id":"00000000-0000-4000-8000-000000000001","telefone":"123"}'); EXCEPTION WHEN invalid_parameter_value THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E4: aceitou um telefone incompleto'; END IF;

    r := public.bmg_beta_contacto_enviar(v_cod, v_base || '{"pedido_id":"00000000-0000-4000-8000-000000000001"}');
    PERFORM public.bmg_beta_contacto_enviar(v_cod, v_base || '{"pedido_id":"00000000-0000-4000-8000-000000000001"}');
    SELECT x.id INTO v_neg FROM public.bmg_beta_negocios x WHERE x.organization_id = v_org AND x.titulo = 'ENSAIO LEADS LDA';
    IF r <> '{"recebido":true}'::jsonb OR (SELECT count(*) FROM public.bmg_beta_entradas e WHERE e.negocio_id = v_neg) <> 1
       OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_negocios x WHERE x.id = v_neg AND x.fase = 'lead' AND x.canal = 'site' AND x.tipo_edificio = 'escola' AND x.servicos = ARRAY['limpeza'] AND x.entradas = 1 AND x.contacto_email = 'ensaio.leads@exemplo.invalid') THEN
      RAISE EXCEPTION 'E5: a lead não entrou como devia';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.notifications z WHERE z.entity_id = v_neg AND z.type = 'bmg_beta_lead' AND NOT z.is_resolved) THEN RAISE EXCEPTION 'E6: ninguém foi avisado'; END IF;

    -- a mesma pessoa, com o número escrito de outra maneira, fica no mesmo negócio e não muda os contactos
    PERFORM public.bmg_beta_contacto_enviar(v_cod, '{"pedido_id":"00000000-0000-4000-8000-000000000002","nome":"ENSAIO LEADS B","telefone":"919000001","email":"outro@exemplo.invalid","utm_source":"instagram"}');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_negocios x WHERE x.id = v_neg AND x.entradas = 2 AND x.contacto_email = 'ensaio.leads@exemplo.invalid')
       OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_entradas e WHERE e.negocio_id = v_neg AND e.repetida AND e.canal = 'redes') THEN RAISE EXCEPTION 'E7: o segundo pedido não se juntou'; END IF;

    -- um robô não entra no Pipeline, mas fica à vista
    PERFORM public.bmg_beta_contacto_enviar(v_cod, '{"pedido_id":"00000000-0000-4000-8000-000000000003","nome":"ENSAIO LEADS ROBO","telefone":"919000003","nao_preencher":"x"}');
    SELECT e.id INTO v_ent FROM public.bmg_beta_entradas e WHERE e.organization_id = v_org AND e.nome = 'ENSAIO LEADS ROBO' AND e.por_juntar = 'robo' AND e.negocio_id IS NULL;
    IF v_ent IS NULL THEN RAISE EXCEPTION 'E8: o robô não ficou guardado à parte'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.notifications z WHERE z.organization_id = v_org AND z.type = 'bmg_beta_entrada_por_ver' AND NOT z.is_resolved) THEN RAISE EXCEPTION 'E8b: ninguém soube do que ficou por decidir'; END IF;

    v_ok := false;
    BEGIN
      FOR i IN 4..9 LOOP
        PERFORM public.bmg_beta_contacto_enviar(v_cod, jsonb_build_object('pedido_id', '00000000-0000-4000-8000-00000000000' || i, 'nome', 'ENSAIO LEADS', 'telefone', '91900000' || i));
      END LOOP;
    EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E9: não há limite por endereço'; END IF;

    v_ok := false;
    BEGIN PERFORM public.bmg_beta_entrada_decidir(v_ent, true); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E10: um visitante decidiu o que entra'; END IF;

    -- a equipa
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    IF public.bmg_beta_entrada_decidir(v_ent, true) IS NULL THEN RAISE EXCEPTION 'E11: não juntou o que a equipa aproveitou'; END IF;
    IF EXISTS (SELECT 1 FROM public.notifications z WHERE z.organization_id = v_org AND z.type = 'bmg_beta_entrada_por_ver' AND NOT z.is_resolved) THEN RAISE EXCEPTION 'E11b: o aviso do que estava por decidir não se resolveu'; END IF;
    UPDATE public.bmg_beta_negocios SET chamadas = coalesce(chamadas, 0) + 1 WHERE id = v_neg;
    IF EXISTS (SELECT 1 FROM public.notifications z WHERE z.entity_id = v_neg AND NOT z.is_resolved) THEN RAISE EXCEPTION 'E12: ligou-se e o aviso ficou por resolver'; END IF;
    PERFORM public.bmg_beta_formulario_ligar(v_org, false);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contacto_ver(v_cod); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E13: a página desligada continua a abrir'; END IF;

    -- os formulários da Olyvia: ler as respostas e correr a tarefa
    r := public.bmg_beta_submissao_ler('{"first_name":"Ana","last_name":"Ensaio","email":"A@Exemplo.invalid","phone":"919 000 009","nif":"000000000","nif_empresa":"000000000","elevator":"dois","notas":"Tem dois pisos","_meta":{"tracking":{"utm_source":"facebook","utm_campaign":"Natal"}}}', NULL, NULL, NULL);
    IF r ->> 'nome' <> 'Ana Ensaio' OR r ->> 'email' <> 'a@exemplo.invalid' OR r ->> 'canal' <> 'redes' OR r ->> 'campanha' <> 'Natal' OR r ->> 'mensagem' <> E'elevator: dois\nnotas: Tem dois pisos' THEN RAISE EXCEPTION 'E14: %', r; END IF;
    IF public.bmg_beta_servicos_de('Limpeza, Portaria') <> ARRAY['limpeza', 'concierge'] OR public.bmg_beta_tipo_edificio_de('Clínica dentária') <> 'saude' THEN RAISE EXCEPTION 'E15: não reconheceu os serviços ou o tipo'; END IF;
    -- um formulário inventado, do princípio ao fim. Se esta base não deixar criar um, salta-se só esta parte
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    PERFORM public.bmg_beta_formulario_ligar(v_org, true);
    BEGIN
      INSERT INTO public.anew_entities (type, display_name, status, organization_id) VALUES ('person', 'ENSAIO LEADS FORM', 'active', v_org) RETURNING id INTO v_pes;
      INSERT INTO public.forms (name, slug) VALUES ('ENSAIO LEADS', 'ensaio-leads-' || v_pes::text) RETURNING id INTO v_ent;
      INSERT INTO public.form_submissions (organization_id, root_organization_id, entity_id, form_id, target_type, target_id, field_values, status, is_complete)
      VALUES (v_org, v_org, v_pes, v_ent, 'lead', v_pes, '{"first_name":"ENSAIO LEADS FORM","phone":"919 000 021","notas":"Olá"}', 'completed', true) RETURNING id INTO v_sub;
    EXCEPTION WHEN OTHERS THEN
      v_sub := NULL;
      RAISE NOTICE 'O ensaio do formulário da Olyvia não se fez nesta base: %', SQLERRM;
    END;
    PERFORM public.bmg_beta_entradas_trazer();
    PERFORM public.bmg_beta_entradas_trazer();
    IF v_sub IS NOT NULL AND (SELECT count(*) FROM public.bmg_beta_entradas e JOIN public.bmg_beta_negocios x ON x.id = e.negocio_id WHERE e.submissao_id = v_sub AND x.titulo = 'ENSAIO LEADS FORM' AND x.canal = 'formulario') <> 1 THEN
      RAISE EXCEPTION 'E17: o formulário da Olyvia não virou lead: %', (SELECT string_agg(coalesce(e.por_juntar, 'sem negócio'), ', ') FROM public.bmg_beta_entradas e WHERE e.submissao_id = v_sub);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_formularios f WHERE f.organization_id = v_org AND f.verificado_em IS NOT NULL) THEN RAISE EXCEPTION 'E18: a leitura dos formulários não ficou marcada'; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.headers', '', true);
  IF EXISTS (SELECT 1 FROM public.bmg_beta_negocios WHERE titulo LIKE 'ENSAIO LEADS%') OR EXISTS (SELECT 1 FROM public.bmg_beta_entradas) THEN RAISE EXCEPTION 'E16: o ensaio deixou dados'; END IF;
END;
$ensaio$;

SELECT cron.schedule('bmg-beta-entradas', '*/2 * * * *', $cron$SELECT public.bmg_beta_entradas_trazer()$cron$);

DO $verificar$
BEGIN
  IF has_table_privilege('anon', 'public.bmg_beta_entradas', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_entradas', 'INSERT')
     OR has_column_privilege('authenticated', 'public.bmg_beta_entradas', 'ip_resumo', 'SELECT') OR has_column_privilege('authenticated', 'public.bmg_beta_formularios', 'sal', 'SELECT')
     OR has_table_privilege('anon', 'public.bmg_beta_formularios', 'SELECT')
     OR has_function_privilege('anon', 'public.bmg_beta_formulario_ligar(uuid,boolean,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.bmg_beta_entrada_decidir(uuid,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_entradas_por_ver(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_entrada_tratar(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_submissao_ler(jsonb,uuid,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_formulario_vivo(text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_entradas_trazer()', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.bmg_beta_contacto_enviar(text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões não ficaram como deviam.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-beta-entradas') THEN
    RAISE EXCEPTION 'V2: a tarefa que traz os formulários não ficou marcada.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
