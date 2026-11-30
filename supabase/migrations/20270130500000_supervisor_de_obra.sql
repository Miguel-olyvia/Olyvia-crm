-- 20270130500000: o supervisor de obra (30/11, Rúben: «no Estúdio da obra falta o gestor de obra atribuir o supervisor de obra […]
-- Esta função só tem permissão para validar as tarefas, criar imprevistos e falar com o cliente»).
--
-- O supervisor de uma obra é a pessoa do RH guardada no negócio (negocio_respostas, campo_chave = 'supervisor_obra', o id da pessoa;
-- 'supervisor_obra_nome' e 'supervisor_obra_tel' para quem não lê o RH). O ecrã: src/emylia/supervisorObra.ts e
-- src/emylia/estudioObra/SupervisorDaObra.tsx. Quem entra com a conta ligada a essa pessoa (fn_neg_pessoa_da_conta), nessa obra e só nela:
--   · vê a obra (fn_neg_tem_tarefa e fn_neg_ids_com_tarefa passam a contar o supervisor, como contam quem tem tarefas);
--   · valida as tarefas feitas e pede correção (sem a tarefa nova de correção, que mexe no plano);
--   · regista imprevistos novos («impede» pára as tarefas; «atrasa» fica um pedido ao gestor, como o do técnico);
--   · avisa o cliente no portal e escreve na conversa do cliente (neg_mensagens_*), mesmo sem pessoas.view/pessoas.edit.
-- Nada mais: o plano, os técnicos, as datas, os imprevistos já gravados (decidir, propor ao cliente) e o estado da obra continuam do Gestor
-- de obra (negocios.obra.planear). Escolher o supervisor também: neg_guardar_negocio recusa mudar as três respostas sem ela.
--
-- A conta do supervisor precisa de uma das permissões que dão entrada na obra (obra_guardar_negocio: pessoas.edit,
-- negocios.obra.planear ou negocios.obra.executar) e de abrir as Operações (negocios.obra.executar). Isso é do perfil, no ecrã de perfis.
--
-- Funções grandes (obra_guardar_negocio, neg_guardar_negocio, neg_mensagens_*) mudam-se por substituição exata de trechos na definição
-- que está na base (pg_get_functiondef): se um trecho não estiver lá, pára tudo e nada muda.

BEGIN;

-- ------------------------------------------------------------------------------------------------ quem é o supervisor
CREATE OR REPLACE FUNCTION public.fn_neg_sou_supervisor(p_org uuid, p_negocio uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_org IS NOT NULL AND p_negocio IS NOT NULL AND auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM negocio_respostas r
    WHERE r.negocio_id = p_negocio AND r.organization_id = p_org AND r.campo_chave = 'supervisor_obra'
      AND r.valor = public.fn_neg_pessoa_da_conta(p_org)::text)
$$;
COMMENT ON FUNCTION public.fn_neg_sou_supervisor(uuid, uuid) IS
  '20270130500000: a conta (a pessoa ligada, fn_neg_pessoa_da_conta) é o supervisor de obra deste negócio (negocio_respostas supervisor_obra).';

CREATE OR REPLACE FUNCTION public.fn_neg_supervisor_do_numero(p_org uuid, p_numero integer)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM negocios n WHERE n.organization_id = p_org AND n.numero = p_numero AND n.deleted_at IS NULL
                   AND public.fn_neg_sou_supervisor(p_org, n.id))
$$;

REVOKE ALL ON FUNCTION public.fn_neg_sou_supervisor(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_neg_supervisor_do_numero(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_neg_sou_supervisor(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_neg_supervisor_do_numero(uuid, integer) TO authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ o âmbito: o supervisor vê a obra
-- (as mesmas definições de 20270110900000, com o supervisor a contar como quem tem tarefas)
CREATE OR REPLACE FUNCTION public.fn_neg_tem_tarefa(p_negocio uuid, p_pessoa uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p_negocio IS NOT NULL AND p_pessoa IS NOT NULL AND (EXISTS (
    SELECT 1 FROM public.ops_obra o
    WHERE o.negocio_id = p_negocio
      AND (EXISTS (SELECT 1 FROM public.ops_obra_tarefa_rh r WHERE r.obra_id = o.id AND r.pessoa_id = p_pessoa)
           OR EXISTS (SELECT 1
                      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.estado_emylia -> 'plano' -> 'tasks') = 'array'
                                                     THEN o.estado_emylia -> 'plano' -> 'tasks' ELSE '[]'::jsonb END) t
                      WHERE t ->> 'tec' = p_pessoa::text)))
    -- 20270130500000: o supervisor de obra deste negócio
    OR EXISTS (SELECT 1 FROM public.negocio_respostas s
               WHERE s.negocio_id = p_negocio AND s.campo_chave = 'supervisor_obra' AND s.valor = p_pessoa::text))
$function$;

CREATE OR REPLACE FUNCTION public.fn_neg_ids_com_tarefa(p_org uuid)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH orgs AS (
    SELECT p_org AS org WHERE p_org IS NOT NULL
    UNION
    SELECT o FROM public.get_user_crm_org_ids(auth.uid()) AS o WHERE p_org IS NULL
  ), eu AS (
    SELECT orgs.org, public.fn_neg_pessoa_da_conta(orgs.org) AS pessoa FROM orgs
  )
  SELECT coalesce(array_agg(DISTINCT x.id), '{}'::uuid[]) FROM (
    SELECT o.negocio_id AS id
    FROM eu
    JOIN public.ops_obra o ON o.organization_id = eu.org AND o.negocio_id IS NOT NULL
    WHERE auth.uid() IS NOT NULL AND eu.pessoa IS NOT NULL
      AND (EXISTS (SELECT 1 FROM public.ops_obra_tarefa_rh r WHERE r.obra_id = o.id AND r.pessoa_id = eu.pessoa)
           OR EXISTS (SELECT 1
                      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o.estado_emylia -> 'plano' -> 'tasks') = 'array'
                                                     THEN o.estado_emylia -> 'plano' -> 'tasks' ELSE '[]'::jsonb END) t
                      WHERE t ->> 'tec' = eu.pessoa::text))
    UNION
    -- 20270130500000: as obras de que é supervisor
    SELECT s.negocio_id
    FROM eu
    JOIN public.negocio_respostas s ON s.organization_id = eu.org AND s.campo_chave = 'supervisor_obra' AND s.valor = eu.pessoa::text
    WHERE auth.uid() IS NOT NULL AND eu.pessoa IS NOT NULL
  ) x
$function$;

-- ------------------------------------------------------------------------------------------------ o que o supervisor muda na obra
-- Como fn_obra_execucao_permitida (o técnico), mas para o supervisor: devolve null se a obra nova só difere da gravada no que ele pode
-- mudar; senão, o que mudou e não podia. Pode:
--   · a execução das tarefas: «feita» -> validada ou corrigir; «corrigir» -> validada (a tarefa corrigida, ao validar a correção); com os
--     registos novos no fim (validada, correcao), a data da validação e o motivo. As horas, as fotografias e o resto ficam;
--   · os imprevistos novos (no fim da lista): abertos, «impede» (com as tarefas paradas por ele) ou o pedido de atraso («atrasa»,
--     pedido pendente, sem custo, como o do técnico). Os já gravados não mudam;
--   · o diário: entradas novas no fim (validacao, correcao, ocorrencia, nota);
--   · os avisos ao cliente no portal (alteracoes): novos no início, «Aviso ao cliente», sem mudar o fim da obra;
--   · o dia de hoje do plano, só para a frente.
CREATE OR REPLACE FUNCTION public.fn_obra_supervisor_permitido(p_antes jsonb, p_depois jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  a jsonb := p_antes; d jsonb := p_depois;
  ta jsonb; td jsonb; ea jsonb; ed jsonb; n int; na int; nd int; i int; j int; x jsonb;
  v_imp_novos text[] := '{}';
  v_campos text[] := ARRAY['estado', 'validada', 'motivo', 'envios'];
BEGIN
  IF a IS NOT DISTINCT FROM d THEN RETURN NULL; END IF;
  IF jsonb_typeof(a->'plano') IS DISTINCT FROM 'object' OR jsonb_typeof(d->'plano') IS DISTINCT FROM 'object'
     OR jsonb_typeof(a->'plano'->'tasks') IS DISTINCT FROM 'array' OR jsonb_typeof(d->'plano'->'tasks') IS DISTINCT FROM 'array' THEN
    RETURN 'o plano da obra';
  END IF;
  n := jsonb_array_length(a->'plano'->'tasks');
  IF jsonb_array_length(d->'plano'->'tasks') <> n THEN RETURN 'as tarefas do plano (a correção com tempo é do gestor da obra)'; END IF;

  -- os imprevistos: os gravados iguais; os novos no fim
  na := jsonb_array_length(public.fn_neg_lista(a->'imprevistos'));
  IF jsonb_array_length(public.fn_neg_lista(d->'imprevistos')) < na THEN RETURN 'os imprevistos'; END IF;
  FOR j IN 0 .. jsonb_array_length(public.fn_neg_lista(d->'imprevistos')) - 1 LOOP
    x := d->'imprevistos'->j;
    IF j < na THEN
      IF x IS DISTINCT FROM a->'imprevistos'->j THEN RETURN 'os imprevistos já registados (decidir é do gestor da obra)'; END IF;
    ELSE
      IF x->>'estado' IS DISTINCT FROM 'aberto'
         OR NOT coalesce(x->>'grav' = 'impede'
                         OR (x->>'grav' = 'atrasa' AND x->>'pedido' = 'pendente' AND NOT (x ? 'custo')
                             AND CASE WHEN jsonb_typeof(x->'atraso') = 'number' THEN (x->>'atraso')::numeric >= 1 ELSE false END), false)
         OR jsonb_typeof(x->'tarefas') IS DISTINCT FROM 'array' OR jsonb_array_length(x->'tarefas') = 0 THEN
        RETURN 'um imprevisto que mexe no plano (atrasar é um pedido ao gestor da obra)';
      END IF;
      IF x->>'grav' = 'impede' THEN v_imp_novos := v_imp_novos || (x->>'id'); END IF;
    END IF;
  END LOOP;
  d := CASE WHEN a ? 'imprevistos' THEN jsonb_set(d, '{imprevistos}', a->'imprevistos') ELSE d - 'imprevistos' END;

  -- as tarefas: a validação e a paragem pelos imprevistos novos
  FOR i IN 0 .. n - 1 LOOP
    ta := a->'plano'->'tasks'->i; td := d->'plano'->'tasks'->i;
    IF ta->'bloqueio' IS NULL AND td->>'bloqueio' = ANY (v_imp_novos) THEN td := td - 'bloqueio'; END IF;
    ea := ta->'exec'; ed := td->'exec';
    IF ea IS DISTINCT FROM ed THEN
      IF ea IS NULL OR ed IS NULL OR (ea - v_campos) IS DISTINCT FROM (ed - v_campos)
         OR NOT ((ea->>'estado' = 'feita' AND ed->>'estado' IN ('validada', 'corrigir'))
                 OR (ea->>'estado' = 'corrigir' AND ed->>'estado' = 'validada')
                 OR (ea->>'estado') IS NOT DISTINCT FROM (ed->>'estado')) THEN
        RETURN format('a execução da tarefa %s (o supervisor só valida ou pede correção)', ta->>'nome');
      END IF;
      na := jsonb_array_length(public.fn_neg_lista(ea->'envios'));
      nd := jsonb_array_length(public.fn_neg_lista(ed->'envios'));
      IF nd < na THEN RETURN format('os registos da tarefa %s', ta->>'nome'); END IF;
      FOR j IN 0 .. nd - 1 LOOP
        x := ed->'envios'->j;
        IF j < na AND x IS DISTINCT FROM ea->'envios'->j THEN RETURN format('os registos da tarefa %s', ta->>'nome'); END IF;
        IF j >= na AND coalesce(x->>'k', '') NOT IN ('validada', 'correcao') THEN RETURN format('os registos da tarefa %s', ta->>'nome'); END IF;
      END LOOP;
      td := jsonb_set(td, '{exec}', ea);
    END IF;
    d := jsonb_set(d, ARRAY['plano', 'tasks', i::text], td);
  END LOOP;

  -- o diário: entradas novas no fim
  na := jsonb_array_length(public.fn_neg_lista(a->'diario'));
  IF jsonb_array_length(public.fn_neg_lista(d->'diario')) < na THEN RETURN 'o diário de obra'; END IF;
  FOR j IN 0 .. jsonb_array_length(public.fn_neg_lista(d->'diario')) - 1 LOOP
    x := d->'diario'->j;
    IF j < na AND x IS DISTINCT FROM a->'diario'->j THEN RETURN 'o diário de obra'; END IF;
    IF j >= na AND coalesce(x->>'k', '') NOT IN ('validacao', 'correcao', 'ocorrencia', 'nota') THEN RETURN 'o diário de obra'; END IF;
  END LOOP;
  d := CASE WHEN a ? 'diario' THEN jsonb_set(d, '{diario}', a->'diario') ELSE d - 'diario' END;

  -- os avisos ao cliente: novos no início (unshift), os de antes iguais no fim
  na := jsonb_array_length(public.fn_neg_lista(a->'alteracoes'));
  nd := jsonb_array_length(public.fn_neg_lista(d->'alteracoes'));
  IF nd < na THEN RETURN 'as alterações da obra'; END IF;
  FOR j IN 0 .. nd - 1 LOOP
    x := d->'alteracoes'->j;
    IF j >= nd - na THEN
      IF x IS DISTINCT FROM a->'alteracoes'->(j - (nd - na)) THEN RETURN 'as alterações da obra'; END IF;
    ELSIF x->>'t' IS DISTINCT FROM 'Aviso ao cliente' OR coalesce(x->>'avisoCliente', '') = ''
          OR (x->>'fimAntes') IS DISTINCT FROM (x->>'fimDepois') THEN
      RETURN 'as alterações da obra (o supervisor só avisa o cliente)';
    END IF;
  END LOOP;
  d := CASE WHEN a ? 'alteracoes' THEN jsonb_set(d, '{alteracoes}', a->'alteracoes') ELSE d - 'alteracoes' END;

  -- o dia de hoje do plano (o relógio do ecrã), só para a frente
  IF coalesce((d->'plano'->>'dia')::numeric, 0) >= coalesce((a->'plano'->>'dia')::numeric, 0) THEN
    d := CASE WHEN (a->'plano') ? 'dia' THEN jsonb_set(d, '{plano,dia}', a->'plano'->'dia') ELSE d #- '{plano,dia}' END;
  END IF;

  IF a IS DISTINCT FROM d THEN RETURN 'o plano da obra'; END IF;
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.fn_obra_supervisor_permitido(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_obra_supervisor_permitido(jsonb, jsonb) TO authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ trechos nas funções grandes
DO $patch$
DECLARE
  v_def text;
  v_a text; v_b text;
BEGIN
  -- obra_guardar_negocio (1/2): o estado das tarefas na projeção (ops_obra_tarefa): validar (feita -> validada), pedir correção
  --   (feita -> rejeitada) e validar a corrigida (rejeitada -> validada)
  v_def := pg_get_functiondef('public.obra_guardar_negocio(uuid,uuid,jsonb)'::regprocedure);
  v_a := $a$      IF s.novo IS DISTINCT FROM s.estado AND NOT (v_eu IS NOT NULL AND s.pessoa = v_eu AND s.estado <> 'validada' AND s.novo IN ('em_curso', 'feita')) THEN$a$;
  v_b := $b$      IF s.novo IS DISTINCT FROM s.estado AND NOT (v_eu IS NOT NULL AND s.pessoa = v_eu AND s.estado <> 'validada' AND s.novo IN ('em_curso', 'feita'))
         -- 20270130500000: o supervisor de obra valida e pede correção
         AND NOT (public.fn_neg_sou_supervisor(p_org, p_negocio_id)
                  AND ((s.estado = 'feita' AND s.novo IN ('validada', 'rejeitada')) OR (s.estado = 'rejeitada' AND s.novo = 'validada'))) THEN$b$;
  IF (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 THEN
    RAISE EXCEPTION 'obra_guardar_negocio: o trecho do estado das tarefas não está na base como esperado. Nada mudou.';
  END IF;
  v_def := replace(v_def, v_a, v_b);
  -- obra_guardar_negocio (2/2): o que muda no estado da Emylia
  v_a := $a$    v_porque := public.fn_obra_execucao_permitida(v_obra.estado_emylia, p_obra->'emylia', v_eu);$a$;
  v_b := $b$    v_porque := public.fn_obra_execucao_permitida(v_obra.estado_emylia, p_obra->'emylia', v_eu);
    -- 20270130500000: o supervisor de obra desta obra: a validação, os imprevistos novos e os avisos ao cliente
    IF v_porque IS NOT NULL AND public.fn_neg_sou_supervisor(p_org, p_negocio_id) THEN
      v_porque := public.fn_obra_supervisor_permitido(v_obra.estado_emylia, p_obra->'emylia');
    END IF;$b$;
  IF (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 THEN
    RAISE EXCEPTION 'obra_guardar_negocio: o trecho de fn_obra_execucao_permitida não está na base como esperado. Nada mudou.';
  END IF;
  v_def := replace(v_def, v_a, v_b);
  EXECUTE v_def;

  -- neg_guardar_negocio: escolher (ou tirar) o supervisor de obra pede negocios.obra.planear
  v_def := pg_get_functiondef('public.neg_guardar_negocio(uuid,uuid,jsonb)'::regprocedure);
  v_a := $a$  DELETE FROM negocio_respostas WHERE negocio_id = p_negocio_id;
  INSERT INTO negocio_respostas (organization_id, negocio_id, campo_chave, valor, sugerido, atualizado_por)$a$;
  v_b := $b$  -- 20270130500000: o supervisor de obra (supervisor_obra, _nome, _tel) escolhe-o quem planeia a obra
  IF (SELECT coalesce(jsonb_object_agg(r.campo_chave, r.valor), '{}'::jsonb) FROM negocio_respostas r
      WHERE r.negocio_id = p_negocio_id AND r.campo_chave IN ('supervisor_obra', 'supervisor_obra_nome', 'supervisor_obra_tel') AND coalesce(r.valor, '') <> '')
     IS DISTINCT FROM
     (SELECT coalesce(jsonb_object_agg(x->>'campo_chave', x->>'valor'), '{}'::jsonb) FROM jsonb_array_elements(public.fn_neg_lista(p_linhas->'respostas')) x
      WHERE x->>'campo_chave' IN ('supervisor_obra', 'supervisor_obra_nome', 'supervisor_obra_tel') AND coalesce(x->>'valor', '') <> '')
     AND NOT public.fn_cat_pode(p_org, 'negocios.obra.planear') THEN
    RAISE EXCEPTION 'Sem permissão (negocios.obra.planear): só o gestor da obra escolhe o supervisor de obra.' USING ERRCODE = 'CT001';
  END IF;
  DELETE FROM negocio_respostas WHERE negocio_id = p_negocio_id;
  INSERT INTO negocio_respostas (organization_id, negocio_id, campo_chave, valor, sugerido, atualizado_por)$b$;
  IF (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 THEN
    RAISE EXCEPTION 'neg_guardar_negocio: o trecho das respostas não está na base como esperado. Nada mudou.';
  END IF;
  EXECUTE replace(v_def, v_a, v_b);

  -- a conversa com o cliente: o supervisor lê, escreve e marca como lidas, sem pessoas.view/pessoas.edit (o âmbito já o conta)
  v_def := pg_get_functiondef('public.neg_mensagens_ler(uuid,integer)'::regprocedure);
  v_a := $a$  PERFORM public.fn_cat_exigir(p_organization_id, 'pessoas.view');$a$;
  v_b := $b$  IF NOT public.fn_neg_supervisor_do_numero(p_organization_id, p_numero) THEN -- 20270130500000
    PERFORM public.fn_cat_exigir(p_organization_id, 'pessoas.view');
  END IF;$b$;
  IF (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 THEN
    RAISE EXCEPTION 'neg_mensagens_ler: o trecho da permissão não está na base como esperado. Nada mudou.';
  END IF;
  EXECUTE replace(v_def, v_a, v_b);

  v_a := $a$  PERFORM public.fn_cat_exigir(p_organization_id, 'pessoas.edit');$a$;
  v_b := $b$  IF NOT public.fn_neg_supervisor_do_numero(p_organization_id, p_numero) THEN -- 20270130500000
    PERFORM public.fn_cat_exigir(p_organization_id, 'pessoas.edit');
  END IF;$b$;
  v_def := pg_get_functiondef('public.neg_mensagem_enviar(uuid,integer,text)'::regprocedure);
  IF (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 THEN
    RAISE EXCEPTION 'neg_mensagem_enviar: o trecho da permissão não está na base como esperado. Nada mudou.';
  END IF;
  EXECUTE replace(v_def, v_a, v_b);
  v_def := pg_get_functiondef('public.neg_mensagens_marcar_lidas(uuid,integer)'::regprocedure);
  IF (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 THEN
    RAISE EXCEPTION 'neg_mensagens_marcar_lidas: o trecho da permissão não está na base como esperado. Nada mudou.';
  END IF;
  EXECUTE replace(v_def, v_a, v_b);
END
$patch$;

COMMIT;

-- Verificação (correr depois; tudo true):
-- SELECT position('fn_neg_sou_supervisor' IN pg_get_functiondef('public.obra_guardar_negocio(uuid,uuid,jsonb)'::regprocedure)) > 0 AS obra,
--        position('supervisor_obra' IN pg_get_functiondef('public.neg_guardar_negocio(uuid,uuid,jsonb)'::regprocedure)) > 0 AS negocio,
--        position('fn_neg_supervisor_do_numero' IN pg_get_functiondef('public.neg_mensagem_enviar(uuid,integer,text)'::regprocedure)) > 0 AS conversa,
--        position('supervisor_obra' IN pg_get_functiondef('public.fn_neg_tem_tarefa(uuid,uuid)'::regprocedure)) > 0 AS ambito;
