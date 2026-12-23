-- ============================================================================================================================
-- Teste: «CRM → Pessoas» das empresas BMG, fatia B — migração 20270169100000 (bmg_guardar_pessoa, bmg_ligar_pessoa,
-- bmg_desligar_pessoa, bmg_registar_contacto, bmg_apagar_pessoa e o acréscimo de bmg_ler_pessoas: manual, pode_editar, eventos,
-- entidades, decisor_cargo/edifício da lead).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr (com a migração já aplicada):
--   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Cria leads [TESTE] LD-2099-99xx (demo) e usa um edifício da BMGest.
-- U = super_admin (todas as bmg.*); T = tbento@bmg-services.pt (Comercial: bmg.edificios.editar e bmg.comercial.ver, SEM
-- bmg.comercial.editar); N = compras@bmlar.pt (sem bmg.*).
-- Resultado (último SELECT): json { falhas, ok, ms_leitura_bmgest, linhas: [caso | esperado | obtido | resultado] }.
-- ============================================================================================================================
BEGIN;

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

-- o jsonb devolvido por uma chamada OK (NULL se deu erro)
CREATE FUNCTION pg_temp.j(p text) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT CASE WHEN p LIKE 'OK|%' THEN substr(p, 4)::jsonb END
$f$;

-- a pessoa p de bmg_ler_pessoas(org) lida por u
CREATE FUNCTION pg_temp.pessoa(p_auth uuid, p_org uuid, p_id uuid) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como(p_auth, format('SELECT public.bmg_ler_pessoas(%L)::text', p_org));
  IF w NOT LIKE 'OK|%' THEN RETURN jsonb_build_object('erro', w); END IF;
  RETURN (SELECT x FROM jsonb_array_elements(substr(w, 4)::jsonb -> 'pessoas') x WHERE x ->> 'id' = p_id::text);
END;
$f$;

INSERT INTO ctx VALUES
  ('U',      '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- super_admin (auth)
  ('T',      '83b25d86-0926-4052-b043-bde99e27d277'),   -- tbento@bmg-services.pt (auth): edificios.editar, sem comercial.editar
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
  v_l1 uuid;      -- lead de teste 1 (contacto «Cliente Lead Teste»)
  v_l2 uuid;      -- lead de teste 2
  v_ed uuid;      -- edifício da BMGest
  v_pl uuid;      -- a pessoa criada pela lead 1 (origem lead)
  v_p1 uuid;      -- pessoa manual
  v_p2 uuid;
  v_p3 uuid;
  v_pc uuid;      -- pessoa da BMClean
  v_lig uuid;
  v_lig2 uuid;
  v_staff_email text;
  v_staff_nome text;
  w text;
  d jsonb;
  x jsonb;
  t0 timestamptz;
BEGIN
  -- ======================================================================================== 0. preparação
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, contacto_funcao, email, decisor_cargo, r1_em, visita_em, demo)
  VALUES (o_g, 'LD-2099-9911', '[TESTE] Escrita Pessoas', 'Cliente Lead Teste', 'Diretor geral', 'cliente.lead.teste@exemplo.pt', 'CEO',
          public.bmg_hoje() - 3, public.bmg_hoje() + 5, true)
  RETURNING id INTO v_l1;
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, email, demo)
  VALUES (o_g, 'LD-2099-9912', '[TESTE] Escrita Pessoas 2', 'Outro Cliente L2', 'outro.l2.teste@exemplo.pt', true)
  RETURNING id INTO v_l2;
  INSERT INTO public.bmg_op_historico (oportunidade_id, organization_id, tipo, texto, etapa_de, etapa_para, em, demo)
  VALUES (v_l1, o_g, 'etapa', 'teste', 'entrada', 'mql', now() - interval '2 days', true);
  SELECT l.contacto_id INTO v_pl FROM public.bmg_contacto_ligacoes l WHERE l.oportunidade_id = v_l1 AND l.origem_campo = 'lead.contacto';
  SELECT e.id INTO v_ed FROM public.bmg_edificios e WHERE e.organization_id = o_g AND e.deleted_at IS NULL ORDER BY e.created_at LIMIT 1;
  SELECT lower(btrim(u.email)), u.name INTO v_staff_email, v_staff_nome FROM public.anew_users u WHERE u.auth_user_id = v_t;
  PERFORM pg_temp.ver('0a preparação: lead 1 com pessoa (origem lead) e edifício da BMGest', 'true',
    (v_pl IS NOT NULL AND v_ed IS NOT NULL AND (SELECT origem FROM public.bmg_contactos WHERE id = v_pl) = 'lead')::text);
  PERFORM pg_temp.ver('0b códigos BMG17x não usados por outras funções', '0',
    (SELECT count(*) FROM pg_proc WHERE prosrc ~ 'BMG17[0-5]' AND proname NOT IN
       ('bmg_guardar_pessoa', 'bmg_ligar_pessoa', 'bmg_desligar_pessoa', 'bmg_registar_contacto', 'bmg_apagar_pessoa',
        'bmg_contacto_ligar_manual', 'bmg_contacto_alvo', 'bmg_importar_pessoas', 'bmg_convidar_pessoa_portal',
        'bmg_juntar_pessoas', 'bmg_marcar_pessoas_distintas'))::text);

  -- ======================================================================================== 1. bmg_guardar_pessoa
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'organization_id', o_g, 'nome', '  Ana Teste Escrita ', 'email', '  Ana.Teste.Escrita@Exemplo.PT ', 'telefone', '+351 913 000 111',
         'entidade', 'Condomínio Teste', 'cargo', 'Administradora', 'notas', 'Prefere email')));
  v_p1 := (pg_temp.j(w) ->> 'id')::uuid;
  PERFORM pg_temp.ver('1a U cria pessoa (criada=true)', 'true', (pg_temp.j(w) ->> 'criada'));
  PERFORM pg_temp.ver('1b guardada normalizada, origem manual', 'Ana Teste Escrita|ana.teste.escrita@exemplo.pt|913000111|manual',
    (SELECT nome || '|' || email || '|' || telefone_norm || '|' || origem FROM public.bmg_contactos WHERE id = v_p1));
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'organization_id', o_g, 'nome', 'Outra Ana', 'email', 'ANA.TESTE.ESCRITA@exemplo.pt')));
  PERFORM pg_temp.ver('1c email duplicado → BMG171 com o id no DETAIL', 'ERRO|BMG171%#' || v_p1, w);
  PERFORM pg_temp.ver('1d email inválido → BMG005', 'ERRO|BMG005: email inválido%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_g, 'nome', 'X', 'email', 'sem-arroba'))));
  PERFORM pg_temp.ver('1e nome vazio → BMG005', 'ERRO|BMG005: nome é obrigatório%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_g, 'nome', '   '))));
  PERFORM pg_temp.ver('1f colaborador pelo email → BMG170', 'ERRO|BMG170%email%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_g, 'nome', 'Cliente Qualquer', 'email', v_staff_email))));
  PERFORM pg_temp.ver('1g colaborador só pelo nome → BMG170', 'ERRO|BMG170%nome%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_g, 'nome', v_staff_nome))));
  PERFORM pg_temp.ver('1h N sem permissões → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_g, 'nome', 'Sem Permissão'))));
  PERFORM pg_temp.ver('1i sem sessão → BMG001', 'ERRO|BMG001%',
    pg_temp.como(NULL, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_g, 'nome', 'Sem Sessão'))));
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', v_p1, 'cargo', 'Gestora de contrato', 'notas', NULL)));
  PERFORM pg_temp.ver('1j U edita só as chaves enviadas (cargo; notas limpas; resto igual)', 'false|Gestora de contrato|<sem>|ana.teste.escrita@exemplo.pt',
    (pg_temp.j(w) ->> 'criada') || '|' || (SELECT cargo || '|' || coalesce(notas, '<sem>') || '|' || email FROM public.bmg_contactos WHERE id = v_p1));
  PERFORM pg_temp.ver('1k editar para o email de outra pessoa → BMG171', 'ERRO|BMG171%#' || v_pl,
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', v_p1, 'email', 'cliente.lead.teste@exemplo.pt'))));
  PERFORM pg_temp.ver('1l T (só edificios.editar) edita os dados da pessoa', 'OK|%',
    pg_temp.como(v_t, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', v_p1, 'entidade', 'Condomínio Teste (T)'))));
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'nome', 'Bruno Decisor Teste', 'email', 'bruno.decisor.teste@exemplo.pt',
         'ligar', jsonb_build_object('oportunidade_id', v_l1, 'papel', 'decisor', 'influencia', 'decide'))));
  v_p2 := (pg_temp.j(w) ->> 'id')::uuid;
  PERFORM pg_temp.ver('1m criar já ligada (org vem da lead): ligação manual decisor/decide', 'BMGEST|decisor|decide|<manual>',
    (SELECT CASE WHEN c.organization_id = o_g THEN 'BMGEST' END || '|' || l.papel || '|' || l.influencia || '|' || coalesce(l.origem_campo, '<manual>')
       FROM public.bmg_contacto_ligacoes l JOIN public.bmg_contactos c ON c.id = l.contacto_id WHERE l.contacto_id = v_p2 AND l.oportunidade_id = v_l1));
  w := pg_temp.como(v_t, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'nome', 'Pessoa Do T', 'email', 'pessoa.do.t@exemplo.pt', 'ligar', jsonb_build_object('oportunidade_id', v_l1, 'papel', 'contacto'))));
  PERFORM pg_temp.ver('1n T criar ligada a lead → BMG002 e a pessoa não fica', 'ERRO|BMG002%|0',
    w || '|' || (SELECT count(*) FROM public.bmg_contactos WHERE email = 'pessoa.do.t@exemplo.pt'));
  w := pg_temp.como(v_t, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'nome', 'Porteiro Teste', 'telefone', '219 000 222', 'ligar', jsonb_build_object('edificio_id', v_ed, 'papel', 'porteiro'))));
  v_p3 := (pg_temp.j(w) ->> 'id')::uuid;
  PERFORM pg_temp.ver('1o T criar ligada a edifício', 'porteiro|porteiro',
    (pg_temp.j(w) -> 'ligacao' ->> 'papel') || '|' || (pg_temp.j(w) -> 'ligacao' ->> 'papel_efetivo'));
  PERFORM pg_temp.ver('1p organization_id ≠ empresa do alvo → BMG174', 'ERRO|BMG174%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object(
      'organization_id', o_c, 'nome', 'Cruzada', 'ligar', jsonb_build_object('oportunidade_id', v_l1, 'papel', 'contacto')))));
  PERFORM pg_temp.ver('1q cargo com 121 caracteres → BMG005', 'ERRO|BMG005%cargo%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', v_p1, 'cargo', repeat('x', 121)))));
  PERFORM pg_temp.ver('1r origem não se altera → BMG005', 'ERRO|BMG005: origem%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', v_p1, 'origem', 'lead'))));
  PERFORM pg_temp.ver('1s pessoa inexistente → BMG004', 'ERRO|BMG004%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', gen_random_uuid(), 'nome', 'X'))));
  -- comportamento documentado: numa pessoa criada pela lead, reeditar os campos de contacto da lead reescreve a edição manual
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', v_pl, 'nome', 'Nome Editado À Mão')));
  PERFORM pg_temp.ver('1t edição manual na pessoa da lead fica', 'Nome Editado À Mão', (SELECT nome FROM public.bmg_contactos WHERE id = v_pl));
  UPDATE public.bmg_oportunidades SET contacto_funcao = 'Diretora geral' WHERE id = v_l1;
  PERFORM pg_temp.ver('1u (documentado) reeditar a lead reescreve o nome da pessoa criada pela lead', 'Cliente Lead Teste',
    (SELECT nome FROM public.bmg_contactos WHERE id = v_pl));
  -- e a pessoa manual não é reescrita: lead com o mesmo email e outro nome
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, email, demo)
  VALUES (o_g, 'LD-2099-9913', '[TESTE] Mesmo email', 'Nome Da Lead Diferente', 'ana.teste.escrita@exemplo.pt', true);
  PERFORM pg_temp.ver('1v pessoa manual: lead com o mesmo email junta-se sem mudar o nome', 'Ana Teste Escrita|1',
    (SELECT nome || '|' || (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE contacto_id = v_p1 AND origem_campo = 'lead.contacto')
       FROM public.bmg_contactos WHERE id = v_p1));

  -- ======================================================================================== 2. bmg_ligar_pessoa
  w := pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'contacto_id', v_p1, 'oportunidade_id', v_l2, 'papel', 'gestor', 'influencia', 'filtra')));
  v_lig := (pg_temp.j(w) ->> 'ligacao_id')::uuid;
  PERFORM pg_temp.ver('2a U liga (criada, gestor/filtra)', 'true|gestor|filtra|lead',
    (pg_temp.j(w) ->> 'criada') || '|' || (pg_temp.j(w) ->> 'papel') || '|' || (pg_temp.j(w) ->> 'influencia') || '|' || (pg_temp.j(w) ->> 'tipo'));
  w := pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'contacto_id', v_p1, 'oportunidade_id', v_l2, 'papel', 'decisor', 'nota', 'Assina os contratos')));
  PERFORM pg_temp.ver('2b ligar outra vez atualiza a mesma (influência mantida)', 'false|decisor|filtra|Assina os contratos|true',
    (pg_temp.j(w) ->> 'criada') || '|' || (pg_temp.j(w) ->> 'papel') || '|' || (pg_temp.j(w) ->> 'influencia') || '|' || (pg_temp.j(w) ->> 'nota')
    || '|' || ((pg_temp.j(w) ->> 'ligacao_id')::uuid = v_lig)::text);
  PERFORM pg_temp.ver('2c papel inválido → BMG005', 'ERRO|BMG005: papel inválido%',
    pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'oportunidade_id', v_l2, 'papel', 'chefe'))));
  PERFORM pg_temp.ver('2d influência inválida → BMG005', 'ERRO|BMG005: influência inválida%',
    pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'oportunidade_id', v_l2, 'influencia', 'manda'))));
  PERFORM pg_temp.ver('2e lead e edifício ao mesmo tempo → BMG005', 'ERRO|BMG005%só um%',
    pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'oportunidade_id', v_l2, 'edificio_id', v_ed, 'papel', 'contacto'))));
  PERFORM pg_temp.ver('2f T liga a lead → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_t, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'oportunidade_id', v_l2, 'papel', 'contacto'))));
  w := pg_temp.como(v_t, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'edificio_id', v_ed, 'papel', 'condomino')));
  v_lig2 := (pg_temp.j(w) ->> 'ligacao_id')::uuid;
  PERFORM pg_temp.ver('2g T liga a edifício', 'true|edificio', (pg_temp.j(w) ->> 'criada') || '|' || (pg_temp.j(w) ->> 'tipo'));
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_c, 'nome', 'Pessoa BMClean Teste')));
  v_pc := (pg_temp.j(w) ->> 'id')::uuid;
  PERFORM pg_temp.ver('2h pessoa da BMClean ligada a lead da BMGest → BMG174', 'ERRO|BMG174%',
    pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_pc, 'oportunidade_id', v_l1, 'papel', 'contacto'))));
  w := pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_pl, 'oportunidade_id', v_l1, 'papel', 'contacto', 'nota', 'manual por cima')));
  PERFORM pg_temp.ver('2i manual mais fraca que a de campo: papel_efetivo fica o do campo (decisor)', 'contacto|decisor|["lead.contacto", "manual"]',
    (pg_temp.j(w) ->> 'papel') || '|' || (pg_temp.j(w) ->> 'papel_efetivo') || '|' || (pg_temp.j(w) -> 'origens')::text);
  PERFORM pg_temp.ver('2j a ligação de campo não mudou', 'decisor|<sem>',
    (SELECT papel || '|' || coalesce(nota, '<sem>') FROM public.bmg_contacto_ligacoes WHERE oportunidade_id = v_l1 AND origem_campo = 'lead.contacto'));
  PERFORM pg_temp.ver('2k N → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'edificio_id', v_ed, 'papel', 'contacto'))));
  PERFORM pg_temp.ver('2l criar ligação sem papel → BMG005', 'ERRO|BMG005: papel é obrigatório%',
    pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p3, 'oportunidade_id', v_l2))));

  -- ======================================================================================== 3. bmg_desligar_pessoa
  PERFORM pg_temp.ver('3a ligação de campo (lead.contacto) → BMG172 «mude o contacto na lead»', 'ERRO|BMG172%mude o contacto na lead%',
    pg_temp.como(v_u, format('SELECT public.bmg_desligar_pessoa(%L)::text',
      (SELECT id FROM public.bmg_contacto_ligacoes WHERE oportunidade_id = v_l1 AND origem_campo = 'lead.contacto'))));
  PERFORM pg_temp.ver('3b T desliga ligação manual a lead → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_t, format('SELECT public.bmg_desligar_pessoa(%L)::text', v_lig)));
  w := pg_temp.como(v_u, format('SELECT public.bmg_desligar_pessoa(%L)::text', v_lig));
  PERFORM pg_temp.ver('3c U desliga a manual (pessoa manual fica)', 'false|0',
    (pg_temp.j(w) ->> 'pessoa_removida') || '|' || (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE id = v_lig));
  PERFORM pg_temp.ver('3d ligação inexistente → BMG004', 'ERRO|BMG004%',
    pg_temp.como(v_u, format('SELECT public.bmg_desligar_pessoa(%L)::text', gen_random_uuid())));
  IF EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes WHERE origem_campo = 'lead.ganha') THEN
    PERFORM pg_temp.ver('3e a cópia lead.ganha desliga-se', 'OK|%',
      pg_temp.como(v_u, format('SELECT public.bmg_desligar_pessoa(%L)::text',
        (SELECT id FROM public.bmg_contacto_ligacoes WHERE origem_campo = 'lead.ganha' ORDER BY created_at LIMIT 1))));
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes WHERE origem_campo IN ('edificio.admin', 'edificio.contacto')) THEN
    PERFORM pg_temp.ver('3f ligação de campo do edifício → BMG172 «no edifício»', 'ERRO|BMG172%no edifício%',
      pg_temp.como(v_u, format('SELECT public.bmg_desligar_pessoa(%L)::text',
        (SELECT id FROM public.bmg_contacto_ligacoes WHERE origem_campo IN ('edificio.admin', 'edificio.contacto') ORDER BY created_at LIMIT 1))));
  END IF;

  -- ======================================================================================== 4. bmg_registar_contacto
  w := pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object(
         'contacto_id', v_p1, 'canal', 'telefone', 'em', now() - interval '1 hour', 'resumo', 'Ligou a pedir orçamento',
         'proximo_passo', 'Enviar proposta', 'proximo_em', public.bmg_hoje() + 2)));
  PERFORM pg_temp.ver('4a U regista contacto geral (por_nome preenchido)', 'OK|%', w);
  PERFORM pg_temp.ver('4b por_nome = nome do utilizador', 'true',
    (SELECT r.por_nome IS NOT NULL FROM public.bmg_contacto_registos r WHERE r.id = (pg_temp.j(w) ->> 'id')::uuid)::text);
  PERFORM pg_temp.ver('4c data futura → BMG005', 'ERRO|BMG005%futura%',
    pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'canal', 'email', 'em', now() + interval '1 day', 'resumo', 'x'))));
  PERFORM pg_temp.ver('4d canal inválido → BMG005', 'ERRO|BMG005: canal%',
    pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'canal', 'pombo', 'resumo', 'x'))));
  PERFORM pg_temp.ver('4e sobre lead não ligada → BMG175', 'ERRO|BMG175%',
    pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'oportunidade_id', v_l2, 'canal', 'email', 'resumo', 'x'))));
  w := pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p2, 'oportunidade_id', v_l1, 'canal', 'reuniao', 'resumo', 'Reunião sobre a proposta')));
  PERFORM pg_temp.ver('4f sobre lead ligada (manual)', 'OK|%', w);
  PERFORM pg_temp.ver('4g T regista sobre lead → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_t, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p2, 'oportunidade_id', v_l1, 'canal', 'email', 'resumo', 'x'))));
  PERFORM pg_temp.ver('4h T regista contacto geral', 'OK|%',
    pg_temp.como(v_t, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p3, 'canal', 'visita', 'resumo', 'Visita ao edifício'))));
  PERFORM pg_temp.ver('4i T regista sobre edifício ligado', 'OK|%',
    pg_temp.como(v_t, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p3, 'edificio_id', v_ed, 'canal', 'telefone', 'resumo', 'Ligou da portaria'))));
  PERFORM pg_temp.ver('4j resumo vazio → BMG005', 'ERRO|BMG005: resumo%',
    pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'canal', 'email', 'resumo', ' '))));
  PERFORM pg_temp.ver('4k próximo passo antes do contacto → BMG005', 'ERRO|BMG005%próximo passo%',
    pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'canal', 'email', 'resumo', 'x', 'proximo_em', public.bmg_hoje() - 10))));
  PERFORM pg_temp.ver('4l N → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'canal', 'email', 'resumo', 'x'))));

  -- ======================================================================================== 5. leitura (acréscimos)
  t0 := clock_timestamp();
  w := pg_temp.como(v_u, format('SELECT public.bmg_ler_pessoas(%L)::text', o_g));
  INSERT INTO ctx VALUES ('ms', round(extract(epoch FROM clock_timestamp() - t0) * 1000)::text);
  d := pg_temp.j(w);
  PERFORM pg_temp.ver('5a U lê a BMGest', 'OK|%', left(w, 10));
  x := (SELECT p FROM jsonb_array_elements(d -> 'pessoas') p WHERE p ->> 'id' = v_pl::text);
  PERFORM pg_temp.ver('5b ligação à lead: manual {id,papel,nota}, pode_editar, decisor_cargo, edificio_id', 'true|contacto|manual por cima|true|CEO|true',
    (SELECT (l -> 'manual' ->> 'id' IS NOT NULL)::text || '|' || (l -> 'manual' ->> 'papel') || '|' || (l -> 'manual' ->> 'nota') || '|'
            || (l ->> 'pode_editar') || '|' || (l ->> 'decisor_cargo') || '|' || (l ? 'edificio_id' AND l ? 'edificio_nome')::text
       FROM jsonb_array_elements(x -> 'ligacoes') l WHERE l ->> 'id' = v_l1::text));
  PERFORM pg_temp.ver('5c eventos da lead: entrada, etapa (MQL), R1 passada; visita futura fora', 'true|true|true|false',
    (EXISTS (SELECT 1 FROM jsonb_array_elements(x -> 'eventos') e WHERE e ->> 'tipo' = 'Entrada' AND e ->> 'tom' = 'marco'
                AND e ->> 'texto' LIKE 'Lead «[TESTE] Escrita Pessoas» criada%'))::text || '|'
    || (EXISTS (SELECT 1 FROM jsonb_array_elements(x -> 'eventos') e WHERE e ->> 'tipo' = 'Etapa' AND e ->> 'texto' LIKE '%em «MQL»'))::text || '|'
    || (EXISTS (SELECT 1 FROM jsonb_array_elements(x -> 'eventos') e WHERE e ->> 'tipo' = 'Reunião' AND e ->> 'em' = (public.bmg_hoje() - 3)::text
                AND e ->> 'tom' = 'contacto'))::text || '|'
    || (EXISTS (SELECT 1 FROM jsonb_array_elements(x -> 'eventos') e WHERE e ->> 'tipo' = 'Visita'))::text);
  PERFORM pg_temp.ver('5d eventos por ordem (mais recente primeiro)', 'true',
    (SELECT bool_and(a.ok) IS NOT FALSE FROM (
       SELECT (lag(CASE WHEN length(e ->> 'em') = 10 THEN ((e ->> 'em')::date)::timestamp AT TIME ZONE 'Europe/Lisbon' ELSE (e ->> 'em')::timestamptz END)
                 OVER (ORDER BY o) >= CASE WHEN length(e ->> 'em') = 10 THEN ((e ->> 'em')::date)::timestamp AT TIME ZONE 'Europe/Lisbon' ELSE (e ->> 'em')::timestamptz END) AS ok
         FROM jsonb_array_elements(x -> 'eventos') WITH ORDINALITY q(e, o)) a WHERE a.ok IS NOT NULL)::text);
  x := (SELECT p FROM jsonb_array_elements(d -> 'pessoas') p WHERE p ->> 'id' = v_p1::text);
  PERFORM pg_temp.ver('5e contacto registado nos eventos (tom contacto, com próximo passo) e n_registos', 'true|1',
    (EXISTS (SELECT 1 FROM jsonb_array_elements(x -> 'eventos') e WHERE e ->> 'tipo' = 'Telefone' AND e ->> 'tom' = 'contacto'
               AND e ->> 'texto' = 'Ligou a pedir orçamento · Próximo passo: Enviar proposta'))::text || '|' || (x ->> 'n_registos'));
  PERFORM pg_temp.ver('5f entidades: a da ficha + a lead (contacto) + o edifício ligado, sem repetidos', 'true|true|true',
    ((x -> 'entidades') ? 'Condomínio Teste (T)')::text || '|' || ((x -> 'entidades') ? '[TESTE] Mesmo email')::text || '|'
    || ((x -> 'entidades') ? (SELECT nome FROM public.bmg_edificios WHERE id = v_ed))::text);
  PERFORM pg_temp.ver('5g cada pessoa tem eventos e entidades em lista', '0',
    (SELECT count(*) FROM jsonb_array_elements(d -> 'pessoas') p
      WHERE jsonb_typeof(p -> 'eventos') <> 'array' OR jsonb_typeof(p -> 'entidades') <> 'array')::text);
  PERFORM pg_temp.ver('5h tons só marco|contacto|portal|ocorrencia', '0',
    (SELECT count(*) FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_array_elements(p -> 'eventos') e
      WHERE e ->> 'tom' NOT IN ('marco', 'contacto', 'portal', 'ocorrencia'))::text);
  IF EXISTS (SELECT 1 FROM public.bmg_contactos c JOIN public.bmg_portal_pedidos pd ON pd.utilizador_id = c.portal_utilizador_id
              WHERE c.organization_id = o_g AND c.deleted_at IS NULL) THEN
    PERFORM pg_temp.ver('5i U (portal.gerir) vê pedidos do portal (ocorrencia) e eventos do portal', 'true|true',
      (EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_array_elements(p -> 'eventos') e WHERE e ->> 'tom' = 'ocorrencia'))::text || '|'
      || (EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_array_elements(p -> 'eventos') e WHERE e ->> 'tom' = 'portal'))::text);
  END IF;
  -- T: comercial.ver sem comercial.editar, edificios.editar, sem portal.gerir
  w := pg_temp.como(v_t, format('SELECT public.bmg_ler_pessoas(%L)::text', o_g));
  d := pg_temp.j(w);
  PERFORM pg_temp.ver('5j T: ligações a leads pode_editar=false, a edifícios true', 'false|true',
    coalesce((SELECT bool_or((l ->> 'pode_editar')::boolean)::text FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_array_elements(p -> 'ligacoes') l WHERE l ->> 'tipo' = 'lead'), '<sem>')
    || '|' || coalesce((SELECT bool_and((l ->> 'pode_editar')::boolean)::text FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_array_elements(p -> 'ligacoes') l
                         WHERE l ->> 'tipo' = 'edificio' AND (SELECT organization_id FROM public.bmg_edificios WHERE id = (l ->> 'id')::uuid) = o_g), '<sem>'));
  -- T tem bmg.portal.gerir no papel «Comercial»: tira-se só dentro desta transação (ROLLBACK no fim) e relê-se
  BEGIN
    DELETE FROM public.anew_role_permissions rp
     USING public.anew_memberships m, public.anew_users u
     WHERE rp.role_id = m.role_id AND m.user_id = u.id AND u.auth_user_id = v_t AND m.organization_id = o_g
       AND rp.permission_code = 'bmg.portal.gerir';
    d := pg_temp.j(pg_temp.como(v_t, format('SELECT public.bmg_ler_pessoas(%L)::text', o_g)));
    PERFORM pg_temp.ver('5k T sem portal.gerir: permissoes.portal=false e nenhum evento do portal/pedido', 'false|0',
      (d -> 'permissoes' ->> 'portal') || '|'
      || (SELECT count(*) FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_array_elements(p -> 'eventos') e WHERE e ->> 'tom' IN ('portal', 'ocorrencia')));
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.ver('5k (não foi possível tirar portal.gerir ao papel de T)', 'saltado', 'saltado: ' || SQLERRM);
  END;
  PERFORM pg_temp.ver('5l BMClean (sem comercial): nenhum evento de lead', 'OK|0',
    pg_temp.como(v_u, format('SELECT (SELECT count(*) FROM jsonb_array_elements(public.bmg_ler_pessoas(%L) -> ''pessoas'') p, jsonb_array_elements(p -> ''eventos'') e WHERE e ->> ''tipo'' IN (''Entrada'', ''Etapa'', ''Reunião'', ''Proposta'', ''Follow-up'', ''Fecho'', ''Contrato''))::text', o_c)));

  -- ======================================================================================== 6. bmg_apagar_pessoa
  PERFORM pg_temp.ver('6a pessoa que é contacto de uma lead viva → BMG173', 'ERRO|BMG173%LD-2099-9911%',
    pg_temp.como(v_u, format('SELECT public.bmg_apagar_pessoa(%L)::text', v_pl)));
  IF EXISTS (SELECT 1 FROM public.bmg_contactos c JOIN public.bmg_portal_utilizadores u ON u.id = c.portal_utilizador_id
              WHERE c.deleted_at IS NULL AND u.estado <> 'revogado' AND u.anonimizado_em IS NULL AND c.organization_id = o_g) THEN
    PERFORM pg_temp.ver('6b pessoa com acesso ao portal em vigor → BMG173', 'ERRO|BMG173%portal%',
      pg_temp.como(v_u, format('SELECT public.bmg_apagar_pessoa(%L)::text',
        (SELECT c.id FROM public.bmg_contactos c JOIN public.bmg_portal_utilizadores u ON u.id = c.portal_utilizador_id
          WHERE c.deleted_at IS NULL AND u.estado <> 'revogado' AND u.anonimizado_em IS NULL AND c.organization_id = o_g LIMIT 1))));
  END IF;
  PERFORM pg_temp.ver('6c T apaga pessoa com ligação manual a lead → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_t, format('SELECT public.bmg_apagar_pessoa(%L)::text', v_p2)));
  PERFORM pg_temp.ver('6d N → BMG002', 'ERRO|BMG002%', pg_temp.como(v_n, format('SELECT public.bmg_apagar_pessoa(%L)::text', v_p3)));
  w := pg_temp.como(v_t, format('SELECT public.bmg_apagar_pessoa(%L)::text', v_p3));
  PERFORM pg_temp.ver('6e T apaga pessoa só com ligação manual a edifício (soft delete, ligação sai, registos ficam)', '1|true|0|2',
    (pg_temp.j(w) ->> 'ligacoes_removidas') || '|' || (SELECT (deleted_at IS NOT NULL)::text FROM public.bmg_contactos WHERE id = v_p3) || '|'
    || (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE contacto_id = v_p3) || '|'
    || (SELECT count(*) FROM public.bmg_contacto_registos WHERE contacto_id = v_p3));
  w := pg_temp.como(v_u, format('SELECT public.bmg_apagar_pessoa(%L)::text', v_p2));
  PERFORM pg_temp.ver('6f U apaga pessoa com ligação manual a lead', 'OK|%', w);
  PERFORM pg_temp.ver('6g apagada não aparece na leitura', '<null>', (pg_temp.pessoa(v_u, o_g, v_p2))::text);
  PERFORM pg_temp.ver('6h apagada já não se edita → BMG004', 'ERRO|BMG004%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('id', v_p2, 'nome', 'X'))));
  PERFORM pg_temp.ver('6i o email da apagada pode voltar a ser usado', 'OK|%',
    pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object('organization_id', o_g, 'nome', 'Bruno Outra Vez', 'email', 'bruno.decisor.teste@exemplo.pt'))));

  -- ======================================================================================== 7. privilégios
  PERFORM pg_temp.ver('7a authenticated não chama as auxiliares', 'ERRO|%permission denied%',
    pg_temp.como(v_u, format('SELECT public.bmg_contacto_ligar_manual(%L, ''{}''::jsonb)::text', v_p1)));
  PERFORM pg_temp.ver('7b anon não chama as RPC', 'false|false|false|false|false',
    has_function_privilege('anon', 'public.bmg_guardar_pessoa(jsonb)', 'EXECUTE')::text || '|' || has_function_privilege('anon', 'public.bmg_ligar_pessoa(jsonb)', 'EXECUTE')::text
    || '|' || has_function_privilege('anon', 'public.bmg_desligar_pessoa(uuid)', 'EXECUTE')::text || '|' || has_function_privilege('anon', 'public.bmg_registar_contacto(jsonb)', 'EXECUTE')::text
    || '|' || has_function_privilege('anon', 'public.bmg_apagar_pessoa(uuid)', 'EXECUTE')::text);
  PERFORM pg_temp.ver('7c authenticated continua sem escrever nas tabelas', 'ERRO|%permission denied%',
    pg_temp.como(v_u, format('UPDATE public.bmg_contactos SET nome = ''x'' WHERE id = %L RETURNING id::text', v_p1)));
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'ms_leitura_bmgest', (SELECT v FROM ctx WHERE k = 'ms'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
