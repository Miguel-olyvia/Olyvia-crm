-- 20270132400000: P4 do plano dos Ativos (30/11). As licenças e subscrições de software: o que se paga, quantos lugares há, quem os usa e a quem se
-- refatura. Uma licença pertence à empresa que paga; um lugar é de uma pessoa (por utilizador) ou de um dispositivo (por dispositivo).
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a
-- 20270132350000 (permissões novas só no Super Admin); P1, P2 e P3 estão aplicadas. As âncoras abaixo são as dos corpos REAIS (pg_get_functiondef)
-- de patrimonio_ler_extra (P3), ativos_itens_por_devolver, rpc_ativos_por_devolver e rpc_ativo_desativar.
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/pages/ativos, src/hooks/ativos, src/translations, App.tsx, menuConfig) !!! ---------
--  A saída de um colaborador (HRV14) passa a bloquear também enquanto houver um lugar de licença aberto em seu nome (terceiro ramo de
--  ativos_itens_por_devolver). Aplicada sozinha, o ecrã antigo não conhece a origem «licenca»: mostrava-a como um ativo (ligação para um ativo que
--  não existe). O código novo (porDevolver.ts) trata-a à parte e mostra as ações «Libertar lugar» e «Reatribuir». O código novo sem a migration
--  funciona (o separador diz «ainda não disponível»).
--  Mudança visível: rpc_ativos_por_devolver deixa de largar em silêncio as pessoas que só têm itens que o utilizador não pode ver (frota sem
--  fleet.view, licenças sem ativos.licencas.view): passam a contar, sem dados, e a resposta traz 'ocultos' por pessoa (a contagem por origem), porque o
--  HRV14 conta todos os itens e quem faz a saída ficava num beco (via uma lista vazia e um bloqueio sem saída).
--
-- O QUE FAZ
--  1. Quatro tabelas, só pelas RPC (RLS ligada e FORCE, nenhuma política, NENHUM GRANT: o pg_default_acl dá ALL a anon, authenticated e service_role a
--     toda a tabela e sequência novas, por isso o REVOKE é explícito): licenca (a empresa que paga, o produto, o modelo, os lugares, o custo, a
--     renovação, a referência ao cofre, o estado), licenca_lugar (o lugar: pessoa OU dispositivo, desde, ate, motivo), licenca_refaturacao (as empresas
--     do mesmo grupo a quem se refatura, lista informativa) e patrimonio_eventos (o histórico, só de acrescentar; serve também as linhas da P5).
--     NENHUMA coluna guarda palavra-passe, chave ou código: a referência ao cofre recusa quebras de linha e o formato de uma chave de produto.
--  2. Funções internas, sem EXECUTE para ninguém de fora: patrimonio_mesmo_grupo (sobe anew_hierarchy com limite de profundidade),
--     patrimonio_licenca_em_uso (a única regra de «lugares em uso», usada na lista, na atribuição e no gravar), patrimonio_licenca_json,
--     patrimonio_licenca_guarda (fornecedor e revendedor são da mesma organização), patrimonio_evento_licenca, patrimonio_eventos_imutavel e
--     patrimonio_lugares_do_ativo_fechar (desativar um dispositivo liberta os seus lugares na mesma transação).
--  3. Oito RPC (SECURITY DEFINER, search_path vazio, só authenticated): rpc_licencas_listar, rpc_licencas_opcoes, rpc_licenca_ler, rpc_licenca_gravar,
--     rpc_licenca_cancelar, rpc_licenca_lugar_atribuir, rpc_licenca_lugar_fechar e rpc_licenca_refaturacao_gravar. Cada uma que escreve toma FOR UPDATE da
--     licença ANTES de contar lugares; as que abrem um lugar a uma pessoa tomam o trinco de hr_equipamentos (o mesmo da saída HRV14).
--     Os valores (custo e moeda, percentagens) só saem e só se escrevem com ativos.custos.view; o nome de quem tem um lugar só com hr.pessoas.view
--     ou ativos.licencas.edit; o nome do fornecedor só com suppliers.view ou ativos.edit (decisão do dono, como o resto dos Ativos).
--  4. Quatro substituições exactas no corpo real, cada âncora UMA só vez (senão a migration pára): patrimonio_ler_extra (as licenças de um
--     dispositivo, só com p_lic, e o custo só com p_custos), ativos_itens_por_devolver (terceiro ramo, origem 'licenca'), rpc_ativos_por_devolver
--     (a permissão de ver licenças, os itens escondidos contam sem dados) e rpc_ativo_desativar (liberta os lugares do dispositivo).
--
-- Códigos novos: ATV66 licença não encontrada, ATV67 dados inválidos, ATV68 sem lugares livres, ATV69 o lugar não serve ao modelo, ATV70 pessoa ou
-- dispositivo inválido ou já com lugar, ATV71 fecho inválido, ATV72 empresa a refaturar fora do grupo, ATV73 cancelar com lugares abertos.
-- Não mexe: rpc_ativo_criar, rpc_ativo_alterar, rpc_hr_vinculo_terminar (a mensagem do HRV14 não nomeia as origens), cg_*, as requisições, a Frota.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_src text;
BEGIN
  -- LI01 As tabelas novas ainda não existem.
  IF to_regclass('public.licenca') IS NOT NULL OR to_regclass('public.licenca_lugar') IS NOT NULL
     OR to_regclass('public.licenca_refaturacao') IS NOT NULL OR to_regclass('public.patrimonio_eventos') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'LI01: ja existe licenca, licenca_lugar, licenca_refaturacao ou patrimonio_eventos';
  END IF;
  -- LI02 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_mesmo_grupo', 'patrimonio_licenca_em_uso', 'patrimonio_licenca_json', 'patrimonio_licenca_guarda', 'patrimonio_evento_licenca',
                             'patrimonio_eventos_imutavel', 'patrimonio_lugares_do_ativo_fechar', 'rpc_licencas_listar', 'rpc_licencas_opcoes', 'rpc_licenca_ler',
                             'rpc_licenca_gravar', 'rpc_licenca_cancelar', 'rpc_licenca_lugar_atribuir', 'rpc_licenca_lugar_fechar', 'rpc_licenca_refaturacao_gravar');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI02: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- LI03 As dependências existem: a P1 e a P3 (patrimonio_pode, patrimonio_ler_extra, os leitores de chaves), as permissões e o resto.
  IF to_regprocedure('public.patrimonio_pode(uuid, text)') IS NULL
     OR to_regprocedure('public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_texto(jsonb, text, integer)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_inteiro(jsonb, text, integer, integer)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_data(jsonb, text, date, date)') IS NULL
     OR to_regprocedure('public.ativos_exigir(uuid, text)') IS NULL
     OR to_regprocedure('public.ativos_hoje()') IS NULL
     OR to_regprocedure('public.ativos_itens_por_devolver(uuid, uuid)') IS NULL
     OR to_regprocedure('public.rpc_ativos_por_devolver(uuid, uuid, integer)') IS NULL
     OR to_regprocedure('public.rpc_ativo_desativar(uuid, uuid, date, text, text)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'LI03: falta uma funcao de que esta migration depende (P1, P3 ou a base dos Ativos)';
  END IF;
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code IN ('ativos.licencas.view', 'ativos.licencas.edit', 'ativos.custos.view', 'ativos.view', 'ativos.edit', 'hr.pessoas.view');
  IF v_n <> 6 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI03: faltam permissoes das licencas ou do RH: ' || v_n::text || ' de 6';
  END IF;
  -- LI04 As chaves únicas (id, organization_id) em que as chaves estrangeiras compostas assentam, e as tabelas ligadas.
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE (k.conrelid = 'public.pessoas'::regclass AND k.conname::text = 'pessoas_id_org_key')
      OR (k.conrelid = 'public.ativo'::regclass AND k.conname::text = 'ativo_id_org_key');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI04: faltam pessoas_id_org_key ou ativo_id_org_key: ' || v_n::text || ' de 2';
  END IF;
  IF to_regclass('public.anew_hierarchy') IS NULL OR to_regclass('public.anew_memberships') IS NULL OR to_regclass('public.anew_organizations') IS NULL
     OR to_regclass('public.anew_users') IS NULL OR to_regclass('public.suppliers') IS NULL OR to_regclass('public.pessoas') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'LI04: falta uma tabela de que as licencas dependem';
  END IF;
  -- LI05 patrimonio_ler_extra ainda não leva as licenças, e a âncora do fim da expressão existe uma só vez.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'::regprocedure;
  IF position('licenca_lugar' IN v_src) > 0 OR (length(v_src) - length(replace(v_src, '''pode_ver_fornecedores'', q.pode_forn)', ''))) / length('''pode_ver_fornecedores'', q.pode_forn)') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI05: patrimonio_ler_extra nao esta como a P3 a deixou';
  END IF;
  -- LI06 O terceiro ramo ainda não existe e a âncora do fim da frota existe uma só vez.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.ativos_itens_por_devolver(uuid, uuid)'::regprocedure;
  IF position('licenca_lugar' IN v_src) > 0 OR (length(v_src) - length(replace(v_src, 'AND fa.cancelled_at IS NULL', ''))) / length('AND fa.cancelled_at IS NULL') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI06: ativos_itens_por_devolver nao esta como esperado';
  END IF;
  -- LI07 rpc_ativos_por_devolver e rpc_ativo_desativar ainda não foram mexidas por esta migration.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.rpc_ativos_por_devolver(uuid, uuid, integer)'::regprocedure;
  IF position('ativos.licencas.view' IN v_src) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI07: rpc_ativos_por_devolver ja trata licencas';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.rpc_ativo_desativar(uuid, uuid, date, text, text)'::regprocedure;
  IF position('patrimonio_lugares_do_ativo_fechar' IN v_src) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI07: rpc_ativo_desativar ja trata licencas';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. as tabelas
CREATE TABLE public.licenca (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL,
  produto              text NOT NULL,
  fabricante           text,
  fornecedor_id        uuid,
  revendedor_id        uuid,
  modelo               text NOT NULL,
  lugares_contratados  integer,
  custo_unitario       numeric(12,2),
  periodicidade        text NOT NULL,
  moeda                text NOT NULL DEFAULT 'EUR',
  proxima_renovacao    date,
  renovacao_automatica boolean NOT NULL DEFAULT false,
  meio_pagamento       text,
  responsavel_user_id  uuid,
  cofre_referencia     text,
  estado               text NOT NULL DEFAULT 'ativa',
  cancelada_em         date,
  notas                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid,
  updated_at           timestamptz NOT NULL DEFAULT now(),
  updated_by           uuid,
  CONSTRAINT licenca_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT licenca_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.anew_organizations(id) ON DELETE RESTRICT,
  CONSTRAINT licenca_fornecedor_fkey FOREIGN KEY (fornecedor_id) REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT licenca_revendedor_fkey FOREIGN KEY (revendedor_id) REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT licenca_responsavel_fkey FOREIGN KEY (responsavel_user_id) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT licenca_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT licenca_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT licenca_produto CHECK (produto = btrim(produto) AND length(produto) BETWEEN 1 AND 120 AND produto !~ '[[:cntrl:]]'),
  CONSTRAINT licenca_fabricante CHECK (fabricante IS NULL OR (fabricante = btrim(fabricante) AND length(fabricante) BETWEEN 1 AND 80 AND fabricante !~ '[[:cntrl:]]')),
  CONSTRAINT licenca_modelo CHECK (modelo IN ('por_utilizador', 'por_dispositivo', 'por_uso', 'conta_empresa')),
  -- Os lugares contam-se por utilizador e por dispositivo; nos outros dois modelos não há lugares.
  CONSTRAINT licenca_lugares CHECK ((modelo IN ('por_utilizador', 'por_dispositivo') AND lugares_contratados IS NOT NULL AND lugares_contratados BETWEEN 1 AND 1000000)
                                 OR (modelo IN ('por_uso', 'conta_empresa') AND lugares_contratados IS NULL)),
  CONSTRAINT licenca_custo CHECK (custo_unitario IS NULL OR (custo_unitario >= 0 AND custo_unitario <= 9999999999.99)),
  CONSTRAINT licenca_periodicidade CHECK (periodicidade IN ('mensal', 'anual', 'por_uso')),
  CONSTRAINT licenca_moeda CHECK (moeda IN ('EUR', 'USD')),
  CONSTRAINT licenca_meio_pagamento CHECK (meio_pagamento IS NULL OR meio_pagamento IN ('debito_direto', 'cartao', 'transferencia')),
  CONSTRAINT licenca_renovacao_datas CHECK (proxima_renovacao IS NULL OR (proxima_renovacao >= '2000-01-01' AND proxima_renovacao <= '2100-01-01')),
  -- Pagar por uso não tem renovação: nem automática nem uma data.
  CONSTRAINT licenca_por_uso_sem_renovacao CHECK (periodicidade <> 'por_uso' OR (renovacao_automatica = false AND proxima_renovacao IS NULL)),
  -- A referência ao cofre diz ONDE está a credencial (por exemplo «Cofre IT, pasta Microsoft»): nunca a credencial. Recusa quebras de linha e o
  -- formato de uma chave de produto (cinco grupos de cinco caracteres separados por hífen, em qualquer ponto do texto).
  CONSTRAINT licenca_cofre_referencia CHECK (cofre_referencia IS NULL OR (cofre_referencia = btrim(cofre_referencia) AND length(cofre_referencia) BETWEEN 1 AND 200
    AND cofre_referencia !~ '[[:cntrl:]]' AND cofre_referencia !~* '[A-Z0-9]{5}(-[A-Z0-9]{5}){4}')),
  CONSTRAINT licenca_estado CHECK ((estado = 'ativa' AND cancelada_em IS NULL) OR (estado = 'cancelada' AND cancelada_em IS NOT NULL AND cancelada_em >= '2000-01-01' AND cancelada_em <= '2100-01-01')),
  CONSTRAINT licenca_notas CHECK (notas IS NULL OR (notas = btrim(notas) AND length(notas) BETWEEN 1 AND 1000 AND notas !~ '[[:cntrl:]]'))
);
CREATE INDEX idx_licenca_org_estado ON public.licenca (organization_id, estado);
CREATE INDEX idx_licenca_org_renovacao ON public.licenca (organization_id, proxima_renovacao) WHERE estado = 'ativa';
CREATE INDEX idx_licenca_fornecedor ON public.licenca (fornecedor_id) WHERE fornecedor_id IS NOT NULL;
CREATE INDEX idx_licenca_revendedor ON public.licenca (revendedor_id) WHERE revendedor_id IS NOT NULL;
CREATE INDEX idx_licenca_responsavel ON public.licenca (responsavel_user_id) WHERE responsavel_user_id IS NOT NULL;
CREATE INDEX idx_licenca_created_by ON public.licenca (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX idx_licenca_updated_by ON public.licenca (updated_by) WHERE updated_by IS NOT NULL;

CREATE TABLE public.licenca_lugar (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  licenca_id      uuid NOT NULL,
  pessoa_id       uuid,
  ativo_id        uuid,
  desde           date NOT NULL,
  ate             date,
  fim_motivo      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  CONSTRAINT licenca_lugar_licenca_fkey FOREIGN KEY (licenca_id, organization_id) REFERENCES public.licenca(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT licenca_lugar_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT licenca_lugar_ativo_fkey FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT licenca_lugar_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT licenca_lugar_um_so CHECK (num_nonnulls(pessoa_id, ativo_id) = 1),
  CONSTRAINT licenca_lugar_desde CHECK (desde >= '2000-01-01' AND desde <= '2100-01-01'),
  CONSTRAINT licenca_lugar_fim CHECK ((ate IS NULL AND fim_motivo IS NULL) OR (ate IS NOT NULL AND ate >= desde AND fim_motivo IN ('libertado', 'reatribuido')))
);
-- Uma pessoa e um dispositivo só têm um lugar ABERTO de cada licença.
CREATE UNIQUE INDEX licenca_lugar_pessoa_aberto_key ON public.licenca_lugar (licenca_id, pessoa_id) WHERE ate IS NULL AND pessoa_id IS NOT NULL;
CREATE UNIQUE INDEX licenca_lugar_ativo_aberto_key ON public.licenca_lugar (licenca_id, ativo_id) WHERE ate IS NULL AND ativo_id IS NOT NULL;
CREATE INDEX idx_licenca_lugar_licenca ON public.licenca_lugar (organization_id, licenca_id, desde DESC);
-- Os lugares ABERTOS de uma licença: patrimonio_licenca_em_uso conta-os por licença (a lista chama-a uma vez por licença) e filtra por licenca_id e ate IS NULL, sem
-- a organização; os dois índices únicos parciais acima só cobrem os lugares com pessoa ou com dispositivo, e este só os abertos, que são poucos. Um índice não leva
-- REVOKE (não é um objeto com direitos): o REVOKE ALL da tabela, mais abaixo, mantém-se como está.
CREATE INDEX idx_licenca_lugar_abertos ON public.licenca_lugar (licenca_id) WHERE ate IS NULL;
CREATE INDEX idx_licenca_lugar_pessoa_aberto ON public.licenca_lugar (organization_id, pessoa_id) WHERE ate IS NULL AND pessoa_id IS NOT NULL;
CREATE INDEX idx_licenca_lugar_ativo_aberto ON public.licenca_lugar (organization_id, ativo_id) WHERE ate IS NULL AND ativo_id IS NOT NULL;
CREATE INDEX idx_licenca_lugar_pessoa ON public.licenca_lugar (pessoa_id, organization_id) WHERE pessoa_id IS NOT NULL;
CREATE INDEX idx_licenca_lugar_ativo ON public.licenca_lugar (ativo_id, organization_id) WHERE ativo_id IS NOT NULL;
CREATE INDEX idx_licenca_lugar_created_by ON public.licenca_lugar (created_by) WHERE created_by IS NOT NULL;

CREATE TABLE public.licenca_refaturacao (
  licenca_id      uuid NOT NULL,
  organization_id uuid NOT NULL,
  org_destino_id  uuid NOT NULL,
  percentagem     numeric(5,2),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT licenca_refaturacao_pkey PRIMARY KEY (licenca_id, org_destino_id),
  CONSTRAINT licenca_refaturacao_licenca_fkey FOREIGN KEY (licenca_id, organization_id) REFERENCES public.licenca(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT licenca_refaturacao_destino_fkey FOREIGN KEY (org_destino_id) REFERENCES public.anew_organizations(id) ON DELETE RESTRICT,
  CONSTRAINT licenca_refaturacao_outra CHECK (org_destino_id <> organization_id),
  CONSTRAINT licenca_refaturacao_percentagem CHECK (percentagem IS NULL OR (percentagem >= 0 AND percentagem <= 100))
);
CREATE INDEX idx_licenca_refaturacao_destino ON public.licenca_refaturacao (org_destino_id);
CREATE INDEX idx_licenca_refaturacao_licenca ON public.licenca_refaturacao (licenca_id, organization_id);

-- O histórico das licenças (e, na P5, das linhas): só de acrescentar. linha_id fica sem chave estrangeira até a P5 criar a tabela.
CREATE TABLE public.patrimonio_eventos (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL,
  licenca_id      uuid,
  linha_id        uuid,
  tipo            text NOT NULL,
  actor           uuid,
  actor_auth_uid  uuid,
  campos          text[] NOT NULL DEFAULT '{}'::text[],
  em              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patrimonio_eventos_licenca_fkey FOREIGN KEY (licenca_id, organization_id) REFERENCES public.licenca(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT patrimonio_eventos_actor_fkey FOREIGN KEY (actor) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT patrimonio_eventos_um_so CHECK (num_nonnulls(licenca_id, linha_id) = 1),
  CONSTRAINT patrimonio_eventos_tipo CHECK (tipo IN ('licenca_criada', 'licenca_alterada', 'licenca_cancelada', 'lugar_atribuido', 'lugar_libertado', 'lugar_reatribuido', 'refaturacao_alterada')),
  CONSTRAINT patrimonio_eventos_campos CHECK (cardinality(campos) <= 30 AND campos <@ ARRAY['produto', 'fabricante', 'fornecedor_id', 'revendedor_id', 'modelo', 'lugares_contratados',
    'custo_unitario', 'periodicidade', 'moeda', 'proxima_renovacao', 'renovacao_automatica', 'meio_pagamento', 'responsavel_user_id', 'cofre_referencia', 'notas',
    'estado', 'cancelada_em', 'pessoa_id', 'ativo_id', 'desde', 'ate', 'fim_motivo', 'refaturacao']::text[])
);
CREATE INDEX idx_patrimonio_eventos_licenca ON public.patrimonio_eventos (organization_id, licenca_id, id DESC) WHERE licenca_id IS NOT NULL;
CREATE INDEX idx_patrimonio_eventos_actor ON public.patrimonio_eventos (actor) WHERE actor IS NOT NULL;

ALTER TABLE public.licenca ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.licenca FORCE ROW LEVEL SECURITY;
ALTER TABLE public.licenca_lugar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.licenca_lugar FORCE ROW LEVEL SECURITY;
ALTER TABLE public.licenca_refaturacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.licenca_refaturacao FORCE ROW LEVEL SECURITY;
ALTER TABLE public.patrimonio_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patrimonio_eventos FORCE ROW LEVEL SECURITY;

-- Direitos: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela e sequência nova. Nada disto se lê nem escreve de fora.
REVOKE ALL ON TABLE public.licenca FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.licenca_lugar FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.licenca_refaturacao FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.patrimonio_eventos FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.patrimonio_eventos_id_seq FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.licenca IS 'Licenças e subscrições de software de uma empresa (a que paga). Só se escreve pelas rpc_licenca_*. Nenhuma coluna guarda palavra-passe, chave ou código: cofre_referencia diz só onde está guardada. RLS FORCE, sem políticas e sem grants. Desde 20270132400000.';
COMMENT ON TABLE public.licenca_lugar IS 'Um lugar de uma licença: de uma pessoa (modelo por_utilizador) ou de um dispositivo (por_dispositivo), aberto enquanto ate for nulo. Um lugar fechado nunca se reabre: reatribuir fecha e abre outro. RLS FORCE, sem políticas e sem grants. Desde 20270132400000.';
COMMENT ON TABLE public.licenca_refaturacao IS 'As empresas do mesmo grupo a quem a licença se refatura: lista informativa que essas empresas não veem (sem políticas, sem grants). Desde 20270132400000.';
COMMENT ON TABLE public.patrimonio_eventos IS 'Histórico das licenças (e das linhas, na P5): só de acrescentar (gatilho recusa UPDATE, DELETE e TRUNCATE). RLS FORCE, sem políticas e sem grants. Desde 20270132400000.';
COMMENT ON COLUMN public.licenca.cofre_referencia IS 'ONDE está guardada a credencial (nunca a credencial): recusa quebras de linha e o formato de uma chave de produto. Desde 20270132400000.';
COMMENT ON COLUMN public.licenca.custo_unitario IS 'Custo por lugar (por_utilizador e por_dispositivo) ou o custo total (por_uso e conta_empresa), na periodicidade e na moeda da licença. Só se lê e escreve com ativos.custos.view. Desde 20270132400000.';

-- ------------------------------------------------------------------------------------------------ 2. as funções internas e os gatilhos
-- O histórico só se acrescenta (como ativo_eventos e ativo_prazo).
CREATE FUNCTION public.patrimonio_eventos_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'patrimonio_eventos: registo só de acrescentar' USING ERRCODE = '42501';
END
$$;

CREATE TRIGGER trg_patrimonio_eventos_sem_alterar
  BEFORE UPDATE OR DELETE ON public.patrimonio_eventos
  FOR EACH ROW EXECUTE FUNCTION public.patrimonio_eventos_imutavel();
CREATE TRIGGER trg_patrimonio_eventos_sem_truncate
  BEFORE TRUNCATE ON public.patrimonio_eventos
  FOR EACH STATEMENT EXECUTE FUNCTION public.patrimonio_eventos_imutavel();

-- Duas empresas são do mesmo grupo se sobem (pelas ligações principais de anew_hierarchy) à mesma raiz. Com limite de profundidade: um ciclo
-- nunca fica em laço infinito.
CREATE FUNCTION public.patrimonio_mesmo_grupo(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH RECURSIVE sobe(origem, org, nivel) AS (
    SELECT x.o, x.o, 0 FROM (VALUES (p_a), (p_b)) AS x(o) WHERE x.o IS NOT NULL
    UNION ALL
    SELECT s.origem, h.parent_org_id, s.nivel + 1
      FROM sobe s JOIN public.anew_hierarchy h ON h.child_org_id = s.org AND h.is_primary
     WHERE s.nivel < 10
  ),
  raiz AS (
    SELECT s.origem, (array_agg(s.org ORDER BY s.nivel DESC))[1] AS r FROM sobe s GROUP BY s.origem
  )
  SELECT coalesce(p_a IS NOT NULL AND p_b IS NOT NULL AND (SELECT count(DISTINCT r.r) FROM raiz r) = 1, false)
$$;

-- A única regra dos lugares em uso: os abertos, sem contar um dispositivo que já não está ativo. Usada na lista, na atribuição e no gravar.
CREATE FUNCTION public.patrimonio_licenca_em_uso(p_licenca_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT count(*)::integer
    FROM public.licenca_lugar ll
    LEFT JOIN public.ativo a ON a.id = ll.ativo_id AND a.organization_id = ll.organization_id
   WHERE ll.licenca_id = p_licenca_id AND ll.ate IS NULL AND (ll.ativo_id IS NULL OR a.estado = 'ativo')
$$;

-- A licença em JSON, para a lista e a leitura. O custo e a moeda só com custos; o fornecedor e o revendedor (id e nome) só com p_forn.
CREATE FUNCTION public.patrimonio_licenca_json(l public.licenca, p_custos boolean, p_forn boolean, p_uso integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', l.id, 'produto', l.produto, 'fabricante', l.fabricante, 'modelo', l.modelo,
    'lugares_contratados', l.lugares_contratados, 'em_uso', p_uso,
    'livres', CASE WHEN l.lugares_contratados IS NULL THEN NULL ELSE greatest(l.lugares_contratados - p_uso, 0) END,
    'periodicidade', l.periodicidade, 'proxima_renovacao', l.proxima_renovacao, 'renovacao_automatica', l.renovacao_automatica,
    'meio_pagamento', l.meio_pagamento, 'estado', l.estado, 'cancelada_em', l.cancelada_em, 'notas', l.notas,
    'responsavel_user_id', l.responsavel_user_id,
    'responsavel_nome', (SELECT au.name FROM public.anew_users au WHERE au.id = l.responsavel_user_id),
    'fornecedor_id', CASE WHEN p_forn THEN l.fornecedor_id END,
    'fornecedor_nome', CASE WHEN p_forn THEN (SELECT s.name FROM public.suppliers s WHERE s.id = l.fornecedor_id AND s.organization_id = l.organization_id) END,
    'revendedor_id', CASE WHEN p_forn THEN l.revendedor_id END,
    'revendedor_nome', CASE WHEN p_forn THEN (SELECT s.name FROM public.suppliers s WHERE s.id = l.revendedor_id AND s.organization_id = l.organization_id) END)
  || CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('custo_unitario', l.custo_unitario, 'moeda', l.moeda) ELSE '{}'::jsonb END
$$;

-- O fornecedor e o revendedor são da mesma organização e não estão apagados (suppliers não tem UNIQUE (id, organization_id), por isso não há FK
-- composta). SECURITY DEFINER: lê suppliers com os direitos do dono. Só quando mudam.
CREATE FUNCTION public.patrimonio_licenca_guarda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.fornecedor_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.fornecedor_id IS DISTINCT FROM OLD.fornecedor_id) THEN
    IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = NEW.fornecedor_id AND s.organization_id = NEW.organization_id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'fornecedor_id: o fornecedor não existe nesta organização ou foi apagado.';
    END IF;
  END IF;
  IF NEW.revendedor_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.revendedor_id IS DISTINCT FROM OLD.revendedor_id) THEN
    IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = NEW.revendedor_id AND s.organization_id = NEW.organization_id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'revendedor_id: o revendedor não existe nesta organização ou foi apagado.';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_licenca_guarda
  BEFORE INSERT OR UPDATE OF fornecedor_id, revendedor_id ON public.licenca
  FOR EACH ROW WHEN (NEW.fornecedor_id IS NOT NULL OR NEW.revendedor_id IS NOT NULL)
  EXECUTE FUNCTION public.patrimonio_licenca_guarda();

-- Um evento de licença. p_actor é o utilizador da Olyvia (anew_users.id) que a RPC já leu.
CREATE FUNCTION public.patrimonio_evento_licenca(p_org uuid, p_licenca_id uuid, p_tipo text, p_actor uuid, p_campos text[])
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.patrimonio_eventos (organization_id, licenca_id, tipo, actor, actor_auth_uid, campos)
  VALUES (p_org, p_licenca_id, p_tipo, p_actor, auth.uid(), coalesce(p_campos, '{}'::text[]))
$$;

-- Desativar um dispositivo liberta os lugares de licença que ele tinha (motivo «libertado»), na mesma transação da desativação: o lugar nunca
-- fica preso a um dispositivo abatido. A data de fecho não é anterior ao início do lugar.
CREATE FUNCTION public.patrimonio_lugares_do_ativo_fechar(p_org uuid, p_ativo_id uuid, p_data date, p_actor uuid)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_l record;
  v_n integer := 0;
BEGIN
  FOR v_l IN SELECT ll.id, ll.licenca_id FROM public.licenca_lugar ll
              WHERE ll.organization_id = p_org AND ll.ativo_id = p_ativo_id AND ll.ate IS NULL FOR UPDATE LOOP
    UPDATE public.licenca_lugar ll SET ate = greatest(ll.desde, p_data), fim_motivo = 'libertado' WHERE ll.id = v_l.id;
    PERFORM public.patrimonio_evento_licenca(p_org, v_l.licenca_id, 'lugar_libertado', p_actor, ARRAY['ativo_id', 'ate', 'fim_motivo']);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END
$$;

REVOKE ALL ON FUNCTION public.patrimonio_eventos_imutavel() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_mesmo_grupo(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_licenca_em_uso(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_licenca_json(public.licenca, boolean, boolean, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_licenca_guarda() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_evento_licenca(uuid, uuid, text, uuid, text[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_lugares_do_ativo_fechar(uuid, uuid, date, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ 3. as RPC de leitura
-- A lista: uma linha por licença, com os lugares contratados, em uso e livres. O custo e a moeda só com ativos.custos.view; o nome do fornecedor só com
-- suppliers.view ou ativos.edit. No máximo 500 (por ordem: ativas primeiro, depois o nome).
CREATE FUNCTION public.rpc_licencas_listar(p_organization_id uuid, p_incluir_canceladas boolean DEFAULT false)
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
  v_total  integer;
  v_lic    jsonb;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.licencas.view');
  v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');
  v_edit := public.patrimonio_pode(p_organization_id, 'ativos.licencas.edit');
  v_forn := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');
  SELECT count(*)::integer INTO v_total FROM public.licenca l
   WHERE l.organization_id = p_organization_id AND (coalesce(p_incluir_canceladas, false) OR l.estado = 'ativa');
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.o1, x.o2, x.id), '[]'::jsonb) INTO v_lic
    FROM (SELECT l.id, (l.estado <> 'ativa') AS o1, lower(l.produto) AS o2, public.patrimonio_licenca_json(l, v_custos, v_forn, u.n) AS j
            FROM public.licenca l
           CROSS JOIN LATERAL (SELECT public.patrimonio_licenca_em_uso(l.id) AS n) u
           WHERE l.organization_id = p_organization_id AND (coalesce(p_incluir_canceladas, false) OR l.estado = 'ativa')
           ORDER BY (l.estado <> 'ativa'), lower(l.produto), l.id
           LIMIT c_limite) x;
  RETURN jsonb_build_object('licencas', v_lic, 'total', v_total, 'truncado', v_total > c_limite, 'pode_ver_custos', v_custos,
                            'pode_editar', v_edit, 'pode_ver_fornecedores', v_forn);
END;
$$;

-- As opções do formulário e dos diálogos (só quem edita licenças): as pessoas ativas da organização, os dispositivos ativos (só com ativos.view),
-- os utilizadores membros (o responsável interno) e as outras empresas do mesmo grupo (a refaturar). No máximo 1000 de cada, 50 empresas.
CREATE FUNCTION public.rpc_licencas_opcoes(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_limite constant integer := 1000;
  v_pessoas jsonb;
  v_disp    jsonb;
  v_resp    jsonb;
  v_emp     jsonb;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.licencas.edit');
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'nome', q.nome_completo) ORDER BY lower(q.nome_completo), q.id), '[]'::jsonb) INTO v_pessoas
    FROM (SELECT p.id, p.nome_completo FROM public.pessoas p
           WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje())
           ORDER BY lower(p.nome_completo), p.id LIMIT c_limite) q;
  IF public.patrimonio_pode(p_organization_id, 'ativos.view') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'codigo', q.codigo, 'nome', q.nome) ORDER BY lower(q.nome), q.id), '[]'::jsonb) INTO v_disp
      FROM (SELECT a.id, a.codigo, a.nome FROM public.ativo a
             WHERE a.organization_id = p_organization_id AND a.estado = 'ativo' ORDER BY lower(a.nome), a.id LIMIT c_limite) q;
  ELSE
    v_disp := '[]'::jsonb;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'nome', q.name) ORDER BY lower(q.name), q.id), '[]'::jsonb) INTO v_resp
    FROM (SELECT au.id, au.name FROM public.anew_users au
            JOIN public.anew_memberships am ON am.user_id = au.id AND am.organization_id = p_organization_id AND am.status = 'active'
           WHERE au.deleted_at IS NULL ORDER BY lower(au.name), au.id LIMIT c_limite) q;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'nome', q.name) ORDER BY lower(q.name), q.id), '[]'::jsonb) INTO v_emp
    FROM (SELECT o.id, o.name FROM public.anew_organizations o
           WHERE o.id <> p_organization_id AND o.deleted_at IS NULL AND public.patrimonio_mesmo_grupo(p_organization_id, o.id)
           ORDER BY lower(o.name), o.id LIMIT 50) q;
  RETURN jsonb_build_object('pessoas', v_pessoas, 'dispositivos', v_disp, 'responsaveis', v_resp, 'empresas_grupo', v_emp);
END;
$$;

-- Uma licença com os lugares (os 300 mais recentes, abertos primeiro), as empresas a refaturar e os últimos 50 eventos. O nome de quem tem um lugar só
-- com hr.pessoas.view ou ativos.licencas.edit; o código e o nome de um dispositivo só com ativos.view; as percentagens só com ativos.custos.view.
CREATE FUNCTION public.rpc_licenca_ler(p_id uuid, p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_l        public.licenca;
  v_custos   boolean;
  v_edit     boolean;
  v_forn     boolean;
  v_nomes    boolean;
  v_ve_ativ  boolean;
  v_uso      integer;
  v_lugares  jsonb;
  v_refat    jsonb;
  v_eventos  jsonb;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.licencas.view');
  SELECT * INTO v_l FROM public.licenca l WHERE l.id = p_id AND l.organization_id = p_organization_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV66' USING ERRCODE = 'P0001', DETAIL = 'Licença não encontrada.';
  END IF;
  v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');
  v_edit := public.patrimonio_pode(p_organization_id, 'ativos.licencas.edit');
  v_forn := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');
  v_nomes := public.patrimonio_pode(p_organization_id, 'hr.pessoas.view') OR v_edit;
  v_ve_ativ := public.patrimonio_pode(p_organization_id, 'ativos.view');
  v_uso := public.patrimonio_licenca_em_uso(v_l.id);

  SELECT coalesce(jsonb_agg(x.j ORDER BY x.fechado, x.desde DESC, x.id), '[]'::jsonb) INTO v_lugares
    FROM (SELECT ll.id, ll.desde, (ll.ate IS NOT NULL) AS fechado,
                 jsonb_build_object(
                   'id', ll.id,
                   'tipo', CASE WHEN ll.pessoa_id IS NOT NULL THEN 'pessoa' ELSE 'dispositivo' END,
                   'pessoa_id', CASE WHEN v_nomes THEN ll.pessoa_id END,
                   'pessoa_nome', CASE WHEN v_nomes THEN (SELECT pe.nome_completo FROM public.pessoas pe WHERE pe.id = ll.pessoa_id AND pe.organization_id = ll.organization_id) END,
                   'ativo_id', CASE WHEN v_ve_ativ THEN ll.ativo_id END,
                   'ativo_codigo', CASE WHEN v_ve_ativ THEN (SELECT a.codigo FROM public.ativo a WHERE a.id = ll.ativo_id AND a.organization_id = ll.organization_id) END,
                   'ativo_nome', CASE WHEN v_ve_ativ THEN (SELECT a.nome FROM public.ativo a WHERE a.id = ll.ativo_id AND a.organization_id = ll.organization_id) END,
                   'desde', ll.desde, 'ate', ll.ate, 'fim_motivo', ll.fim_motivo) AS j
            FROM public.licenca_lugar ll
           WHERE ll.licenca_id = v_l.id AND ll.organization_id = p_organization_id
           ORDER BY (ll.ate IS NOT NULL), ll.desde DESC, ll.id
           LIMIT 300) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object('org_destino_id', r.org_destino_id, 'nome', o.name)
                            || CASE WHEN v_custos THEN jsonb_build_object('percentagem', r.percentagem) ELSE '{}'::jsonb END
                            ORDER BY lower(o.name), r.org_destino_id), '[]'::jsonb) INTO v_refat
    FROM public.licenca_refaturacao r
    JOIN public.anew_organizations o ON o.id = r.org_destino_id
   WHERE r.licenca_id = v_l.id AND r.organization_id = p_organization_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'tipo', e.tipo, 'campos', to_jsonb(e.campos), 'em', e.em,
                                               'actor_nome', (SELECT au.name FROM public.anew_users au WHERE au.id = e.actor)) ORDER BY e.id DESC), '[]'::jsonb) INTO v_eventos
    FROM (SELECT ev.* FROM public.patrimonio_eventos ev
           WHERE ev.licenca_id = v_l.id AND ev.organization_id = p_organization_id ORDER BY ev.id DESC LIMIT 50) e;

  RETURN public.patrimonio_licenca_json(v_l, v_custos, v_forn, v_uso)
         || jsonb_build_object('cofre_referencia', v_l.cofre_referencia, 'lugares', v_lugares, 'refaturacao', v_refat, 'eventos', v_eventos,
                               'pode_ver_custos', v_custos, 'pode_editar', v_edit, 'pode_ver_nomes', v_nomes, 'pode_ver_fornecedores', v_forn);
END;
$$;

-- ------------------------------------------------------------------------------------------------ 4. as RPC de escrita
-- Cria (p_id nulo) ou altera uma licença. p_dados é um objeto com lista FECHADA de chaves; só se aplicam as que vêm (null apaga, menos nas
-- obrigatórias). custo_unitario e moeda exigem ativos.custos.view. ATV67 diz a chave no DETAIL (o ecrã põe o erro no campo certo). Ao alterar: FOR UPDATE da
-- licença, e recusa baixar os lugares para menos dos que estão em uso e mudar o modelo com lugares abertos de outro tipo. Uma licença cancelada não se altera.
CREATE FUNCTION public.rpc_licenca_gravar(p_id uuid, p_organization_id uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_chaves constant text[] := ARRAY['produto', 'fabricante', 'fornecedor_id', 'revendedor_id', 'modelo', 'lugares_contratados', 'custo_unitario', 'periodicidade',
                                    'moeda', 'proxima_renovacao', 'renovacao_automatica', 'meio_pagamento', 'responsavel_user_id', 'cofre_referencia', 'notas'];
  c_custos constant text[] := ARRAY['custo_unitario', 'moeda'];
  v_actor  uuid;
  v_l      public.licenca;
  v_n      public.licenca;
  v_chave  text;
  v_t      text;
  v_x      numeric;
  v_det    text;
  v_forn   boolean;
  v_campos text[];
  v_uso    integer;
  v_ab_p   integer;
  v_ab_a   integer;
  v_id     uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.licencas.edit');
  IF p_dados IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'Os dados da licença vêm num objeto.';
  END IF;
  FOR v_chave IN SELECT jsonb_object_keys(p_dados) LOOP
    IF NOT (v_chave = ANY (c_chaves)) THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'Há um dado da licença que não existe.';
    END IF;
    IF v_chave = ANY (c_custos) THEN
      PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');
    END IF;
  END LOOP;
  v_forn := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');

  IF p_id IS NULL THEN
    v_n := jsonb_populate_record(NULL::public.licenca, jsonb_build_object('organization_id', p_organization_id, 'moeda', 'EUR', 'renovacao_automatica', false, 'estado', 'ativa'));
  ELSE
    SELECT * INTO v_l FROM public.licenca l WHERE l.id = p_id AND l.organization_id = p_organization_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ATV66' USING ERRCODE = 'P0001', DETAIL = 'Licença não encontrada.';
    END IF;
    IF v_l.estado <> 'ativa' THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'Uma licença cancelada já não se altera.';
    END IF;
    v_n := v_l;
  END IF;

  BEGIN
    IF p_dados ? 'produto' THEN v_n.produto := public.patrimonio_dado_texto(p_dados, 'produto', 120); END IF;
    IF p_dados ? 'fabricante' THEN v_n.fabricante := public.patrimonio_dado_texto(p_dados, 'fabricante', 80); END IF;
    IF p_dados ? 'notas' THEN v_n.notas := public.patrimonio_dado_texto(p_dados, 'notas', 1000); END IF;
    IF p_dados ? 'cofre_referencia' THEN v_n.cofre_referencia := public.patrimonio_dado_texto(p_dados, 'cofre_referencia', 200); END IF;
    IF p_dados ? 'lugares_contratados' THEN v_n.lugares_contratados := public.patrimonio_dado_inteiro(p_dados, 'lugares_contratados', 1, 1000000); END IF;
    IF p_dados ? 'proxima_renovacao' THEN v_n.proxima_renovacao := public.patrimonio_dado_data(p_dados, 'proxima_renovacao', DATE '2000-01-01', DATE '2100-01-01'); END IF;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ATV60' THEN
      RAISE;
    END IF;
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = v_det;
  END;

  -- Os textos de lista fechada.
  IF p_dados ? 'modelo' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'modelo') = 'string' THEN nullif(btrim(p_dados ->> 'modelo'), '') END;
    IF v_t IS NULL OR NOT (v_t = ANY (ARRAY['por_utilizador', 'por_dispositivo', 'por_uso', 'conta_empresa'])) THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'modelo: por utilizador, por dispositivo, por uso ou conta da empresa.';
    END IF;
    v_n.modelo := v_t;
  END IF;
  IF p_dados ? 'periodicidade' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'periodicidade') = 'string' THEN nullif(btrim(p_dados ->> 'periodicidade'), '') END;
    IF v_t IS NULL OR NOT (v_t = ANY (ARRAY['mensal', 'anual', 'por_uso'])) THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'periodicidade: mensal, anual ou por uso.';
    END IF;
    v_n.periodicidade := v_t;
  END IF;
  IF p_dados ? 'moeda' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'moeda') = 'string' THEN nullif(btrim(p_dados ->> 'moeda'), '') END;
    IF v_t IS NULL OR NOT (v_t = ANY (ARRAY['EUR', 'USD'])) THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'moeda: EUR ou USD.';
    END IF;
    v_n.moeda := v_t;
  END IF;
  IF p_dados ? 'meio_pagamento' THEN
    IF jsonb_typeof(p_dados -> 'meio_pagamento') = 'null' THEN
      v_n.meio_pagamento := NULL;
    ELSE
      v_t := CASE WHEN jsonb_typeof(p_dados -> 'meio_pagamento') = 'string' THEN nullif(btrim(p_dados ->> 'meio_pagamento'), '') END;
      IF v_t IS NOT NULL AND NOT (v_t = ANY (ARRAY['debito_direto', 'cartao', 'transferencia'])) THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'meio_pagamento: débito direto, cartão ou transferência.';
      END IF;
      v_n.meio_pagamento := v_t;
    END IF;
  END IF;
  IF p_dados ? 'renovacao_automatica' THEN
    IF jsonb_typeof(p_dados -> 'renovacao_automatica') <> 'boolean' THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'renovacao_automatica: sim ou não.';
    END IF;
    v_n.renovacao_automatica := (p_dados ->> 'renovacao_automatica')::boolean;
  END IF;
  IF p_dados ? 'custo_unitario' THEN
    IF jsonb_typeof(p_dados -> 'custo_unitario') = 'null' THEN
      v_n.custo_unitario := NULL;
    ELSIF jsonb_typeof(p_dados -> 'custo_unitario') <> 'number' THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'custo_unitario: tem de ser um número.';
    ELSE
      v_x := (p_dados ->> 'custo_unitario')::numeric;
      IF v_x < 0 OR v_x > 9999999999.99 OR v_x <> round(v_x, 2) THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'custo_unitario: não negativo, com duas casas decimais.';
      END IF;
      v_n.custo_unitario := v_x;
    END IF;
  END IF;

  -- O fornecedor, o revendedor (só quem os pode ver os escolhe) e o responsável interno (membro ativo da organização).
  FOREACH v_chave IN ARRAY ARRAY['fornecedor_id', 'revendedor_id', 'responsavel_user_id'] LOOP
    IF p_dados ? v_chave THEN
      IF jsonb_typeof(p_dados -> v_chave) NOT IN ('string', 'null') THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = v_chave || ': tem de ser um identificador.';
      END IF;
      v_t := nullif(btrim(p_dados ->> v_chave), '');
      IF v_t IS NOT NULL AND v_t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = v_chave || ': identificador inválido.';
      END IF;
      IF v_chave <> 'responsavel_user_id' AND v_t IS NOT NULL AND NOT v_forn THEN
        RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para escolher fornecedores.';
      END IF;
      IF v_chave = 'responsavel_user_id' AND v_t IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM public.anew_users au JOIN public.anew_memberships am ON am.user_id = au.id AND am.organization_id = p_organization_id AND am.status = 'active'
            WHERE au.id = v_t::uuid AND au.deleted_at IS NULL) THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'responsavel_user_id: o responsável tem de ser um utilizador ativo desta organização.';
      END IF;
      IF v_chave = 'fornecedor_id' THEN v_n.fornecedor_id := v_t::uuid;
      ELSIF v_chave = 'revendedor_id' THEN v_n.revendedor_id := v_t::uuid;
      ELSE v_n.responsavel_user_id := v_t::uuid;
      END IF;
    END IF;
  END LOOP;

  -- A coerência do resultado (as CHECK dizem-no em bruto; aqui diz-se com a chave).
  IF v_n.produto IS NULL OR v_n.modelo IS NULL OR v_n.periodicidade IS NULL THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'produto: o produto, o modelo e a periodicidade são obrigatórios.';
  END IF;
  IF v_n.modelo IN ('por_utilizador', 'por_dispositivo') AND v_n.lugares_contratados IS NULL THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'lugares_contratados: obrigatório neste modelo.';
  END IF;
  IF v_n.modelo IN ('por_uso', 'conta_empresa') AND v_n.lugares_contratados IS NOT NULL THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'lugares_contratados: este modelo não tem lugares.';
  END IF;
  IF v_n.periodicidade = 'por_uso' AND (v_n.renovacao_automatica OR v_n.proxima_renovacao IS NOT NULL) THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'proxima_renovacao: pagar por uso não tem renovação.';
  END IF;
  IF v_n.cofre_referencia IS NOT NULL AND v_n.cofre_referencia ~* '[A-Z0-9]{5}(-[A-Z0-9]{5}){4}' THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'cofre_referencia: diga onde está a credencial, nunca a chave de produto.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.licenca (organization_id, produto, fabricante, fornecedor_id, revendedor_id, modelo, lugares_contratados, custo_unitario, periodicidade, moeda,
                                proxima_renovacao, renovacao_automatica, meio_pagamento, responsavel_user_id, cofre_referencia, notas, created_by, updated_by)
    VALUES (p_organization_id, v_n.produto, v_n.fabricante, v_n.fornecedor_id, v_n.revendedor_id, v_n.modelo, v_n.lugares_contratados, v_n.custo_unitario, v_n.periodicidade,
            v_n.moeda, v_n.proxima_renovacao, v_n.renovacao_automatica, v_n.meio_pagamento, v_n.responsavel_user_id, v_n.cofre_referencia, v_n.notas, v_actor, v_actor)
    RETURNING id INTO v_id;
    PERFORM public.patrimonio_evento_licenca(p_organization_id, v_id, 'licenca_criada', v_actor, '{}'::text[]);
    RETURN jsonb_build_object('id', v_id, 'criada', true, 'alterado', true);
  END IF;

  -- Os lugares abertos (FOR UPDATE da licença já tomado): não se baixa para menos dos em uso, nem se muda o modelo com lugares de outro tipo.
  v_uso := public.patrimonio_licenca_em_uso(v_l.id);
  IF v_n.lugares_contratados IS NOT NULL AND v_n.lugares_contratados < v_uso THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'lugares_contratados: há ' || v_uso::text || ' lugares em uso. Liberte lugares antes de baixar.';
  END IF;
  SELECT count(*) FILTER (WHERE ll.pessoa_id IS NOT NULL)::integer, count(*) FILTER (WHERE ll.ativo_id IS NOT NULL)::integer INTO v_ab_p, v_ab_a
    FROM public.licenca_lugar ll WHERE ll.licenca_id = v_l.id AND ll.organization_id = p_organization_id AND ll.ate IS NULL;
  IF (v_n.modelo = 'por_utilizador' AND v_ab_a > 0) OR (v_n.modelo = 'por_dispositivo' AND v_ab_p > 0) OR (v_n.modelo IN ('por_uso', 'conta_empresa') AND v_ab_p + v_ab_a > 0) THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'modelo: há lugares abertos que não servem ao novo modelo. Liberte-os antes de mudar.';
  END IF;

  v_campos := array_remove(ARRAY[
    CASE WHEN v_n.produto              IS DISTINCT FROM v_l.produto              THEN 'produto' END,
    CASE WHEN v_n.fabricante           IS DISTINCT FROM v_l.fabricante           THEN 'fabricante' END,
    CASE WHEN v_n.fornecedor_id        IS DISTINCT FROM v_l.fornecedor_id        THEN 'fornecedor_id' END,
    CASE WHEN v_n.revendedor_id        IS DISTINCT FROM v_l.revendedor_id        THEN 'revendedor_id' END,
    CASE WHEN v_n.modelo               IS DISTINCT FROM v_l.modelo               THEN 'modelo' END,
    CASE WHEN v_n.lugares_contratados  IS DISTINCT FROM v_l.lugares_contratados  THEN 'lugares_contratados' END,
    CASE WHEN v_n.custo_unitario       IS DISTINCT FROM v_l.custo_unitario       THEN 'custo_unitario' END,
    CASE WHEN v_n.periodicidade        IS DISTINCT FROM v_l.periodicidade        THEN 'periodicidade' END,
    CASE WHEN v_n.moeda                IS DISTINCT FROM v_l.moeda                THEN 'moeda' END,
    CASE WHEN v_n.proxima_renovacao    IS DISTINCT FROM v_l.proxima_renovacao    THEN 'proxima_renovacao' END,
    CASE WHEN v_n.renovacao_automatica IS DISTINCT FROM v_l.renovacao_automatica THEN 'renovacao_automatica' END,
    CASE WHEN v_n.meio_pagamento       IS DISTINCT FROM v_l.meio_pagamento       THEN 'meio_pagamento' END,
    CASE WHEN v_n.responsavel_user_id  IS DISTINCT FROM v_l.responsavel_user_id  THEN 'responsavel_user_id' END,
    CASE WHEN v_n.cofre_referencia     IS DISTINCT FROM v_l.cofre_referencia     THEN 'cofre_referencia' END,
    CASE WHEN v_n.notas                IS DISTINCT FROM v_l.notas                THEN 'notas' END
  ]::text[], NULL);

  IF cardinality(v_campos) > 0 THEN
    UPDATE public.licenca l
       SET produto = v_n.produto, fabricante = v_n.fabricante, fornecedor_id = v_n.fornecedor_id, revendedor_id = v_n.revendedor_id, modelo = v_n.modelo,
           lugares_contratados = v_n.lugares_contratados, custo_unitario = v_n.custo_unitario, periodicidade = v_n.periodicidade, moeda = v_n.moeda,
           proxima_renovacao = v_n.proxima_renovacao, renovacao_automatica = v_n.renovacao_automatica, meio_pagamento = v_n.meio_pagamento,
           responsavel_user_id = v_n.responsavel_user_id, cofre_referencia = v_n.cofre_referencia, notas = v_n.notas, updated_at = now(), updated_by = v_actor
     WHERE l.id = p_id AND l.organization_id = p_organization_id;
    PERFORM public.patrimonio_evento_licenca(p_organization_id, p_id, 'licenca_alterada', v_actor, v_campos);
  END IF;
  RETURN jsonb_build_object('id', p_id, 'criada', false, 'alterado', cardinality(v_campos) > 0);
END;
$$;

-- Cancela uma licença (ATV73 com lugares abertos): fica no histórico, deixa de renovar sozinha e deixa de contar nos custos mensais do ecrã.
CREATE FUNCTION public.rpc_licenca_cancelar(p_id uuid, p_organization_id uuid, p_data date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_l     public.licenca;
  v_data  date := coalesce(p_data, public.ativos_hoje());
  v_n     integer;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.licencas.edit');
  SELECT * INTO v_l FROM public.licenca l WHERE l.id = p_id AND l.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV66' USING ERRCODE = 'P0001', DETAIL = 'Licença não encontrada.';
  END IF;
  IF v_l.estado <> 'ativa' THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'Esta licença já está cancelada.';
  END IF;
  IF v_data < DATE '2000-01-01' OR v_data > public.ativos_hoje() THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'A data de cancelamento não pode ser futura.';
  END IF;
  SELECT count(*)::integer INTO v_n FROM public.licenca_lugar ll WHERE ll.licenca_id = p_id AND ll.organization_id = p_organization_id AND ll.ate IS NULL;
  IF v_n > 0 THEN
    RAISE EXCEPTION 'ATV73' USING ERRCODE = 'P0001', DETAIL = 'Esta licença ainda tem lugares abertos. Liberte-os antes de a cancelar.';
  END IF;
  UPDATE public.licenca l SET estado = 'cancelada', cancelada_em = v_data, renovacao_automatica = false, updated_at = now(), updated_by = v_actor
   WHERE l.id = p_id AND l.organization_id = p_organization_id;
  PERFORM public.patrimonio_evento_licenca(p_organization_id, p_id, 'licenca_cancelada', v_actor, ARRAY['estado', 'cancelada_em', 'renovacao_automatica']);
  RETURN jsonb_build_object('id', p_id, 'estado', 'cancelada');
END;
$$;

-- Abre um lugar a uma pessoa (por utilizador) ou a um dispositivo (por dispositivo). FOR UPDATE da licença ANTES de contar os lugares; para uma pessoa
-- toma também o trinco de hr_equipamentos (o mesmo da saída HRV14), para a saída não deixar um item por devolver aberto depois da contagem.
-- ATV66 licença, ATV67 licença cancelada ou data inválida, ATV68 sem lugares livres, ATV69 o lugar não serve ao modelo, ATV70 pessoa ou dispositivo
-- inválido (não existe, já saiu, está desativado) ou já com lugar.
CREATE FUNCTION public.rpc_licenca_lugar_atribuir(p_licenca_id uuid, p_organization_id uuid, p_pessoa_id uuid, p_ativo_id uuid, p_desde date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_l     public.licenca;
  v_desde date := coalesce(p_desde, public.ativos_hoje());
  v_id    uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.licencas.edit');
  IF num_nonnulls(p_pessoa_id, p_ativo_id) <> 1 THEN
    RAISE EXCEPTION 'ATV70' USING ERRCODE = 'P0001', DETAIL = 'Indique uma pessoa ou um dispositivo, só um deles.';
  END IF;
  SELECT * INTO v_l FROM public.licenca l WHERE l.id = p_licenca_id AND l.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV66' USING ERRCODE = 'P0001', DETAIL = 'Licença não encontrada.';
  END IF;
  IF v_l.estado <> 'ativa' THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'Esta licença está cancelada.';
  END IF;
  IF v_l.modelo NOT IN ('por_utilizador', 'por_dispositivo')
     OR (v_l.modelo = 'por_utilizador' AND p_pessoa_id IS NULL) OR (v_l.modelo = 'por_dispositivo' AND p_ativo_id IS NULL) THEN
    RAISE EXCEPTION 'ATV69' USING ERRCODE = 'P0001', DETAIL = 'Este modelo de licença não aceita este tipo de lugar.';
  END IF;
  IF v_desde < DATE '2000-01-01' OR v_desde > public.ativos_hoje() THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'desde: a data não pode ser futura.';
  END IF;

  IF p_pessoa_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_pessoa_id::text, 0));
    IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = p_pessoa_id AND p.organization_id = p_organization_id AND p.deleted_at IS NULL
                      AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje())) THEN
      RAISE EXCEPTION 'ATV70' USING ERRCODE = 'P0001', DETAIL = 'A pessoa não existe nesta organização ou já saiu.';
    END IF;
  ELSE
    PERFORM 1 FROM public.ativo a WHERE a.id = p_ativo_id AND a.organization_id = p_organization_id AND a.estado = 'ativo' FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ATV70' USING ERRCODE = 'P0001', DETAIL = 'O dispositivo não existe nesta organização ou está desativado.';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.licenca_lugar ll WHERE ll.licenca_id = p_licenca_id AND ll.organization_id = p_organization_id AND ll.ate IS NULL
                AND (ll.pessoa_id = p_pessoa_id OR ll.ativo_id = p_ativo_id)) THEN
    RAISE EXCEPTION 'ATV70' USING ERRCODE = 'P0001', DETAIL = 'Já tem um lugar desta licença.';
  END IF;
  IF public.patrimonio_licenca_em_uso(p_licenca_id) >= v_l.lugares_contratados THEN
    RAISE EXCEPTION 'ATV68' USING ERRCODE = 'P0001', DETAIL = 'Não há lugares livres nesta licença.';
  END IF;

  INSERT INTO public.licenca_lugar (organization_id, licenca_id, pessoa_id, ativo_id, desde, created_by)
  VALUES (p_organization_id, p_licenca_id, p_pessoa_id, p_ativo_id, v_desde, v_actor)
  RETURNING id INTO v_id;
  PERFORM public.patrimonio_evento_licenca(p_organization_id, p_licenca_id, 'lugar_atribuido', v_actor,
    ARRAY[CASE WHEN p_pessoa_id IS NOT NULL THEN 'pessoa_id' ELSE 'ativo_id' END, 'desde']);
  RETURN jsonb_build_object('id', v_id, 'licenca_id', p_licenca_id);
END;
$$;

-- Fecha um lugar aberto (motivo «libertado») ou passa-o a outra pessoa («reatribuido»: fecha e abre na mesma transação, na mesma data). ATV71: o
-- lugar não existe ou já está fechado, a data está antes do início ou é futura, o motivo não é válido, ou a reatribuição não serve (não é de uma pessoa,
-- não diz a pessoa nova, é a mesma). A pessoa nova segue as regras do atribuir (ATV70).
CREATE FUNCTION public.rpc_licenca_lugar_fechar(p_lugar_id uuid, p_organization_id uuid, p_data date, p_motivo text, p_nova_pessoa_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor  uuid;
  v_lic_id uuid;
  v_l      public.licenca;
  v_ll     public.licenca_lugar;
  v_motivo text := nullif(btrim(p_motivo), '');
  v_data   date := coalesce(p_data, public.ativos_hoje());
  v_novo   uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.licencas.edit');
  SELECT ll.licenca_id INTO v_lic_id FROM public.licenca_lugar ll WHERE ll.id = p_lugar_id AND ll.organization_id = p_organization_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV71' USING ERRCODE = 'P0001', DETAIL = 'O lugar não existe.';
  END IF;
  SELECT * INTO v_l FROM public.licenca l WHERE l.id = v_lic_id AND l.organization_id = p_organization_id FOR UPDATE;
  SELECT * INTO v_ll FROM public.licenca_lugar ll WHERE ll.id = p_lugar_id AND ll.organization_id = p_organization_id FOR UPDATE;
  IF v_ll.ate IS NOT NULL THEN
    RAISE EXCEPTION 'ATV71' USING ERRCODE = 'P0001', DETAIL = 'Este lugar já estava fechado.';
  END IF;
  IF v_motivo IS NULL OR v_motivo NOT IN ('libertado', 'reatribuido') OR v_data < v_ll.desde OR v_data > public.ativos_hoje() THEN
    RAISE EXCEPTION 'ATV71' USING ERRCODE = 'P0001', DETAIL = 'Indique o motivo (libertado ou reatribuído) e uma data que não seja antes do início do lugar nem futura.';
  END IF;

  IF v_motivo = 'libertado' THEN
    IF p_nova_pessoa_id IS NOT NULL THEN
      RAISE EXCEPTION 'ATV71' USING ERRCODE = 'P0001', DETAIL = 'Um lugar libertado não leva uma pessoa nova.';
    END IF;
  ELSE
    IF p_nova_pessoa_id IS NULL OR v_ll.pessoa_id IS NULL OR v_l.modelo <> 'por_utilizador' OR p_nova_pessoa_id = v_ll.pessoa_id THEN
      RAISE EXCEPTION 'ATV71' USING ERRCODE = 'P0001', DETAIL = 'Só se reatribui o lugar de uma pessoa a outra pessoa.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_nova_pessoa_id::text, 0));
    IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = p_nova_pessoa_id AND p.organization_id = p_organization_id AND p.deleted_at IS NULL
                      AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje())) THEN
      RAISE EXCEPTION 'ATV70' USING ERRCODE = 'P0001', DETAIL = 'A pessoa não existe nesta organização ou já saiu.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.licenca_lugar ll WHERE ll.licenca_id = v_lic_id AND ll.organization_id = p_organization_id AND ll.ate IS NULL AND ll.pessoa_id = p_nova_pessoa_id) THEN
      RAISE EXCEPTION 'ATV70' USING ERRCODE = 'P0001', DETAIL = 'A pessoa já tem um lugar desta licença.';
    END IF;
  END IF;

  UPDATE public.licenca_lugar ll SET ate = v_data, fim_motivo = v_motivo WHERE ll.id = p_lugar_id;
  PERFORM public.patrimonio_evento_licenca(p_organization_id, v_lic_id, CASE WHEN v_motivo = 'libertado' THEN 'lugar_libertado' ELSE 'lugar_reatribuido' END, v_actor,
    ARRAY[CASE WHEN v_ll.pessoa_id IS NOT NULL THEN 'pessoa_id' ELSE 'ativo_id' END, 'ate', 'fim_motivo']);
  IF v_motivo = 'reatribuido' THEN
    INSERT INTO public.licenca_lugar (organization_id, licenca_id, pessoa_id, desde, created_by)
    VALUES (p_organization_id, v_lic_id, p_nova_pessoa_id, v_data, v_actor)
    RETURNING id INTO v_novo;
    PERFORM public.patrimonio_evento_licenca(p_organization_id, v_lic_id, 'lugar_atribuido', v_actor, ARRAY['pessoa_id', 'desde']);
  END IF;
  RETURN jsonb_build_object('id', p_lugar_id, 'licenca_id', v_lic_id, 'novo_lugar_id', v_novo);
END;
$$;

-- Substitui a lista das empresas a refaturar (informativa): no máximo 20, só do mesmo grupo (ATV72), sem repetir nem pôr a própria. Exige também
-- ativos.custos.view: a lista que o ecrã mostra a quem não vê custos não traz as percentagens, e gravá-la apagá-las-ia.
CREATE FUNCTION public.rpc_licenca_refaturacao_gravar(p_id uuid, p_organization_id uuid, p_destinos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_max constant integer := 20;
  v_actor uuid;
  v_l     public.licenca;
  v_d     jsonb;
  v_chave text;
  v_t     text;
  v_org   uuid;
  v_pct   numeric;
  v_soma  numeric := 0;
  v_vistos uuid[] := '{}'::uuid[];
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.licencas.edit');
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');
  IF p_destinos IS NULL OR jsonb_typeof(p_destinos) <> 'array' OR jsonb_array_length(p_destinos) > c_max THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'destinos: uma lista com no máximo 20 empresas.';
  END IF;
  SELECT * INTO v_l FROM public.licenca l WHERE l.id = p_id AND l.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV66' USING ERRCODE = 'P0001', DETAIL = 'Licença não encontrada.';
  END IF;
  IF v_l.estado <> 'ativa' THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'Uma licença cancelada já não se altera.';
  END IF;

  DELETE FROM public.licenca_refaturacao r WHERE r.licenca_id = p_id AND r.organization_id = p_organization_id;
  FOR v_d IN SELECT e.d FROM jsonb_array_elements(p_destinos) WITH ORDINALITY AS e(d, n) ORDER BY e.n LOOP
    IF jsonb_typeof(v_d) <> 'object' THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'destinos: cada empresa vem num objeto.';
    END IF;
    FOR v_chave IN SELECT jsonb_object_keys(v_d) LOOP
      IF v_chave NOT IN ('org_destino_id', 'percentagem') THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'destinos: há um campo que não existe.';
      END IF;
    END LOOP;
    v_t := CASE WHEN jsonb_typeof(v_d -> 'org_destino_id') = 'string' THEN btrim(v_d ->> 'org_destino_id') END;
    IF v_t IS NULL OR v_t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'destinos: identificador de empresa inválido.';
    END IF;
    v_org := v_t::uuid;
    IF v_org = p_organization_id OR v_org = ANY (v_vistos) THEN
      RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'destinos: a própria empresa e as repetidas não entram.';
    END IF;
    -- Uma empresa que não existe ou não é do mesmo grupo diz a mesma coisa (não revela que existe).
    IF NOT EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = v_org AND o.deleted_at IS NULL) OR NOT public.patrimonio_mesmo_grupo(p_organization_id, v_org) THEN
      RAISE EXCEPTION 'ATV72' USING ERRCODE = 'P0001', DETAIL = 'Só se refatura a empresas do mesmo grupo.';
    END IF;
    v_pct := NULL;
    IF v_d ? 'percentagem' AND jsonb_typeof(v_d -> 'percentagem') <> 'null' THEN
      IF jsonb_typeof(v_d -> 'percentagem') <> 'number' THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'percentagem: tem de ser um número.';
      END IF;
      v_pct := (v_d ->> 'percentagem')::numeric;
      IF v_pct < 0 OR v_pct > 100 OR v_pct <> round(v_pct, 2) THEN
        RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'percentagem: de 0 a 100, com duas casas decimais.';
      END IF;
      v_soma := v_soma + v_pct;
    END IF;
    v_vistos := v_vistos || v_org;
    INSERT INTO public.licenca_refaturacao (licenca_id, organization_id, org_destino_id, percentagem) VALUES (p_id, p_organization_id, v_org, v_pct);
  END LOOP;
  IF v_soma > 100 THEN
    RAISE EXCEPTION 'ATV67' USING ERRCODE = 'P0001', DETAIL = 'percentagem: a soma das percentagens passa de 100.';
  END IF;
  PERFORM public.patrimonio_evento_licenca(p_organization_id, p_id, 'refaturacao_alterada', v_actor, ARRAY['refaturacao']);
  RETURN jsonb_build_object('id', p_id, 'destinos', coalesce(array_length(v_vistos, 1), 0));
END;
$$;

-- ------------------------------------------------------------------------------------------------ 5. direitos das RPC
REVOKE ALL ON FUNCTION public.rpc_licencas_listar(uuid, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licencas_listar(uuid, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_licencas_opcoes(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licencas_opcoes(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_licenca_ler(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licenca_ler(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_licenca_gravar(uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licenca_gravar(uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_licenca_cancelar(uuid, uuid, date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licenca_cancelar(uuid, uuid, date) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_licenca_lugar_atribuir(uuid, uuid, uuid, uuid, date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licenca_lugar_atribuir(uuid, uuid, uuid, uuid, date) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_licenca_lugar_fechar(uuid, uuid, date, text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licenca_lugar_fechar(uuid, uuid, date, text, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_licenca_refaturacao_gravar(uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_licenca_refaturacao_gravar(uuid, uuid, jsonb) TO authenticated;

COMMENT ON FUNCTION public.rpc_licencas_listar(uuid, boolean) IS
'Lista as licenças de uma empresa com os lugares contratados, em uso e livres (ativos.licencas.view). Custo e moeda só com ativos.custos.view; o nome do fornecedor só com suppliers.view ou ativos.edit. Desde 20270132400000.';
COMMENT ON FUNCTION public.rpc_licencas_opcoes(uuid) IS
'Pessoas, dispositivos, responsáveis e empresas do grupo para o formulário e os diálogos das licenças (ativos.licencas.edit). Desde 20270132400000.';
COMMENT ON FUNCTION public.rpc_licenca_ler(uuid, uuid) IS
'Uma licença com os lugares, as empresas a refaturar e os eventos (ativos.licencas.view). ATV66. Nomes de pessoas só com hr.pessoas.view ou ativos.licencas.edit; percentagens só com ativos.custos.view. Desde 20270132400000.';
COMMENT ON FUNCTION public.rpc_licenca_gravar(uuid, uuid, jsonb) IS
'Cria (p_id nulo) ou altera uma licença com lista fechada de chaves (ativos.licencas.edit; custo_unitario e moeda exigem ativos.custos.view). ATV66, ATV67. Desde 20270132400000.';
COMMENT ON FUNCTION public.rpc_licenca_cancelar(uuid, uuid, date) IS
'Cancela uma licença sem lugares abertos (ativos.licencas.edit). ATV66, ATV67, ATV73. Desde 20270132400000.';
COMMENT ON FUNCTION public.rpc_licenca_lugar_atribuir(uuid, uuid, uuid, uuid, date) IS
'Abre um lugar a uma pessoa ou a um dispositivo (ativos.licencas.edit). ATV66 a ATV70. Desde 20270132400000.';
COMMENT ON FUNCTION public.rpc_licenca_lugar_fechar(uuid, uuid, date, text, uuid) IS
'Liberta ou reatribui um lugar aberto (ativos.licencas.edit). ATV70, ATV71. Desde 20270132400000.';
COMMENT ON FUNCTION public.rpc_licenca_refaturacao_gravar(uuid, uuid, jsonb) IS
'Substitui a lista das empresas do mesmo grupo a quem a licença se refatura (ativos.licencas.edit e ativos.custos.view). ATV66, ATV67, ATV72. Desde 20270132400000.';

-- ------------------------------------------------------------------------------------------------ 6. substituições exactas
-- Cada âncora tem de aparecer UMA só vez no corpo real, senão a migration pára. As âncoras são de uma só linha e o salto de linha das
-- substituições escreve-se <NL> (virado em chr(10) à hora de aplicar), por causa dos fins de linha do ficheiro. CREATE OR REPLACE com o texto
-- de pg_get_functiondef mantém o dono, o SECURITY DEFINER, o search_path vazio e as ACL.

-- 6.1 As licenças de um dispositivo no detalhe do ativo: só com p_lic, e o custo só com p_custos (rpc_ativo_ler só exige ativos.view).
DO $subs_ler_extra$
DECLARE
  v_def   text := pg_get_functiondef('public.patrimonio_ler_extra(public.ativo,boolean,boolean,boolean)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$'pode_ver_fornecedores', q.pode_forn)$a$,
    $a$'pode_ver_fornecedores', q.pode_forn) || CASE WHEN coalesce(p_lic, false) THEN jsonb_build_object('licencas', coalesce((SELECT jsonb_agg(jsonb_build_object('lugar_id', ll.id, 'licenca_id', l.id, 'produto', l.produto, 'modelo', l.modelo, 'desde', ll.desde) || CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('custo_unitario', l.custo_unitario, 'periodicidade', l.periodicidade, 'moeda', l.moeda) ELSE '{}'::jsonb END ORDER BY ll.desde, ll.id) FROM public.licenca_lugar ll JOIN public.licenca l ON l.id = ll.licenca_id AND l.organization_id = ll.organization_id WHERE ll.ativo_id = r.id AND ll.organization_id = r.organization_id AND ll.ate IS NULL), '[]'::jsonb)) ELSE '{}'::jsonb END$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LI20: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em patrimonio_ler_extra (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_ler_extra$;

-- 6.2 O terceiro ramo da saída: o lugar de licença aberto de uma pessoa (codigo nulo, nome = produto, desde = o início do lugar). O HRV14 passa a
-- bloquear até se libertar ou reatribuir. Mesma assinatura e mesmo TABLE.
DO $subs_itens$
DECLARE
  v_def   text := pg_get_functiondef('public.ativos_itens_por_devolver(uuid,uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$AND fa.cancelled_at IS NULL$a$,
    $a$AND fa.cancelled_at IS NULL<NL>  UNION ALL<NL>  SELECT ll.pessoa_id, 'licenca'::text, ll.id, l.id, NULL::text, l.produto, ll.desde<NL>    FROM public.licenca_lugar ll<NL>    JOIN public.licenca l ON l.id = ll.licenca_id AND l.organization_id = ll.organization_id<NL>   WHERE ll.organization_id = p_org<NL>     AND ll.pessoa_id IS NOT NULL<NL>     AND (p_pessoa_id IS NULL OR ll.pessoa_id = p_pessoa_id)<NL>     AND ll.ate IS NULL$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LI21: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em ativos_itens_por_devolver (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_itens$;

-- 6.3 O que cada utilizador vê da saída: as licenças só com ativos.licencas.view, tal como a frota só com fleet.view. Os itens que não pode ver
-- contam sem dados: cada pessoa traz 'ocultos' (a contagem por origem) e a lista de itens só leva os visíveis. Uma pessoa que só tem itens escondidos
-- deixa de desaparecer (o HRV14 conta-os, e quem faz a saída via uma lista vazia e um bloqueio sem saída).
DO $subs_por_devolver$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativos_por_devolver(uuid,uuid,integer)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$v_ve_frota boolean;$a$,
    $a$v_ve_frota boolean;<NL>  v_ve_lic   boolean := coalesce(public.has_anew_permission_in_org(auth.uid(), 'ativos.licencas.view', p_organization_id), false);$a$,
    $a$SELECT i.pessoa_id, i.origem, i.item_id, i.ref_id, i.codigo, i.nome, i.desde$a$,
    $a$SELECT i.pessoa_id, i.origem, i.item_id, i.ref_id, i.codigo, i.nome, i.desde,<NL>           (i.origem <> 'frota' OR v_ve_frota) AND (i.origem <> 'licenca' OR v_ve_lic) AS visivel$a$,
    $a$WHERE i.origem <> 'frota' OR v_ve_frota$a$,
    $a$WHERE i.origem IN ('ativo', 'frota', 'licenca')$a$,
    $a$ORDER BY i.desde, i.codigo) AS itens$a$,
    $a$ORDER BY i.desde, i.codigo) FILTER (WHERE i.visivel) AS itens,<NL>           count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'licenca')::integer AS n_ocultos_licenca,<NL>           count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'frota')::integer AS n_ocultos_frota$a$,
    $a$'itens', pp.itens)$a$,
    $a$'itens', coalesce(pp.itens, '[]'::jsonb),<NL>               'ocultos', jsonb_build_object('licenca', pp.n_ocultos_licenca, 'frota', pp.n_ocultos_frota))$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LI22: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativos_por_devolver (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_por_devolver$;

-- 6.4 Desativar um dispositivo liberta os seus lugares de licença na mesma transação (o lugar nunca fica preso a um dispositivo abatido).
DO $subs_desativar$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativo_desativar(uuid,uuid,date,text,text)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$PERFORM public.ativos_evento(p_organization_id, p_id, 'desativado', v_actor, NULL,$a$,
    $a$PERFORM public.patrimonio_lugares_do_ativo_fechar(p_organization_id, p_id, p_data, v_actor);<NL>  PERFORM public.ativos_evento(p_organization_id, p_id, 'desativado', v_actor, NULL,$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LI23: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativo_desativar (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_desativar$;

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
  v_pai   uuid;
  v_filho uuid;
  v_org   uuid;
BEGIN
  -- LI30 As quatro tabelas: RLS ligada e FORCE, nenhuma política, e nenhum privilégio para anon, authenticated nem service_role.
  FOREACH v_t IN ARRAY ARRAY['public.licenca', 'public.licenca_lugar', 'public.licenca_refaturacao', 'public.patrimonio_eventos'] LOOP
    v_oid := to_regclass(v_t);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'LI30: falta a tabela ' || v_t;
    END IF;
    SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid = v_oid AND c.relrowsecurity AND c.relforcerowsecurity;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LI30: a tabela ' || v_t || ' nao tem RLS ligada e FORCE';
    END IF;
    SELECT count(*) INTO v_n FROM pg_policy p WHERE p.polrelid = v_oid;
    IF v_n <> 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'LI30: a tabela ' || v_t || ' tem politicas: ' || v_n::text;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION USING MESSAGE = 'LI30: a tabela ' || v_t || ' ficou com privilegios para ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  -- A sequência do histórico também não tem direitos.
  FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_sequence_privilege(v_papel, 'public.patrimonio_eventos_id_seq'::regclass, 'USAGE, SELECT, UPDATE') THEN
      RAISE EXCEPTION USING MESSAGE = 'LI30: a sequencia patrimonio_eventos_id_seq ficou com privilegios para ' || v_papel;
    END IF;
  END LOOP;

  -- LI31 Nenhuma coluna guarda um segredo (palavra-passe, chave ou código).
  SELECT count(*) INTO v_n FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name IN ('licenca', 'licenca_lugar', 'licenca_refaturacao', 'patrimonio_eventos')
     AND c.column_name::text ~* '(senha|password|passwd|segredo|secret|token|chave|key|codigo|licenca_chave)';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI31: ha colunas que parecem guardar um segredo: ' || v_n::text;
  END IF;
  -- LI32 O histórico recusa alterar e apagar (gatilhos ligados).
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
     AND ((t.tgrelid = 'public.patrimonio_eventos'::regclass AND t.tgname::text IN ('trg_patrimonio_eventos_sem_alterar', 'trg_patrimonio_eventos_sem_truncate'))
       OR (t.tgrelid = 'public.licenca'::regclass AND t.tgname::text = 'trg_licenca_guarda'));
  IF v_n <> 3 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI32: gatilhos novos: ' || v_n::text || ' de 3';
  END IF;

  -- LI33 As CHECK a recusar o que não serve (tentativas de INSERT que têm de falhar; se uma passar, a migration inteira desfaz-se).
  SELECT o.id INTO v_org FROM public.anew_organizations o ORDER BY o.id LIMIT 1;
  IF v_org IS NOT NULL THEN
    BEGIN
      INSERT INTO public.licenca (organization_id, produto, modelo, lugares_contratados, periodicidade, cofre_referencia)
      VALUES (v_org, 'Teste', 'por_utilizador', 1, 'mensal', 'ABCDE-12345-FGHIJ-67890-KLMNO');
      RAISE EXCEPTION USING MESSAGE = 'LI33: a referencia ao cofre aceitou o formato de uma chave de produto';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.licenca (organization_id, produto, modelo, lugares_contratados, periodicidade, cofre_referencia)
      VALUES (v_org, 'Teste', 'por_utilizador', 1, 'mensal', 'Cofre' || chr(10) || 'IT');
      RAISE EXCEPTION USING MESSAGE = 'LI33: a referencia ao cofre aceitou uma quebra de linha';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.licenca (organization_id, produto, modelo, lugares_contratados, periodicidade) VALUES (v_org, 'Teste', 'por_utilizador', NULL, 'mensal');
      RAISE EXCEPTION USING MESSAGE = 'LI33: um modelo por utilizador aceitou lugares nulos';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.licenca (organization_id, produto, modelo, lugares_contratados, periodicidade) VALUES (v_org, 'Teste', 'conta_empresa', 3, 'mensal');
      RAISE EXCEPTION USING MESSAGE = 'LI33: uma conta da empresa aceitou lugares';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.licenca (organization_id, produto, modelo, periodicidade, renovacao_automatica) VALUES (v_org, 'Teste', 'por_uso', 'por_uso', true);
      RAISE EXCEPTION USING MESSAGE = 'LI33: pagar por uso aceitou renovacao automatica';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END IF;

  -- LI34 As funções internas não se chamam de fora; as oito RPC são SECURITY DEFINER, com search_path vazio, só de authenticated (anon e service_role nunca).
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_eventos_imutavel()', 'public.patrimonio_mesmo_grupo(uuid, uuid)', 'public.patrimonio_licenca_em_uso(uuid)',
                             'public.patrimonio_licenca_json(public.licenca, boolean, boolean, integer)', 'public.patrimonio_licenca_guarda()',
                             'public.patrimonio_evento_licenca(uuid, uuid, text, uuid, text[])', 'public.patrimonio_lugares_do_ativo_fechar(uuid, uuid, date, uuid)'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'LI34: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'LI34: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('rpc_licencas_listar', 'rpc_licencas_opcoes', 'rpc_licenca_ler', 'rpc_licenca_gravar', 'rpc_licenca_cancelar', 'rpc_licenca_lugar_atribuir',
                             'rpc_licenca_lugar_fechar', 'rpc_licenca_refaturacao_gravar')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 8 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI34: as oito RPC tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated (encontradas ' || v_n::text || ' de 8)';
  END IF;
  -- E uma só função de cada nome (nunca duas versões).
  FOREACH v_f IN ARRAY ARRAY['rpc_licencas_listar', 'rpc_licencas_opcoes', 'rpc_licenca_ler', 'rpc_licenca_gravar', 'rpc_licenca_cancelar', 'rpc_licenca_lugar_atribuir',
                             'rpc_licenca_lugar_fechar', 'rpc_licenca_refaturacao_gravar', 'patrimonio_ler_extra', 'ativos_itens_por_devolver', 'rpc_ativos_por_devolver',
                             'rpc_ativo_desativar'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'LI34: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;
  -- As substituições mantiveram os direitos: as quatro funções mexidas continuam sem EXECUTE para anon e service_role (as RPC dão a authenticated).
  FOREACH v_f IN ARRAY ARRAY['public.rpc_ativos_por_devolver(uuid, uuid, integer)', 'public.rpc_ativo_desativar(uuid, uuid, date, text, text)'] LOOP
    IF has_function_privilege('anon', to_regprocedure(v_f), 'EXECUTE') OR has_function_privilege('service_role', to_regprocedure(v_f), 'EXECUTE') THEN
      RAISE EXCEPTION USING MESSAGE = 'LI34: ' || v_f || ' ficou executavel por anon ou service_role';
    END IF;
  END LOOP;
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)', 'public.ativos_itens_por_devolver(uuid, uuid)'] LOOP
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, to_regprocedure(v_f), 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'LI34: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;

  -- LI35 As RPC a correr: sem sessão (auth.uid() nulo) cada uma recusa com 42501 antes de ler o que quer que seja.
  BEGIN PERFORM public.rpc_licencas_listar(gen_random_uuid(), false); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licencas_listar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_licencas_opcoes(gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licencas_opcoes aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_licenca_ler(gen_random_uuid(), gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licenca_ler aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_licenca_gravar(NULL, gen_random_uuid(), '{}'::jsonb); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licenca_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_licenca_cancelar(gen_random_uuid(), gen_random_uuid(), NULL); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licenca_cancelar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_licenca_lugar_atribuir(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), NULL, NULL); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licenca_lugar_atribuir aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_licenca_lugar_fechar(gen_random_uuid(), gen_random_uuid(), NULL, 'libertado', NULL); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licenca_lugar_fechar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_licenca_refaturacao_gravar(gen_random_uuid(), gen_random_uuid(), '[]'::jsonb); RAISE EXCEPTION USING MESSAGE = 'LI35: rpc_licenca_refaturacao_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- LI36 patrimonio_mesmo_grupo a correr (só leitura): uma ligação principal real é do mesmo grupo; duas empresas sem ligação não; nulos nunca.
  SELECT h.parent_org_id, h.child_org_id INTO v_pai, v_filho FROM public.anew_hierarchy h WHERE h.is_primary ORDER BY h.id LIMIT 1;
  IF v_pai IS NOT NULL AND NOT public.patrimonio_mesmo_grupo(v_pai, v_filho) THEN
    RAISE EXCEPTION USING MESSAGE = 'LI36: uma ligacao principal real nao e do mesmo grupo';
  END IF;
  IF public.patrimonio_mesmo_grupo(gen_random_uuid(), gen_random_uuid()) OR public.patrimonio_mesmo_grupo(NULL, v_pai) OR public.patrimonio_mesmo_grupo(v_pai, NULL) THEN
    RAISE EXCEPTION USING MESSAGE = 'LI36: patrimonio_mesmo_grupo aceitou empresas sem ligacao ou nulos';
  END IF;

  -- LI37 patrimonio_ler_extra numa linha que não existe: sem p_lic nunca traz a chave «licencas»; com p_lic traz uma lista vazia e sem custos nunca traz custo.
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('id', gen_random_uuid(), 'organization_id', gen_random_uuid()));
  v_json := public.patrimonio_ler_extra(v_reg, false, false, false);
  IF v_json ? 'licencas' OR NOT (v_json ? 'kit_pecas') THEN
    RAISE EXCEPTION USING MESSAGE = 'LI37: patrimonio_ler_extra sem p_lic: ' || v_json::text;
  END IF;
  v_json := public.patrimonio_ler_extra(v_reg, false, true, false);
  IF NOT (v_json ? 'licencas') OR jsonb_array_length(v_json -> 'licencas') <> 0 OR position('custo_unitario' IN v_json::text) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI37: patrimonio_ler_extra com p_lic: ' || v_json::text;
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'::regprocedure;
  IF position('CASE WHEN coalesce(p_lic, false) THEN' IN v_def) = 0
     OR position('CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object(''custo_unitario''' IN v_def) = 0
     OR position('custo_unitario' IN v_def) < position('p_custos' IN v_def)
     OR position('kit_pecas' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI37: patrimonio_ler_extra nao esconde as licencas e o custo atras de p_lic e p_custos';
  END IF;

  -- LI38 O terceiro ramo, a permissão e os ocultos em rpc_ativos_por_devolver; a libertação dos lugares em rpc_ativo_desativar.
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.ativos_itens_por_devolver(uuid, uuid)'::regprocedure;
  IF position('''licenca''::text' IN v_def) = 0 OR position('public.licenca_lugar ll' IN v_def) = 0 OR position('''frota''::text' IN v_def) = 0 OR position('pessoas_equipamentos' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI38: ativos_itens_por_devolver nao tem os tres ramos';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativos_por_devolver(uuid, uuid, integer)'::regprocedure AND p.prosecdef;
  IF v_def IS NULL OR position('''ativos.licencas.view''' IN v_def) = 0 OR position('FILTER (WHERE i.visivel)' IN v_def) = 0 OR position('''ocultos''' IN v_def) = 0
     OR position('v_ve_frota' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI38: rpc_ativos_por_devolver nao ficou como esperado';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativo_desativar(uuid, uuid, date, text, text)'::regprocedure AND p.prosecdef;
  IF v_def IS NULL OR (length(v_def) - length(replace(v_def, 'patrimonio_lugares_do_ativo_fechar', ''))) / length('patrimonio_lugares_do_ativo_fechar') <> 1
     OR position('patrimonio_lugares_do_ativo_fechar' IN v_def) < position('ATV' || '29' IN v_def) THEN
    RAISE EXCEPTION USING MESSAGE = 'LI38: rpc_ativo_desativar nao liberta os lugares do dispositivo';
  END IF;

  -- LI39 O índice dos lugares abertos existe, é parcial (ate IS NULL) e cobre só licenca_id (é o que a contagem dos lugares em uso da lista usa).
  SELECT count(*) INTO v_n FROM pg_indexes i
   WHERE i.schemaname::text = 'public' AND i.tablename::text = 'licenca_lugar' AND i.indexname::text = 'idx_licenca_lugar_abertos'
     AND i.indexdef::text LIKE '%(licenca_id) WHERE (ate IS NULL)%';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'LI39: falta o indice parcial idx_licenca_lugar_abertos (licenca_id) WHERE ate IS NULL';
  END IF;
END
$conferir$;

COMMIT;
