-- ============================================================================================================================
-- Teste: validação das tarefas dos técnicos — migração 20270166900000 (bmg_ler_por_validar, bmg_validar_tarefa(s),
-- bmg_pedir_correcao, bmg_contar_por_validar, bmg_ler_historico_registos, gatilhos, avisos no sino, Portal «Em verificação»,
-- «corrigir» no dia do técnico, fotografias para quem valida).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr:  powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
--
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Contas: TL / TM = técnicos de teste [DEMO] (limpeza BMClean / manutenção BM24, com os
-- papéis reais); N = compras@bmlar.pt (sem bmg.*): dentro da transação troca-lhe o papel e liga-a à ficha [DEMO] da Fátima;
-- U = super_admin (cria a ocorrência e lê o Portal em pré-visualização).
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
  VALUES (p_caso, p_esperado, left(coalesce(p_obtido, '<null>'), 300), CASE WHEN coalesce(p_obtido, '<null>') LIKE p_esperado THEN 'ok' ELSE 'FALHA' END);
$f$;

CREATE FUNCTION pg_temp.j(p_auth uuid, p_sql text) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como(p_auth, p_sql);
  IF w NOT LIKE 'OK|%' THEN RAISE EXCEPTION 'falhou (%): %', p_sql, w; END IF;
  RETURN substr(w, 4)::jsonb;
END;
$f$;

CREATE FUNCTION pg_temp.tarefa(p_d jsonb, p_tipo text, p_ref uuid) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT e FROM jsonb_array_elements(p_d -> 'tarefas') e WHERE e ->> 'tipo' = p_tipo AND e ->> 'ref_id' = p_ref::text LIMIT 1
$f$;

CREATE FUNCTION pg_temp.item(p_f jsonb, p_id uuid) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT e FROM jsonb_array_elements(p_f -> 'itens') e WHERE e ->> 'registo_id' = p_id::text LIMIT 1
$f$;

CREATE TEMP TABLE orig (org uuid PRIMARY KEY, role_id uuid) ON COMMIT DROP;
CREATE FUNCTION pg_temp.papel(p_org uuid, p_code text) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claims', '{}', true);
  UPDATE public.anew_memberships m
     SET role_id = coalesce((SELECT r.id FROM public.anew_roles r WHERE r.organization_id = p_org AND r.code = p_code AND r.deleted_at IS NULL),
                            (SELECT o.role_id FROM orig o WHERE o.org = p_org AND p_code IS NULL))
   WHERE m.user_id = (SELECT c.v::uuid FROM ctx c WHERE c.k = 'N_ANEW') AND m.organization_id = p_org;
$f$;

INSERT INTO ctx VALUES
  ('U',       '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- super_admin (auth)
  ('N',       '3cd5ee04-4148-4fcd-96e5-91bddd317416'),   -- compras@bmlar.pt (auth)
  ('N_ANEW',  '52d11b64-c48b-4089-ae8b-d037464a4ea3'),
  ('TL',      'ebd96e8e-0cc7-4661-a290-7375fb0836c7'),   -- Teste Limpeza [DEMO] (auth)
  ('TL_P',    '5e5016e8-245e-4834-b152-a1ac42725781'),
  ('TM',      'fb808f4a-b935-4081-9e88-22463ece2c9d'),   -- Teste Manutenção [DEMO] (auth)
  ('TM_P',    '968f4353-818e-4976-87a9-783c0cb5b88a'),
  ('BMCLEAN', 'd6e58e5c-dcc8-4915-b674-ac5aaa384016'),
  ('BM24',    '872abff2-043f-41e1-99dd-0a8e305ddecb'),
  ('BMGEST',  'bf3843c5-0dd3-4838-8ef9-7d4548ceec9c'),
  ('ROSA',    '8e24e216-7b87-4407-be2d-a7c6c53f4436'),
  ('FATIMA',  '8c438a5f-d4b2-474a-8ac3-164c92add36c');

INSERT INTO orig SELECT m.organization_id, m.role_id FROM public.anew_memberships m
 WHERE m.user_id = '52d11b64-c48b-4089-ae8b-d037464a4ea3' AND m.status = 'active';

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_n uuid := (SELECT v::uuid FROM ctx WHERE k = 'N');
  v_na uuid := (SELECT v::uuid FROM ctx WHERE k = 'N_ANEW');
  v_tl uuid := (SELECT v::uuid FROM ctx WHERE k = 'TL');
  p_tl uuid := (SELECT v::uuid FROM ctx WHERE k = 'TL_P');
  v_tm uuid := (SELECT v::uuid FROM ctx WHERE k = 'TM');
  p_tm uuid := (SELECT v::uuid FROM ctx WHERE k = 'TM_P');
  o_clean uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMCLEAN');
  o_24 uuid := (SELECT v::uuid FROM ctx WHERE k = 'BM24');
  o_gest uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMGEST');
  p_rosa uuid := (SELECT v::uuid FROM ctx WHERE k = 'ROSA');
  p_fat uuid := (SELECT v::uuid FROM ctx WHERE k = 'FATIMA');
  v_hoje date := public.bmg_hoje();
  d jsonb; f jsonb; t jsonb; w text;
  l1 uuid; l2 uuid; l3 uuid; l4 uuid; l5 uuid; v_ed uuid; v_ed24 uuid; e1 uuid;
  r1 uuid; r2 uuid; r3 uuid; r3b uuid; rm uuid; rm2 uuid; r4 uuid; r5 uuid; v_oc uuid; v_oc2 uuid;
  v_foto text;
BEGIN
  -- ---------------------------------------------------------------- preparação
  -- 5 tarefas de limpeza ativas da BMClean no mesmo edifício (para hoje), responsável = técnico de limpeza de teste
  SELECT lt.edificio_id INTO v_ed FROM public.bmg_limpeza_tarefas lt WHERE lt.organization_id = o_clean AND lt.ativa
   GROUP BY lt.edificio_id HAVING count(*) >= 5 ORDER BY count(*) DESC, lt.edificio_id LIMIT 1;
  SELECT (array_agg(lt.id ORDER BY lt.id))[1], (array_agg(lt.id ORDER BY lt.id))[2], (array_agg(lt.id ORDER BY lt.id))[3],
         (array_agg(lt.id ORDER BY lt.id))[4], (array_agg(lt.id ORDER BY lt.id))[5]
    INTO l1, l2, l3, l4, l5
    FROM public.bmg_limpeza_tarefas lt WHERE lt.organization_id = o_clean AND lt.ativa AND lt.edificio_id = v_ed;
  UPDATE public.bmg_limpeza_tarefas SET ultima_em = NULL, responsavel_pessoa_id = p_tl WHERE id IN (l1, l2, l3);
  UPDATE public.bmg_limpeza_tarefas SET ultima_em = NULL, responsavel_pessoa_id = p_fat WHERE id = l4;
  UPDATE public.bmg_limpeza_tarefas SET ultima_em = NULL, responsavel_pessoa_id = p_rosa WHERE id = l5;
  DELETE FROM public.bmg_limpeza_registos WHERE tarefa_id IN (l1, l2, l3, l4, l5) AND feita_em = v_hoje;
  DELETE FROM public.bmg_agenda_ajustes WHERE ref_id IN (l1, l2, l3, l4, l5);
  -- N: ficha da Fátima na BMClean + supervisor desse edifício
  INSERT INTO public.pessoas_contas (pessoa_id, organization_id, anew_user_id) VALUES (p_fat, o_clean, v_na);
  INSERT INTO public.bmg_equipa_atribuicoes (organization_id, edificio_id, pessoa_id, funcao, desde)
  VALUES (o_clean, v_ed, p_fat, 'supervisor', v_hoje - 1);
  -- equipamento da BM24 do técnico de manutenção de teste, revisão para hoje
  SELECT q.id, q.edificio_id INTO e1, v_ed24 FROM public.bmg_equipamentos q
   WHERE q.organization_id = o_24 AND q.estado <> 'fora_servico' ORDER BY q.id LIMIT 1;
  UPDATE public.bmg_equipamentos SET tecnico_pessoa_id = p_tm, visitas_ano = 4, proxima_revisao = v_hoje, ultima_revisao = v_hoje - 90 WHERE id = e1;
  DELETE FROM public.bmg_manutencao_registos WHERE equipamento_id = e1 AND dia = v_hoje;

  -- ---------------------------------------------------------------- 0. catálogo e papéis
  PERFORM pg_temp.ver('0a bmg.tarefas.validar em 9 papéis', '9',
    (SELECT count(*)::text FROM public.anew_role_permissions WHERE permission_code = 'bmg.tarefas.validar'));
  PERFORM pg_temp.ver('0b técnicos sem bmg.tarefas.validar', '0',
    (SELECT count(*)::text FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
      WHERE rp.permission_code = 'bmg.tarefas.validar' AND r.code LIKE 'tecnico%'));
  PERFORM pg_temp.ver('0c histórico: nenhuma ocorrência resolvida sem validacao', '0',
    (SELECT count(*)::text FROM public.bmg_ocorrencias WHERE estado = 'resolvida' AND validacao IS NULL));

  -- ---------------------------------------------------------------- 1. sem permissão
  PERFORM pg_temp.ver('1a sem permissão: fila → BMG002', 'ERRO|BMG002%', pg_temp.como(v_n, 'SELECT public.bmg_ler_por_validar()::text'));
  PERFORM pg_temp.ver('1b sem permissão: contador = 0', 'OK|0', pg_temp.como(v_n, 'SELECT public.bmg_contar_por_validar()::text'));
  PERFORM pg_temp.ver('1c técnico: fila → BMG002', 'ERRO|BMG002%', pg_temp.como(v_tl, 'SELECT public.bmg_ler_por_validar()::text'));

  -- ---------------------------------------------------------------- 2. técnico conclui → por validar + aviso
  PERFORM pg_temp.papel(o_clean, 'responsavel_bmclean');
  v_foto := 'area-tecnico/' || o_clean || '/' || p_tl || '/' || gen_random_uuid() || '.jpg';
  PERFORM pg_temp.ver('2a técnico carrega fotografia', 'OK|' || v_foto,
    pg_temp.como(v_tl, format('INSERT INTO storage.objects (bucket_id, name, metadata) VALUES (''bmg-fotos'', %L, ''{"mimetype":"image/jpeg","size":10}'') RETURNING name', v_foto)));
  r1 := (pg_temp.j(v_tl, format('SELECT public.bmg_limpeza_feita(%L, NULL, NULL, %L, %L::jsonb)::text', l1, 'feito', jsonb_build_array(v_foto))) ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('2b registo do técnico fica por_validar', 'por_validar|<null>',
    (SELECT validacao || '|' || coalesce(validado_por::text, '<null>') FROM public.bmg_limpeza_registos WHERE id = r1));
  PERFORM pg_temp.ver('2c a próxima avança logo', v_hoje::text, (SELECT ultima_em::text FROM public.bmg_limpeza_tarefas WHERE id = l1));
  PERFORM pg_temp.ver('2d aviso no sino só para o supervisor (N)', '1|1',
    (SELECT count(*) || '|' || count(*) FILTER (WHERE user_id = v_n) FROM public.notifications
      WHERE type = 'bmg_validar_tarefa' AND entity_id = r1 AND NOT is_resolved AND kind = 'notification'));
  t := pg_temp.tarefa(pg_temp.j(v_tl, 'SELECT public.bmg_ler_meu_dia()::text'), 'limpeza', l1);
  PERFORM pg_temp.ver('2e meu dia: feita · por_validar', 'feita|por_validar', (t ->> 'estado') || '|' || (t ->> 'validacao'));
  PERFORM pg_temp.ver('2f técnico não valida → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_tl, format('SELECT public.bmg_validar_tarefa(''limpeza'', %L)::text', r1)));

  -- ---------------------------------------------------------------- 3. responsável lê a fila e valida
  f := pg_temp.j(v_n, 'SELECT public.bmg_ler_por_validar()::text');
  t := pg_temp.item(f, r1);
  PERFORM pg_temp.ver('3a fila: o registo está lá, pode validar, sou supervisor', 'limpeza|true|true|' || p_tl || '|1',
    (t ->> 'tipo') || '|' || (t ->> 'pode_validar') || '|' || (t ->> 'sou_supervisor') || '|' || (t ->> 'pessoa_id') || '|'
    || jsonb_array_length(t -> 'fotos'));
  PERFORM pg_temp.ver('3b fila: campos do contrato', 'true',
    (t ?& ARRAY['registo_id', 'ref_id', 'edificio_id', 'edificio_nome', 'organization_id', 'empresa_nome', 'titulo', 'espaco', 'pessoa_nome',
                'feita_em', 'dia', 'nota', 'fotos', 'resultado', 'ocorrencia_criada_id', 'validacao', 'motivo_correcao', 'validado_por_nome',
                'validado_em', 'horas_espera', 'supervisor_nome', 'sou_supervisor'])::text);
  PERFORM pg_temp.ver('3c contagens', 'true', ((f -> 'contagens' ->> 'por_validar')::int >= 1 AND f -> 'contagens' ? 'correcao' AND f -> 'contagens' ? 'validadas_hoje')::text);
  PERFORM pg_temp.ver('3d contador ≥ 1', 'true', (substr(pg_temp.como(v_n, 'SELECT public.bmg_contar_por_validar()::text'), 4)::int >= 1)::text);
  PERFORM pg_temp.ver('3e fila filtrada por outra empresa (Mudelar) → sem o registo', '<null>',
    (pg_temp.item(pg_temp.j(v_n, format('SELECT public.bmg_ler_por_validar(%L)::text', (SELECT id FROM public.anew_organizations WHERE name = 'Mudelar'))), r1))::text);
  PERFORM pg_temp.ver('3f estado inválido → BMG005', 'ERRO|BMG005%', pg_temp.como(v_n, 'SELECT public.bmg_ler_por_validar(NULL, ''x'')::text'));
  PERFORM pg_temp.ver('3g validar', 'OK|%"validacao": "validada"%', pg_temp.como(v_n, format('SELECT public.bmg_validar_tarefa(''limpeza'', %L)::text', r1)));
  PERFORM pg_temp.ver('3h registo validado por N', 'validada|true', (SELECT validacao || '|' || (validado_por = v_n)::text FROM public.bmg_limpeza_registos WHERE id = r1));
  PERFORM pg_temp.ver('3i aviso resolvido', '0', (SELECT count(*)::text FROM public.notifications WHERE type = 'bmg_validar_tarefa' AND entity_id = r1 AND NOT is_resolved));
  PERFORM pg_temp.ver('3j validar outra vez → BMG161', 'ERRO|BMG161%', pg_temp.como(v_n, format('SELECT public.bmg_validar_tarefa(''limpeza'', %L)::text', r1)));
  PERFORM pg_temp.ver('3k tipo errado → BMG004', 'ERRO|BMG004%', pg_temp.como(v_n, format('SELECT public.bmg_validar_tarefa(''revisao'', %L)::text', r1)));
  f := pg_temp.j(v_n, 'SELECT public.bmg_ler_por_validar(NULL, ''validada'')::text');
  PERFORM pg_temp.ver('3l separador validadas + validadas_hoje', 'validada|true',
    (pg_temp.item(f, r1) ->> 'validacao') || '|' || ((f -> 'contagens' ->> 'validadas_hoje')::int >= 1)::text);
  t := pg_temp.tarefa(pg_temp.j(v_tl, 'SELECT public.bmg_ler_meu_dia()::text'), 'limpeza', l1);
  PERFORM pg_temp.ver('3m meu dia do técnico: validada', 'feita|validada', (t ->> 'estado') || '|' || (t ->> 'validacao'));

  -- ---------------------------------------------------------------- 4. lote (limpeza + revisão + um inválido)
  PERFORM pg_temp.papel(o_24, 'responsavel_bm24');
  r2 := (pg_temp.j(v_tl, format('SELECT public.bmg_limpeza_feita(%L)::text', l2)) ->> 'registo_id')::uuid;
  rm := (pg_temp.j(v_tm, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L, ''ok'', ''ok'')::text', e1)) ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('4a revisão do técnico por_validar', 'por_validar', (SELECT validacao FROM public.bmg_manutencao_registos WHERE id = rm));
  w := pg_temp.como(v_n, format('SELECT public.bmg_validar_tarefas(%L::jsonb)::text',
         jsonb_build_array(jsonb_build_object('tipo', 'limpeza', 'id', r2), jsonb_build_object('tipo', 'revisao', 'id', rm),
                           jsonb_build_object('tipo', 'limpeza', 'id', gen_random_uuid()))));
  PERFORM pg_temp.ver('4b lote: 2 validadas, 1 erro', 'OK|2|1', 'OK|' || (substr(w, 4)::jsonb ->> 'validadas') || '|' || jsonb_array_length(substr(w, 4)::jsonb -> 'erros'));
  PERFORM pg_temp.ver('4c lote: ficaram validadas', 'validada|validada',
    (SELECT validacao FROM public.bmg_limpeza_registos WHERE id = r2) || '|' || (SELECT validacao FROM public.bmg_manutencao_registos WHERE id = rm));
  PERFORM pg_temp.ver('4d lote vazio → BMG005', 'ERRO|BMG005%', pg_temp.como(v_n, 'SELECT public.bmg_validar_tarefas(''[]''::jsonb)::text'));

  -- ---------------------------------------------------------------- 5. pedir correção (limpeza)
  r3 := (pg_temp.j(v_tl, format('SELECT public.bmg_limpeza_feita(%L)::text', l3)) ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('5a sem motivo → BMG005', 'ERRO|BMG005%', pg_temp.como(v_n, format('SELECT public.bmg_pedir_correcao(''limpeza'', %L, ''  '')::text', r3)));
  PERFORM pg_temp.ver('5b pedir correção', 'OK|%"validacao": "correcao"%',
    pg_temp.como(v_n, format('SELECT public.bmg_pedir_correcao(''limpeza'', %L, ''Falta o vidro da porta'')::text', r3)));
  PERFORM pg_temp.ver('5c registo anulado, correcao, motivo', 'true|correcao|Falta o vidro da porta',
    (SELECT (anulado_em IS NOT NULL)::text || '|' || validacao || '|' || motivo_correcao FROM public.bmg_limpeza_registos WHERE id = r3));
  PERFORM pg_temp.ver('5d datas repostas (última = nada)', '<null>', (SELECT ultima_em::text FROM public.bmg_limpeza_tarefas WHERE id = l3));
  PERFORM pg_temp.ver('5e aviso «a corrigir» ao técnico', '1',
    (SELECT count(*)::text FROM public.notifications WHERE type = 'bmg_tarefa_corrigir' AND entity_id = r3 AND user_id = v_tl AND NOT is_resolved));
  d := pg_temp.j(v_tl, 'SELECT public.bmg_ler_meu_dia()::text');
  t := pg_temp.tarefa(d, 'limpeza', l3);
  PERFORM pg_temp.ver('5f volta ao dia do técnico: corrigir, com motivo', 'corrigir|correcao|Falta o vidro da porta|' || r3,
    (t ->> 'estado') || '|' || (t ->> 'validacao') || '|' || (t ->> 'motivo_correcao') || '|' || (t ->> 'registo_corrigido_id'));
  PERFORM pg_temp.ver('5g só uma vez no dia', '1',
    (SELECT count(*)::text FROM jsonb_array_elements(d -> 'tarefas') e WHERE e ->> 'tipo' = 'limpeza' AND e ->> 'ref_id' = l3::text));
  f := pg_temp.j(v_n, 'SELECT public.bmg_ler_por_validar(NULL, ''correcao'')::text');
  PERFORM pg_temp.ver('5h separador correções', 'correcao|Falta o vidro da porta',
    (pg_temp.item(f, r3) ->> 'validacao') || '|' || (pg_temp.item(f, r3) ->> 'motivo_correcao'));
  PERFORM pg_temp.ver('5i agenda do técnico: bloco com validacao correcao', 'OK|correcao',
    pg_temp.como(v_tl, format('SELECT b ->> ''validacao'' FROM jsonb_array_elements(public.bmg_ler_agenda(NULL, NULL) -> ''blocos'') b
                                WHERE b ->> ''tipo'' = ''limpeza'' AND b ->> ''ref_id'' = %L LIMIT 1', l3)));
  -- o técnico refaz
  r3b := (pg_temp.j(v_tl, format('SELECT public.bmg_limpeza_feita(%L)::text', l3)) ->> 'registo_id')::uuid;
  t := pg_temp.tarefa(pg_temp.j(v_tl, 'SELECT public.bmg_ler_meu_dia()::text'), 'limpeza', l3);
  PERFORM pg_temp.ver('5j refeita: feita · por_validar', 'feita|por_validar|' || r3b, (t ->> 'estado') || '|' || (t ->> 'validacao') || '|' || (t ->> 'registo_id'));
  PERFORM pg_temp.ver('5k aviso «a corrigir» resolvido', '0',
    (SELECT count(*)::text FROM public.notifications WHERE type = 'bmg_tarefa_corrigir' AND entity_id = r3 AND NOT is_resolved));
  PERFORM pg_temp.ver('5l correção já não pendente', '<null>',
    (pg_temp.item(pg_temp.j(v_n, 'SELECT public.bmg_ler_por_validar(NULL, ''correcao'')::text'), r3))::text);

  -- ---------------------------------------------------------------- 6. pedir correção (revisão) repõe datas
  UPDATE public.bmg_equipamentos SET proxima_revisao = v_hoje, ultima_revisao = v_hoje - 90 WHERE id = e1;
  UPDATE public.bmg_manutencao_registos SET dia = v_hoje - 1, registado_em = now() - interval '1 day' WHERE id = rm;   -- liberta o dia (o rm já foi validado)
  rm2 := (pg_temp.j(v_tm, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L)::text', e1)) ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('6a próxima avançou', (v_hoje + 91)::text, (SELECT proxima_revisao::text FROM public.bmg_equipamentos WHERE id = e1));
  PERFORM pg_temp.ver('6b pedir correção da revisão', 'OK|%"repostas": true%',
    pg_temp.como(v_n, format('SELECT public.bmg_pedir_correcao(''revisao'', %L, ''Sem fotografia do quadro'')::text', rm2)));
  PERFORM pg_temp.ver('6c datas de antes', (v_hoje - 90) || '|' || v_hoje, (SELECT ultima_revisao || '|' || proxima_revisao FROM public.bmg_equipamentos WHERE id = e1));
  t := pg_temp.tarefa(pg_temp.j(v_tm, 'SELECT public.bmg_ler_meu_dia()::text'), 'revisao', e1);
  PERFORM pg_temp.ver('6d revisão volta como corrigir', 'corrigir|Sem fotografia do quadro', (t ->> 'estado') || '|' || (t ->> 'motivo_correcao'));
  PERFORM pg_temp.ver('6e ficha: ultimo_registo do equipamento em correção', 'OK|correcao',
    pg_temp.como(v_u, format('SELECT q -> ''ultimo_registo'' ->> ''validacao'' FROM jsonb_array_elements(public.bmg_ler_edificio(%L) -> ''equipamentos'') q WHERE q ->> ''id'' = %L', v_ed24, e1)));
  PERFORM pg_temp.ver('6f histórico do equipamento', 'OK|true',
    pg_temp.como(v_n, format('SELECT (jsonb_array_length(public.bmg_ler_historico_registos(''equipamento'', %L)) >= 2)::text', e1)));

  -- ---------------------------------------------------------------- 7. ocorrências e Portal
  v_oc := (substr(pg_temp.como(v_u, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text',
              jsonb_build_object('organization_id', o_24, 'edificio_id', v_ed24, 'titulo', 'Teste validação', 'tipo', 'pedido',
                                 'responsavel_pessoa_id', p_tm))), 4))::uuid;
  v_oc2 := (substr(pg_temp.como(v_u, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text',
              jsonb_build_object('organization_id', o_24, 'edificio_id', v_ed24, 'titulo', 'Teste correção', 'tipo', 'pedido',
                                 'responsavel_pessoa_id', p_tm))), 4))::uuid;
  PERFORM pg_temp.ver('7a criadas sem validacao', '<null>', (SELECT coalesce(max(validacao), '<null>') FROM public.bmg_ocorrencias WHERE id IN (v_oc, v_oc2)));
  PERFORM pg_temp.como(v_tm, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc));
  PERFORM pg_temp.ver('7b técnico resolve', 'OK|', pg_temp.como(v_tm, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''resolvida'', ''Reparado'')::text', v_oc)));
  PERFORM pg_temp.ver('7c resolvida + por_validar', 'resolvida|por_validar', (SELECT estado || '|' || validacao FROM public.bmg_ocorrencias WHERE id = v_oc));
  PERFORM pg_temp.ver('7d Portal: em_verificacao, sem resolvida_em', 'OK|em_verificacao|Em verificação|',
    pg_temp.como(v_u, format('SELECT (o ->> ''estado'') || ''|'' || (o ->> ''estado_cliente'') || ''|'' || coalesce(o ->> ''resolvida_em'', '''')
                                FROM jsonb_array_elements(public.bmg_portal_ler(%L) -> ''ocorrencias'') o WHERE o ->> ''id'' = %L', v_ed24, v_oc)));
  PERFORM pg_temp.ver('7e leitura interna traz validacao', 'OK|por_validar',
    pg_temp.como(v_u, format('SELECT public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''validacao''', v_oc)));
  f := pg_temp.j(v_n, 'SELECT public.bmg_ler_por_validar()::text');
  PERFORM pg_temp.ver('7f ocorrência na fila com a nota da conclusão', 'ocorrencia|Reparado', (pg_temp.item(f, v_oc) ->> 'tipo') || '|' || (pg_temp.item(f, v_oc) ->> 'nota'));
  PERFORM pg_temp.ver('7g validar ocorrência', 'OK|%validada%', pg_temp.como(v_n, format('SELECT public.bmg_validar_tarefa(''ocorrencia'', %L)::text', v_oc)));
  PERFORM pg_temp.ver('7h Portal: resolvida depois de validada', 'OK|resolvida|Resolvida',
    pg_temp.como(v_u, format('SELECT (o ->> ''estado'') || ''|'' || (o ->> ''estado_cliente'')
                                FROM jsonb_array_elements(public.bmg_portal_ler(%L) -> ''ocorrencias'') o WHERE o ->> ''id'' = %L', v_ed24, v_oc)));
  -- correção de ocorrência
  PERFORM pg_temp.como(v_tm, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''resolvida'')::text', v_oc2));
  PERFORM pg_temp.ver('7i pedir correção da ocorrência', 'OK|%correcao%',
    pg_temp.como(v_n, format('SELECT public.bmg_pedir_correcao(''ocorrencia'', %L, ''A porta continua a ranger'')::text', v_oc2)));
  PERFORM pg_temp.ver('7j volta a em_curso com correcao', 'em_curso|correcao|<null>',
    (SELECT estado || '|' || validacao || '|' || coalesce(resolvida_em::text, '<null>') FROM public.bmg_ocorrencias WHERE id = v_oc2));
  PERFORM pg_temp.ver('7k Portal: continua em verificação', 'OK|em_verificacao',
    pg_temp.como(v_u, format('SELECT o ->> ''estado'' FROM jsonb_array_elements(public.bmg_portal_ler(%L) -> ''ocorrencias'') o WHERE o ->> ''id'' = %L', v_ed24, v_oc2)));
  t := pg_temp.tarefa(pg_temp.j(v_tm, 'SELECT public.bmg_ler_meu_dia()::text'), 'ocorrencia', v_oc2);
  PERFORM pg_temp.ver('7l dia do técnico: ocorrência a corrigir com motivo', 'corrigir|A porta continua a ranger', (t ->> 'estado') || '|' || (t ->> 'motivo_correcao'));
  PERFORM pg_temp.ver('7m evento com o motivo', '1',
    (SELECT count(*)::text FROM public.bmg_ocorrencia_eventos WHERE ocorrencia_id = v_oc2 AND tipo = 'estado' AND texto LIKE '%A porta continua a ranger%'));
  PERFORM pg_temp.como(v_tm, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''resolvida'', ''Oleada'')::text', v_oc2));
  PERFORM pg_temp.ver('7n resolvida de novo → por_validar', 'resolvida|por_validar', (SELECT estado || '|' || validacao FROM public.bmg_ocorrencias WHERE id = v_oc2));
  -- reabrir pela gestão limpa a validação
  PERFORM pg_temp.como(v_n, format('SELECT public.bmg_validar_tarefa(''ocorrencia'', %L)::text', v_oc2));
  w := pg_temp.como(v_u, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''aberta'')::text', v_oc2));
  PERFORM pg_temp.ver('7o gestão reabre: validacao NULL', 'OK||aberta|<null>',
    w || '|' || (SELECT estado || '|' || coalesce(validacao, '<null>') FROM public.bmg_ocorrencias WHERE id = v_oc2));

  -- ---------------------------------------------------------------- 8. o próprio / auto-validação
  r4 := (pg_temp.j(v_n, format('SELECT public.bmg_limpeza_feita(%L)::text', l4)) ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('8a responsável regista o próprio trabalho: por_validar', 'por_validar|' || p_fat,
    (SELECT validacao || '|' || pessoa_id FROM public.bmg_limpeza_registos WHERE id = r4));
  PERFORM pg_temp.ver('8b não valida o próprio → BMG160', 'ERRO|BMG160%', pg_temp.como(v_n, format('SELECT public.bmg_validar_tarefa(''limpeza'', %L)::text', r4)));
  PERFORM pg_temp.ver('8c nem pede correção do próprio → BMG160', 'ERRO|BMG160%',
    pg_temp.como(v_n, format('SELECT public.bmg_pedir_correcao(''limpeza'', %L, ''x'')::text', r4)));
  PERFORM pg_temp.ver('8d na fila com pode_validar=false', 'false', pg_temp.item(pg_temp.j(v_n, 'SELECT public.bmg_ler_por_validar()::text'), r4) ->> 'pode_validar');
  r5 := (pg_temp.j(v_n, format('SELECT public.bmg_limpeza_feita(%L, NULL, %L)::text', l5, p_rosa)) ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('8e responsável regista o trabalho de outra pessoa: validada automaticamente', 'validada|true',
    (SELECT validacao || '|' || (validado_por = v_n)::text FROM public.bmg_limpeza_registos WHERE id = r5));
  PERFORM pg_temp.ver('8f sem aviso para a auto-validada', '0', (SELECT count(*)::text FROM public.notifications WHERE entity_id = r5));

  -- ---------------------------------------------------------------- 9. fotografias e histórico para quem só valida
  PERFORM pg_temp.papel(o_clean, NULL);
  PERFORM pg_temp.papel(o_24, NULL);
  DELETE FROM public.pessoas_contas WHERE anew_user_id = v_na AND pessoa_id = p_fat;
  PERFORM pg_temp.papel(o_gest, 'comercial_bmg');          -- comercial: sem limpeza.ver
  PERFORM pg_temp.ver('9a sem validar: não lê a fotografia', 'OK|0',
    pg_temp.como(v_n, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''bmg-fotos'' AND name = %L', v_foto)));
  PERFORM pg_temp.ver('9b sem validar: histórico → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_ler_historico_registos(''limpeza'', %L)::text', l1)));
  INSERT INTO public.anew_role_permissions (role_id, permission_code)
  SELECT r.id, 'bmg.tarefas.validar' FROM public.anew_roles r WHERE r.organization_id = o_gest AND r.code = 'comercial_bmg';
  PERFORM pg_temp.ver('9c com validar na dona: lê a fotografia', 'OK|1',
    pg_temp.como(v_n, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''bmg-fotos'' AND name = %L', v_foto)));
  PERFORM pg_temp.ver('9d com validar na dona: histórico com validação', 'OK|validada',
    pg_temp.como(v_n, format('SELECT public.bmg_ler_historico_registos(''limpeza'', %L) -> 0 ->> ''validacao''', l1)));
  PERFORM pg_temp.ver('9e com validar na dona: vê a fila da BMClean', 'true',
    (pg_temp.item(pg_temp.j(v_n, 'SELECT public.bmg_ler_por_validar()::text'), r3b) IS NOT NULL)::text);
  PERFORM pg_temp.ver('9f técnico: histórico → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_tl, format('SELECT public.bmg_ler_historico_registos(''limpeza'', %L)::text', l1)));
  PERFORM pg_temp.papel(o_gest, NULL);

  -- ---------------------------------------------------------------- 10. ficha da limpeza e 48 h
  PERFORM pg_temp.ver('10a ficha limpeza: ultimo_registo por_validar', 'OK|por_validar',
    pg_temp.como(v_u, format('SELECT t -> ''ultimo_registo'' ->> ''validacao'' FROM jsonb_array_elements(public.bmg_ler_limpeza(%L) -> ''tarefas'') t WHERE t ->> ''id'' = %L', v_ed, l3)));
  PERFORM pg_temp.ver('10b ficha limpeza: registos recentes com validacao', 'OK|true',
    pg_temp.como(v_u, format('SELECT bool_and(x ? ''validacao'')::text FROM jsonb_array_elements(public.bmg_ler_limpeza(%L) -> ''registos_recentes'') x', v_ed)));
  UPDATE public.bmg_limpeza_registos SET registado_em = now() - interval '50 hours' WHERE id = r3b;
  PERFORM pg_temp.ver('10c alerta das 48 h', 'true', (public.bmg_val_avisar_atrasos() >= 1)::text);
  PERFORM pg_temp.ver('10d aviso 48 h criado (high)', 'true',
    (SELECT (count(*) >= 1 AND bool_and(priority = 'high'))::text FROM public.notifications WHERE type = 'bmg_validar_48h' AND entity_id = r3b AND NOT is_resolved));
  PERFORM pg_temp.ver('10e segunda passagem não repete', '0', public.bmg_val_avisar_atrasos()::text);
  PERFORM pg_temp.ver('10f job pg_cron', '1', (SELECT count(*)::text FROM cron.job WHERE jobname = 'bmg-validacao-48h'));

  -- ---------------------------------------------------------------- 11. regressão U
  PERFORM pg_temp.ver('11a U: ler_ocorrencias continua', 'OK|%', pg_temp.como(v_u, format('SELECT (public.bmg_ler_ocorrencias(%L) ->> ''total'')', o_24)));
  PERFORM pg_temp.ver('11b U: ler_agenda continua', 'OK|false', pg_temp.como(v_u, 'SELECT (public.bmg_ler_agenda(NULL, NULL) ->> ''so_proprio'')'));
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
