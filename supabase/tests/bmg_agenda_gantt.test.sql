-- ============================================================================================================================
-- Teste: Agenda BMG em Gantt editável — migração 20270166400000 (bmg_agenda_ajustes, bmg_agenda_blocos, bmg_ler_agenda,
-- bmg_mover_bloco).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr:  powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
--
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Usa os turnos/limpezas de demonstração da BMConcierge/BMClean (valido_de 16/12/2026)
-- e duas contas: U = conta BMG com as permissões de editar (não é administrador de sistema); N = conta sem permissões bmg.
-- Impersonação: request.jwt.claims {sub, role:authenticated} + SET LOCAL ROLE authenticated.
-- Resultado (último SELECT): json { falhas, ok, linhas: [caso | esperado | obtido | resultado] }.
-- ============================================================================================================================
BEGIN;

CREATE TEMP TABLE r (n serial, caso text, esperado text, obtido text, resultado text) ON COMMIT DROP;
CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text) ON COMMIT DROP;

-- corre p_sql como a conta p_auth; devolve 'OK|<valor>' ou 'ERRO|<mensagem>' (um erro desfaz só essa ação)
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

-- blocos de uma semana vistos pela conta U (jsonb array)
CREATE FUNCTION pg_temp.blocos(p_ini date) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como((SELECT c.v::uuid FROM ctx c WHERE c.k = 'U'),
                    format('SELECT (public.bmg_ler_agenda(NULL, %L) -> ''blocos'')::text', p_ini));
  IF w NOT LIKE 'OK|%' THEN RAISE EXCEPTION 'ler_agenda falhou: %', w; END IF;
  RETURN substr(w, 4)::jsonb;
END;
$f$;

INSERT INTO ctx VALUES
  ('U',  '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- conta BMG com permissões de editar
  ('N',  '3cd5ee04-4148-4fcd-96e5-91bddd317416'),   -- conta sem permissões bmg
  ('T1', 'dc5c0787-cb11-4200-af14-61d14bb35022'),   -- turno 2.ª 08–16, pessoa A (República 50)
  ('A',  '3e79b580-38e0-40a2-b125-abc5f08913bb'),
  ('B',  '4374e417-66ab-4146-8005-630230b5fc03');

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_n uuid := (SELECT v::uuid FROM ctx WHERE k = 'N');
  v_t1 uuid := (SELECT v::uuid FROM ctx WHERE k = 'T1');
  v_pa uuid := (SELECT v::uuid FROM ctx WHERE k = 'A');
  v_pb uuid := (SELECT v::uuid FROM ctx WHERE k = 'B');
  bl jsonb; v_l uuid; v_ld date; v_lp uuid;
BEGIN
  -- 1. leitura: campos novos no turno
  bl := pg_temp.blocos('2026-12-21');
  PERFORM pg_temp.ver('1 ler: turno T1 a 21/12 com horas, série, pode_dia/pode_pessoa', 'true',
    (SELECT (count(*) = 1)::text FROM jsonb_array_elements(bl) e
      WHERE e ->> 'ref_id' = v_t1::text AND e ->> 'dia' = '2026-12-21' AND e ->> 'hora_inicio' = '08:00' AND e ->> 'hora_fim' = '16:00'
        AND (e ->> 'serie')::boolean AND NOT (e ->> 'ajustado')::boolean AND e ->> 'dia_original' = '2026-12-21'
        AND (e ->> 'pode_dia')::boolean AND (e ->> 'pode_pessoa')::boolean));
  PERFORM pg_temp.ver('1b ler: blocos fixos (prazo_fm/contrato) nunca arrastáveis', 'true',
    (SELECT coalesce(bool_and(NOT (e ->> 'pode_dia')::boolean AND NOT (e ->> 'pode_pessoa')::boolean), true)::text
       FROM generate_series('2026-11-30'::date, '2027-03-29'::date, interval '7 day') w,
            jsonb_array_elements(pg_temp.blocos(w::date)) e WHERE e ->> 'tipo' IN ('prazo_fm', 'contrato')));
  PERFORM pg_temp.ver('1c ler: sem permissões → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, 'SELECT public.bmg_ler_agenda(NULL, ''2026-12-21'')::text'));

  -- 2. turno, só este dia
  PERFORM pg_temp.ver('2a turno dia 21→22/12 (A já tem 08–16 à 3.ª) → BMG064', 'ERRO|BMG064%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', ''2026-12-22'', NULL, ''dia'')::text', v_t1)));
  PERFORM pg_temp.ver('2b turno dia 21→22/12 às 17:00–20:00', 'OK|%"acao": "ajuste"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', ''2026-12-22'', NULL, ''dia'', ''17:00'', ''20:00'')::text', v_t1)));
  bl := pg_temp.blocos('2026-12-21');
  PERFORM pg_temp.ver('2c aparece a 22/12 (17:00, ajustado, dia_original 21/12)', 'true',
    (SELECT (count(*) = 1)::text FROM jsonb_array_elements(bl) e
      WHERE e ->> 'ref_id' = v_t1::text AND e ->> 'dia' = '2026-12-22' AND e ->> 'hora_inicio' = '17:00'
        AND (e ->> 'ajustado')::boolean AND e ->> 'dia_original' = '2026-12-21' AND e ->> 'titulo' LIKE '17:00–20:00%'));
  PERFORM pg_temp.ver('2d sai de 21/12', '0',
    (SELECT count(*)::text FROM jsonb_array_elements(bl) e WHERE e ->> 'ref_id' = v_t1::text AND e ->> 'dia' = '2026-12-21'));
  PERFORM pg_temp.ver('2e o plano do turno não mudou', 'true',
    (SELECT (dia_semana = 1 AND hora_inicio = '08:00' AND pessoa_id = v_pa)::text FROM public.bmg_concierge_turnos WHERE id = v_t1));
  PERFORM pg_temp.ver('2f RLS: U lê o ajuste', 'OK|1',
    pg_temp.como(v_u, format('SELECT count(*)::text FROM public.bmg_agenda_ajustes WHERE ref_id = %L', v_t1)));
  PERFORM pg_temp.ver('2g RLS: N não lê o ajuste', 'OK|0',
    pg_temp.como(v_n, format('SELECT count(*)::text FROM public.bmg_agenda_ajustes WHERE ref_id = %L', v_t1)));
  PERFORM pg_temp.ver('2h escrita direta na tabela recusada', 'ERRO|%permission denied%',
    pg_temp.como(v_u, format('UPDATE public.bmg_agenda_ajustes SET cancelado = true WHERE ref_id = %L RETURNING id::text', v_t1)));
  PERFORM pg_temp.ver('2i sem permissão → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', ''2026-12-23'', NULL, ''dia'')::text', v_t1)));
  PERFORM pg_temp.ver('2j dia que não é do plano (3.ª) → BMG131', 'ERRO|BMG131%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-22'', ''2026-12-23'', NULL, ''dia'')::text', v_t1)));
  PERFORM pg_temp.ver('2k voltar ao original apaga o ajuste', 'OK|%"acao": "ajuste_removido"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', ''2026-12-21'', NULL, ''dia'', ''08:00'', ''16:00'')::text', v_t1)));
  PERFORM pg_temp.ver('2l sem ajustes deste turno', '0',
    (SELECT count(*)::text FROM public.bmg_agenda_ajustes WHERE ref_id = v_t1));

  -- 3. ajuste que traz para a semana um dia do plano de fora dela (28/12 → domingo 27/12, pessoa v_pb)
  PERFORM pg_temp.ver('3a turno dia 28/12 → 27/12 com B', 'OK|%"acao": "ajuste"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-28'', ''2026-12-27'', %L, ''dia'')::text', v_t1, v_pb)));
  bl := pg_temp.blocos('2026-12-21');
  PERFORM pg_temp.ver('3b aparece a 27/12 para B (dia_original 28/12)', 'true',
    (SELECT (count(*) = 1)::text FROM jsonb_array_elements(bl) e
      WHERE e ->> 'ref_id' = v_t1::text AND e ->> 'dia' = '2026-12-27' AND e ->> 'pessoa_id' = v_pb::text AND e ->> 'dia_original' = '2026-12-28'));
  bl := pg_temp.blocos('2026-12-28');
  PERFORM pg_temp.ver('3c sai de 28/12', '0',
    (SELECT count(*)::text FROM jsonb_array_elements(bl) e WHERE e ->> 'ref_id' = v_t1::text AND e ->> 'dia' = '2026-12-28'));
  PERFORM pg_temp.ver('3d pessoa inativa/de outra empresa → BMG014', 'ERRO|BMG014%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2027-01-04'', NULL, %L, ''dia'')::text', v_t1, gen_random_uuid())));

  -- 4. turno, toda a série
  PERFORM pg_temp.ver('4a série para sábado (A tem 09–13) → BMG064', 'ERRO|BMG064%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', ''2026-12-26'', NULL, ''serie'')::text', v_t1)));
  PERFORM pg_temp.ver('4b série: pessoa B (2.ª 08–16; B tem 16–22)', 'OK|%"acao": "serie"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', NULL, %L, ''serie'')::text', v_t1, v_pb)));
  PERFORM pg_temp.ver('4c o plano passou para B', 'true',
    (SELECT (pessoa_id = v_pb AND dia_semana = 1)::text FROM public.bmg_concierge_turnos WHERE id = v_t1));
  PERFORM pg_temp.ver('4d série: muda para 4.ª 30/12 com B às 06:00–08:00', 'OK|%"acao": "serie"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-28'', ''2026-12-30'', NULL, ''serie'', ''06:00'', ''08:00'')::text', v_t1)));
  PERFORM pg_temp.ver('4e o plano: 4.ª 06:00–08:00', 'true',
    (SELECT (dia_semana = 3 AND hora_inicio = '06:00' AND hora_fim = '08:00')::text FROM public.bmg_concierge_turnos WHERE id = v_t1));
  PERFORM pg_temp.ver('4f o ajuste de 28/12 foi largado com a série', '0',
    (SELECT count(*)::text FROM public.bmg_agenda_ajustes WHERE ref_id = v_t1 AND dia_original = '2026-12-28'));

  -- 5. limpeza
  SELECT (e ->> 'ref_id')::uuid, (e ->> 'dia_original')::date, (e ->> 'pessoa_id')::uuid INTO v_l, v_ld, v_lp
    FROM jsonb_array_elements(pg_temp.blocos('2026-12-21')) e
    JOIN public.bmg_limpeza_tarefas lt ON lt.id = (e ->> 'ref_id')::uuid
   WHERE e ->> 'tipo' = 'limpeza' AND (e ->> 'pode_dia')::boolean AND lt.frequencia_dias < 20
   ORDER BY e ->> 'dia', e ->> 'ref_id' LIMIT 1;
  PERFORM pg_temp.ver('5a limpeza dia → +1 dia', 'OK|%"acao": "ajuste"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''limpeza'', %L, %L, %L, NULL, ''dia'')::text', v_l, v_ld, v_ld + 1)));
  bl := pg_temp.blocos('2026-12-21');
  PERFORM pg_temp.ver('5b limpeza aparece no dia seguinte, ajustada', 'true',
    (SELECT (count(*) >= 1)::text FROM jsonb_array_elements(bl) e
      WHERE e ->> 'ref_id' = v_l::text AND (e ->> 'dia')::date = v_ld + 1 AND e ->> 'dia_original' = v_ld::text AND (e ->> 'ajustado')::boolean));
  PERFORM pg_temp.ver('5c horas numa limpeza → BMG005', 'ERRO|BMG005%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''limpeza'', %L, %L, NULL, NULL, ''dia'', ''09:00'', ''10:00'')::text', v_l, v_ld)));
  PERFORM pg_temp.ver('5d série +30 dias (última vez no futuro) → BMG132', 'ERRO|BMG132%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''limpeza'', %L, %L, %L, NULL, ''serie'')::text', v_l, v_ld, v_ld + 30)));
  PERFORM pg_temp.ver('5e série: mudar só o responsável (o mesmo) → ok', 'OK|%"acao": "serie"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''limpeza'', %L, %L, NULL, %L, ''serie'')::text', v_l, v_ld, v_lp)));
  PERFORM pg_temp.ver('5f a série largou o ajuste desse dia', '0',
    (SELECT count(*)::text FROM public.bmg_agenda_ajustes WHERE ref_id = v_l AND dia_original = v_ld));

  -- 6. fixos e ocorrência
  PERFORM pg_temp.ver('6a ocorrência muda de dia → BMG133', 'ERRO|BMG133%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''ocorrencia'', %L, ''2026-12-21'', ''2026-12-22'', NULL)::text', gen_random_uuid())));
  PERFORM pg_temp.ver('6b ocorrência inexistente (só pessoa) → BMG004', 'ERRO|BMG004%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''ocorrencia'', %L, ''2026-12-21'', NULL, %L)::text', gen_random_uuid(), v_pa)));
  PERFORM pg_temp.ver('6c prazo FM → BMG130', 'ERRO|BMG130%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''prazo_fm'', %L, ''2026-12-21'', ''2026-12-22'', NULL)::text', gen_random_uuid())));
  PERFORM pg_temp.ver('6d contrato → BMG130', 'ERRO|BMG130%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''contrato'', %L, ''2026-12-21'', NULL, %L)::text', gen_random_uuid(), v_pa)));
  PERFORM pg_temp.ver('6e anon não executa bmg_mover_bloco', 'false',
    has_function_privilege('anon', 'public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time, boolean)', 'EXECUTE')::text);
  PERFORM pg_temp.ver('6f authenticated não executa bmg_agenda_blocos (interna)', 'false',
    has_function_privilege('authenticated', 'public.bmg_agenda_blocos(date, uuid[], boolean)', 'EXECUTE')::text);
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'linhas', (SELECT json_agg(json_build_object('caso', caso, 'esperado', esperado, 'obtido', obtido, 'resultado', resultado) ORDER BY n) FROM r));
ROLLBACK;
