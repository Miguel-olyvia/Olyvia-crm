-- 04/12/2026 (Rúben: «valida porque não temos a tab de equipas pronta a criar acessos à plataforma; devemos já criar o acesso do Rui
-- Ferreira para ele supervisionar esta obra»). O Rui já tem conta (perfil «Supervisor de obra», ligada à ficha do RH), mas nunca
-- entrou: a conta foi criada sem ele escolher password e a base de teste não manda e-mails para fora (sem SMTP), por isso o
-- «Esqueceu a password?» não lhe chega.
--
-- O LINK DA PRIMEIRA ENTRADA, na mesma área dos acessos (Equipas de obra › Acessos à Olyvia): para uma pessoa do RH com conta da
-- empresa ligada (pessoas_contas ativa) que NUNCA entrou (auth.users.last_sign_in_at vazio). Quem gere (users.create) cria o link, manda-o
-- por WhatsApp; a pessoa abre-o, escolhe a password e entra com o perfil que já tinha. Não muda perfis nem membros.
--
-- 1. neg_acessos_tecnicos.tipo: 'tecnico_fora' (20270135100000) ou 'primeira_entrada'.
-- 2. neg_acessos_tecnicos_listar passa a dar o nome da pessoa e o tipo (para a lista mostrar quem não é técnico, como o Rui).
-- 3. neg_acesso_primeira_entrada_criar(org, pessoa)   quem gere: o link (14 dias, uma vez); recusa se a conta já entrou.
-- 4. neg_acesso_tecnico_ver(codigo)                   passa a dar o tipo.
-- 5. neg_acesso_primeira_entrada_definir(codigo, pw)  quem tem o link (anon): grava a password (bcrypt, como o Auth) e confirma o
--    e-mail; o link deixa de valer. Volta a confirmar que a conta nunca entrou e que quem deu o link ainda pode criar utilizadores.
--    A troca fica no registo de alterações de conta (gatilho on_auth_account_changed, 20261110260000).
--
-- Segurança (revisão de 4/12): quem cria o link tem de poder gerir ESTA conta (fn_pode_gerir_utilizador_por, 20270106310000: não é
-- admin de sistema, quem cria tem users.create em todas as organizações da conta e pode atribuir todos os papéis dela). Volta a
-- confirmar-se ao escolher a password (o autor pode ter perdido direitos nos 14 dias). Recusa contas bloqueadas, apagadas, de SSO ou
-- com entrada por outro fornecedor, e não toca num acesso de técnico de fora em curso. A linha da conta fica presa (FOR UPDATE) e a
-- password só se grava se a conta continuar sem nenhuma entrada.

DO $guarda$
BEGIN
  IF to_regclass('public.neg_acessos_tecnicos') IS NULL OR to_regprocedure('public.fn_neg_acesso_hash(text)') IS NULL THEN
    RAISE EXCEPTION 'Guarda: falta a migração 20270135100000 (acessos dos técnicos de fora). Aplique-a primeiro.';
  END IF;
  IF to_regprocedure('extensions.crypt(text, text)') IS NULL OR to_regprocedure('extensions.gen_salt(text, integer)') IS NULL THEN
    RAISE EXCEPTION 'Guarda: falta extensions.crypt ou extensions.gen_salt (pgcrypto).';
  END IF;
  IF to_regprocedure('public.fn_pode_gerir_utilizador_por(uuid, uuid, text, boolean)') IS NULL THEN
    RAISE EXCEPTION 'Guarda: falta public.fn_pode_gerir_utilizador_por (20270106310000, atribuição de papéis sem escalada).';
  END IF;
  IF NOT has_table_privilege(current_user, 'auth.users', 'UPDATE') THEN
    RAISE EXCEPTION 'Guarda: o utilizador % não pode alterar auth.users. Nada mudou.', current_user;
  END IF;
END
$guarda$;

-- 1. O tipo do acesso
ALTER TABLE public.neg_acessos_tecnicos ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'tecnico_fora';
DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'neg_acessos_tecnicos_tipo_check') THEN
    ALTER TABLE public.neg_acessos_tecnicos ADD CONSTRAINT neg_acessos_tecnicos_tipo_check CHECK (tipo IN ('tecnico_fora', 'primeira_entrada'));
  END IF;
END
$c$;

-- 2. A lista, com o nome e o tipo (muda o tipo devolvido: sai e volta a entrar)
DROP FUNCTION IF EXISTS public.neg_acessos_tecnicos_listar(uuid);
CREATE FUNCTION public.neg_acessos_tecnicos_listar(p_org uuid)
RETURNS TABLE (pessoa_id uuid, nome text, email text, estado text, tipo text, criado_em timestamptz, expira_em timestamptz,
               aceite_em timestamptz, ultimo_acesso timestamptz, conta_propria text)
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
    SELECT pc.pessoa_id, pc.anew_user_id, au.auth_user_id, au.email,
           (SELECT string_agg(DISTINCT r.name, ', ') FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
             WHERE m.user_id = pc.anew_user_id AND m.organization_id = p_org AND m.status = 'active' AND r.code <> 'tecnico_fora') AS outros
    FROM public.pessoas_contas pc
    JOIN public.anew_users au ON au.id = pc.anew_user_id
    WHERE pc.organization_id = p_org AND pc.estado = 'activa'
  )
  SELECT coalesce(a.pessoa_id, c.pessoa_id),
         (SELECT btrim(concat_ws(' ', p.primeiro_nome, p.apelido)) FROM public.pessoas p WHERE p.id = coalesce(a.pessoa_id, c.pessoa_id)),
         coalesce(a.email, c.email),
         CASE WHEN a.id IS NOT NULL THEN a.estado ELSE 'conta' END,
         coalesce(a.tipo, 'conta'),
         a.criado_em, a.expira_em, a.aceite_em,
         (SELECT u.last_sign_in_at FROM auth.users u WHERE u.id = c.auth_user_id),
         c.outros
  FROM (SELECT * FROM public.neg_acessos_tecnicos x WHERE x.organization_id = p_org) a
  FULL JOIN contas c ON c.pessoa_id = a.pessoa_id;
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acessos_tecnicos_listar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_acessos_tecnicos_listar(uuid) TO authenticated;

-- 3. O link da primeira entrada
CREATE OR REPLACE FUNCTION public.neg_acesso_primeira_entrada_criar(p_org uuid, p_pessoa uuid)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'pg_temp'
AS $$
DECLARE
  v_eu     uuid := public.current_business_user_id();
  v_user   uuid;
  v_auth   uuid;
  v_email  text;
  v_entrou timestamptz;
  v_codigo text;
  v_estranha boolean;
BEGIN
  IF NOT public.has_anew_permission_in_org(auth.uid(), 'users.create', p_org) THEN
    RAISE EXCEPTION 'sem_permissao' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT pc.anew_user_id, au.auth_user_id INTO v_user, v_auth
  FROM public.pessoas_contas pc JOIN public.anew_users au ON au.id = pc.anew_user_id
  JOIN public.pessoas p ON p.id = pc.pessoa_id AND p.deleted_at IS NULL
  WHERE pc.pessoa_id = p_pessoa AND pc.organization_id = p_org AND pc.estado = 'activa'
  LIMIT 1;
  IF v_user IS NULL OR v_auth IS NULL THEN RAISE EXCEPTION 'sem_conta' USING ERRCODE = 'no_data_found'; END IF;
  -- só para quem tem um perfil ativo nesta organização
  IF NOT EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.user_id = v_user AND m.organization_id = p_org AND m.status = 'active') THEN
    RAISE EXCEPTION 'sem_conta' USING ERRCODE = 'no_data_found';
  END IF;
  -- quem cria o link tem de poder gerir esta conta (sem escalada: nem admins de sistema, nem papéis acima do seu, nem outras empresas)
  IF NOT public.fn_pode_gerir_utilizador_por(auth.uid(), v_user, 'users.create', true) THEN
    RAISE EXCEPTION 'sem_permissao_sobre_a_conta' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT lower(u.email), u.last_sign_in_at,
         (u.banned_until IS NOT NULL AND u.banned_until > now()) OR u.deleted_at IS NOT NULL OR coalesce(u.is_sso_user, false)
           OR EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id AND i.provider <> 'email')
    INTO v_email, v_entrou, v_estranha
  FROM auth.users u WHERE u.id = v_auth;
  IF v_email IS NULL THEN RAISE EXCEPTION 'sem_conta' USING ERRCODE = 'no_data_found'; END IF;
  IF v_entrou IS NOT NULL THEN RAISE EXCEPTION 'ja_entrou' USING ERRCODE = 'unique_violation'; END IF;
  IF v_estranha THEN RAISE EXCEPTION 'conta_nao_serve' USING ERRCODE = 'insufficient_privilege'; END IF;
  -- um acesso de técnico de fora em curso para esta pessoa não se substitui
  IF EXISTS (SELECT 1 FROM public.neg_acessos_tecnicos a WHERE a.organization_id = p_org AND a.pessoa_id = p_pessoa
             AND a.tipo = 'tecnico_fora' AND a.estado <> 'tirado') THEN
    RAISE EXCEPTION 'tem_acesso_de_tecnico' USING ERRCODE = 'unique_violation';
  END IF;
  v_codigo := encode(extensions.gen_random_bytes(18), 'hex');
  INSERT INTO public.neg_acessos_tecnicos AS a (organization_id, pessoa_id, email, codigo_hash, estado, tipo, criado_por, criado_em, expira_em, anew_user_id)
  VALUES (p_org, p_pessoa, v_email, public.fn_neg_acesso_hash(v_codigo), 'pendente', 'primeira_entrada', v_eu, now(), now() + interval '14 days', v_user)
  ON CONFLICT (organization_id, pessoa_id) DO UPDATE
    SET email = EXCLUDED.email, codigo_hash = EXCLUDED.codigo_hash, estado = 'pendente', tipo = 'primeira_entrada',
        criado_por = EXCLUDED.criado_por, criado_em = EXCLUDED.criado_em, expira_em = EXCLUDED.expira_em,
        anew_user_id = EXCLUDED.anew_user_id, aceite_em = NULL, tirado_em = NULL, tirado_por = NULL;
  RETURN v_codigo;
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acesso_primeira_entrada_criar(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_acesso_primeira_entrada_criar(uuid, uuid) TO authenticated;

-- 4. O que o link mostra (com o tipo)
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
    'tipo', v_a.tipo, 'nome', v_nome, 'empresa', v_org, 'email', v_a.email);
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acesso_tecnico_ver(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.neg_acesso_tecnico_ver(text) TO anon, authenticated;

-- 5. Escolher a password pelo link
CREATE OR REPLACE FUNCTION public.neg_acesso_primeira_entrada_definir(p_codigo text, p_password text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $$
DECLARE
  v_a      public.neg_acessos_tecnicos;
  v_auth   uuid;
  v_email  text;
  v_entrou timestamptz;
  v_autor  uuid;
  v_n      integer;
BEGIN
  IF p_codigo IS NULL OR p_codigo !~ '^[0-9a-f]{36}$' THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'no_data_found'; END IF;
  SELECT * INTO v_a FROM public.neg_acessos_tecnicos WHERE codigo_hash = public.fn_neg_acesso_hash(p_codigo) FOR UPDATE;
  IF NOT FOUND OR v_a.tipo <> 'primeira_entrada' OR v_a.estado <> 'pendente' THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'no_data_found'; END IF;
  IF v_a.expira_em < now() THEN RAISE EXCEPTION 'link_expirado' USING ERRCODE = 'no_data_found'; END IF;
  -- bcrypt só lê 72 bytes: conta-se em bytes, não em letras
  IF coalesce(length(p_password), 0) < 8 OR octet_length(p_password) > 72 THEN RAISE EXCEPTION 'password_curta' USING ERRCODE = 'invalid_parameter_value'; END IF;
  SELECT au.auth_user_id INTO v_auth FROM public.anew_users au WHERE au.id = v_a.anew_user_id;
  IF v_auth IS NULL THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'no_data_found'; END IF;
  -- a conta fica presa até ao fim: ninguém entra por outro lado entre a verificação e a gravação
  SELECT lower(u.email), u.last_sign_in_at INTO v_email, v_entrou FROM auth.users u WHERE u.id = v_auth FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'link_invalido' USING ERRCODE = 'no_data_found'; END IF;
  IF v_entrou IS NOT NULL THEN RAISE EXCEPTION 'ja_entrou' USING ERRCODE = 'unique_violation'; END IF;
  IF lower(p_password) = v_email THEN RAISE EXCEPTION 'password_curta' USING ERRCODE = 'invalid_parameter_value'; END IF;
  -- quem deu o link ainda pode gerir esta conta (pode ter perdido direitos, ou a conta ganho papéis, nestes 14 dias)
  SELECT au.auth_user_id INTO v_autor FROM public.anew_users au WHERE au.id = v_a.criado_por;
  IF v_autor IS NULL OR NOT public.has_anew_permission_in_org(v_autor, 'users.create', v_a.organization_id)
     OR NOT public.fn_pode_gerir_utilizador_por(v_autor, v_a.anew_user_id, 'users.create', true) THEN
    RAISE EXCEPTION 'quem_deu_ja_nao_pode' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE auth.users
     SET encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         updated_at = now()
   WHERE id = v_auth AND last_sign_in_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE EXCEPTION 'ja_entrou' USING ERRCODE = 'unique_violation'; END IF;
  UPDATE public.neg_acessos_tecnicos SET estado = 'ativo', aceite_em = now(), codigo_hash = NULL WHERE id = v_a.id;
  RETURN jsonb_build_object('organization_id', v_a.organization_id, 'email', v_a.email);
END;
$$;
REVOKE ALL ON FUNCTION public.neg_acesso_primeira_entrada_definir(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.neg_acesso_primeira_entrada_definir(text, text) TO anon, authenticated;

-- Verificação (não muda nada): as funções e quem, na Mudelar, tem conta e nunca entrou
SELECT 'neg_acesso_primeira_entrada_criar' AS objeto, to_regprocedure('public.neg_acesso_primeira_entrada_criar(uuid, uuid)') IS NOT NULL AS ok
UNION ALL SELECT 'neg_acesso_primeira_entrada_definir', to_regprocedure('public.neg_acesso_primeira_entrada_definir(text, text)') IS NOT NULL
UNION ALL SELECT 'neg_acessos_tecnicos.tipo', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'neg_acessos_tecnicos' AND column_name = 'tipo');
-- quem tem conta e nunca entrou, por empresa (estes podem receber o link da primeira entrada)
SELECT o.name AS empresa, count(*) AS com_conta_sem_entrar
FROM public.pessoas_contas pc JOIN public.anew_users au ON au.id = pc.anew_user_id JOIN auth.users u ON u.id = au.auth_user_id
JOIN public.anew_organizations o ON o.id = pc.organization_id
WHERE pc.estado = 'activa' AND u.last_sign_in_at IS NULL
GROUP BY o.name ORDER BY o.name;
