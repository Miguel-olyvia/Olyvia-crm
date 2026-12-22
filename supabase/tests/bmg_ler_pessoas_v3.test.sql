-- ============================================================================================================================
-- Teste: «CRM → Pessoas» das empresas BMG — migração 20270169200000 (bmg_ler_pessoas v3: organization_id por pessoa, campo_ganha
-- por ligação, ultimo_contacto por ligação a lead; o resto do jsonb igual à v2 = 20270169100000).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr (com a migração já aplicada):
--   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Cria leads [TESTE] LD-2099-99xx (demo), pessoas de teste e usa um edifício da BMGest.
-- A v2 de comparação reconstrói-se do prosrc vivo da v3 desfazendo os acréscimos (tem de dar o md5 da v2,
-- 858a88f62f1af12b12e0e4ca57f08fd8) e cria-se só nesta transação como public.bmg_ler_pessoas_v2_teste.
-- U = super_admin (todas as bmg.*); T = tbento@bmg-services.pt (Comercial: bmg.edificios.editar e bmg.comercial.ver, SEM
-- bmg.comercial.editar).
-- Resultado (último SELECT): json { falhas, ok, ms_leitura_bmgest, ms_leitura_bmgest_v2, linhas: [caso | esperado | obtido | resultado] }.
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

-- a leitura inteira (v3 ou a v2 de comparação) lida por u
CREATE FUNCTION pg_temp.ler(p_auth uuid, p_org uuid, p_fn text DEFAULT 'bmg_ler_pessoas') RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como(p_auth, format('SELECT public.%I(%L)::text', p_fn, p_org));
  IF w NOT LIKE 'OK|%' THEN RETURN jsonb_build_object('erro', w); END IF;
  RETURN substr(w, 4)::jsonb;
END;
$f$;

-- a pessoa p da v3
CREATE FUNCTION pg_temp.pessoa(p_auth uuid, p_org uuid, p_id uuid) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT x FROM jsonb_array_elements(pg_temp.ler(p_auth, p_org) -> 'pessoas') x WHERE x ->> 'id' = p_id::text
$f$;

-- a ligação (tipo, id do alvo) de uma pessoa
CREATE FUNCTION pg_temp.lig(p jsonb, p_tipo text, p_ref uuid) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT x FROM jsonb_array_elements(p -> 'ligacoes') x WHERE x ->> 'tipo' = p_tipo AND x ->> 'id' = p_ref::text
$f$;

-- a v3 sem os acréscimos (organization_id por pessoa; campo_ganha e ultimo_contacto por ligação) — tem de ser igual à v2
CREATE FUNCTION pg_temp.sem_v3(d jsonb) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_set(d, '{pessoas}', coalesce((
    SELECT jsonb_agg((p - 'organization_id') || jsonb_build_object('ligacoes', coalesce((
             SELECT jsonb_agg(l - 'campo_ganha' - 'ultimo_contacto' ORDER BY k) FROM jsonb_array_elements(p -> 'ligacoes') WITH ORDINALITY y(l, k)),
             '[]'::jsonb)) ORDER BY i)
      FROM jsonb_array_elements(d -> 'pessoas') WITH ORDINALITY x(p, i)), '[]'::jsonb))
$f$;

-- as chaves (ordenadas) de todas as pessoas / ligações de um tipo
CREATE FUNCTION pg_temp.chaves_pessoas(d jsonb) RETURNS text LANGUAGE sql AS $f$
  SELECT string_agg(DISTINCT k, ',' ORDER BY k) FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_object_keys(p) k
$f$;
CREATE FUNCTION pg_temp.chaves_lig(d jsonb, p_tipo text) RETURNS text LANGUAGE sql AS $f$
  SELECT string_agg(DISTINCT k, ',' ORDER BY k)
    FROM jsonb_array_elements(d -> 'pessoas') p, jsonb_array_elements(p -> 'ligacoes') l, jsonb_object_keys(l) k
   WHERE l ->> 'tipo' = p_tipo
$f$;

-- substituição exata (tolera CRLF no ficheiro do teste)
CREATE FUNCTION pg_temp.desfaz(p_src text, p_v3 text, p_v2 text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE a text := replace(p_v3, E'\r', ''); b text := replace(p_v2, E'\r', '');
BEGIN
  IF (length(p_src) - length(replace(p_src, a, ''))) / length(a) <> 1 THEN
    RAISE EXCEPTION 'desfaz: o trecho da v3 não aparece exatamente uma vez: %', left(a, 120);
  END IF;
  RETURN replace(p_src, a, b);
END;
$f$;

INSERT INTO ctx VALUES
  ('U',      '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- super_admin (auth)
  ('T',      '83b25d86-0926-4052-b043-bde99e27d277'),   -- tbento@bmg-services.pt (auth): edificios.editar, sem comercial.editar
  ('BMGEST', 'bf3843c5-0dd3-4838-8ef9-7d4548ceec9c'),
  ('BMCLEAN','d6e58e5c-dcc8-4915-b674-ac5aaa384016');

SELECT set_config('bmg.contactos_estrito', 'on', true);

-- ======================================================================================== 0. a v2 de comparação
DO $v2$
DECLARE
  v_src text := (SELECT prosrc FROM pg_proc WHERE oid = 'public.bmg_ler_pessoas(uuid)'::regprocedure);
BEGIN
  v_src := pg_temp.desfaz(v_src, $v$              FILTER (WHERE lig.origem_campo IS NULL))[1] AS manual,
           -- (20270169200000) a cópia 'lead.ganha' do par (uma no máximo: bmg_contacto_ligacoes_edificio_uq), para desligar
           (array_agg(lig.ligacao_id) FILTER (WHERE lig.origem_campo = 'lead.ganha'))[1] AS campo_ganha
      FROM lig GROUP BY$v$, $v$              FILTER (WHERE lig.origem_campo IS NULL))[1] AS manual
      FROM lig GROUP BY$v$);
  v_src := pg_temp.desfaz(v_src, $v$             'nota', lg.nota, 'origens', to_jsonb(lg.origens), 'manual', lg.manual,
             'campo_ganha', CASE WHEN lg.campo_ganha IS NOT NULL THEN jsonb_build_object('id', lg.campo_ganha) END,
$v$, $v$             'nota', lg.nota, 'origens', to_jsonb(lg.origens), 'manual', lg.manual,
$v$);
  v_src := pg_temp.desfaz(v_src, $v$             'alerta_d30', pr.estado = 'apresentada' AND v_hoje - pr.apresentada_em >= 30 AND o.resultado IS NULL,
             'ultimo_contacto', uc.ultimo)
$v$, $v$             'alerta_d30', pr.estado = 'apresentada' AND v_hoje - pr.apresentada_em >= 30 AND o.resultado IS NULL)
$v$);
  v_src := pg_temp.desfaz(v_src, $v$      LEFT JOIN LATERAL (SELECT p.id, p.estado, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE lg.tipo = 'lead' AND p.oportunidade_id = lg.ref AND p.estado <> 'substituida' LIMIT 1) pr ON true
      -- (20270169200000) o último contacto da pessoa SÓ nesta lead: o cálculo do ultimo_contacto da pessoa (dl + rm) restrito à lead —
      --   as datas reais da lead (R1, visita, proposta apresentada, follow-ups feitos; só passadas), como no dl só quando a pessoa é o
      --   contacto da lead (lead.contacto), e os registos visíveis sobre esta lead (os de rg com oportunidade_id = a lead).
      LEFT JOIN LATERAL (
        SELECT greatest(
                 ((SELECT max(z.d) FILTER (WHERE z.d <= v_hoje) FROM (
                     SELECT o.r1_em AS d UNION ALL SELECT o.visita_em UNION ALL SELECT pr.apresentada_em
                     UNION ALL SELECT f.feito_em FROM public.bmg_op_followups f WHERE f.proposta_id = pr.id) z
                    WHERE 'lead.contacto' = ANY (lg.origens))::timestamp AT TIME ZONE 'Europe/Lisbon'),
                 (SELECT max(r.em) FROM public.bmg_contacto_registos r
                   WHERE r.contacto_id = lg.contacto_id AND r.oportunidade_id = lg.ref AND r.deleted_at IS NULL AND r.em <= now())
               ) AS ultimo
         WHERE lg.tipo = 'lead'
      ) uc ON true
$v$, $v$      LEFT JOIN LATERAL (SELECT p.estado, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE lg.tipo = 'lead' AND p.oportunidade_id = lg.ref AND p.estado <> 'substituida' LIMIT 1) pr ON true
$v$);
  v_src := pg_temp.desfaz(v_src, $v$           'id', c.id, 'organization_id', c.organization_id, 'nome', c.nome,$v$, $v$           'id', c.id, 'nome', c.nome,$v$);
  INSERT INTO ctx VALUES ('md5_v2', md5(v_src));
  EXECUTE 'CREATE FUNCTION public.bmg_ler_pessoas_v2_teste(p_org uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER '
       || 'SET search_path = '''' AS ' || quote_literal(v_src);
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.bmg_ler_pessoas_v2_teste(uuid) TO authenticated';
END;
$v2$;

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_t uuid := (SELECT v::uuid FROM ctx WHERE k = 'T');
  o_g uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMGEST');
  o_c uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMCLEAN');
  v_l1 uuid;      -- lead de teste 1 (contacto «Cliente Lead V3»; R1 há 3 dias, visita daqui a 5)
  v_l2 uuid;      -- lead de teste 2 (sem datas)
  v_ed uuid;      -- edifício da BMGest
  v_pl uuid;      -- a pessoa criada pela lead 1 (lead.contacto)
  v_p1 uuid;      -- pessoa manual ligada às duas leads e ao edifício
  v_man uuid;     -- a ligação manual de p1 ao edifício
  v_gan uuid;     -- a cópia lead.ganha de p1 ao edifício
  v_em1 timestamptz := date_trunc('second', now()) - interval '1 hour';
  v_em2 timestamptz := date_trunc('second', now()) - interval '2 days';
  v_em3 timestamptz := date_trunc('second', now()) - interval '10 minutes';
  v_em4 timestamptz := date_trunc('second', now()) - interval '5 days';
  w text;
  d3 jsonb;
  d2 jsonb;
  p jsonb;
  x jsonb;
  t0 timestamptz;
BEGIN
  PERFORM pg_temp.ver('0a a v2 reconstruída tem o md5 de 20270169100000', '858a88f62f1af12b12e0e4ca57f08fd8', (SELECT v FROM ctx WHERE k = 'md5_v2'));
  PERFORM pg_temp.ver('0b mesma assinatura/segurança: SECURITY DEFINER, STABLE, search_path vazio, authenticated sim, anon não',
    'true|s|{"search_path=\\"\\""}|true|false',
    (SELECT prosecdef::text || '|' || provolatile::text || '|' || proconfig::text FROM pg_proc WHERE oid = 'public.bmg_ler_pessoas(uuid)'::regprocedure)
    || '|' || has_function_privilege('authenticated', 'public.bmg_ler_pessoas(uuid)', 'EXECUTE')::text
    || '|' || has_function_privilege('anon', 'public.bmg_ler_pessoas(uuid)', 'EXECUTE')::text);

  -- ======================================================================================== 1. preparação
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, email, r1_em, visita_em, demo)
  VALUES (o_g, 'LD-2099-9931', '[TESTE] Pessoas v3', 'Cliente Lead V3', 'cliente.lead.v3.teste@exemplo.pt',
          public.bmg_hoje() - 3, public.bmg_hoje() + 5, true)
  RETURNING id INTO v_l1;
  INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, email, demo)
  VALUES (o_g, 'LD-2099-9932', '[TESTE] Pessoas v3 (2)', 'Outro Cliente V3', 'outro.v3.teste@exemplo.pt', true)
  RETURNING id INTO v_l2;
  SELECT l.contacto_id INTO v_pl FROM public.bmg_contacto_ligacoes l WHERE l.oportunidade_id = v_l1 AND l.origem_campo = 'lead.contacto';
  SELECT e.id INTO v_ed FROM public.bmg_edificios e WHERE e.organization_id = o_g AND e.deleted_at IS NULL ORDER BY e.created_at LIMIT 1;
  w := pg_temp.como(v_u, format('SELECT public.bmg_guardar_pessoa(%L::jsonb)::text', jsonb_build_object(
         'nome', 'Pessoa V3 Teste', 'email', 'pessoa.v3.teste@exemplo.pt', 'ligar', jsonb_build_object('oportunidade_id', v_l1, 'papel', 'decisor'))));
  v_p1 := (pg_temp.j(w) ->> 'id')::uuid;
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'oportunidade_id', v_l2, 'papel', 'gestor')));
  w := pg_temp.como(v_u, format('SELECT public.bmg_ligar_pessoa(%L::jsonb)::text', jsonb_build_object('contacto_id', v_p1, 'edificio_id', v_ed, 'papel', 'contacto')));
  v_man := (pg_temp.j(w) ->> 'ligacao_id')::uuid;
  -- a cópia 'lead.ganha' (como bmg_ganhar_lead a escreve) do mesmo par pessoa ↔ edifício
  INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, edificio_id, papel, origem_campo, demo)
  SELECT l.organization_id, l.contacto_id, l.edificio_id, 'administrador', 'lead.ganha', l.demo FROM public.bmg_contacto_ligacoes l WHERE l.id = v_man
  RETURNING id INTO v_gan;
  PERFORM pg_temp.ver('1a preparação: leads, pessoa da lead, pessoa manual com 3 ligações e a cópia lead.ganha', 'true',
    (v_l1 IS NOT NULL AND v_l2 IS NOT NULL AND v_pl IS NOT NULL AND v_ed IS NOT NULL AND v_p1 IS NOT NULL AND v_man IS NOT NULL AND v_gan IS NOT NULL)::text);

  -- ======================================================================================== 2. organization_id
  d3 := pg_temp.ler(v_u, o_g);
  PERFORM pg_temp.ver('2a organization_id em todas as pessoas = a empresa da pessoa (BMGest, U)', '0|%',
    (SELECT count(*) FILTER (WHERE (pz ->> 'organization_id') IS DISTINCT FROM c.organization_id::text) || '|' || count(*)
       FROM jsonb_array_elements(d3 -> 'pessoas') pz LEFT JOIN public.bmg_contactos c ON c.id = (pz ->> 'id')::uuid));
  PERFORM pg_temp.ver('2b organization_id da pessoa manual = BMGest', o_g::text, pg_temp.pessoa(v_u, o_g, v_p1) ->> 'organization_id');

  -- ======================================================================================== 3. campo_ganha
  p := pg_temp.pessoa(v_u, o_g, v_p1);
  x := pg_temp.lig(p, 'edificio', v_ed);
  PERFORM pg_temp.ver('3a ligação ao edifício: campo_ganha = { id da lead.ganha } (e manual continua a manual)',
    jsonb_build_object('id', v_gan)::text || '|' || v_man, (x -> 'campo_ganha')::text || '|' || (x -> 'manual' ->> 'id'));
  PERFORM pg_temp.ver('3b o papel continua o mais forte das origens (administrador da lead.ganha); origens com as duas', 'administrador|["lead.ganha", "manual"]',
    (x ->> 'papel') || '|' || (SELECT jsonb_agg(o ORDER BY o)::text FROM jsonb_array_elements_text(x -> 'origens') o));
  x := pg_temp.lig(p, 'lead', v_l1);
  PERFORM pg_temp.ver('3c ligação a lead sem cópia: campo_ganha presente e null', 'true|null', (x ? 'campo_ganha')::text || '|' || (x -> 'campo_ganha')::text);
  PERFORM pg_temp.ver('3d todas as ligações (BMGest, U) têm a chave campo_ganha', '0',
    (SELECT count(*) FROM jsonb_array_elements(d3 -> 'pessoas') q, jsonb_array_elements(q -> 'ligacoes') l WHERE NOT l ? 'campo_ganha')::text);
  PERFORM pg_temp.ver('3e campo_ganha só onde há lead.ganha visível (nº de ligações com campo_ganha ≤ nº de lead.ganha)', 'true',
    ((SELECT count(*) FROM jsonb_array_elements(d3 -> 'pessoas') q, jsonb_array_elements(q -> 'ligacoes') l WHERE jsonb_typeof(l -> 'campo_ganha') = 'object')
       <= (SELECT count(*) FROM public.bmg_contacto_ligacoes WHERE origem_campo = 'lead.ganha'))::text);
  w := pg_temp.como(v_t, format('SELECT public.bmg_desligar_pessoa(%L)::text', v_gan));
  PERFORM pg_temp.ver('3f bmg_desligar_pessoa aceita o id de campo_ganha (T, edificios.editar)', 'OK|%', w);
  x := pg_temp.lig(pg_temp.pessoa(v_u, o_g, v_p1), 'edificio', v_ed);
  PERFORM pg_temp.ver('3g depois de desligar: campo_ganha null, a ligação fica pela manual (papel contacto)', 'null|contacto|["manual"]',
    (x -> 'campo_ganha')::text || '|' || (x ->> 'papel') || '|' || (x -> 'origens')::text);

  -- ======================================================================================== 4. ultimo_contacto por lead
  p := pg_temp.pessoa(v_u, o_g, v_pl);
  x := pg_temp.lig(p, 'lead', v_l1);
  PERFORM pg_temp.ver('4a contacto da lead, só datas da lead: R1 há 3 dias às 00:00 de Lisboa (visita futura não conta)',
    to_jsonb(((public.bmg_hoje() - 3)::timestamp AT TIME ZONE 'Europe/Lisbon'))::text, (x -> 'ultimo_contacto')::text);
  PERFORM pg_temp.ver('4b mesmo formato/valor que o ultimo_contacto da pessoa (só tem esta lead)', (p -> 'ultimo_contacto')::text, (x -> 'ultimo_contacto')::text);
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object(
    'contacto_id', v_pl, 'oportunidade_id', v_l1, 'canal', 'telefone', 'em', v_em1, 'resumo', 'Teste v3')));
  p := pg_temp.pessoa(v_u, o_g, v_pl);
  PERFORM pg_temp.ver('4c registo sobre a lead mais recente que o R1 → ultimo_contacto da ligação = o registo (= o da pessoa)',
    to_jsonb(v_em1)::text || '|' || to_jsonb(v_em1)::text, (pg_temp.lig(p, 'lead', v_l1) -> 'ultimo_contacto')::text || '|' || (p -> 'ultimo_contacto')::text);

  p := pg_temp.pessoa(v_u, o_g, v_p1);
  PERFORM pg_temp.ver('4d pessoa manual (não é o contacto da lead): sem registos → null (as datas da lead não são dela)', 'true|null',
    (pg_temp.lig(p, 'lead', v_l1) ? 'ultimo_contacto')::text || '|' || (pg_temp.lig(p, 'lead', v_l1) -> 'ultimo_contacto')::text);
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object(
    'contacto_id', v_p1, 'oportunidade_id', v_l1, 'canal', 'reuniao', 'em', v_em2, 'resumo', 'Teste v3 lead 1')));
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object(
    'contacto_id', v_p1, 'oportunidade_id', v_l2, 'canal', 'email', 'em', v_em4, 'resumo', 'Teste v3 lead 2')));
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object(
    'contacto_id', v_p1, 'canal', 'whatsapp', 'em', v_em3, 'resumo', 'Teste v3 geral')));
  PERFORM pg_temp.como(v_u, format('SELECT public.bmg_registar_contacto(%L::jsonb)::text', jsonb_build_object(
    'contacto_id', v_p1, 'edificio_id', v_ed, 'canal', 'visita', 'em', v_em1, 'resumo', 'Teste v3 edifício')));
  p := pg_temp.pessoa(v_u, o_g, v_p1);
  PERFORM pg_temp.ver('4e cada lead só com os seus registos: lead 1 = há 2 dias, lead 2 = há 5 dias; a pessoa = o geral (há 10 min)',
    to_jsonb(v_em2)::text || '|' || to_jsonb(v_em4)::text || '|' || to_jsonb(v_em3)::text,
    (pg_temp.lig(p, 'lead', v_l1) -> 'ultimo_contacto')::text || '|' || (pg_temp.lig(p, 'lead', v_l2) -> 'ultimo_contacto')::text
    || '|' || (p -> 'ultimo_contacto')::text);
  PERFORM pg_temp.ver('4f ligação a edifício não tem ultimo_contacto', 'false', (pg_temp.lig(p, 'edificio', v_ed) ? 'ultimo_contacto')::text);
  UPDATE public.bmg_contacto_registos SET deleted_at = now() WHERE contacto_id = v_p1 AND oportunidade_id = v_l2;
  PERFORM pg_temp.ver('4g registo apagado não conta → null', 'null',
    (pg_temp.lig(pg_temp.pessoa(v_u, o_g, v_p1), 'lead', v_l2) -> 'ultimo_contacto')::text);
  d3 := pg_temp.ler(v_u, o_g);
  PERFORM pg_temp.ver('4h todas as ligações a lead (BMGest, U) têm a chave ultimo_contacto', '0',
    (SELECT count(*) FROM jsonb_array_elements(d3 -> 'pessoas') q, jsonb_array_elements(q -> 'ligacoes') l
      WHERE l ->> 'tipo' = 'lead' AND NOT l ? 'ultimo_contacto')::text);
  PERFORM pg_temp.ver('4i ultimo_contacto de cada lead ≤ ultimo_contacto da pessoa (BMGest, U)', '0',
    (SELECT count(*) FROM jsonb_array_elements(d3 -> 'pessoas') q, jsonb_array_elements(q -> 'ligacoes') l
      WHERE l ->> 'tipo' = 'lead' AND (l ->> 'ultimo_contacto')::timestamptz > coalesce((q ->> 'ultimo_contacto')::timestamptz, '-infinity'))::text);

  -- ======================================================================================== 5. o resto igual à v2
  t0 := clock_timestamp();
  d3 := pg_temp.ler(v_u, o_g);
  INSERT INTO ctx VALUES ('ms', round(extract(epoch FROM clock_timestamp() - t0) * 1000)::text);
  t0 := clock_timestamp();
  d2 := pg_temp.ler(v_u, o_g, 'bmg_ler_pessoas_v2_teste');
  INSERT INTO ctx VALUES ('ms_v2', round(extract(epoch FROM clock_timestamp() - t0) * 1000)::text);
  PERFORM pg_temp.ver('5a U BMGest: leram sem erro e com pessoas', 'false|false|true',
    (d3 ? 'erro')::text || '|' || (d2 ? 'erro')::text || '|' || (jsonb_array_length(d3 -> 'pessoas') > 0)::text);
  PERFORM pg_temp.ver('5b U BMGest: chaves de topo iguais', (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(d2) k),
    (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(d3) k));
  PERFORM pg_temp.ver('5c U BMGest: chaves da pessoa = v2 + organization_id',
    (SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT DISTINCT k FROM jsonb_array_elements(d2 -> 'pessoas') q, jsonb_object_keys(q) k
                                                 UNION SELECT 'organization_id') z(k)),
    pg_temp.chaves_pessoas(d3));
  PERFORM pg_temp.ver('5d U BMGest: chaves da ligação a lead = v2 + campo_ganha + ultimo_contacto',
    (SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT DISTINCT k FROM jsonb_array_elements(d2 -> 'pessoas') q, jsonb_array_elements(q -> 'ligacoes') l,
                                                   jsonb_object_keys(l) k WHERE l ->> 'tipo' = 'lead'
                                                 UNION SELECT 'campo_ganha' UNION SELECT 'ultimo_contacto') z(k)),
    pg_temp.chaves_lig(d3, 'lead'));
  PERFORM pg_temp.ver('5e U BMGest: chaves da ligação a edifício = v2 + campo_ganha',
    (SELECT string_agg(k, ',' ORDER BY k) FROM (SELECT DISTINCT k FROM jsonb_array_elements(d2 -> 'pessoas') q, jsonb_array_elements(q -> 'ligacoes') l,
                                                   jsonb_object_keys(l) k WHERE l ->> 'tipo' = 'edificio'
                                                 UNION SELECT 'campo_ganha') z(k)),
    pg_temp.chaves_lig(d3, 'edificio'));
  PERFORM pg_temp.ver('5f U BMGest: v3 sem os acréscimos = v2 (jsonb inteiro, ordem incluída)', 'true', (pg_temp.sem_v3(d3) = d2)::text);
  d3 := pg_temp.ler(v_t, o_g);
  d2 := pg_temp.ler(v_t, o_g, 'bmg_ler_pessoas_v2_teste');
  PERFORM pg_temp.ver('5g T BMGest (outras permissões): v3 sem os acréscimos = v2', 'false|true', (d3 ? 'erro')::text || '|' || (pg_temp.sem_v3(d3) = d2)::text);
  d3 := pg_temp.ler(v_u, o_c);
  d2 := pg_temp.ler(v_u, o_c, 'bmg_ler_pessoas_v2_teste');
  PERFORM pg_temp.ver('5h U BMClean: v3 sem os acréscimos = v2', 'true', (pg_temp.sem_v3(d3) = d2)::text);
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'ms_leitura_bmgest', (SELECT v FROM ctx WHERE k = 'ms'),
                         'ms_leitura_bmgest_v2', (SELECT v FROM ctx WHERE k = 'ms_v2'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
