-- ============================================================================================================================
-- Teste: Equipas BMG distribui serviços — migração 20270166500000 (bmg_ler_servicos, bmg_atribuir_servico).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr:  powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
--
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Usa os dados de demonstração e duas contas: U = conta BMG com as permissões de
-- editar (não é administrador de sistema); N = conta sem permissões bmg.
-- Impersonação: request.jwt.claims {sub, role:authenticated} + SET LOCAL ROLE authenticated.
-- Desde 20270166600000 (turnos vagos) o turno também aceita ficar por atribuir (BMG140 deixou de existir).
-- Resultado (último SELECT): json { falhas, ok, linhas: [caso | esperado | obtido | resultado] }.
-- ============================================================================================================================
BEGIN;

CREATE TEMP TABLE r (n serial, caso text, esperado text, obtido text, resultado text) ON COMMIT DROP;
CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.como(p_auth uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE p_sql INTO v;
    EXECUTE 'RESET ROLE';
    RETURN 'OK|' || coalesce(v, '');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'ERRO|' || SQLERRM;
  END;
END;
$f$;

CREATE FUNCTION pg_temp.ver(p_caso text, p_esperado text, p_obtido text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO r (caso, esperado, obtido, resultado)
  VALUES (p_caso, p_esperado, left(p_obtido, 300), CASE WHEN p_obtido LIKE p_esperado THEN 'ok' ELSE 'FALHA' END);
$f$;

-- serviços vistos pela conta U (jsonb array)
CREATE FUNCTION pg_temp.servicos() RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como((SELECT c.v::uuid FROM ctx c WHERE c.k = 'U'), 'SELECT (public.bmg_ler_servicos(NULL) -> ''servicos'')::text');
  IF w NOT LIKE 'OK|%' THEN RAISE EXCEPTION 'ler_servicos falhou: %', w; END IF;
  RETURN substr(w, 4)::jsonb;
END;
$f$;

-- pessoa atual de um serviço (lida diretamente da tabela)
CREATE FUNCTION pg_temp.pessoa(p_tipo text, p_ref uuid) RETURNS uuid LANGUAGE sql AS $f$
  SELECT CASE p_tipo
    WHEN 'limpeza'    THEN (SELECT responsavel_pessoa_id FROM public.bmg_limpeza_tarefas WHERE id = p_ref)
    WHEN 'turno'      THEN (SELECT pessoa_id FROM public.bmg_concierge_turnos WHERE id = p_ref)
    WHEN 'revisao'    THEN (SELECT tecnico_pessoa_id FROM public.bmg_equipamentos WHERE id = p_ref)
    WHEN 'inspecao'   THEN (SELECT tecnico_pessoa_id FROM public.bmg_inspecoes WHERE id = p_ref)
    WHEN 'backlog'    THEN (SELECT responsavel_pessoa_id FROM public.bmg_fm_backlog WHERE id = p_ref)
    WHEN 'ocorrencia' THEN (SELECT responsavel_pessoa_id FROM public.bmg_ocorrencias WHERE id = p_ref) END
$f$;

INSERT INTO ctx VALUES
  ('U', '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- conta BMG com permissões de editar
  ('N', '3cd5ee04-4148-4fcd-96e5-91bddd317416');   -- conta sem permissões bmg

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_n uuid := (SELECT v::uuid FROM ctx WHERE k = 'N');
  sv jsonb; w text; s jsonb; v_tipo text; v_ref uuid; v_org uuid; v_p uuid;
BEGIN
  -- 1. leitura
  w := pg_temp.como(v_u, 'SELECT public.bmg_ler_servicos(NULL)::text');
  PERFORM pg_temp.ver('1a ler: devolve servicos e afetacoes', 'true',
    (SELECT (jsonb_typeof(substr(w, 4)::jsonb -> 'servicos') = 'array' AND jsonb_typeof(substr(w, 4)::jsonb -> 'afetacoes') = 'array')::text));
  PERFORM pg_temp.ver('1b ler: afetacoes com edificio_id/organization_id/pessoa_id/funcao', 'true',
    (SELECT coalesce(bool_and(a ?& ARRAY['edificio_id', 'organization_id', 'pessoa_id', 'funcao'] AND a ->> 'funcao' IN ('afeta', 'substituta')), true)::text
       FROM jsonb_array_elements(substr(w, 4)::jsonb -> 'afetacoes') a));
  sv := pg_temp.servicos();
  PERFORM pg_temp.ver('1c ler: os 6 tipos presentes', 'limpeza,turno,revisao,inspecao,backlog,ocorrencia',
    (SELECT string_agg(t, ',' ORDER BY o) FROM unnest(ARRAY['limpeza', 'turno', 'revisao', 'inspecao', 'backlog', 'ocorrencia']) WITH ORDINALITY x(t, o)
      WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(sv) e WHERE e ->> 'tipo' = x.t)));
  PERFORM pg_temp.ver('1d ler: todos os campos do contrato', 'true',
    (SELECT bool_and(e ?& ARRAY['tipo', 'ref_id', 'edificio_id', 'edificio_nome', 'organization_id', 'empresa_nome', 'titulo', 'detalhe',
                                'pessoa_id', 'pessoa_nome', 'frequencia_dias', 'dia_semana', 'hora_inicio', 'hora_fim', 'proxima',
                                'atraso', 'pode_atribuir', 'pode_desatribuir'])::text FROM jsonb_array_elements(sv) e));
  PERFORM pg_temp.ver('1e ler: turno com dia_semana e horas HH24:MI; desatribuível só com pessoa', 'true',
    (SELECT bool_and((e ->> 'dia_semana')::int BETWEEN 1 AND 7 AND e ->> 'hora_inicio' ~ '^\d\d:\d\d$' AND e ->> 'hora_fim' ~ '^\d\d:\d\d$'
                     AND (NOT (e ->> 'pode_desatribuir')::boolean OR e -> 'pessoa_id' <> 'null'::jsonb)
                     AND (e ->> 'proxima')::date >= public.bmg_hoje())::text
       FROM jsonb_array_elements(sv) e WHERE e ->> 'tipo' = 'turno'));
  PERFORM pg_temp.ver('1f ler: limpeza com frequência e próxima ≥ hoje', 'true',
    (SELECT bool_and((e ->> 'frequencia_dias')::int >= 1 AND (e ->> 'proxima')::date >= public.bmg_hoje())::text
       FROM jsonb_array_elements(sv) e WHERE e ->> 'tipo' = 'limpeza'));
  PERFORM pg_temp.ver('1g ler: nada fechado (backlog concluído / ocorrência resolvida / equipamento fora de serviço / limpeza inativa)', '0',
    (SELECT count(*)::text FROM jsonb_array_elements(sv) e
      WHERE (e ->> 'tipo' = 'backlog'    AND EXISTS (SELECT 1 FROM public.bmg_fm_backlog b WHERE b.id = (e ->> 'ref_id')::uuid AND b.estado = 'concluida'))
         OR (e ->> 'tipo' = 'ocorrencia' AND EXISTS (SELECT 1 FROM public.bmg_ocorrencias o WHERE o.id = (e ->> 'ref_id')::uuid AND o.estado = 'resolvida'))
         OR (e ->> 'tipo' = 'revisao'    AND EXISTS (SELECT 1 FROM public.bmg_equipamentos q WHERE q.id = (e ->> 'ref_id')::uuid AND q.estado = 'fora_servico'))
         OR (e ->> 'tipo' = 'limpeza'    AND EXISTS (SELECT 1 FROM public.bmg_limpeza_tarefas l WHERE l.id = (e ->> 'ref_id')::uuid AND NOT l.ativa))));
  PERFORM pg_temp.ver('1h ler: pessoa_id coincide com a tabela', 'true',
    (SELECT bool_and((e ->> 'pessoa_id')::uuid IS NOT DISTINCT FROM pg_temp.pessoa(e ->> 'tipo', (e ->> 'ref_id')::uuid))::text
       FROM jsonb_array_elements(sv) e));
  PERFORM pg_temp.ver('1i ler: sem permissões → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, 'SELECT public.bmg_ler_servicos(NULL)::text'));
  PERFORM pg_temp.ver('1j ler: empresa inexistente → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_u, format('SELECT public.bmg_ler_servicos(%L)::text', gen_random_uuid())));
  PERFORM pg_temp.ver('1k ler: p_org filtra pela empresa', 'true',
    (SELECT (count(*) > 0 AND bool_and(e ->> 'organization_id' = x.o))::text
       FROM (SELECT sv -> 0 ->> 'organization_id' AS o) x,
            LATERAL jsonb_array_elements((substr(pg_temp.como(v_u, format('SELECT public.bmg_ler_servicos(%L)::text', x.o)), 4)::jsonb) -> 'servicos') e));

  -- 2. atribuir / desatribuir cada tipo
  FOREACH v_tipo IN ARRAY ARRAY['limpeza', 'turno', 'revisao', 'inspecao', 'backlog', 'ocorrencia'] LOOP
    SELECT e INTO s FROM jsonb_array_elements(sv) e
     WHERE e ->> 'tipo' = v_tipo AND (e ->> 'pode_atribuir')::boolean ORDER BY e ->> 'ref_id' LIMIT 1;
    IF s IS NULL THEN
      PERFORM pg_temp.ver('2 ' || v_tipo || ': há um serviço atribuível', 'sim', 'não');
      CONTINUE;
    END IF;
    v_ref := (s ->> 'ref_id')::uuid; v_org := (s ->> 'organization_id')::uuid;
    -- pessoa ativa da empresa da linha, diferente da atual; no turno sem turnos sobrepostos nesse dia
    SELECT p.id INTO v_p FROM public.pessoas p
     WHERE p.organization_id = v_org AND public.bmg_pessoa_ativa(p.id, v_org) AND p.id IS DISTINCT FROM (s ->> 'pessoa_id')::uuid
       AND (v_tipo <> 'turno' OR NOT EXISTS (
             SELECT 1 FROM public.bmg_concierge_turnos t0 JOIN public.bmg_concierge_turnos t1 ON t1.id = v_ref
              WHERE t0.id <> t1.id AND t0.pessoa_id = p.id AND t0.dia_semana = t1.dia_semana
                AND daterange(t0.valido_de, t0.valido_ate, '[]') && daterange(t1.valido_de, t1.valido_ate, '[]')
                AND public.bmg_turno_min(t0.hora_inicio, t0.hora_fim) && public.bmg_turno_min(t1.hora_inicio, t1.hora_fim)))
     ORDER BY p.id LIMIT 1;

    PERFORM pg_temp.ver('2 ' || v_tipo || ' a: atribuir a outra pessoa', 'OK|%"ok": true%',
      pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(%L, %L, %L)::text', v_tipo, v_ref, v_p)));
    PERFORM pg_temp.ver('2 ' || v_tipo || ' b: gravado na tabela', 'true', (pg_temp.pessoa(v_tipo, v_ref) = v_p)::text);
    PERFORM pg_temp.ver('2 ' || v_tipo || ' c: a leitura mostra a pessoa e o nome', 'true',
      (SELECT (e ->> 'pessoa_id' = v_p::text AND e ->> 'pessoa_nome' IS NOT NULL)::text FROM jsonb_array_elements(pg_temp.servicos()) e
        WHERE e ->> 'tipo' = v_tipo AND e ->> 'ref_id' = v_ref::text));
    PERFORM pg_temp.ver('2 ' || v_tipo || ' d: pessoa inativa/de outra empresa → BMG014', 'ERRO|BMG014%',
      pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(%L, %L, %L)::text', v_tipo, v_ref, gen_random_uuid())));
    PERFORM pg_temp.ver('2 ' || v_tipo || ' e: sem permissão → BMG002', 'ERRO|BMG002%',
      pg_temp.como(v_n, format('SELECT public.bmg_atribuir_servico(%L, %L, %L)::text', v_tipo, v_ref, v_p)));
    PERFORM pg_temp.ver('2 ' || v_tipo || ' f: desatribuir (por atribuir)', 'OK|%"pessoa_id": null%',
      pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(%L, %L, NULL)::text', v_tipo, v_ref)));
    PERFORM pg_temp.ver('2 ' || v_tipo || ' g: fica sem pessoa', 'true', (pg_temp.pessoa(v_tipo, v_ref) IS NULL)::text);
    PERFORM pg_temp.ver('2 ' || v_tipo || ' h: a leitura mostra por atribuir', 'true',
      (SELECT (e -> 'pessoa_id' = 'null'::jsonb AND e -> 'pessoa_nome' = 'null'::jsonb AND NOT (e ->> 'pode_desatribuir')::boolean)::text
         FROM jsonb_array_elements(pg_temp.servicos()) e WHERE e ->> 'tipo' = v_tipo AND e ->> 'ref_id' = v_ref::text));
  END LOOP;

  -- 3. sobreposição de turnos herdada (BMG064): pôr a pessoa de um turno noutro turno sobreposto
  SELECT t1.id, t0.pessoa_id INTO v_ref, v_p
    FROM public.bmg_concierge_turnos t0 JOIN public.bmg_concierge_turnos t1
      ON t1.id <> t0.id AND t1.organization_id = t0.organization_id AND t1.dia_semana = t0.dia_semana
     AND daterange(t0.valido_de, t0.valido_ate, '[]') && daterange(t1.valido_de, t1.valido_ate, '[]')
     AND public.bmg_turno_min(t0.hora_inicio, t0.hora_fim) && public.bmg_turno_min(t1.hora_inicio, t1.hora_fim)
   WHERE t0.pessoa_id IS NOT NULL AND t1.pessoa_id IS DISTINCT FROM t0.pessoa_id LIMIT 1;
  IF v_ref IS NOT NULL THEN
    PERFORM pg_temp.ver('3 turno sobreposto → BMG064', 'ERRO|BMG064%',
      pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(''turno'', %L, %L)::text', v_ref, v_p)));
  END IF;

  -- 4. validações próprias
  PERFORM pg_temp.ver('4a tipo desconhecido → BMG005', 'ERRO|BMG005%',
    pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(''prazo_fm'', %L, NULL)::text', gen_random_uuid())));
  PERFORM pg_temp.ver('4b serviço vazio → BMG005', 'ERRO|BMG005%',
    pg_temp.como(v_u, 'SELECT public.bmg_atribuir_servico(''limpeza'', NULL, NULL)::text'));
  PERFORM pg_temp.ver('4c serviço inexistente → BMG004', 'ERRO|BMG004%',
    pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(''backlog'', %L, NULL)::text', gen_random_uuid())));
  PERFORM pg_temp.ver('4d anon sem EXECUTE', 'false',
    (SELECT (has_function_privilege('anon', 'public.bmg_ler_servicos(uuid)', 'EXECUTE')
          OR has_function_privilege('anon', 'public.bmg_atribuir_servico(text, uuid, uuid)', 'EXECUTE'))::text));
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'linhas', (SELECT json_agg(r ORDER BY n) FROM r))::text AS resultado;

ROLLBACK;
