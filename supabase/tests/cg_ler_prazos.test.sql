-- Teste · cg_ler_prazos (migração 20270138620000). Corre dentro de uma transação e desfaz tudo.
-- Ramo RH (uetjghdkwbywbftedtth), organização Mudelar. Utilizador real autorizado: fc74d768-… (passa o cg_contexto).
-- Falha com exceção se alguma verificação não bater.
BEGIN;

CREATE TEMP TABLE _r(k text, v jsonb) ON COMMIT DROP;
CREATE TEMP TABLE _p(k text, id uuid, negocio_id uuid) ON COMMIT DROP;
GRANT ALL ON _r, _p TO authenticated;

-- leitura antes da fixture
SELECT set_config('request.jwt.claims', json_build_object('sub', 'fc74d768-de53-4ecb-a3c2-7d254a479eda', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT 'antes', public.cg_ler_prazos('3242e925-da26-459a-8258-be04d904e355');
RESET ROLE;

-- fixture: 4 propostas aceites de negócios com obra, com terms válidos, inválidos, vazios e com chaves a mais
-- (os gatilhos de proposals ficam parados: só muda terms e tudo se desfaz no fim)
SET LOCAL session_replication_role = replica;
INSERT INTO _p
SELECT k, id, negocio_id FROM (
  SELECT row_number() OVER (ORDER BY p.negocio_id) rn, p.id, p.negocio_id
    FROM (SELECT DISTINCT ON (p.negocio_id) p.* FROM public.proposals p
           WHERE p.organization_id = '3242e925-da26-459a-8258-be04d904e355' AND p.accepted_at IS NOT NULL AND p.deleted_at IS NULL
             AND EXISTS (SELECT 1 FROM public.ops_obra o JOIN public.negocios n ON n.id = o.negocio_id AND n.deleted_at IS NULL
                          WHERE o.negocio_id = p.negocio_id AND o.organization_id = p.organization_id)
           ORDER BY p.negocio_id, p.accepted_at DESC, p.id) p) z
  JOIN (VALUES (1, 'valido'), (2, 'invalido'), (3, 'decimal'), (4, 'texto')) v(n, k) ON v.n = z.rn;
UPDATE public.proposals p SET terms = CASE x.k
    WHEN 'valido'   THEN '{"prazo_execucao_dias": 20, "inicio_previsto": "2027-01-11", "pagamento": "metade", "garantia_anos": 2, "notas_internas": "não sai", "margem": 0.4}'::jsonb
    WHEN 'invalido' THEN '{"prazo_execucao_dias": 0, "inicio_previsto": "2027-02-30"}'::jsonb
    WHEN 'decimal'  THEN '{"prazo_execucao_dias": 12.5, "inicio_previsto": "11/01/2027"}'::jsonb
    WHEN 'texto'    THEN '{"prazo_execucao_dias": "20", "inicio_previsto": 20270111}'::jsonb END
  FROM _p x WHERE x.id = p.id;
SET LOCAL session_replication_role = origin;

SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT 'depois', public.cg_ler_prazos('3242e925-da26-459a-8258-be04d904e355');
RESET ROLE;

DO $$
DECLARE
  v_org uuid := '3242e925-da26-459a-8258-be04d904e355';
  r jsonb := (SELECT v FROM _r WHERE k = 'depois');
  a jsonb := (SELECT v FROM _r WHERE k = 'antes');
  e jsonb; v_k text; n_ind int; n_fix int;
  linha_de jsonb;
BEGIN
  IF jsonb_typeof(r) <> 'array' THEN RAISE EXCEPTION 'não é uma lista: %', jsonb_typeof(r); END IF;
  SELECT count(*) INTO n_fix FROM _p;
  IF n_fix < 4 THEN RAISE EXCEPTION 'fixture: só % propostas aceites com obra', n_fix; END IF;

  -- contagem independente: negócios (não apagados) com obra e com pelo menos uma proposta aceite não apagada
  SELECT count(DISTINCT p.negocio_id) INTO n_ind
    FROM public.proposals p
    JOIN public.ops_obra o ON o.negocio_id = p.negocio_id AND o.organization_id = v_org
    JOIN public.negocios n ON n.id = p.negocio_id AND n.deleted_at IS NULL AND n.organization_id = v_org
   WHERE p.organization_id = v_org AND p.accepted_at IS NOT NULL AND p.deleted_at IS NULL;
  IF jsonb_array_length(r) <> n_ind THEN RAISE EXCEPTION 'linhas: % vs independente %', jsonb_array_length(r), n_ind; END IF;
  IF jsonb_array_length(a) <> n_ind THEN RAISE EXCEPTION 'linhas antes: % vs %', jsonb_array_length(a), n_ind; END IF;
  IF (SELECT count(DISTINCT x ->> 'negocio_id') FROM jsonb_array_elements(r) x) <> n_ind THEN RAISE EXCEPTION 'negócio repetido'; END IF;

  -- só as 5 chaves (nunca pagamento, garantia, notas, margens nem outras chaves de terms)
  FOR e IN SELECT * FROM jsonb_array_elements(r) LOOP
    FOR v_k IN SELECT jsonb_object_keys(e) LOOP
      IF v_k NOT IN ('negocio_id', 'proposta', 'prazo_execucao_dias', 'inicio_previsto', 'aceite_em') THEN RAISE EXCEPTION 'chave inesperada: %', v_k; END IF;
    END LOOP;
  END LOOP;
  IF r::text ~* '(pagamento|garantia|notas_internas|margem|metade)' THEN RAISE EXCEPTION 'saiu mais do que as 2 chaves de terms'; END IF;

  -- terms válido → as 2 chaves; inválidos (0, 30 fev, decimal, outra forma de data, número em texto, data em número) → null
  linha_de := (SELECT x FROM jsonb_array_elements(r) x, _p WHERE _p.k = 'valido' AND x ->> 'negocio_id' = _p.negocio_id::text);
  IF linha_de -> 'prazo_execucao_dias' <> '20'::jsonb OR linha_de ->> 'inicio_previsto' <> '2027-01-11' THEN RAISE EXCEPTION 'válido: %', linha_de; END IF;
  IF linha_de ->> 'proposta' IS NULL OR linha_de ->> 'aceite_em' IS NULL THEN RAISE EXCEPTION 'proposta/aceite_em em falta: %', linha_de; END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(r) x, _p WHERE _p.k <> 'valido' AND x ->> 'negocio_id' = _p.negocio_id::text LOOP
    IF e -> 'prazo_execucao_dias' <> 'null'::jsonb OR e -> 'inicio_previsto' <> 'null'::jsonb THEN RAISE EXCEPTION 'inválido devia dar null: %', e; END IF;
  END LOOP;
  -- sem terms (as restantes): as duas chaves a null
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(a) x WHERE x -> 'prazo_execucao_dias' <> 'null'::jsonb OR x -> 'inicio_previsto' <> 'null'::jsonb) THEN
    RAISE NOTICE 'antes da fixture já havia propostas com prazo prometido';
  END IF;

  -- permissões: anon e PUBLIC sem EXECUTE; authenticated com EXECUTE; cg_servidor_ler conhece a função
  IF has_function_privilege('anon', 'public.cg_ler_prazos(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'anon não pode executar'; END IF;
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_prazos(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'authenticated tem de executar'; END IF;
  IF public.cg_servidor_ler('cg_ler_prazos', v_org, 'fc74d768-de53-4ecb-a3c2-7d254a479eda') IS DISTINCT FROM r THEN
    RAISE EXCEPTION 'cg_servidor_ler devolve outra coisa';
  END IF;
END $$;

-- sem sessão (auth.uid() nulo) o cg_contexto recusa com 42501
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true); -- o cg_servidor_ler acima deixa o sub na transação
  BEGIN
    PERFORM public.cg_ler_prazos('3242e925-da26-459a-8258-be04d904e355');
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
    PERFORM public.cg_ler_prazos('3242e925-da26-459a-8258-be04d904e355');
    RAISE EXCEPTION 'devia recusar sem permissão';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT 'ok' AS cg_ler_prazos, jsonb_array_length((SELECT v FROM _r WHERE k = 'antes')) AS negocios_com_obra_e_proposta_aceite,
  (SELECT count(*) FROM jsonb_array_elements((SELECT v FROM _r WHERE k = 'antes')) x WHERE x -> 'prazo_execucao_dias' <> 'null'::jsonb AND x -> 'inicio_previsto' <> 'null'::jsonb) AS com_prazo_prometido;
ROLLBACK;
