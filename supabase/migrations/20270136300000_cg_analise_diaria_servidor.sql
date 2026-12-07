-- ==============================================================================
-- Controlo de Gestão · Analista: análise do dia no servidor, às 7h de Lisboa, nos dias úteis, por email (ponto 4)
-- Aprovado pelo utilizador em 07/12/2026 (tabela cg_analista_analises; email pelo SMTP da organização).
--
-- Quem quer recebe: cada pessoa liga no Analista «Receber a análise do dia por email» (fica na sua memória,
-- cg_analista_memoria, chave 'diaria': {"email": true, "sem_nomes": bool}). Desligado por omissão.
--
-- Como corre:
--   pg_cron (de hora a hora, só faz alguma coisa entre as 7h e as 9h de Lisboa, segunda a sexta)
--     → cg_an_diaria_disparar(): um pedido à Edge Function controlo-gestao-diaria por pessoa que ainda não tem a de hoje
--     → a função lê os dados com cg_servidor_ler, «como» essa pessoa (as mesmas funções e verificações do ecrã:
--       se perdeu o acesso, a leitura é recusada), monta o painel sem ecrã, o Analista faz a análise, grava-a aqui
--       e envia-a pelo SMTP da organização.
--   As 8h e as 9h só voltam a tentar quem falhou.
-- Só objetos do Controlo de Gestão. Não mexe em nenhuma tabela nem função de outro módulo.
-- ==============================================================================
SET lock_timeout = '5s';

-- ------------------------------------------------------------------ 1. a tabela
CREATE TABLE public.cg_analista_analises (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid        NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  user_id        uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dia            date        NOT NULL,
  estado         text        NOT NULL DEFAULT 'a_gerar' CHECK (estado IN ('a_gerar', 'feita', 'falhou')),
  texto          text        CHECK (char_length(texto) <= 40000),
  numeros        jsonb       CHECK (numeros IS NULL OR pg_column_size(numeros) <= 32768),
  sem_nomes      boolean     NOT NULL DEFAULT false,
  email_enviado  boolean     NOT NULL DEFAULT false,
  erro           text        CHECK (erro IS NULL OR erro ~ '^[a-z_]{1,40}$'),
  criado_em      timestamptz NOT NULL DEFAULT now(),
  feito_em       timestamptz,
  UNIQUE (org_id, user_id, dia)
);
ALTER TABLE public.cg_analista_analises ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cg_analista_analises FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------ 2. para o ecrã: a análise de hoje (dia de Lisboa) da própria pessoa
CREATE FUNCTION public.cg_an_analise_hoje(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v jsonb;
BEGIN
  PERFORM public.cg_contexto(p_org);
  SELECT jsonb_build_object('dia', a.dia, 'texto', a.texto, 'feito_em', a.feito_em, 'sem_nomes', a.sem_nomes, 'email_enviado', a.email_enviado)
    INTO v FROM public.cg_analista_analises a
   WHERE a.org_id = p_org AND a.user_id = auth.uid() AND a.estado = 'feita'
     AND a.dia = (now() AT TIME ZONE 'Europe/Lisbon')::date;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.cg_an_analise_hoje(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cg_an_analise_hoje(uuid) TO authenticated;

-- ------------------------------------------------------------------ 3. só para o servidor: ler «como» a pessoa
-- As mesmas funções que o ecrã chama, com auth.uid() = p_user nesta transação: as verificações de cg_contexto
-- (permissões, âmbito, custos) e as flags (€/h por pessoa, por ofício) são as da pessoa. Lista fechada de funções.
CREATE FUNCTION public.cg_servidor_ler(p_fn text, p_org uuid, p_user uuid, p_args jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v jsonb;
BEGIN
  IF p_fn IS NULL OR p_fn NOT IN ('cg_ler_base', 'cg_ler_oficios', 'cg_ler_saude', 'cg_ler_fontes', 'cg_ler_funil', 'cg_ler_operacao',
                                  'cg_ler_compras', 'cg_ler_agentes', 'cg_ler_equipamentos_obras', 'cg_an_acoes_listar', 'cg_an_memoria_ler') THEN
    RAISE EXCEPTION 'Função não permitida.' USING ERRCODE = '22023';
  END IF;
  IF p_org IS NULL OR p_user IS NULL THEN
    RAISE EXCEPTION 'Faltam a organização ou a pessoa.' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  PERFORM set_config('statement_timeout', '60s', true);
  IF p_fn = 'cg_ler_base' THEN
    v := public.cg_ler_base(p_org, coalesce((p_args ->> 'sem_oficios')::boolean, false));
  ELSIF p_fn = 'cg_an_memoria_ler' THEN
    v := public.cg_an_memoria_ler(p_org, p_args ->> 'chave');
  ELSE
    EXECUTE format('SELECT to_jsonb(public.%I($1))', p_fn) INTO v USING p_org;
  END IF;
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.cg_servidor_ler(text, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cg_servidor_ler(text, uuid, uuid, jsonb) TO service_role;

-- ------------------------------------------------------------------ 4. o token do pg_cron (como os agentes da obra)
CREATE FUNCTION public.cg_an_diaria_segredo_confere(p_token text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'vault' AS $$
  SELECT coalesce(length(p_token) >= 32 AND p_token = (
    SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'cg_diaria_segredo' LIMIT 1), false)
$$;
REVOKE ALL ON FUNCTION public.cg_an_diaria_segredo_confere(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cg_an_diaria_segredo_confere(text) TO service_role;

-- ------------------------------------------------------------------ 5. o que o pg_cron corre: um pedido por pessoa a quem falta a de hoje
CREATE FUNCTION public.cg_an_diaria_disparar()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions', 'vault' AS $$
DECLARE
  v_agora timestamp := now() AT TIME ZONE 'Europe/Lisbon';
  v_url text; v_chave text; r record; n integer := 0;
BEGIN
  IF extract(hour FROM v_agora) NOT BETWEEN 7 AND 9 OR extract(isodow FROM v_agora) > 5 THEN RETURN 0; END IF;
  SELECT s.decrypted_secret INTO v_url FROM vault.decrypted_secrets s WHERE s.name = 'erp_funcoes_url' LIMIT 1;
  SELECT s.decrypted_secret INTO v_chave FROM vault.decrypted_secrets s WHERE s.name = 'cg_diaria_segredo' LIMIT 1;
  IF v_url IS NULL OR v_chave IS NULL THEN
    RAISE WARNING 'cg_an_diaria_disparar: falta % no Vault.', CASE WHEN v_url IS NULL THEN 'erp_funcoes_url' ELSE 'cg_diaria_segredo' END;
    RETURN 0;
  END IF;
  FOR r IN
    SELECT m.org_id, m.user_id FROM public.cg_analista_memoria m
     WHERE m.chave = 'diaria' AND coalesce((m.dados ->> 'email')::boolean, false)
       AND NOT EXISTS (SELECT 1 FROM public.cg_analista_analises a
                        WHERE a.org_id = m.org_id AND a.user_id = m.user_id AND a.dia = v_agora::date
                          AND (a.estado = 'feita' OR (a.estado = 'a_gerar' AND a.criado_em > now() - interval '30 minutes')))
  LOOP
    PERFORM net.http_post(
      url := rtrim(v_url, '/') || '/controlo-gestao-diaria',
      headers := jsonb_build_object('Authorization', 'Bearer ' || v_chave, 'Content-Type', 'application/json'),
      body := jsonb_build_object('org', r.org_id, 'user', r.user_id),
      timeout_milliseconds := 300000);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.cg_an_diaria_disparar() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------ 6. o segredo e o agendamento
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'cg_diaria_segredo') THEN
    PERFORM vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'cg_diaria_segredo',
      'O token com que o pg_cron chama a Edge Function controlo-gestao-diaria (20270136300000).');
  END IF;
END $do$;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.unschedule('cg-analise-diaria') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cg-analise-diaria');
    -- de hora a hora aos 5 minutos; a função só faz alguma coisa entre as 7h e as 9h de Lisboa, nos dias úteis
    PERFORM cron.schedule('cg-analise-diaria', '5 * * * *', $cron$SELECT public.cg_an_diaria_disparar()$cron$);
  ELSE
    RAISE WARNING 'Sem pg_cron ou pg_net: a análise do dia não ficou agendada.';
  END IF;
END $do$;

NOTIFY pgrst, 'reload schema';

-- Para confirmar:
--   SELECT jobname, schedule FROM cron.job WHERE jobname = 'cg-analise-diaria';
--   SELECT dia, estado, email_enviado, erro, feito_em FROM public.cg_analista_analises ORDER BY criado_em DESC LIMIT 10;
-- Para parar:
--   SELECT cron.unschedule('cg-analise-diaria');
