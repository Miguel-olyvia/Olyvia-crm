-- ============================================================================================================================
-- Teste: turnos vagos da portaria — migração 20270166600000 (bmg_agenda_ajustes.vagar, bmg_agenda_blocos p_vagos,
-- bmg_ler_agenda vagos_n, bmg_mover_bloco p_vagar, bmg_ler_servicos/bmg_atribuir_servico com turno vago).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr:  powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
--
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Usa os turnos de demonstração (valido_de 16/12/2026; 6 já sem pessoa) e duas
-- contas: U = conta BMG com as permissões de editar; N = conta sem permissões bmg.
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
  VALUES (p_caso, p_esperado, left(coalesce(p_obtido, '<null>'), 300), CASE WHEN p_obtido LIKE p_esperado THEN 'ok' ELSE 'FALHA' END);
$f$;

-- agenda completa de uma semana vista por U (p_org opcional)
CREATE FUNCTION pg_temp.agenda(p_ini date, p_org uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como((SELECT c.v::uuid FROM ctx c WHERE c.k = 'U'),
                    format('SELECT public.bmg_ler_agenda(%L, %L)::text', p_org, p_ini));
  IF w NOT LIKE 'OK|%' THEN RAISE EXCEPTION 'ler_agenda falhou: %', w; END IF;
  RETURN substr(w, 4)::jsonb;
END;
$f$;

-- blocos de um turno num dia
CREATE FUNCTION pg_temp.bl(p_ag jsonb, p_ref uuid, p_dia date) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(p_ag -> 'blocos') e
   WHERE e ->> 'ref_id' = p_ref::text AND (e ->> 'dia')::date = p_dia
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
  ag jsonb; ag2 jsonb; v_v uuid; v_vd date; v_vorg uuid; v_p uuid; w text; v_na int; v_vn int;
BEGIN
  -- 0. estrutura
  PERFORM pg_temp.ver('0a pessoa_id dos turnos é anulável', 'false',
    (SELECT attnotnull::text FROM pg_attribute WHERE attrelid = 'public.bmg_concierge_turnos'::regclass AND attname = 'pessoa_id'));
  PERFORM pg_temp.ver('0b há turnos vagos de demonstração', 'true', (SELECT (count(*) > 0)::text FROM public.bmg_concierge_turnos WHERE pessoa_id IS NULL));

  -- 1. leitura da Agenda
  ag := pg_temp.agenda('2026-12-21');
  SELECT (e ->> 'ref_id')::uuid, (e ->> 'dia')::date INTO v_v, v_vd
    FROM jsonb_array_elements(ag -> 'blocos') e WHERE e -> 'pessoa_id' = 'null'::jsonb ORDER BY e ->> 'dia', e ->> 'ref_id' LIMIT 1;
  SELECT organization_id INTO v_vorg FROM public.bmg_concierge_turnos WHERE id = v_v;
  PERFORM pg_temp.ver('1a vagos_n = blocos com pessoa_id JSON null (> 0)', 'true',
    (SELECT ((ag ->> 'vagos_n')::int = count(*) AND count(*) > 0)::text FROM jsonb_array_elements(ag -> 'blocos') e WHERE e -> 'pessoa_id' = 'null'::jsonb));
  PERFORM pg_temp.ver('1b vagos: só turnos, de turnos sem pessoa no plano, arrastáveis', 'true',
    (SELECT bool_and(e ->> 'tipo' = 'turno' AND (e ->> 'pode_pessoa')::boolean AND (e ->> 'pode_dia')::boolean
                     AND (SELECT t.pessoa_id IS NULL FROM public.bmg_concierge_turnos t WHERE t.id = (e ->> 'ref_id')::uuid))::text
       FROM jsonb_array_elements(ag -> 'blocos') e WHERE e -> 'pessoa_id' = 'null'::jsonb));
  PERFORM pg_temp.ver('1c vagos não contam na carga (soma n_blocos = blocos com pessoa)', 'true',
    (SELECT ((SELECT sum((p ->> 'n_blocos')::int) FROM jsonb_array_elements(ag -> 'pessoas') p)
             = (SELECT count(*) FROM jsonb_array_elements(ag -> 'blocos') e WHERE e -> 'pessoa_id' <> 'null'::jsonb))::text));
  PERFORM pg_temp.ver('1d p_org = empresa do turno vago → aparece', 'true',
    (SELECT (jsonb_array_length(pg_temp.bl(pg_temp.agenda('2026-12-21', v_vorg), v_v, v_vd)) = 1)::text));
  SELECT count(*) INTO v_na FROM public.bmg_edificio_orgs l
   WHERE l.organization_id <> v_vorg AND l.organization_id <> (SELECT e.organization_id FROM public.bmg_edificios e JOIN public.bmg_concierge_turnos t ON t.edificio_id = e.id WHERE t.id = v_v);
  IF v_na > 0 THEN
    PERFORM pg_temp.ver('1e p_org = outra empresa (nem linha nem dona) → não aparece', '0',
      (SELECT count(*)::text FROM (SELECT DISTINCT l.organization_id AS o FROM public.bmg_edificio_orgs l
                                    WHERE l.organization_id <> v_vorg
                                      AND l.organization_id <> (SELECT e.organization_id FROM public.bmg_edificios e JOIN public.bmg_concierge_turnos t ON t.edificio_id = e.id WHERE t.id = v_v)
                                      AND pg_temp.como(v_u, format('SELECT public.bmg_ler_agenda(%L, ''2026-12-21'')::text', l.organization_id)) LIKE 'OK|%') x,
              LATERAL jsonb_array_elements(pg_temp.agenda('2026-12-21', x.o) -> 'blocos') e WHERE e -> 'pessoa_id' = 'null'::jsonb));
  END IF;
  PERFORM pg_temp.ver('1f sem permissões → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, 'SELECT public.bmg_ler_agenda(NULL, ''2026-12-21'')::text'));
  PERFORM pg_temp.ver('1g interna sem p_vagos não devolve vagos', '0',
    (SELECT count(*)::text FROM public.bmg_agenda_blocos('2026-12-21', ARRAY(SELECT id FROM public.pessoas)) b WHERE b.pessoa_id IS NULL));
  PERFORM pg_temp.ver('1h bmg_ler_equipas da empresa do vago continua a funcionar', 'OK|%"pessoas"%',
    pg_temp.como(v_u, format('SELECT public.bmg_ler_equipas(%L)::text', v_vorg)));

  -- 2. turno vago, só este dia
  SELECT p.id INTO v_p FROM public.pessoas p
   WHERE p.organization_id = v_vorg AND public.bmg_pessoa_ativa(p.id, v_vorg)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_concierge_turnos t0 JOIN public.bmg_concierge_turnos t1 ON t1.id = v_v
                      WHERE t0.pessoa_id = p.id AND t0.dia_semana = t1.dia_semana
                        AND public.bmg_turno_min(t0.hora_inicio, t0.hora_fim) && public.bmg_turno_min(t1.hora_inicio, t1.hora_fim))
   ORDER BY p.id LIMIT 1;
  PERFORM pg_temp.ver('2a vago: atribuir só este dia', 'OK|%"acao": "ajuste"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, %L, NULL, %L, ''dia'')::text', v_v, v_vd, v_p)));
  ag := pg_temp.agenda('2026-12-21');
  PERFORM pg_temp.ver('2b nesse dia tem a pessoa (ajustado)', 'true',
    (SELECT (pg_temp.bl(ag, v_v, v_vd) -> 0 ->> 'pessoa_id' = v_p::text AND (pg_temp.bl(ag, v_v, v_vd) -> 0 ->> 'ajustado')::boolean)::text));
  PERFORM pg_temp.ver('2c na semana seguinte continua vago', 'true',
    (SELECT (pg_temp.bl(pg_temp.agenda('2026-12-28'), v_v, v_vd + 7) -> 0 -> 'pessoa_id' = 'null'::jsonb)::text));
  PERFORM pg_temp.ver('2d o plano continua sem pessoa', 'true', (SELECT (pessoa_id IS NULL)::text FROM public.bmg_concierge_turnos WHERE id = v_v));
  PERFORM pg_temp.ver('2e vagar de novo esse dia → volta ao plano (ajuste removido)', 'OK|%"acao": "ajuste_removido"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, %L, NULL, NULL, ''dia'', NULL, NULL, true)::text', v_v, v_vd)));
  PERFORM pg_temp.ver('2f sem ajustes', '0', (SELECT count(*)::text FROM public.bmg_agenda_ajustes WHERE ref_id = v_v));
  PERFORM pg_temp.ver('2g pessoa inativa → BMG014', 'ERRO|BMG014%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, %L, NULL, %L, ''dia'')::text', v_v, v_vd, gen_random_uuid())));
  PERFORM pg_temp.ver('2h sem permissão → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_mover_bloco(''turno'', %L, %L, NULL, %L, ''dia'')::text', v_v, v_vd, v_p)));

  -- 3. turno com pessoa, vagar só este dia (T1 a 21/12, pessoa A)
  ag := pg_temp.agenda('2026-12-21');
  v_na := (SELECT (p ->> 'n_blocos')::int FROM jsonb_array_elements(ag -> 'pessoas') p WHERE p ->> 'pessoa_id' = v_pa::text);
  v_vn := (ag ->> 'vagos_n')::int;
  PERFORM pg_temp.ver('3a vagar e escolher pessoa ao mesmo tempo → BMG005', 'ERRO|BMG005%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', NULL, %L, ''dia'', NULL, NULL, true)::text', v_t1, v_pb)));
  PERFORM pg_temp.ver('3b vagar numa limpeza → BMG005', 'ERRO|BMG005%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''limpeza'', %L, ''2026-12-21'', NULL, NULL, ''dia'', NULL, NULL, true)::text',
                             (SELECT id FROM public.bmg_limpeza_tarefas LIMIT 1))));
  PERFORM pg_temp.ver('3c T1 vago só a 21/12', 'OK|%"acao": "ajuste"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', NULL, NULL, ''dia'', NULL, NULL, true)::text', v_t1)));
  PERFORM pg_temp.ver('3d ajuste gravado com vagar e sem nova pessoa', 'true',
    (SELECT (vagar AND nova_pessoa_id IS NULL)::text FROM public.bmg_agenda_ajustes WHERE ref_id = v_t1 AND dia_original = '2026-12-21'));
  ag := pg_temp.agenda('2026-12-21');
  PERFORM pg_temp.ver('3e 21/12: bloco de T1 vago (pessoa_id null, ajustado)', 'true',
    (SELECT (pg_temp.bl(ag, v_t1, '2026-12-21') -> 0 -> 'pessoa_id' = 'null'::jsonb AND (pg_temp.bl(ag, v_t1, '2026-12-21') -> 0 ->> 'ajustado')::boolean
             AND jsonb_array_length(pg_temp.bl(ag, v_t1, '2026-12-21')) = 1)::text));
  PERFORM pg_temp.ver('3f A perde 1 bloco e vagos_n sobe 1', 'true',
    (SELECT ((SELECT (p ->> 'n_blocos')::int FROM jsonb_array_elements(ag -> 'pessoas') p WHERE p ->> 'pessoa_id' = v_pa::text) = v_na - 1
             AND (ag ->> 'vagos_n')::int = v_vn + 1)::text));
  PERFORM pg_temp.ver('3g interna sem p_vagos: A não tem T1 a 21/12', '0',
    (SELECT count(*)::text FROM public.bmg_agenda_blocos('2026-12-21', ARRAY[v_pa]) b WHERE b.ref_id = v_t1 AND b.dia = '2026-12-21'));
  PERFORM pg_temp.ver('3h T1 a 21/12 dado a B (substitui o vagar)', 'OK|%"acao": "ajuste"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, ''2026-12-21'', NULL, %L, ''dia'')::text', v_t1, v_pb)));
  PERFORM pg_temp.ver('3i ajuste: vagar=false, nova pessoa B', 'true',
    (SELECT (NOT vagar AND nova_pessoa_id = v_pb)::text FROM public.bmg_agenda_ajustes WHERE ref_id = v_t1 AND dia_original = '2026-12-21'));
  PERFORM pg_temp.ver('3j escrita direta de vagar recusada', 'ERRO|%permission denied%',
    pg_temp.como(v_u, format('UPDATE public.bmg_agenda_ajustes SET vagar = true WHERE ref_id = %L RETURNING id::text', v_t1)));

  -- 4. série
  PERFORM pg_temp.ver('4a vago: atribuir toda a série', 'OK|%"acao": "serie"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, %L, NULL, %L, ''serie'')::text', v_v, v_vd, v_p)));
  PERFORM pg_temp.ver('4b o plano passou para a pessoa', 'true', (SELECT (pessoa_id = v_p)::text FROM public.bmg_concierge_turnos WHERE id = v_v));
  PERFORM pg_temp.ver('4c vagar toda a série', 'OK|%"acao": "serie"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, %L, NULL, NULL, ''serie'', NULL, NULL, true)::text', v_v, v_vd)));
  PERFORM pg_temp.ver('4d o plano voltou a não ter pessoa', 'true', (SELECT (pessoa_id IS NULL)::text FROM public.bmg_concierge_turnos WHERE id = v_v));
  PERFORM pg_temp.ver('4e série: atribuição compatível (assinatura antiga de 8 argumentos continua a resolver)', 'OK|%"acao": "serie"%',
    pg_temp.como(v_u, format('SELECT public.bmg_mover_bloco(''turno'', %L, %L, NULL, %L, ''serie'', NULL, NULL)::text', v_v, v_vd, v_p)));
  PERFORM pg_temp.ver('4f BMG064 mantém-se ao atribuir (A já tem 2.ª 08–16)', 'ERRO|BMG064%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_turno(%L::jsonb)::text',
      jsonb_build_object('id', (SELECT t.id FROM public.bmg_concierge_turnos t
                                  WHERE t.id <> v_t1 AND t.dia_semana = 1 AND t.organization_id = (SELECT organization_id FROM public.bmg_concierge_turnos WHERE id = v_t1)
                                    AND public.bmg_turno_min(t.hora_inicio, t.hora_fim) && public.bmg_turno_min('08:00', '16:00') LIMIT 1),
                         'pessoa_id', v_pa))));

  -- 5. Equipas: bmg_ler_servicos / bmg_atribuir_servico
  PERFORM pg_temp.ver('5a atribuir_servico turno com pessoa vazia → vago', 'OK|%"pessoa_id": null%',
    pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(''turno'', %L, NULL)::text', v_v)));
  PERFORM pg_temp.ver('5b plano sem pessoa', 'true', (SELECT (pessoa_id IS NULL)::text FROM public.bmg_concierge_turnos WHERE id = v_v));
  w := pg_temp.como(v_u, 'SELECT (public.bmg_ler_servicos(NULL) -> ''servicos'')::text');
  PERFORM pg_temp.ver('5c ler_servicos: vago com pessoa_id null, atribuível, não desatribuível', 'true',
    (SELECT (e -> 'pessoa_id' = 'null'::jsonb AND (e ->> 'pode_atribuir')::boolean AND NOT (e ->> 'pode_desatribuir')::boolean)::text
       FROM jsonb_array_elements(substr(w, 4)::jsonb) e WHERE e ->> 'ref_id' = v_v::text));
  PERFORM pg_temp.ver('5d atribuir_servico turno vago → pessoa', 'OK|%"ok": true%',
    pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(''turno'', %L, %L)::text', v_v, v_p)));
  w := pg_temp.como(v_u, 'SELECT (public.bmg_ler_servicos(NULL) -> ''servicos'')::text');
  PERFORM pg_temp.ver('5e ler_servicos: agora com pessoa e desatribuível', 'true',
    (SELECT (e ->> 'pessoa_id' = v_p::text AND (e ->> 'pode_desatribuir')::boolean)::text
       FROM jsonb_array_elements(substr(w, 4)::jsonb) e WHERE e ->> 'ref_id' = v_v::text));
  PERFORM pg_temp.ver('5f atribuir_servico turno a pessoa inativa → BMG014', 'ERRO|BMG014%',
    pg_temp.como(v_u, format('SELECT public.bmg_atribuir_servico(''turno'', %L, %L)::text', v_v, gen_random_uuid())));
  PERFORM pg_temp.ver('5g atribuir_servico turno sem permissão → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_atribuir_servico(''turno'', %L, NULL)::text', v_v)));
  PERFORM pg_temp.ver('5h anon sem EXECUTE em mover_bloco (9 args)', 'false',
    (SELECT has_function_privilege('anon', 'public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time, boolean)', 'EXECUTE')::text));
  PERFORM pg_temp.ver('5i authenticated sem EXECUTE na interna bmg_agenda_blocos', 'false',
    (SELECT has_function_privilege('authenticated', 'public.bmg_agenda_blocos(date, uuid[], boolean)', 'EXECUTE')::text));
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'linhas', (SELECT json_agg(r ORDER BY n) FROM r))::text AS resultado;

ROLLBACK;
