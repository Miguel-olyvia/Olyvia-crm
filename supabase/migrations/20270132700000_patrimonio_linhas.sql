-- 20270132700000: P5 do plano dos Ativos (30/11). As linhas de comunicações: o número, o operador, o plano, a mensalidade, a fidelização, o aparelho (um
-- telemóvel) e quem usa a linha. Uma linha pertence à empresa que paga; o utilizador é uma pessoa (um só aberto de cada vez) e o aparelho é um telemóvel de
-- Pessoas. A linha e o aparelho mudam de pessoa em momentos diferentes: a atribuição da linha NÃO toca em pessoas_equipamentos.
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a 20270132650000;
-- P1, P2, P3, P3b e P4 estão aplicadas, e as permissões ativos.linhas.view e ativos.linhas.edit já existem (só no Super Admin, decisão do dono): esta
-- migration não cria nem dá permissões. As âncoras abaixo são as dos corpos REAIS (pg_get_functiondef) de patrimonio_ler_extra (P4), ativos_itens_por_devolver
-- (P4) e rpc_ativos_por_devolver (P4); rpc_ativo_ler já chama patrimonio_ler_extra com a permissão das linhas, por isso não se mexe nela.
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/pages/ativos, src/hooks/ativos, src/translations, App.tsx, menuConfig) !!! ---------
--  A saída de um colaborador (HRV14) passa a bloquear também enquanto houver uma linha aberta em seu nome (quarto ramo de ativos_itens_por_devolver).
--  Aplicada sozinha, o ecrã antigo não conhece a origem «linha»: ignora-a (porDevolver.ts só aceita as origens que conhece) e quem sai fica com um
--  bloqueio que não vê. O código novo (porDevolver.ts, ListaPorDevolver) trata-a à parte e mostra «Devolver linha» e «Reatribuir». O código novo sem
--  a migration funciona (o separador diz «ainda não disponível»).
--
-- O QUE FAZ
--  1. Duas tabelas, só pelas RPC (RLS ligada e FORCE, nenhuma política, NENHUM GRANT: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a
--     tabela nova, por isso o REVOKE é explícito): linha_comunicacao (o número em E.164, o tipo, o operador, o plano, os dados, a mensalidade, a fidelização,
--     o aparelho, o estado) e linha_atribuicao (o utilizador: pessoa, desde, ate, motivo; um só aberto por linha). NENHUMA coluna guarda PIN, PUK nem código.
--     O número guarda-se SEMPRE normalizado na base (+ e 9 a 15 dígitos): '912345678' e '+351912345678' são o mesmo número, e a unicidade parcial apanha-os.
--  2. patrimonio_eventos (da P4) ganha a chave composta da linha e as duas CHECK de lista fechada alargam-se (tipos e campos da linha, sem perder os das
--     licenças); uma regra nova diz que um evento de linha tem linha_id e um evento de licença não.
--  3. Funções internas, sem EXECUTE para ninguém de fora: patrimonio_linha_normalizar, patrimonio_linha_json, patrimonio_linha_guarda (o operador é um
--     fornecedor da mesma organização), patrimonio_linha_aparelho_validar (telemóvel ativo do grupo pessoa) e patrimonio_evento_linha.
--  4. Oito RPC (SECURITY DEFINER, search_path vazio, só authenticated): rpc_linhas_listar, rpc_linhas_opcoes, rpc_linha_ler, rpc_linha_gravar,
--     rpc_linha_cancelar, rpc_linha_atribuir, rpc_linha_devolver e rpc_linha_aparelho_definir. As que escrevem tomam FOR UPDATE da linha; as que abrem a linha a
--     uma pessoa tomam o trinco de hr_equipamentos (o mesmo da saída HRV14). A mensalidade só sai e só se escreve com ativos.custos.view; o nome do operador
--     só com suppliers.view ou ativos.edit; o nome de quem usa a linha só com hr.pessoas.view ou ativos.linhas.edit; o aparelho só com ativos.view.
--  5. Três substituições exactas no corpo real, cada âncora UMA só vez (senão a migration pára): patrimonio_ler_extra (as linhas de um telemóvel, só com
--     p_lin, e a mensalidade só com p_custos), ativos_itens_por_devolver (quarto ramo, origem 'linha') e rpc_ativos_por_devolver (a permissão de ver linhas
--     e os itens escondidos contados sem dados).
--
-- Códigos novos: ATV74 linha não encontrada, ATV75 dados inválidos (o DETAIL diz a chave), ATV76 número repetido, ATV77 o aparelho não serve, ATV78
-- atribuição inválida. Sem alertas de fim de fidelização: o documento não os pede.
-- Não mexe: rpc_ativo_criar, rpc_ativo_alterar, rpc_ativo_desativar, rpc_hr_vinculo_terminar, cg_*, as requisições, a Frota, as permissões.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_src text;
BEGIN
  -- LN01 As tabelas novas ainda não existem.
  IF to_regclass('public.linha_comunicacao') IS NOT NULL OR to_regclass('public.linha_atribuicao') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'LN01: ja existe linha_comunicacao ou linha_atribuicao';
  END IF;
  -- LN02 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_linha_normalizar', 'patrimonio_linha_json', 'patrimonio_linha_guarda', 'patrimonio_linha_aparelho_validar', 'patrimonio_evento_linha',
                             'rpc_linhas_listar', 'rpc_linhas_opcoes', 'rpc_linha_ler', 'rpc_linha_gravar', 'rpc_linha_cancelar', 'rpc_linha_atribuir', 'rpc_linha_devolver',
                             'rpc_linha_aparelho_definir');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN02: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- LN03 As dependências existem: a P1, a P3 e a P4 (patrimonio_pode, patrimonio_ler_extra, os leitores de chaves, patrimonio_eventos), as permissões e o resto.
  IF to_regprocedure('public.patrimonio_pode(uuid, text)') IS NULL
     OR to_regprocedure('public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_texto(jsonb, text, integer)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_data(jsonb, text, date, date)') IS NULL
     OR to_regprocedure('public.ativos_exigir(uuid, text)') IS NULL
     OR to_regprocedure('public.ativos_hoje()') IS NULL
     OR to_regprocedure('public.ativos_itens_por_devolver(uuid, uuid)') IS NULL
     OR to_regprocedure('public.rpc_ativos_por_devolver(uuid, uuid, integer)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'LN03: falta uma funcao de que esta migration depende (P1, P3 ou P4)';
  END IF;
  SELECT count(*) INTO v_n FROM public.anew_permissions p
   WHERE p.code IN ('ativos.linhas.view', 'ativos.linhas.edit', 'ativos.custos.view', 'ativos.view', 'ativos.edit', 'hr.pessoas.view', 'suppliers.view');
  IF v_n <> 7 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN03: faltam permissoes das linhas ou do RH: ' || v_n::text || ' de 7';
  END IF;
  -- LN04 As chaves únicas (id, organization_id) em que as chaves estrangeiras compostas assentam, e as tabelas ligadas.
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE (k.conrelid = 'public.pessoas'::regclass AND k.conname::text = 'pessoas_id_org_key')
      OR (k.conrelid = 'public.ativo'::regclass AND k.conname::text = 'ativo_id_org_key');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN04: faltam pessoas_id_org_key ou ativo_id_org_key: ' || v_n::text || ' de 2';
  END IF;
  IF to_regclass('public.patrimonio_eventos') IS NULL OR to_regclass('public.licenca_lugar') IS NULL OR to_regclass('public.anew_users') IS NULL
     OR to_regclass('public.anew_organizations') IS NULL OR to_regclass('public.suppliers') IS NULL OR to_regclass('public.pessoas_equipamentos') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'LN04: falta uma tabela de que as linhas dependem';
  END IF;
  -- LN05 patrimonio_ler_extra ainda não leva as linhas, e a âncora do fim do ramo das licenças existe uma só vez.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'::regprocedure;
  IF position('linha_comunicacao' IN v_src) > 0 OR position('licenca_lugar' IN v_src) = 0
     OR (length(v_src) - length(replace(v_src, 'AND ll.ate IS NULL), ''[]''::jsonb)) ELSE ''{}''::jsonb END', ''))) / length('AND ll.ate IS NULL), ''[]''::jsonb)) ELSE ''{}''::jsonb END') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN05: patrimonio_ler_extra nao esta como a P4 a deixou';
  END IF;
  -- LN06 O quarto ramo ainda não existe e a âncora do fim das licenças existe uma só vez.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.ativos_itens_por_devolver(uuid, uuid)'::regprocedure;
  IF position('linha_atribuicao' IN v_src) > 0 OR position('licenca_lugar' IN v_src) = 0
     OR (length(v_src) - length(replace(v_src, 'AND ll.ate IS NULL', ''))) / length('AND ll.ate IS NULL') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN06: ativos_itens_por_devolver nao esta como a P4 a deixou';
  END IF;
  -- LN07 rpc_ativos_por_devolver ainda não trata as linhas e já trata as licenças (P4).
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.rpc_ativos_por_devolver(uuid, uuid, integer)'::regprocedure;
  IF position('ativos.linhas.view' IN v_src) > 0 OR position('ativos.licencas.view' IN v_src) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN07: rpc_ativos_por_devolver nao esta como a P4 a deixou';
  END IF;
  -- LN08 patrimonio_eventos tem as duas CHECK que se vão alargar, com o que a P4 lá pôs, e ainda não tem a chave da linha.
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.conname::text IN ('patrimonio_eventos_tipo', 'patrimonio_eventos_campos');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN08: faltam as CHECK patrimonio_eventos_tipo e patrimonio_eventos_campos: ' || v_n::text || ' de 2';
  END IF;
  SELECT string_agg(pg_get_constraintdef(k.oid), ' ') INTO v_src FROM pg_constraint k
   WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.conname::text IN ('patrimonio_eventos_tipo', 'patrimonio_eventos_campos');
  IF position('refaturacao_alterada' IN v_src) = 0 OR position('''refaturacao''' IN v_src) = 0 OR position('linha_' IN v_src) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN08: as CHECK de patrimonio_eventos nao estao como a P4 as deixou';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.conname::text IN ('patrimonio_eventos_linha_fkey', 'patrimonio_eventos_tipo_dono');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN08: patrimonio_eventos ja tem a chave ou a regra das linhas';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. as tabelas
CREATE TABLE public.linha_comunicacao (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL,
  numero              text NOT NULL,
  tipo                text NOT NULL,
  operador_id         uuid,
  plano               text,
  dados_gb            numeric(8,2),
  dados_ilimitados    boolean NOT NULL DEFAULT false,
  mensalidade         numeric(10,2),
  moeda               text NOT NULL DEFAULT 'EUR',
  fidelizacao_ate     date,
  aparelho_ativo_id   uuid,
  estado              text NOT NULL DEFAULT 'ativa',
  cancelada_em        date,
  notas               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          uuid,
  CONSTRAINT linha_comunicacao_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT linha_comunicacao_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.anew_organizations(id) ON DELETE RESTRICT,
  CONSTRAINT linha_comunicacao_operador_fkey FOREIGN KEY (operador_id) REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT linha_comunicacao_aparelho_fkey FOREIGN KEY (aparelho_ativo_id, organization_id) REFERENCES public.ativo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT linha_comunicacao_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT linha_comunicacao_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  -- O número guarda-se normalizado (E.164): '912345678' e '+351912345678' nunca são dois números. A normalização faz-se na RPC; a CHECK é a rede.
  CONSTRAINT linha_comunicacao_numero CHECK (numero ~ '^\+[0-9]{9,15}$'),
  CONSTRAINT linha_comunicacao_tipo CHECK (tipo IN ('voz', 'dados', 'fixa', 'central')),
  CONSTRAINT linha_comunicacao_plano CHECK (plano IS NULL OR (plano = btrim(plano) AND length(plano) BETWEEN 1 AND 120 AND plano !~ '[[:cntrl:]]')),
  CONSTRAINT linha_comunicacao_dados CHECK (dados_gb IS NULL OR (dados_gb >= 0 AND dados_gb <= 99999.99)),
  -- Dados ilimitados não têm limite em GB.
  CONSTRAINT linha_comunicacao_ilimitados CHECK (NOT dados_ilimitados OR dados_gb IS NULL),
  CONSTRAINT linha_comunicacao_mensalidade CHECK (mensalidade IS NULL OR (mensalidade >= 0 AND mensalidade <= 99999999.99)),
  CONSTRAINT linha_comunicacao_moeda CHECK (moeda IN ('EUR', 'USD')),
  CONSTRAINT linha_comunicacao_fidelizacao CHECK (fidelizacao_ate IS NULL OR (fidelizacao_ate >= '2000-01-01' AND fidelizacao_ate <= '2100-01-01')),
  CONSTRAINT linha_comunicacao_estado CHECK (estado IN ('ativa', 'suspensa', 'cancelada')),
  CONSTRAINT linha_comunicacao_cancelada CHECK ((estado <> 'cancelada' AND cancelada_em IS NULL) OR (estado = 'cancelada' AND cancelada_em IS NOT NULL AND cancelada_em >= '2000-01-01' AND cancelada_em <= '2100-01-01')),
  CONSTRAINT linha_comunicacao_notas CHECK (notas IS NULL OR (notas = btrim(notas) AND length(notas) BETWEEN 1 AND 1000 AND notas !~ '[[:cntrl:]]'))
);
-- Um número só se repete se a linha anterior estiver cancelada.
CREATE UNIQUE INDEX linha_comunicacao_numero_key ON public.linha_comunicacao (organization_id, numero) WHERE estado <> 'cancelada';
CREATE INDEX idx_linha_comunicacao_org_estado ON public.linha_comunicacao (organization_id, estado);
CREATE INDEX idx_linha_comunicacao_aparelho ON public.linha_comunicacao (aparelho_ativo_id, organization_id) WHERE aparelho_ativo_id IS NOT NULL;
CREATE INDEX idx_linha_comunicacao_operador ON public.linha_comunicacao (operador_id) WHERE operador_id IS NOT NULL;
CREATE INDEX idx_linha_comunicacao_created_by ON public.linha_comunicacao (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX idx_linha_comunicacao_updated_by ON public.linha_comunicacao (updated_by) WHERE updated_by IS NOT NULL;

CREATE TABLE public.linha_atribuicao (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  linha_id        uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  desde           date NOT NULL,
  ate             date,
  fim_motivo      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  CONSTRAINT linha_atribuicao_linha_fkey FOREIGN KEY (linha_id, organization_id) REFERENCES public.linha_comunicacao(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT linha_atribuicao_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT linha_atribuicao_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT linha_atribuicao_desde CHECK (desde >= '2000-01-01' AND desde <= '2100-01-01'),
  CONSTRAINT linha_atribuicao_fim CHECK ((ate IS NULL AND fim_motivo IS NULL) OR (ate IS NOT NULL AND ate >= desde AND fim_motivo IN ('devolvida', 'reatribuida')))
);
-- Uma linha só tem UM utilizador aberto de cada vez.
CREATE UNIQUE INDEX linha_atribuicao_aberta_key ON public.linha_atribuicao (linha_id) WHERE ate IS NULL;
CREATE INDEX idx_linha_atribuicao_pessoa_aberta ON public.linha_atribuicao (organization_id, pessoa_id) WHERE ate IS NULL;
CREATE INDEX idx_linha_atribuicao_linha ON public.linha_atribuicao (organization_id, linha_id, desde DESC);
CREATE INDEX idx_linha_atribuicao_pessoa ON public.linha_atribuicao (pessoa_id, organization_id);
CREATE INDEX idx_linha_atribuicao_created_by ON public.linha_atribuicao (created_by) WHERE created_by IS NOT NULL;

ALTER TABLE public.linha_comunicacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linha_comunicacao FORCE ROW LEVEL SECURITY;
ALTER TABLE public.linha_atribuicao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linha_atribuicao FORCE ROW LEVEL SECURITY;

-- Direitos: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela nova. Nada disto se lê nem escreve de fora.
REVOKE ALL ON TABLE public.linha_comunicacao FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.linha_atribuicao FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.linha_comunicacao IS 'Linhas de comunicações de uma empresa (a que paga): número em E.164, operador, plano, dados, mensalidade, fidelização e aparelho. Só se escreve pelas rpc_linha_*. Nenhuma coluna guarda PIN, PUK nem código. RLS FORCE, sem políticas e sem grants. Desde 20270132700000.';
COMMENT ON TABLE public.linha_atribuicao IS 'Quem usa a linha: uma pessoa, aberta enquanto ate for nulo (uma só aberta por linha). Uma atribuição fechada nunca se reabre: reatribuir fecha e abre outra. Não toca em pessoas_equipamentos. RLS FORCE, sem políticas e sem grants. Desde 20270132700000.';
COMMENT ON COLUMN public.linha_comunicacao.numero IS 'Número normalizado em E.164 (+ e 9 a 15 dígitos): a RPC normaliza, a CHECK é a rede. Desde 20270132700000.';
COMMENT ON COLUMN public.linha_comunicacao.mensalidade IS 'Mensalidade sem IVA, na moeda da linha. Só se lê e escreve com ativos.custos.view. Desde 20270132700000.';

-- O histórico (patrimonio_eventos, da P4) passa a servir também as linhas: a chave composta, as duas CHECK de lista fechada alargadas (copiadas do que lá está, mais as
-- do que é da linha) e a regra de quem é o dono do evento (um evento de linha tem linha_id, um de licença não).
ALTER TABLE public.patrimonio_eventos DROP CONSTRAINT patrimonio_eventos_tipo;
ALTER TABLE public.patrimonio_eventos DROP CONSTRAINT patrimonio_eventos_campos;
ALTER TABLE public.patrimonio_eventos ADD CONSTRAINT patrimonio_eventos_tipo CHECK (tipo IN ('licenca_criada', 'licenca_alterada', 'licenca_cancelada', 'lugar_atribuido',
  'lugar_libertado', 'lugar_reatribuido', 'refaturacao_alterada', 'linha_criada', 'linha_alterada', 'linha_cancelada', 'linha_atribuida', 'linha_devolvida',
  'linha_reatribuida', 'linha_aparelho_alterado'));
ALTER TABLE public.patrimonio_eventos ADD CONSTRAINT patrimonio_eventos_campos CHECK (cardinality(campos) <= 30 AND campos <@ ARRAY['produto', 'fabricante', 'fornecedor_id',
  'revendedor_id', 'modelo', 'lugares_contratados', 'custo_unitario', 'periodicidade', 'moeda', 'proxima_renovacao', 'renovacao_automatica', 'meio_pagamento',
  'responsavel_user_id', 'cofre_referencia', 'notas', 'estado', 'cancelada_em', 'pessoa_id', 'ativo_id', 'desde', 'ate', 'fim_motivo', 'refaturacao',
  'numero', 'tipo', 'operador_id', 'plano', 'dados_gb', 'dados_ilimitados', 'mensalidade', 'fidelizacao_ate', 'aparelho_ativo_id']::text[]);
ALTER TABLE public.patrimonio_eventos ADD CONSTRAINT patrimonio_eventos_linha_fkey FOREIGN KEY (linha_id, organization_id) REFERENCES public.linha_comunicacao(id, organization_id) ON DELETE RESTRICT;
ALTER TABLE public.patrimonio_eventos ADD CONSTRAINT patrimonio_eventos_tipo_dono CHECK ((linha_id IS NOT NULL) = (tipo IN ('linha_criada', 'linha_alterada', 'linha_cancelada',
  'linha_atribuida', 'linha_devolvida', 'linha_reatribuida', 'linha_aparelho_alterado')));
CREATE INDEX idx_patrimonio_eventos_linha ON public.patrimonio_eventos (organization_id, linha_id, id DESC) WHERE linha_id IS NOT NULL;

-- ------------------------------------------------------------------------------------------------ 2. as funções internas e os gatilhos
-- O número em E.164. Tira espaços, pontos, parênteses e hífenes; «+» e 9 a 15 dígitos ficam como estão, 9 dígitos são portugueses (+351), «00» vira «+».
-- Qualquer outra coisa não é um número (nulo): quem chama diz ATV75.
CREATE FUNCTION public.patrimonio_linha_normalizar(p_texto text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_texto IS NULL THEN NULL
    ELSE (SELECT CASE
                   WHEN s ~ '^\+[0-9]{9,15}$' THEN s
                   WHEN s ~ '^[0-9]{9}$' THEN '+351' || s
                   WHEN s ~ '^00[0-9]{9,15}$' THEN '+' || substr(s, 3)
                   ELSE NULL END
            FROM (SELECT regexp_replace(p_texto, '[[:space:].()-]', '', 'g') AS s) x)
  END
$$;

-- A linha em JSON, para a lista e a leitura. A mensalidade e a moeda só com custos; o operador (id e nome) só com p_forn; quem usa a linha (id e nome) e o aviso
-- «o utilizador da linha não é quem tem o aparelho» só com p_nomes; o aparelho (id, código, nome e estado) só com p_ativ. A atribuição e o aparelho definido dizem-se
-- sempre (sem nomes) para o ecrã saber se a linha tem utilizador.
CREATE FUNCTION public.patrimonio_linha_json(l public.linha_comunicacao, p_custos boolean, p_forn boolean, p_nomes boolean, p_ativ boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', l.id, 'numero', l.numero, 'tipo', l.tipo, 'plano', l.plano, 'dados_gb', l.dados_gb, 'dados_ilimitados', l.dados_ilimitados,
    'fidelizacao_ate', l.fidelizacao_ate, 'estado', l.estado, 'cancelada_em', l.cancelada_em, 'notas', l.notas,
    'operador_id', CASE WHEN p_forn THEN l.operador_id END,
    'operador_nome', CASE WHEN p_forn THEN (SELECT s.name FROM public.suppliers s WHERE s.id = l.operador_id AND s.organization_id = l.organization_id) END,
    'atribuida', a.id IS NOT NULL, 'atribuicao_id', a.id, 'atribuida_desde', a.desde,
    'pessoa_id', CASE WHEN p_nomes THEN a.pessoa_id END,
    'pessoa_nome', CASE WHEN p_nomes THEN (SELECT pe.nome_completo FROM public.pessoas pe WHERE pe.id = a.pessoa_id AND pe.organization_id = l.organization_id) END,
    'tem_aparelho', l.aparelho_ativo_id IS NOT NULL,
    'aparelho_id', CASE WHEN p_ativ THEN l.aparelho_ativo_id END,
    'aparelho_codigo', CASE WHEN p_ativ THEN dev.codigo END,
    'aparelho_nome', CASE WHEN p_ativ THEN dev.nome END,
    'aparelho_estado', CASE WHEN p_ativ THEN dev.estado END,
    'utilizador_diferente', CASE WHEN p_nomes AND a.id IS NOT NULL AND l.aparelho_ativo_id IS NOT NULL
                                 THEN coalesce(h.pessoa_id IS NOT NULL AND h.pessoa_id <> a.pessoa_id, false) END)
  || CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('mensalidade', l.mensalidade, 'moeda', l.moeda) ELSE '{}'::jsonb END
  FROM (SELECT 1) x
  LEFT JOIN LATERAL (SELECT la.id, la.pessoa_id, la.desde FROM public.linha_atribuicao la
                      WHERE la.linha_id = l.id AND la.organization_id = l.organization_id AND la.ate IS NULL) a ON true
  LEFT JOIN LATERAL (SELECT d.codigo, d.nome, d.estado FROM public.ativo d WHERE d.id = l.aparelho_ativo_id AND d.organization_id = l.organization_id) dev ON true
  LEFT JOIN LATERAL (SELECT pe.pessoa_id FROM public.pessoas_equipamentos pe
                      WHERE pe.ativo_id = l.aparelho_ativo_id AND pe.organization_id = l.organization_id AND pe.estado = 'atribuido' LIMIT 1) h ON true
$$;

-- O operador é um fornecedor da mesma organização e não está apagado (suppliers não tem UNIQUE (id, organization_id), por isso não há FK composta).
-- SECURITY DEFINER: lê suppliers com os direitos do dono. Só quando muda.
CREATE FUNCTION public.patrimonio_linha_guarda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.operador_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.operador_id IS DISTINCT FROM OLD.operador_id) THEN
    IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = NEW.operador_id AND s.organization_id = NEW.organization_id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'operador_id: o operador não existe nesta organização ou foi apagado.';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_linha_guarda
  BEFORE INSERT OR UPDATE OF operador_id ON public.linha_comunicacao
  FOR EACH ROW WHEN (NEW.operador_id IS NOT NULL)
  EXECUTE FUNCTION public.patrimonio_linha_guarda();

-- O aparelho de uma linha é um telemóvel ativo do grupo pessoa, desta organização (ATV77). Fica preso (FOR SHARE) contra uma desativação em simultâneo.
CREATE FUNCTION public.patrimonio_linha_aparelho_validar(p_org uuid, p_ativo_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.ativo a
   WHERE a.id = p_ativo_id AND a.organization_id = p_org AND a.grupo = 'pessoa' AND a.tipo = 'telemovel' AND a.estado = 'ativo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV77' USING ERRCODE = 'P0001', DETAIL = 'aparelho_ativo_id: o aparelho tem de ser um telemóvel ativo desta organização.';
  END IF;
END
$$;

-- Um evento de linha. p_actor é o utilizador da Olyvia (anew_users.id) que a RPC já leu.
CREATE FUNCTION public.patrimonio_evento_linha(p_org uuid, p_linha_id uuid, p_tipo text, p_actor uuid, p_campos text[])
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.patrimonio_eventos (organization_id, linha_id, tipo, actor, actor_auth_uid, campos)
  VALUES (p_org, p_linha_id, p_tipo, p_actor, auth.uid(), coalesce(p_campos, '{}'::text[]))
$$;

REVOKE ALL ON FUNCTION public.patrimonio_linha_normalizar(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_linha_json(public.linha_comunicacao, boolean, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_linha_guarda() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_linha_aparelho_validar(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_evento_linha(uuid, uuid, text, uuid, text[]) FROM PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ 3. as RPC de leitura
-- A lista: uma linha por linha de comunicações. A mensalidade só com ativos.custos.view; o nome do operador só com suppliers.view ou ativos.edit; o nome de quem
-- usa a linha só com hr.pessoas.view ou ativos.linhas.edit; o aparelho só com ativos.view. No máximo 500 (por ordem: ativas primeiro, depois o número).
CREATE FUNCTION public.rpc_linhas_listar(p_organization_id uuid, p_incluir_canceladas boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_limite constant integer := 500;
  v_custos boolean;
  v_edit   boolean;
  v_forn   boolean;
  v_nomes  boolean;
  v_ativ   boolean;
  v_total  integer;
  v_lin    jsonb;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.linhas.view');
  v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');
  v_edit := public.patrimonio_pode(p_organization_id, 'ativos.linhas.edit');
  v_forn := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');
  v_nomes := public.patrimonio_pode(p_organization_id, 'hr.pessoas.view') OR v_edit;
  v_ativ := public.patrimonio_pode(p_organization_id, 'ativos.view');
  SELECT count(*)::integer INTO v_total FROM public.linha_comunicacao l
   WHERE l.organization_id = p_organization_id AND (coalesce(p_incluir_canceladas, false) OR l.estado <> 'cancelada');
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.o1, x.o2, x.id), '[]'::jsonb) INTO v_lin
    FROM (SELECT l.id, (l.estado = 'cancelada') AS o1, l.numero AS o2, public.patrimonio_linha_json(l, v_custos, v_forn, v_nomes, v_ativ) AS j
            FROM public.linha_comunicacao l
           WHERE l.organization_id = p_organization_id AND (coalesce(p_incluir_canceladas, false) OR l.estado <> 'cancelada')
           ORDER BY (l.estado = 'cancelada'), l.numero, l.id
           LIMIT c_limite) x;
  RETURN jsonb_build_object('linhas', v_lin, 'total', v_total, 'truncado', v_total > c_limite, 'pode_ver_custos', v_custos, 'pode_editar', v_edit,
                            'pode_ver_fornecedores', v_forn, 'pode_ver_nomes', v_nomes, 'pode_ver_aparelhos', v_ativ);
END;
$$;

-- As opções do formulário e dos diálogos (só quem edita linhas): as pessoas ativas da organização e os telemóveis ativos (só com ativos.view). No máximo 1000 de cada.
CREATE FUNCTION public.rpc_linhas_opcoes(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_limite constant integer := 1000;
  v_pessoas jsonb;
  v_aparel  jsonb;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.linhas.edit');
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'nome', q.nome_completo) ORDER BY lower(q.nome_completo), q.id), '[]'::jsonb) INTO v_pessoas
    FROM (SELECT p.id, p.nome_completo FROM public.pessoas p
           WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje())
           ORDER BY lower(p.nome_completo), p.id LIMIT c_limite) q;
  IF public.patrimonio_pode(p_organization_id, 'ativos.view') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'codigo', q.codigo, 'nome', q.nome) ORDER BY lower(q.nome), q.id), '[]'::jsonb) INTO v_aparel
      FROM (SELECT a.id, a.codigo, a.nome FROM public.ativo a
             WHERE a.organization_id = p_organization_id AND a.grupo = 'pessoa' AND a.tipo = 'telemovel' AND a.estado = 'ativo'
             ORDER BY lower(a.nome), a.id LIMIT c_limite) q;
  ELSE
    v_aparel := '[]'::jsonb;
  END IF;
  RETURN jsonb_build_object('pessoas', v_pessoas, 'aparelhos', v_aparel);
END;
$$;

-- Uma linha com os utilizadores (os 100 mais recentes, abertos primeiro) e os últimos 50 eventos. O nome de quem usa a linha só com hr.pessoas.view ou
-- ativos.linhas.edit; o operador só com suppliers.view ou ativos.edit; o aparelho só com ativos.view; a mensalidade só com ativos.custos.view.
CREATE FUNCTION public.rpc_linha_ler(p_id uuid, p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_l       public.linha_comunicacao;
  v_custos  boolean;
  v_edit    boolean;
  v_forn    boolean;
  v_nomes   boolean;
  v_ativ    boolean;
  v_atribs  jsonb;
  v_eventos jsonb;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.linhas.view');
  SELECT * INTO v_l FROM public.linha_comunicacao l WHERE l.id = p_id AND l.organization_id = p_organization_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV74' USING ERRCODE = 'P0001', DETAIL = 'Linha não encontrada.';
  END IF;
  v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');
  v_edit := public.patrimonio_pode(p_organization_id, 'ativos.linhas.edit');
  v_forn := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');
  v_nomes := public.patrimonio_pode(p_organization_id, 'hr.pessoas.view') OR v_edit;
  v_ativ := public.patrimonio_pode(p_organization_id, 'ativos.view');

  SELECT coalesce(jsonb_agg(x.j ORDER BY x.fechada, x.desde DESC, x.id), '[]'::jsonb) INTO v_atribs
    FROM (SELECT la.id, la.desde, (la.ate IS NOT NULL) AS fechada,
                 jsonb_build_object(
                   'id', la.id,
                   'pessoa_id', CASE WHEN v_nomes THEN la.pessoa_id END,
                   'pessoa_nome', CASE WHEN v_nomes THEN (SELECT pe.nome_completo FROM public.pessoas pe WHERE pe.id = la.pessoa_id AND pe.organization_id = la.organization_id) END,
                   'desde', la.desde, 'ate', la.ate, 'fim_motivo', la.fim_motivo) AS j
            FROM public.linha_atribuicao la
           WHERE la.linha_id = v_l.id AND la.organization_id = p_organization_id
           ORDER BY (la.ate IS NOT NULL), la.desde DESC, la.id
           LIMIT 100) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'tipo', e.tipo, 'campos', to_jsonb(e.campos), 'em', e.em,
                                               'actor_nome', (SELECT au.name FROM public.anew_users au WHERE au.id = e.actor)) ORDER BY e.id DESC), '[]'::jsonb) INTO v_eventos
    FROM (SELECT ev.* FROM public.patrimonio_eventos ev
           WHERE ev.linha_id = v_l.id AND ev.organization_id = p_organization_id ORDER BY ev.id DESC LIMIT 50) e;

  RETURN public.patrimonio_linha_json(v_l, v_custos, v_forn, v_nomes, v_ativ)
         || jsonb_build_object('atribuicoes', v_atribs, 'eventos', v_eventos, 'pode_ver_custos', v_custos, 'pode_editar', v_edit, 'pode_ver_fornecedores', v_forn,
                               'pode_ver_nomes', v_nomes, 'pode_ver_aparelhos', v_ativ);
END;
$$;

-- ------------------------------------------------------------------------------------------------ 4. as RPC de escrita
-- Cria (p_id nulo) ou altera uma linha. p_dados é um objeto com lista FECHADA de chaves; só se aplicam as que vêm (null apaga, menos nas obrigatórias). O número
-- normaliza-se aqui (ATV75 se não é um número, ATV76 se já existe uma linha ativa com ele). mensalidade e moeda exigem ativos.custos.view; escolher o operador
-- exige suppliers.view ou ativos.edit; escolher o aparelho exige ativos.view e que sirva (ATV77, só quando muda). O DETAIL do ATV75 abre com a chave (o ecrã
-- põe o erro no campo certo). Ao alterar: FOR UPDATE da linha. Uma linha cancelada não se altera; o estado só vai a ativa ou suspensa (cancelar é à parte).
-- Um só RETURN, depois de aplicar tudo: um só evento «alterada» com todos os campos mudados.
CREATE FUNCTION public.rpc_linha_gravar(p_id uuid, p_organization_id uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_chaves constant text[] := ARRAY['numero', 'tipo', 'operador_id', 'plano', 'dados_gb', 'dados_ilimitados', 'mensalidade', 'moeda', 'fidelizacao_ate', 'estado',
                                    'aparelho_ativo_id', 'notas'];
  c_custos constant text[] := ARRAY['mensalidade', 'moeda'];
  v_actor  uuid;
  v_l      public.linha_comunicacao;
  v_n      public.linha_comunicacao;
  v_chave  text;
  v_t      text;
  v_x      numeric;
  v_det    text;
  v_forn   boolean;
  v_campos text[];
  v_id     uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.linhas.edit');
  IF p_dados IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'Os dados da linha vêm num objeto.';
  END IF;
  FOR v_chave IN SELECT jsonb_object_keys(p_dados) LOOP
    IF NOT (v_chave = ANY (c_chaves)) THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'Há um dado da linha que não existe.';
    END IF;
    IF v_chave = ANY (c_custos) THEN
      PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');
    END IF;
  END LOOP;
  v_forn := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');

  IF p_id IS NULL THEN
    v_n := jsonb_populate_record(NULL::public.linha_comunicacao, jsonb_build_object('organization_id', p_organization_id, 'moeda', 'EUR', 'dados_ilimitados', false, 'estado', 'ativa'));
  ELSE
    SELECT * INTO v_l FROM public.linha_comunicacao l WHERE l.id = p_id AND l.organization_id = p_organization_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ATV74' USING ERRCODE = 'P0001', DETAIL = 'Linha não encontrada.';
    END IF;
    IF v_l.estado = 'cancelada' THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'Uma linha cancelada já não se altera.';
    END IF;
    v_n := v_l;
  END IF;

  BEGIN
    IF p_dados ? 'plano' THEN v_n.plano := public.patrimonio_dado_texto(p_dados, 'plano', 120); END IF;
    IF p_dados ? 'notas' THEN v_n.notas := public.patrimonio_dado_texto(p_dados, 'notas', 1000); END IF;
    IF p_dados ? 'fidelizacao_ate' THEN v_n.fidelizacao_ate := public.patrimonio_dado_data(p_dados, 'fidelizacao_ate', DATE '2000-01-01', DATE '2100-01-01'); END IF;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ATV60' THEN
      RAISE;
    END IF;
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = v_det;
  END;

  -- O número: normaliza-se na base (E.164) e é obrigatório.
  IF p_dados ? 'numero' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'numero') = 'string' THEN public.patrimonio_linha_normalizar(p_dados ->> 'numero') END;
    IF v_t IS NULL THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'numero: um número de telefone com 9 a 15 dígitos (os de 9 dígitos são portugueses, os outros começam por + ou 00).';
    END IF;
    v_n.numero := v_t;
  END IF;

  -- Os textos de lista fechada.
  IF p_dados ? 'tipo' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'tipo') = 'string' THEN nullif(btrim(p_dados ->> 'tipo'), '') END;
    IF v_t IS NULL OR NOT (v_t = ANY (ARRAY['voz', 'dados', 'fixa', 'central'])) THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'tipo: voz, dados, fixa ou central.';
    END IF;
    v_n.tipo := v_t;
  END IF;
  IF p_dados ? 'moeda' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'moeda') = 'string' THEN nullif(btrim(p_dados ->> 'moeda'), '') END;
    IF v_t IS NULL OR NOT (v_t = ANY (ARRAY['EUR', 'USD'])) THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'moeda: EUR ou USD.';
    END IF;
    v_n.moeda := v_t;
  END IF;
  IF p_dados ? 'estado' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'estado') = 'string' THEN nullif(btrim(p_dados ->> 'estado'), '') END;
    IF v_t IS NULL OR NOT (v_t = ANY (ARRAY['ativa', 'suspensa'])) THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'estado: ativa ou suspensa (para cancelar use o botão próprio).';
    END IF;
    v_n.estado := v_t;
  END IF;
  IF p_dados ? 'dados_ilimitados' THEN
    IF jsonb_typeof(p_dados -> 'dados_ilimitados') <> 'boolean' THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'dados_ilimitados: sim ou não.';
    END IF;
    v_n.dados_ilimitados := (p_dados ->> 'dados_ilimitados')::boolean;
  END IF;
  IF p_dados ? 'dados_gb' THEN
    IF jsonb_typeof(p_dados -> 'dados_gb') = 'null' THEN
      v_n.dados_gb := NULL;
    ELSIF jsonb_typeof(p_dados -> 'dados_gb') <> 'number' THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'dados_gb: tem de ser um número.';
    ELSE
      v_x := (p_dados ->> 'dados_gb')::numeric;
      IF v_x < 0 OR v_x > 99999.99 OR v_x <> round(v_x, 2) THEN
        RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'dados_gb: não negativo, com duas casas decimais.';
      END IF;
      v_n.dados_gb := v_x;
    END IF;
  END IF;
  IF p_dados ? 'mensalidade' THEN
    IF jsonb_typeof(p_dados -> 'mensalidade') = 'null' THEN
      v_n.mensalidade := NULL;
    ELSIF jsonb_typeof(p_dados -> 'mensalidade') <> 'number' THEN
      RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'mensalidade: tem de ser um número.';
    ELSE
      v_x := (p_dados ->> 'mensalidade')::numeric;
      IF v_x < 0 OR v_x > 99999999.99 OR v_x <> round(v_x, 2) THEN
        RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'mensalidade: não negativa, com duas casas decimais.';
      END IF;
      v_n.mensalidade := v_x;
    END IF;
  END IF;

  -- O operador (só quem pode ver fornecedores o escolhe ou o tira) e o aparelho (só com ativos.view o escolhe ou o tira; e só valida se mudou).
  FOREACH v_chave IN ARRAY ARRAY['operador_id', 'aparelho_ativo_id'] LOOP
    IF p_dados ? v_chave THEN
      IF jsonb_typeof(p_dados -> v_chave) NOT IN ('string', 'null') THEN
        RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = v_chave || ': tem de ser um identificador.';
      END IF;
      v_t := nullif(btrim(p_dados ->> v_chave), '');
      IF v_t IS NOT NULL AND v_t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = v_chave || ': identificador inválido.';
      END IF;
      IF v_chave = 'operador_id' THEN
        -- A chave vir em p_dados basta, mesmo a nulo: apagar o operador também é decidir sobre ele.
        IF NOT v_forn THEN
          RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para escolher operadores.';
        END IF;
        v_n.operador_id := v_t::uuid;
      ELSE
        -- Idem para o aparelho: escolher ou tirar exige ativos.view.
        PERFORM public.ativos_exigir(p_organization_id, 'ativos.view');
        IF v_t IS NOT NULL THEN
          IF p_id IS NULL OR v_t::uuid IS DISTINCT FROM v_l.aparelho_ativo_id THEN
            PERFORM public.patrimonio_linha_aparelho_validar(p_organization_id, v_t::uuid);
          END IF;
        END IF;
        v_n.aparelho_ativo_id := v_t::uuid;
      END IF;
    END IF;
  END LOOP;

  -- A coerência do resultado (as CHECK dizem-no em bruto; aqui diz-se com a chave).
  IF v_n.numero IS NULL OR v_n.tipo IS NULL THEN
    RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'numero: o número e o tipo são obrigatórios.';
  END IF;
  IF v_n.dados_ilimitados AND v_n.dados_gb IS NOT NULL THEN
    RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'dados_gb: dados ilimitados não têm limite em GB.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.linha_comunicacao x WHERE x.organization_id = p_organization_id AND x.numero = v_n.numero
                AND x.estado <> 'cancelada' AND x.id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'ATV76' USING ERRCODE = 'P0001', DETAIL = 'numero: já existe uma linha ativa com este número.';
  END IF;

  IF p_id IS NULL THEN
    BEGIN
      INSERT INTO public.linha_comunicacao (organization_id, numero, tipo, operador_id, plano, dados_gb, dados_ilimitados, mensalidade, moeda, fidelizacao_ate,
                                            aparelho_ativo_id, estado, notas, created_by, updated_by)
      VALUES (p_organization_id, v_n.numero, v_n.tipo, v_n.operador_id, v_n.plano, v_n.dados_gb, v_n.dados_ilimitados, v_n.mensalidade, v_n.moeda, v_n.fidelizacao_ate,
              v_n.aparelho_ativo_id, v_n.estado, v_n.notas, v_actor, v_actor)
      RETURNING id INTO v_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'ATV76' USING ERRCODE = 'P0001', DETAIL = 'numero: já existe uma linha ativa com este número.';
    END;
    PERFORM public.patrimonio_evento_linha(p_organization_id, v_id, 'linha_criada', v_actor, '{}'::text[]);
    RETURN jsonb_build_object('id', v_id, 'criada', true, 'alterado', true);
  END IF;

  v_campos := array_remove(ARRAY[
    CASE WHEN v_n.numero            IS DISTINCT FROM v_l.numero            THEN 'numero' END,
    CASE WHEN v_n.tipo              IS DISTINCT FROM v_l.tipo              THEN 'tipo' END,
    CASE WHEN v_n.operador_id       IS DISTINCT FROM v_l.operador_id       THEN 'operador_id' END,
    CASE WHEN v_n.plano             IS DISTINCT FROM v_l.plano             THEN 'plano' END,
    CASE WHEN v_n.dados_gb          IS DISTINCT FROM v_l.dados_gb          THEN 'dados_gb' END,
    CASE WHEN v_n.dados_ilimitados  IS DISTINCT FROM v_l.dados_ilimitados  THEN 'dados_ilimitados' END,
    CASE WHEN v_n.mensalidade       IS DISTINCT FROM v_l.mensalidade       THEN 'mensalidade' END,
    CASE WHEN v_n.moeda             IS DISTINCT FROM v_l.moeda             THEN 'moeda' END,
    CASE WHEN v_n.fidelizacao_ate   IS DISTINCT FROM v_l.fidelizacao_ate   THEN 'fidelizacao_ate' END,
    CASE WHEN v_n.estado            IS DISTINCT FROM v_l.estado            THEN 'estado' END,
    CASE WHEN v_n.aparelho_ativo_id IS DISTINCT FROM v_l.aparelho_ativo_id THEN 'aparelho_ativo_id' END,
    CASE WHEN v_n.notas             IS DISTINCT FROM v_l.notas             THEN 'notas' END
  ]::text[], NULL);

  IF cardinality(v_campos) > 0 THEN
    BEGIN
      UPDATE public.linha_comunicacao l
         SET numero = v_n.numero, tipo = v_n.tipo, operador_id = v_n.operador_id, plano = v_n.plano, dados_gb = v_n.dados_gb, dados_ilimitados = v_n.dados_ilimitados,
             mensalidade = v_n.mensalidade, moeda = v_n.moeda, fidelizacao_ate = v_n.fidelizacao_ate, estado = v_n.estado, aparelho_ativo_id = v_n.aparelho_ativo_id,
             notas = v_n.notas, updated_at = now(), updated_by = v_actor
       WHERE l.id = p_id AND l.organization_id = p_organization_id;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'ATV76' USING ERRCODE = 'P0001', DETAIL = 'numero: já existe uma linha ativa com este número.';
    END;
    PERFORM public.patrimonio_evento_linha(p_organization_id, p_id, 'linha_alterada', v_actor, v_campos);
  END IF;
  RETURN jsonb_build_object('id', p_id, 'criada', false, 'alterado', cardinality(v_campos) > 0);
END;
$$;

-- Cancela uma linha: fica no histórico e o número fica livre para outra. Se tinha utilizador, fecha-o na mesma transação (motivo «devolvida», sem nunca antes
-- do início): uma linha cancelada nunca fica a bloquear a saída de ninguém. A data não é futura.
CREATE FUNCTION public.rpc_linha_cancelar(p_id uuid, p_organization_id uuid, p_data date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_l     public.linha_comunicacao;
  v_data  date := coalesce(p_data, public.ativos_hoje());
  v_n     integer;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.linhas.edit');
  SELECT * INTO v_l FROM public.linha_comunicacao l WHERE l.id = p_id AND l.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV74' USING ERRCODE = 'P0001', DETAIL = 'Linha não encontrada.';
  END IF;
  IF v_l.estado = 'cancelada' THEN
    RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'Esta linha já está cancelada.';
  END IF;
  IF v_data < DATE '2000-01-01' OR v_data > public.ativos_hoje() THEN
    RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'A data de cancelamento não pode ser futura.';
  END IF;
  UPDATE public.linha_atribuicao la SET ate = greatest(la.desde, v_data), fim_motivo = 'devolvida'
   WHERE la.linha_id = p_id AND la.organization_id = p_organization_id AND la.ate IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN
    PERFORM public.patrimonio_evento_linha(p_organization_id, p_id, 'linha_devolvida', v_actor, ARRAY['pessoa_id', 'ate', 'fim_motivo']);
  END IF;
  UPDATE public.linha_comunicacao l SET estado = 'cancelada', cancelada_em = v_data, updated_at = now(), updated_by = v_actor
   WHERE l.id = p_id AND l.organization_id = p_organization_id;
  PERFORM public.patrimonio_evento_linha(p_organization_id, p_id, 'linha_cancelada', v_actor, ARRAY['estado', 'cancelada_em']);
  RETURN jsonb_build_object('id', p_id, 'estado', 'cancelada');
END;
$$;

-- Atribui a linha a uma pessoa. FOR UPDATE da linha e, depois, o trinco de hr_equipamentos (o mesmo da saída HRV14), para a saída não deixar um item por
-- devolver aberto depois da contagem. ATV74 a linha não existe; ATV78: a linha está cancelada ou já tem utilizador, a pessoa não existe ou já saiu, a data é futura.
-- A atribuição da linha NÃO toca em pessoas_equipamentos (o aparelho muda de pessoa noutro momento).
CREATE FUNCTION public.rpc_linha_atribuir(p_linha_id uuid, p_organization_id uuid, p_pessoa_id uuid, p_desde date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_l     public.linha_comunicacao;
  v_desde date := coalesce(p_desde, public.ativos_hoje());
  v_id    uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.linhas.edit');
  IF p_pessoa_id IS NULL THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'Indique a pessoa que fica com a linha.';
  END IF;
  SELECT * INTO v_l FROM public.linha_comunicacao l WHERE l.id = p_linha_id AND l.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV74' USING ERRCODE = 'P0001', DETAIL = 'Linha não encontrada.';
  END IF;
  IF v_l.estado = 'cancelada' THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'Esta linha está cancelada.';
  END IF;
  IF v_desde < DATE '2000-01-01' OR v_desde > public.ativos_hoje() THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'desde: a data não pode ser futura.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_pessoa_id::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = p_pessoa_id AND p.organization_id = p_organization_id AND p.deleted_at IS NULL
                    AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje())) THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'A pessoa não existe nesta organização ou já saiu.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.linha_atribuicao la WHERE la.linha_id = p_linha_id AND la.organization_id = p_organization_id AND la.ate IS NULL) THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'A linha já tem utilizador. Devolva-a antes de a atribuir a outra pessoa.';
  END IF;
  INSERT INTO public.linha_atribuicao (organization_id, linha_id, pessoa_id, desde, created_by)
  VALUES (p_organization_id, p_linha_id, p_pessoa_id, v_desde, v_actor)
  RETURNING id INTO v_id;
  PERFORM public.patrimonio_evento_linha(p_organization_id, p_linha_id, 'linha_atribuida', v_actor, ARRAY['pessoa_id', 'desde']);
  RETURN jsonb_build_object('id', v_id, 'linha_id', p_linha_id);
END;
$$;

-- Fecha o utilizador aberto de uma linha (motivo «devolvida») ou passa-a a outra pessoa («reatribuida»: fecha e abre na mesma transação, na mesma data). ATV78:
-- a atribuição não existe ou já está fechada, a data está antes do início ou é futura, o motivo não é válido, ou a reatribuição não serve (não diz a pessoa nova, é a
-- mesma, ou a pessoa já saiu). FOR UPDATE da linha antes de mudar; a pessoa nova passa pelo trinco de hr_equipamentos.
CREATE FUNCTION public.rpc_linha_devolver(p_atribuicao_id uuid, p_organization_id uuid, p_data date, p_motivo text, p_nova_pessoa_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor    uuid;
  v_linha_id uuid;
  v_la       public.linha_atribuicao;
  v_motivo   text := nullif(btrim(p_motivo), '');
  v_data     date := coalesce(p_data, public.ativos_hoje());
  v_nova     uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.linhas.edit');
  SELECT la.linha_id INTO v_linha_id FROM public.linha_atribuicao la WHERE la.id = p_atribuicao_id AND la.organization_id = p_organization_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'A atribuição não existe.';
  END IF;
  PERFORM 1 FROM public.linha_comunicacao l WHERE l.id = v_linha_id AND l.organization_id = p_organization_id FOR UPDATE;
  SELECT * INTO v_la FROM public.linha_atribuicao la WHERE la.id = p_atribuicao_id AND la.organization_id = p_organization_id FOR UPDATE;
  IF v_la.ate IS NOT NULL THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'Esta atribuição já estava fechada.';
  END IF;
  IF v_motivo IS NULL OR v_motivo NOT IN ('devolvida', 'reatribuida') OR v_data < v_la.desde OR v_data > public.ativos_hoje() THEN
    RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'Indique o motivo (devolvida ou reatribuída) e uma data que não seja antes do início nem futura.';
  END IF;

  IF v_motivo = 'devolvida' THEN
    IF p_nova_pessoa_id IS NOT NULL THEN
      RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'Uma linha devolvida não leva uma pessoa nova.';
    END IF;
  ELSE
    IF p_nova_pessoa_id IS NULL OR p_nova_pessoa_id = v_la.pessoa_id THEN
      RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'Para reatribuir indique uma pessoa diferente da que tem a linha.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_nova_pessoa_id::text, 0));
    IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = p_nova_pessoa_id AND p.organization_id = p_organization_id AND p.deleted_at IS NULL
                      AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje())) THEN
      RAISE EXCEPTION 'ATV78' USING ERRCODE = 'P0001', DETAIL = 'A pessoa não existe nesta organização ou já saiu.';
    END IF;
  END IF;

  UPDATE public.linha_atribuicao la SET ate = v_data, fim_motivo = v_motivo WHERE la.id = p_atribuicao_id;
  PERFORM public.patrimonio_evento_linha(p_organization_id, v_linha_id, CASE WHEN v_motivo = 'devolvida' THEN 'linha_devolvida' ELSE 'linha_reatribuida' END, v_actor,
    ARRAY['pessoa_id', 'ate', 'fim_motivo']);
  IF v_motivo = 'reatribuida' THEN
    INSERT INTO public.linha_atribuicao (organization_id, linha_id, pessoa_id, desde, created_by)
    VALUES (p_organization_id, v_linha_id, p_nova_pessoa_id, v_data, v_actor)
    RETURNING id INTO v_nova;
    PERFORM public.patrimonio_evento_linha(p_organization_id, v_linha_id, 'linha_atribuida', v_actor, ARRAY['pessoa_id', 'desde']);
  END IF;
  RETURN jsonb_build_object('id', p_atribuicao_id, 'linha_id', v_linha_id, 'nova_atribuicao_id', v_nova);
END;
$$;

-- Define (ou, com nulo, tira) o aparelho de uma linha: um telemóvel ativo do grupo pessoa da mesma organização (ATV77). Escolher ou tirar o aparelho exige também ativos.view.
-- Uma linha cancelada não se altera (ATV75). Sem mudança não escreve nem regista evento.
CREATE FUNCTION public.rpc_linha_aparelho_definir(p_linha_id uuid, p_organization_id uuid, p_ativo_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_l     public.linha_comunicacao;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.linhas.edit');
  SELECT * INTO v_l FROM public.linha_comunicacao l WHERE l.id = p_linha_id AND l.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV74' USING ERRCODE = 'P0001', DETAIL = 'Linha não encontrada.';
  END IF;
  IF v_l.estado = 'cancelada' THEN
    RAISE EXCEPTION 'ATV75' USING ERRCODE = 'P0001', DETAIL = 'Uma linha cancelada já não se altera.';
  END IF;
  -- Escolher ou tirar o aparelho exige ativos.view (também com nulo).
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.view');
  IF p_ativo_id IS NOT NULL THEN
    IF p_ativo_id IS DISTINCT FROM v_l.aparelho_ativo_id THEN
      PERFORM public.patrimonio_linha_aparelho_validar(p_organization_id, p_ativo_id);
    END IF;
  END IF;
  IF p_ativo_id IS DISTINCT FROM v_l.aparelho_ativo_id THEN
    UPDATE public.linha_comunicacao l SET aparelho_ativo_id = p_ativo_id, updated_at = now(), updated_by = v_actor
     WHERE l.id = p_linha_id AND l.organization_id = p_organization_id;
    PERFORM public.patrimonio_evento_linha(p_organization_id, p_linha_id, 'linha_aparelho_alterado', v_actor, ARRAY['aparelho_ativo_id']);
  END IF;
  RETURN jsonb_build_object('id', p_linha_id, 'alterado', p_ativo_id IS DISTINCT FROM v_l.aparelho_ativo_id);
END;
$$;

-- ------------------------------------------------------------------------------------------------ 5. direitos das RPC
REVOKE ALL ON FUNCTION public.rpc_linhas_listar(uuid, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linhas_listar(uuid, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_linhas_opcoes(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linhas_opcoes(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_linha_ler(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linha_ler(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_linha_gravar(uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linha_gravar(uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_linha_cancelar(uuid, uuid, date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linha_cancelar(uuid, uuid, date) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_linha_atribuir(uuid, uuid, uuid, date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linha_atribuir(uuid, uuid, uuid, date) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_linha_devolver(uuid, uuid, date, text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linha_devolver(uuid, uuid, date, text, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_linha_aparelho_definir(uuid, uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_linha_aparelho_definir(uuid, uuid, uuid) TO authenticated;

COMMENT ON FUNCTION public.rpc_linhas_listar(uuid, boolean) IS
'Lista as linhas de comunicações de uma empresa (ativos.linhas.view). Mensalidade só com ativos.custos.view; operador só com suppliers.view ou ativos.edit; nome de quem usa a linha só com hr.pessoas.view ou ativos.linhas.edit; aparelho só com ativos.view. Desde 20270132700000.';
COMMENT ON FUNCTION public.rpc_linhas_opcoes(uuid) IS
'Pessoas e telemóveis para o formulário e os diálogos das linhas (ativos.linhas.edit). Desde 20270132700000.';
COMMENT ON FUNCTION public.rpc_linha_ler(uuid, uuid) IS
'Uma linha com os utilizadores e os eventos (ativos.linhas.view). ATV74. Desde 20270132700000.';
COMMENT ON FUNCTION public.rpc_linha_gravar(uuid, uuid, jsonb) IS
'Cria (p_id nulo) ou altera uma linha com lista fechada de chaves (ativos.linhas.edit; mensalidade e moeda exigem ativos.custos.view). O número normaliza-se em E.164. ATV74 a ATV77. Desde 20270132700000.';
COMMENT ON FUNCTION public.rpc_linha_cancelar(uuid, uuid, date) IS
'Cancela uma linha e fecha o utilizador aberto (ativos.linhas.edit). ATV74, ATV75. Desde 20270132700000.';
COMMENT ON FUNCTION public.rpc_linha_atribuir(uuid, uuid, uuid, date) IS
'Atribui a linha a uma pessoa (ativos.linhas.edit); toma o trinco de hr_equipamentos. ATV74, ATV78. Não toca em pessoas_equipamentos. Desde 20270132700000.';
COMMENT ON FUNCTION public.rpc_linha_devolver(uuid, uuid, date, text, uuid) IS
'Devolve ou reatribui a linha (ativos.linhas.edit). ATV78. Desde 20270132700000.';
COMMENT ON FUNCTION public.rpc_linha_aparelho_definir(uuid, uuid, uuid) IS
'Define ou tira o aparelho (telemóvel ativo) de uma linha (ativos.linhas.edit e, para escolher, ativos.view). ATV74, ATV75, ATV77. Desde 20270132700000.';

-- ------------------------------------------------------------------------------------------------ 6. substituições exactas
-- Cada âncora tem de aparecer UMA só vez no corpo real, senão a migration pára. As âncoras são de uma só linha e o salto de linha das
-- substituições escreve-se <NL> (virado em chr(10) à hora de aplicar), por causa dos fins de linha do ficheiro. CREATE OR REPLACE com o texto
-- de pg_get_functiondef mantém o dono, o SECURITY DEFINER, o search_path vazio e as ACL.

-- 6.1 As linhas de um telemóvel no detalhe do ativo: só com p_lin, e a mensalidade só com p_custos (rpc_ativo_ler só exige ativos.view). O operador só com
-- q.pode_forn, e o nome de quem usa a linha só com hr.pessoas.view ou ativos.linhas.edit.
DO $subs_ler_extra$
DECLARE
  v_def   text := pg_get_functiondef('public.patrimonio_ler_extra(public.ativo,boolean,boolean,boolean)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$AND ll.ate IS NULL), '[]'::jsonb)) ELSE '{}'::jsonb END$a$,
    $a$AND ll.ate IS NULL), '[]'::jsonb)) ELSE '{}'::jsonb END || CASE WHEN coalesce(p_lin, false) THEN jsonb_build_object('linhas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', lc.id, 'numero', lc.numero, 'tipo', lc.tipo, 'plano', lc.plano, 'estado', lc.estado, 'fidelizacao_ate', lc.fidelizacao_ate, 'operador_nome', CASE WHEN q.pode_forn THEN (SELECT s.name FROM public.suppliers s WHERE s.id = lc.operador_id AND s.organization_id = lc.organization_id) END, 'utilizador_nome', CASE WHEN public.patrimonio_pode(r.organization_id, 'hr.pessoas.view') OR public.patrimonio_pode(r.organization_id, 'ativos.linhas.edit') THEN (SELECT pe.nome_completo FROM public.pessoas pe WHERE pe.id = la.pessoa_id AND pe.organization_id = lc.organization_id) END) || CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('mensalidade', lc.mensalidade, 'moeda', lc.moeda) ELSE '{}'::jsonb END ORDER BY lc.numero, lc.id) FROM public.linha_comunicacao lc LEFT JOIN public.linha_atribuicao la ON la.linha_id = lc.id AND la.organization_id = lc.organization_id AND la.ate IS NULL WHERE lc.aparelho_ativo_id = r.id AND lc.organization_id = r.organization_id AND lc.estado <> 'cancelada'), '[]'::jsonb)) ELSE '{}'::jsonb END$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LN20: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em patrimonio_ler_extra (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_ler_extra$;

-- 6.2 O quarto ramo da saída: a linha aberta de uma pessoa (codigo = o número, nome = operador e plano, desde = o início da atribuição). O operador só entra no
-- nome para quem pode vê-lo (suppliers.view ou ativos.edit). O HRV14 passa a bloquear até se devolver ou reatribuir. Mesma assinatura e mesmo TABLE.
DO $subs_itens$
DECLARE
  v_def   text := pg_get_functiondef('public.ativos_itens_por_devolver(uuid,uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$AND ll.ate IS NULL$a$,
    $a$AND ll.ate IS NULL<NL>  UNION ALL<NL>  SELECT la.pessoa_id, 'linha'::text, la.id, l.id, l.numero, CASE WHEN coalesce(public.has_anew_permission_in_org(auth.uid(), 'suppliers.view', p_org), false) OR coalesce(public.has_anew_permission_in_org(auth.uid(), 'ativos.edit', p_org), false) THEN nullif(concat_ws(' · ', (SELECT s.name FROM public.suppliers s WHERE s.id = l.operador_id AND s.organization_id = l.organization_id), l.plano), '') ELSE l.plano END, la.desde<NL>    FROM public.linha_atribuicao la<NL>    JOIN public.linha_comunicacao l ON l.id = la.linha_id AND l.organization_id = la.organization_id<NL>   WHERE la.organization_id = p_org<NL>     AND (p_pessoa_id IS NULL OR la.pessoa_id = p_pessoa_id)<NL>     AND la.ate IS NULL$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LN21: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em ativos_itens_por_devolver (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_itens$;

-- 6.3 O que cada utilizador vê da saída: as linhas só com ativos.linhas.view, tal como as licenças e a frota. Os itens que não pode ver contam sem dados:
-- cada pessoa traz 'ocultos' (a contagem por origem), agora também com 'linha'.
DO $subs_por_devolver$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativos_por_devolver(uuid,uuid,integer)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$'ativos.licencas.view', p_organization_id), false);$a$,
    $a$'ativos.licencas.view', p_organization_id), false);<NL>  v_ve_lin   boolean := coalesce(public.has_anew_permission_in_org(auth.uid(), 'ativos.linhas.view', p_organization_id), false);$a$,
    $a$AND (i.origem <> 'licenca' OR v_ve_lic) AS visivel$a$,
    $a$AND (i.origem <> 'licenca' OR v_ve_lic) AND (i.origem <> 'linha' OR v_ve_lin) AS visivel$a$,
    $a$WHERE i.origem IN ('ativo', 'frota', 'licenca')$a$,
    $a$WHERE i.origem IN ('ativo', 'frota', 'licenca', 'linha')$a$,
    $a$count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'frota')::integer AS n_ocultos_frota$a$,
    $a$count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'linha')::integer AS n_ocultos_linha,<NL>           count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'frota')::integer AS n_ocultos_frota$a$,
    $a$'licenca', pp.n_ocultos_licenca, 'frota', pp.n_ocultos_frota$a$,
    $a$'licenca', pp.n_ocultos_licenca, 'linha', pp.n_ocultos_linha, 'frota', pp.n_ocultos_frota$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LN22: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativos_por_devolver (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_por_devolver$;

-- As funções e as colunas novas: a cache do PostgREST tem de as ver.
NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------ conferir
DO $conferir$
DECLARE
  v_n     integer;
  v_def   text;
  v_f     text;
  v_oid   oid;
  v_papel text;
  v_t     text;
  v_json  jsonb;
  v_reg   public.ativo;
  v_org   uuid;
BEGIN
  -- LN30 As duas tabelas: RLS ligada e FORCE, nenhuma política, e nenhum privilégio para anon, authenticated nem service_role.
  FOREACH v_t IN ARRAY ARRAY['public.linha_comunicacao', 'public.linha_atribuicao'] LOOP
    v_oid := to_regclass(v_t);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'LN30: falta a tabela ' || v_t;
    END IF;
    SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid = v_oid AND c.relrowsecurity AND c.relforcerowsecurity;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LN30: a tabela ' || v_t || ' nao tem RLS ligada e FORCE';
    END IF;
    SELECT count(*) INTO v_n FROM pg_policy p WHERE p.polrelid = v_oid;
    IF v_n <> 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'LN30: a tabela ' || v_t || ' tem politicas: ' || v_n::text;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN') THEN
        RAISE EXCEPTION USING MESSAGE = 'LN30: a tabela ' || v_t || ' ficou com privilegios para ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;

  -- LN31 Nenhuma coluna guarda um segredo (PIN, PUK, palavra-passe, chave ou código).
  SELECT count(*) INTO v_n FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name IN ('linha_comunicacao', 'linha_atribuicao')
     AND c.column_name::text ~* '(senha|password|passwd|segredo|secret|token|chave|key|codigo|(^|_)pin(_|$)|(^|_)puk(_|$))';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN31: ha colunas que parecem guardar um segredo: ' || v_n::text;
  END IF;
  -- LN32 O gatilho do operador está ligado.
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgrelid = 'public.linha_comunicacao'::regclass AND t.tgname::text = 'trg_linha_guarda';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN32: trg_linha_guarda nao esta ligado';
  END IF;

  -- LN33 As CHECK a recusar o que não serve (tentativas de INSERT que têm de falhar; se uma passar, a migration inteira desfaz-se).
  SELECT o.id INTO v_org FROM public.anew_organizations o ORDER BY o.id LIMIT 1;
  IF v_org IS NOT NULL THEN
    BEGIN
      INSERT INTO public.linha_comunicacao (organization_id, numero, tipo) VALUES (v_org, '912345678', 'voz');
      RAISE EXCEPTION USING MESSAGE = 'LN33: o numero aceitou um valor sem + (nao normalizado)';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.linha_comunicacao (organization_id, numero, tipo) VALUES (v_org, '+3519123456789012', 'voz');
      RAISE EXCEPTION USING MESSAGE = 'LN33: o numero aceitou mais de 15 digitos';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.linha_comunicacao (organization_id, numero, tipo) VALUES (v_org, '+351912345678', 'telefone');
      RAISE EXCEPTION USING MESSAGE = 'LN33: o tipo aceitou um valor fora da lista';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.linha_comunicacao (organization_id, numero, tipo, dados_ilimitados, dados_gb) VALUES (v_org, '+351912345678', 'dados', true, 10);
      RAISE EXCEPTION USING MESSAGE = 'LN33: dados ilimitados aceitaram um limite em GB';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.linha_comunicacao (organization_id, numero, tipo, mensalidade) VALUES (v_org, '+351912345678', 'voz', -1);
      RAISE EXCEPTION USING MESSAGE = 'LN33: a mensalidade aceitou um valor negativo';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.linha_comunicacao (organization_id, numero, tipo, estado) VALUES (v_org, '+351912345678', 'voz', 'cancelada');
      RAISE EXCEPTION USING MESSAGE = 'LN33: uma linha cancelada aceitou nao ter data de cancelamento';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END IF;

  -- LN34 As funções internas não se chamam de fora; as oito RPC são SECURITY DEFINER, com search_path vazio, só de authenticated (anon e service_role nunca).
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_linha_normalizar(text)', 'public.patrimonio_linha_json(public.linha_comunicacao, boolean, boolean, boolean, boolean)',
                             'public.patrimonio_linha_guarda()', 'public.patrimonio_linha_aparelho_validar(uuid, uuid)', 'public.patrimonio_evento_linha(uuid, uuid, text, uuid, text[])'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'LN34: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'LN34: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('rpc_linhas_listar', 'rpc_linhas_opcoes', 'rpc_linha_ler', 'rpc_linha_gravar', 'rpc_linha_cancelar', 'rpc_linha_atribuir', 'rpc_linha_devolver',
                             'rpc_linha_aparelho_definir')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 8 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN34: as oito RPC tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated (encontradas ' || v_n::text || ' de 8)';
  END IF;
  -- E uma só função de cada nome (nunca duas versões).
  FOREACH v_f IN ARRAY ARRAY['rpc_linhas_listar', 'rpc_linhas_opcoes', 'rpc_linha_ler', 'rpc_linha_gravar', 'rpc_linha_cancelar', 'rpc_linha_atribuir', 'rpc_linha_devolver',
                             'rpc_linha_aparelho_definir', 'patrimonio_ler_extra', 'ativos_itens_por_devolver', 'rpc_ativos_por_devolver'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LN34: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;
  -- As substituições mantiveram os direitos: rpc_ativos_por_devolver continua sem EXECUTE para anon e service_role; as duas internas continuam fechadas a todos.
  IF has_function_privilege('anon', to_regprocedure('public.rpc_ativos_por_devolver(uuid, uuid, integer)'), 'EXECUTE')
     OR has_function_privilege('service_role', to_regprocedure('public.rpc_ativos_por_devolver(uuid, uuid, integer)'), 'EXECUTE') THEN
    RAISE EXCEPTION USING MESSAGE = 'LN34: rpc_ativos_por_devolver ficou executavel por anon ou service_role';
  END IF;
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)', 'public.ativos_itens_por_devolver(uuid, uuid)'] LOOP
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, to_regprocedure(v_f), 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'LN34: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;

  -- LN35 As RPC a correr: sem sessão (auth.uid() nulo) cada uma recusa com 42501 antes de ler o que quer que seja.
  BEGIN PERFORM public.rpc_linhas_listar(gen_random_uuid(), false); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linhas_listar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_linhas_opcoes(gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linhas_opcoes aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_linha_ler(gen_random_uuid(), gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linha_ler aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_linha_gravar(NULL, gen_random_uuid(), '{}'::jsonb); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linha_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_linha_cancelar(gen_random_uuid(), gen_random_uuid(), NULL); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linha_cancelar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_linha_atribuir(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), NULL); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linha_atribuir aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_linha_devolver(gen_random_uuid(), gen_random_uuid(), NULL, 'devolvida', NULL); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linha_devolver aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_linha_aparelho_definir(gen_random_uuid(), gen_random_uuid(), NULL); RAISE EXCEPTION USING MESSAGE = 'LN35: rpc_linha_aparelho_definir aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- LN36 O normalizador a correr (puro): as duas formas do mesmo número dão o mesmo resultado; o que não é número dá nulo.
  IF public.patrimonio_linha_normalizar('912 345 678') IS DISTINCT FROM '+351912345678'
     OR public.patrimonio_linha_normalizar('+351 912 345 678') IS DISTINCT FROM '+351912345678'
     OR public.patrimonio_linha_normalizar('00351 912-345-678') IS DISTINCT FROM '+351912345678'
     OR public.patrimonio_linha_normalizar('+44 20 7946 0958') IS DISTINCT FROM '+442079460958' THEN
    RAISE EXCEPTION USING MESSAGE = 'LN36: patrimonio_linha_normalizar nao normaliza o mesmo numero escrito de formas diferentes';
  END IF;
  IF public.patrimonio_linha_normalizar('12345') IS NOT NULL OR public.patrimonio_linha_normalizar('abc') IS NOT NULL OR public.patrimonio_linha_normalizar('3519123456789') IS NOT NULL
     OR public.patrimonio_linha_normalizar(NULL) IS NOT NULL OR public.patrimonio_linha_normalizar('') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'LN36: patrimonio_linha_normalizar aceitou o que nao e um numero';
  END IF;

  -- LN37 patrimonio_ler_extra numa linha que não existe: sem p_lin nunca traz a chave «linhas»; com p_lin traz uma lista vazia e sem custos nunca traz mensalidade.
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('id', gen_random_uuid(), 'organization_id', gen_random_uuid()));
  v_json := public.patrimonio_ler_extra(v_reg, false, false, false);
  IF v_json ? 'linhas' OR NOT (v_json ? 'kit_pecas') THEN
    RAISE EXCEPTION USING MESSAGE = 'LN37: patrimonio_ler_extra sem p_lin: ' || v_json::text;
  END IF;
  v_json := public.patrimonio_ler_extra(v_reg, false, false, true);
  IF NOT (v_json ? 'linhas') OR jsonb_array_length(v_json -> 'linhas') <> 0 OR position('mensalidade' IN v_json::text) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN37: patrimonio_ler_extra com p_lin: ' || v_json::text;
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'::regprocedure;
  IF position('CASE WHEN coalesce(p_lin, false) THEN' IN v_def) = 0
     OR position('CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object(''mensalidade''' IN v_def) = 0
     OR position('licenca_lugar' IN v_def) = 0 OR position('kit_pecas' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN37: patrimonio_ler_extra nao esconde as linhas e a mensalidade atras de p_lin e p_custos';
  END IF;

  -- LN38 O quarto ramo, a permissão e os ocultos em rpc_ativos_por_devolver.
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.ativos_itens_por_devolver(uuid, uuid)'::regprocedure;
  IF position('''linha''::text' IN v_def) = 0 OR position('public.linha_atribuicao la' IN v_def) = 0 OR position('''licenca''::text' IN v_def) = 0
     OR position('''frota''::text' IN v_def) = 0 OR position('pessoas_equipamentos' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN38: ativos_itens_por_devolver nao tem os quatro ramos (a linha_atribuicao entra no quarto)';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativos_por_devolver(uuid, uuid, integer)'::regprocedure AND p.prosecdef;
  IF v_def IS NULL OR position('''ativos.linhas.view''' IN v_def) = 0 OR position('v_ve_lin' IN v_def) = 0 OR position('n_ocultos_linha' IN v_def) = 0
     OR position('''ativos.licencas.view''' IN v_def) = 0 OR position('FILTER (WHERE i.visivel)' IN v_def) = 0 OR position('''ocultos''' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN38: rpc_ativos_por_devolver nao ficou como esperado';
  END IF;

  -- LN39 Os índices únicos parciais existem: um só utilizador aberto por linha e um número só se repete numa linha cancelada.
  SELECT count(*) INTO v_n FROM pg_indexes i
   WHERE i.schemaname::text = 'public'
     AND ((i.indexname::text = 'linha_atribuicao_aberta_key' AND i.indexdef::text LIKE 'CREATE UNIQUE INDEX%(linha_id) WHERE (ate IS NULL)%')
       OR (i.indexname::text = 'linha_comunicacao_numero_key' AND i.indexdef::text LIKE 'CREATE UNIQUE INDEX%(organization_id, numero) WHERE (estado <> ''cancelada''::text)%'));
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN39: faltam os indices unicos parciais das linhas: ' || v_n::text || ' de 2';
  END IF;

  -- LN40 patrimonio_eventos: as CHECK alargadas têm os tipos e os campos da linha sem perder os das licenças, e a chave composta da linha existe.
  SELECT string_agg(pg_get_constraintdef(k.oid), ' ') INTO v_def FROM pg_constraint k
   WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.conname::text IN ('patrimonio_eventos_tipo', 'patrimonio_eventos_campos');
  IF position('linha_aparelho_alterado' IN v_def) = 0 OR position('linha_reatribuida' IN v_def) = 0 OR position('aparelho_ativo_id' IN v_def) = 0
     OR position('mensalidade' IN v_def) = 0 OR position('refaturacao_alterada' IN v_def) = 0 OR position('''refaturacao''' IN v_def) = 0 OR position('lugar_reatribuido' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN40: as CHECK de patrimonio_eventos nao ficaram como esperado';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.conname::text IN ('patrimonio_eventos_linha_fkey', 'patrimonio_eventos_tipo_dono');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'LN40: faltam a chave ou a regra das linhas em patrimonio_eventos: ' || v_n::text || ' de 2';
  END IF;
END
$conferir$;

COMMIT;
