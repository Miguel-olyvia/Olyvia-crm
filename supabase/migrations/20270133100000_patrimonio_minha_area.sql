-- 20270133100000: P9 do plano dos Ativos (30/11). «Os meus equipamentos»: o que a empresa entregou a quem está a usar a aplicação (os equipamentos com o estado do termo, os lugares de
-- licença, as linhas de telemóvel e as viaturas da Frota), sem custos, e o aviso de uma avaria que o próprio colaborador faz de um equipamento que tem consigo (fica como evento no
-- ativo e como notificação no sino de quem gere os ativos).
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a 20270133000000 (alertas do património); P1 a P8 estão
-- aplicadas. A base RH só tem as organizações do grupo de teste.
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/hooks/ativos, src/pages/rh-exemplo, src/components/sidebar, src/translations) -----------------------------------------
--  A migration só acrescenta (duas funções e um tipo de evento): nada do que o ecrã já usa muda. O código novo sem a migration funciona (a secção diz «ainda não disponível»). A
--  migration sem o código deixa as funções por usar.
--
-- O QUE FAZ
--  1. A CHECK dos tipos de evento do ativo (ativo_eventos_tipo_valido) aceita «avaria»: copia a lista que lá está (dez tipos, até «situacao», lida do remoto) e acrescenta esse tipo.
--  2. rpc_patrimonio_meus(p_organization_id): SECURITY DEFINER, search_path vazio, só authenticated. Exige hr.pessoas.view.own (a única permissão que abre a lista de quem chama) e
--     resolve a pessoa pela conta de quem chama (hr_pessoa_do_utilizador com auth.uid()): nunca recebe a pessoa no pedido. Devolve os ativos entregues e ainda não devolvidos (código,
--     nome, tipo, número de série, desde quando, e o estado do termo: assinado ou por assinar), os lugares de licença (produto, desde), as linhas (número, operador, desde) e as
--     viaturas da Frota atribuídas (matrícula, descrição, código, desde). NUNCA custos: nenhum valor, renda, mensalidade, fatura, contrato nem plano. O operador de uma linha só sai a
--     quem tem suppliers.view ou ativos.edit (decisão do dono, 30/11: o nome e a lista de fornecedores só para essas permissões). O termo só sai como estado: nunca o conteúdo.
--  3. rpc_patrimonio_avaria_reportar(p_organization_id, p_ativo_id, p_descricao): só para um ativo atribuído a quem chama (a pessoa da conta, atribuição em curso). Regista o evento
--     «avaria» no ativo (a nota é a descrição, aparada, com os caracteres de controlo trocados por espaços, entre 5 e 500 caracteres) e avisa pelo sino quem tem ativos.edit (nunca quem
--     reportou); o nome de quem reportou só vai a quem tem hr.pessoas.retribuicao.view (a regra com que rpc_ativo_ler esconde a pessoa) e cada avaria tem a sua notificação (o tipo leva o id
--     do evento: uma avaria nova não tira a anterior do sino). NÃO muda o ativo nem a sua situação: quem trata decide se fica em reparação. Limite de ritmo: 20 avisos por hora por utilizador. ATV84 = descrição inválida ou o
--     equipamento não é seu (a mesma resposta nos dois casos, para não dizer se um ativo alheio existe); ATV33 = o limite de ritmo, o que já existe nos Ativos.
--
-- Decisões do dono (30/11) que mandam sobre o plano: NENHUMA permissão nova (usam-se hr.pessoas.view.own e ativos.edit, que já existem); NENHUM email (o aviso vai só para o sino); o
-- nome do operador só com suppliers.view ou ativos.edit.
-- Nenhuma tabela nem sequência nasce aqui (por isso não há grants por omissão para limpar); as duas funções novas recebem EXECUTE por omissão de anon, authenticated e service_role
-- (pg_default_acl), por isso o REVOKE é explícito e a conferência final prova-o.
-- O estado do termo liga-se ao ativo pelo título que a emissão do termo grava («<modelo> · <código>») e pela data de emissão (depois do registo da entrega): não há chave entre o
-- documento e a entrega. Um termo de outro modelo com o mesmo código no título, emitido depois da entrega, conta como o termo desse ativo.
-- Não mexe: rpc_ativo_*, rpc_hr_*, nenhuma RLS, nenhuma vista, nenhuma permissão, nenhuma coluna das tabelas existentes.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada). À mão: largar as duas funções e repor a CHECK dos tipos sem «avaria»
-- (só depois de apagar os eventos «avaria», que o histórico não deixa apagar: por isso a reversão real é deixar a CHECK como está).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_t   text;
  v_def text;
BEGIN
  -- MA01 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('rpc_patrimonio_meus', 'rpc_patrimonio_avaria_reportar');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'MA01: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- MA02 As dependências existem: a pessoa da conta, as permissões, os destinatários e a notificação do património (P8), o dia dos Ativos.
  IF to_regprocedure('public.hr_pessoa_do_utilizador(uuid, uuid)') IS NULL
     OR to_regprocedure('public.patrimonio_pode(uuid, text)') IS NULL
     OR to_regprocedure('public.patrimonio_destinatarios(uuid[], text[])') IS NULL
     OR to_regprocedure('public.patrimonio_notificar(uuid, uuid, text, text, uuid, text, text, text, jsonb, text)') IS NULL
     OR to_regprocedure('public.ativos_hoje()') IS NULL
     OR to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'MA02: falta uma funcao de que esta migration depende (a P8, os Ativos ou o RH)';
  END IF;
  -- MA03 As tabelas lidas e escritas existem.
  FOREACH v_t IN ARRAY ARRAY['public.ativo', 'public.ativo_eventos', 'public.pessoas', 'public.pessoas_contas', 'public.pessoas_equipamentos', 'public.pessoas_documentos',
                             'public.licenca', 'public.licenca_lugar', 'public.linha_comunicacao', 'public.linha_atribuicao', 'public.fleet_assignments', 'public.fleet_drivers',
                             'public.fleet_vehicles', 'public.viatura_patrimonio', 'public.suppliers', 'public.anew_users', 'public.notifications'] LOOP
    IF to_regclass(v_t) IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'MA03: falta a tabela ' || v_t;
    END IF;
  END LOOP;
  -- MA04 As permissões de que depende existem (nenhuma é criada aqui).
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code IN ('hr.pessoas.view.own', 'ativos.edit', 'suppliers.view', 'hr.pessoas.retribuicao.view');
  IF v_n <> 4 THEN
    RAISE EXCEPTION USING MESSAGE = 'MA04: faltam permissoes: ' || v_n::text || ' de 4';
  END IF;
  -- MA05 O índice que impede duas notificações por resolver do mesmo tipo, alvo e utilizador existe (os outros alertas substituem o anterior; a avaria não, porque o tipo leva o id do evento).
  SELECT count(*) INTO v_n FROM pg_indexes i WHERE i.schemaname::text = 'public' AND i.indexname::text = 'notifications_dedup';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'MA05: falta o indice notifications_dedup';
  END IF;
  -- MA06 A CHECK dos tipos de evento é a de antes (já com a situação) e ainda não conhece a avaria; as quatro CHECK do histórico estão todas lá.
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname::text = 'ativo_eventos_tipo_valido';
  IF v_def IS NULL OR position('situacao' IN v_def) = 0 OR position('avaria' IN v_def) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'MA06: ativo_eventos_tipo_valido nao e a esperada (esperava situacao e nao avaria)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.contype::text = 'c';
  IF v_n <> 4 THEN
    RAISE EXCEPTION USING MESSAGE = 'MA06: as CHECK de ativo_eventos sao ' || v_n::text || ' (esperado 4)';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. a avaria é um tipo de evento
ALTER TABLE public.ativo_eventos DROP CONSTRAINT ativo_eventos_tipo_valido;
ALTER TABLE public.ativo_eventos ADD CONSTRAINT ativo_eventos_tipo_valido CHECK (tipo IN ('criado', 'alterado', 'desativado', 'reativado', 'ligado', 'desligado', 'ocupacao_corrigida', 'requisitado', 'regressado', 'situacao', 'avaria'));

-- ------------------------------------------------------------------------------------------------ 2. os equipamentos de quem chama
CREATE FUNCTION public.rpc_patrimonio_meus(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid           uuid := auth.uid();
  v_hoje          date := public.ativos_hoje();
  v_pessoa        uuid;
  v_ver_operador  boolean;
  v_ativos        jsonb;
  v_licencas      jsonb;
  v_linhas        jsonb;
  v_viaturas      jsonb;
BEGIN
  IF v_uid IS NULL OR p_organization_id IS NULL OR NOT public.patrimonio_pode(p_organization_id, 'hr.pessoas.view.own') THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para ver os seus equipamentos.';
  END IF;
  -- A pessoa é a da conta de quem chama; sem ficha ligada não há nada a mostrar (não é um erro).
  v_pessoa := public.hr_pessoa_do_utilizador(v_uid, p_organization_id);
  IF v_pessoa IS NULL THEN
    RETURN jsonb_build_object('tem_ficha', false, 'ativos', '[]'::jsonb, 'licencas', '[]'::jsonb, 'linhas', '[]'::jsonb, 'viaturas', '[]'::jsonb);
  END IF;
  v_ver_operador := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');

  -- Os ativos entregues e ainda não devolvidos. O termo só sai como estado, lido dos documentos da própria pessoa.
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.d DESC, x.k, x.i), '[]'::jsonb)
    INTO v_ativos
    FROM (SELECT jsonb_build_object(
                   'id', a.id,
                   'codigo', a.codigo,
                   'nome', a.nome,
                   'tipo', a.tipo,
                   'num_serie', a.num_serie,
                   'desde', pe.entrega,
                   'termo', (SELECT CASE max(CASE d.estado WHEN 'assinado' THEN 2 ELSE 1 END) WHEN 2 THEN 'assinado' WHEN 1 THEN 'por_assinar' END
                               FROM public.pessoas_documentos d
                              WHERE d.pessoa_id = pe.pessoa_id AND d.organization_id = pe.organization_id AND d.tipo = 'recibo' AND d.deleted_at IS NULL
                                AND d.estado IN ('a_aguardar_assinatura', 'assinado')
                                AND d.emitido_em >= pe.created_at
                                AND right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome))
                 ) AS j,
                 pe.entrega AS d, a.nome AS k, a.id AS i
            FROM public.pessoas_equipamentos pe
            JOIN public.ativo a ON a.id = pe.ativo_id AND a.organization_id = pe.organization_id
           WHERE pe.organization_id = p_organization_id AND pe.pessoa_id = v_pessoa AND pe.estado = 'atribuido'
           ORDER BY pe.entrega DESC, a.nome, a.id
           LIMIT 200) x;

  -- Os lugares de licença abertos (só o produto e desde quando).
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.d DESC, x.k, x.i), '[]'::jsonb)
    INTO v_licencas
    FROM (SELECT jsonb_build_object('id', ll.id, 'produto', l.produto, 'desde', ll.desde) AS j, ll.desde AS d, l.produto AS k, ll.id AS i
            FROM public.licenca_lugar ll
            JOIN public.licenca l ON l.id = ll.licenca_id AND l.organization_id = ll.organization_id
           WHERE ll.organization_id = p_organization_id AND ll.pessoa_id = v_pessoa AND ll.ate IS NULL
           ORDER BY ll.desde DESC, l.produto, ll.id
           LIMIT 200) x;

  -- As linhas abertas (o número, o operador só a quem pode ver fornecedores, e desde quando).
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.d DESC, x.k, x.i), '[]'::jsonb)
    INTO v_linhas
    FROM (SELECT jsonb_build_object(
                   'id', la.id,
                   'numero', l.numero,
                   'operador', CASE WHEN v_ver_operador THEN (SELECT s.name FROM public.suppliers s WHERE s.id = l.operador_id AND s.organization_id = l.organization_id AND s.deleted_at IS NULL) END,
                   'desde', la.desde
                 ) AS j,
                 la.desde AS d, l.numero AS k, la.id AS i
            FROM public.linha_atribuicao la
            JOIN public.linha_comunicacao l ON l.id = la.linha_id AND l.organization_id = la.organization_id
           WHERE la.organization_id = p_organization_id AND la.pessoa_id = v_pessoa AND la.ate IS NULL
           ORDER BY la.desde DESC, l.numero, la.id
           LIMIT 200) x;

  -- As viaturas da Frota atribuídas (as mesmas regras de ativos_itens_por_devolver: já começada, sem devolução nem cancelamento).
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.d DESC, x.k, x.i), '[]'::jsonb)
    INTO v_viaturas
    FROM (SELECT jsonb_build_object(
                   'id', fa.id,
                   'matricula', fv.plate,
                   'descricao', (nullif(concat_ws(' ', fv.make, fv.model), '')),
                   'codigo', vp.codigo,
                   'desde', fa.starts_on
                 ) AS j,
                 fa.starts_on AS d, fv.plate AS k, fa.id AS i
            FROM public.fleet_assignments fa
            JOIN public.fleet_drivers fd ON fd.id = fa.driver_id AND fd.organization_id = fa.organization_id
            JOIN public.fleet_vehicles fv ON fv.id = fa.vehicle_id AND fv.organization_id = fa.organization_id AND fv.deleted_at IS NULL
            LEFT JOIN public.viatura_patrimonio vp ON vp.vehicle_id = fv.id AND vp.organization_id = fv.organization_id
           WHERE fa.organization_id = p_organization_id AND fd.pessoa_id = v_pessoa
             AND fa.starts_on <= v_hoje AND fa.returned_on IS NULL AND fa.cancelled_at IS NULL
           ORDER BY fa.starts_on DESC, fv.plate, fa.id
           LIMIT 200) x;

  RETURN jsonb_build_object('tem_ficha', true, 'ativos', v_ativos, 'licencas', v_licencas, 'linhas', v_linhas, 'viaturas', v_viaturas);
END
$$;

REVOKE ALL ON FUNCTION public.rpc_patrimonio_meus(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_meus(uuid) TO authenticated;
COMMENT ON FUNCTION public.rpc_patrimonio_meus(uuid) IS 'Os equipamentos, lugares de licenca, linhas e viaturas de quem chama (a pessoa vem da conta, exige hr.pessoas.view.own), nunca custos; o termo so como estado; o operador das linhas so com suppliers.view ou ativos.edit. Desde 20270133100000.';

-- ------------------------------------------------------------------------------------------------ 3. reportar uma avaria
CREATE FUNCTION public.rpc_patrimonio_avaria_reportar(p_organization_id uuid, p_ativo_id uuid, p_descricao text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_anew     uuid;
  v_pessoa   uuid;
  v_desc     text;
  v_codigo   text;
  v_nome     text;
  v_quem     text;
  v_rotulo   text;
  v_n        integer;
  v_evento   bigint;
  v_avisados integer := 0;
  r          record;
  c_limite constant integer := 20;
BEGIN
  IF v_uid IS NULL OR p_organization_id IS NULL OR p_ativo_id IS NULL OR NOT public.patrimonio_pode(p_organization_id, 'hr.pessoas.view.own') THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para reportar uma avaria.';
  END IF;
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = v_uid AND au.deleted_at IS NULL LIMIT 1;
  IF v_anew IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para reportar uma avaria.';
  END IF;

  -- A descrição: os caracteres de controlo viram espaços e apara-se (como a CHECK da nota exige); entre 5 e 500 caracteres.
  v_desc := nullif(btrim(regexp_replace(coalesce(p_descricao, ''), '[[:cntrl:]]+', ' ', 'g')), '');
  IF v_desc IS NULL OR length(v_desc) < 5 OR length(v_desc) > 500 THEN
    RAISE EXCEPTION 'ATV84' USING ERRCODE = 'P0001', DETAIL = 'Descreva o problema com 5 a 500 caracteres.';
  END IF;

  -- Só um equipamento atribuído a quem chama. Sem ficha, ou de outra pessoa, ou já devolvido: a mesma resposta (não se diz se o ativo existe).
  v_pessoa := public.hr_pessoa_do_utilizador(v_uid, p_organization_id);
  IF v_pessoa IS NULL THEN
    RAISE EXCEPTION 'ATV84' USING ERRCODE = 'P0001', DETAIL = 'Este equipamento não está atribuído a si.';
  END IF;

  -- O limite de ritmo (o mesmo desenho de rpc_ativo_situacao_definir): 20 avisos por hora por utilizador, com trinco próprio, antes de qualquer escrita.
  PERFORM pg_advisory_xact_lock(hashtextextended('patrimonio_avaria:' || v_uid::text, 0));
  SELECT count(*) INTO v_n FROM public.ativo_eventos ev
   WHERE ev.tipo = 'avaria' AND ev.actor_auth_uid = v_uid AND ev.em > now() - interval '1 hour';
  IF v_n >= c_limite THEN
    RAISE EXCEPTION 'ATV33' USING ERRCODE = 'P0001', DETAIL = 'Demasiados avisos de avaria na última hora. Tente mais tarde.';
  END IF;

  SELECT a.codigo, a.nome INTO v_codigo, v_nome
    FROM public.pessoas_equipamentos pe
    JOIN public.ativo a ON a.id = pe.ativo_id AND a.organization_id = pe.organization_id
   WHERE pe.organization_id = p_organization_id AND pe.ativo_id = p_ativo_id AND pe.pessoa_id = v_pessoa AND pe.estado = 'atribuido'
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV84' USING ERRCODE = 'P0001', DETAIL = 'Este equipamento não está atribuído a si.';
  END IF;

  -- O evento no histórico do ativo (a nota é a descrição). Não muda o ativo: quem trata decide.
  -- actor fica NULL: o rpc_ativo_ler devolve actor_nome a quem tem ativos.edit sem olhar à permissão de RH, e aqui o ator seria quem tem o equipamento. O limite de ritmo usa actor_auth_uid.
  INSERT INTO public.ativo_eventos (organization_id, ativo_id, tipo, actor, actor_auth_uid, campos, nota)
  VALUES (p_organization_id, p_ativo_id, 'avaria', NULL, v_uid, '{}'::text[], v_desc)
  RETURNING id INTO v_evento;

  -- O aviso no sino de quem tem ativos.edit (nunca de quem reportou). Cada avaria tem a sua notificação: o tipo leva o id do evento, por isso a chave do notifications_dedup (tipo, alvo,
  -- utilizador) nunca coincide com a de uma avaria anterior do mesmo ativo e patrimonio_notificar não a dá por substituída (o que tirava a primeira do sino). Não se muda o comportamento
  -- de patrimonio_notificar nem o dos outros alertas.
  -- O nome de quem reportou só vai a quem pode ver quem tem cada equipamento (hr.pessoas.retribuicao.view, a regra com que rpc_ativo_ler esconde a pessoa); aos outros vai o texto sem nome.
  SELECT p.nome_completo INTO v_quem FROM public.pessoas p WHERE p.id = v_pessoa AND p.organization_id = p_organization_id;
  v_rotulo := coalesce(v_codigo, v_nome);
  FOR r IN SELECT d.auth_user_id FROM public.patrimonio_destinatarios(ARRAY[p_organization_id], ARRAY['ativos.edit']) d WHERE d.auth_user_id <> v_uid LOOP
    PERFORM public.patrimonio_notificar(p_organization_id, r.auth_user_id, 'patrimonio_avaria_' || v_evento::text, 'patrimonio_ativo', p_ativo_id,
                                        'Avaria reportada: ' || v_rotulo,
                                        CASE WHEN v_quem IS NOT NULL AND coalesce(public.has_anew_permission_in_org(r.auth_user_id, 'hr.pessoas.retribuicao.view', p_organization_id), false)
                                             THEN v_quem ELSE 'Um colaborador' END
                                          || ' reportou uma avaria em ' || v_rotulo || ' (' || v_nome || '): ' || v_desc,
                                        '/ativos?ativo=' || p_ativo_id::text,
                                        jsonb_build_object('marco', 'avaria', 'alvo_tipo', 'ativo', 'alvo_id', p_ativo_id),
                                        'high');
    v_avisados := v_avisados + 1;
  END LOOP;

  RETURN jsonb_build_object('id', p_ativo_id, 'reportado', true, 'avisados', v_avisados);
END
$$;

REVOKE ALL ON FUNCTION public.rpc_patrimonio_avaria_reportar(uuid, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_avaria_reportar(uuid, uuid, text) TO authenticated;
COMMENT ON FUNCTION public.rpc_patrimonio_avaria_reportar(uuid, uuid, text) IS 'Um colaborador reporta uma avaria de um equipamento que tem consigo: regista o evento avaria no ativo e avisa no sino quem tem ativos.edit; não muda a situação do ativo. ATV84 descrição inválida ou equipamento que não é seu; ATV33 limite de 20 por hora. Desde 20270133100000.';

-- ------------------------------------------------------------------------------------------------ conferir (nada de escrever dados: só se lê e se prova)
DO $conferir$
DECLARE
  v_n     integer;
  v_f     text;
  v_t     text;
  v_cols  text[];
  v_tipo  text;
  v_lit   text;
  v_def   text;
  v_uid   uuid;
  v_org   uuid;
  v_resp  jsonb;
BEGIN
  -- MA20 As duas funções: uma só de cada nome, SECURITY DEFINER, com search_path vazio, executáveis por authenticated e por mais ninguém (o pg_default_acl dá EXECUTE a anon e service_role).
  FOREACH v_f IN ARRAY ARRAY['public.rpc_patrimonio_meus(uuid)', 'public.rpc_patrimonio_avaria_reportar(uuid, uuid, text)'] LOOP
    IF to_regprocedure(v_f) IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'MA20: falta a funcao ' || v_f;
    END IF;
    SELECT count(*) INTO v_n FROM pg_proc p
     WHERE p.oid = to_regprocedure(v_f)
       AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
       AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'MA20: ' || v_f || ' tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated';
    END IF;
  END LOOP;
  FOREACH v_f IN ARRAY ARRAY['rpc_patrimonio_meus', 'rpc_patrimonio_avaria_reportar'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'MA20: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;

  -- MA21 A CHECK dos tipos de evento tem os dez de antes e a avaria, e as quatro CHECK do histórico (tipos, campos, ligação coerente e nota) continuam todas lá.
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname::text = 'ativo_eventos_tipo_valido';
  IF v_def IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'MA21: falta ativo_eventos_tipo_valido';
  END IF;
  FOREACH v_tipo IN ARRAY ARRAY['criado', 'alterado', 'desativado', 'reativado', 'ligado', 'desligado', 'ocupacao_corrigida', 'requisitado', 'regressado', 'situacao', 'avaria'] LOOP
    v_lit := '''' || v_tipo || '''';
    IF position(v_lit IN v_def) = 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'MA21: ativo_eventos_tipo_valido nao tem o tipo ' || v_tipo;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.contype::text = 'c';
  IF v_n <> 4 THEN
    RAISE EXCEPTION USING MESSAGE = 'MA21: as CHECK de ativo_eventos ficaram em ' || v_n::text || ' de 4';
  END IF;

  -- MA22 Nenhuma tabela nem sequência nasceu aqui, e as colunas que as duas funções leem e escrevem existem (um erro de coluna só rebentaria na primeira chamada).
  FOR v_t, v_cols IN
    SELECT x.t::text, x.c FROM (VALUES
      ('ativo', ARRAY['id', 'organization_id', 'codigo', 'nome', 'tipo', 'num_serie']),
      ('ativo_eventos', ARRAY['organization_id', 'ativo_id', 'tipo', 'actor', 'actor_auth_uid', 'campos', 'nota', 'em']),
      ('pessoas', ARRAY['id', 'organization_id', 'nome_completo']),
      ('pessoas_equipamentos', ARRAY['organization_id', 'ativo_id', 'pessoa_id', 'estado', 'entrega', 'created_at']),
      ('pessoas_documentos', ARRAY['pessoa_id', 'organization_id', 'tipo', 'titulo', 'estado', 'emitido_em', 'deleted_at']),
      ('licenca', ARRAY['id', 'organization_id', 'produto']),
      ('licenca_lugar', ARRAY['id', 'organization_id', 'licenca_id', 'pessoa_id', 'desde', 'ate']),
      ('linha_comunicacao', ARRAY['id', 'organization_id', 'numero', 'operador_id']),
      ('linha_atribuicao', ARRAY['id', 'organization_id', 'linha_id', 'pessoa_id', 'desde', 'ate']),
      ('fleet_assignments', ARRAY['id', 'organization_id', 'driver_id', 'vehicle_id', 'starts_on', 'returned_on', 'cancelled_at']),
      ('fleet_drivers', ARRAY['id', 'organization_id', 'pessoa_id']),
      ('fleet_vehicles', ARRAY['id', 'organization_id', 'plate', 'make', 'model', 'deleted_at']),
      ('viatura_patrimonio', ARRAY['vehicle_id', 'organization_id', 'codigo']),
      ('suppliers', ARRAY['id', 'organization_id', 'name', 'deleted_at'])
    ) AS x(t, c)
  LOOP
    SELECT count(*) INTO v_n FROM unnest(v_cols) AS u(n)
     WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema::text = 'public' AND k.table_name::text = v_t AND k.column_name::text = u.n);
    IF v_n <> 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'MA22: faltam ' || v_n::text || ' colunas em ' || v_t;
    END IF;
  END LOOP;

  -- MA23 A leitura corre como um utilizador real que tem a permissão e uma ficha ligada (só lê; a avaria não se chama aqui porque escreve eventos e notificações). Sem um utilizador
  -- assim nesta base a prova não corre e a migration não depende de dados. Prefere-se quem tem equipamentos, para correr também a parte do termo.
  SELECT au.auth_user_id, pc.organization_id INTO v_uid, v_org
    FROM public.pessoas_contas pc
    JOIN public.anew_users au ON au.id = pc.anew_user_id AND au.deleted_at IS NULL AND au.auth_user_id IS NOT NULL
   WHERE pc.estado = 'activa' AND pc.revogada_em IS NULL
     AND public.has_anew_permission_in_org(au.auth_user_id, 'hr.pessoas.view.own', pc.organization_id)
   ORDER BY EXISTS (SELECT 1 FROM public.pessoas_equipamentos pe WHERE pe.pessoa_id = pc.pessoa_id AND pe.estado = 'atribuido') DESC, pc.organization_id, pc.id
   LIMIT 1;
  IF v_uid IS NOT NULL THEN
    PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid::text, 'role', 'authenticated')::text, true);
    v_resp := public.rpc_patrimonio_meus(v_org);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claims', '', true);
    IF v_resp IS NULL OR NOT (v_resp ? 'tem_ficha' AND v_resp ? 'ativos' AND v_resp ? 'licencas' AND v_resp ? 'linhas' AND v_resp ? 'viaturas') THEN
      RAISE EXCEPTION USING MESSAGE = 'MA23: a leitura dos equipamentos nao devolveu as cinco chaves';
    END IF;
    -- Nenhuma chave de custo na resposta (só se olham as chaves, nunca os textos: um produto pode chamar-se «Plano»).
    IF v_resp::text ~* '"(valor|renda|mensalidade|custo|preco|plano|fatura|contrato|fideliza)[a-z_]*"[[:space:]]*:' THEN
      RAISE EXCEPTION USING MESSAGE = 'MA23: a leitura dos equipamentos devolveu uma chave de custo';
    END IF;
  END IF;
END
$conferir$;

NOTIFY pgrst, 'reload schema';

COMMIT;
