-- ============================================================
-- 20270137600000 desempenho_ambito_uma_vez_por_pedido
-- ============================================================
-- 10/12/2026 (Rúben: «a Olyvia está muito pesada; uma otimização e uma limpeza a sério»).
--
-- Medido no testarh, como o Rúben (541 negócios da Mudelar): neg_ler_negocios leva 1,9 s no servidor e chega a dar «statement timeout».
-- Perto de metade é fn_neg_pode_gravar («pode gravar este negócio?»), que corre uma vez por negócio. Por dentro:
--   - fn_neg_no_ambito → fn_neg_ambito_tudo(org, código): «vê todos os negócios desta organização?». Cerca de 2,5 ms por chamada
--     (fn_ambito_admin e has_anew_permission_in_org para sete códigos), sempre com a mesma resposta no mesmo pedido: 1,36 s nos 541.
--   - fn_neg_so_execucao(org, código): «só executa (técnico)?». A mesma pergunta, também por negócio.
-- É o mesmo caso de 20270134700000 (fn_cat_pode e fn_quote_custos_pode): a mesma pergunta de permissão feita centenas de vezes no
-- mesmo pedido.
--
-- O que muda: as duas funções passam a lembrar a resposta até ao fim do pedido (da transação), numa variável local da transação
-- (set_config(..., true)), com a pessoa na chave. As regras não mudam: a função de antes continua a existir com outro nome
-- (..._base) e é ela que responde da primeira vez. No pedido seguinte pergunta-se de novo, por isso uma permissão dada ou tirada conta
-- logo a seguir. Quem chama não muda: as funções que usam estes nomes passam a usar a versão que lembra; políticas ou vistas presas à
-- função antiga (pelo OID) continuam com a antiga, sem lembrar.
--
-- E dois índices em falta (a leitura das faturas e dos pagamentos de um negócio percorria a tabela toda):
--   faturas(negocio_id), pagamentos(fatura_id). Só se criam se a coluna existir e ainda não houver índice nela.
--
-- Cópia antes de mudar: as definições das duas funções ficam em copias.funcoes_2026_12_10 (pg_get_functiondef).
-- Aplicada no testarh (uetjghdkwbywbftedtth) a 10/12/2026 pelo SQL Editor: neg_ler_negocios da Mudelar como o Rúben de 2,34 s para 1,42 s;
-- as respostas de antes e de depois são as mesmas (comparadas com as funções _base).
--
-- Reversão (só como migration nova):
--   DROP FUNCTION public.fn_neg_ambito_tudo(uuid, text); ALTER FUNCTION public.fn_neg_ambito_tudo_base(uuid, text) RENAME TO fn_neg_ambito_tudo;
--   DROP FUNCTION public.fn_neg_so_execucao(uuid, text); ALTER FUNCTION public.fn_neg_so_execucao_base(uuid, text) RENAME TO fn_neg_so_execucao;
--   (os acessos ficam com a função _base ao mudar o nome; ver a cópia em copias.funcoes_2026_12_10). Os índices: DROP INDEX public.faturas_negocio_id_idx,
--   public.pagamentos_fatura_id_idx.
-- ============================================================
SET lock_timeout = '5s';

DO $g$ BEGIN
  IF to_regprocedure('public.fn_neg_ambito_tudo_base(uuid,text)') IS NOT NULL OR to_regprocedure('public.fn_neg_so_execucao_base(uuid,text)') IS NOT NULL THEN
    RAISE EXCEPTION '20270137600000 já foi aplicada (existem as funções _base).';
  END IF;
  IF to_regprocedure('public.fn_neg_ambito_tudo(uuid,text)') IS NULL OR to_regprocedure('public.fn_neg_so_execucao(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Faltam fn_neg_ambito_tudo(uuid,text) ou fn_neg_so_execucao(uuid,text): rever antes de aplicar 20270137600000.';
  END IF;
  IF position('fn_ambito_admin' IN pg_get_functiondef('public.fn_neg_ambito_tudo(uuid,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'fn_neg_ambito_tudo não é a regra do âmbito esperada: rever antes de aplicar 20270137600000.';
  END IF;
END $g$;

-- ---------------------------------------------------------------- 0. cópia das definições de antes
CREATE SCHEMA IF NOT EXISTS copias;
CREATE TABLE IF NOT EXISTS copias.funcoes_2026_12_10 (funcao text PRIMARY KEY, definicao text NOT NULL, copiada_em timestamptz NOT NULL DEFAULT now());
ALTER TABLE copias.funcoes_2026_12_10 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE copias.funcoes_2026_12_10 FROM PUBLIC, anon, authenticated;
INSERT INTO copias.funcoes_2026_12_10 (funcao, definicao)
SELECT f, pg_get_functiondef(f::regprocedure) FROM unnest(ARRAY['public.fn_neg_ambito_tudo(uuid,text)', 'public.fn_neg_so_execucao(uuid,text)']) AS f
ON CONFLICT (funcao) DO NOTHING;

-- ---------------------------------------------------------------- 1. «vê todos os negócios desta organização?»
ALTER FUNCTION public.fn_neg_ambito_tudo(uuid, text) RENAME TO fn_neg_ambito_tudo_base;
COMMENT ON FUNCTION public.fn_neg_ambito_tudo_base(uuid, text) IS 'A regra do âmbito «todos os negócios» (20270119500000). Chama-se por fn_neg_ambito_tudo, que lembra a resposta no pedido (20270137600000).';

CREATE FUNCTION public.fn_neg_ambito_tudo(p_org uuid, p_perm text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_uid uuid := auth.uid(); k text; v text; r boolean;
BEGIN
  IF p_org IS NULL OR p_perm IS NULL OR v_uid IS NULL THEN RETURN public.fn_neg_ambito_tudo_base(p_org, p_perm); END IF;
  -- o código vai para a chave em md5 (os nomes das variáveis só aceitam letras, números e _)
  k := 'olyvia.nat_' || replace(p_org::text, '-', '') || '_' || md5(p_perm);
  v := current_setting(k, true);
  IF v IS NOT NULL AND v <> '' AND split_part(v, ':', 1) = v_uid::text THEN RETURN split_part(v, ':', 2) = 't'; END IF;
  r := public.fn_neg_ambito_tudo_base(p_org, p_perm);
  IF r IS NOT NULL THEN PERFORM set_config(k, v_uid::text || ':' || CASE WHEN r THEN 't' ELSE 'f' END, true); END IF;
  RETURN r;
END $f$;
COMMENT ON FUNCTION public.fn_neg_ambito_tudo(uuid, text) IS 'O âmbito «todos os negócios» (fn_neg_ambito_tudo_base), lembrado até ao fim do pedido para a mesma pessoa, organização e código. 20270137600000.';
-- os mesmos acessos de antes: só o dono (postgres) a chama, por dentro das funções SECURITY DEFINER
REVOKE ALL ON FUNCTION public.fn_neg_ambito_tudo(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------- 2. «só executa (o técnico)?»
ALTER FUNCTION public.fn_neg_so_execucao(uuid, text) RENAME TO fn_neg_so_execucao_base;
COMMENT ON FUNCTION public.fn_neg_so_execucao_base(uuid, text) IS 'A regra de quem só executa (20270111100000). Chama-se por fn_neg_so_execucao, que lembra a resposta no pedido (20270137600000).';

CREATE FUNCTION public.fn_neg_so_execucao(p_org uuid, p_perm text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_uid uuid := auth.uid(); k text; v text; r boolean;
BEGIN
  IF p_org IS NULL OR p_perm IS NULL OR v_uid IS NULL THEN RETURN public.fn_neg_so_execucao_base(p_org, p_perm); END IF;
  k := 'olyvia.nse_' || replace(p_org::text, '-', '') || '_' || md5(p_perm);
  v := current_setting(k, true);
  IF v IS NOT NULL AND v <> '' AND split_part(v, ':', 1) = v_uid::text THEN RETURN split_part(v, ':', 2) = 't'; END IF;
  r := public.fn_neg_so_execucao_base(p_org, p_perm);
  IF r IS NOT NULL THEN PERFORM set_config(k, v_uid::text || ':' || CASE WHEN r THEN 't' ELSE 'f' END, true); END IF;
  RETURN r;
END $f$;
COMMENT ON FUNCTION public.fn_neg_so_execucao(uuid, text) IS 'Quem só executa (fn_neg_so_execucao_base), lembrado até ao fim do pedido para a mesma pessoa, organização e código. 20270137600000.';
-- os mesmos acessos de antes: o dono (postgres) e service_role
REVOKE ALL ON FUNCTION public.fn_neg_so_execucao(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_neg_so_execucao(uuid, text) TO service_role;

-- ---------------------------------------------------------------- 3. índices em falta
DO $i$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'faturas' AND column_name = 'negocio_id')
     AND NOT EXISTS (SELECT 1 FROM pg_index x JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = x.indkey[0]
                     WHERE x.indrelid = 'public.faturas'::regclass AND a.attname = 'negocio_id') THEN
    CREATE INDEX faturas_negocio_id_idx ON public.faturas (negocio_id);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pagamentos' AND column_name = 'fatura_id')
     AND NOT EXISTS (SELECT 1 FROM pg_index x JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = x.indkey[0]
                     WHERE x.indrelid = 'public.pagamentos'::regclass AND a.attname = 'fatura_id') THEN
    CREATE INDEX pagamentos_fatura_id_idx ON public.pagamentos (fatura_id);
  END IF;
END $i$;
