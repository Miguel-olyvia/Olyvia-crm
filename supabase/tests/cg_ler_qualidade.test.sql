-- Teste · cg_ler_qualidade (migração 20270138610000). Corre dentro de uma transação e desfaz tudo.
-- Ramo RH (uetjghdkwbywbftedtth), organização Mudelar. Utilizador real autorizado: fc74d768-… (passa o cg_contexto).
-- Falha com exceção se alguma verificação não bater.
BEGIN;

CREATE TEMP TABLE _r(k text, v jsonb) ON COMMIT DROP;
GRANT ALL ON _r TO authenticated;

-- leitura antes da fixture
SELECT set_config('request.jwt.claims', json_build_object('sub', 'fc74d768-de53-4ecb-a3c2-7d254a479eda', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT 'antes', public.cg_ler_qualidade('3242e925-da26-459a-8258-be04d904e355');
RESET ROLE;

-- fixture: 1 pessoa nova, sem cargo (escritório) e sem retribuição
INSERT INTO public.pessoas (organization_id, primeiro_nome, apelido) VALUES ('3242e925-da26-459a-8258-be04d904e355', 'Teste', 'Qualidade A');

SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT 'depois', public.cg_ler_qualidade('3242e925-da26-459a-8258-be04d904e355');
RESET ROLE;

DO $$
DECLARE
  v_org uuid := '3242e925-da26-459a-8258-be04d904e355';
  r jsonb := (SELECT v FROM _r WHERE k = 'depois');
  q jsonb := r -> 'pessoas_sem_retribuicao';
  a jsonb := (SELECT v FROM _r WHERE k = 'antes') -> 'pessoas_sem_retribuicao';
  n_ind int; t_ind int; tot_ind int; m_ind int; v_k text;
BEGIN
  -- contagem independente (outra escrita da mesma regra: NOT EXISTS / LEFT JOIN)
  SELECT count(*) FILTER (WHERE r.pessoa_id IS NULL), count(*) FILTER (WHERE r.pessoa_id IS NULL AND public.fn_rh_pessoa_tecnica(v_org, p.id)), count(*)
    INTO n_ind, t_ind, tot_ind
    FROM public.pessoas p
    LEFT JOIN LATERAL (SELECT x.pessoa_id FROM public.pessoas_retribuicoes x WHERE x.pessoa_id = p.id AND x.organization_id = v_org AND x.deleted_at IS NULL
                         AND x.valido_de <= current_date AND coalesce(x.valido_ate, current_date) >= current_date LIMIT 1) r ON true
   WHERE p.organization_id = v_org AND p.deleted_at IS NULL AND coalesce(p.data_saida, current_date) >= current_date;
  SELECT count(*) INTO m_ind FROM (SELECT DISTINCT periodo_id FROM public.hr_processamento_resultados WHERE organization_id = v_org) z;

  IF (q->>'n')::int <> n_ind THEN RAISE EXCEPTION 'sem retribuição: % vs independente %', q->>'n', n_ind; END IF;
  IF (q->>'tecnicas')::int <> t_ind THEN RAISE EXCEPTION 'técnicas: % vs independente %', q->>'tecnicas', t_ind; END IF;
  IF (q->>'escritorio')::int <> n_ind - t_ind THEN RAISE EXCEPTION 'escritório: % vs independente %', q->>'escritorio', n_ind - t_ind; END IF;
  IF (q->>'tecnicas')::int + (q->>'escritorio')::int <> (q->>'n')::int THEN RAISE EXCEPTION 'técnicas + escritório <> n'; END IF;
  IF (q->>'total')::int <> tot_ind THEN RAISE EXCEPTION 'total: % vs independente %', q->>'total', tot_ind; END IF;
  IF (r->>'meses_processados')::int <> m_ind THEN RAISE EXCEPTION 'meses processados: % vs %', r->>'meses_processados', m_ind; END IF;
  -- fixture: a pessoa nova (sem cargo, sem retribuição) soma 1 a n, a escritório e ao total; técnicas e meses não mudam
  IF (q->>'n')::int <> (a->>'n')::int + 1 OR (q->>'escritorio')::int <> (a->>'escritorio')::int + 1 OR (q->>'total')::int <> (a->>'total')::int + 1
     OR (q->>'tecnicas')::int <> (a->>'tecnicas')::int OR r->'meses_processados' <> (SELECT v FROM _r WHERE k = 'antes')->'meses_processados' THEN
    RAISE EXCEPTION 'fixture: antes % depois %', a, q;
  END IF;
  -- validado a 11/12/2026 na Mudelar (antes da fixture): 45 pessoas, 32 sem retribuição em vigor (18 técnicas no total)
  IF (q->>'total')::int <> 46 OR (q->>'n')::int <> 33 THEN RAISE NOTICE 'Mudelar mudou: % de % sem retribuição (esperado 33 de 46 com a fixture)', q->>'n', q->>'total'; END IF;

  -- só contagens: chaves conhecidas e valores numéricos (nenhum nome, nenhum valor de salário)
  FOR v_k IN SELECT jsonb_object_keys(r) LOOP
    IF v_k NOT IN ('pessoas_sem_retribuicao', 'meses_processados', 'gerado_em') THEN RAISE EXCEPTION 'chave inesperada: %', v_k; END IF;
  END LOOP;
  FOR v_k IN SELECT jsonb_object_keys(q) LOOP
    IF v_k NOT IN ('n', 'tecnicas', 'escritorio', 'total') THEN RAISE EXCEPTION 'chave inesperada em pessoas_sem_retribuicao: %', v_k; END IF;
    IF jsonb_typeof(q -> v_k) <> 'number' THEN RAISE EXCEPTION '% não é número', v_k; END IF;
  END LOOP;
  IF jsonb_typeof(r -> 'meses_processados') <> 'number' THEN RAISE EXCEPTION 'meses_processados não é número'; END IF;
  IF r::text ~* '(Teste|Qualidade A|valor_base|nome)' THEN RAISE EXCEPTION 'a resposta tem texto pessoal'; END IF;

  -- permissões: anon e PUBLIC sem EXECUTE; authenticated com EXECUTE; cg_servidor_ler conhece a função
  IF has_function_privilege('anon', 'public.cg_ler_qualidade(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'anon não pode executar'; END IF;
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_qualidade(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'authenticated tem de executar'; END IF;
  IF (public.cg_servidor_ler('cg_ler_qualidade', v_org, 'fc74d768-de53-4ecb-a3c2-7d254a479eda') -> 'pessoas_sem_retribuicao' ->> 'n')::int <> (q->>'n')::int THEN
    RAISE EXCEPTION 'cg_servidor_ler devolve outra contagem';
  END IF;
END $$;

-- sem sessão (auth.uid() nulo) o cg_contexto recusa com 42501
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true); -- o cg_servidor_ler acima deixa o sub na transação
  BEGIN
    PERFORM public.cg_ler_qualidade('3242e925-da26-459a-8258-be04d904e355');
    RAISE EXCEPTION 'devia recusar sem sessão';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- utilizador sem a permissão do painel: 42501
DO $$
DECLARE v_u uuid;
BEGIN
  SELECT u.auth_user_id INTO v_u FROM public.anew_users u
   WHERE u.auth_user_id IS NOT NULL AND u.deleted_at IS NULL
     AND NOT coalesce(public.has_anew_permission_in_org_or_ancestor(u.auth_user_id, 'controlo_gestao.view', '3242e925-da26-459a-8258-be04d904e355'), false)
   LIMIT 1;
  IF v_u IS NULL THEN RAISE NOTICE 'sem utilizador sem permissão para testar'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_u::text, true);
  BEGIN
    PERFORM public.cg_ler_qualidade('3242e925-da26-459a-8258-be04d904e355');
    RAISE EXCEPTION 'devia recusar sem permissão';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT 'ok' AS cg_ler_qualidade, (SELECT v FROM _r WHERE k = 'depois') AS resultado;
ROLLBACK;
