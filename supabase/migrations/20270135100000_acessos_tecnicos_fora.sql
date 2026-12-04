-- 04/12/2026 (Rúben: «criar uma área na equipa onde se cria e gere acessos aos técnicos de fora. Os técnicos, quando entram na Olyvia,
-- só podem ver a tal screen e o seu calendário, que está na tab de técnicos»).
--
-- O gestor dá acesso a um técnico de fora (uma pessoa do RH, ex.: um subcontratado criado no Estúdio da obra) na página «Equipas de
-- obra». Sai um LINK (não há e-mail: a organização pode não ter SMTP) que se manda ao técnico por WhatsApp ou SMS. O técnico abre o
-- link, escolhe a sua password (a conta cria-se no registo normal) e a Olyvia liga-o: fica membro da organização com o perfil
-- «Técnico de fora» (só negocios.obra.tecnico) e a conta liga-se à ficha dele no RH (pessoas_contas). A app, com esse perfil, só
-- mostra o Hoje do técnico e a agenda dele.
--
-- 1. anew_roles «Técnico de fora» (code tecnico_fora), um por organização, criado quando se dá o primeiro acesso.
-- 2. neg_acessos_tecnicos: um acesso por pessoa (o link guarda-se só como hash).
-- 3. Funções (todas SECURITY DEFINER; a tabela não tem leitura nem escrita direta):
--    neg_acessos_tecnicos_listar(org)            quem gere (users.create na organização): o estado de cada pessoa
--    neg_acesso_tecnico_criar(org, pessoa, email) quem gere: link novo (o anterior deixa de valer); devolve o código do link
--    neg_acesso_tecnico_tirar(org, pessoa)        quem gere: tira o perfil e desliga a conta da ficha; o link deixa de valer
--    neg_acesso_tecnico_ver(codigo)               qualquer um com o link (anon): o nome, a empresa e o e-mail do convite
--    neg_acesso_tecnico_aceitar(codigo)           a conta acabada de entrar, com o MESMO e-mail do convite: membro + ligação
--
-- Aceitar usa o gestor que criou o link como autor (anew_memberships.invited_by, pessoas_contas.ligada_por) e volta a confirmar que
-- ele ainda pode criar utilizadores nesta organização.

DO $guarda$
BEGIN
  IF to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.current_business_user_id()') IS NULL
     OR to_regprocedure('public.rpc_hr_ligar_conta_por_servico(uuid, uuid, uuid)') IS NULL
     OR to_regprocedure('extensions.digest(bytea, text)') IS NULL
     OR to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL
     OR to_regclass('public.pessoas_contas') IS NULL THEN
    RAISE EXCEPTION 'Guarda: falta uma das funções ou tabelas base (has_anew_permission_in_org, current_business_user_id, rpc_hr_ligar_conta_por_servico, extensions.digest, extensions.gen_random_bytes, pessoas_contas).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'negocios.obra.tecnico') THEN
    RAISE EXCEPTION 'Guarda: falta a permissão negocios.obra.tecnico (20270110600000).';
  END IF;
END
$guarda$;

-- 2. A tabela
CREATE TABLE IF NOT EXISTS public.neg_acessos_tecnicos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  email           text NOT NULL,
  codigo_hash     text,
  estado          text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'ativo', 'tirado')),
  criado_por      uuid REFERENCES public.anew_users (id) ON DELETE SET NULL,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  expira_em       timestamptz NOT NULL DEFAULT now() + interval '14 days',
  aceite_em       timestamptz,
  anew_user_id    uuid REFERENCES public.anew_users (id) ON DELETE SET NULL,
  tirado_em       timestamptz,
  tirado_por      uuid REFERENCES public.anew_users (id) ON DELETE SET NULL,
  CONSTRAINT neg_acessos_tecnicos_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id)
    REFERENCES public.pessoas (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT neg_acessos_tecnicos_uma_por_pessoa UNIQUE (organization_id, pessoa_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_neg_acessos_tecnicos_codigo ON public.neg_acessos_tecnicos (codigo_hash) WHERE codigo_hash IS NOT NULL;
ALTER TABLE public.neg_acessos_tecnicos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.neg_acessos_tecnicos FROM anon, authenticated;
COMMENT ON TABLE public.neg_acessos_tecnicos IS
'20270135100000: os acessos dados a técnicos de fora (Equipas de obra). Só pelas funções neg_acesso_tecnico_* e neg_acessos_tecnicos_listar. O link guarda-se só como sha256.';

-- 1. O perfil «Técnico de fora» da organização (cria-o se ainda não existe)
CREATE OR REPLACE FUNCTION public.fn_neg_papel_tecnico_fora(p_org uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT r.id INTO v_id FROM public.anew_roles r
  WHERE r.organization_id = p_org AND r.code = 'tecnico_fora' AND r.deleted_at IS NULL
  ORDER BY r.created_at LIMIT 1;
  IF v_id IS NULL THEN
    INSERT INTO public.anew_roles (code, name, description, organization_id, is_system, is_default)
    VALUES ('tecnico_fora', 'Técnico de fora',
            'Técnico de uma empresa subcontratada: entra na Olyvia e só vê o seu dia (as tarefas das obras) e a sua agenda. Dá-se em Equipas de obra.',
            p_org, false, false)
    RETURNING id INTO v_id;
  END IF;
  INSERT INTO public.anew_role_permissions (role_id, permission_code)
  VALUES (v_id, 'negocios.obra.tecnico')
  ON CONFLICT (role_id, permission_code) DO NOTHING;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_neg_papel_tecnico_fora(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_neg_acesso_hash(p_codigo text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $$ SELECT encode(extensions.digest(convert_to(coalesce(p_codigo, ''), 'UTF8'), 'sha256'), 'hex') $$;
REVOKE ALL ON FUNCTION public.fn_neg_acesso_hash(text) FROM PUBLIC, anon, authenticated;

-- 3a. A lista (quem gere)
CREATE OR REPLACE FUNCTION public.neg_acessos_tecnicos_listar(p_org uuid)
RETURNS TABLE (pessoa_id uuid, email text, estado text, criado_em timestamptz, expira_em timestamptz, aceite_em timestamptz,
               ultimo_acesso timestamptz, conta_propria text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.has_anew_permission_in_org(auth.uid(), 'users.create', p_org) THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH contas AS (
    -- a conta ligada a cada pessoa (ativa) e o perfil que tem na organização
    SELECT pc.pessoa_id, pc.anew_user_id, au.auth_user_id, au.email,
           (SELECT string_agg(DISTINCT r.name, ', ') FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
             WHERE m.user_id = pc.anew_user_id AND m.organization_id = p_org AND m.status = 'active' AND r.code <> 'tecnico_fora') AS outros
    FROM public.pessoas_contas pc
    JOIN public.anew_users au ON au.id = pc.anew_user_id
    WHERE pc.organization_id = p_org AND pc.estado = 'activa'
  )
  SELECT coalesce(a.pessoa_id, c.pessoa_id),
         coalesce(a.email, c.email),
         CASE WHEN a.id IS NOT NULL THEN a.estado ELSE 'conta' END,
         a.criado_em, a.expira_em, a.aceite_em,
         (SELECT u.last_sign_in_at FROM auth.users u WHERE u.id = c.auth_user_id),
         c.outros
  FROM (SELECT * FROM public.neg_acessos_tecnicos x WHERE x.organization_id = p_org) a
  FULL JOIN contas c ON c.pessoa_id = a.pessoa_id;
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acessos_tecnicos_listar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_acessos_tecnicos_listar(uuid) TO authenticated;

-- 3b. Dar acesso (ou um link novo)
CREATE OR REPLACE FUNCTION public.neg_acesso_tecnico_criar(p_org uuid, p_pessoa uuid, p_email text)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_eu     uuid := public.current_business_user_id();
  v_codigo text;
  v_outra  text;
BEGIN
  IF NOT public.has_anew_permission_in_org(auth.uid(), 'users.create', p_org) THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'email_invalido' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = p_pessoa AND p.organization_id = p_org AND p.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'pessoa_nao_encontrada' USING ERRCODE = 'no_data_found';
  END IF;
  -- a pessoa já tem conta ligada que não veio deste acesso (ex.: criada no RH): não se mexe nela
  IF EXISTS (SELECT 1 FROM public.pessoas_contas pc WHERE pc.pessoa_id = p_pessoa AND pc.estado = 'activa'
             AND NOT EXISTS (SELECT 1 FROM public.neg_acessos_tecnicos a WHERE a.pessoa_id = p_pessoa AND a.organization_id = p_org
                             AND a.anew_user_id = pc.anew_user_id)) THEN
    RAISE EXCEPTION 'pessoa_ja_tem_conta' USING ERRCODE = 'unique_violation';
  END IF;
  -- o mesmo e-mail num convite de outra pessoa (o técnico entraria na ficha errada)
  SELECT p.primeiro_nome INTO v_outra FROM public.neg_acessos_tecnicos a JOIN public.pessoas p ON p.id = a.pessoa_id
  WHERE a.organization_id = p_org AND a.pessoa_id <> p_pessoa AND a.email = v_email AND a.estado <> 'tirado' LIMIT 1;
  IF v_outra IS NOT NULL THEN
    RAISE EXCEPTION 'email_de_outra_pessoa' USING ERRCODE = 'unique_violation';
  END IF;
  PERFORM public.fn_neg_papel_tecnico_fora(p_org);
  v_codigo := encode(extensions.gen_random_bytes(18), 'hex');
  INSERT INTO public.neg_acessos_tecnicos AS a (organization_id, pessoa_id, email, codigo_hash, estado, criado_por, criado_em, expira_em)
  VALUES (p_org, p_pessoa, v_email, public.fn_neg_acesso_hash(v_codigo), 'pendente', v_eu, now(), now() + interval '14 days')
  ON CONFLICT (organization_id, pessoa_id) DO UPDATE
    SET email = EXCLUDED.email, codigo_hash = EXCLUDED.codigo_hash, criado_por = EXCLUDED.criado_por,
        criado_em = EXCLUDED.criado_em, expira_em = EXCLUDED.expira_em,
        -- quem já entrou continua ativo (o link novo só serve para entrar noutro telemóvel com o mesmo e-mail)
        estado = CASE WHEN a.estado = 'ativo' AND a.email = EXCLUDED.email THEN 'ativo' ELSE 'pendente' END,
        tirado_em = NULL, tirado_por = NULL;
  RETURN v_codigo;
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acesso_tecnico_criar(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_acesso_tecnico_criar(uuid, uuid, text) TO authenticated;

-- 3c. Tirar o acesso
CREATE OR REPLACE FUNCTION public.neg_acesso_tecnico_tirar(p_org uuid, p_pessoa uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_eu    uuid := public.current_business_user_id();
  v_a     public.neg_acessos_tecnicos;
  v_papel uuid;
BEGIN
  IF NOT public.has_anew_permission_in_org(auth.uid(), 'users.create', p_org) THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_a FROM public.neg_acessos_tecnicos WHERE organization_id = p_org AND pessoa_id = p_pessoa FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'sem_acesso' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_a.anew_user_id IS NOT NULL THEN
    SELECT r.id INTO v_papel FROM public.anew_roles r
    WHERE r.organization_id = p_org AND r.code = 'tecnico_fora' AND r.deleted_at IS NULL ORDER BY r.created_at LIMIT 1;
    UPDATE public.anew_memberships m SET status = 'inactive', end_date = current_date, updated_at = now()
    WHERE m.user_id = v_a.anew_user_id AND m.organization_id = p_org AND m.role_id = v_papel AND m.status = 'active';
    -- a ligação à ficha só se desfaz se a conta não tem outro perfil nesta organização
    IF NOT EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.user_id = v_a.anew_user_id AND m.organization_id = p_org AND m.status = 'active') THEN
      UPDATE public.pessoas_contas pc SET estado = 'revogada', revogada_em = now(), revogada_por = v_eu,
             motivo_revogacao = 'Acesso de técnico de fora tirado em Equipas de obra', updated_at = now()
      WHERE pc.pessoa_id = p_pessoa AND pc.anew_user_id = v_a.anew_user_id AND pc.estado = 'activa';
    END IF;
  END IF;
  UPDATE public.neg_acessos_tecnicos SET estado = 'tirado', codigo_hash = NULL, tirado_em = now(), tirado_por = v_eu
  WHERE id = v_a.id;
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acesso_tecnico_tirar(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_acesso_tecnico_tirar(uuid, uuid) TO authenticated;

-- 3d. O que o link mostra (sem sessão)
CREATE OR REPLACE FUNCTION public.neg_acesso_tecnico_ver(p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_a    public.neg_acessos_tecnicos;
  v_nome text;
  v_org  text;
BEGIN
  IF coalesce(length(p_codigo), 0) < 20 THEN RETURN jsonb_build_object('estado', 'invalido'); END IF;
  SELECT * INTO v_a FROM public.neg_acessos_tecnicos WHERE codigo_hash = public.fn_neg_acesso_hash(p_codigo);
  IF NOT FOUND THEN RETURN jsonb_build_object('estado', 'invalido'); END IF;
  SELECT btrim(concat_ws(' ', p.primeiro_nome, p.apelido)) INTO v_nome FROM public.pessoas p WHERE p.id = v_a.pessoa_id;
  SELECT o.name INTO v_org FROM public.anew_organizations o WHERE o.id = v_a.organization_id;
  RETURN jsonb_build_object(
    'estado', CASE WHEN v_a.estado = 'pendente' AND v_a.expira_em < now() THEN 'expirado' ELSE v_a.estado END,
    'nome', v_nome, 'empresa', v_org, 'email', v_a.email);
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acesso_tecnico_ver(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.neg_acesso_tecnico_ver(text) TO anon, authenticated;

-- 3e. Aceitar (a conta que acabou de entrar)
CREATE OR REPLACE FUNCTION public.neg_acesso_tecnico_aceitar(p_codigo text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_a      public.neg_acessos_tecnicos;
  v_auth   uuid := auth.uid();
  v_email  text;
  v_user   uuid;
  v_autor  uuid;
  v_papel  uuid;
  v_nome   text;
BEGIN
  IF v_auth IS NULL THEN RAISE EXCEPTION 'sem_sessao' USING ERRCODE = 'insufficient_privilege'; END IF;
  SELECT * INTO v_a FROM public.neg_acessos_tecnicos WHERE codigo_hash = public.fn_neg_acesso_hash(p_codigo) FOR UPDATE;
  IF NOT FOUND OR v_a.estado = 'tirado' THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'no_data_found'; END IF;
  IF v_a.estado = 'pendente' AND v_a.expira_em < now() THEN RAISE EXCEPTION 'link_expirado' USING ERRCODE = 'no_data_found'; END IF;
  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = v_auth;
  IF v_email IS DISTINCT FROM v_a.email THEN RAISE EXCEPTION 'email_diferente' USING ERRCODE = 'insufficient_privilege'; END IF;
  SELECT au.id INTO v_user FROM public.anew_users au WHERE au.auth_user_id = v_auth;
  IF v_user IS NULL THEN RAISE EXCEPTION 'conta_sem_perfil' USING ERRCODE = 'no_data_found'; END IF;
  -- quem deu o acesso ainda o pode dar
  SELECT au.auth_user_id INTO v_autor FROM public.anew_users au WHERE au.id = v_a.criado_por;
  IF v_autor IS NULL OR NOT public.has_anew_permission_in_org(v_autor, 'users.create', v_a.organization_id) THEN
    RAISE EXCEPTION 'quem_deu_ja_nao_pode' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_papel := public.fn_neg_papel_tecnico_fora(v_a.organization_id);
  IF NOT EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.user_id = v_user AND m.organization_id = v_a.organization_id
                 AND m.role_id = v_papel AND m.status = 'active') THEN
    INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status, start_date, invited_by, invited_at, accepted_at, join_method, created_by)
    VALUES (v_user, v_a.organization_id, v_papel, 'active', current_date, v_a.criado_por, v_a.criado_em, now(), 'acesso_tecnico_fora', v_a.criado_por);
  END IF;
  PERFORM public.rpc_hr_ligar_conta_por_servico(v_a.pessoa_id, v_user, v_a.criado_por);
  -- o nome da conta é o da ficha (no registo ficou o que o técnico escreveu ou «New User»)
  SELECT btrim(concat_ws(' ', p.primeiro_nome, p.apelido)) INTO v_nome FROM public.pessoas p WHERE p.id = v_a.pessoa_id;
  UPDATE public.anew_users SET name = coalesce(nullif(v_nome, ''), name), has_completed_welcome = true, updated_at = now()
  WHERE id = v_user AND (name IS DISTINCT FROM v_nome OR has_completed_welcome IS DISTINCT FROM true);
  UPDATE public.neg_acessos_tecnicos SET estado = 'ativo', aceite_em = coalesce(aceite_em, now()), anew_user_id = v_user WHERE id = v_a.id;
  RETURN jsonb_build_object('organization_id', v_a.organization_id, 'pessoa_id', v_a.pessoa_id);
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acesso_tecnico_aceitar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_acesso_tecnico_aceitar(text) TO authenticated;

-- Verificação (corre no fim; não muda nada)
SELECT 'neg_acessos_tecnicos' AS objeto, to_regclass('public.neg_acessos_tecnicos') IS NOT NULL AS existe
UNION ALL SELECT 'neg_acesso_tecnico_criar', to_regprocedure('public.neg_acesso_tecnico_criar(uuid, uuid, text)') IS NOT NULL
UNION ALL SELECT 'neg_acesso_tecnico_aceitar', to_regprocedure('public.neg_acesso_tecnico_aceitar(text)') IS NOT NULL
UNION ALL SELECT 'neg_acesso_tecnico_ver', to_regprocedure('public.neg_acesso_tecnico_ver(text)') IS NOT NULL
UNION ALL SELECT 'neg_acesso_tecnico_tirar', to_regprocedure('public.neg_acesso_tecnico_tirar(uuid, uuid)') IS NOT NULL
UNION ALL SELECT 'neg_acessos_tecnicos_listar', to_regprocedure('public.neg_acessos_tecnicos_listar(uuid)') IS NOT NULL;
