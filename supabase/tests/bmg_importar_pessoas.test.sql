-- ============================================================================================================================
-- Teste: «CRM → Pessoas» das empresas BMG, fatia D — migração 20270169300000 (bmg_importar_pessoas: simulação e gravação).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr (com a migração já aplicada):
--   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Cria pessoas [demo] «Imp …» na BMGest e um edifício [TESTE] com o nome normalizado
-- igual a «Edifício Roma 80» («Edificio Roma 80», sem acento: o único por lower(btrim(nome)) deixa) para o caso ambíguo; usa «Edifício Castilho 39» (BMGest, BMClean faz a limpeza).
-- U = super_admin (todas as bmg.*); T = tbento@bmg-services.pt (bmg.edificios.editar, SEM bmg.comercial.editar);
-- N = compras@bmlar.pt (sem bmg.*).
-- Resultado (último SELECT): json { falhas, ok, ms_1000, linhas: [caso | esperado | obtido | resultado] }.
-- ============================================================================================================================
BEGIN;

CREATE TEMP TABLE r (n serial, caso text, esperado text, obtido text, resultado text) ON COMMIT DROP;
CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text) ON COMMIT DROP;

-- como(utilizador, sql): corre como authenticated; erro → 'ERRO|<mensagem>'
CREATE FUNCTION pg_temp.como(p_auth uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v text; d text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE p_sql INTO v;
    EXECUTE 'RESET ROLE';
    RETURN 'OK|' || coalesce(v, '');
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS d = PG_EXCEPTION_DETAIL;
    RETURN 'ERRO|' || SQLERRM || coalesce('#' || nullif(d, ''), '');
  END;
END;
$f$;

CREATE FUNCTION pg_temp.ver(p_caso text, p_esperado text, p_obtido text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO r (caso, esperado, obtido, resultado)
  VALUES (p_caso, p_esperado, left(coalesce(p_obtido, '<null>'), 400), CASE WHEN coalesce(p_obtido, '<null>') LIKE p_esperado THEN 'ok' ELSE 'FALHA' END);
$f$;

CREATE FUNCTION pg_temp.j(p text) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT CASE WHEN p LIKE 'OK|%' THEN substr(p, 4)::jsonb END
$f$;

-- importar(u, org, linhas, simular) → texto da chamada
CREATE FUNCTION pg_temp.imp(p_auth uuid, p_org uuid, p_linhas jsonb, p_sim boolean) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.como(p_auth, format('SELECT public.bmg_importar_pessoas(%L, %L::jsonb, %L)::text', p_org, p_linhas, p_sim))
$f$;

-- a linha n do resultado
CREATE FUNCTION pg_temp.ln(d jsonb, n integer) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT x FROM jsonb_array_elements(d -> 'linhas') x WHERE (x ->> 'linha')::integer = n
$f$;

INSERT INTO ctx VALUES
  ('U',      '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),
  ('T',      '83b25d86-0926-4052-b043-bde99e27d277'),
  ('N',      '3cd5ee04-4148-4fcd-96e5-91bddd317416'),
  ('BMGEST', 'bf3843c5-0dd3-4838-8ef9-7d4548ceec9c'),
  ('BMCLEAN','d6e58e5c-dcc8-4915-b674-ac5aaa384016'),
  ('CASTILHO','705046bf-f3ae-403a-82fe-254036305eb7'),
  ('ROMA',   'ee97145f-6a52-4a9b-91a0-908b050b28d0');

SELECT set_config('bmg.contactos_estrito', 'on', true);

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_t uuid := (SELECT v::uuid FROM ctx WHERE k = 'T');
  v_n uuid := (SELECT v::uuid FROM ctx WHERE k = 'N');
  o_g uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMGEST');
  o_c uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMCLEAN');
  e_c uuid := (SELECT v::uuid FROM ctx WHERE k = 'CASTILHO');
  e_r uuid := (SELECT v::uuid FROM ctx WHERE k = 'ROMA');
  p_e uuid; p_t uuid; p_n uuid;
  v_staff_email text;
  v_linhas jsonb;
  w text;
  ds jsonb;   -- simulação
  dr jsonb;   -- gravação
  lx jsonb;  -- uma linha do resultado
  v_c0 bigint; v_l0 bigint;
  v_id1 uuid;
  t0 timestamptz;
BEGIN
  -- ======================================================================================== 0. preparação
  INSERT INTO public.bmg_contactos (organization_id, nome, email, cargo, notas, origem, demo)
  VALUES (o_g, 'Imp Existente Email', 'imp.existente@exemplo.pt', 'Gestora', 'Nota antiga', 'manual', true) RETURNING id INTO p_e;
  INSERT INTO public.bmg_contactos (organization_id, nome, telefone, origem, demo)
  VALUES (o_g, 'Imp Existente Tel', '+351 931 777 001', 'manual', true) RETURNING id INTO p_t;
  INSERT INTO public.bmg_contactos (organization_id, nome, entidade, origem, demo)
  VALUES (o_g, 'Imp Só Nome', 'Condomínio Imp Teste', 'manual', true) RETURNING id INTO p_n;
  INSERT INTO public.bmg_edificios (organization_id, nome, morada, demo) VALUES (o_g, 'Edificio Roma 80', 'Rua de Teste 1', true);
  SELECT lower(btrim(u.email)) INTO v_staff_email FROM public.anew_users u WHERE u.auth_user_id = v_t;
  PERFORM pg_temp.ver('0a preparação: 3 pessoas, edifício ambíguo, email do colaborador', 'true',
    (p_e IS NOT NULL AND p_t IS NOT NULL AND p_n IS NOT NULL AND v_staff_email IS NOT NULL
     AND (SELECT nome FROM public.bmg_edificios WHERE id = e_c) = 'Edifício Castilho 39')::text);
  PERFORM pg_temp.ver('0b BMG176 só em bmg_importar_pessoas', '0',
    (SELECT count(*) FROM pg_proc WHERE prosrc ~ 'BMG176' AND proname <> 'bmg_importar_pessoas')::text);

  v_linhas := jsonb_build_array(
    jsonb_build_object('nome', 'Carla Importada', 'email', ' Carla.Importada@Exemplo.PT ', 'telefone', '913 111 222', 'entidade', 'Condomínio Castilho',
                       'cargo', 'Administradora', 'notas', 'Do ficheiro', 'edificio', 'edificio  CASTILHO 39', 'papel', 'Administrador'), -- 1 criar + ligação
    jsonb_build_object('nome', 'Carla I.', 'email', 'carla.importada@exemplo.pt'),                                 -- 2 repetida da 1 (email)
    jsonb_build_object('nome', 'Outro Nome', 'email', 'IMP.EXISTENTE@exemplo.pt', 'telefone', '914 000 333',
                       'cargo', 'Diretora', 'notas', 'Nova nota'),                                                 -- 3 juntar p_e (email)
    jsonb_build_object('nome', 'Imp Existente Tel', 'telefone', '00351931777001', 'entidade', 'Empresa X'),       -- 4 juntar p_t (telefone)
    jsonb_build_object('nome', 'imp so nome', 'entidade', 'condominio imp teste', 'cargo', 'Porteiro'),           -- 5 juntar p_n (nome+entidade)
    jsonb_build_object('nome', 'Cliente Qualquer', 'email', v_staff_email),                                        -- 6 colaborador
    jsonb_build_object('nome', '   ', 'email', 'x.imp@exemplo.pt'),                                                -- 7 nome vazio
    jsonb_build_object('nome', 'Email Mau', 'email', 'sem-arroba'),                                                -- 8 email inválido
    jsonb_build_object('nome', 'Papel Mau', 'papel', 'chefe'),                                                     -- 9 papel inválido
    jsonb_build_object('nome', 'Dário Sem Edifício', 'email', 'dario.imp@exemplo.pt', 'edificio', 'Edifício Que Não Existe'), -- 10 criar + aviso
    '{}'::jsonb,                                                                                                   -- 11 vazia
    to_jsonb('texto solto'::text),                                                                                 -- 12 não é objeto
    jsonb_build_object('nome', 'Ambíguo Imp', 'email', 'ambiguo.imp@exemplo.pt', 'edificio', 'edificio roma 80'), -- 13 ambíguo
    jsonb_build_object('nome', 'Exato Imp', 'email', 'exato.imp@exemplo.pt', 'edificio', 'Edifício Roma 80', 'papel', 'gestor'), -- 14 criar (nome exato)
    jsonb_build_object('nome', 'Papel Sem Ed', 'email', 'papel.sem.ed@exemplo.pt', 'papel', 'decisor'),          -- 15 criar + aviso papel
    jsonb_build_object('nome', 'Fernanda Nova', 'telefone', '+351913111222'));                                     -- 16 repetida da 1 (telefone)

  -- ======================================================================================== 1. permissões e forma
  PERFORM pg_temp.ver('1a N sem bmg.* → BMG002', 'ERRO|BMG002%', pg_temp.imp(v_n, o_g, v_linhas, true));
  PERFORM pg_temp.ver('1b sem sessão → BMG001', 'ERRO|BMG001%', pg_temp.imp(NULL, o_g, v_linhas, true));
  PERFORM pg_temp.ver('1c p_linhas objeto → BMG005', 'ERRO|BMG005: p_linhas%', pg_temp.imp(v_u, o_g, '{"nome":"x"}'::jsonb, true));
  PERFORM pg_temp.ver('1d 1001 linhas → BMG005', 'ERRO|BMG005: no máximo 1000%',
    pg_temp.imp(v_u, o_g, (SELECT jsonb_agg(jsonb_build_object('nome', 'X' || g)) FROM generate_series(1, 1001) g), true));
  PERFORM pg_temp.ver('1e lista vazia → total 0', '0|0|true',
    (SELECT (d ->> 'total') || '|' || jsonb_array_length(d -> 'linhas') || '|' || (d ->> 'simulado')
       FROM (SELECT pg_temp.j(pg_temp.imp(v_u, o_g, '[]'::jsonb, NULL)) d) z));

  -- ======================================================================================== 2. simulação
  v_c0 := (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g);
  v_l0 := (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE organization_id = o_g);
  w := pg_temp.imp(v_u, o_g, v_linhas, true);
  ds := pg_temp.j(w);
  PERFORM pg_temp.ver('2a simulação: simulado|total|criar|juntar|ignorar|erros|avisos', 'true|16|4|3|4|5|3',
    coalesce((ds ->> 'simulado') || '|' || (ds ->> 'total') || '|' || (ds ->> 'criar') || '|' || (ds ->> 'juntar') || '|' || (ds ->> 'ignorar')
             || '|' || (ds ->> 'erros') || '|' || (ds ->> 'avisos'), w));
  PERFORM pg_temp.ver('2b ações por linha', 'criar,ignorar,juntar,juntar,juntar,ignorar,erro,erro,erro,criar,ignorar,erro,erro,criar,criar,ignorar',
    (SELECT string_agg(x ->> 'acao', ',' ORDER BY (x ->> 'linha')::integer) FROM jsonb_array_elements(ds -> 'linhas') x));
  PERFORM pg_temp.ver('2c simulação não grava nada (pessoas, ligações, campos)', '0|0|<sem>|Gestora',
    ((SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g) - v_c0) || '|'
    || ((SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE organization_id = o_g) - v_l0) || '|'
    || (SELECT coalesce(telefone, '<sem>') || '|' || cargo FROM public.bmg_contactos WHERE id = p_e));
  PERFORM pg_temp.ver('2d linha 1: sem contacto_id (nova), edifício Castilho', '<null>|' || e_c,
    coalesce(pg_temp.ln(ds, 1) ->> 'contacto_id', '<null>') || '|' || coalesce(pg_temp.ln(ds, 1) ->> 'edificio_id', '<null>'));
  PERFORM pg_temp.ver('2e linha 3: junta a p_e (id) e avisa nome/cargo/notas mantidos', p_e || '|%nome, cargo, notas%',
    (pg_temp.ln(ds, 3) ->> 'contacto_id') || '|' || coalesce(pg_temp.ln(ds, 3) ->> 'aviso', '<sem aviso>'));
  PERFORM pg_temp.ver('2f linhas 4 e 5 juntam a p_t e p_n', p_t || '|' || p_n,
    (pg_temp.ln(ds, 4) ->> 'contacto_id') || '|' || (pg_temp.ln(ds, 5) ->> 'contacto_id'));
  PERFORM pg_temp.ver('2g motivos: 2 repetida, 6 colaborador, 11 vazia, 16 repetida',
    'BMG176: repetida da linha 1%|BMG170%email%|Linha vazia.|BMG176: repetida da linha 1%',
    (pg_temp.ln(ds, 2) ->> 'motivo') || '|' || (pg_temp.ln(ds, 6) ->> 'motivo') || '|' || (pg_temp.ln(ds, 11) ->> 'motivo') || '|'
    || (pg_temp.ln(ds, 16) ->> 'motivo'));
  PERFORM pg_temp.ver('2h erros: 7 nome, 8 email, 9 papel, 12 objeto, 13 ambíguo',
    'BMG005: nome%|BMG005: email inválido%|BMG005: papel inválido%|BMG005: a linha não é um objeto%|BMG005: há 2 edifícios%',
    (pg_temp.ln(ds, 7) ->> 'motivo') || '|' || (pg_temp.ln(ds, 8) ->> 'motivo') || '|' || (pg_temp.ln(ds, 9) ->> 'motivo') || '|'
    || (pg_temp.ln(ds, 12) ->> 'motivo') || '|' || (pg_temp.ln(ds, 13) ->> 'motivo'));
  PERFORM pg_temp.ver('2i avisos: 10 edifício não encontrado (sem edificio_id), 15 papel sem edifício',
    '%não encontrado%|<null>|Papel sem edifício%',
    (pg_temp.ln(ds, 10) ->> 'aviso') || '|' || coalesce(pg_temp.ln(ds, 10) ->> 'edificio_id', '<null>') || '|' || (pg_temp.ln(ds, 15) ->> 'aviso'));
  PERFORM pg_temp.ver('2j linha 14: nome exato escolhe o edifício original', e_r::text, pg_temp.ln(ds, 14) ->> 'edificio_id');
  PERFORM pg_temp.ver('2k linhas sem chaves nulas (strip)', '0',
    (SELECT count(*) FROM jsonb_array_elements(ds -> 'linhas') x, jsonb_each(x) e WHERE jsonb_typeof(e.value) = 'null')::text);

  -- ======================================================================================== 3. gravação
  w := pg_temp.imp(v_u, o_g, v_linhas, false);
  dr := pg_temp.j(w);
  PERFORM pg_temp.ver('3a gravação: simulado=false e as mesmas ações da simulação', 'false|true',
    coalesce((dr ->> 'simulado') || '|' ||
      ((SELECT string_agg(x ->> 'acao', ',' ORDER BY (x ->> 'linha')::integer) FROM jsonb_array_elements(dr -> 'linhas') x)
       = (SELECT string_agg(x ->> 'acao', ',' ORDER BY (x ->> 'linha')::integer) FROM jsonb_array_elements(ds -> 'linhas') x))::text, w));
  PERFORM pg_temp.ver('3b +4 pessoas na empresa, todas com contacto_id nas criar', '4|4',
    ((SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g) - v_c0) || '|'
    || (SELECT count(*) FROM jsonb_array_elements(dr -> 'linhas') x WHERE x ->> 'acao' = 'criar' AND x ? 'contacto_id'));
  v_id1 := (pg_temp.ln(dr, 1) ->> 'contacto_id')::uuid;
  PERFORM pg_temp.ver('3c linha 1 gravada normalizada, origem importacao, notas', 'Carla Importada|carla.importada@exemplo.pt|913111222|importacao|Do ficheiro|Administradora',
    (SELECT nome || '|' || email || '|' || telefone_norm || '|' || origem || '|' || notas || '|' || cargo FROM public.bmg_contactos WHERE id = v_id1));
  PERFORM pg_temp.ver('3d linha 1 ligada (manual) ao Castilho como administrador', 'administrador|manual',
    (SELECT papel || '|' || coalesce(origem_campo, 'manual') FROM public.bmg_contacto_ligacoes WHERE contacto_id = v_id1 AND edificio_id = e_c));
  PERFORM pg_temp.ver('3e junção só preenche vazios (p_e: telefone novo; nome, cargo e notas mantidos)', 'Imp Existente Email|914 000 333|Gestora|Nota antiga|manual',
    (SELECT nome || '|' || telefone || '|' || cargo || '|' || notas || '|' || origem FROM public.bmg_contactos WHERE id = p_e));
  PERFORM pg_temp.ver('3f p_t ganha entidade, p_n ganha cargo', 'Empresa X|Porteiro',
    (SELECT entidade FROM public.bmg_contactos WHERE id = p_t) || '|' || (SELECT cargo FROM public.bmg_contactos WHERE id = p_n));
  PERFORM pg_temp.ver('3g linha 14 ligada ao Roma 80 original como gestor; 10 e 15 sem ligações', 'gestor|0',
    (SELECT papel FROM public.bmg_contacto_ligacoes WHERE contacto_id = (pg_temp.ln(dr, 14) ->> 'contacto_id')::uuid AND edificio_id = e_r) || '|'
    || (SELECT count(*) FROM public.bmg_contacto_ligacoes
         WHERE contacto_id IN ((pg_temp.ln(dr, 10) ->> 'contacto_id')::uuid, (pg_temp.ln(dr, 15) ->> 'contacto_id')::uuid)));
  PERFORM pg_temp.ver('3h repetidas não gravaram (Fernanda/Carla I. não existem; email da 1 não mudou)', '0',
    (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND nome IN ('Carla I.', 'Fernanda Nova'))::text);
  PERFORM pg_temp.ver('3i linhas de erro e colaborador não gravaram', '0',
    (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g
       AND (email IN ('x.imp@exemplo.pt', 'ambiguo.imp@exemplo.pt', v_staff_email) OR nome IN ('Email Mau', 'Papel Mau')))::text);

  -- reimportar: tudo junta; a ligação manual existente não muda de papel
  w := pg_temp.imp(v_u, o_g, jsonb_build_array(jsonb_build_object('nome', 'Carla Importada', 'email', 'carla.importada@exemplo.pt',
                                                                   'edificio', 'Edifício Castilho 39', 'papel', 'decisor')), false);
  lx := pg_temp.ln(pg_temp.j(w), 1);
  PERFORM pg_temp.ver('3j reimportar: juntar, papel da ligação mantido (administrador) com aviso', 'juntar|' || v_id1 || '|administrador|%como administrador%',
    coalesce((lx ->> 'acao') || '|' || (lx ->> 'contacto_id') || '|'
      || (SELECT papel FROM public.bmg_contacto_ligacoes WHERE contacto_id = v_id1 AND edificio_id = e_c AND origem_campo IS NULL) || '|'
      || coalesce(lx ->> 'aviso', '<sem>'), w));

  -- ======================================================================================== 4. empresas e permissões por linha
  lx := pg_temp.ln(pg_temp.j(pg_temp.imp(v_u, o_c, jsonb_build_array(jsonb_build_object('nome', 'Limpeza Imp', 'email', 'limpeza.imp@exemplo.pt',
                                                                                         'edificio', 'Edifício Castilho 39')), true)), 1);
  PERFORM pg_temp.ver('4a BMClean: edifício da carteira com outra dona → erro BMG174 na linha', 'erro|BMG174%' ,
    coalesce((lx ->> 'acao') || '|' || (lx ->> 'motivo'), '<null>'));
  w := pg_temp.imp(v_t, o_g, jsonb_build_array(jsonb_build_object('nome', 'Pessoa do T', 'email', 'pessoa.t.imp@exemplo.pt',
                                                                   'edificio', 'Edifício Castilho 39', 'papel', 'condomino')), true);
  PERFORM pg_temp.ver('4b T (só edificios.editar) importa e liga', 'criar|' || e_c, coalesce((pg_temp.ln(pg_temp.j(w), 1) ->> 'acao') || '|' || (pg_temp.ln(pg_temp.j(w), 1) ->> 'edificio_id'), w));

  -- ======================================================================================== 5. desempenho (1000 linhas, simulação)
  t0 := clock_timestamp();
  w := pg_temp.imp(v_u, o_g, (SELECT jsonb_agg(CASE WHEN g % 2 = 0
                                                    THEN jsonb_build_object('nome', 'Perf Imp ' || g, 'email', 'perf.imp.' || g || '@exemplo.pt', 'edificio', 'Edifício Castilho 39')
                                                    ELSE jsonb_build_object('nome', 'Perf Imp ' || g, 'telefone', '96' || lpad(g::text, 7, '0'), 'entidade', 'Perf') END)
                                FROM generate_series(1, 1000) g), true);
  INSERT INTO ctx VALUES ('ms', round(extract(epoch FROM clock_timestamp() - t0) * 1000)::text);
  PERFORM pg_temp.ver('5a 1000 linhas simuladas: 1000 criar, < 8 s (statement_timeout de authenticated)', '1000|true',
    coalesce((pg_temp.j(w) ->> 'criar') || '|' || ((SELECT v::numeric FROM ctx WHERE k = 'ms') < 8000)::text, w));

  -- ======================================================================================== 6. privilégios
  PERFORM pg_temp.ver('6a anon sem EXECUTE, authenticated com, SECURITY DEFINER', 'false|true|true',
    has_function_privilege('anon', 'public.bmg_importar_pessoas(uuid, jsonb, boolean)', 'EXECUTE')::text || '|'
    || has_function_privilege('authenticated', 'public.bmg_importar_pessoas(uuid, jsonb, boolean)', 'EXECUTE')::text || '|'
    || (SELECT prosecdef FROM pg_proc WHERE oid = 'public.bmg_importar_pessoas(uuid, jsonb, boolean)'::regprocedure)::text);

  -- ======================================================================================== 7. sem permissão no edifício (por último: mexe no papel de T)
  BEGIN
    DELETE FROM public.anew_role_permissions rp
     USING public.anew_memberships m, public.anew_users u
     WHERE rp.role_id = m.role_id AND m.user_id = u.id AND u.auth_user_id = v_t AND m.organization_id = o_g
       AND rp.permission_code = 'bmg.edificios.editar';
    INSERT INTO public.anew_role_permissions (role_id, permission_code)
    SELECT DISTINCT m.role_id, 'bmg.comercial.editar' FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id
     WHERE u.auth_user_id = v_t AND m.organization_id = o_g
       AND NOT EXISTS (SELECT 1 FROM public.anew_role_permissions z WHERE z.role_id = m.role_id AND z.permission_code = 'bmg.comercial.editar');
    w := pg_temp.imp(v_t, o_g, jsonb_build_array(
           jsonb_build_object('nome', 'Sem Perm Ed', 'email', 'sem.perm.ed@exemplo.pt', 'edificio', 'Edifício Castilho 39'),
           jsonb_build_object('nome', 'Sem Edifício Ok', 'email', 'sem.ed.ok@exemplo.pt')), false);
    PERFORM pg_temp.ver('7a T só com comercial.editar: linha com edifício → erro BMG002, a outra grava', 'erro|BMG002%|criar|0',
      coalesce((pg_temp.ln(pg_temp.j(w), 1) ->> 'acao') || '|' || (pg_temp.ln(pg_temp.j(w), 1) ->> 'motivo') || '|'
               || (pg_temp.ln(pg_temp.j(w), 2) ->> 'acao') || '|'
               || (SELECT count(*) FROM public.bmg_contactos WHERE email = 'sem.perm.ed@exemplo.pt' AND deleted_at IS NULL), w));
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.ver('7a (não foi possível mudar o papel de T)', 'saltado', 'saltado: ' || SQLERRM);
  END;
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'ms_1000', (SELECT v FROM ctx WHERE k = 'ms'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
