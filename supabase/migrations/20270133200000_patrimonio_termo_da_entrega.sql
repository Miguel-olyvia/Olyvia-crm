-- 20270133200000: o termo de responsabilidade liga-se à entrega (30/11 e 1/12). Hoje «Os meus equipamentos» (rpc_patrimonio_meus, 20270133100000) diz se o termo está assinado por
-- INFERÊNCIA: procura um recibo da pessoa cujo título acabe em « · <código ou nome do ativo>» e emitido depois do registo da entrega. Não há chave entre o documento e a entrega, e um termo
-- de outro modelo com o mesmo código no título conta como o termo desse ativo; se o ativo mudar de código, o termo deixa de se achar. Esta migration faz a ligação direta.
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 1/12: a última migration aplicada é a 20270133100000. Esta base só tem as organizações do grupo de
-- teste (nike, Mudelar e as quatro do grupo BM); não é a base da Mudelar de produção.
--
-- !!! ENTRA JUNTO COM O CÓDIGO? NÃO É PRECISO. Nada do que o ecrã usa muda: a coluna é nova e nula, as duas funções mantêm a assinatura e a forma da resposta, e quem emite um termo
--  passa a ficar ligado sem o ecrã saber. O código do ecrã (src/components/ativos) não lê a coluna.
--
-- O QUE FAZ
--  1. pessoas_equipamentos: acrescenta UNIQUE (id, pessoa_id, organization_id), a chave que a ligação precisa (o mesmo desenho de pessoas_vinculos). Não muda nenhuma linha.
--  2. pessoas_documentos: coluna nova pessoa_equipamento_id (uuid, nula). FK composta (pessoa_equipamento_id, pessoa_id, organization_id) para pessoas_equipamentos, sem ação ao apagar
--     (um documento assinado é imutável: apagar a entrega com um termo ligado é recusado em vez de o alterar). CHECK: só um recibo se liga a uma entrega (o resto fica nulo).
--     Índice parcial na coluna. GRANT SELECT da coluna a authenticated, como as outras colunas de metadados (a tabela só tem concessões por coluna para authenticated: sem este GRANT a
--     coluna nova ficava invisível; o service_role tem a tabela inteira e já a cobre). Nenhuma RLS, nenhuma outra permissão, nenhum trigger novo.
--  3. rpc_ativos_termo_emitir: o INSERT do termo grava a coluna (a entrega de onde saiu o termo, a que já recebia em p_pessoa_equipamento_id). Troca-se só a lista de colunas e a de
--     valores do INSERT, lidas da definição REAL no remoto (cada âncora aparece uma só vez; a guarda confere-o).
--  4. rpc_patrimonio_meus: o estado do termo usa a ligação direta (documentos com pessoa_equipamento_id igual à entrega); a inferência pelo título fica só como recurso para os documentos
--     SEM ligação. Um documento ligado a outra entrega não conta para esta. Troca-se só a linha do título, lida da definição REAL.
--  5. Os termos que já existem ligam-se pela regra atual do título (recibo, em vigor, a aguardar assinatura ou assinado, emitido depois da entrega, título a acabar no código ou nome
--     do ativo), SÓ onde a correspondência é única: um documento que serviria a duas entregas da mesma pessoa (o mesmo ativo entregue duas vezes, ou dois ativos com o mesmo nome e sem
--     código) fica por ligar e continua a contar pelo título. A conferência diz, por organização, quantos ficaram ligados e quantos não.
--     Um termo assinado é imutável (trigger hr_documentos_assinado_imutavel): para o preencher, esta migration desliga durante o preenchimento, DENTRO desta transação e sob o bloqueio da
--     tabela, esse trigger e o de updated_at (assim a data de atualização de um termo assinado não mexe), e volta a ligá-los antes de acabar; a conferência prova que os dez triggers
--     da tabela ficaram ativos. Só se escreve a coluna nova. Os documentos entregues e os anulados não se tocam (a regra do título só os não conta).
--
-- Não mexe: nenhuma permissão, nenhuma RLS, nenhuma vista, o conteúdo nem o estado de nenhum documento, nenhuma outra função.
-- As duas funções já existem com EXECUTE só para authenticated (lido no remoto); CREATE OR REPLACE guarda isso, e o REVOKE/GRANT é repetido explicitamente e provado na conferência.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada). À mão: repor as duas funções (as definições de 20270133100000 e do remoto antes desta)
-- e largar a coluna, a FK, a CHECK, o índice e a UNIQUE (só se nenhuma linha estiver ligada: o que se ligou perde-se).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n     integer;
  v_t     text;
  v_def   text;
  v_anc   text;
  v_core  text;
BEGIN
  -- TL01 A ligação ainda não existe: nem a coluna, nem a FK, nem a CHECK, nem o índice, nem a UNIQUE.
  SELECT count(*) INTO v_n FROM information_schema.columns k WHERE k.table_schema::text = 'public' AND k.table_name::text = 'pessoas_documentos' AND k.column_name::text = 'pessoa_equipamento_id';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL01: pessoas_documentos ja tem a coluna pessoa_equipamento_id';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE k.conname::text IN ('pessoas_documentos_entrega_fkey', 'pessoas_documentos_entrega_so_recibo', 'pessoas_equipamentos_id_pessoa_org_key');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL01: ja existe uma restricao desta migration: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM pg_indexes i WHERE i.schemaname::text = 'public' AND i.indexname::text IN ('idx_pessoas_documentos_entrega', 'pessoas_equipamentos_id_pessoa_org_key');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL01: ja existe um indice desta migration: ' || v_n::text;
  END IF;

  -- TL02 As tabelas existem e as duas funções existem, uma só de cada.
  FOREACH v_t IN ARRAY ARRAY['public.pessoas_documentos', 'public.pessoas_equipamentos', 'public.ativo', 'public.anew_organizations'] LOOP
    IF to_regclass(v_t) IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'TL02: falta a tabela ' || v_t;
    END IF;
  END LOOP;
  IF to_regprocedure('public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)') IS NULL OR to_regprocedure('public.rpc_patrimonio_meus(uuid)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'TL02: falta rpc_ativos_termo_emitir(uuid, uuid, text, uuid) ou rpc_patrimonio_meus(uuid)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text IN ('rpc_ativos_termo_emitir', 'rpc_patrimonio_meus');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL02: as funcoes sao ' || v_n::text || ' (esperado uma de cada)';
  END IF;

  -- TL03 As âncoras da definição real: cada uma aparece UMA só vez, e nenhuma das duas funções fala já da coluna.
  v_def := pg_get_functiondef('public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)'::regprocedure);
  -- (o parâmetro p_pessoa_equipamento_id já lá está: o que se procura é a coluna no INSERT)
  IF position('modelo_id, pessoa_equipamento_id,' IN v_def) > 0 OR position('v_modelo.id, p_pessoa_equipamento_id,' IN v_def) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL03: rpc_ativos_termo_emitir ja grava a ligacao';
  END IF;
  v_anc := $a$pessoa_id, organization_id, modelo_id,$a$;
  IF (length(v_def) - length(replace(v_def, v_anc, ''))) / length(v_anc) <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL03: a ancora da lista de colunas do INSERT nao aparece uma so vez em rpc_ativos_termo_emitir';
  END IF;
  v_anc := $a$v_linha.pessoa_id, p_organization_id, v_modelo.id,$a$;
  IF (length(v_def) - length(replace(v_def, v_anc, ''))) / length(v_anc) <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL03: a ancora da lista de valores do INSERT nao aparece uma so vez em rpc_ativos_termo_emitir';
  END IF;
  v_def := pg_get_functiondef('public.rpc_patrimonio_meus(uuid)'::regprocedure);
  IF position('d.pessoa_equipamento_id' IN v_def) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL03: rpc_patrimonio_meus ja usa a ligacao';
  END IF;
  v_core := $a$right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)$a$;
  v_anc := 'AND ' || v_core || ')';
  IF (length(v_def) - length(replace(v_def, v_anc, ''))) / length(v_anc) <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL03: a ancora do titulo nao aparece uma so vez em rpc_patrimonio_meus';
  END IF;

  -- TL04 A tabela só tem concessões por coluna para authenticated (por isso a coluna nova tem de ser concedida), e os três triggers que o preenchimento desliga existem, ativos,
  -- no meio dos dez que a tabela tem.
  IF has_table_privilege('authenticated', 'public.pessoas_documentos', 'SELECT') THEN
    RAISE EXCEPTION USING MESSAGE = 'TL04: authenticated ja tem SELECT na tabela inteira: a coluna nova nao precisa de GRANT e a premissa mudou';
  END IF;
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE t.tgrelid = 'public.pessoas_documentos'::regclass AND NOT t.tgisinternal AND t.tgenabled::text = 'O';
  IF v_n <> 10 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL04: os triggers ativos de pessoas_documentos sao ' || v_n::text || ' (esperado 10)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE t.tgrelid = 'public.pessoas_documentos'::regclass AND t.tgname::text IN ('trg_pessoas_documentos_assinado_imutavel', 'trg_pessoas_documentos_updated_at');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL04: faltam os triggers que o preenchimento desliga: ' || v_n::text || ' de 2';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. a chave de pessoas_equipamentos
ALTER TABLE public.pessoas_equipamentos ADD CONSTRAINT pessoas_equipamentos_id_pessoa_org_key UNIQUE (id, pessoa_id, organization_id);

-- ------------------------------------------------------------------------------------------------ 2. a coluna e a ligação em pessoas_documentos
ALTER TABLE public.pessoas_documentos ADD COLUMN pessoa_equipamento_id uuid;
ALTER TABLE public.pessoas_documentos ADD CONSTRAINT pessoas_documentos_entrega_fkey
  FOREIGN KEY (pessoa_equipamento_id, pessoa_id, organization_id) REFERENCES public.pessoas_equipamentos (id, pessoa_id, organization_id);
ALTER TABLE public.pessoas_documentos ADD CONSTRAINT pessoas_documentos_entrega_so_recibo
  CHECK (pessoa_equipamento_id IS NULL OR tipo = 'recibo');
CREATE INDEX idx_pessoas_documentos_entrega ON public.pessoas_documentos (pessoa_equipamento_id) WHERE pessoa_equipamento_id IS NOT NULL;
COMMENT ON COLUMN public.pessoas_documentos.pessoa_equipamento_id IS 'A entrega (pessoas_equipamentos) de onde saiu este termo de responsabilidade; nula nos outros documentos e nos termos antigos que a regra do título não distinguia. Gravada por rpc_ativos_termo_emitir. Desde 20270133200000.';
GRANT SELECT (pessoa_equipamento_id) ON TABLE public.pessoas_documentos TO authenticated;

-- ------------------------------------------------------------------------------------------------ 3. quem emite o termo passa a gravar a ligação
DO $emitir$
DECLARE
  v_def  text;
  v_novo text;
BEGIN
  v_def := pg_get_functiondef('public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)'::regprocedure);
  v_novo := replace(v_def, $a$pessoa_id, organization_id, modelo_id,$a$, $a$pessoa_id, organization_id, modelo_id, pessoa_equipamento_id,$a$);
  v_novo := replace(v_novo, $a$v_linha.pessoa_id, p_organization_id, v_modelo.id,$a$, $a$v_linha.pessoa_id, p_organization_id, v_modelo.id, p_pessoa_equipamento_id,$a$);
  IF v_novo = v_def OR position('modelo_id, pessoa_equipamento_id,' IN v_novo) = 0 OR position('v_modelo.id, p_pessoa_equipamento_id,' IN v_novo) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL10: a troca no INSERT de rpc_ativos_termo_emitir nao se fez';
  END IF;
  EXECUTE v_novo;
END
$emitir$;
REVOKE ALL ON FUNCTION public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------------------------ 4. «Os meus equipamentos» usa a ligação direta
DO $meus$
DECLARE
  v_def  text;
  v_novo text;
  v_core text;
BEGIN
  v_def := pg_get_functiondef('public.rpc_patrimonio_meus(uuid)'::regprocedure);
  v_core := $a$right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)$a$;
  -- A linha do título é a última condição da subconsulta do termo; o «)» do fim fecha essa subconsulta. Fica: ligado a esta entrega, OU sem ligação e a bater pelo título.
  v_novo := replace(v_def, 'AND ' || v_core || ')',
                    'AND (d.pessoa_equipamento_id = pe.id OR (d.pessoa_equipamento_id IS NULL AND ' || v_core || ')))');
  IF v_novo = v_def OR position('d.pessoa_equipamento_id = pe.id' IN v_novo) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL11: a troca no estado do termo de rpc_patrimonio_meus nao se fez';
  END IF;
  EXECUTE v_novo;
END
$meus$;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_meus(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_meus(uuid) TO authenticated;

-- ------------------------------------------------------------------------------------------------ 5. ligar os termos que já existem, só onde a correspondência é única
DO $ligar$
DECLARE
  v_n integer;
BEGIN
  -- Um termo assinado é imutável e a data de atualização não deve mexer: os dois triggers desligam-se aqui, sob o bloqueio da tabela e dentro desta transação, e ligam-se logo a seguir.
  ALTER TABLE public.pessoas_documentos DISABLE TRIGGER trg_pessoas_documentos_assinado_imutavel;
  ALTER TABLE public.pessoas_documentos DISABLE TRIGGER trg_pessoas_documentos_updated_at;

  WITH cand AS (
    SELECT d.id AS doc, pe.id AS pe
      FROM public.pessoas_documentos d
      JOIN public.pessoas_equipamentos pe ON pe.pessoa_id = d.pessoa_id AND pe.organization_id = d.organization_id AND pe.ativo_id IS NOT NULL
      JOIN public.ativo a ON a.id = pe.ativo_id AND a.organization_id = pe.organization_id
     WHERE d.tipo = 'recibo' AND d.deleted_at IS NULL AND d.estado IN ('a_aguardar_assinatura', 'assinado') AND d.pessoa_equipamento_id IS NULL
       AND d.emitido_em >= pe.created_at
       AND right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)),
  unicos AS (SELECT c.doc, (array_agg(c.pe))[1] AS pe FROM cand c GROUP BY c.doc HAVING count(*) = 1)
  UPDATE public.pessoas_documentos d SET pessoa_equipamento_id = u.pe FROM unicos u WHERE d.id = u.doc;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'TL: termos ligados pelo titulo (correspondencia unica): %', v_n;

  ALTER TABLE public.pessoas_documentos ENABLE TRIGGER trg_pessoas_documentos_assinado_imutavel;
  ALTER TABLE public.pessoas_documentos ENABLE TRIGGER trg_pessoas_documentos_updated_at;
END
$ligar$;

-- ------------------------------------------------------------------------------------------------ conferir (nada de escrever dados: só se lê e se prova)
DO $conferir$
DECLARE
  v_n     integer;
  v_f     text;
  v_def   text;
  v_uid   uuid;
  v_org   uuid;
  v_resp  jsonb;
  v_cols  integer;
  r       record;
BEGIN
  -- TL20 A coluna, a UNIQUE, a FK (sem ação ao apagar, as três colunas), a CHECK e o índice existem como se desenhou.
  SELECT count(*) INTO v_n FROM information_schema.columns k
   WHERE k.table_schema::text = 'public' AND k.table_name::text = 'pessoas_documentos' AND k.column_name::text = 'pessoa_equipamento_id' AND k.data_type::text = 'uuid' AND k.is_nullable::text = 'YES';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL20: a coluna pessoa_equipamento_id nao e uuid nula';
  END IF;
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k
   WHERE k.conrelid = 'public.pessoas_documentos'::regclass AND k.conname::text = 'pessoas_documentos_entrega_fkey' AND k.contype::text = 'f' AND k.confdeltype::text = 'a';
  IF v_def IS NULL OR position('(pessoa_equipamento_id, pessoa_id, organization_id)' IN v_def) = 0 OR position('pessoas_equipamentos(id, pessoa_id, organization_id)' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL20: pessoas_documentos_entrega_fkey nao e a esperada: ' || coalesce(v_def, 'em falta');
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE (k.conrelid = 'public.pessoas_documentos'::regclass AND k.conname::text = 'pessoas_documentos_entrega_so_recibo' AND k.contype::text = 'c')
      OR (k.conrelid = 'public.pessoas_equipamentos'::regclass AND k.conname::text = 'pessoas_equipamentos_id_pessoa_org_key' AND k.contype::text = 'u');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL20: faltam a CHECK ou a UNIQUE (' || v_n::text || ' de 2)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_indexes i WHERE i.schemaname::text = 'public' AND i.indexname::text = 'idx_pessoas_documentos_entrega';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL20: falta o indice idx_pessoas_documentos_entrega';
  END IF;

  -- TL21 As concessões por coluna: authenticated lê todas as colunas menos as três fechadas (conteúdo, IP e agente) e a coluna nova está concedida; anon não tem nada.
  SELECT count(*) INTO v_cols FROM information_schema.columns k WHERE k.table_schema::text = 'public' AND k.table_name::text = 'pessoas_documentos';
  SELECT count(*) INTO v_n FROM information_schema.columns k
   WHERE k.table_schema::text = 'public' AND k.table_name::text = 'pessoas_documentos' AND has_column_privilege('authenticated', 'public.pessoas_documentos', k.column_name::text, 'SELECT');
  IF v_n <> v_cols - 3 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL21: authenticated le ' || v_n::text || ' de ' || v_cols::text || ' colunas (esperado todas menos 3)';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.pessoas_documentos', 'pessoa_equipamento_id', 'SELECT')
     OR NOT has_column_privilege('service_role', 'public.pessoas_documentos', 'pessoa_equipamento_id', 'SELECT')
     OR has_column_privilege('anon', 'public.pessoas_documentos', 'pessoa_equipamento_id', 'SELECT')
     OR has_column_privilege('authenticated', 'public.pessoas_documentos', 'corpo_html', 'SELECT')
     OR has_column_privilege('authenticated', 'public.pessoas_documentos', 'assinatura_ip', 'SELECT')
     OR has_column_privilege('authenticated', 'public.pessoas_documentos', 'assinatura_user_agent', 'SELECT')
     OR has_table_privilege('authenticated', 'public.pessoas_documentos', 'SELECT') THEN
    RAISE EXCEPTION USING MESSAGE = 'TL21: as concessoes de pessoas_documentos nao ficaram como o esperado';
  END IF;

  -- TL22 Os dez triggers voltaram todos a estar ativos.
  SELECT count(*) INTO v_n FROM pg_trigger t WHERE t.tgrelid = 'public.pessoas_documentos'::regclass AND NOT t.tgisinternal AND t.tgenabled::text = 'O';
  IF v_n <> 10 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL22: os triggers ativos de pessoas_documentos sao ' || v_n::text || ' (esperado 10)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_trigger t WHERE t.tgrelid = 'public.pessoas_documentos'::regclass AND NOT t.tgisinternal;
  IF v_n <> 10 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL22: pessoas_documentos tem ' || v_n::text || ' triggers (esperado 10)';
  END IF;

  -- TL23 As duas funções: uma só de cada nome, SECURITY DEFINER, search_path vazio, só authenticated; a de emitir grava a ligação; a de ler usa a ligação e guarda o título como recurso.
  FOREACH v_f IN ARRAY ARRAY['public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)', 'public.rpc_patrimonio_meus(uuid)'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p
     WHERE p.oid = to_regprocedure(v_f)
       AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
       AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
       AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'TL23: ' || v_f || ' tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated';
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text IN ('rpc_ativos_termo_emitir', 'rpc_patrimonio_meus');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL23: as funcoes sao ' || v_n::text || ' (esperado uma de cada)';
  END IF;
  v_def := pg_get_functiondef('public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)'::regprocedure);
  IF position('modelo_id, pessoa_equipamento_id,' IN v_def) = 0 OR position('v_modelo.id, p_pessoa_equipamento_id,' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL23: rpc_ativos_termo_emitir nao grava a ligacao';
  END IF;
  v_def := pg_get_functiondef('public.rpc_patrimonio_meus(uuid)'::regprocedure);
  IF position('d.pessoa_equipamento_id = pe.id' IN v_def) = 0 OR position('d.pessoa_equipamento_id IS NULL' IN v_def) = 0 OR position('right(d.titulo' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL23: rpc_patrimonio_meus nao usa a ligacao com o titulo como recurso';
  END IF;

  -- TL24 O preenchimento: nenhum termo ligado falha a regra do título; nenhum com correspondência única ficou por ligar nem um ambíguo foi ligado.
  SELECT count(*) INTO v_n FROM public.pessoas_documentos d
   WHERE d.pessoa_equipamento_id IS NOT NULL AND d.tipo <> 'recibo';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL24: ha documentos que nao sao recibos ligados a uma entrega: ' || v_n::text;
  END IF;
  WITH cand AS (
    SELECT d.id AS doc, pe.id AS pe
      FROM public.pessoas_documentos d
      JOIN public.pessoas_equipamentos pe ON pe.pessoa_id = d.pessoa_id AND pe.organization_id = d.organization_id AND pe.ativo_id IS NOT NULL
      JOIN public.ativo a ON a.id = pe.ativo_id AND a.organization_id = pe.organization_id
     WHERE d.tipo = 'recibo' AND d.deleted_at IS NULL AND d.estado IN ('a_aguardar_assinatura', 'assinado')
       AND d.emitido_em >= pe.created_at
       AND right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)),
  n AS (SELECT c.doc, count(*) AS c, (array_agg(c.pe))[1] AS pe1 FROM cand c GROUP BY c.doc)
  SELECT count(*) INTO v_n FROM n JOIN public.pessoas_documentos d ON d.id = n.doc
   WHERE (n.c = 1 AND d.pessoa_equipamento_id IS DISTINCT FROM n.pe1) OR (n.c > 1 AND d.pessoa_equipamento_id IS NOT NULL);
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'TL24: o preenchimento nao seguiu a regra (unica = ligada, ambigua = por ligar): ' || v_n::text || ' casos';
  END IF;
  -- O que ficou ligado e o que ficou por ligar, por organização (aparece no resultado do push).
  FOR r IN
    WITH em_vigor AS (
      SELECT d.id, d.organization_id, d.pessoa_equipamento_id FROM public.pessoas_documentos d
       WHERE d.tipo = 'recibo' AND d.deleted_at IS NULL AND d.estado IN ('a_aguardar_assinatura', 'assinado')),
    cand AS (
      SELECT d.id AS doc, pe.id AS pe
        FROM public.pessoas_documentos d
        JOIN public.pessoas_equipamentos pe ON pe.pessoa_id = d.pessoa_id AND pe.organization_id = d.organization_id AND pe.ativo_id IS NOT NULL
        JOIN public.ativo a ON a.id = pe.ativo_id AND a.organization_id = pe.organization_id
       WHERE d.tipo = 'recibo' AND d.deleted_at IS NULL AND d.estado IN ('a_aguardar_assinatura', 'assinado')
         AND d.emitido_em >= pe.created_at
         AND right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)),
    n AS (SELECT c.doc, count(*) AS c FROM cand c GROUP BY c.doc)
    SELECT o.name::text AS org, count(*) AS recibos,
           count(*) FILTER (WHERE e.pessoa_equipamento_id IS NOT NULL) AS ligados,
           count(*) FILTER (WHERE n.c > 1) AS ambiguos,
           count(*) FILTER (WHERE n.c IS NULL) AS sem_correspondencia
      FROM em_vigor e
      JOIN public.anew_organizations o ON o.id = e.organization_id
      LEFT JOIN n ON n.doc = e.id
     GROUP BY o.name
     ORDER BY o.name
  LOOP
    RAISE NOTICE 'TL: % | recibos em vigor %, ligados %, por ligar por serem ambiguos %, sem correspondencia (nao sao termos de um ativo) %', r.org, r.recibos, r.ligados, r.ambiguos, r.sem_correspondencia;
  END LOOP;

  -- TL25 A leitura corre como um utilizador real com a permissão e uma ficha ligada (só lê). Prefere-se quem tem equipamentos, para correr também a parte do termo. Sem um utilizador
  -- assim nesta base a prova não corre e a migration não depende de dados.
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
      RAISE EXCEPTION USING MESSAGE = 'TL25: a leitura dos equipamentos nao devolveu as cinco chaves';
    END IF;
  END IF;
  -- A condição nova do termo analisa-se mesmo sem dados (colunas e tipos resolvem-se na análise, e WHERE false não lê linhas): o que o PL/pgSQL só confere ao correr.
  PERFORM 1 FROM (
    SELECT (SELECT max(d.estado)
              FROM public.pessoas_documentos d
             WHERE d.pessoa_id = pe.pessoa_id AND d.organization_id = pe.organization_id AND d.tipo = 'recibo' AND d.deleted_at IS NULL
               AND d.estado IN ('a_aguardar_assinatura', 'assinado')
               AND d.emitido_em >= pe.created_at
               AND (d.pessoa_equipamento_id = pe.id OR (d.pessoa_equipamento_id IS NULL AND right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)))) AS termo
      FROM public.pessoas_equipamentos pe
      JOIN public.ativo a ON a.id = pe.ativo_id AND a.organization_id = pe.organization_id
     WHERE false) z;
END
$conferir$;

NOTIFY pgrst, 'reload schema';

COMMIT;
