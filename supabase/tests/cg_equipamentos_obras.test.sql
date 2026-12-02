-- Teste · cg_ler_equipamentos_obras (migração 20270133600000). Corre dentro de uma transação e desfaz tudo.
-- Ramo RH (uetjghdkwbywbftedtth), organização Mudelar. Utilizador real autorizado: fc74d768-… (passa o cg_contexto).
-- Falha com exceção se alguma verificação não bater.
BEGIN;

CREATE TEMP TABLE _r(v jsonb) ON COMMIT DROP;
GRANT ALL ON _r TO authenticated;

SELECT set_config('request.jwt.claims', json_build_object('sub', 'fc74d768-de53-4ecb-a3c2-7d254a479eda', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT public.cg_ler_equipamentos_obras('3242e925-da26-459a-8258-be04d904e355');
RESET ROLE;

DO $$
DECLARE
  v_org uuid := '3242e925-da26-459a-8258-be04d904e355';
  r jsonb := (SELECT v FROM _r);
  n_eq int; n_eq_ind int; n_com int; n_com_ind int; n_obras int; n_obras_ind int; n_pares int; n_pares_ind int;
  v_sem uuid; v_sem_ind uuid; v_mau int;
BEGIN
  -- contagem independente (outra escrita da mesma regra: EXISTS em vez de junções)
  WITH ob AS (SELECT ob.id, ob.estado_emylia->'plano'->'tasks' tk FROM public.ops_obra ob JOIN public.negocios n ON n.id = ob.negocio_id AND n.deleted_at IS NULL
              WHERE ob.organization_id = v_org AND n.organization_id = v_org AND jsonb_typeof(ob.estado_emylia->'plano'->'tasks') = 'array'),
       ch AS (SELECT DISTINCT ob.id obra, c AS chave FROM ob, jsonb_array_elements(ob.tk) t, jsonb_array_elements_text(CASE WHEN jsonb_typeof(t->'svcs') = 'array' THEN t->'svcs' ELSE '[]' END) c),
       par AS (SELECT DISTINCT e.id equip, ch.obra FROM public.cat_equipamentos e, ch
               WHERE e.organization_id = v_org AND e.apagado_em IS NULL
                 AND EXISTS (SELECT 1 FROM public.cat_servico_equipamentos se, public.services s
                             WHERE se.equipamento_id = e.id AND se.organization_id = v_org AND s.id = se.service_id AND s.organization_id = v_org AND s.chave = ch.chave))
  SELECT (SELECT count(*) FROM public.cat_equipamentos e WHERE e.organization_id = v_org AND e.apagado_em IS NULL),
         (SELECT count(DISTINCT equip) FROM par), (SELECT count(DISTINCT obra) FROM par), (SELECT count(*) FROM par)
    INTO n_eq_ind, n_com_ind, n_obras_ind, n_pares_ind;

  n_eq := jsonb_array_length(r->'equip');
  SELECT count(*) INTO n_com FROM jsonb_array_elements(r->'equip') x WHERE jsonb_array_length(x->'obras') > 0;
  n_obras := jsonb_array_length(r->'obras');
  SELECT count(*) INTO n_pares FROM jsonb_array_elements(r->'equip') x, jsonb_array_elements(x->'obras') o;

  IF n_eq <> n_eq_ind THEN RAISE EXCEPTION 'equipamentos: % vs independente %', n_eq, n_eq_ind; END IF;
  IF n_com <> n_com_ind THEN RAISE EXCEPTION 'equipamentos com obra: % vs independente %', n_com, n_com_ind; END IF;
  IF n_obras <> n_obras_ind THEN RAISE EXCEPTION 'obras com equipamento: % vs independente %', n_obras, n_obras_ind; END IF;
  IF n_pares <> n_pares_ind THEN RAISE EXCEPTION 'pares equipamento-obra: % vs independente %', n_pares, n_pares_ind; END IF;
  -- validado à mão a 02/12/2026 na Mudelar: 38 de 43 equipamentos em obras
  IF n_eq <> 43 OR n_com <> 38 THEN RAISE NOTICE 'Mudelar mudou: % de % equipamentos em obras (esperado 38 de 43 a 02/12)', n_com, n_eq; END IF;

  -- um equipamento sem obra vem com obras = [] («sem obra» no ecrã) e não tem mesmo nenhum serviço usado num plano
  SELECT (x->>'id')::uuid INTO v_sem FROM jsonb_array_elements(r->'equip') x WHERE jsonb_array_length(x->'obras') = 0 ORDER BY x->>'id' LIMIT 1;
  IF v_sem IS NULL THEN RAISE EXCEPTION 'esperava pelo menos um equipamento sem obra'; END IF;
  IF EXISTS (SELECT 1 FROM public.cat_servico_equipamentos se JOIN public.services s ON s.id = se.service_id
             JOIN public.ops_obra ob ON ob.organization_id = v_org
             CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(ob.estado_emylia->'plano'->'tasks') = 'array' THEN ob.estado_emylia->'plano'->'tasks' ELSE '[]' END) t
             WHERE se.equipamento_id = v_sem AND t->'svcs' ? s.chave
               AND EXISTS (SELECT 1 FROM public.negocios n WHERE n.id = ob.negocio_id AND n.deleted_at IS NULL)) THEN
    RAISE EXCEPTION 'o equipamento % vem «sem obra» mas um serviço dele está num plano', v_sem;
  END IF;

  -- cada referência (obra, posição) do equipamento existe na lista de obras/tarefas
  SELECT count(*) INTO v_mau FROM jsonb_array_elements(r->'equip') x, jsonb_array_elements(x->'obras') o, jsonb_array_elements(o->'t') i
   WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'obras') ob, jsonb_array_elements(ob->'tarefas') tt WHERE ob->>'id' = o->>'id' AND tt->'i' = i);
  IF v_mau > 0 THEN RAISE EXCEPTION '% referências de tarefa sem correspondência', v_mau; END IF;

  -- permissões: anon e PUBLIC sem EXECUTE; authenticated com EXECUTE
  IF has_function_privilege('anon', 'public.cg_ler_equipamentos_obras(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'anon não pode executar'; END IF;
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_equipamentos_obras(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'authenticated tem de executar'; END IF;
END $$;

-- sem sessão (auth.uid() nulo) o cg_contexto recusa com 42501
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  BEGIN
    PERFORM public.cg_ler_equipamentos_obras('3242e925-da26-459a-8258-be04d904e355');
    RAISE EXCEPTION 'devia recusar sem sessão';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT 'ok' AS cg_equipamentos_obras,
  (SELECT jsonb_array_length(v->'obras') FROM _r) AS obras_com_equipamento,
  (SELECT count(*) FROM _r, jsonb_array_elements(v->'equip') x WHERE jsonb_array_length(x->'obras') > 0) AS equipamentos_com_obra,
  (SELECT jsonb_array_length(v->'equip') FROM _r) AS equipamentos,
  (SELECT length(v::text) / 1024 FROM _r) AS kb;
ROLLBACK;
