-- ============================================================
-- 20270134700000 permissoes_uma_vez_por_pedido
-- ============================================================
-- 04/12/2026 (Rúben: «percebe o porquê deste erro que acontece muito e sinto que a plataforma está lenta»).
--
-- Depois de 20270134600000 (o histórico do plano numa tabela), obra_ler_negocios passou de 8 a 21 s para 0,5 s. Mas a página dos negócios
-- e /tecnicos continuavam a dar «statement timeout»: agora em neg_ler_negocios, 20 s para os 50 negócios da Mudelar.
--
-- A causa: a mesma pergunta de permissão feita centenas de vezes no mesmo pedido.
--   - fn_quote_custos_pode(org) («vê os custos?») corre uma vez por orçamento (fn_neg_ler_orcamento) e uma vez por negócio
--     (fn_neg_ler_adendas). Cada chamada leva cerca de 200 ms (is_system_admin_user, has_anew_permission_in_org_or_ancestor,
--     fn_neg_papel_permite, para dois códigos).
--   - fn_cat_pode(org, código) corre por negócio (fn_neg_pode_gravar: «pode gravar este negócio?»), e por dentro de outras funções.
-- Num pedido, a resposta é sempre a mesma para a mesma pessoa, organização e código.
--
-- O que muda: as duas funções passam a lembrar a resposta até ao fim do pedido (da transação), numa variável local da transação
-- (set_config(..., true)), com a pessoa na chave. As regras não mudam: a função de antes continua a existir com outro nome
-- (fn_quote_custos_pode_base, fn_cat_pode_base) e é ela que responde da primeira vez. No pedido seguinte (outra transação) pergunta-se de
-- novo, por isso uma permissão dada ou tirada conta logo a seguir. Quem chama não muda: as funções que usam estes nomes passam a usar a
-- versão que lembra; as políticas e as vistas que estejam presas à função antiga (pelo OID) continuam com a antiga, sem lembrar.
--
-- Reversão (só como migration nova):
--   DROP FUNCTION public.fn_quote_custos_pode(uuid); ALTER FUNCTION public.fn_quote_custos_pode_base(uuid) RENAME TO fn_quote_custos_pode;
--   DROP FUNCTION public.fn_cat_pode(uuid, text);   ALTER FUNCTION public.fn_cat_pode_base(uuid, text) RENAME TO fn_cat_pode;
--   (e voltar a dar EXECUTE como estava: fn_quote_custos_pode a authenticated; fn_cat_pode a authenticated e service_role).
-- ============================================================
SET lock_timeout = '5s';

DO $g$ BEGIN
  IF to_regprocedure('public.fn_quote_custos_pode_base(uuid)') IS NOT NULL OR to_regprocedure('public.fn_cat_pode_base(uuid,text)') IS NOT NULL THEN
    RAISE EXCEPTION '20270134700000 já foi aplicada (existem as funções _base).';
  END IF;
  IF to_regprocedure('public.fn_quote_custos_pode(uuid)') IS NULL OR to_regprocedure('public.fn_cat_pode(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Faltam fn_quote_custos_pode(uuid) ou fn_cat_pode(uuid,text): rever antes de aplicar 20270134700000.';
  END IF;
  IF position('quotes.view_costs' IN pg_get_functiondef('public.fn_quote_custos_pode(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'fn_quote_custos_pode não é a regra dos custos esperada: rever antes de aplicar 20270134700000.';
  END IF;
END $g$;

-- ---------------------------------------------------------------- 1. «vê os custos?»
ALTER FUNCTION public.fn_quote_custos_pode(uuid) RENAME TO fn_quote_custos_pode_base;
COMMENT ON FUNCTION public.fn_quote_custos_pode_base(uuid) IS 'A regra de quem vê os custos (20270109100000). Chama-se por fn_quote_custos_pode, que lembra a resposta no pedido (20270134700000).';

CREATE FUNCTION public.fn_quote_custos_pode(p_org uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_uid uuid := auth.uid(); k text; v text; r boolean;
BEGIN
  IF p_org IS NULL OR v_uid IS NULL THEN RETURN public.fn_quote_custos_pode_base(p_org); END IF;
  k := 'olyvia.qcp_' || replace(p_org::text, '-', '');
  v := current_setting(k, true);
  IF v IS NOT NULL AND v <> '' AND split_part(v, ':', 1) = v_uid::text THEN RETURN split_part(v, ':', 2) = 't'; END IF;
  r := coalesce(public.fn_quote_custos_pode_base(p_org), false);
  PERFORM set_config(k, v_uid::text || ':' || CASE WHEN r THEN 't' ELSE 'f' END, true);
  RETURN r;
END $f$;
COMMENT ON FUNCTION public.fn_quote_custos_pode(uuid) IS 'Quem vê os custos e as margens (fn_quote_custos_pode_base), lembrado até ao fim do pedido para a mesma pessoa e organização. 20270134700000.';
REVOKE ALL ON FUNCTION public.fn_quote_custos_pode(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_quote_custos_pode(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------- 2. «pode isto nesta organização?»
ALTER FUNCTION public.fn_cat_pode(uuid, text) RENAME TO fn_cat_pode_base;
COMMENT ON FUNCTION public.fn_cat_pode_base(uuid, text) IS 'A regra das permissões do catálogo e dos negócios (20270101340000). Chama-se por fn_cat_pode, que lembra a resposta no pedido (20270134700000).';

CREATE FUNCTION public.fn_cat_pode(p_org uuid, p_perm text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_uid uuid := auth.uid(); k text; v text; r boolean;
BEGIN
  IF p_org IS NULL OR p_perm IS NULL OR v_uid IS NULL THEN RETURN public.fn_cat_pode_base(p_org, p_perm); END IF;
  -- o código vai para a chave em md5 (os nomes das variáveis só aceitam letras, números e _)
  k := 'olyvia.cp_' || replace(p_org::text, '-', '') || '_' || md5(p_perm);
  v := current_setting(k, true);
  IF v IS NOT NULL AND v <> '' AND split_part(v, ':', 1) = v_uid::text THEN RETURN split_part(v, ':', 2) = 't'; END IF;
  r := public.fn_cat_pode_base(p_org, p_perm);
  IF r IS NOT NULL THEN PERFORM set_config(k, v_uid::text || ':' || CASE WHEN r THEN 't' ELSE 'f' END, true); END IF;
  RETURN r;
END $f$;
COMMENT ON FUNCTION public.fn_cat_pode(uuid, text) IS 'As permissões do catálogo e dos negócios (fn_cat_pode_base), lembradas até ao fim do pedido para a mesma pessoa, organização e código. 20270134700000.';
REVOKE ALL ON FUNCTION public.fn_cat_pode(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_cat_pode(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------- conferir
DO $c$ BEGIN
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.fn_quote_custos_pode(uuid)'::regprocedure)
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.fn_cat_pode(uuid,text)'::regprocedure) THEN
    RAISE EXCEPTION 'CONFERIR: as funções novas não são SECURITY DEFINER';
  END IF;
  IF has_function_privilege('anon', 'public.fn_cat_pode(uuid,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.fn_quote_custos_pode(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: ficaram abertas a anon';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.fn_cat_pode(uuid,text)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.fn_quote_custos_pode(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: authenticated perdeu o EXECUTE';
  END IF;
  -- sem pessoa (aqui, no editor), passa à regra de antes
  IF public.fn_cat_pode(NULL, 'pessoas.view') IS DISTINCT FROM public.fn_cat_pode_base(NULL, 'pessoas.view') THEN
    RAISE EXCEPTION 'CONFERIR: fn_cat_pode responde diferente da regra de antes';
  END IF;
  RAISE NOTICE 'Permissões lembradas por pedido: fn_quote_custos_pode e fn_cat_pode.';
END $c$;
