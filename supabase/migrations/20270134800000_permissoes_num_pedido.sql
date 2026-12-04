-- ============================================================
-- 20270134800000 permissoes_num_pedido
-- ============================================================
-- 04/12/2026 (Rúben: «sinto que a plataforma está lenta»; depois «Sim, reduz a carga»).
--
-- A página dos Negócios (e a ficha da pessoa) lê as permissões de quem entrou com um fn_cat_pode(org, código) por código: cerca de 50
-- pedidos à base de cada vez que abre (e lia duas vezes). Cada pedido passa pela autenticação e pela ligação, e na máquina pequena da
-- base de teste isso somava segundos.
--
-- O que muda: fn_cat_pode_varios(p_org, p_perms) responde a todos os códigos num pedido só, com a MESMA fn_cat_pode (as regras não
-- mudam: é a função que o servidor usa para decidir). Devolve { código: true | false | null }. Corre com os direitos de quem chama
-- (SECURITY INVOKER): só responde ao que fn_cat_pode já respondia a essa pessoa.
--
-- O ecrã usa-a quando existe; sem ela volta a um pedido por código, como antes.
--
-- Reversão (só como migration nova): DROP FUNCTION public.fn_cat_pode_varios(uuid, text[]);
-- ============================================================
SET lock_timeout = '5s';

DO $g$ BEGIN
  IF to_regprocedure('public.fn_cat_pode(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Falta fn_cat_pode(uuid,text): rever antes de aplicar 20270134800000.';
  END IF;
END $g$;

CREATE OR REPLACE FUNCTION public.fn_cat_pode_varios(p_org uuid, p_perms text[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT coalesce(jsonb_object_agg(x.c, public.fn_cat_pode(p_org, x.c)), '{}'::jsonb)
  FROM (SELECT DISTINCT c FROM unnest(p_perms[1:200]) AS c WHERE c IS NOT NULL AND c <> '') AS x
  WHERE p_org IS NOT NULL;
$f$;
COMMENT ON FUNCTION public.fn_cat_pode_varios(uuid, text[]) IS 'As permissões de quem entrou para vários códigos num pedido só: { código: fn_cat_pode(org, código) }. No máximo 200 códigos. 20270134800000.';
REVOKE ALL ON FUNCTION public.fn_cat_pode_varios(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_cat_pode_varios(uuid, text[]) TO authenticated, service_role;

-- ---------------------------------------------------------------- conferir
DO $c$ BEGIN
  IF has_function_privilege('anon', 'public.fn_cat_pode_varios(uuid,text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: fn_cat_pode_varios ficou aberta a anon';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.fn_cat_pode_varios(uuid,text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: authenticated sem EXECUTE em fn_cat_pode_varios';
  END IF;
  IF public.fn_cat_pode_varios(NULL, ARRAY['pessoas.view']) <> '{}'::jsonb THEN
    RAISE EXCEPTION 'CONFERIR: sem organização devia responder {}';
  END IF;
  RAISE NOTICE 'fn_cat_pode_varios pronta.';
END $c$;
