-- ============================================================================================================================
-- Teste: «CRM → Pessoas» das empresas BMG, juntar duplicados — migração 20270170000000 (bmg_ler_duplicados, bmg_juntar_pessoas,
-- bmg_marcar_pessoas_distintas, aliases no bmg_contacto_resolver, rasto no bmg_contacto_limpar_orfao).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr (com a migração já aplicada):
--   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Só SQL (nenhum email, conta ou SMS). Cria leads, edifícios, acessos e pessoas [TESTE].
-- U = super_admin (todas as bmg.*); T = tbento@bmg-services.pt (bmg.edificios.editar e bmg.portal.gerir, sem bmg.comercial.editar);
-- N = compras@bmlar.pt (sem bmg.*).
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

CREATE FUNCTION pg_temp.juntar(p_auth uuid, p_fica uuid, p_sai uuid, p_campos jsonb DEFAULT NULL) RETURNS text LANGUAGE sql AS $f$
  SELECT pg_temp.como(p_auth, format('SELECT public.bmg_juntar_pessoas(%L::jsonb)::text',
    jsonb_strip_nulls(jsonb_build_object('fica_id', p_fica, 'sai_id', p_sai, 'campos', p_campos))))
$f$;

-- o par (a, b) em bmg_ler_duplicados, como «motivos|forca|pode_juntar|impedimento»; sem par → '<sem par>'
CREATE FUNCTION pg_temp.par(p_auth uuid, p_a uuid, p_b uuid) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como(p_auth, format('SELECT public.bmg_ler_duplicados(%L)::text', (SELECT v FROM ctx WHERE k = 'BMGEST')));
  IF w NOT LIKE 'OK|%' THEN RETURN w; END IF;
  RETURN coalesce((SELECT (SELECT string_agg(m, ',' ORDER BY n) FROM jsonb_array_elements_text(x -> 'motivos') WITH ORDINALITY z(m, n)) || '|' || (x ->> 'forca')
                          || '|' || (x ->> 'pode_juntar') || '|' || coalesce(x ->> 'impedimento', '-')
                     FROM jsonb_array_elements(substr(w, 4)::jsonb -> 'pares') x
                    WHERE (x ->> 'a')::uuid = least(p_a, p_b) AND (x ->> 'b')::uuid = greatest(p_a, p_b)), '<sem par>');
END;
$f$;

-- quem está num campo de uma lead (origem lead.contacto) / edifício (edificio.contacto)
CREATE FUNCTION pg_temp.quem(p_alvo uuid, p_campo text) RETURNS uuid LANGUAGE sql AS $f$
  SELECT contacto_id FROM public.bmg_contacto_ligacoes WHERE coalesce(oportunidade_id, edificio_id) = p_alvo AND origem_campo = p_campo LIMIT 1
$f$;

CREATE FUNCTION pg_temp.vivas() RETURNS bigint LANGUAGE sql AS $f$
  SELECT count(*) FROM public.bmg_contactos WHERE deleted_at IS NULL
$f$;

-- criar um acesso ao portal como U e devolver o id
CREATE FUNCTION pg_temp.acesso(p_nome text, p_email text, p_ed uuid) RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como((SELECT v::uuid FROM ctx WHERE k = 'U'), format('SELECT public.bmg_guardar_portal_utilizador(%L::jsonb)::text', jsonb_build_object(
         'organization_id', (SELECT v FROM ctx WHERE k = 'BMGEST'), 'nome', p_nome, 'email', p_email, 'edificios', jsonb_build_array(p_ed))));
  IF w NOT LIKE 'OK|%' THEN RAISE EXCEPTION 'preparação: %', w; END IF;
  RETURN substr(w, 4)::uuid;
END;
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
  v_op uuid; v_op2 uuid; v_op3 uuid;
  e1 uuid; e2 uuid; e3 uuid;
  a uuid; b uuid; c uuid; d uuid; x uuid; y uuid;
  u1 uuid; u2 uuid; u3 uuid;
  v_n0 bigint;
  w text;
  j jsonb;
  s0 text;
BEGIN
  -- ======================================================================================== 0. preparação
  INSERT INTO public.bmg_edificios (organization_id, nome, morada) VALUES (o_g, '[TESTE] Juntar Um', 'Rua Um') RETURNING id INTO e1;
  INSERT INTO public.bmg_edificios (organization_id, nome, morada) VALUES (o_g, '[TESTE] Juntar Dois', 'Rua Dois') RETURNING id INTO e2;

  -- ======================================================================================== 1. junção com ligações, choque manual e registos
  -- a = da lead (email antigo, telefone próprio); b = manual
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, contacto_funcao, email, telefone)
  VALUES (o_g, 'LD-2099-8801', '[TESTE] Lead Juntar', 'Joana Teste Antiga', 'Porteira', 'joana.antiga@exemplo.pt', '913 555 801') RETURNING id INTO v_op;
  a := pg_temp.quem(v_op, 'lead.contacto');
  b := pg_temp.pessoa(jsonb_build_object('nome', 'Joana Teste Nova', 'email', 'joana.nova@exemplo.pt', 'telefone', '913 555 802',
                                         'notas', 'Nota da nova', 'cargo', 'Diretora'));
  PERFORM pg_temp.ver('1a preparação: a lead criou a pessoa (origem lead)', 'lead', (SELECT origem FROM public.bmg_contactos WHERE id = a));
  UPDATE public.bmg_contactos SET notas = 'Nota da antiga' WHERE id = a;
  -- manual das duas ao mesmo edifício (choque) + manual só da que sai
  INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, edificio_id, papel, influencia, nota) VALUES
    (o_g, b, e1, 'contacto', NULL, 'nota b'), (o_g, a, e1, 'decisor', 'filtra', 'nota a'), (o_g, a, e2, 'gestor', NULL, NULL);
  INSERT INTO public.bmg_contacto_registos (organization_id, contacto_id, canal, resumo, deleted_at) VALUES
    (o_g, a, 'telefone', 'r1', NULL), (o_g, a, 'email', 'r2 apagado', now()), (o_g, b, 'email', 'r3', NULL);
  v_n0 := pg_temp.vivas();
  w := pg_temp.juntar(v_u, b, a, jsonb_build_object('nome', 'fica', 'email', 'fica'));
  j := pg_temp.j(w);
  PERFORM pg_temp.ver('1b U junta: resposta', b || '|' || a || '|3|2|false|true',
    concat_ws('|', j ->> 'id', j ->> 'juntada_id', j ->> 'ligacoes', j ->> 'registos', j ->> 'portal_movido', j ->> 'ok') || CASE WHEN j IS NULL THEN w ELSE '' END);
  PERFORM pg_temp.ver('1c as ligações estão todas em quem fica; nenhuma na que sai', '3|0',
    (SELECT count(*) FILTER (WHERE contacto_id = b) || '|' || count(*) FILTER (WHERE contacto_id = a) FROM public.bmg_contacto_ligacoes));
  PERFORM pg_temp.ver('1d choque da ligação manual: uma só, papel mais forte, influência e as duas notas', '1|decisor|filtra|nota b / nota a',
    (SELECT count(*) || '|' || max(papel) || '|' || max(influencia) || '|' || max(replace(nota, E'\n', ' / '))
       FROM public.bmg_contacto_ligacoes WHERE contacto_id = b AND edificio_id = e1));
  PERFORM pg_temp.ver('1e os registos passam todos (também o apagado, que continua apagado)', '3|1|0',
    (SELECT count(*) FILTER (WHERE contacto_id = b) || '|' || count(*) FILTER (WHERE contacto_id = b AND deleted_at IS NOT NULL) || '|'
            || count(*) FILTER (WHERE contacto_id = a) FROM public.bmg_contacto_registos));
  PERFORM pg_temp.ver('1f a que sai fica arquivada, com os dados e o rasto', 'true|true|Joana Teste Antiga|joana.antiga@exemplo.pt|913 555 801|lead',
    (SELECT (deleted_at IS NOT NULL) || '|' || (juntada_em_id = b) || '|' || nome || '|' || email || '|' || telefone || '|' || origem FROM public.bmg_contactos WHERE id = a));
  PERFORM pg_temp.ver('1g quem fica: escolhas, notas juntas por omissão, origem manual, menos uma viva', 'Joana Teste Nova|joana.nova@exemplo.pt|913 555 802|Nota da nova // Nota da antiga|manual|-1',
    (SELECT nome || '|' || email || '|' || telefone || '|' || replace(notas, E'\n\n', ' // ') || '|' || origem FROM public.bmg_contactos WHERE id = b)
    || '|' || (pg_temp.vivas() - v_n0));
  PERFORM pg_temp.ver('1h aliases: os valores da que sai e o nome de quem fica com a entidade que tinha (vazia); nada do que ficou como atual',
    'email:joana.antiga@exemplo.pt:,nome:joana teste antiga:[teste] lead juntar,nome:joana teste nova:,telefone:913555801:',
    (SELECT string_agg(tipo || ':' || valor || ':' || entidade_norm, ',' ORDER BY tipo, valor) FROM public.bmg_contacto_alias WHERE contacto_id = b AND tipo IN ('email', 'telefone', 'nome')));

  -- ======================================================================================== 2. reeditar a lead não recria nem desfaz
  v_n0 := pg_temp.vivas();
  s0 := (SELECT concat_ws('|', nome, email, telefone, cargo) FROM public.bmg_contactos WHERE id = b);
  UPDATE public.bmg_oportunidades SET contacto_funcao = 'CEO' WHERE id = v_op;
  PERFORM pg_temp.ver('2a mudar a função na lead: a mesma pessoa, sem pessoa nova, papel atualizado', 'true|0|decisor',
    (pg_temp.quem(v_op, 'lead.contacto') = b) || '|' || (pg_temp.vivas() - v_n0) || '|'
    || (SELECT papel FROM public.bmg_contacto_ligacoes WHERE oportunidade_id = v_op AND origem_campo = 'lead.contacto'));
  UPDATE public.bmg_oportunidades SET telefone = '913 555 899' WHERE id = v_op;
  PERFORM pg_temp.ver('2b telefone novo na lead (email antigo): a mesma pessoa', 'true|0', (pg_temp.quem(v_op, 'lead.contacto') = b) || '|' || (pg_temp.vivas() - v_n0));
  UPDATE public.bmg_oportunidades SET telefone = '+351 913555801', email = NULL WHERE id = v_op;
  PERFORM pg_temp.ver('2c só o telefone antigo na lead: a mesma pessoa', 'true|0', (pg_temp.quem(v_op, 'lead.contacto') = b) || '|' || (pg_temp.vivas() - v_n0));
  PERFORM pg_temp.ver('2d nada do que se escolheu mudou', s0, (SELECT concat_ws('|', nome, email, telefone, cargo) FROM public.bmg_contactos WHERE id = b));
  -- prioridade: pessoa viva com o email antigo antes do alias; email (alias) antes do telefone (vivo)
  x := pg_temp.pessoa(jsonb_build_object('nome', 'Terceira Pessoa Teste', 'telefone', '913 555 803'));
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, email, telefone)
  VALUES (o_g, 'LD-2099-8802', '[TESTE] Lead Ordem', 'Joana Teste Antiga', 'joana.antiga@exemplo.pt', '913555803') RETURNING id INTO v_op2;
  PERFORM pg_temp.ver('2e alias de email ganha ao telefone de outra pessoa viva', b::text, pg_temp.quem(v_op2, 'lead.contacto')::text);
  y := pg_temp.pessoa(jsonb_build_object('nome', 'Quarta Pessoa Teste', 'email', 'joana.antiga@exemplo.pt'));
  UPDATE public.bmg_oportunidades SET contacto_funcao = 'Gestora' WHERE id = v_op2;
  PERFORM pg_temp.ver('2f uma pessoa viva com esse email ganha ao alias', y::text, pg_temp.quem(v_op2, 'lead.contacto')::text);

  -- ======================================================================================== 3. escolher o email da que sai; escolher vazio
  a := pg_temp.pessoa('{"nome": "Rui Teste Escolha", "email": "rui.a@exemplo.pt", "telefone": "913555811"}');
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, contacto_funcao, email, telefone)
  VALUES (o_g, 'LD-2099-8803', '[TESTE] Lead Escolha', 'Rui Escolha', 'Gestor', 'rui.b@exemplo.pt', '913555812') RETURNING id INTO v_op3;
  b := pg_temp.quem(v_op3, 'lead.contacto');
  UPDATE public.bmg_contactos SET telefone = NULL WHERE id = a;
  w := pg_temp.juntar(v_u, a, b, '{"email": "sai", "telefone": "fica", "cargo": "fica", "nome": "fica", "entidade": "fica"}');
  PERFORM pg_temp.ver('3a email da que sai, telefone/cargo/entidade vazios por escolha', 'OK|Rui Teste Escolha|rui.b@exemplo.pt|-|-|-',
    left(w, 3) || (SELECT concat_ws('|', nome, email, coalesce(telefone, '-'), coalesce(cargo, '-'), coalesce(entidade, '-')) FROM public.bmg_contactos WHERE id = a));
  PERFORM pg_temp.ver('3b o email antigo de quem fica é alias; o atual não', 'rui.a@exemplo.pt',
    (SELECT string_agg(valor, ',') FROM public.bmg_contacto_alias WHERE contacto_id = a AND tipo = 'email'));
  UPDATE public.bmg_oportunidades SET contacto_nome = 'Rui Escolha Silva', decisor_cargo = 'Gestor' WHERE id = v_op3;
  PERFORM pg_temp.ver('3c editar a lead não volta a encher os campos vazios nem muda os outros', 'true|Rui Teste Escolha|rui.b@exemplo.pt|-|-|-',
    (pg_temp.quem(v_op3, 'lead.contacto') = a) || '|' || (SELECT concat_ws('|', nome, email, coalesce(telefone, '-'), coalesce(cargo, '-'), coalesce(entidade, '-')) FROM public.bmg_contactos WHERE id = a));
  UPDATE public.bmg_oportunidades SET telefone = '913555819' WHERE id = v_op3;
  PERFORM pg_temp.ver('3d um telefone realmente novo na lead preenche o vazio', '913555819', (SELECT telefone FROM public.bmg_contactos WHERE id = a));
  -- omissões: o vazio de quem fica recebe o da que sai
  a := pg_temp.pessoa('{"nome": "Omissa Teste Um"}');
  b := pg_temp.pessoa('{"nome": "Omissa Teste Dois", "email": "omissa@exemplo.pt", "telefone": "913555815", "entidade": "Ent", "cargo": "Gestora", "notas": "n"}');
  w := pg_temp.juntar(v_u, a, b);
  PERFORM pg_temp.ver('3e sem campos: nome de quem fica, o resto (vazio) da que sai', 'Omissa Teste Um|omissa@exemplo.pt|913555815|Ent|Gestora|n',
    (SELECT concat_ws('|', nome, email, telefone, entidade, cargo, notas) FROM public.bmg_contactos WHERE id = a));

  -- ======================================================================================== 4. edifício só com nome
  UPDATE public.bmg_edificios SET contacto_nome = 'J. Teste Predio' WHERE id = e1;
  b := pg_temp.quem(e1, 'edificio.contacto');
  a := pg_temp.pessoa('{"nome": "Jorge Teste Predio", "email": "jorge.predio@exemplo.pt", "telefone": "913555821"}');
  w := pg_temp.juntar(v_u, a, b, '{"nome": "fica"}');
  v_n0 := pg_temp.vivas();
  UPDATE public.bmg_edificios SET contacto_nome = 'J. Teste Predio · Gestor' WHERE id = e1;
  PERFORM pg_temp.ver('4a reeditar o edifício (só nome): a mesma pessoa, sem recriar', 'OK|true|0',
    left(w, 3) || (pg_temp.quem(e1, 'edificio.contacto') = a) || '|' || (pg_temp.vivas() - v_n0));
  UPDATE public.bmg_edificios SET nome = '[TESTE] Juntar Um Bis' WHERE id = e1;
  PERFORM pg_temp.ver('4b mudar o nome do edifício: a mesma pessoa', 'true|0', (pg_temp.quem(e1, 'edificio.contacto') = a) || '|' || (pg_temp.vivas() - v_n0));
  UPDATE public.bmg_edificios SET contacto_nome = 'J. Teste Predio' WHERE id = e2;
  PERFORM pg_temp.ver('4c o mesmo nome noutro edifício sem relação NÃO vai para o alias (a condição de hoje)', 'false|1',
    (pg_temp.quem(e2, 'edificio.contacto') = a) || '|' || (pg_temp.vivas() - v_n0));
  -- lead ganha: o edifício nasce com o nome antigo do contacto (bmg_fechar_lead copia-o da lead), sem telefone
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome) VALUES (o_g, 'LD-2099-8804', '[TESTE] Ganha Juntar', 'Z. Teste Ganha') RETURNING id INTO v_op2;
  b := pg_temp.quem(v_op2, 'lead.contacto');
  a := pg_temp.pessoa('{"nome": "Zulmira Teste Ganha", "email": "zulmira@exemplo.pt"}');
  w := pg_temp.juntar(v_u, a, b);
  v_n0 := pg_temp.vivas();
  INSERT INTO public.bmg_edificios (organization_id, nome, morada, admin_nome, contacto_nome) VALUES (o_g, '[TESTE] Ganha Juntar', 'Rua', '[TESTE] Ganha Juntar', 'Z. Teste Ganha') RETURNING id INTO e3;
  PERFORM pg_temp.ver('4d edifício criado como em bmg_fechar_lead: a mesma pessoa', 'OK|true|0', left(w, 3) || (pg_temp.quem(e3, 'edificio.contacto') = a) || '|' || (pg_temp.vivas() - v_n0));

  -- ======================================================================================== 5. portal
  a := pg_temp.pessoa('{"nome": "Paula Teste Portal", "email": "paula.nova@exemplo.pt"}');
  u1 := pg_temp.acesso('Paula Portal', 'paula.antiga@exemplo.pt', e1);
  b := (SELECT id FROM public.bmg_contactos WHERE portal_utilizador_id = u1);
  w := pg_temp.juntar(v_u, a, b);
  PERFORM pg_temp.ver('5a só a que sai tem acesso: passa para quem fica', 'true|true|0',
    (pg_temp.j(w) ->> 'portal_movido') || '|' || ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = a) = u1) || '|'
    || (SELECT count(*) FROM public.bmg_contactos WHERE portal_utilizador_id = u1 AND deleted_at IS NULL AND id <> a));
  v_n0 := pg_temp.vivas();
  UPDATE public.bmg_portal_utilizadores SET nome = 'Paula Portal Dois', cargo = 'Gestora' WHERE id = u1;
  PERFORM pg_temp.ver('5b editar o acesso (email antigo): a mesma pessoa, valores escolhidos intactos', 'true|0|Paula Teste Portal|paula.nova@exemplo.pt',
    ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = a) = u1) || '|' || (pg_temp.vivas() - v_n0) || '|'
    || (SELECT nome || '|' || email FROM public.bmg_contactos WHERE id = a));
  u2 := pg_temp.acesso('Paulo Portal', 'paulo@exemplo.pt', e1);
  b := (SELECT id FROM public.bmg_contactos WHERE portal_utilizador_id = u2);
  PERFORM pg_temp.ver('5c dois acessos em vigor → BMG178, nada muda', 'ERRO|BMG178%', pg_temp.juntar(v_u, a, b));
  UPDATE public.bmg_contactos SET telefone = '913555831' WHERE id IN (a, b);
  PERFORM pg_temp.ver('5d nas sugestões o par vem com impedimento portal', 'telefone|provavel|false|portal', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_portal_utilizadores SET estado = 'revogado', revogado_em = now() WHERE id = u1;
  w := pg_temp.juntar(v_u, a, b);
  PERFORM pg_temp.ver('5e quem fica com acesso revogado, a que sai em vigor: fica o em vigor (choque da ligação portal resolvido)', 'true|1',
    ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = a) = u2) || '|'
    || (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE contacto_id = a AND edificio_id = e1 AND origem_campo = 'portal'));
  u3 := pg_temp.acesso('Pilar Portal', 'pilar@exemplo.pt', e2);
  b := (SELECT id FROM public.bmg_contactos WHERE portal_utilizador_id = u3);
  UPDATE public.bmg_portal_utilizadores SET estado = 'revogado', revogado_em = now() WHERE id = u3;
  w := pg_temp.juntar(v_u, a, b);
  PERFORM pg_temp.ver('5f a que sai com acesso revogado: fica o de quem fica, portal_movido false', 'false|true',
    (pg_temp.j(w) ->> 'portal_movido') || '|' || ((SELECT portal_utilizador_id FROM public.bmg_contactos WHERE id = a) = u2));
  PERFORM pg_temp.ver('5g bmg_apagar_pessoa continua a recusar com acesso em vigor', 'ERRO|BMG173%', pg_temp.como(v_u, format('SELECT public.bmg_apagar_pessoa(%L)::text', a)));

  -- ======================================================================================== 6. cadeia A → B → C, apagar e limpar_orfao
  a := pg_temp.pessoa('{"nome": "Cadeia Teste A", "email": "cadeia.a@exemplo.pt"}');
  b := pg_temp.pessoa('{"nome": "Cadeia Teste B", "email": "cadeia.b@exemplo.pt"}');
  c := pg_temp.pessoa('{"nome": "Cadeia Teste C", "email": "cadeia.c@exemplo.pt"}');
  d := pg_temp.pessoa('{"nome": "Cadeia Teste D", "email": "cadeia.d@exemplo.pt"}');
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_marcar_pessoas_distintas(%L, %L)::text', a, d));
  PERFORM pg_temp.juntar(v_u, b, a);
  PERFORM pg_temp.juntar(v_u, c, b);
  PERFORM pg_temp.ver('6a A e B apontam para C; os aliases de A e B estão em C', 'true|true|cadeia.a@exemplo.pt,cadeia.b@exemplo.pt|0',
    ((SELECT juntada_em_id FROM public.bmg_contactos WHERE id = a) = c) || '|' || ((SELECT juntada_em_id FROM public.bmg_contactos WHERE id = b) = c) || '|'
    || (SELECT string_agg(valor, ',' ORDER BY valor) FROM public.bmg_contacto_alias WHERE contacto_id = c AND tipo = 'email') || '|'
    || (SELECT count(*) FROM public.bmg_contacto_alias WHERE contacto_id IN (a, b)));
  PERFORM pg_temp.ver('6b a marca «distintas» de A com D passou para C', '1',
    (SELECT count(*) FROM public.bmg_contacto_distintos WHERE a_id = least(c, d) AND b_id = greatest(c, d))::text);
  UPDATE public.bmg_oportunidades SET contacto_nome = 'Cadeia Teste A', email = 'cadeia.a@exemplo.pt', telefone = NULL WHERE id = v_op2;
  PERFORM pg_temp.ver('6c uma lead com o email de A vai para C', c::text, pg_temp.quem(v_op2, 'lead.contacto')::text);
  PERFORM pg_temp.ver('6d juntar outra vez a arquivada → BMG004', 'ERRO|BMG004%', pg_temp.juntar(v_u, c, a));
  PERFORM public.bmg_contacto_limpar_orfao(a);
  UPDATE public.bmg_contactos SET origem = 'lead' WHERE id = a;
  PERFORM public.bmg_contacto_limpar_orfao(a);
  PERFORM pg_temp.ver('6e limpar_orfao não leva a arquivada, mesmo com origem lead', '1', (SELECT count(*) FROM public.bmg_contactos WHERE id = a)::text);
  UPDATE public.bmg_oportunidades SET contacto_nome = 'Outra Teste Cadeia', email = 'cadeia.outra@exemplo.pt' WHERE id = v_op2;
  PERFORM pg_temp.ver('6f tirada da lead, C não é apagada como órfã', '1', (SELECT count(*) FROM public.bmg_contactos WHERE id = c AND deleted_at IS NULL)::text);
  PERFORM pg_temp.ver('6g apagar C pela RPC', 'OK|%', pg_temp.como(v_u, format('SELECT public.bmg_apagar_pessoa(%L)::text', c)));
  UPDATE public.bmg_oportunidades SET contacto_nome = 'Cadeia Teste A', email = 'cadeia.a@exemplo.pt' WHERE id = v_op2;
  PERFORM pg_temp.ver('6h alias de uma pessoa apagada não conta: nasce uma pessoa viva', 'true|true',
    (pg_temp.quem(v_op2, 'lead.contacto') NOT IN (a, b, c)) || '|' || (SELECT deleted_at IS NULL FROM public.bmg_contactos WHERE id = pg_temp.quem(v_op2, 'lead.contacto')));

  -- ======================================================================================== 7. sugestões
  a := pg_temp.pessoa('{"nome": "Sugere Teste Silva", "telefone": "+351 913 555 841"}');
  b := pg_temp.pessoa('{"nome": "Sugere Teste Silva", "telefone": "913555841", "email": "sugere@exemplo.pt"}');
  PERFORM pg_temp.ver('7a telefone + nome igual → forte', 'telefone,nome_igual|forte|true|-', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET telefone = NULL WHERE id = a;
  PERFORM pg_temp.ver('7b só o nome igual → provável', 'nome_igual|provavel|true|-', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET entidade = 'Entidade Teste Sug' WHERE id IN (a, b);
  PERFORM pg_temp.ver('7c nome igual + entidade → forte', 'nome_igual|forte|true|-', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET nome = 'Sugere Silva' WHERE id = a;
  PERFORM pg_temp.ver('7d nome parecido + entidade → provável', 'nome_parecido|provavel|true|-', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET telefone = '913555841' WHERE id = a;
  PERFORM pg_temp.ver('7e telefone + nome parecido + entidade → forte', 'telefone,nome_parecido|forte|true|-', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET telefone = NULL, entidade = NULL WHERE id = a;
  PERFORM pg_temp.ver('7f nome parecido sem nada partilhado → não sugere', '<sem par>', pg_temp.par(v_u, a, b));
  INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, edificio_id) VALUES (o_g, a, e2), (o_g, b, e2);
  PERFORM pg_temp.ver('7g nome parecido + o mesmo edifício → provável', 'nome_parecido|provavel|true|-', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET nome = 'Outro Nome Qualquer', telefone = '913555841' WHERE id = a;
  PERFORM pg_temp.ver('7h só o telefone → provável', 'telefone|provavel|true|-', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET telefone = '12345' WHERE id IN (a, b);
  PERFORM pg_temp.ver('7i telefone com menos de 6 dígitos não conta', '<sem par>', pg_temp.par(v_u, a, b));
  UPDATE public.bmg_contactos SET telefone = '913555841' WHERE id IN (a, b);
  PERFORM pg_temp.ver('7j T (edifícios, sem leads) pode juntar pessoas só com edifícios', 'telefone|provavel|true|-', pg_temp.par(v_t, a, b));
  INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, oportunidade_id) VALUES (o_g, a, v_op);
  PERFORM pg_temp.ver('7k com uma ligação a lead numa delas, T → impedimento permissao', 'telefone|provavel|false|permissao', pg_temp.par(v_t, a, b));
  j := pg_temp.j(pg_temp.como(v_u, format('SELECT public.bmg_ler_duplicados(%L)::text', o_g)));
  PERFORM pg_temp.ver('7l fortes primeiro, total ≥ pares, ≤ 200, só as chaves do contrato', 'true|true|a,b,forca,impedimento,motivos,pode_juntar',
    (SELECT coalesce(bool_and(NOT (x.v ->> 'forca' = 'forte' AND EXISTS (SELECT 1 FROM jsonb_array_elements(j -> 'pares') WITH ORDINALITY z(v, n)
                                                                         WHERE z.n < x.n AND z.v ->> 'forca' = 'provavel'))), false)::text
       FROM jsonb_array_elements(j -> 'pares') WITH ORDINALITY x(v, n))
    || '|' || ((j ->> 'total')::integer >= jsonb_array_length(j -> 'pares') AND jsonb_array_length(j -> 'pares') <= 200)
    || '|' || (SELECT string_agg(DISTINCT q, ',' ORDER BY q) FROM jsonb_array_elements(j -> 'pares') p, jsonb_object_keys(p) q));
  -- distintas
  PERFORM pg_temp.ver('7m T marca como distintas', 'OK|{"ok": true}', pg_temp.como(v_t, format('SELECT public.bmg_marcar_pessoas_distintas(%L, %L)::text', a, b)));
  PERFORM pg_temp.ver('7n outra vez, pela ordem contrária: idempotente', 'OK|{"ok": true}', pg_temp.como(v_u, format('SELECT public.bmg_marcar_pessoas_distintas(%L, %L)::text', b, a)));
  PERFORM pg_temp.ver('7o o par deixa de ser sugerido; uma só marca', '<sem par>|1', pg_temp.par(v_u, a, b) || '|'
    || (SELECT count(*) FROM public.bmg_contacto_distintos WHERE a IN (a_id, b_id)));
  PERFORM pg_temp.ver('7p distintas: a mesma pessoa → BMG005', 'ERRO|BMG005%', pg_temp.como(v_u, format('SELECT public.bmg_marcar_pessoas_distintas(%L, %L)::text', a, a)));

  -- ======================================================================================== 8. recusas e permissões
  INSERT INTO public.bmg_contactos (organization_id, nome, telefone) VALUES (o_c, 'Empresa Outra Teste', '913555841') RETURNING id INTO x;
  PERFORM pg_temp.ver('8a empresas diferentes → BMG174 (juntar)', 'ERRO|BMG174%', pg_temp.juntar(v_u, a, x));
  PERFORM pg_temp.ver('8b empresas diferentes → BMG174 (distintas) e nunca sugeridas', 'ERRO|BMG174%<sem par>',
    pg_temp.como(v_u, format('SELECT public.bmg_marcar_pessoas_distintas(%L, %L)::text', a, x)) || pg_temp.par(v_u, a, x));
  PERFORM pg_temp.ver('8c a mesma pessoa → BMG005', 'ERRO|BMG005%', pg_temp.juntar(v_u, a, a));
  PERFORM pg_temp.ver('8d inexistente → BMG004', 'ERRO|BMG004%', pg_temp.juntar(v_u, a, gen_random_uuid()));
  PERFORM pg_temp.ver('8e escolha inválida → BMG005', 'ERRO|BMG005%', pg_temp.juntar(v_u, b, a, '{"nome": "ambas"}'));
  PERFORM pg_temp.ver('8f campo desconhecido → BMG005', 'ERRO|BMG005%', pg_temp.juntar(v_u, b, a, '{"origem": "fica"}'));
  PERFORM pg_temp.ver('8g id que não é uuid → BMG005', 'ERRO|BMG005%', pg_temp.como(v_u, 'SELECT public.bmg_juntar_pessoas(''{"fica_id": "x", "sai_id": "y"}'')::text'));
  PERFORM pg_temp.ver('8h N → BMG002 (juntar)', 'ERRO|BMG002%', pg_temp.juntar(v_n, b, a));
  PERFORM pg_temp.ver('8i N → BMG002 (distintas)', 'ERRO|BMG002%', pg_temp.como(v_n, format('SELECT public.bmg_marcar_pessoas_distintas(%L, %L)::text', a, b)));
  PERFORM pg_temp.ver('8j N → BMG002 (duplicados)', 'ERRO|BMG002%', pg_temp.par(v_n, a, b));
  PERFORM pg_temp.ver('8k sem sessão → BMG001 nas três', 'ERRO|BMG001%ERRO|BMG001%ERRO|BMG001%', pg_temp.juntar(NULL, b, a) || pg_temp.par(NULL, a, b)
    || pg_temp.como(NULL, format('SELECT public.bmg_marcar_pessoas_distintas(%L, %L)::text', a, b)));
  PERFORM pg_temp.ver('8l T: a que sai tem uma lead → BMG002', 'ERRO|BMG002%leads%', pg_temp.juntar(v_t, b, a));
  UPDATE public.bmg_contactos SET notas = repeat('x', 2500) WHERE id = a;
  UPDATE public.bmg_contactos SET notas = repeat('y', 2500) WHERE id = b;
  PERFORM pg_temp.ver('8m notas juntas > 4000 → BMG005', 'ERRO|BMG005: as notas das duas%', pg_temp.juntar(v_u, b, a));
  PERFORM pg_temp.ver('8n as recusas não arquivaram nenhuma', '2', (SELECT count(*) FROM public.bmg_contactos WHERE id IN (a, b) AND deleted_at IS NULL)::text);
  PERFORM pg_temp.ver('8o T junta quando a lead é de quem fica (não muda de pessoa)', 'OK|%', pg_temp.juntar(v_t, a, b, '{"notas": "fica"}'));
  PERFORM pg_temp.ver('8p a marca «distintas» do próprio par saiu', '0', (SELECT count(*) FROM public.bmg_contacto_distintos WHERE a IN (a_id, b_id))::text);
  PERFORM pg_temp.ver('8q authenticated não lê as tabelas novas', 'ERRO|%permission denied%ERRO|%permission denied%',
    pg_temp.como(v_u, 'SELECT count(*)::text FROM public.bmg_contacto_alias') || pg_temp.como(v_u, 'SELECT count(*)::text FROM public.bmg_contacto_distintos'));

  -- ======================================================================================== 9. resolver sem aliases: igual ao de antes
  DELETE FROM public.bmg_contacto_alias;
  x := public.bmg_contacto_resolver(o_g, 'Regressa Teste Um', 'regressa@exemplo.pt', '913555851', 'Ent Reg', NULL, 'Gestor', 'lead', false, NULL);
  PERFORM pg_temp.ver('9a cria com a origem da fonte', 'lead|regressa@exemplo.pt', (SELECT origem || '|' || email FROM public.bmg_contactos WHERE id = x));
  y := public.bmg_contacto_resolver(o_g, 'Nome Diferente', 'regressa@exemplo.pt', NULL, NULL, NULL, NULL, 'edificio', false, NULL);
  PERFORM pg_temp.ver('9b email → a mesma; fonte não dona não reescreve', x || '|Regressa Teste Um',
    y::text || '|' || (SELECT nome FROM public.bmg_contactos WHERE id = x));
  PERFORM pg_temp.ver('9c telefone → a mesma', x::text, public.bmg_contacto_resolver(o_g, 'Nome Diferente', 'outro.reg@exemplo.pt', '+351913555851', NULL, NULL, NULL, 'lead', false, NULL)::text);
  PERFORM pg_temp.ver('9d só nome + entidade → a mesma', x::text, public.bmg_contacto_resolver(o_g, 'regressa teste  um', NULL, NULL, 'ENT REG', NULL, NULL, 'edificio', false, NULL)::text);
  PERFORM pg_temp.ver('9e só nome, outra entidade → pessoa nova', 'true', (public.bmg_contacto_resolver(o_g, 'Regressa Teste Um', NULL, NULL, 'Outra Ent', NULL, NULL, 'edificio', false, NULL) <> x)::text);
  y := public.bmg_contacto_resolver(o_g, 'Regressa Corrigida', 'regressa2@exemplo.pt', '913555851', NULL, NULL, NULL, 'lead', false, x);
  PERFORM pg_temp.ver('9f a fonte dona (mesmo campo e origem) reescreve', x || '|Regressa Corrigida|regressa2@exemplo.pt',
    y::text || '|' || (SELECT nome || '|' || email FROM public.bmg_contactos WHERE id = x));
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
