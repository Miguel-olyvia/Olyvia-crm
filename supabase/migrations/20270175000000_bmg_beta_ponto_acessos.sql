-- ==============================================================================
-- 20270175000000 — BMG Beta: a conta que só marca o ponto, e o link que a dá (28/12/2026)
-- ==============================================================================
-- Pedido: «o admin vê tudo, mas um colaborador normal só vê um botão a pulsar para a picagem de ponto, que capta localização e hora, entrada e saída».
-- 1. Papel «Colaborador (só ponto)» (colaborador_ponto) em cada empresa, SEM permissões nenhumas. Cria-se da primeira vez que é preciso.
-- 2. As funções que dizem «é da equipa desta empresa» deixam de contar quem só tem esse papel: bmg_beta_membro, bmg_beta_minhas_orgs,
--    get_user_visible_org_ids, get_flow_user_org_ids, get_user_crm_org_ids, fn_is_internal_crm_user, user_has_active_membership e
--    fn_lead_org_in_scope. Sem isto, cada colaborador lia pela base clientes, contratos, avenças e os utilizadores da casa, e criava leads. Junta-se só uma condição ao que lá está: para todos os outros papéis fica igual
--    (Mudelar incluída). A picagem passa a perguntar por bmg_beta_ponto_membro (a regra de sempre).
-- 3. O link: quem pode criar contas no RH (hr.pessoas.conta.criar na empresa da pessoa ou na BMG Services), ou o administrador, cria um link de
--    14 dias. A pessoa abre-o, escolhe a password e fica com o botão. A base guarda só o sha256 do código. Não se envia nada a ninguém.
-- Quem já tem conta na empresa com outro papel fica com o papel que tinha: só se liga a conta à ficha.
-- Não apaga nem altera dados.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- Desfazer: tirar « AND NOT public.bmg_beta_so_ponto(m.role_id)» das oito funções, repor bmg_beta_ponto_eu com bmg_beta_membro, e apagar as
-- funções bmg_beta_ponto_acesso* e as três políticas bmg_beta_nao_a_quem_so_marca_o_ponto.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_ponto_eu(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_ponto_empresas(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 13» (o ponto).';
  END IF;
  IF to_regprocedure('public.rpc_hr_ligar_conta_por_servico(uuid,uuid,uuid)') IS NULL OR to_regprocedure('extensions.digest(bytea,text)') IS NULL
     OR to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL THEN
    RAISE EXCEPTION 'G2: falta a ligação das contas às fichas do RH.';
  END IF;
  IF to_regclass('public.bmg_beta_ponto_acessos') IS NOT NULL THEN RAISE EXCEPTION 'G3: esta migração já correu.'; END IF;
  IF EXISTS (SELECT 1 FROM public.anew_roles r WHERE r.code = 'colaborador_ponto') THEN RAISE EXCEPTION 'G4: já existe um papel com o código colaborador_ponto.'; END IF;
END;
$guardas$;

-- ---------- 1. Quem é da empresa ----------
/* A regra de sempre: qualquer conta ativa da empresa (não cliente), ou o administrador. Só a picagem a usa. */
CREATE FUNCTION public.bmg_beta_ponto_membro(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p_org IS NOT NULL AND (SELECT auth.uid()) IS NOT NULL AND (
    EXISTS (SELECT 1
              FROM public.anew_users u
              JOIN public.anew_memberships m ON m.user_id = u.id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
             WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL AND m.organization_id = p_org)
    OR public.is_system_admin_user((SELECT auth.uid())))
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_membro(uuid) FROM PUBLIC, anon, authenticated;

/* É o papel de quem só marca o ponto? */
CREATE FUNCTION public.bmg_beta_so_ponto(p_papel uuid)
RETURNS boolean LANGUAGE sql STABLE
AS $function$ SELECT EXISTS (SELECT 1 FROM public.anew_roles r WHERE r.id = p_papel AND r.code = 'colaborador_ponto') $function$;
REVOKE ALL ON FUNCTION public.bmg_beta_so_ponto(uuid) FROM PUBLIC, anon, authenticated;

/* 28/12: quem só marca o ponto não conta como equipa. Junta-se a condição a cada função tal como está hoje na base; se alguma não for a que se
   espera (uma só condição «m.role_is_client IS NOT TRUE», e a correr com as permissões do dono), pára tudo. */
DO $equipa$
DECLARE
  c      record;
  v_f    regprocedure;
  v_def  text;
BEGIN
  FOR c IN SELECT * FROM (VALUES
      ('bmg_beta_membro(uuid)',            'm.role_is_client IS NOT TRUE',  'm.role_is_client IS NOT TRUE AND NOT public.bmg_beta_so_ponto(m.role_id)'),
      ('bmg_beta_minhas_orgs()',           'm.role_is_client IS NOT TRUE',  'm.role_is_client IS NOT TRUE AND NOT public.bmg_beta_so_ponto(m.role_id)'),
      ('get_user_visible_org_ids(uuid)',   'm.role_is_client IS NOT TRUE',  'm.role_is_client IS NOT TRUE AND NOT public.bmg_beta_so_ponto(m.role_id)'),
      ('get_flow_user_org_ids(uuid)',      'm.role_is_client IS NOT TRUE',  'm.role_is_client IS NOT TRUE AND NOT public.bmg_beta_so_ponto(m.role_id)'),
      ('get_user_crm_org_ids(uuid)',       'm.role_is_client IS NOT TRUE',  'm.role_is_client IS NOT TRUE AND NOT public.bmg_beta_so_ponto(m.role_id)'),
      ('fn_is_internal_crm_user()',        'm.role_is_client IS NOT TRUE',  'm.role_is_client IS NOT TRUE AND NOT public.bmg_beta_so_ponto(m.role_id)'),
      -- estas duas deixavam criar leads e entidades só por se pertencer à empresa
      ('user_has_active_membership(uuid)', 'm.status = ''active''',         'm.status = ''active'' AND NOT public.bmg_beta_so_ponto(m.role_id)'),
      ('fn_lead_org_in_scope(uuid,uuid)',  'am.organization_id = p_org_id', '(am.organization_id = p_org_id AND NOT public.bmg_beta_so_ponto(am.role_id))')
    ) x(nome, de, para) LOOP
    v_f := to_regprocedure('public.' || c.nome);
    IF v_f IS NULL THEN RAISE EXCEPTION 'G5: falta a função %.', c.nome; END IF;
    v_def := pg_get_functiondef(v_f);
    IF (length(v_def) - length(replace(v_def, c.de, ''))) <> length(c.de) OR NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = v_f) THEN
      RAISE EXCEPTION 'G6: a função % não é a que se esperava. Não se mexe em nada.', c.nome;
    END IF;
    EXECUTE replace(v_def, c.de, c.para);
  END LOOP;
END;
$equipa$;

/* A minha conta só marca o ponto (e não tem mais nenhum papel)? Só fala de quem pergunta. */
CREATE FUNCTION public.bmg_beta_eu_so_ponto()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(bool_and(public.bmg_beta_so_ponto(m.role_id)), false)
    FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id AND m.status = 'active'
   WHERE u.auth_user_id = (SELECT auth.uid())
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_eu_so_ponto() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_eu_so_ponto() TO authenticated;

/* Três tabelas da casa que se leem com qualquer conta (o mural, os comentários e quem está ligado). Fecham-se só a quem marca o ponto. */
DO $mural$
DECLARE v_t text;
BEGIN
  FOREACH v_t IN ARRAY ARRAY['team_hub_entries', 'team_hub_comments', 'user_presence'] LOOP
    IF to_regclass('public.' || v_t) IS NOT NULL THEN
      EXECUTE format('CREATE POLICY bmg_beta_nao_a_quem_so_marca_o_ponto ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT public.bmg_beta_eu_so_ponto())) WITH CHECK (NOT (SELECT public.bmg_beta_eu_so_ponto()))', v_t);
    END IF;
  END LOOP;
END;
$mural$;

/* A minha ficha (20270170700000), agora também para quem só marca o ponto. O resto é igual. */
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_eu(p_org uuid, OUT pessoa uuid, OUT empresa uuid, OUT nome text, OUT empresa_nome text, OUT mae uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_empresas uuid[];
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT public.bmg_beta_ponto_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia com a conta desta empresa.' USING ERRCODE = '42501';
  END IF;
  SELECT e.mae, e.empresas INTO mae, v_empresas FROM public.bmg_beta_ponto_empresas(p_org) e;
  SELECT p.id, p.organization_id, p.nome_completo, o.name INTO pessoa, empresa, nome, empresa_nome
    FROM public.pessoas_contas pc
    JOIN public.anew_users u ON u.id = pc.anew_user_id AND u.deleted_at IS NULL
    JOIN public.pessoas p ON p.id = pc.pessoa_id AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
    JOIN public.anew_organizations o ON o.id = p.organization_id
   WHERE u.auth_user_id = (SELECT auth.uid()) AND pc.estado = 'activa' AND pc.revogada_em IS NULL AND p.organization_id = ANY (v_empresas)
   ORDER BY (p.organization_id = p_org) DESC, p.organization_id
   LIMIT 1;
END;
$function$;

-- ---------- 2. Os acessos ----------
CREATE TABLE public.bmg_beta_ponto_acessos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  email           text NOT NULL CHECK (length(email) BETWEEN 5 AND 254),
  codigo_hash     text NULL,
  estado          text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'ativo', 'tirado')),
  criado_por      uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  expira_em       timestamptz NOT NULL DEFAULT now() + interval '14 days',
  aceite_em       timestamptz NULL,
  anew_user_id    uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  /* o papel «só ponto» foi dado por este link (senão a pessoa já tinha conta com outro papel, e esse não se tira daqui) */
  deu_papel       boolean NOT NULL DEFAULT false,
  tirado_em       timestamptz NULL,
  tirado_por      uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  CONSTRAINT bmg_beta_ponto_acessos_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_beta_ponto_acessos_uma_por_pessoa UNIQUE (pessoa_id)
);
CREATE UNIQUE INDEX bmg_beta_ponto_acessos_codigo_idx ON public.bmg_beta_ponto_acessos (codigo_hash) WHERE codigo_hash IS NOT NULL;
CREATE INDEX bmg_beta_ponto_acessos_org_idx ON public.bmg_beta_ponto_acessos (organization_id);
ALTER TABLE public.bmg_beta_ponto_acessos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_ponto_acessos FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.bmg_beta_ponto_acessos IS 'BMG Beta: os links dados aos colaboradores para marcarem o ponto. Só pelas funções bmg_beta_ponto_acesso*. O código guarda-se só como sha256.';

CREATE FUNCTION public.bmg_beta_ponto_acesso_hash(p_codigo text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$ SELECT encode(extensions.digest(convert_to(coalesce(p_codigo, ''), 'UTF8'), 'sha256'), 'hex') $function$;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acesso_hash(text) FROM PUBLIC, anon, authenticated;

/* Pode dar e tirar acessos nesta empresa: o administrador, ou quem cria contas do RH nela ou na BMG Services. */
CREATE FUNCTION public.bmg_beta_ponto_acesso_pode(p_uid uuid, p_empresa uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p_uid IS NOT NULL AND p_empresa IS NOT NULL AND (public.is_system_admin_user(p_uid)
    OR public.has_anew_permission_in_org(p_uid, 'hr.pessoas.conta.criar', p_empresa)
    OR EXISTS (SELECT 1 FROM public.bmg_beta_ponto_empresas(p_empresa) e WHERE e.mae IS NOT NULL AND public.has_anew_permission_in_org(p_uid, 'hr.pessoas.conta.criar', e.mae)))
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acesso_pode(uuid, uuid) FROM PUBLIC, anon, authenticated;

/* A empresa da pessoa, se for uma das que se veem a partir de p_org e se se puder lá dar acessos. Senão, erro. */
CREATE FUNCTION public.bmg_beta_ponto_acesso_empresa(p_org uuid, p_pessoa uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_empresa uuid;
BEGIN
  SELECT p.organization_id INTO v_empresa FROM public.pessoas p
   WHERE p.id = p_pessoa AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
     AND p.organization_id = ANY ((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(p_org) e)::uuid[]);
  IF v_empresa IS NULL OR NOT public.bmg_beta_ponto_acesso_pode((SELECT auth.uid()), v_empresa) THEN
    RAISE EXCEPTION 'BMS104: não tens permissão para dar acesso a esta pessoa.' USING ERRCODE = '42501';
  END IF;
  RETURN v_empresa;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acesso_empresa(uuid, uuid) FROM PUBLIC, anon, authenticated;

/* O papel, sem permissões. Se alguém lhe juntou alguma, não se dá: deixava de ser «só ponto». */
CREATE FUNCTION public.bmg_beta_ponto_papel(p_empresa uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_ponto_papel:' || p_empresa::text));
  SELECT r.id INTO v_id FROM public.anew_roles r
   WHERE r.organization_id = p_empresa AND r.code = 'colaborador_ponto' AND r.deleted_at IS NULL ORDER BY r.created_at LIMIT 1;
  IF v_id IS NULL THEN
    INSERT INTO public.anew_roles (code, name, description, organization_id, is_system, is_default)
    VALUES ('colaborador_ponto', 'Colaborador (só ponto)', 'Entra na Olyvia e só vê o botão para marcar a entrada e a saída. Dá-se no Ponto. Não lhe juntes permissões.', p_empresa, false, false)
    RETURNING id INTO v_id;
  ELSIF EXISTS (SELECT 1 FROM public.anew_role_permissions rp WHERE rp.role_id = v_id) THEN
    RAISE EXCEPTION 'BMS614: o papel «Colaborador (só ponto)» tem permissões a mais. Tira-as em Utilizadores antes de dar acessos.' USING ERRCODE = '23514';
  END IF;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_papel(uuid) FROM PUBLIC, anon, authenticated;

/* Tira a uma conta o papel «só ponto» nesta empresa. Apaga a linha (e não a desliga): só cabe uma por conta e empresa, e uma linha desligada
   impedia de voltar a dar o acesso. Não toca em quem tem outro papel. */
CREATE FUNCTION public.bmg_beta_ponto_limpar(p_empresa uuid, p_user uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $function$
  DELETE FROM public.anew_memberships m WHERE m.user_id = p_user AND m.organization_id = p_empresa AND public.bmg_beta_so_ponto(m.role_id)
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_limpar(uuid, uuid) FROM PUBLIC, anon, authenticated;

/* Quem ainda não tem conta, e em que pé está o link de cada um. `pode`: se quem pergunta pode dar acessos nalguma das empresas. */
CREATE FUNCTION public.bmg_beta_ponto_acessos(p_org uuid)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_empresas uuid[];
BEGIN
  IF v_uid IS NULL OR NOT public.bmg_beta_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia com a conta desta empresa.' USING ERRCODE = '42501';
  END IF;
  v_empresas := ARRAY(SELECT x FROM unnest((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(p_org) e)) x WHERE public.bmg_beta_ponto_acesso_pode(v_uid, x));
  RETURN json_build_object('pode', cardinality(v_empresas) > 0, 'pessoas', coalesce((
    SELECT json_agg(json_build_object('pessoa_id', p.id, 'email', coalesce(a.email, nullif(lower(btrim(p.email_trabalho)), ''), nullif(lower(btrim(p.email_pessoal)), '')),
             'telefone', p.telefone_trabalho,
             'estado', CASE WHEN a.id IS NULL OR a.estado = 'tirado' THEN 'sem' WHEN a.estado = 'pendente' AND a.expira_em < now() THEN 'expirado' ELSE a.estado END,
             'expira_em', CASE WHEN a.estado = 'pendente' THEN a.expira_em END, 'so_ponto', coalesce(a.estado = 'ativo' AND a.deu_papel, false)))
      FROM public.pessoas p
      LEFT JOIN public.bmg_beta_ponto_acessos a ON a.pessoa_id = p.id
     WHERE p.organization_id = ANY (v_empresas) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
       AND (a.estado = 'ativo' OR NOT EXISTS (SELECT 1 FROM public.pessoas_contas pc WHERE pc.pessoa_id = p.id AND pc.estado = 'activa' AND pc.revogada_em IS NULL))), '[]'::json));
END;
$function$;

/* Cria o link (ou um novo, que anula o anterior). Só aqui se vê o código. */
CREATE FUNCTION public.bmg_beta_ponto_acesso_criar(p_org uuid, p_pessoa uuid, p_email text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_empresa uuid := public.bmg_beta_ponto_acesso_empresa(p_org, p_pessoa);
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_codigo  text := encode(extensions.gen_random_bytes(32), 'hex');
  v_eu      uuid;
BEGIN
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' OR length(v_email) > 254 THEN
    RAISE EXCEPTION 'BMS611: o email não parece certo.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pessoas_contas pc WHERE pc.pessoa_id = p_pessoa AND pc.estado = 'activa' AND pc.revogada_em IS NULL) THEN
    RAISE EXCEPTION 'BMS612: esta pessoa já tem conta. Se se esqueceu da password, usa «Esqueceu a password?» na entrada.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_ponto_acessos a WHERE a.pessoa_id <> p_pessoa AND a.email = v_email AND a.estado <> 'tirado') THEN
    RAISE EXCEPTION 'BMS613: esse email já está no acesso de outra pessoa. Cada pessoa precisa do seu.' USING ERRCODE = '23514';
  END IF;
  SELECT u.id INTO v_eu FROM public.anew_users u WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL LIMIT 1;
  PERFORM public.bmg_beta_ponto_papel(v_empresa);
  -- a conta de um acesso anterior (que o RH já desligou da ficha) não fica com a porta aberta
  PERFORM public.bmg_beta_ponto_limpar(v_empresa, a.anew_user_id) FROM public.bmg_beta_ponto_acessos a WHERE a.pessoa_id = p_pessoa AND a.anew_user_id IS NOT NULL;
  INSERT INTO public.bmg_beta_ponto_acessos AS a (organization_id, pessoa_id, email, codigo_hash, criado_por)
  VALUES (v_empresa, p_pessoa, v_email, public.bmg_beta_ponto_acesso_hash(v_codigo), v_eu)
  ON CONFLICT (pessoa_id) DO UPDATE SET organization_id = EXCLUDED.organization_id, email = EXCLUDED.email, codigo_hash = EXCLUDED.codigo_hash, criado_por = EXCLUDED.criado_por,
    criado_em = now(), expira_em = now() + interval '14 days', estado = 'pendente', aceite_em = NULL, anew_user_id = NULL, deu_papel = false, tirado_em = NULL, tirado_por = NULL;
  RETURN json_build_object('codigo', v_codigo, 'expira_em', now() + interval '14 days');
END;
$function$;

/* Tira o acesso: a conta deixa de abrir a empresa e a ficha volta a ficar sem conta. As picagens ficam. */
CREATE FUNCTION public.bmg_beta_ponto_acesso_tirar(p_org uuid, p_pessoa uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_empresa uuid := public.bmg_beta_ponto_acesso_empresa(p_org, p_pessoa);
  v_eu      uuid;
  a         public.bmg_beta_ponto_acessos;
BEGIN
  SELECT * INTO a FROM public.bmg_beta_ponto_acessos x WHERE x.pessoa_id = p_pessoa AND x.organization_id = v_empresa AND x.estado <> 'tirado' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS615: esta pessoa não tem um acesso dado aqui.' USING ERRCODE = '23514'; END IF;
  SELECT u.id INTO v_eu FROM public.anew_users u WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL LIMIT 1;
  IF a.estado = 'ativo' AND NOT a.deu_papel THEN
    RAISE EXCEPTION 'BMS616: esta pessoa já tinha conta na empresa com outro perfil. O acesso dela gere-se em Utilizadores.' USING ERRCODE = '23514';
  END IF;
  IF a.anew_user_id IS NOT NULL THEN
    PERFORM public.bmg_beta_ponto_limpar(v_empresa, a.anew_user_id);
    IF NOT EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.user_id = a.anew_user_id AND m.organization_id = v_empresa AND m.status = 'active') THEN
      UPDATE public.pessoas_contas pc SET estado = 'revogada', revogada_em = now(), revogada_por = v_eu, motivo_revogacao = 'Acesso ao ponto tirado', updated_at = now()
       WHERE pc.pessoa_id = p_pessoa AND pc.anew_user_id = a.anew_user_id AND pc.estado = 'activa';
    END IF;
  END IF;
  UPDATE public.bmg_beta_ponto_acessos x SET estado = 'tirado', codigo_hash = NULL, tirado_em = now(), tirado_por = v_eu WHERE x.id = a.id;
END;
$function$;

/* O que o link mostra a quem o abre, ainda sem conta. */
CREATE FUNCTION public.bmg_beta_ponto_acesso_ver(p_codigo text)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  a public.bmg_beta_ponto_acessos;
BEGIN
  IF coalesce(p_codigo, '') !~ '^[0-9a-f]{64}$' THEN RETURN json_build_object('estado', 'invalido'); END IF;
  SELECT * INTO a FROM public.bmg_beta_ponto_acessos x WHERE x.codigo_hash = public.bmg_beta_ponto_acesso_hash(p_codigo);
  IF NOT FOUND THEN RETURN json_build_object('estado', 'invalido'); END IF;
  -- o email e o nome só enquanto o convite está por aceitar
  IF a.estado <> 'pendente' THEN RETURN json_build_object('estado', a.estado); END IF;
  IF a.expira_em < now() THEN RETURN json_build_object('estado', 'expirado'); END IF;
  RETURN json_build_object('estado', 'pendente', 'email', a.email,
    'nome', (SELECT split_part(btrim(p.nome_completo), ' ', 1) FROM public.pessoas p WHERE p.id = a.pessoa_id),
    'empresa', (SELECT o.name FROM public.anew_organizations o WHERE o.id = a.organization_id));
END;
$function$;

/* Aceitar, já com a sessão do email do convite: dá o papel «só ponto» a quem não tem outro nessa empresa e liga a conta à ficha. */
CREATE FUNCTION public.bmg_beta_ponto_acesso_aceitar(p_codigo text)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_auth  uuid := (SELECT auth.uid());
  a       public.bmg_beta_ponto_acessos;
  v_email text;
  v_user  uuid;
  v_autor uuid;
  v_deu   boolean := false;
  v_m     record;
  v_nome  text;
BEGIN
  IF v_auth IS NULL THEN RAISE EXCEPTION 'sem_sessao' USING ERRCODE = '42501'; END IF;
  IF coalesce(p_codigo, '') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO a FROM public.bmg_beta_ponto_acessos x WHERE x.codigo_hash = public.bmg_beta_ponto_acesso_hash(p_codigo) FOR UPDATE;
  IF NOT FOUND OR a.estado = 'tirado' THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'P0002'; END IF;
  IF a.estado = 'pendente' AND a.expira_em < now() THEN RAISE EXCEPTION 'link_expirado' USING ERRCODE = 'P0002'; END IF;
  -- só o dono de um email confirmado aceita o convite desse email
  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = v_auth AND u.email_confirmed_at IS NOT NULL;
  IF v_email IS DISTINCT FROM a.email THEN RAISE EXCEPTION 'email_diferente' USING ERRCODE = '42501'; END IF;
  SELECT u.id INTO v_user FROM public.anew_users u WHERE u.auth_user_id = v_auth AND u.deleted_at IS NULL;
  IF v_user IS NULL THEN RAISE EXCEPTION 'conta_sem_perfil' USING ERRCODE = 'P0002'; END IF;
  IF a.estado = 'ativo' THEN
    IF a.anew_user_id IS DISTINCT FROM v_user THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'P0002'; END IF;
    RETURN json_build_object('organization_id', a.organization_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = a.pessoa_id AND p.organization_id = a.organization_id AND p.deleted_at IS NULL AND p.estado_registo = 'activo') THEN
    RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'P0002';
  END IF;
  -- quem deu o acesso ainda o pode dar
  SELECT u.auth_user_id INTO v_autor FROM public.anew_users u WHERE u.id = a.criado_por AND u.deleted_at IS NULL;
  IF v_autor IS NULL OR NOT public.bmg_beta_ponto_acesso_pode(v_autor, a.organization_id) THEN RAISE EXCEPTION 'quem_deu_ja_nao_pode' USING ERRCODE = '42501'; END IF;
  SELECT m.status, public.bmg_beta_so_ponto(m.role_id) AS so_ponto INTO v_m FROM public.anew_memberships m WHERE m.user_id = v_user AND m.organization_id = a.organization_id;
  IF NOT FOUND THEN
    INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status, start_date, invited_by, invited_at, accepted_at, join_method, created_by)
    VALUES (v_user, a.organization_id, public.bmg_beta_ponto_papel(a.organization_id), 'active', current_date, a.criado_por, a.criado_em, now(), 'acesso_ponto', a.criado_por);
    v_deu := true;
  ELSIF v_m.status IS DISTINCT FROM 'active' THEN
    -- alguém desligou esta conta da empresa: um link não a volta a ligar
    RAISE EXCEPTION 'conta_desligada' USING ERRCODE = '42501';
  ELSE
    v_deu := v_m.so_ponto;
  END IF;
  PERFORM public.rpc_hr_ligar_conta_por_servico(a.pessoa_id, v_user, a.criado_por);
  IF v_deu AND NOT EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.user_id = v_user AND m.status = 'active' AND m.organization_id <> a.organization_id) THEN
    -- conta nova, só desta casa: fica com o nome da ficha e sem o ecrã de boas-vindas
    SELECT btrim(p.nome_completo) INTO v_nome FROM public.pessoas p WHERE p.id = a.pessoa_id;
    UPDATE public.anew_users u SET name = coalesce(nullif(v_nome, ''), u.name), has_completed_welcome = true, updated_at = now() WHERE u.id = v_user;
  END IF;
  UPDATE public.bmg_beta_ponto_acessos x SET estado = 'ativo', aceite_em = now(), anew_user_id = v_user, deu_papel = v_deu WHERE x.id = a.id;
  RETURN json_build_object('organization_id', a.organization_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acessos(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acesso_criar(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acesso_tirar(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acesso_ver(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acesso_aceitar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_acessos(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_acesso_criar(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_acesso_tirar(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_acesso_ver(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_acesso_aceitar(text) TO authenticated;

DO $verificar$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_beta\_ponto\_%' LOOP
    IF has_function_privilege('anon', f.oid, 'EXECUTE') AND f.proname <> 'bmg_beta_ponto_acesso_ver' THEN RAISE EXCEPTION 'V1: % ficou aberta a quem não entrou.', f.proname; END IF;
    IF has_function_privilege('authenticated', f.oid, 'EXECUTE') AND f.proname IN ('bmg_beta_ponto_membro', 'bmg_beta_ponto_eu', 'bmg_beta_ponto_acesso_hash', 'bmg_beta_ponto_acesso_pode', 'bmg_beta_ponto_acesso_empresa', 'bmg_beta_ponto_papel', 'bmg_beta_ponto_limpar') THEN
      RAISE EXCEPTION 'V2: % ficou aberta.', f.proname;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.bmg_beta_so_ponto(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'V2: bmg_beta_so_ponto ficou aberta.'; END IF;
  IF NOT has_function_privilege('authenticated', 'public.bmg_beta_membro(uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public.bmg_beta_membro(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'V3: as permissões de bmg_beta_membro mudaram.'; END IF;
  IF has_table_privilege('authenticated', 'public.bmg_beta_ponto_acessos', 'SELECT') OR has_table_privilege('anon', 'public.bmg_beta_ponto_acessos', 'SELECT')
     OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.bmg_beta_ponto_acessos'::regclass) THEN RAISE EXCEPTION 'V4: a tabela dos acessos não ficou fechada.'; END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
