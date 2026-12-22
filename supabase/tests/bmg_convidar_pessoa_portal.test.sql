-- ============================================================================================================================
-- Teste: «CRM → Pessoas» das empresas BMG, fatia E — migração 20270169400000 (bmg_convidar_pessoa_portal: o portal usa a mesma
-- pessoa) + o comportamento atual do gatilho do portal (secção 0: mesmo email / mesmo telefone / email diferente).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr (com a migração já aplicada):
--   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Só SQL: não chama a Edge Function bmg-portal (nenhum email, conta ou SMS).
-- Cria pessoas/acessos [TESTE] com emails @exemplo.pt e usa um edifício da BMGest. A secção 9 desliga (dentro da transação) os
-- dois gatilhos do portal para provar a garantia final: segura o bloqueio das tabelas do portal até ao ROLLBACK (segundos).
-- U = super_admin (todas as bmg.*); T = tbento@bmg-services.pt (bmg.portal.gerir, sem bmg.comercial.editar); N = compras@bmlar.pt
-- (sem bmg.*).
-- Resultado (último SELECT): json { falhas, ok, linhas: [caso | esperado | obtido | resultado] }.
-- ============================================================================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE r (n serial, caso text, esperado text, obtido text, resultado text) ON COMMIT DROP;
CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text) ON COMMIT DROP;

-- como(utilizador, sql): corre como authenticated; erro → 'ERRO|<mensagem>' e, com DETAIL, '#<detail>' no fim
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
  VALUES (p_caso, p_esperado, left(coalesce(p_obtido, '<null>'), 300), CASE WHEN coalesce(p_obtido, '<null>') LIKE p_esperado THEN 'ok' ELSE 'FALHA' END);
$f$;

CREATE FUNCTION pg_temp.j(p text) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT CASE WHEN p LIKE 'OK|%' THEN substr(p, 4)::jsonb END
$f$;

-- criar uma pessoa manual como U (bmg_guardar_pessoa) e devolver o id
CREATE FUNCTION pg_temp.pessoa(p jsonb) RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como((SELECT v::uuid FROM ctx WHERE k = 'U'), format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text',
         p || jsonb_build_object('organization_id', (SELECT v FROM ctx WHERE k = 'BMGEST'))));
  IF w NOT LIKE 'OK|%' THEN RAISE EXCEPTION 'preparação: %', w; END IF;
  RETURN (substr(w, 4)::jsonb ->> 'id')::uuid;
END;
$f$;

-- chamar a RPC nova como u
CREATE FUNCTION pg_temp.convidar(p_auth uuid, p_contacto uuid, p jsonb) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.como(p_auth, format('SELECT public.bmg_convidar_pessoa_portal(%L, %L::jsonb)::text', p_contacto, p))
$f$;

INSERT INTO ctx VALUES
  ('U',      '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- super_admin (auth)
  ('T',      '83b25d86-0926-4052-b043-bde99e27d277'),   -- tbento@bmg-services.pt (auth): bmg.portal.gerir
  ('N',      '3cd5ee04-4148-4fcd-96e5-91bddd317416'),   -- compras@bmlar.pt (auth), sem bmg.*
  ('BMGEST', 'bf3843c5-0dd3-4838-8ef9-7d4548ceec9c'),
  ('BMCLEAN','d6e58e5c-dcc8-4915-b674-ac5aaa384016');

SELECT set_config('bmg.contactos_estrito', 'on', true);

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_t uuid := (SELECT v::uuid FROM ctx WHERE k = 'T');
  v_n uuid := (SELECT v::uuid FROM ctx WHERE k = 'N');
  o_g uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMGEST');
  o_c uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMCLEAN');
  v_ed uuid;      -- edifício da BMGest
  v_ed2 uuid;     -- outro edifício da BMGest
  v_edc uuid;     -- edifício de outra empresa (ou NULL)
  v_pa uuid; v_pb uuid; v_pc uuid;     -- secção 0
  v_p1 uuid; v_p2 uuid; v_p3 uuid; v_p4 uuid; v_p5 uuid; v_p6 uuid; v_p7 uuid; v_ps uuid;
  v_acc uuid; v_acc2 uuid;
  v_staff_email text;
  v_n0 bigint;
  w text;
  d jsonb;
BEGIN
  -- ======================================================================================== preparação
  SELECT e.id INTO v_ed FROM public.bmg_edificios e WHERE e.organization_id = o_g AND e.deleted_at IS NULL ORDER BY e.created_at, e.id LIMIT 1;
  SELECT e.id INTO v_ed2 FROM public.bmg_edificios e WHERE e.organization_id = o_g AND e.deleted_at IS NULL AND e.id <> v_ed ORDER BY e.created_at, e.id LIMIT 1;
  SELECT e.id INTO v_edc FROM public.bmg_edificios e WHERE e.organization_id <> o_g AND e.deleted_at IS NULL LIMIT 1;
  SELECT lower(btrim(u.email)) INTO v_staff_email FROM public.anew_users u WHERE u.auth_user_id = v_t;
  PERFORM pg_temp.ver('p0 preparação: dois edifícios da BMGest e email de colaborador', 'true',
    (v_ed IS NOT NULL AND v_ed2 IS NOT NULL AND v_staff_email IS NOT NULL)::text);

  -- ======================================================================================== 0. comportamento atual (portal → pessoa)
  -- 0a mesmo email: o acesso criado no Portal do cliente liga à pessoa manual existente
  v_pa := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Portal Mesmo Email', 'email', 'teste.portal.mesmo@exemplo.pt'));
  v_n0 := (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL);
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_portal_utilizador(%L::jsonb)::text', jsonb_build_object(
         'organization_id', o_g, 'nome', 'Teste Portal Mesmo Email', 'email', 'Teste.Portal.Mesmo@Exemplo.pt', 'edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('0a atual · mesmo email → liga à pessoa manual, sem pessoa nova', 'true|0|manual',
    ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = v_pa) = substr(w, 4)::uuid)::text || '|'
    || ((SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL) - v_n0) || '|'
    || (SELECT origem FROM public.bmg_contactos WHERE id = v_pa));
  -- 0b email diferente, mesmo telefone: liga à pessoa existente (pelo telefone)
  v_pb := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Portal Mesmo Tel', 'email', 'teste.portal.tel.a@exemplo.pt', 'telefone', '+351 913 555 701'));
  v_n0 := (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL);
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_portal_utilizador(%L::jsonb)::text', jsonb_build_object(
         'organization_id', o_g, 'nome', 'Teste Portal Mesmo Tel', 'email', 'teste.portal.tel.b@exemplo.pt', 'telefone', '913555701',
         'edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('0b atual · email diferente + mesmo telefone → liga pela via do telefone (email da pessoa fica)', 'true|0|teste.portal.tel.a@exemplo.pt',
    ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = v_pb) = substr(w, 4)::uuid)::text || '|'
    || ((SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL) - v_n0) || '|'
    || (SELECT email FROM public.bmg_contactos WHERE id = v_pb));
  -- 0c email diferente, sem telefone em comum: cria OUTRA pessoa (origem portal) — o duplicado que a fatia E evita
  v_pc := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Portal Duplicado', 'email', 'teste.portal.dup.a@exemplo.pt', 'entidade', 'Condomínio Dup'));
  v_n0 := (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL);
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_portal_utilizador(%L::jsonb)::text', jsonb_build_object(
         'organization_id', o_g, 'nome', 'Teste Portal Duplicado', 'email', 'teste.portal.dup.b@exemplo.pt', 'entidade', 'Condomínio Dup',
         'edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('0c atual · email diferente sem telefone comum → pessoa NOVA origem portal (duplicado)', '<null>|1|portal',
    coalesce((SELECT portal_utilizador_id::text FROM public.bmg_contactos WHERE id = v_pc), '<null>') || '|'
    || ((SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL) - v_n0) || '|'
    || (SELECT origem FROM public.bmg_contactos WHERE portal_utilizador_id = substr(w, 4)::uuid));

  -- ======================================================================================== 1. recusas
  v_p1 := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Convite Um', 'email', 'Teste.Convite.Um@Exemplo.PT', 'telefone', '+351 913 555 711',
                                            'entidade', 'Condomínio Convite', 'cargo', 'Administradora'));
  v_p2 := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Convite Sem Email', 'telefone', '913555712'));
  v_p3 := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Convite Sem Tel', 'email', 'teste.convite.semtel@exemplo.pt'));
  PERFORM pg_temp.ver('1a N sem permissões → BMG002', 'ERRO|BMG002%', pg_temp.convidar(v_n, v_p1, jsonb_build_object('edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('1b sem sessão → BMG001', 'ERRO|BMG001%', pg_temp.convidar(NULL, v_p1, jsonb_build_object('edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('1c pessoa inexistente → BMG004', 'ERRO|BMG004%', pg_temp.convidar(v_u, gen_random_uuid(), jsonb_build_object('edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('1d sem edifícios → BMG005', 'ERRO|BMG005: escolha pelo menos um edifício%', pg_temp.convidar(v_u, v_p1, '{}'::jsonb));
  PERFORM pg_temp.ver('1e lista vazia → BMG005', 'ERRO|BMG005: escolha pelo menos um edifício%', pg_temp.convidar(v_u, v_p1, jsonb_build_object('edificios', '[]'::jsonb)));
  PERFORM pg_temp.ver('1f chave de dados da pessoa (email) → BMG005', 'ERRO|BMG005: email não se envia aqui%',
    pg_temp.convidar(v_u, v_p1, jsonb_build_object('edificios', jsonb_build_array(v_ed), 'email', 'outro@exemplo.pt')));
  PERFORM pg_temp.ver('1g pessoa sem email → BMG005', 'ERRO|BMG005: A pessoa precisa de email%', pg_temp.convidar(v_u, v_p2, jsonb_build_object('edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('1h pode_aprovar sem telefone → BMG073', 'ERRO|BMG073%',
    pg_temp.convidar(v_u, v_p3, jsonb_build_object('edificios', jsonb_build_array(v_ed), 'pode_aprovar', true)));
  PERFORM pg_temp.ver('1i pode_aprovar não booleano → BMG005', 'ERRO|BMG005: pode_aprovar%',
    pg_temp.convidar(v_u, v_p3, jsonb_build_object('edificios', jsonb_build_array(v_ed), 'pode_aprovar', 'sim')));
  IF v_edc IS NOT NULL THEN
    PERFORM pg_temp.ver('1j edifício de outra empresa → BMG004 (validação da RPC do portal)', 'ERRO|BMG004: Edifício não encontrado%',
      pg_temp.convidar(v_u, v_p3, jsonb_build_object('edificios', jsonb_build_array(v_edc))));
  END IF;
  PERFORM pg_temp.ver('1k edifício que não é uuid → BMG005', 'ERRO|BMG005%',
    pg_temp.convidar(v_u, v_p3, jsonb_build_object('edificios', jsonb_build_array('x'))));
  -- colaborador: inserido diretamente (bmg_guardar_pessoa recusa-o com BMG170, por isso não há outra forma de o ter)
  INSERT INTO public.bmg_contactos (organization_id, nome, email, origem) VALUES (o_g, 'Teste Convite Colaborador', v_staff_email, 'manual')
  RETURNING id INTO v_ps;
  PERFORM pg_temp.ver('1l email de colaborador BMG → BMG170', 'ERRO|BMG170%', pg_temp.convidar(v_u, v_ps, jsonb_build_object('edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('1m as recusas não deixaram acesso nenhum', '0',
    (SELECT count(*) FROM public.bmg_portal_utilizadores WHERE email IN ('teste.convite.um@exemplo.pt', 'teste.convite.semtel@exemplo.pt', v_staff_email))::text);

  -- ======================================================================================== 2. convidar uma pessoa manual
  v_n0 := (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL);
  w := pg_temp.convidar(v_u, v_p1, jsonb_build_object('edificios', jsonb_build_array(v_ed, v_ed2), 'pode_aprovar', true));
  d := pg_temp.j(w);
  v_acc := (d ->> 'utilizador_id')::uuid;
  PERFORM pg_temp.ver('2a U convida a pessoa manual', 'OK|%', w);
  PERFORM pg_temp.ver('2b resposta: contacto, email, estado convidado, 2 edifícios, pode_aprovar, convite por enviar',
    v_p1::text || '|teste.convite.um@exemplo.pt|convidado|2|true|false|true',
    (d ->> 'contacto_id') || '|' || (d ->> 'email') || '|' || (d ->> 'estado') || '|' || jsonb_array_length(d -> 'edificios') || '|'
    || (d ->> 'pode_aprovar') || '|' || (d ->> 'telefone_ignorado') || '|' || (d ->> 'convite_por_enviar'));
  PERFORM pg_temp.ver('2c o acesso ficou NA pessoa escolhida, sem pessoa nova', 'true|0',
    ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = v_p1) = v_acc)::text || '|'
    || ((SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL) - v_n0));
  PERFORM pg_temp.ver('2d o acesso tem os dados da pessoa (telefone no formato do portal)',
    'Teste Convite Um|teste.convite.um@exemplo.pt|+351913555711|Condomínio Convite|Administradora|true|false',
    (SELECT nome || '|' || email || '|' || coalesce(telefone, '<sem>') || '|' || entidade || '|' || cargo || '|' || pode_aprovar || '|' || (auth_user_id IS NOT NULL)
       FROM public.bmg_portal_utilizadores WHERE id = v_acc));
  PERFORM pg_temp.ver('2e a pessoa não mudou (origem manual, nome, email, telefone)', 'manual|Teste Convite Um|teste.convite.um@exemplo.pt|+351 913 555 711',
    (SELECT origem || '|' || nome || '|' || email || '|' || telefone FROM public.bmg_contactos WHERE id = v_p1));
  PERFORM pg_temp.ver('2f ligações portal aos dois edifícios, na pessoa', '2',
    (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE contacto_id = v_p1 AND origem_campo = 'portal' AND edificio_id IN (v_ed, v_ed2))::text);
  PERFORM pg_temp.ver('2g bmg_ler_portal_acessos mostra o acesso (sem conta, convidado)', 'convidado|false',
    (SELECT x ->> 'estado' || '|' || (x ->> 'tem_conta') FROM jsonb_array_elements(pg_temp.j(pg_temp.como(v_u,
       format('SELECT public.bmg_ler_portal_acessos(%L)::text', o_g))) -> 'utilizadores') x WHERE x ->> 'id' = v_acc::text));

  -- ======================================================================================== 3. já tem acesso / outro acesso com o email
  PERFORM pg_temp.ver('3a convidar outra vez → BMG072 com o id do acesso no DETAIL', 'ERRO|BMG072: Esta pessoa já tem acesso ao portal (convidado)%#' || v_acc,
    pg_temp.convidar(v_u, v_p1, jsonb_build_object('edificios', jsonb_build_array(v_ed))));
  PERFORM pg_temp.ver('3b a pessoa da secção 0a (acesso criado no portal) também → BMG072', 'ERRO|BMG072: Esta pessoa já tem acesso%',
    pg_temp.convidar(v_u, v_pa, jsonb_build_object('edificios', jsonb_build_array(v_ed))));
  -- acesso com o email da pessoa mas desligado dela (simulado): recusa clara em vez do índice único
  v_p4 := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Convite Quatro', 'email', 'teste.convite.quatro@exemplo.pt'));
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_portal_utilizador(%L::jsonb)::text', jsonb_build_object(
         'organization_id', o_g, 'nome', 'Teste Convite Quatro', 'email', 'teste.convite.quatro@exemplo.pt', 'edificios', jsonb_build_array(v_ed))));
  v_acc2 := substr(w, 4)::uuid;
  UPDATE public.bmg_contactos SET portal_utilizador_id = NULL WHERE id = v_p4;
  PERFORM pg_temp.ver('3c outro acesso não revogado com o mesmo email → BMG072 com o id no DETAIL', 'ERRO|BMG072: Já existe um acesso ao portal com o email%#' || v_acc2,
    pg_temp.convidar(v_u, v_p4, jsonb_build_object('edificios', jsonb_build_array(v_ed))));

  -- ======================================================================================== 4. acesso antigo revogado: o novo toma o lugar
  PERFORM pg_temp.ver('4a U revoga o acesso da pessoa 1', 'OK|%',
    pg_temp.como(v_u, format('SELECT public.bmg_revogar_portal_utilizador(%L, ''teste'')::text', v_acc)));
  w := pg_temp.convidar(v_u, v_p1, jsonb_build_object('edificios', jsonb_build_array(v_ed)));
  PERFORM pg_temp.ver('4b convidar de novo cria um acesso novo e a pessoa passa a apontar para ele', 'true|true|false',
    (w LIKE 'OK|%')::text || '|' || ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = v_p1) = (pg_temp.j(w) ->> 'utilizador_id')::uuid)::text
    || '|' || (coalesce((pg_temp.j(w) ->> 'utilizador_id')::uuid = v_acc, true))::text);

  -- ======================================================================================== 5. T (bmg.portal.gerir, sem comercial.editar)
  v_p5 := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Convite Cinco', 'email', 'teste.convite.cinco@exemplo.pt', 'telefone', '21 12'));
  w := pg_temp.convidar(v_t, v_p5, jsonb_build_object('edificios', jsonb_build_array(v_ed)));
  PERFORM pg_temp.ver('5a T convida (pode_aprovar por omissão false)', 'OK|%', w);
  PERFORM pg_temp.ver('5b telefone fora do formato do portal → acesso sem telefone e telefone_ignorado', 'true|false|<sem>',
    (pg_temp.j(w) ->> 'telefone_ignorado') || '|' || (pg_temp.j(w) ->> 'pode_aprovar') || '|'
    || coalesce((SELECT telefone FROM public.bmg_portal_utilizadores WHERE id = (pg_temp.j(w) ->> 'utilizador_id')::uuid), '<sem>'));
  PERFORM pg_temp.ver('5c pessoa já ligada a edifícios (portal), N sem permissões → BMG002', 'ERRO|BMG002%',
    pg_temp.convidar(v_n, v_p5, jsonb_build_object('edificios', jsonb_build_array(v_ed))));

  -- ======================================================================================== 6. privilégios / RPC do portal intacta
  PERFORM pg_temp.ver('6a anon sem EXECUTE; authenticated com EXECUTE', 'false|true',
    has_function_privilege('anon', 'public.bmg_convidar_pessoa_portal(uuid, jsonb)', 'EXECUTE')::text || '|'
    || has_function_privilege('authenticated', 'public.bmg_convidar_pessoa_portal(uuid, jsonb)', 'EXECUTE')::text);
  PERFORM pg_temp.ver('6b bmg_guardar_portal_utilizador igual (md5)', 'c5813504e3f2fd67be2e511c4530b4bf',
    (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_guardar_portal_utilizador(jsonb)'::regprocedure));
  PERFORM pg_temp.ver('6c a RPC nova não envia nada (sem net./http no código)', 'false',
    (SELECT prosrc ~* 'net\.|http' FROM pg_proc WHERE oid = 'public.bmg_convidar_pessoa_portal(uuid, jsonb)'::regprocedure)::text);
  PERFORM pg_temp.ver('6d nenhum convite registado pela RPC (o convite é da Edge Function)', '0',
    (SELECT count(*) FROM public.bmg_portal_registos g JOIN public.bmg_contactos c ON c.portal_utilizador_id = g.utilizador_id
      WHERE c.id IN (v_p1, v_p5) AND g.acao = 'convite')::text);

  -- ======================================================================================== 9. garantia: sem os gatilhos, a RPC liga na mesma
  ALTER TABLE public.bmg_portal_utilizadores DISABLE TRIGGER trg_bmg_portal_utilizadores_60_contactos;
  ALTER TABLE public.bmg_portal_edificios DISABLE TRIGGER trg_bmg_portal_edificios_60_contactos;
  v_p6 := pg_temp.pessoa(jsonb_build_object('nome', 'Teste Convite Seis', 'email', 'teste.convite.seis@exemplo.pt'));
  w := pg_temp.convidar(v_u, v_p6, jsonb_build_object('edificios', jsonb_build_array(v_ed)));
  PERFORM pg_temp.ver('9a gatilhos desligados → a RPC corre a sincronização e o acesso fica na pessoa (com a ligação portal)', 'true|1',
    ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = v_p6) = (pg_temp.j(w) ->> 'utilizador_id')::uuid)::text || '|'
    || (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE contacto_id = v_p6 AND origem_campo = 'portal'));
  ALTER TABLE public.bmg_portal_utilizadores ENABLE TRIGGER trg_bmg_portal_utilizadores_60_contactos;
  ALTER TABLE public.bmg_portal_edificios ENABLE TRIGGER trg_bmg_portal_edificios_60_contactos;
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
