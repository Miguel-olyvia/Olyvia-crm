-- 20270137300000 (10/12/2026, Rúben: «eu podia simplesmente clicar nas tags dos materiais e mudar para outra, por vezes eu já tenho o
-- material mas o sistema ainda está atrasado porque alguém não atualizou. O gestor não pode ficar dependente disto»).
-- No Estúdio da obra (separador Materiais) o estado de cada material, de cada saída para a obra e de cada equipamento muda-se na
-- etiqueta. Fica na obra (o estado_emylia que obra_guardar_negocio grava): matManual (por material: estado, em, chega) e eqManual (por equipamento: estado,
-- em, quem), por cima do Inventário. O gestor de obra (negocios.obra.planear) já grava tudo; aqui o supervisor da obra passa a poder
-- mudar também estes dois campos (fn_obra_supervisor_permitido, 20270130500000, igual no resto). O técnico continua sem poder.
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

  -- 20270137300000: o estado dos materiais e dos equipamentos escolhido na etiqueta (separador Materiais)
  d := CASE WHEN a ? 'matManual' THEN jsonb_set(d, '{matManual}', a->'matManual') ELSE d - 'matManual' END;
  d := CASE WHEN a ? 'eqManual' THEN jsonb_set(d, '{eqManual}', a->'eqManual') ELSE d - 'eqManual' END;

  IF a IS DISTINCT FROM d THEN RETURN 'o plano da obra'; END IF;
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION public.fn_obra_supervisor_permitido(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_obra_supervisor_permitido(jsonb, jsonb) TO authenticated, service_role;
