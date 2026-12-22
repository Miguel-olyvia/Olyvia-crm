-- ============================================================================================================================
-- Teste: «CRM → Pessoas» das empresas BMG, fatia A — migração 20270169000000 (bmg_contactos, bmg_contacto_ligacoes,
-- bmg_contacto_registos, gatilhos de sincronização, carga inicial, bmg_ler_pessoas e o passo novo de bmg_fechar_lead).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr:  powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
--
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Usa os dados [DEMO] da BMGest (leads LD-…, edifícios e acessos do portal de demo).
-- U = conta super_admin (todas as permissões bmg.*); N = compras@bmlar.pt (sem bmg.* nas empresas BMG).
-- Os gatilhos correm em modo estrito (bmg.contactos_estrito = on): um erro na sincronização falha o caso em vez de ficar em WARNING.
-- Resultado (último SELECT): json { falhas, ok, resumo (contagens logo a seguir à carga), linhas: [caso | esperado | obtido | resultado] }.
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

INSERT INTO ctx VALUES
  ('U',      '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- super_admin (auth)
  ('N',      '3cd5ee04-4148-4fcd-96e5-91bddd317416'),   -- compras@bmlar.pt (auth), sem bmg.*
  ('BMGEST', 'bf3843c5-0dd3-4838-8ef9-7d4548ceec9c'),
  ('BMCLEAN','d6e58e5c-dcc8-4915-b674-ac5aaa384016');

-- o resumo logo a seguir à carga (antes dos casos que escrevem)
INSERT INTO ctx
SELECT 'resumo', jsonb_build_object(
  'pessoas_por_org', (SELECT jsonb_object_agg(coalesce(o.name, c.organization_id::text), c.n)
                        FROM (SELECT organization_id, count(*) n FROM public.bmg_contactos WHERE deleted_at IS NULL GROUP BY 1) c
                        LEFT JOIN public.anew_organizations o ON o.id = c.organization_id),
  'pessoas_por_origem', (SELECT jsonb_object_agg(origem, n) FROM (SELECT origem, count(*) n FROM public.bmg_contactos GROUP BY 1) x),
  'ligacoes', (SELECT count(*) FROM public.bmg_contacto_ligacoes),
  'ligacoes_por_campo', (SELECT jsonb_object_agg(coalesce(origem_campo, 'manual'), n)
                           FROM (SELECT origem_campo, count(*) n FROM public.bmg_contacto_ligacoes GROUP BY 1) x),
  'com_portal', (SELECT count(*) FROM public.bmg_contactos WHERE portal_utilizador_id IS NOT NULL),
  'fontes', jsonb_build_object('leads', (SELECT count(*) FROM public.bmg_oportunidades WHERE deleted_at IS NULL),
                               'edificios', (SELECT count(*) FROM public.bmg_edificios WHERE deleted_at IS NULL),
                               'portal', (SELECT count(*) FROM public.bmg_portal_utilizadores)))::text;

SELECT set_config('bmg.contactos_estrito', 'on', true);

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_n uuid := (SELECT v::uuid FROM ctx WHERE k = 'N');
  o_g uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMGEST');
  o_c uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMCLEAN');
  v_op uuid;
  v_op2 uuid;
  v_ed uuid;
  v_pu uuid;
  v_c uuid;
  v_staff text;
  w text;
  d jsonb;
BEGIN
  -- ======================================================================================== 1. carga inicial
  PERFORM pg_temp.ver('1a há pessoas na BMGest', 'true',
    ((SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL) > 0)::text);
  PERFORM pg_temp.ver('1b nenhum colaborador entrou como pessoa', '0',
    (SELECT count(*) FROM public.bmg_contactos c WHERE c.deleted_at IS NULL
        AND public.bmg_contacto_interno(c.organization_id, c.email, c.telefone, c.nome))::text);
  PERFORM pg_temp.ver('1c nenhum nome de edifício entrou como pessoa', '0',
    (SELECT count(*) FROM public.bmg_contactos c WHERE c.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.organization_id = c.organization_id AND e.deleted_at IS NULL
                     AND public.bmg_contacto_norm(e.nome) = c.nome_norm))::text);
  PERFORM pg_temp.ver('1d cada lead viva tem a pessoa do contacto (salvo internos)', '0',
    (SELECT count(*) FROM public.bmg_oportunidades o WHERE o.deleted_at IS NULL
        AND NOT public.bmg_contacto_interno(o.organization_id, o.email, o.telefone, o.contacto_nome)
        AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.oportunidade_id = o.id AND l.origem_campo = 'lead.contacto'))::text);
  PERFORM pg_temp.ver('1e emails guardados normalizados', '0',
    (SELECT count(*) FROM public.bmg_contactos WHERE email IS NOT NULL AND email <> lower(btrim(email)))::text);
  PERFORM pg_temp.ver('1f não há dois com o mesmo telefone normalizado na empresa', '0',
    (SELECT count(*) FROM (SELECT organization_id, telefone_norm FROM public.bmg_contactos
                            WHERE deleted_at IS NULL AND length(telefone_norm) >= 6 GROUP BY 1, 2 HAVING count(*) > 1) x)::text);
  -- [DEMO] Torre Picoas: o mesmo email na lead e no portal = uma pessoa, com o acesso ao portal
  IF EXISTS (SELECT 1 FROM public.bmg_portal_utilizadores WHERE email = 'demo.followup@exemplo.pt') THEN
    PERFORM pg_temp.ver('1g lead + portal pelo email = uma pessoa com portal', '1|true',
      (SELECT count(*) || '|' || bool_and(portal_utilizador_id IS NOT NULL) FROM public.bmg_contactos WHERE email = 'demo.followup@exemplo.pt'));
  END IF;
  -- [DEMO] Residência Sénior Restelo (lead ganha): a pessoa da lead é o contacto do edifício (pelo telefone), com a ligação copiada
  SELECT c.id INTO v_c FROM public.bmg_contactos c WHERE c.email = 'demo.ganha@exemplo.pt';
  IF v_c IS NOT NULL THEN
    PERFORM pg_temp.ver('1h lead ganha: lead.contacto + edificio.contacto + lead.ganha na mesma pessoa', 'edificio.contacto,lead.contacto,lead.ganha',
      (SELECT string_agg(origem_campo, ',' ORDER BY origem_campo) FROM public.bmg_contacto_ligacoes WHERE contacto_id = v_c));
    PERFORM pg_temp.ver('1i «Nome · cargo» do edifício não muda o nome da pessoa', 'Miguel Sampaio',
      (SELECT nome FROM public.bmg_contactos WHERE id = v_c));
  END IF;

  -- ======================================================================================== 2. gatilho da lead
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, contacto_funcao, email, demo)
  VALUES (o_g, 'LD-2099-9901', '[TESTE] Empresa Contactos', 'Teste Pessoa', 'CEO', '  Teste.Pessoa@Exemplo.PT ', true)
  RETURNING id INTO v_op;
  PERFORM pg_temp.ver('2a lead nova cria a pessoa (email normalizado, decisor)', 'Teste Pessoa|teste.pessoa@exemplo.pt|decisor|lead',
    (SELECT c.nome || '|' || c.email || '|' || l.papel || '|' || c.origem FROM public.bmg_contacto_ligacoes l
       JOIN public.bmg_contactos c ON c.id = l.contacto_id WHERE l.oportunidade_id = v_op AND l.origem_campo = 'lead.contacto'));
  UPDATE public.bmg_oportunidades SET telefone = '+351 912 000 001' WHERE id = v_op;
  PERFORM pg_temp.ver('2b telefone acrescentado à mesma pessoa (normalizado sem 351)', '+351 912 000 001|912000001',
    (SELECT c.telefone || '|' || c.telefone_norm FROM public.bmg_contactos c WHERE c.email = 'teste.pessoa@exemplo.pt'));
  UPDATE public.bmg_oportunidades SET contacto_funcao = 'Administradora de condomínios', decisor_cargo = 'CFO' WHERE id = v_op;
  PERFORM pg_temp.ver('2c papel pela função (administra…)', 'administrador',
    (SELECT papel FROM public.bmg_contacto_ligacoes WHERE oportunidade_id = v_op AND origem_campo = 'lead.contacto'));
  UPDATE public.bmg_oportunidades SET contacto_nome = 'Outra Pessoa', email = 'outra@exemplo.pt', telefone = NULL WHERE id = v_op;
  PERFORM pg_temp.ver('2d outra pessoa no campo: a ligação muda e a antiga (órfã) sai', 'Outra Pessoa|0',
    (SELECT c.nome || '|' || (SELECT count(*) FROM public.bmg_contactos WHERE email = 'teste.pessoa@exemplo.pt')
       FROM public.bmg_contacto_ligacoes l JOIN public.bmg_contactos c ON c.id = l.contacto_id
      WHERE l.oportunidade_id = v_op AND l.origem_campo = 'lead.contacto'));
  -- email inválido: a pessoa fica sem email e a escrita da lead não falha
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, email, demo)
  VALUES (o_g, 'LD-2099-9902', '[TESTE] Email inválido', 'Sem Arroba', 'sem-arroba', true) RETURNING id INTO v_op2;
  PERFORM pg_temp.ver('2e email inválido: pessoa sem email', 'Sem Arroba|<sem>',
    (SELECT c.nome || '|' || coalesce(c.email, '<sem>') FROM public.bmg_contacto_ligacoes l JOIN public.bmg_contactos c ON c.id = l.contacto_id
      WHERE l.oportunidade_id = v_op2));
  -- colaborador como contacto (pelo email): não entra
  SELECT lower(btrim(u.email)) INTO v_staff FROM public.anew_users u
    JOIN public.anew_memberships m ON m.user_id = u.id AND m.role_is_client IS NOT TRUE
   WHERE m.organization_id IN (SELECT public.bmg_orgs_ambito(o_g)) AND u.deleted_at IS NULL AND public.bmg_contacto_email(u.email) IS NOT NULL
   LIMIT 1;
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, email, demo)
  VALUES (o_g, 'LD-2099-9903', '[TESTE] Interno', 'Colega Interno', v_staff, true) RETURNING id INTO v_op2;
  PERFORM pg_temp.ver('2f colaborador (email) não entra', '0|0',
    (SELECT (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE oportunidade_id = v_op2) || '|'
            || (SELECT count(*) FROM public.bmg_contactos WHERE email = v_staff)));

  -- ======================================================================================== 3. gatilho do edifício
  SELECT e.id INTO v_ed FROM public.bmg_edificios e
   WHERE e.organization_id = o_g AND e.deleted_at IS NULL AND e.admin_nome IS NOT NULL AND e.contacto_nome IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.edificio_id = e.id AND l.origem_campo = 'edificio.admin')
   ORDER BY e.created_at LIMIT 1;
  IF v_ed IS NOT NULL THEN
    UPDATE public.bmg_edificios SET admin_nome = nome WHERE id = v_ed;
    PERFORM pg_temp.ver('3a administrador = nome do edifício: a ligação sai', '0',
      (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE edificio_id = v_ed AND origem_campo = 'edificio.admin')::text);
    UPDATE public.bmg_edificios SET contacto_nome = 'Fulano Novo · Diretor de operações', telefone = '555 999 001' WHERE id = v_ed;
    PERFORM pg_temp.ver('3b «Nome · cargo»: nome e cargo separados, com o telefone', 'Fulano Novo|Diretor de operações|555999001|contacto',
      (SELECT c.nome || '|' || c.cargo || '|' || c.telefone_norm || '|' || l.papel FROM public.bmg_contacto_ligacoes l
         JOIN public.bmg_contactos c ON c.id = l.contacto_id WHERE l.edificio_id = v_ed AND l.origem_campo = 'edificio.contacto'));
    UPDATE public.bmg_edificios SET admin_nome = 'Fulano Novo' WHERE id = v_ed;
    PERFORM pg_temp.ver('3c administrador = contacto: uma pessoa, administrador', 'administrador|0',
      (SELECT l.papel || '|' || (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE edificio_id = v_ed AND origem_campo = 'edificio.admin')
         FROM public.bmg_contacto_ligacoes l WHERE l.edificio_id = v_ed AND l.origem_campo = 'edificio.contacto'));
  END IF;

  -- ======================================================================================== 4. gatilho do portal
  SELECT u.id INTO v_pu FROM public.bmg_portal_utilizadores u
   WHERE u.anonimizado_em IS NULL AND EXISTS (SELECT 1 FROM public.bmg_contactos c WHERE c.portal_utilizador_id = u.id AND c.origem = 'portal')
   ORDER BY u.created_at LIMIT 1;
  IF v_pu IS NOT NULL THEN
    UPDATE public.bmg_portal_utilizadores SET telefone = '+351 910 999 777' WHERE id = v_pu;
    PERFORM pg_temp.ver('4a portal: telefone novo na pessoa', '910999777',
      (SELECT telefone_norm FROM public.bmg_contactos WHERE portal_utilizador_id = v_pu));
    UPDATE public.bmg_portal_utilizadores SET estado = 'revogado', revogado_em = now() - interval '13 months', nome = 'Utilizador removido',
           email = 'removido-' || id::text || '@anonimizado.invalid', telefone = NULL, cargo = NULL, auth_user_id = NULL,
           pode_aprovar = false, anonimizado_em = now()
     WHERE id = v_pu;
    PERFORM pg_temp.ver('4b portal anonimizado (RGPD): sem pessoa nem ligações do portal', '0|0',
      (SELECT (SELECT count(*) FROM public.bmg_contactos WHERE portal_utilizador_id = v_pu) || '|'
              || (SELECT count(*) FROM public.bmg_contactos WHERE email LIKE 'removido-%')));
  END IF;

  -- ======================================================================================== 5. RPC existentes continuam (como U)
  SELECT o.id INTO v_op2 FROM public.bmg_oportunidades o
   WHERE o.organization_id = o_g AND o.deleted_at IS NULL AND o.resultado IS NULL AND o.decisor_cargo IS NOT NULL AND o.demo
   ORDER BY o.created_at LIMIT 1;
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_lead(%L::jsonb)::text',
                                jsonb_build_object('id', v_op2, 'contacto_funcao', (SELECT decisor_cargo FROM public.bmg_oportunidades WHERE id = v_op2))));
  PERFORM pg_temp.ver('5a bmg_guardar_lead continua', 'OK|' || v_op2, w);
  PERFORM pg_temp.ver('5b função = «Decisor (cargo)» → decisor', 'decisor',
    (SELECT papel FROM public.bmg_contacto_ligacoes WHERE oportunidade_id = v_op2 AND origem_campo = 'lead.contacto'));
  w := pg_temp.como(v_u, format('SELECT public.bmg_fechar_lead(%L, ''perdida'', %L::jsonb) ->> ''ok''', v_op2,
                                '{"motivo": "Ficou com a equipa interna", "concorrente": "Equipa interna"}'));
  PERFORM pg_temp.ver('5c bmg_fechar_lead (perdida) continua', 'OK|true', w);
  PERFORM pg_temp.ver('5d bmg_fechar_lead tem o passo das pessoas', 'true',
    (SELECT prosrc LIKE '%''lead.ganha''%' FROM pg_proc WHERE oid = 'public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure)::text);

  -- ======================================================================================== 6. leitura única
  w := pg_temp.como(v_u, format('SELECT public.bmg_ler_pessoas(%L)::text', o_g));
  PERFORM pg_temp.ver('6a U lê as pessoas da BMGest', 'OK|%', w);
  IF w LIKE 'OK|%' THEN
    d := substr(w, 4)::jsonb;
    PERFORM pg_temp.ver('6b U vê todas as pessoas da BMGest', 'true',
      ((d ->> 'total')::integer = (SELECT count(*) FROM public.bmg_contactos WHERE organization_id = o_g AND deleted_at IS NULL))::text);
    PERFORM pg_temp.ver('6c permissões devolvidas', '{"leads": true, "editar": true, "portal": true, "edificios": true}', (d -> 'permissoes')::text);
    PERFORM pg_temp.ver('6d cada pessoa tem papel e lista de ligações', '0',
      (SELECT count(*) FROM jsonb_array_elements(d -> 'pessoas') p WHERE p ->> 'papel' IS NULL OR jsonb_typeof(p -> 'ligacoes') <> 'array')::text);
    PERFORM pg_temp.ver('6e há pessoas com último contacto (datas reais)', 'true',
      (EXISTS (SELECT 1 FROM jsonb_array_elements(d -> 'pessoas') p WHERE p ->> 'ultimo_contacto' IS NOT NULL))::text);
  END IF;
  w := pg_temp.como(v_u, format('SELECT (SELECT count(*) FROM jsonb_array_elements(public.bmg_ler_pessoas(%L) -> ''pessoas'') p, jsonb_array_elements(p -> ''ligacoes'') l WHERE l ->> ''tipo'' = ''lead'')::text', o_c));
  PERFORM pg_temp.ver('6f BMClean (sem módulo comercial): nenhuma ligação a leads', 'OK|0', w);
  PERFORM pg_temp.ver('6g N sem permissões → BMG002', 'ERRO|BMG002%', pg_temp.como(v_n, format('SELECT public.bmg_ler_pessoas(%L)::text', o_g)));
  PERFORM pg_temp.ver('6h sem sessão → BMG001', 'ERRO|BMG001%', pg_temp.como(NULL, format('SELECT public.bmg_ler_pessoas(%L)::text', o_g)));
  PERFORM pg_temp.ver('6i authenticated não escreve na tabela', 'ERRO|%permission denied%',
    pg_temp.como(v_u, format('INSERT INTO public.bmg_contactos (organization_id, nome) VALUES (%L, ''x'') RETURNING id::text', o_g)));
  PERFORM pg_temp.ver('6j authenticated não chama as auxiliares', 'ERRO|%permission denied%',
    pg_temp.como(v_u, format('SELECT public.bmg_contacto_sync_lead(%L)::text', v_op)));
  PERFORM pg_temp.ver('6k N não lê a tabela diretamente', 'OK|0', pg_temp.como(v_n, 'SELECT count(*)::text FROM public.bmg_contactos'));
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'resumo', (SELECT v::json FROM ctx WHERE k = 'resumo'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
