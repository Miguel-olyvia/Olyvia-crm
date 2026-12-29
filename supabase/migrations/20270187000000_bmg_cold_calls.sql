-- ==============================================================================
-- 20270187000000 — BMG Beta: cold calls com contactos do Apollo (29/12/2026)
-- ==============================================================================
-- Pedido: «uma sub-área para cold calls, onde vamos ligar o Apollo […] para obter contactos qualificados».
-- 1. bmg_beta_frios: a lista de quem se vai chamar. Vem do Apollo (função bmg-apollo) ou escreve-se à mão. Só a BMG Services a lê.
-- 2. bmg_beta_frios_chamadas: cada chamada, quem a fez e o que deu. Quem tem interesse passa ao Pipeline como lead.
-- 3. bmg_beta_apollo_gastos: os créditos do Apollo gastos em cada contacto, com um limite por mês (300, muda quem gere os prémios).
--    Reserva-se antes de pedir ao Apollo e acerta-se depois: dois pedidos ao mesmo tempo não passam o limite.
-- Quem pede para não voltar a ser contactado fica na lista só para não voltar a entrar: o email e as notas apagam-se, e do email fica
--    só uma impressão digital (sha256) para se reconhecer. Vale para todas as linhas com o mesmo telefone ou email.
-- Só entra quem tem a permissão do comercial (bmg.comercial.ver) na BMG Services, ou o administrador.
-- A chave do Apollo não passa por aqui: é um segredo das funções (APOLLO_API_KEY).
-- Não apaga nem altera dados que já existam.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- Desfazer: DROP das funções bmg_beta_frio*, bmg_beta_apollo* e das quatro tabelas.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_premios_pode(uuid)') IS NULL THEN RAISE EXCEPTION 'G1: falta correr primeiro a parte dos prémios.'; END IF;
  IF to_regclass('public.bmg_beta_frios') IS NOT NULL THEN RAISE EXCEPTION 'G2: esta migração já correu.'; END IF;
END;
$guardas$;

CREATE TABLE public.bmg_beta_frios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  apollo_id        text NULL CHECK (apollo_id ~ '^[A-Za-z0-9]{8,64}$'),
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  cargo            text NULL CHECK (length(cargo) <= 200),
  empresa          text NULL CHECK (length(empresa) <= 200),
  empresa_site     text NULL CHECK (length(empresa_site) <= 300),
  empresa_telefone text NULL CHECK (length(empresa_telefone) <= 40),
  setor            text NULL CHECK (length(setor) <= 200),
  trabalhadores    integer NULL CHECK (trabalhadores >= 0),
  cidade           text NULL CHECK (length(cidade) <= 200),
  telefone         text NULL CHECK (length(telefone) <= 40),
  email            text NULL CHECK (length(email) <= 200),
  linkedin         text NULL CHECK (linkedin ~ '^https?://' AND length(linkedin) <= 300),
  notas            text NULL CHECK (length(notas) <= 2000),
  estado           text NOT NULL DEFAULT 'por_ligar' CHECK (estado IN ('por_ligar', 'a_tentar', 'voltar', 'interessado', 'sem_interesse', 'nao_ligar')),
  chamadas         integer NOT NULL DEFAULT 0 CHECK (chamadas >= 0),
  ultima_chamada_em timestamptz NULL,
  proximo_contacto date NULL,
  negocio_id       uuid NULL REFERENCES public.bmg_beta_negocios (id) ON DELETE SET NULL,
  /* o contacto no Apollo: tem_* é o que a procura diz que existe; pedido_id é o pedido do telemóvel, que chega minutos depois, e reserva_id os créditos que lhe tocam */
  tem_email        boolean NULL,
  tem_telemovel    boolean NULL,
  revelado_em      timestamptz NULL,
  telemovel        text NOT NULL DEFAULT 'nao_pedido' CHECK (telemovel IN ('nao_pedido', 'a_chegar', 'chegou', 'nao_ha')),
  pedido_id        text NULL CHECK (pedido_id ~ '^-?[0-9]{1,20}$'),
  reserva_id       uuid NULL,
  email_chave      text NULL,
  criado_por       uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz NULL
);
CREATE UNIQUE INDEX bmg_beta_frios_apollo_idx ON public.bmg_beta_frios (organization_id, apollo_id) WHERE apollo_id IS NOT NULL;
CREATE INDEX bmg_beta_frios_org_idx ON public.bmg_beta_frios (organization_id, estado) WHERE deleted_at IS NULL;

CREATE TABLE public.bmg_beta_frios_chamadas (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  frio_id         uuid NOT NULL REFERENCES public.bmg_beta_frios (id) ON DELETE CASCADE,
  resultado       text NOT NULL CHECK (resultado IN ('nao_atendeu', 'voltar', 'interessado', 'sem_interesse', 'nao_ligar')),
  nota            text NULL CHECK (length(nota) <= 1000),
  quem            uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  quem_nome       text NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bmg_beta_frios_chamadas_frio_idx ON public.bmg_beta_frios_chamadas (frio_id, created_at DESC);
CREATE INDEX bmg_beta_frios_chamadas_org_idx ON public.bmg_beta_frios_chamadas (organization_id, created_at DESC);

CREATE TABLE public.bmg_beta_apollo_gastos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  frio_id         uuid NULL REFERENCES public.bmg_beta_frios (id) ON DELETE SET NULL,
  quem            uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  creditos        integer NOT NULL CHECK (creditos BETWEEN 0 AND 9),
  acertado        boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bmg_beta_apollo_gastos_mes_idx ON public.bmg_beta_apollo_gastos (organization_id, created_at);

CREATE TABLE public.bmg_beta_apollo_limites (
  organization_id uuid PRIMARY KEY REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  por_mes         integer NOT NULL CHECK (por_mes BETWEEN 0 AND 100000),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL
);

CREATE FUNCTION public.bmg_beta_frios_pode(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(public.bmg_beta_pode_editar(p_org)
     AND (public.is_system_admin_user((SELECT auth.uid())) OR public.has_anew_permission_in_org((SELECT auth.uid()), 'bmg.comercial.ver', p_org)), false)
$function$;

ALTER TABLE public.bmg_beta_frios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_frios_chamadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_apollo_gastos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_apollo_limites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_frios, public.bmg_beta_frios_chamadas, public.bmg_beta_apollo_gastos, public.bmg_beta_apollo_limites FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_beta_frios, public.bmg_beta_frios_chamadas TO authenticated;
GRANT SELECT ON public.bmg_beta_frios TO service_role;
CREATE POLICY bmg_beta_frios_ler ON public.bmg_beta_frios FOR SELECT TO authenticated USING (public.bmg_beta_frios_pode(organization_id));
CREATE POLICY bmg_beta_frios_chamadas_ler ON public.bmg_beta_frios_chamadas FOR SELECT TO authenticated USING (public.bmg_beta_frios_pode(organization_id));
COMMENT ON TABLE public.bmg_beta_frios IS 'BMG Beta: contactos para cold calls, do Apollo ou escritos à mão. Escreve-se só pelas funções bmg_beta_frio*.';

/* Os créditos deste mês (Lisboa) e o limite. */
CREATE FUNCTION public.bmg_beta_apollo_conta(p_org uuid, OUT gastos integer, OUT limite integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce((SELECT sum(g.creditos) FROM public.bmg_beta_apollo_gastos g
                    WHERE g.organization_id = p_org AND g.created_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon') AT TIME ZONE 'Europe/Lisbon'), 0)::integer,
         coalesce((SELECT l.por_mes FROM public.bmg_beta_apollo_limites l WHERE l.organization_id = p_org), 300)
$function$;

CREATE FUNCTION public.bmg_beta_frios_estado(p_org uuid)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c record;
BEGIN
  IF NOT public.bmg_beta_frios_pode(p_org) THEN RAISE EXCEPTION 'BMS104: as cold calls são da BMG Services.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.bmg_beta_apollo_conta(p_org);
  RETURN json_build_object('gastos', c.gastos, 'limite', c.limite, 'pode_limite', public.bmg_beta_premios_pode(p_org),
    'hoje', (SELECT count(*) FROM public.bmg_beta_frios_chamadas x WHERE x.organization_id = p_org AND x.created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Lisbon') AT TIME ZONE 'Europe/Lisbon'));
END;
$function$;

CREATE FUNCTION public.bmg_beta_frios_limite(p_org uuid, p_limite integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NOT public.bmg_beta_frios_pode(p_org) OR NOT public.bmg_beta_premios_pode(p_org) THEN RAISE EXCEPTION 'BMS104: só o administrador muda o limite.' USING ERRCODE = '42501'; END IF;
  IF p_limite IS NULL OR p_limite NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'BMS640: o limite não está certo.' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.bmg_beta_apollo_limites (organization_id, por_mes, updated_by) VALUES (p_org, p_limite, public.bmg_beta_premios_utilizador())
  ON CONFLICT (organization_id) DO UPDATE SET por_mes = EXCLUDED.por_mes, updated_by = EXCLUDED.updated_by, updated_at = now();
END;
$function$;

CREATE FUNCTION public.bmg_beta_frios_email_chave(p_email text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$ SELECT encode(sha256(convert_to(nullif(lower(btrim(p_email)), ''), 'UTF8')), 'hex') $function$;

/* Alguém com este telefone ou este email pediu para não ser contactado? */
CREATE FUNCTION public.bmg_beta_frios_bloqueado(p_org uuid, p_menos uuid, p_telefone text, p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bmg_beta_frios f WHERE f.organization_id = p_org AND f.estado = 'nao_ligar' AND f.id IS DISTINCT FROM p_menos
                    AND (public.bmg_beta_telefone_chave(f.telefone) = public.bmg_beta_telefone_chave(p_telefone) OR f.email_chave = public.bmg_beta_frios_email_chave(p_email)))
$function$;

/* Criar ou corrigir um contacto à mão. */
CREATE FUNCTION public.bmg_beta_frio_gravar(p_org uuid, p_id uuid, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_nome text := nullif(btrim(coalesce(p_dados ->> 'nome', '')), '');
  v_emp  text := nullif(btrim(coalesce(p_dados ->> 'empresa', '')), '');
  v_tel  text := nullif(btrim(coalesce(p_dados ->> 'telefone', '')), '');
  v_mail text := nullif(lower(btrim(coalesce(p_dados ->> 'email', ''))), '');
  v_id   uuid;
BEGIN
  IF NOT public.bmg_beta_frios_pode(p_org) THEN RAISE EXCEPTION 'BMS104: as cold calls são da BMG Services.' USING ERRCODE = '42501'; END IF;
  IF v_nome IS NULL THEN RAISE EXCEPTION 'BMS641: falta o nome.' USING ERRCODE = '23514'; END IF;
  IF p_id IS NULL AND v_tel IS NULL THEN RAISE EXCEPTION 'BMS641: falta o telefone.' USING ERRCODE = '23514'; END IF;
  IF v_tel IS NOT NULL AND public.bmg_beta_telefone_chave(v_tel) IS NULL THEN RAISE EXCEPTION 'BMS641: o telefone não parece certo.' USING ERRCODE = '23514'; END IF;
  IF v_mail IS NOT NULL AND v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN RAISE EXCEPTION 'BMS641: o email não parece certo.' USING ERRCODE = '23514'; END IF;
  IF public.bmg_beta_frios_bloqueado(p_org, p_id, v_tel, v_mail) THEN RAISE EXCEPTION 'BMS642: esta pessoa pediu para não voltar a ser contactada.' USING ERRCODE = '23514'; END IF;
  IF p_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.bmg_beta_frios f WHERE f.organization_id = p_org AND f.deleted_at IS NULL AND public.bmg_beta_telefone_chave(f.telefone) = public.bmg_beta_telefone_chave(v_tel)) THEN
      RAISE EXCEPTION 'BMS643: este telefone já está na lista.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_beta_frios (organization_id, nome, empresa, cargo, telefone, email, notas, criado_por)
    VALUES (p_org, left(v_nome, 200), left(v_emp, 200), left(nullif(btrim(p_dados ->> 'cargo'), ''), 200), v_tel, v_mail, left(nullif(btrim(p_dados ->> 'notas'), ''), 2000), public.bmg_beta_premios_utilizador())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.bmg_beta_frios SET nome = left(v_nome, 200), empresa = left(v_emp, 200), cargo = left(nullif(btrim(p_dados ->> 'cargo'), ''), 200), telefone = v_tel, email = v_mail,
           notas = left(nullif(btrim(p_dados ->> 'notas'), ''), 2000), updated_at = now()
     WHERE id = p_id AND organization_id = p_org AND deleted_at IS NULL AND estado <> 'nao_ligar' RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'BMS644: este contacto já não se pode mudar.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  RETURN v_id;
END;
$function$;

/* Tirar da lista. Quem pediu para não ser contactado não se tira: é o que impede de voltar a entrar. */
CREATE FUNCTION public.bmg_beta_frio_tirar(p_org uuid, p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NOT public.bmg_beta_frios_pode(p_org) THEN RAISE EXCEPTION 'BMS104: as cold calls são da BMG Services.' USING ERRCODE = '42501'; END IF;
  UPDATE public.bmg_beta_frios SET deleted_at = now(), updated_at = now() WHERE id = p_id AND organization_id = p_org AND deleted_at IS NULL AND estado <> 'nao_ligar';
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS644: este contacto não se pode tirar.' USING ERRCODE = 'P0002'; END IF;
END;
$function$;

/* O que deu a chamada. Com interesse, cria a lead (ou liga à que já lá está) e devolve o negócio. */
CREATE FUNCTION public.bmg_beta_frio_chamada(p_org uuid, p_id uuid, p_resultado text, p_nota text, p_volta date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f      public.bmg_beta_frios;
  v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_eu   uuid := public.bmg_beta_premios_utilizador();
  v_nota text := left(nullif(btrim(coalesce(p_nota, '')), ''), 1000);
  v_neg  uuid;
  v_ids  uuid[];
BEGIN
  IF NOT public.bmg_beta_frios_pode(p_org) THEN RAISE EXCEPTION 'BMS104: as cold calls são da BMG Services.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO f FROM public.bmg_beta_frios x WHERE x.id = p_id AND x.organization_id = p_org AND x.deleted_at IS NULL FOR UPDATE;
  -- a quem já tem interesse só falta poder dizer que afinal não quer ser contactado
  IF NOT FOUND OR f.estado = 'nao_ligar' OR (f.estado = 'interessado' AND p_resultado IS DISTINCT FROM 'nao_ligar') THEN RAISE EXCEPTION 'BMS644: este contacto já foi tratado.' USING ERRCODE = '23514'; END IF;
  IF p_resultado IS NULL OR p_resultado NOT IN ('nao_atendeu', 'voltar', 'interessado', 'sem_interesse', 'nao_ligar') THEN RAISE EXCEPTION 'BMS645: escolhe como correu.' USING ERRCODE = '23514'; END IF;
  IF p_resultado IN ('nao_atendeu', 'voltar') AND (p_volta IS NULL OR p_volta < v_hoje OR p_volta > v_hoje + 366) THEN RAISE EXCEPTION 'BMS645: escolhe o dia em que se volta a ligar.' USING ERRCODE = '23514'; END IF;

  IF p_resultado = 'interessado' THEN
    PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_frios:' || p_org::text));
    SELECT n.id INTO v_neg FROM public.bmg_beta_negocios n
     WHERE n.organization_id = p_org AND n.deleted_at IS NULL AND n.fase NOT IN ('em_servico', 'perdido')
       AND (public.bmg_beta_telefone_chave(n.contacto_telefone) = public.bmg_beta_telefone_chave(f.telefone) OR lower(btrim(n.contacto_email)) = lower(f.email))
     ORDER BY n.updated_at DESC, n.id LIMIT 1;
    IF v_neg IS NULL THEN
      INSERT INTO public.bmg_beta_negocios (organization_id, titulo, contacto_nome, contacto_email, contacto_telefone, servicos, fase, canal, notas, entrada_em, entradas, created_by)
      VALUES (p_org, coalesce(f.empresa, f.nome), f.nome, f.email, coalesce(f.telefone, f.empresa_telefone), '{}', 'lead', 'direto',
              left('Veio de uma cold call.' || coalesce(' ' || f.cargo || '.', '') || coalesce(E'\n' || v_nota, '') || coalesce(E'\n' || f.notas, ''), 4000), now(), 1, v_eu)
      RETURNING id INTO v_neg;
    ELSE
      UPDATE public.bmg_beta_negocios SET notas = left(coalesce(notas || E'\n', '') || 'Cold call: tem interesse.' || coalesce(' ' || v_nota, ''), 4000), updated_at = now() WHERE id = v_neg;
    END IF;
  END IF;

  INSERT INTO public.bmg_beta_frios_chamadas (organization_id, frio_id, resultado, nota, quem, quem_nome)
  VALUES (p_org, f.id, p_resultado, CASE WHEN p_resultado <> 'nao_ligar' THEN v_nota END, v_eu, (SELECT u.name FROM public.anew_users u WHERE u.id = v_eu));
  UPDATE public.bmg_beta_frios SET
         estado = CASE p_resultado WHEN 'nao_atendeu' THEN 'a_tentar' ELSE p_resultado END, chamadas = chamadas + 1, ultima_chamada_em = now(), updated_at = now(),
         proximo_contacto = CASE WHEN p_resultado IN ('nao_atendeu', 'voltar') THEN p_volta END, negocio_id = coalesce(v_neg, negocio_id)
   WHERE id = f.id;
  IF p_resultado = 'nao_ligar' THEN
    -- a mesma pessoa pode estar mais vezes na lista: vale para todas as linhas com o número ou o email dela
    SELECT array_agg(x.id) INTO v_ids FROM public.bmg_beta_frios x
     WHERE x.organization_id = p_org AND (x.id = f.id OR public.bmg_beta_telefone_chave(x.telefone) = public.bmg_beta_telefone_chave(f.telefone) OR lower(btrim(x.email)) = lower(btrim(f.email)));
    -- um telemóvel que vinha a caminho já não interessa, mas os créditos podem ter sido gastos: ficam a contar
    UPDATE public.bmg_beta_apollo_gastos SET acertado = true WHERE id IN (SELECT x.reserva_id FROM public.bmg_beta_frios x WHERE x.id = ANY (v_ids)) AND NOT acertado;
    -- fica só o que é preciso para não voltar a ligar: o nome, a empresa, o número e a impressão digital do email
    UPDATE public.bmg_beta_frios SET estado = 'nao_ligar', proximo_contacto = NULL, email_chave = coalesce(public.bmg_beta_frios_email_chave(email), email_chave), email = NULL, notas = NULL, linkedin = NULL, cargo = NULL, cidade = NULL,
           pedido_id = NULL, reserva_id = NULL, telemovel = CASE telemovel WHEN 'a_chegar' THEN 'nao_ha' ELSE telemovel END, updated_at = now()
     WHERE id = ANY (v_ids);
    UPDATE public.bmg_beta_frios_chamadas SET nota = NULL WHERE frio_id = ANY (v_ids);
  END IF;
  RETURN v_neg;
END;
$function$;

-- ---------- Só para a função bmg-apollo (service_role) ----------
/* Junta à lista as pessoas escolhidas na procura. Quem já lá está, ou pediu para não ser contactado, não entra outra vez; quem se tinha tirado volta. */
CREATE FUNCTION public.bmg_beta_frios_juntar(p_org uuid, p_auth uuid, p_pessoas jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  INSERT INTO public.bmg_beta_frios AS f (organization_id, apollo_id, nome, cargo, empresa, tem_email, tem_telemovel, criado_por)
  SELECT DISTINCT ON (x ->> 'id') p_org, x ->> 'id', left(btrim(x ->> 'nome'), 200), left(nullif(btrim(x ->> 'cargo'), ''), 200), left(nullif(btrim(x ->> 'empresa'), ''), 200),
         (x ->> 'tem_email')::boolean, (x ->> 'tem_telemovel')::boolean, (SELECT u.id FROM public.anew_users u WHERE u.auth_user_id = p_auth AND u.deleted_at IS NULL LIMIT 1)
    FROM jsonb_array_elements(p_pessoas) x
   ORDER BY x ->> 'id'
  ON CONFLICT (organization_id, apollo_id) WHERE apollo_id IS NOT NULL
  DO UPDATE SET deleted_at = NULL, updated_at = now() WHERE f.deleted_at IS NOT NULL AND f.estado <> 'nao_ligar';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

/* Antes de gastar: vê o limite e reserva. Devolve o contacto no Apollo e a reserva. */
CREATE FUNCTION public.bmg_beta_apollo_reservar(p_org uuid, p_auth uuid, p_frio uuid, p_creditos integer)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f   public.bmg_beta_frios;
  c   record;
  v_r uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_apollo:' || p_org::text));
  SELECT * INTO f FROM public.bmg_beta_frios x WHERE x.id = p_frio AND x.organization_id = p_org AND x.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR f.apollo_id IS NULL OR f.estado = 'nao_ligar' THEN RAISE EXCEPTION 'BMS646: este contacto não vem do Apollo.' USING ERRCODE = '23514'; END IF;
  IF p_creditos IS NULL OR p_creditos NOT IN (1, 9) THEN RAISE EXCEPTION 'BMS646: pedido inválido.' USING ERRCODE = '23514'; END IF;
  IF p_creditos = 1 AND f.revelado_em IS NOT NULL THEN RAISE EXCEPTION 'BMS647: este contacto já foi pedido.' USING ERRCODE = '23514'; END IF;
  IF p_creditos = 9 AND f.telemovel <> 'nao_pedido' THEN RAISE EXCEPTION 'BMS647: o telemóvel já foi pedido.' USING ERRCODE = '23514'; END IF;
  -- um pedido ainda por acertar há menos de 2 minutos: alguém carregou duas vezes
  IF EXISTS (SELECT 1 FROM public.bmg_beta_apollo_gastos g WHERE g.frio_id = f.id AND NOT g.acertado AND g.created_at > now() - interval '2 minutes') THEN
    RAISE EXCEPTION 'BMS647: este contacto já está a ser pedido.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO c FROM public.bmg_beta_apollo_conta(p_org);
  IF c.gastos + p_creditos > c.limite THEN RAISE EXCEPTION 'BMS648: chegaste ao limite de % créditos deste mês.', c.limite USING ERRCODE = '23514'; END IF;
  INSERT INTO public.bmg_beta_apollo_gastos (organization_id, frio_id, quem, creditos)
  VALUES (p_org, f.id, (SELECT u.id FROM public.anew_users u WHERE u.auth_user_id = p_auth AND u.deleted_at IS NULL LIMIT 1), p_creditos) RETURNING id INTO v_r;
  RETURN json_build_object('reserva', v_r, 'apollo_id', f.apollo_id);
END;
$function$;

/* O Apollo recusou o pedido: não gastou nada. */
CREATE FUNCTION public.bmg_beta_apollo_devolver(p_reserva uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $function$ UPDATE public.bmg_beta_apollo_gastos SET creditos = 0, acertado = true WHERE id = p_reserva AND NOT acertado $function$;

/* O que o Apollo respondeu. Com p_pedido, o telemóvel ainda vem a caminho e a reserva espera por ele. Com 9 créditos e sem número não se sabe
   o que aconteceu ao telemóvel: conta-se como gasto e pode-se pedir outra vez.
   Devolve true quando a pessoa já tinha pedido para não ser contactada: nesse caso não se guarda nada do que veio. */
CREATE FUNCTION public.bmg_beta_apollo_guardar(p_reserva uuid, p_dados jsonb, p_creditos integer, p_pedido text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  g public.bmg_beta_apollo_gastos;
  f public.bmg_beta_frios;
BEGIN
  SELECT * INTO g FROM public.bmg_beta_apollo_gastos x WHERE x.id = p_reserva AND NOT x.acertado FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS647: este pedido já foi guardado.' USING ERRCODE = '23514'; END IF;
  SELECT * INTO f FROM public.bmg_beta_frios x WHERE x.id = g.frio_id FOR UPDATE;
  IF f.id IS NULL OR f.estado = 'nao_ligar' OR public.bmg_beta_frios_bloqueado(f.organization_id, f.id, p_dados ->> 'telefone', p_dados ->> 'email') THEN
    UPDATE public.bmg_beta_frios SET estado = 'nao_ligar', proximo_contacto = NULL, email = NULL, notas = NULL, linkedin = NULL, cargo = NULL, cidade = NULL, revelado_em = coalesce(revelado_em, now()), updated_at = now() WHERE id = f.id;
    -- com um telemóvel a caminho os créditos podem ter sido gastos: fica o que se reservou
    UPDATE public.bmg_beta_apollo_gastos SET creditos = CASE WHEN p_pedido IS NULL THEN least(creditos, greatest(p_creditos, 0)) ELSE creditos END, acertado = true WHERE id = g.id;
    RETURN true;
  END IF;
  UPDATE public.bmg_beta_frios SET
         nome = coalesce(left(nullif(btrim(p_dados ->> 'nome'), ''), 200), f.nome), cargo = coalesce(left(nullif(btrim(p_dados ->> 'cargo'), ''), 200), f.cargo),
         empresa = coalesce(left(nullif(btrim(p_dados ->> 'empresa'), ''), 200), f.empresa), empresa_site = coalesce(left(p_dados ->> 'empresa_site', 300), f.empresa_site),
         empresa_telefone = coalesce(left(p_dados ->> 'empresa_telefone', 40), f.empresa_telefone), setor = coalesce(left(p_dados ->> 'setor', 200), f.setor),
         trabalhadores = coalesce((p_dados ->> 'trabalhadores')::integer, f.trabalhadores), cidade = coalesce(left(p_dados ->> 'cidade', 200), f.cidade),
         telefone = coalesce(f.telefone, left(p_dados ->> 'telefone', 40)),
         email = coalesce(f.email, left(lower(p_dados ->> 'email'), 200)), linkedin = coalesce(CASE WHEN p_dados ->> 'linkedin' ~ '^https?://' THEN left(p_dados ->> 'linkedin', 300) END, f.linkedin),
         revelado_em = coalesce(f.revelado_em, now()), updated_at = now(),
         telemovel = CASE WHEN p_pedido IS NOT NULL THEN 'a_chegar' WHEN g.creditos < 9 THEN f.telemovel WHEN p_dados ->> 'telefone' IS NOT NULL THEN 'chegou' WHEN p_creditos >= 9 THEN 'nao_pedido' ELSE 'nao_ha' END,
         pedido_id = coalesce(p_pedido, f.pedido_id), reserva_id = CASE WHEN p_pedido IS NOT NULL THEN g.id ELSE f.reserva_id END
   WHERE id = f.id;
  IF p_pedido IS NULL THEN UPDATE public.bmg_beta_apollo_gastos SET creditos = least(creditos, greatest(p_creditos, 0)), acertado = true WHERE id = g.id; END IF;
  RETURN false;
END;
$function$;

/* O telemóvel chegou, não há, ou perdeu-se (p_perdido: passou do prazo no Apollo). Só se paga se tiver vindo; o que se perdeu conta como gasto
   e pode-se pedir outra vez. Devolve true quando o número é de quem pediu para não ser contactado. */
CREATE FUNCTION public.bmg_beta_apollo_telemovel(p_frio uuid, p_pedido text, p_telefone text, p_perdido boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f   public.bmg_beta_frios;
  v_b boolean;
BEGIN
  SELECT * INTO f FROM public.bmg_beta_frios x WHERE x.id = p_frio AND x.pedido_id = p_pedido AND x.telemovel = 'a_chegar' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  v_b := public.bmg_beta_frios_bloqueado(f.organization_id, f.id, p_telefone, NULL);
  IF v_b THEN
    UPDATE public.bmg_beta_frios SET estado = 'nao_ligar', proximo_contacto = NULL, email_chave = coalesce(public.bmg_beta_frios_email_chave(email), email_chave), email = NULL, notas = NULL, linkedin = NULL, cargo = NULL, cidade = NULL,
           telemovel = 'nao_ha', pedido_id = NULL, reserva_id = NULL, updated_at = now() WHERE id = f.id;
    UPDATE public.bmg_beta_frios_chamadas SET nota = NULL WHERE frio_id = f.id;
  ELSE
    UPDATE public.bmg_beta_frios SET telefone = coalesce(telefone, left(p_telefone, 40)), telemovel = CASE WHEN p_telefone IS NOT NULL THEN 'chegou' WHEN p_perdido THEN 'nao_pedido' ELSE 'nao_ha' END,
           pedido_id = NULL, reserva_id = NULL, updated_at = now() WHERE id = f.id;
  END IF;
  UPDATE public.bmg_beta_apollo_gastos SET creditos = CASE WHEN p_telefone IS NULL AND NOT coalesce(p_perdido, false) THEN 1 ELSE creditos END, acertado = true WHERE id = f.reserva_id AND NOT acertado;
  RETURN v_b;
END;
$function$;

DO $portas$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS nome, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'bmg\_beta\_frio\_%' OR p.proname LIKE 'bmg\_beta\_frios\_%' OR p.proname LIKE 'bmg\_beta\_apollo\_%') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f.nome);
    IF f.proname IN ('bmg_beta_frios_juntar', 'bmg_beta_apollo_reservar', 'bmg_beta_apollo_devolver', 'bmg_beta_apollo_guardar', 'bmg_beta_apollo_telemovel') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.nome);
    ELSIF f.proname NOT IN ('bmg_beta_frios_bloqueado', 'bmg_beta_frios_email_chave', 'bmg_beta_apollo_conta') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.nome);
    END IF;
  END LOOP;
END;
$portas$;

NOTIFY pgrst, 'reload schema';
COMMIT;
