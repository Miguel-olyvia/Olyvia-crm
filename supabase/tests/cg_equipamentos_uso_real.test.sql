-- Teste · uso real dos equipamentos em cg_ler_equipamentos_obras (migração 20270133700000). Corre numa transação e desfaz tudo.
-- Ramo RH (uetjghdkwbywbftedtth), organização Mudelar. Utilizador real autorizado: fc74d768-… (passa o cg_contexto).
-- Falha com exceção se alguma verificação não bater.
--   1. horas_reais/n_reais de cada máquina = contagem independente (EXISTS em vez de junções);
--   2. a Prensa de multicamada (serviço «canal») conta a Canalização da OB-1004 (5 h, validada) — contado à mão;
--   3. uma tarefa feita com 2 serviços que usam a mesma máquina conta uma vez só;
--   4. tarefas em curso ou sem exec não contam;
--   5. anon sem EXECUTE.
BEGIN;

CREATE TEMP TABLE _r(k text, v jsonb, ms numeric) ON COMMIT DROP;
GRANT ALL ON _r TO authenticated;

SELECT set_config('request.jwt.claims', json_build_object('sub', 'fc74d768-de53-4ecb-a3c2-7d254a479eda', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE t0 timestamptz := clock_timestamp(); v jsonb; BEGIN
  v := public.cg_ler_equipamentos_obras('3242e925-da26-459a-8258-be04d904e355');
  INSERT INTO _r VALUES ('antes', v, round(extract(epoch FROM clock_timestamp() - t0) * 1000, 1));
END $$;
RESET ROLE;

DO $$
DECLARE
  v_org uuid := '3242e925-da26-459a-8258-be04d904e355';
  r jsonb := (SELECT v FROM _r WHERE k = 'antes');
  v_mau int; v_prensa uuid; v_h numeric; v_n int; v_t jsonb;
BEGIN
  -- 1. contagem independente, por máquina: tarefas feitas/validadas com ALGUM serviço ligado a ela (cada tarefa uma vez)
  WITH ob AS (SELECT ob.id, ob.estado_emylia->'plano'->'tasks' tk FROM public.ops_obra ob
              WHERE ob.organization_id = v_org AND jsonb_typeof(ob.estado_emylia->'plano'->'tasks') = 'array'
                AND EXISTS (SELECT 1 FROM public.negocios n WHERE n.id = ob.negocio_id AND n.organization_id = v_org AND n.deleted_at IS NULL)),
       tr AS (SELECT ob.id obra, t FROM ob, jsonb_array_elements(ob.tk) t
              WHERE t->'exec'->>'estado' IN ('feita', 'validada') AND jsonb_typeof(t->'svcs') = 'array'),
       ind AS (SELECT e.id, coalesce(sum(CASE WHEN jsonb_typeof(tr.t->'exec'->'horas') = 'number' THEN (tr.t->'exec'->>'horas')::numeric ELSE 0 END), 0) h,
                      count(tr.obra) n
               FROM public.cat_equipamentos e
               LEFT JOIN tr ON EXISTS (SELECT 1 FROM public.cat_servico_equipamentos se, public.services s
                                       WHERE se.equipamento_id = e.id AND se.organization_id = v_org AND s.id = se.service_id
                                         AND s.organization_id = v_org AND tr.t->'svcs' ? s.chave)
               WHERE e.organization_id = v_org AND e.apagado_em IS NULL GROUP BY e.id)
  SELECT count(*) INTO v_mau FROM ind JOIN jsonb_array_elements(r->'equip') x ON (x->>'id')::uuid = ind.id
   WHERE (x->>'horas_reais')::numeric <> ind.h OR (x->>'n_reais')::int <> ind.n;
  IF v_mau > 0 THEN RAISE EXCEPTION '% máquinas com horas reais diferentes da contagem independente', v_mau; END IF;

  -- 2. à mão: «canal» → Prensa de multicamada; a Canalização da OB-1004 (validada, exec.horas = 5) está nas tarefas e conta
  SELECT se.equipamento_id INTO v_prensa FROM public.cat_servico_equipamentos se JOIN public.services s ON s.id = se.service_id
   JOIN public.cat_equipamentos e ON e.id = se.equipamento_id AND e.apagado_em IS NULL
   WHERE se.organization_id = v_org AND s.organization_id = v_org AND s.chave = 'canal' LIMIT 1;
  IF v_prensa IS NULL THEN RAISE EXCEPTION 'nenhuma máquina ligada ao serviço canal'; END IF;
  SELECT tt INTO v_t FROM jsonb_array_elements(r->'obras') ob, jsonb_array_elements(ob->'tarefas') tt
   WHERE ob->>'codigo' = 'OB-1004' AND tt->>'nome' = 'Canalização';
  IF v_t IS NULL OR v_t->>'estado' <> 'validada' OR (v_t->>'horas')::numeric <> 5 OR v_t->>'quem' <> 'Gustavo Silva' THEN
    RAISE EXCEPTION 'OB-1004 Canalização inesperada: %', v_t;
  END IF;
  SELECT (x->>'horas_reais')::numeric, (x->>'n_reais')::int INTO v_h, v_n FROM jsonb_array_elements(r->'equip') x WHERE (x->>'id')::uuid = v_prensa;
  -- contado à mão a 02/12/2026: OB-1004 Canalização 5 h (validada) + OB-1009 Canalização 5 h (validada); OB-1050 está em curso
  IF v_h <> 10 OR v_n <> 2 THEN RAISE NOTICE 'Mudelar mudou: Prensa com % h em % tarefas (esperado 10 h em 2 a 02/12)', v_h, v_n; END IF;
  IF v_h < 5 THEN RAISE EXCEPTION 'a Prensa tem de contar pelo menos as 5 h da OB-1004 (tem %)', v_h; END IF;

  -- 5. permissões
  IF has_function_privilege('anon', 'public.cg_ler_equipamentos_obras(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'anon não pode executar'; END IF;
  IF has_function_privilege('public', 'public.cg_ler_equipamentos_obras(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'PUBLIC não pode executar'; END IF;
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_equipamentos_obras(uuid)', 'EXECUTE') THEN RAISE EXCEPTION 'authenticated tem de executar'; END IF;
END $$;

-- 3 e 4. tarefas de teste (desfeitas no ROLLBACK) no plano da OB-1004:
--   A feita, 7 h, serviços «canal» + «s-moicde» (os dois ligados à Prensa) → conta uma vez: +7 h, +1 tarefa
--   B em curso, 9 h, «canal» → não conta;  C sem exec, «canal» → não conta
UPDATE public.ops_obra SET estado_emylia = jsonb_set(estado_emylia, '{plano,tasks}', (estado_emylia->'plano'->'tasks') || jsonb_build_array(
  jsonb_build_object('nome', 'TESTE A', 'svcs', jsonb_build_array('canal', 's-moicde'), 'dia', 0, 'dur', 1, 'h', 7,
                     'exec', jsonb_build_object('estado', 'feita', 'horas', 7, 'envios', jsonb_build_array(jsonb_build_object('k', 'feita', 'quem', 'Teste', 'horas', 7)))),
  jsonb_build_object('nome', 'TESTE B', 'svcs', jsonb_build_array('canal'), 'dia', 0, 'dur', 1, 'h', 9,
                     'exec', jsonb_build_object('estado', 'em curso', 'horas', 9)),
  jsonb_build_object('nome', 'TESTE C', 'svcs', jsonb_build_array('canal'), 'dia', 0, 'dur', 1, 'h', 11)))
 WHERE organization_id = '3242e925-da26-459a-8258-be04d904e355' AND codigo = 'OB-1004';

SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT 'depois', public.cg_ler_equipamentos_obras('3242e925-da26-459a-8258-be04d904e355'), null;
RESET ROLE;

DO $$
DECLARE
  v_org uuid := '3242e925-da26-459a-8258-be04d904e355';
  a jsonb := (SELECT v FROM _r WHERE k = 'antes'); d jsonb := (SELECT v FROM _r WHERE k = 'depois');
  v_prensa uuid; ha numeric; hd numeric; na int; nd int; v_mau int;
BEGIN
  -- os dois serviços da tarefa A têm de estar mesmo ligados à mesma máquina, senão o teste não prova nada
  SELECT se.equipamento_id INTO v_prensa FROM public.cat_servico_equipamentos se JOIN public.services s ON s.id = se.service_id AND s.organization_id = v_org
   JOIN public.cat_equipamentos e ON e.id = se.equipamento_id AND e.apagado_em IS NULL
   WHERE se.organization_id = v_org AND s.chave = 'canal'
     AND EXISTS (SELECT 1 FROM public.cat_servico_equipamentos s2 JOIN public.services k2 ON k2.id = s2.service_id AND k2.organization_id = v_org
                 WHERE s2.equipamento_id = se.equipamento_id AND s2.organization_id = v_org AND k2.chave = 's-moicde') LIMIT 1;
  IF v_prensa IS NULL THEN RAISE EXCEPTION 'canal e s-moicde já não partilham máquina: escolher outro par'; END IF;

  SELECT (x->>'horas_reais')::numeric, (x->>'n_reais')::int INTO ha, na FROM jsonb_array_elements(a->'equip') x WHERE (x->>'id')::uuid = v_prensa;
  SELECT (x->>'horas_reais')::numeric, (x->>'n_reais')::int INTO hd, nd FROM jsonb_array_elements(d->'equip') x WHERE (x->>'id')::uuid = v_prensa;
  IF hd - ha <> 7 OR nd - na <> 1 THEN
    RAISE EXCEPTION 'esperava +7 h e +1 tarefa (A uma vez; B em curso e C sem exec não contam); veio +% h e +% tarefas', hd - ha, nd - na;
  END IF;

  -- as outras máquinas: só mudam as ligadas a canal/s-moicde, e cada uma também só +7 h
  SELECT count(*) INTO v_mau FROM jsonb_array_elements(a->'equip') x JOIN jsonb_array_elements(d->'equip') y ON y->>'id' = x->>'id'
   WHERE (y->>'horas_reais')::numeric - (x->>'horas_reais')::numeric NOT IN (0, 7);
  IF v_mau > 0 THEN RAISE EXCEPTION '% máquinas mudaram por outro valor que não 7 h', v_mau; END IF;

  -- B e C aparecem nas tarefas (estado em curso / sem estado), mas não contam
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d->'obras') ob, jsonb_array_elements(ob->'tarefas') tt
                 WHERE ob->>'codigo' = 'OB-1004' AND tt->>'nome' = 'TESTE B' AND tt->>'estado' = 'em curso') THEN
    RAISE EXCEPTION 'a tarefa em curso devia vir na lista com estado em curso';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d->'obras') ob, jsonb_array_elements(ob->'tarefas') tt
                 WHERE ob->>'codigo' = 'OB-1004' AND tt->>'nome' = 'TESTE C' AND tt->'estado' = 'null'::jsonb) THEN
    RAISE EXCEPTION 'a tarefa sem exec devia vir com estado null';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(d->'obras') ob, jsonb_array_elements(ob->'tarefas') tt
                 WHERE ob->>'codigo' = 'OB-1004' AND tt->>'nome' = 'TESTE A' AND tt->>'quem' = 'Teste') THEN
    RAISE EXCEPTION 'a tarefa feita devia trazer quem a deu como feita';
  END IF;
END $$;

SELECT 'ok' AS cg_equipamentos_uso_real,
  (SELECT ms FROM _r WHERE k = 'antes') AS ms,
  (SELECT count(*) FROM _r, jsonb_array_elements(v->'equip') x WHERE k = 'antes' AND (x->>'n_reais')::int > 0) AS maquinas_com_uso_real,
  (SELECT sum((x->>'horas_reais')::numeric) FROM _r, jsonb_array_elements(v->'equip') x WHERE k = 'antes') AS horas_reais_total,
  (SELECT length(v::text) / 1024 FROM _r WHERE k = 'antes') AS kb;
ROLLBACK;
