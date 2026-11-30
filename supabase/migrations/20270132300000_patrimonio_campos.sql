-- 20270132300000: P3 do plano dos Ativos (30/11). Os campos da ficha (marca, modelo, fornecedor, garantia, código antigo, IT e horímetro), o IMEI
-- do telemóvel, o kit de peças de uma ferramenta e os prazos (revisão, inspeção, seguro, calibração).
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a P2
-- (20270132200000, patrimonio_estado_forma); as âncoras abaixo são as dos corpos REAIS (pg_get_functiondef) de rpc_ativo_ler e ativos_validar
-- depois dela. patrimonio_json e patrimonio_detalhes_aplicar são nossas (criadas na P2) e substituem-se inteiras.
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/pages/ativos, src/hooks/ativos, src/translations) !!! ---------------------------
--  A migration entra junto com o código novo, no mesmo envio. Aplicada sozinha nada quebra: as chaves novas de rpc_ativos_listar e rpc_ativo_ler são aditivas, rpc_ativo_criar e rpc_ativo_alterar não mudam
--  (o p_detalhes da P2 passa a aceitar mais chaves). O ecrã antigo não mostra a ficha, o kit nem os prazos. Mas DUAS regras passam a valer já na
--  base, e o ecrã antigo não as conhece: o número de série de um telemóvel tem de ter 15 dígitos (ATV60, zero telemóveis hoje) e um tipo que não
--  admite IT não se escolhe com dados de IT escritos (ATV62). O código novo sem a migration funciona (as chaves ausentes leem-se como vazias),
--  mas o kit, os prazos e as opções de fornecedor só respondem depois dela.
--
-- O QUE FAZ
--  1. ativo ganha onze colunas opcionais: marca, modelo, fornecedor_id (FK para suppliers, ON DELETE RESTRICT), garantia_ate, codigo_antigo
--     (SEM unicidade: só serve a pesquisa), it_nome_pc, it_sistema, it_ram_gb, it_disco_gb (só portátil e eletrónica), horimetro_horas e
--     horimetro_em (só serviço). CHECK: o IMEI de um telemóvel (o número de série) tem 15 dígitos. Cinco índices.
--     suppliers não tem UNIQUE (id, organization_id), por isso uma FK composta não é possível: um gatilho de guarda (patrimonio_fornecedor_guarda)
--     confirma a organização e que o fornecedor não está apagado, quando o fornecedor muda. As RPC confirmam-no também, com ATV61.
--  2. Duas tabelas novas, só pelas RPC: ativo_kit_peca (as peças de uma ferramenta, na ordem da lista) e ativo_prazo (só se acrescenta: gatilho
--     que recusa UPDATE, DELETE e TRUNCATE). RLS ligada e FORCE, nenhuma política, nenhum GRANT: o pg_default_acl dá ALL a anon, authenticated e
--     service_role a toda a tabela nova, por isso o REVOKE é explícito. Sem sequências (os ids são uuid).
--  3. patrimonio_json devolve as chaves da ficha (sem o nome do fornecedor: uma consulta por linha multiplicaria as da lista, até 2000);
--     patrimonio_detalhes_aplicar aceita doze chaves (a modalidade da P2 e as onze novas) e diz ATV60 (texto, número ou data inválidos),
--     ATV61 (fornecedor), ATV62 (campo que não serve ao tipo) e ATV63 (garantia antes da compra). Corre SEMPRE a coerência da garantia, também
--     quando p_dados vem vazio: mudar só a data de compra (rpc_ativo_alterar) não pode deixar a garantia antes dela.
--  4. patrimonio_ler_extra(ativo, custos, licenças, linhas) acrescenta a rpc_ativo_ler o nome do fornecedor, as peças do kit e os prazos. O valor
--     das peças só sai com ativos.custos.view (um ramo CASE WHEN): rpc_ativo_ler só exige ativos.view, e sem isto o valor furava a regra da P1.
--     O nome do fornecedor (e a lista de rpc_patrimonio_opcoes) só sai a quem tem suppliers.view OU ativos.edit: a política de suppliers exige
--     suppliers.view e estas funções correm com os direitos do dono; sem isso, null e lista vazia, e a flag pode_ver_fornecedores diz porquê.
--     p_lic e p_lin ficam reservados: P4 e P5 acrescentam as licenças e as linhas por substituição desta função, sem refazer a assinatura nem
--     tocar mais em rpc_ativo_ler. rpc_ativo_ler muda por substituição única (a âncora é o fim da expressão de retorno).
--  5. ativos_validar (substituição exacta, uma âncora): o IMEI de um telemóvel tem 15 dígitos (ATV60) e um tipo que não admite IT não se escolhe
--     com dados de IT escritos (ATV62). Vale também para o RH, que chama ativos_validar.
--  6. Três RPC: rpc_ativo_kit_pecas_gravar (ativos.edit e ativos.custos.view, só ferramentas, substitui a lista, no máximo 300; ATV64 se uma
--     peça com número de série ou acima do valor de corte da organização não vem ligada a um ativo), rpc_ativo_prazo_registar (ativos.edit;
--     calcula o próximo prazo pela periodicidade se vier vazio; ATV65) e rpc_patrimonio_opcoes (ativos.view: fornecedores ativos, só id e nome,
--     marcas e modelos já usados, e o valor de corte do kit). O valor de corte é anew_organizations.metadata->>'ativos_valor_corte', 100 por omissão.
--  7. Direitos: todas as funções e tabelas novas têm REVOKE explícito para anon, authenticated e service_role (as RPC voltam a authenticated).
-- Não mexe: rpc_ativo_criar e rpc_ativo_alterar (o p_detalhes da P2 já liga a patrimonio_detalhes_aplicar), rpc_ativos_listar (já chama
-- patrimonio_json), cg_*, termos, desativar, reativar, por devolver, as requisições, nem nenhuma tabela de outra equipa (a FK para suppliers
-- só acrescenta uma referência).
--
-- Códigos novos: ATV60 a ATV65 (ATV38 a ATV54 são das requisições; ATV55 a ATV59 da P2).
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_src text;
BEGIN
  -- CP01 As colunas novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_attribute a
   WHERE a.attrelid = 'public.ativo'::regclass AND NOT a.attisdropped
     AND a.attname::text IN ('marca', 'modelo', 'fornecedor_id', 'garantia_ate', 'codigo_antigo', 'it_nome_pc', 'it_sistema', 'it_ram_gb', 'it_disco_gb', 'horimetro_horas', 'horimetro_em');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP01: ativo ja tem colunas desta migration: ' || v_n::text;
  END IF;
  -- CP02 As tabelas novas ainda não existem.
  IF to_regclass('public.ativo_kit_peca') IS NOT NULL OR to_regclass('public.ativo_prazo') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CP02: ja existe ativo_kit_peca ou ativo_prazo';
  END IF;
  -- CP03 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_ler_extra', 'patrimonio_prazo_imutavel', 'patrimonio_fornecedor_guarda', 'patrimonio_dado_texto', 'patrimonio_dado_inteiro',
                             'patrimonio_dado_data', 'patrimonio_valor_corte', 'rpc_ativo_kit_pecas_gravar', 'rpc_ativo_prazo_registar', 'rpc_patrimonio_opcoes');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP03: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- CP04 A P2 está aplicada: a situação existe e as duas funções nossas são as dela.
  SELECT count(*) INTO v_n FROM pg_attribute a WHERE a.attrelid = 'public.ativo'::regclass AND a.attname::text = 'situacao' AND NOT a.attisdropped;
  IF v_n <> 1 OR to_regprocedure('public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)') IS NULL OR to_regprocedure('public.patrimonio_json(public.ativo)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CP04: falta a P2 (situacao, patrimonio_json ou patrimonio_detalhes_aplicar)';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.patrimonio_json(public.ativo)'::regprocedure;
  IF position('''situacao'', r.situacao' IN v_src) = 0 OR position('suppliers' IN v_src) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP04: patrimonio_json nao e a da P2';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)'::regprocedure;
  IF position('c_chaves constant text[] := ARRAY[''modalidade'']' IN v_src) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP04: patrimonio_detalhes_aplicar nao e a da P2 (so a modalidade)';
  END IF;
  -- CP05 rpc_ativo_ler tem v_custos, chama patrimonio_json uma só vez e ainda não chama patrimonio_ler_extra.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.rpc_ativo_ler(uuid, uuid)'::regprocedure;
  IF position('v_custos' IN v_src) = 0 OR position('patrimonio_ler_extra' IN v_src) > 0
     OR (length(v_src) - length(replace(v_src, '|| public.patrimonio_json(v_a);', ''))) / length('|| public.patrimonio_json(v_a);') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP05: rpc_ativo_ler nao esta como a P2 a deixou';
  END IF;
  -- CP06 ativos_validar tem a âncora da localização uma só vez.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p
   WHERE p.oid = 'public.ativos_validar(uuid,uuid,text,text,text,uuid,date,numeric,numeric,integer,numeric,text,text,uuid,text,text,text,uuid,text,numeric,date,date)'::regprocedure;
  IF (length(v_src) - length(replace(v_src, 'v.localizacao := nullif(btrim(p_localizacao), '''');', ''))) / length('v.localizacao := nullif(btrim(p_localizacao), '''');') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP06: a ancora da localizacao nao aparece uma so vez em ativos_validar';
  END IF;
  -- CP07 Nenhum telemóvel tem número de série fora do formato do IMEI (a CHECK nova falharia a meio).
  SELECT count(*) INTO v_n FROM public.ativo a
   WHERE a.grupo = 'pessoa' AND a.tipo = 'telemovel' AND a.num_serie IS NOT NULL AND a.num_serie !~ '^[0-9]{15}$';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP07: ha telemoveis com numero de serie que nao e um IMEI de 15 digitos: ' || v_n::text;
  END IF;
  -- CP08 A constraint dos campos de ativo_eventos já traz os campos novos (a P2 alargou-a para não a refazer outra vez).
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname::text = 'ativo_eventos_campos'
     AND position('''horimetro_em''::text' IN pg_get_constraintdef(k.oid)::text) > 0 AND position('''fornecedor_id''::text' IN pg_get_constraintdef(k.oid)::text) > 0;
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP08: ativo_eventos_campos nao traz os campos da P3';
  END IF;
  -- CP09 As permissões das licenças e das linhas (P1) existem: patrimonio_ler_extra já as recebe.
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code IN ('ativos.licencas.view', 'ativos.linhas.view', 'ativos.custos.view');
  IF v_n <> 3 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP09: faltam permissoes da P1: ' || v_n::text || ' de 3';
  END IF;
  -- CP10 suppliers e anew_users existem com a chave que as FK usam.
  IF to_regclass('public.suppliers') IS NULL OR to_regclass('public.anew_users') IS NULL OR to_regclass('public.anew_organizations') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CP10: faltam suppliers, anew_users ou anew_organizations';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. as colunas e as regras de ativo
ALTER TABLE public.ativo
  ADD COLUMN marca text,
  ADD COLUMN modelo text,
  ADD COLUMN fornecedor_id uuid,
  ADD COLUMN garantia_ate date,
  ADD COLUMN codigo_antigo text,
  ADD COLUMN it_nome_pc text,
  ADD COLUMN it_sistema text,
  ADD COLUMN it_ram_gb smallint,
  ADD COLUMN it_disco_gb integer,
  ADD COLUMN horimetro_horas numeric(10,1),
  ADD COLUMN horimetro_em date;

ALTER TABLE public.ativo ADD CONSTRAINT ativo_marca CHECK (marca IS NULL OR (marca = btrim(marca) AND length(marca) BETWEEN 1 AND 60 AND marca !~ '[[:cntrl:]]'));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_modelo CHECK (modelo IS NULL OR (modelo = btrim(modelo) AND length(modelo) BETWEEN 1 AND 80 AND modelo !~ '[[:cntrl:]]'));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_codigo_antigo CHECK (codigo_antigo IS NULL OR (codigo_antigo = btrim(codigo_antigo) AND length(codigo_antigo) BETWEEN 1 AND 60 AND codigo_antigo !~ '[[:cntrl:]]'));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_it_sistema CHECK (it_sistema IS NULL OR (it_sistema = btrim(it_sistema) AND length(it_sistema) BETWEEN 1 AND 60 AND it_sistema !~ '[[:cntrl:]]'));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_it_nome_pc CHECK (it_nome_pc IS NULL OR (length(it_nome_pc) BETWEEN 1 AND 63 AND it_nome_pc ~ '^[A-Za-z0-9-]+$'));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_it_ram_gb CHECK (it_ram_gb IS NULL OR it_ram_gb BETWEEN 1 AND 4096);
ALTER TABLE public.ativo ADD CONSTRAINT ativo_it_disco_gb CHECK (it_disco_gb IS NULL OR it_disco_gb BETWEEN 1 AND 1000000);
ALTER TABLE public.ativo ADD CONSTRAINT ativo_horimetro_horas CHECK (horimetro_horas IS NULL OR horimetro_horas >= 0);
ALTER TABLE public.ativo ADD CONSTRAINT ativo_horimetro_par CHECK ((horimetro_horas IS NULL) = (horimetro_em IS NULL));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_horimetro_em CHECK (horimetro_em IS NULL OR (horimetro_em >= '2000-01-01' AND horimetro_em <= '2100-01-01'));
-- A garantia não se compara com a compra numa CHECK: seria um erro em bruto no RH e no catálogo, que também mexem na data. Quem decide é o ATV63
-- de patrimonio_detalhes_aplicar, que corre sempre em rpc_ativo_criar e rpc_ativo_alterar.
ALTER TABLE public.ativo ADD CONSTRAINT ativo_garantia_ate CHECK (garantia_ate IS NULL OR (garantia_ate >= '2000-01-01' AND garantia_ate <= '2100-01-01'));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_it_so_it CHECK ((it_nome_pc IS NULL AND it_sistema IS NULL AND it_ram_gb IS NULL AND it_disco_gb IS NULL)
  OR (grupo = 'pessoa' AND tipo = 'portatil') OR (grupo = 'estrutura' AND tipo = 'eletronica'));
ALTER TABLE public.ativo ADD CONSTRAINT ativo_horimetro_so_servico CHECK ((horimetro_horas IS NULL AND horimetro_em IS NULL) OR grupo = 'servico');
ALTER TABLE public.ativo ADD CONSTRAINT ativo_imei_telemovel CHECK (grupo IS DISTINCT FROM 'pessoa' OR tipo IS DISTINCT FROM 'telemovel' OR num_serie IS NULL OR num_serie ~ '^[0-9]{15}$');
ALTER TABLE public.ativo ADD CONSTRAINT ativo_fornecedor_fkey FOREIGN KEY (fornecedor_id) REFERENCES public.suppliers(id) ON DELETE RESTRICT;

CREATE INDEX idx_ativo_org_marca ON public.ativo (organization_id, lower(marca)) WHERE marca IS NOT NULL;
CREATE INDEX idx_ativo_org_modelo ON public.ativo (organization_id, lower(modelo)) WHERE modelo IS NOT NULL;
CREATE INDEX idx_ativo_org_codigo_antigo ON public.ativo (organization_id, lower(codigo_antigo)) WHERE codigo_antigo IS NOT NULL;
CREATE INDEX idx_ativo_org_garantia ON public.ativo (organization_id, garantia_ate) WHERE garantia_ate IS NOT NULL AND estado = 'ativo';
CREATE INDEX idx_ativo_fornecedor ON public.ativo (fornecedor_id) WHERE fornecedor_id IS NOT NULL;

COMMENT ON COLUMN public.ativo.marca IS 'Marca do equipamento (1 a 60). Só para consulta e pesquisa. Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.modelo IS 'Modelo comercial do equipamento (1 a 80), à parte do equipamento do catálogo das máquinas de serviço. Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.fornecedor_id IS 'Fornecedor a quem se comprou ou alugou (suppliers, da mesma organização: gatilho de guarda e ATV61). Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.garantia_ate IS 'Fim da garantia; nunca antes da compra ou do início do aluguer (ATV63, na função e não numa CHECK). Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.codigo_antigo IS 'Código que o ativo tinha antes de entrar na Olyvia. NÃO é único: só serve a pesquisa. Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.it_nome_pc IS 'Nome do computador na rede (1 a 63, letras, dígitos e hífen). Só portáteis (pessoa) e eletrónica (estrutura). Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.it_sistema IS 'Sistema operativo (1 a 60). Só portáteis (pessoa) e eletrónica (estrutura). Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.it_ram_gb IS 'Memória RAM em GB (1 a 4096). Só portáteis (pessoa) e eletrónica (estrutura). Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.it_disco_gb IS 'Disco em GB (1 a 1000000). Só portáteis (pessoa) e eletrónica (estrutura). Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.horimetro_horas IS 'Horímetro manual da máquina de serviço, com uma casa decimal. A leitura das requisições é outra e não a altera. Desde 20270132300000.';
COMMENT ON COLUMN public.ativo.horimetro_em IS 'Data da leitura do horímetro manual (sempre junto com horimetro_horas). Desde 20270132300000.';

-- ------------------------------------------------------------------------------------------------ 2. as tabelas novas
CREATE TABLE public.ativo_kit_peca (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  ativo_id        uuid NOT NULL,
  posicao         integer NOT NULL,
  descricao       text NOT NULL,
  quantidade      integer NOT NULL DEFAULT 1,
  valor           numeric(12,2),
  peca_ativo_id   uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  CONSTRAINT ativo_kit_peca_ativo_fkey FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT ativo_kit_peca_peca_fkey FOREIGN KEY (peca_ativo_id, organization_id) REFERENCES public.ativo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT ativo_kit_peca_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT ativo_kit_peca_posicao CHECK (posicao BETWEEN 1 AND 300),
  CONSTRAINT ativo_kit_peca_descricao CHECK (descricao = btrim(descricao) AND length(descricao) BETWEEN 1 AND 120 AND descricao !~ '[[:cntrl:]]'),
  CONSTRAINT ativo_kit_peca_quantidade CHECK (quantidade >= 1 AND quantidade <= 100000),
  CONSTRAINT ativo_kit_peca_valor CHECK (valor IS NULL OR (valor >= 0 AND valor <= 9999999999.99)),
  CONSTRAINT ativo_kit_peca_nao_ela_propria CHECK (peca_ativo_id IS NULL OR peca_ativo_id <> ativo_id)
);
-- Um ativo só está num kit (senão contava-se duas vezes), e a ordem da lista é única por kit.
CREATE UNIQUE INDEX ativo_kit_peca_peca_key ON public.ativo_kit_peca (organization_id, peca_ativo_id) WHERE peca_ativo_id IS NOT NULL;
CREATE UNIQUE INDEX ativo_kit_peca_posicao_key ON public.ativo_kit_peca (ativo_id, posicao);
CREATE INDEX idx_ativo_kit_peca_created_by ON public.ativo_kit_peca (created_by) WHERE created_by IS NOT NULL;

CREATE TABLE public.ativo_prazo (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL,
  ativo_id            uuid NOT NULL,
  tipo                text NOT NULL,
  feito_em            date,
  proximo_em          date,
  periodicidade_meses smallint,
  horimetro           numeric(10,1),
  fornecedor_id       uuid,
  nota                text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid,
  CONSTRAINT ativo_prazo_ativo_fkey FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT ativo_prazo_fornecedor_fkey FOREIGN KEY (fornecedor_id) REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  CONSTRAINT ativo_prazo_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT ativo_prazo_tipo CHECK (tipo IN ('revisao', 'inspecao', 'seguro', 'calibracao')),
  CONSTRAINT ativo_prazo_datas CHECK ((feito_em IS NOT NULL OR proximo_em IS NOT NULL)
    AND (feito_em IS NULL OR (feito_em >= '2000-01-01' AND feito_em <= '2100-01-01'))
    AND (proximo_em IS NULL OR (proximo_em >= '2000-01-01' AND proximo_em <= '2100-01-01'))
    AND (feito_em IS NULL OR proximo_em IS NULL OR proximo_em >= feito_em)),
  CONSTRAINT ativo_prazo_periodicidade CHECK (periodicidade_meses IS NULL OR periodicidade_meses BETWEEN 1 AND 120),
  CONSTRAINT ativo_prazo_horimetro CHECK (horimetro IS NULL OR horimetro >= 0),
  CONSTRAINT ativo_prazo_nota CHECK (nota IS NULL OR (nota = btrim(nota) AND length(nota) BETWEEN 1 AND 500 AND nota !~ '[[:cntrl:]]'))
);
CREATE INDEX idx_ativo_prazo_ativo ON public.ativo_prazo (organization_id, ativo_id, tipo, feito_em DESC);
CREATE INDEX idx_ativo_prazo_proximo ON public.ativo_prazo (organization_id, proximo_em);
CREATE INDEX idx_ativo_prazo_fornecedor ON public.ativo_prazo (fornecedor_id) WHERE fornecedor_id IS NOT NULL;
CREATE INDEX idx_ativo_prazo_created_by ON public.ativo_prazo (created_by) WHERE created_by IS NOT NULL;

ALTER TABLE public.ativo_kit_peca ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_kit_peca FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_prazo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_prazo FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ativo_kit_peca FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.ativo_prazo FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.ativo_kit_peca IS 'As peças de um kit de ferramentas (ativo pessoa do tipo ferramentas), na ordem da lista. Só se escreve por rpc_ativo_kit_pecas_gravar, que substitui a lista inteira. Uma peça com número de série ou acima do valor de corte da organização é um ativo (peca_ativo_id). RLS FORCE, sem políticas e sem grants. Desde 20270132300000.';
COMMENT ON TABLE public.ativo_prazo IS 'Revisões, inspeções, seguros e calibrações de um ativo: um histórico em que só se acrescenta (gatilho recusa UPDATE, DELETE e TRUNCATE). Só se escreve por rpc_ativo_prazo_registar. RLS FORCE, sem políticas e sem grants. Desde 20270132300000.';

-- ------------------------------------------------------------------------------------------------ 3. as funções internas e os gatilhos
-- Os prazos só se acrescentam (como ativo_eventos).
CREATE FUNCTION public.patrimonio_prazo_imutavel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'ativo_prazo: registo só de acrescentar' USING ERRCODE = '42501';
END
$$;

-- O fornecedor é da mesma organização e não está apagado (suppliers não tem UNIQUE (id, organization_id), por isso não há FK composta). SECURITY
-- DEFINER: lê suppliers com os direitos do dono. Só quando o fornecedor muda, para um fornecedor entretanto apagado no Compras não bloquear as
-- outras edições do ativo.
CREATE FUNCTION public.patrimonio_fornecedor_guarda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.fornecedor_id IS NOT DISTINCT FROM OLD.fornecedor_id THEN
      RETURN NEW;
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = NEW.fornecedor_id AND s.organization_id = NEW.organization_id AND s.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'ATV61' USING ERRCODE = 'P0001', DETAIL = 'O fornecedor não existe nesta organização ou foi apagado.';
  END IF;
  RETURN NEW;
END
$$;

-- O valor de corte do kit: o das peças que passam a ser ativos próprios. anew_organizations.metadata->>'ativos_valor_corte', 100 por omissão (um
-- texto que não é um número também vale 100).
CREATE FUNCTION public.patrimonio_valor_corte(p_org uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce((SELECT CASE WHEN o.metadata ->> 'ativos_valor_corte' ~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' THEN (o.metadata ->> 'ativos_valor_corte')::numeric END
                     FROM public.anew_organizations o WHERE o.id = p_org), 100)
$$;

-- Os leitores de chaves de p_detalhes: cada um valida o tipo JSON do valor e diz ATV60 com o NOME DA CHAVE no DETAIL (o ecrã põe o erro no campo
-- certo por ele). null (ou texto vazio) apaga o campo.
CREATE FUNCTION public.patrimonio_dado_texto(p_dados jsonb, p_chave text, p_max integer)
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v text;
BEGIN
  IF jsonb_typeof(p_dados -> p_chave) NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = p_chave || ': tem de ser texto.';
  END IF;
  v := nullif(btrim(p_dados ->> p_chave), '');
  IF v IS NOT NULL AND (length(v) > p_max OR v ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = p_chave || ': no máximo ' || p_max::text || ' caracteres, sem caracteres de controlo.';
  END IF;
  RETURN v;
END
$$;

CREATE FUNCTION public.patrimonio_dado_inteiro(p_dados jsonb, p_chave text, p_min integer, p_max integer)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v numeric;
BEGIN
  IF jsonb_typeof(p_dados -> p_chave) = 'null' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_dados -> p_chave) <> 'number' THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = p_chave || ': tem de ser um número inteiro.';
  END IF;
  v := (p_dados ->> p_chave)::numeric;
  IF v <> trunc(v) OR v < p_min OR v > p_max THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = p_chave || ': inteiro entre ' || p_min::text || ' e ' || p_max::text || '.';
  END IF;
  RETURN v::integer;
END
$$;

CREATE FUNCTION public.patrimonio_dado_data(p_dados jsonb, p_chave text, p_min date, p_max date)
RETURNS date
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v date;
BEGIN
  IF jsonb_typeof(p_dados -> p_chave) = 'null' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_dados -> p_chave) <> 'string' OR (p_dados ->> p_chave) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = p_chave || ': data AAAA-MM-DD.';
  END IF;
  BEGIN
    v := (p_dados ->> p_chave)::date;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = p_chave || ': a data não existe.';
  END;
  IF v < p_min OR v > p_max THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = p_chave || ': fora do intervalo permitido.';
  END IF;
  RETURN v;
END
$$;

-- As chaves da ficha, sem o nome do fornecedor (esse vem só de rpc_ativo_ler, uma vez). Sem custos: pode ir a quem só tem ativos.view.
CREATE OR REPLACE FUNCTION public.patrimonio_json(r public.ativo)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'situacao', r.situacao,
    'modalidade', coalesce(r.modalidade, CASE WHEN r.forma_aquisicao = 'alugado' THEN 'renting' ELSE 'compra' END),
    'marca', r.marca,
    'modelo', r.modelo,
    'fornecedor_id', r.fornecedor_id,
    'garantia_ate', r.garantia_ate,
    'codigo_antigo', r.codigo_antigo,
    'it_nome_pc', r.it_nome_pc,
    'it_sistema', r.it_sistema,
    'it_ram_gb', r.it_ram_gb,
    'it_disco_gb', r.it_disco_gb,
    'horimetro_horas', r.horimetro_horas,
    'horimetro_em', r.horimetro_em)
$$;

-- Os campos que se gravam por p_detalhes: lista FECHADA de chaves (a modalidade da P2 e as onze da ficha). Só se aplicam as chaves que vêm; null
-- (ou texto vazio) apaga. Devolve os campos que MUDARAM (quem chama regista um só evento, com todos); ao criar não devolve nenhum (o evento «criado»
-- já diz tudo). A coerência da garantia corre sempre, também com p_dados vazio (rpc_ativo_alterar pode ter mudado só a data de compra).
-- Erros: ATV57 chave desconhecida, ATV55 e ATV56 da modalidade (P2), ATV60 texto, número ou data inválidos (o DETAIL diz a chave), ATV61 fornecedor
-- que não é desta organização ou está apagado, ATV62 campo que não serve ao tipo, ATV63 garantia antes da compra ou do início do aluguer.
CREATE OR REPLACE FUNCTION public.patrimonio_detalhes_aplicar(p_org uuid, p_id uuid, p_actor uuid, p_dados jsonb, p_novo boolean)
RETURNS text[]
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  c_chaves constant text[] := ARRAY['modalidade', 'marca', 'modelo', 'fornecedor_id', 'garantia_ate', 'codigo_antigo', 'it_nome_pc', 'it_sistema',
                                    'it_ram_gb', 'it_disco_gb', 'horimetro_horas', 'horimetro_em'];
  v_a      public.ativo;
  v_n      public.ativo;
  v_chave  text;
  v_t      text;
  v_x      numeric;
  v_base   date;
  v_hoje   date := public.ativos_hoje();
  v_campos text[] := '{}'::text[];
BEGIN
  SELECT * INTO v_a FROM public.ativo a WHERE a.id = p_id AND a.organization_id = p_org;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  v_n := v_a;

  IF p_dados IS NOT NULL AND jsonb_typeof(p_dados) <> 'null' THEN
    IF jsonb_typeof(p_dados) <> 'object' THEN
      RAISE EXCEPTION 'ATV57' USING ERRCODE = 'P0001', DETAIL = 'Os detalhes do ativo vêm num objeto.';
    END IF;
    FOR v_chave IN SELECT jsonb_object_keys(p_dados) LOOP
      IF NOT (v_chave = ANY (c_chaves)) THEN
        RAISE EXCEPTION 'ATV57' USING ERRCODE = 'P0001', DETAIL = 'Há um detalhe do ativo que não existe.';
      END IF;
    END LOOP;

    IF p_dados ? 'modalidade' THEN
      IF jsonb_typeof(p_dados -> 'modalidade') NOT IN ('string', 'null') THEN
        RAISE EXCEPTION 'ATV55' USING ERRCODE = 'P0001', DETAIL = 'A modalidade não é válida.';
      END IF;
      v_t := nullif(btrim(p_dados ->> 'modalidade'), '');
      IF v_t IS NOT NULL AND NOT ((v_a.forma_aquisicao = 'comprado' AND v_t IN ('compra', 'permuta', 'oferta'))
                                   OR (v_a.forma_aquisicao = 'alugado' AND v_t IN ('renting', 'leasing', 'comodato'))) THEN
        RAISE EXCEPTION 'ATV55' USING ERRCODE = 'P0001', DETAIL = 'Esta modalidade não serve para a forma de aquisição do ativo.';
      END IF;
      IF v_t = 'comodato' AND v_a.renda_mensal IS DISTINCT FROM 0 THEN
        RAISE EXCEPTION 'ATV56' USING ERRCODE = 'P0001', DETAIL = 'Um comodato tem sempre renda zero.';
      END IF;
      v_n.modalidade := v_t;
    END IF;

    IF p_dados ? 'marca' THEN v_n.marca := public.patrimonio_dado_texto(p_dados, 'marca', 60); END IF;
    IF p_dados ? 'modelo' THEN v_n.modelo := public.patrimonio_dado_texto(p_dados, 'modelo', 80); END IF;
    IF p_dados ? 'codigo_antigo' THEN v_n.codigo_antigo := public.patrimonio_dado_texto(p_dados, 'codigo_antigo', 60); END IF;
    IF p_dados ? 'it_sistema' THEN v_n.it_sistema := public.patrimonio_dado_texto(p_dados, 'it_sistema', 60); END IF;
    IF p_dados ? 'it_nome_pc' THEN
      v_n.it_nome_pc := public.patrimonio_dado_texto(p_dados, 'it_nome_pc', 63);
      IF v_n.it_nome_pc IS NOT NULL AND v_n.it_nome_pc !~ '^[A-Za-z0-9-]+$' THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'it_nome_pc: só letras, dígitos e hífen.';
      END IF;
    END IF;
    IF p_dados ? 'it_ram_gb' THEN v_n.it_ram_gb := public.patrimonio_dado_inteiro(p_dados, 'it_ram_gb', 1, 4096); END IF;
    IF p_dados ? 'it_disco_gb' THEN v_n.it_disco_gb := public.patrimonio_dado_inteiro(p_dados, 'it_disco_gb', 1, 1000000); END IF;
    IF p_dados ? 'garantia_ate' THEN v_n.garantia_ate := public.patrimonio_dado_data(p_dados, 'garantia_ate', DATE '2000-01-01', DATE '2100-01-01'); END IF;

    IF p_dados ? 'fornecedor_id' THEN
      IF jsonb_typeof(p_dados -> 'fornecedor_id') NOT IN ('string', 'null') THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'fornecedor_id: tem de ser um identificador.';
      END IF;
      v_t := nullif(btrim(p_dados ->> 'fornecedor_id'), '');
      IF v_t IS NULL THEN
        v_n.fornecedor_id := NULL;
      ELSE
        IF v_t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'fornecedor_id: identificador inválido.';
        END IF;
        v_n.fornecedor_id := v_t::uuid;
        IF v_n.fornecedor_id IS DISTINCT FROM v_a.fornecedor_id
           AND NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = v_n.fornecedor_id AND s.organization_id = p_org AND s.deleted_at IS NULL) THEN
          RAISE EXCEPTION 'ATV61' USING ERRCODE = 'P0001', DETAIL = 'O fornecedor não existe nesta organização ou foi apagado.';
        END IF;
      END IF;
    END IF;

    -- O horímetro manual: as horas e a data da leitura andam juntas. Sem data escrita, uma leitura nova leva a de hoje.
    IF p_dados ? 'horimetro_horas' THEN
      IF jsonb_typeof(p_dados -> 'horimetro_horas') = 'null' THEN
        v_n.horimetro_horas := NULL;
      ELSIF jsonb_typeof(p_dados -> 'horimetro_horas') <> 'number' THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'horimetro_horas: tem de ser um número.';
      ELSE
        v_x := (p_dados ->> 'horimetro_horas')::numeric;
        IF v_x < 0 OR v_x > 999999999.9 OR v_x <> round(v_x, 1) THEN
          RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'horimetro_horas: não negativo, com uma casa decimal.';
        END IF;
        v_n.horimetro_horas := v_x;
      END IF;
    END IF;
    IF p_dados ? 'horimetro_em' THEN
      v_n.horimetro_em := public.patrimonio_dado_data(p_dados, 'horimetro_em', DATE '2000-01-01', v_hoje);
    ELSIF p_dados ? 'horimetro_horas' AND v_n.horimetro_horas IS NOT NULL THEN
      v_n.horimetro_em := v_hoje;
    END IF;
    IF v_n.horimetro_horas IS NULL THEN
      IF p_dados ? 'horimetro_em' AND v_n.horimetro_em IS NOT NULL AND v_a.horimetro_horas IS NULL THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'horimetro_em: sem horas não há data da leitura.';
      END IF;
      v_n.horimetro_em := NULL;
    ELSIF v_n.horimetro_em IS NULL THEN
      -- Horas sem data (só acontece com {"horimetro_em": null} e as horas mantidas): dizê-lo aqui, em vez de deixar a CHECK ativo_horimetro_par rebentar em bruto (23514).
      RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'horimetro_em: obrigatória com horas.';
    END IF;

    -- Os campos que não servem ao tipo: IT só em portátil (pessoa) e eletrónica (estrutura); horímetro só em serviço.
    IF (v_n.it_nome_pc IS NOT NULL OR v_n.it_sistema IS NOT NULL OR v_n.it_ram_gb IS NOT NULL OR v_n.it_disco_gb IS NOT NULL)
       AND NOT ((v_n.grupo = 'pessoa' AND v_n.tipo = 'portatil') OR (v_n.grupo = 'estrutura' AND v_n.tipo = 'eletronica')) THEN
      RAISE EXCEPTION 'ATV62' USING ERRCODE = 'P0001', DETAIL = 'Os dados de IT só servem a portáteis e a equipamento eletrónico.';
    END IF;
    IF v_n.horimetro_horas IS NOT NULL AND v_n.grupo <> 'servico' THEN
      RAISE EXCEPTION 'ATV62' USING ERRCODE = 'P0001', DETAIL = 'O horímetro só serve a máquinas de serviço.';
    END IF;
  END IF;

  -- A garantia nunca antes da compra ou do início do aluguer: corre sempre (a data de compra pode ter mudado sem p_dados).
  v_base := coalesce(v_n.data_compra, v_n.inicio_aluguer);
  IF v_n.garantia_ate IS NOT NULL AND v_base IS NOT NULL AND v_n.garantia_ate < v_base THEN
    RAISE EXCEPTION 'ATV63' USING ERRCODE = 'P0001', DETAIL = 'A garantia não pode terminar antes da compra ou do início do aluguer.';
  END IF;

  v_campos := array_remove(ARRAY[
    CASE WHEN v_n.modalidade      IS DISTINCT FROM v_a.modalidade      THEN 'modalidade' END,
    CASE WHEN v_n.marca           IS DISTINCT FROM v_a.marca           THEN 'marca' END,
    CASE WHEN v_n.modelo          IS DISTINCT FROM v_a.modelo          THEN 'modelo' END,
    CASE WHEN v_n.fornecedor_id   IS DISTINCT FROM v_a.fornecedor_id   THEN 'fornecedor_id' END,
    CASE WHEN v_n.garantia_ate    IS DISTINCT FROM v_a.garantia_ate    THEN 'garantia_ate' END,
    CASE WHEN v_n.codigo_antigo   IS DISTINCT FROM v_a.codigo_antigo   THEN 'codigo_antigo' END,
    CASE WHEN v_n.it_nome_pc      IS DISTINCT FROM v_a.it_nome_pc      THEN 'it_nome_pc' END,
    CASE WHEN v_n.it_sistema      IS DISTINCT FROM v_a.it_sistema      THEN 'it_sistema' END,
    CASE WHEN v_n.it_ram_gb       IS DISTINCT FROM v_a.it_ram_gb       THEN 'it_ram_gb' END,
    CASE WHEN v_n.it_disco_gb     IS DISTINCT FROM v_a.it_disco_gb     THEN 'it_disco_gb' END,
    CASE WHEN v_n.horimetro_horas IS DISTINCT FROM v_a.horimetro_horas THEN 'horimetro_horas' END,
    CASE WHEN v_n.horimetro_em    IS DISTINCT FROM v_a.horimetro_em    THEN 'horimetro_em' END
  ]::text[], NULL);

  IF cardinality(v_campos) > 0 THEN
    UPDATE public.ativo a
       SET modalidade = v_n.modalidade, marca = v_n.marca, modelo = v_n.modelo, fornecedor_id = v_n.fornecedor_id, garantia_ate = v_n.garantia_ate,
           codigo_antigo = v_n.codigo_antigo, it_nome_pc = v_n.it_nome_pc, it_sistema = v_n.it_sistema, it_ram_gb = v_n.it_ram_gb,
           it_disco_gb = v_n.it_disco_gb, horimetro_horas = v_n.horimetro_horas, horimetro_em = v_n.horimetro_em, updated_by = p_actor
     WHERE a.id = p_id AND a.organization_id = p_org;
  END IF;
  IF coalesce(p_novo, false) THEN
    RETURN '{}'::text[];
  END IF;
  RETURN v_campos;
END
$$;

-- O que rpc_ativo_ler junta: o nome do fornecedor, as peças do kit e os prazos. O VALOR das peças só sai com custos (p_custos), num ramo CASE WHEN:
-- rpc_ativo_ler só exige ativos.view. p_lic e p_lin ficam reservados para as licenças e as linhas (P4 e P5), que só acrescentam o seu ramo aqui.
CREATE FUNCTION public.patrimonio_ler_extra(r public.ativo, p_custos boolean, p_lic boolean, p_lin boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    -- O nome do fornecedor só sai a quem pode ver fornecedores (a política de suppliers exige suppliers.view) ou a quem edita ativos (para escolher um):
    -- esta função corre com os direitos do dono e não pode dá-lo a quem só tem ativos.view. Sem isso, null (e pode_ver_fornecedores falso).
    'fornecedor_nome', CASE WHEN q.pode_forn THEN (SELECT s.name FROM public.suppliers s WHERE s.id = r.fornecedor_id AND s.organization_id = r.organization_id) END,
    'fornecedor_apagado', CASE WHEN q.pode_forn THEN (SELECT s.deleted_at IS NOT NULL FROM public.suppliers s WHERE s.id = r.fornecedor_id AND s.organization_id = r.organization_id) END,
    'kit_pecas', coalesce((
      SELECT jsonb_agg(
               jsonb_build_object('id', k.id, 'descricao', k.descricao, 'quantidade', k.quantidade, 'peca_ativo_id', k.peca_ativo_id,
                                  'peca_nome', pa.nome, 'peca_codigo', pa.codigo)
               || CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('valor', k.valor) ELSE '{}'::jsonb END
               ORDER BY k.posicao)
        FROM public.ativo_kit_peca k
        LEFT JOIN public.ativo pa ON pa.id = k.peca_ativo_id AND pa.organization_id = k.organization_id
       WHERE k.ativo_id = r.id AND k.organization_id = r.organization_id), '[]'::jsonb),
    'prazos_ultimos', coalesce((
      SELECT jsonb_object_agg(u.tipo, u.j)
        FROM (SELECT DISTINCT ON (z.tipo) z.tipo,
                     jsonb_build_object('id', z.id, 'tipo', z.tipo, 'feito_em', z.feito_em, 'proximo_em', z.proximo_em, 'periodicidade_meses', z.periodicidade_meses,
                                        'horimetro', z.horimetro, 'fornecedor_id', z.fornecedor_id, 'nota', z.nota, 'created_at', z.created_at) AS j
                FROM public.ativo_prazo z
               WHERE z.ativo_id = r.id AND z.organization_id = r.organization_id
               ORDER BY z.tipo, coalesce(z.feito_em, z.proximo_em) DESC, z.created_at DESC, z.id DESC) u), '{}'::jsonb),
    'prazos', coalesce((
      SELECT jsonb_agg(w.j ORDER BY w.ordem DESC, w.created_at DESC, w.id DESC)
        FROM (SELECT z.id, z.created_at, coalesce(z.feito_em, z.proximo_em) AS ordem,
                     jsonb_build_object('id', z.id, 'tipo', z.tipo, 'feito_em', z.feito_em, 'proximo_em', z.proximo_em, 'periodicidade_meses', z.periodicidade_meses,
                                        'horimetro', z.horimetro, 'fornecedor_id', z.fornecedor_id, 'nota', z.nota, 'created_at', z.created_at) AS j
                FROM public.ativo_prazo z
               WHERE z.ativo_id = r.id AND z.organization_id = r.organization_id
               ORDER BY coalesce(z.feito_em, z.proximo_em) DESC, z.created_at DESC, z.id DESC
               LIMIT 20) w), '[]'::jsonb),
    'pode_ver_fornecedores', q.pode_forn)
  FROM (SELECT public.patrimonio_pode(r.organization_id, 'suppliers.view') OR public.patrimonio_pode(r.organization_id, 'ativos.edit') AS pode_forn) q
$$;

-- Direitos das internas (o pg_default_acl dá EXECUTE a anon, authenticated e service_role a toda a função nova). patrimonio_json e
-- patrimonio_detalhes_aplicar já existem: o CREATE OR REPLACE mantém a ACL, e o REVOKE repete-se para a guarda final.
REVOKE ALL ON FUNCTION public.patrimonio_json(public.ativo) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_dado_texto(jsonb, text, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_dado_inteiro(jsonb, text, integer, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_dado_data(jsonb, text, date, date) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_valor_corte(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_fornecedor_guarda() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_prazo_imutavel() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_ativo_fornecedor_guarda
  BEFORE INSERT OR UPDATE OF fornecedor_id ON public.ativo
  FOR EACH ROW WHEN (NEW.fornecedor_id IS NOT NULL)
  EXECUTE FUNCTION public.patrimonio_fornecedor_guarda();
CREATE TRIGGER trg_ativo_prazo_fornecedor_guarda
  BEFORE INSERT ON public.ativo_prazo
  FOR EACH ROW WHEN (NEW.fornecedor_id IS NOT NULL)
  EXECUTE FUNCTION public.patrimonio_fornecedor_guarda();
CREATE TRIGGER trg_ativo_prazo_sem_alterar
  BEFORE UPDATE OR DELETE ON public.ativo_prazo
  FOR EACH ROW EXECUTE FUNCTION public.patrimonio_prazo_imutavel();
CREATE TRIGGER trg_ativo_prazo_sem_truncate
  BEFORE TRUNCATE ON public.ativo_prazo
  FOR EACH STATEMENT EXECUTE FUNCTION public.patrimonio_prazo_imutavel();

-- ------------------------------------------------------------------------------------------------ 4. ativos_validar: o IMEI e o tipo com dados de IT
-- Substituição exacta no corpo real. A âncora tem de aparecer UMA só vez, senão a migration pára. O salto de linha das substituições escreve-se
-- <NL> (virado em chr(10) à hora de aplicar). v_atual é o ativo antes da alteração (vazio ao criar).
DO $subs_validar$
DECLARE
  v_def   text := pg_get_functiondef('public.ativos_validar(uuid,uuid,text,text,text,uuid,date,numeric,numeric,integer,numeric,text,text,uuid,text,text,text,uuid,text,numeric,date,date)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$v.localizacao := nullif(btrim(p_localizacao), '');$a$,
    $a$IF v.grupo = 'pessoa' AND v.tipo = 'telemovel' AND v.num_serie IS NOT NULL AND v.num_serie !~ '^[0-9]{15}$' THEN<NL>    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'O IMEI de um telemóvel tem 15 dígitos.';<NL>  END IF;<NL>  IF v_atual.id IS NOT NULL AND (v_atual.it_nome_pc IS NOT NULL OR v_atual.it_sistema IS NOT NULL OR v_atual.it_ram_gb IS NOT NULL OR v_atual.it_disco_gb IS NOT NULL)<NL>     AND NOT ((v.grupo = 'pessoa' AND v.tipo = 'portatil') OR (v.grupo = 'estrutura' AND v.tipo = 'eletronica')) THEN<NL>    RAISE EXCEPTION 'ATV62' USING ERRCODE = 'P0001', DETAIL = 'Este tipo não tem dados de IT: apague-os antes de mudar o tipo.';<NL>  END IF;<NL>  v.localizacao := nullif(btrim(p_localizacao), '');$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CP20: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em ativos_validar (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_validar$;

-- ------------------------------------------------------------------------------------------------ 5. rpc_ativo_ler junta a leitura extra
-- Uma só âncora, copiada do corpo real: o fim da expressão de retorno. As permissões das licenças e das linhas leem-se aqui (patrimonio_pode) e
-- vão com v_custos: sem elas, patrimonio_ler_extra não devolve esses ramos nem custos.
DO $subs_ler$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativo_ler(uuid,uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$|| public.patrimonio_json(v_a);$a$,
    $a$|| public.patrimonio_json(v_a) || public.patrimonio_ler_extra(v_a, v_custos, public.patrimonio_pode(p_organization_id, 'ativos.licencas.view'), public.patrimonio_pode(p_organization_id, 'ativos.linhas.view'));$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CP21: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativo_ler (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_ler$;

-- ------------------------------------------------------------------------------------------------ 6. as RPC novas
-- O kit de peças de uma ferramenta: substitui a lista inteira (no máximo 300). Exige ativos.edit E ativos.custos.view: quem não vê os valores não os
-- pode substituir (a lista que o ecrã lhe mostra não os traz, e gravá-la apagá-los-ia). O DELETE e os INSERT são uma só transação: um erro a meio
-- desfaz tudo. Uma peça com número de série, ou com valor acima do corte da organização, tem de vir como peca_ativo_id de um ativo da mesma
-- organização que não esteja noutro kit (ATV64); uma peça ligada não guarda valor (é o do ativo).
CREATE FUNCTION public.rpc_ativo_kit_pecas_gravar(p_ativo_id uuid, p_organization_id uuid, p_pecas jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_max constant integer := 300;
  c_chaves constant text[] := ARRAY['descricao', 'quantidade', 'valor', 'num_serie', 'peca_ativo_id'];
  v_actor uuid;
  v_a     public.ativo;
  v_corte numeric;
  v_p     jsonb;
  v_chave text;
  v_i     integer := 0;
  v_desc  text;
  v_qtd   integer;
  v_val   numeric;
  v_serie text;
  v_peca  uuid;
  v_t     text;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');
  IF p_pecas IS NULL OR jsonb_typeof(p_pecas) <> 'array' OR jsonb_array_length(p_pecas) > c_max THEN
    RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'A lista de peças tem de ser uma lista com no máximo 300 peças.';
  END IF;
  SELECT * INTO v_a FROM public.ativo a WHERE a.id = p_ativo_id AND a.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  IF v_a.estado <> 'ativo' THEN
    RAISE EXCEPTION 'ATV15' USING ERRCODE = 'P0001', DETAIL = 'Este ativo está desativado. Reative-o antes de alterar o kit.';
  END IF;
  IF NOT (v_a.grupo = 'pessoa' AND v_a.tipo = 'ferramentas') THEN
    RAISE EXCEPTION 'ATV62' USING ERRCODE = 'P0001', DETAIL = 'Só um ativo do tipo ferramentas tem um kit de peças.';
  END IF;
  v_corte := public.patrimonio_valor_corte(p_organization_id);

  DELETE FROM public.ativo_kit_peca k WHERE k.ativo_id = p_ativo_id AND k.organization_id = p_organization_id;
  FOR v_p IN SELECT e.p FROM jsonb_array_elements(p_pecas) WITH ORDINALITY AS e(p, n) ORDER BY e.n LOOP
    v_i := v_i + 1;
    IF jsonb_typeof(v_p) <> 'object' THEN
      RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'Cada peça vem num objeto.';
    END IF;
    FOR v_chave IN SELECT jsonb_object_keys(v_p) LOOP
      IF NOT (v_chave = ANY (c_chaves)) THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'Há um campo da peça que não existe.';
      END IF;
    END LOOP;
    v_desc := public.patrimonio_dado_texto(v_p, 'descricao', 120);
    IF v_desc IS NULL THEN
      RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'descricao: a peça precisa de uma descrição.';
    END IF;
    v_qtd := CASE WHEN v_p ? 'quantidade' THEN public.patrimonio_dado_inteiro(v_p, 'quantidade', 1, 100000) ELSE 1 END;
    IF v_qtd IS NULL THEN
      RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'quantidade: inteiro entre 1 e 100000.';
    END IF;
    v_val := NULL;
    IF v_p ? 'valor' AND jsonb_typeof(v_p -> 'valor') <> 'null' THEN
      IF jsonb_typeof(v_p -> 'valor') <> 'number' THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'valor: tem de ser um número.';
      END IF;
      v_val := (v_p ->> 'valor')::numeric;
      IF v_val < 0 OR v_val > 9999999999.99 OR v_val <> round(v_val, 2) THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'valor: não negativo, com duas casas decimais.';
      END IF;
    END IF;
    v_serie := CASE WHEN v_p ? 'num_serie' THEN public.patrimonio_dado_texto(v_p, 'num_serie', 80) END;
    v_peca := NULL;
    IF v_p ? 'peca_ativo_id' AND jsonb_typeof(v_p -> 'peca_ativo_id') <> 'null' THEN
      v_t := CASE WHEN jsonb_typeof(v_p -> 'peca_ativo_id') = 'string' THEN btrim(v_p ->> 'peca_ativo_id') END;
      IF v_t IS NULL OR v_t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'ATV60' USING ERRCODE = 'P0001', DETAIL = 'peca_ativo_id: identificador inválido.';
      END IF;
      v_peca := v_t::uuid;
    END IF;

    IF v_peca IS NULL AND (v_serie IS NOT NULL OR v_val > v_corte) THEN
      RAISE EXCEPTION 'ATV64' USING ERRCODE = 'P0001', DETAIL = 'Uma peça com número de série ou acima do valor de corte tem de ser registada como ativo.';
    END IF;
    IF v_peca IS NOT NULL AND (v_peca = p_ativo_id OR NOT EXISTS (SELECT 1 FROM public.ativo a WHERE a.id = v_peca AND a.organization_id = p_organization_id)) THEN
      RAISE EXCEPTION 'ATV64' USING ERRCODE = 'P0001', DETAIL = 'A peça ligada tem de ser outro ativo desta organização.';
    END IF;

    BEGIN
      INSERT INTO public.ativo_kit_peca (organization_id, ativo_id, posicao, descricao, quantidade, valor, peca_ativo_id, created_by)
      VALUES (p_organization_id, p_ativo_id, v_i, v_desc, v_qtd, CASE WHEN v_peca IS NULL THEN v_val END, v_peca, v_actor);
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'ATV64' USING ERRCODE = 'P0001', DETAIL = 'Este ativo já está no kit de outro ativo.';
    END;
  END LOOP;
  RETURN jsonb_build_object('id', p_ativo_id, 'pecas', v_i);
END;
$$;

-- Um prazo novo (revisão, inspeção, seguro ou calibração): só se acrescenta. O próximo prazo calcula-se pela periodicidade (feito_em + n meses,
-- dia mantido ou último dia do mês) se vier vazio. ATV65: tipo, datas, periodicidade, horímetro ou nota inválidos; ATV61 fornecedor; ATV62
-- horímetro num ativo que não é de serviço.
CREATE FUNCTION public.rpc_ativo_prazo_registar(p_ativo_id uuid, p_organization_id uuid, p_tipo text, p_feito_em date, p_proximo_em date,
                                                p_periodicidade_meses integer, p_horimetro numeric, p_fornecedor_id uuid, p_nota text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_min     constant date := DATE '2000-01-01';
  c_max     constant date := DATE '2100-01-01';
  v_actor   uuid;
  v_a       public.ativo;
  v_tipo    text := nullif(btrim(p_tipo), '');
  v_nota    text := nullif(btrim(p_nota), '');
  v_proximo date := p_proximo_em;
  v_id      uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  SELECT * INTO v_a FROM public.ativo a WHERE a.id = p_ativo_id AND a.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  IF v_a.estado <> 'ativo' THEN
    RAISE EXCEPTION 'ATV15' USING ERRCODE = 'P0001', DETAIL = 'Este ativo está desativado. Reative-o antes de registar um prazo.';
  END IF;
  IF v_tipo IS NULL OR v_tipo NOT IN ('revisao', 'inspecao', 'seguro', 'calibracao')
     OR (p_feito_em IS NULL AND p_proximo_em IS NULL)
     OR (p_feito_em IS NOT NULL AND (p_feito_em < c_min OR p_feito_em > public.ativos_hoje()))
     OR (p_proximo_em IS NOT NULL AND (p_proximo_em < c_min OR p_proximo_em > c_max))
     OR (p_periodicidade_meses IS NOT NULL AND (p_periodicidade_meses < 1 OR p_periodicidade_meses > 120))
     OR (v_nota IS NOT NULL AND (length(v_nota) > 500 OR v_nota ~ '[[:cntrl:]]'))
     OR (p_horimetro IS NOT NULL AND (p_horimetro < 0 OR p_horimetro > 999999999.9 OR p_horimetro <> round(p_horimetro, 1))) THEN
    RAISE EXCEPTION 'ATV65' USING ERRCODE = 'P0001', DETAIL = 'O prazo não é válido: tipo, datas (a feita não é futura), periodicidade de 1 a 120 meses, horímetro e nota.';
  END IF;
  IF v_proximo IS NULL AND p_periodicidade_meses IS NOT NULL AND p_feito_em IS NOT NULL THEN
    v_proximo := (p_feito_em + make_interval(months => p_periodicidade_meses))::date;
  END IF;
  IF p_feito_em IS NOT NULL AND v_proximo IS NOT NULL AND v_proximo < p_feito_em THEN
    RAISE EXCEPTION 'ATV65' USING ERRCODE = 'P0001', DETAIL = 'O próximo prazo não pode ser antes do que foi feito.';
  END IF;
  IF v_proximo IS NOT NULL AND v_proximo > c_max THEN
    RAISE EXCEPTION 'ATV65' USING ERRCODE = 'P0001', DETAIL = 'O próximo prazo fica depois de 2100.';
  END IF;
  IF p_horimetro IS NOT NULL AND v_a.grupo <> 'servico' THEN
    RAISE EXCEPTION 'ATV62' USING ERRCODE = 'P0001', DETAIL = 'O horímetro só serve a máquinas de serviço.';
  END IF;
  IF p_fornecedor_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.suppliers s WHERE s.id = p_fornecedor_id AND s.organization_id = p_organization_id AND s.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'ATV61' USING ERRCODE = 'P0001', DETAIL = 'O fornecedor não existe nesta organização ou foi apagado.';
  END IF;

  INSERT INTO public.ativo_prazo (organization_id, ativo_id, tipo, feito_em, proximo_em, periodicidade_meses, horimetro, fornecedor_id, nota, created_by)
  VALUES (p_organization_id, p_ativo_id, v_tipo, p_feito_em, v_proximo, p_periodicidade_meses, p_horimetro, p_fornecedor_id, v_nota, v_actor)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'ativo_id', p_ativo_id, 'proximo_em', v_proximo);
END;
$$;

-- As opções dos formulários: fornecedores ativos da organização (só id e nome), as marcas e os modelos já usados (sem repetir por maiúsculas) e o
-- valor de corte do kit.
CREATE FUNCTION public.rpc_patrimonio_opcoes(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_limite constant integer := 1000;
  v_forn   jsonb;
  v_marcas jsonb;
  v_mods   jsonb;
  v_pode   boolean;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.view');
  -- A lista de fornecedores só sai a quem os pode ver (a política de suppliers exige suppliers.view; esta função corre com os direitos do dono) ou
  -- a quem edita ativos (para escolher um). Sem isso a lista vem vazia e o ecrã explica porquê (pode_ver_fornecedores falso).
  v_pode := public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit');
  IF v_pode THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.name) ORDER BY lower(s.name), s.id), '[]'::jsonb) INTO v_forn
      FROM (SELECT s.id, s.name FROM public.suppliers s
             WHERE s.organization_id = p_organization_id AND s.deleted_at IS NULL AND coalesce(s.is_active, true)
             ORDER BY lower(s.name), s.id LIMIT c_limite) s;
  ELSE v_forn := '[]'::jsonb; END IF;
  SELECT coalesce(jsonb_agg(m.v ORDER BY lower(m.v)), '[]'::jsonb) INTO v_marcas
    FROM (SELECT min(a.marca) AS v FROM public.ativo a WHERE a.organization_id = p_organization_id AND a.marca IS NOT NULL
           GROUP BY lower(a.marca) ORDER BY lower(a.marca) LIMIT c_limite) m;
  SELECT coalesce(jsonb_agg(m.v ORDER BY lower(m.v)), '[]'::jsonb) INTO v_mods
    FROM (SELECT min(a.modelo) AS v FROM public.ativo a WHERE a.organization_id = p_organization_id AND a.modelo IS NOT NULL
           GROUP BY lower(a.modelo) ORDER BY lower(a.modelo) LIMIT c_limite) m;
  RETURN jsonb_build_object('fornecedores', v_forn, 'marcas', v_marcas, 'modelos', v_mods, 'valor_corte_kit', public.patrimonio_valor_corte(p_organization_id),
                            'pode_ver_fornecedores', v_pode);
END;
$$;

-- ------------------------------------------------------------------------------------------------ 7. direitos das RPC
REVOKE ALL ON FUNCTION public.rpc_ativo_kit_pecas_gravar(uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_kit_pecas_gravar(uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_prazo_registar(uuid, uuid, text, date, date, integer, numeric, uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_prazo_registar(uuid, uuid, text, date, date, integer, numeric, uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_opcoes(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_opcoes(uuid) TO authenticated;

COMMENT ON FUNCTION public.rpc_ativo_kit_pecas_gravar(uuid, uuid, jsonb) IS
'Substitui a lista de peças do kit de uma ferramenta (ativos.edit e ativos.custos.view; no máximo 300; só pessoa e ferramentas). Uma peça com número de série ou acima do valor de corte da organização tem de vir como peca_ativo_id (ATV64). ATV60, ATV14, ATV15, ATV62. Desde 20270132300000.';
COMMENT ON FUNCTION public.rpc_ativo_prazo_registar(uuid, uuid, text, date, date, integer, numeric, uuid, text) IS
'Acrescenta um prazo (revisao, inspecao, seguro ou calibracao) a um ativo em vigor (ativos.edit); calcula o próximo pela periodicidade se vier vazio. ATV65, ATV61, ATV62, ATV14, ATV15. Desde 20270132300000.';
COMMENT ON FUNCTION public.rpc_patrimonio_opcoes(uuid) IS
'Fornecedores ativos da organização (id e nome), marcas e modelos já usados e o valor de corte do kit (ativos.view). Desde 20270132300000.';

-- Os leitores, os gatilhos e as colunas novas: a cache do PostgREST tem de os ver.
NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------ conferir
DO $conferir$
DECLARE
  v_n     integer;
  v_def   text;
  v_f     text;
  v_oid   oid;
  v_papel text;
  v_reg   public.ativo;
  v_json  jsonb;
  v_id    uuid;
  v_org   uuid;
BEGIN
  -- CP30 As onze colunas existem, todas opcionais.
  SELECT count(*) INTO v_n FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'ativo' AND c.is_nullable = 'YES'
     AND c.column_name IN ('marca', 'modelo', 'fornecedor_id', 'garantia_ate', 'codigo_antigo', 'it_nome_pc', 'it_sistema', 'it_ram_gb', 'it_disco_gb', 'horimetro_horas', 'horimetro_em');
  IF v_n <> 11 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP30: colunas novas de ativo: ' || v_n::text || ' de 11';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE k.conrelid = 'public.ativo'::regclass
     AND k.conname::text IN ('ativo_marca', 'ativo_modelo', 'ativo_codigo_antigo', 'ativo_it_sistema', 'ativo_it_nome_pc', 'ativo_it_ram_gb', 'ativo_it_disco_gb', 'ativo_horimetro_horas',
                             'ativo_horimetro_par', 'ativo_horimetro_em', 'ativo_garantia_ate', 'ativo_it_so_it', 'ativo_horimetro_so_servico', 'ativo_imei_telemovel', 'ativo_fornecedor_fkey');
  IF v_n <> 15 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP30: constraints novas de ativo: ' || v_n::text || ' de 15';
  END IF;
  -- O código antigo não é único: nenhum índice único o toca.
  SELECT count(*) INTO v_n FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
   WHERE i.indrelid = 'public.ativo'::regclass AND i.indisunique AND a.attname::text = 'codigo_antigo';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP30: o codigo antigo tem indice unico: ' || v_n::text;
  END IF;

  -- CP31 As duas tabelas: RLS ligada e FORCE, nenhuma política, e nenhum privilégio para anon, authenticated nem service_role.
  FOREACH v_f IN ARRAY ARRAY['public.ativo_kit_peca', 'public.ativo_prazo'] LOOP
    v_oid := to_regclass(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'CP31: falta a tabela ' || v_f;
    END IF;
    SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid = v_oid AND c.relrowsecurity AND c.relforcerowsecurity;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CP31: a tabela ' || v_f || ' nao tem RLS ligada e FORCE';
    END IF;
    SELECT count(*) INTO v_n FROM pg_policy p WHERE p.polrelid = v_oid;
    IF v_n <> 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'CP31: a tabela ' || v_f || ' tem politicas: ' || v_n::text;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION USING MESSAGE = 'CP31: a tabela ' || v_f || ' ficou com privilegios para ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;

  -- CP32 Os gatilhos existem e estão ligados.
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
     AND ((t.tgrelid = 'public.ativo'::regclass AND t.tgname::text = 'trg_ativo_fornecedor_guarda')
       OR (t.tgrelid = 'public.ativo_prazo'::regclass AND t.tgname::text IN ('trg_ativo_prazo_fornecedor_guarda', 'trg_ativo_prazo_sem_alterar', 'trg_ativo_prazo_sem_truncate')));
  IF v_n <> 4 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP32: gatilhos novos: ' || v_n::text || ' de 4';
  END IF;

  -- CP33 Direitos das internas: sem EXECUTE para anon, authenticated nem service_role.
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_json(public.ativo)', 'public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)',
                             'public.patrimonio_dado_texto(jsonb, text, integer)', 'public.patrimonio_dado_inteiro(jsonb, text, integer, integer)',
                             'public.patrimonio_dado_data(jsonb, text, date, date)', 'public.patrimonio_valor_corte(uuid)',
                             'public.patrimonio_fornecedor_guarda()', 'public.patrimonio_prazo_imutavel()',
                             'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'CP33: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'CP33: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  -- As três RPC: SECURITY DEFINER, search_path vazio, só authenticated (anon nunca).
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text IN ('rpc_ativo_kit_pecas_gravar', 'rpc_ativo_prazo_registar', 'rpc_patrimonio_opcoes')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 3 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP33: as tres RPC tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated (encontradas ' || v_n::text || ' de 3)';
  END IF;
  -- E uma só função de cada nome (nunca duas versões).
  FOREACH v_f IN ARRAY ARRAY['rpc_ativo_kit_pecas_gravar', 'rpc_ativo_prazo_registar', 'rpc_patrimonio_opcoes', 'patrimonio_ler_extra', 'patrimonio_detalhes_aplicar', 'patrimonio_json'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CP33: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;

  -- CP34 rpc_ativo_ler chama patrimonio_ler_extra uma só vez, depois de patrimonio_json, com v_custos; e a P1 e a P2 continuam lá.
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativo_ler(uuid, uuid)'::regprocedure AND p.prosecdef;
  IF v_def IS NULL
     OR (length(v_def) - length(replace(v_def, 'patrimonio_ler_extra', ''))) / length('patrimonio_ler_extra') <> 1
     OR (length(v_def) - length(replace(v_def, 'patrimonio_json', ''))) / length('patrimonio_json') <> 1
     OR position('patrimonio_json(v_a) || public.patrimonio_ler_extra(v_a, v_custos' IN v_def) = 0
     OR position('''pode_ver_custos'', v_custos' IN v_def) = 0 OR position('maquina_json' IN v_def) = 0 OR position('ev.nota' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP34: rpc_ativo_ler nao ficou como esperado';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativos_listar(uuid, boolean)'::regprocedure AND p.prosecdef;
  IF v_def IS NULL OR position('public.patrimonio_json(s.r)' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP34: rpc_ativos_listar deixou de chamar patrimonio_json';
  END IF;

  -- CP35 ativos_validar: as duas verificações novas lá estão, uma vez cada.
  SELECT p.prosrc::text INTO v_def FROM pg_proc p
   WHERE p.oid = 'public.ativos_validar(uuid,uuid,text,text,text,uuid,date,numeric,numeric,integer,numeric,text,text,uuid,text,text,text,uuid,text,numeric,date,date)'::regprocedure;
  IF (length(v_def) - length(replace(v_def, 'v.num_serie !~ ''^[0-9]{15}$''', ''))) / length('v.num_serie !~ ''^[0-9]{15}$''') <> 1
     OR (length(v_def) - length(replace(v_def, 'v_atual.it_nome_pc IS NOT NULL', ''))) / length('v_atual.it_nome_pc IS NOT NULL') <> 1
     OR position('ATV08' IN v_def) = 0 OR position('ATV20' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP35: ativos_validar nao ficou como esperado';
  END IF;

  -- CP36 Os leitores de chaves, a correr (sem escrever nada): recusam com ATV60 o que não serve.
  BEGIN
    PERFORM public.patrimonio_dado_texto(jsonb_build_object('marca', repeat('x', 61)), 'marca', 60);
    RAISE EXCEPTION USING MESSAGE = 'CP36: patrimonio_dado_texto aceitou 61 caracteres';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ATV60' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.patrimonio_dado_inteiro(jsonb_build_object('it_ram_gb', 4097), 'it_ram_gb', 1, 4096);
    RAISE EXCEPTION USING MESSAGE = 'CP36: patrimonio_dado_inteiro aceitou 4097';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ATV60' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.patrimonio_dado_data(jsonb_build_object('garantia_ate', '2026-02-30'), 'garantia_ate', DATE '2000-01-01', DATE '2100-01-01');
    RAISE EXCEPTION USING MESSAGE = 'CP36: patrimonio_dado_data aceitou 30 de fevereiro';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ATV60' THEN RAISE; END IF;
  END;
  IF public.patrimonio_dado_texto(jsonb_build_object('marca', '  Dell  '), 'marca', 60) IS DISTINCT FROM 'Dell'
     OR public.patrimonio_dado_texto(jsonb_build_object('marca', NULL), 'marca', 60) IS NOT NULL
     OR public.patrimonio_dado_inteiro(jsonb_build_object('it_ram_gb', 16), 'it_ram_gb', 1, 4096) IS DISTINCT FROM 16
     OR public.patrimonio_dado_data(jsonb_build_object('garantia_ate', '2028-01-10'), 'garantia_ate', DATE '2000-01-01', DATE '2100-01-01') IS DISTINCT FROM DATE '2028-01-10' THEN
    RAISE EXCEPTION USING MESSAGE = 'CP36: os leitores de chaves nao leem o que devem';
  END IF;
  IF public.patrimonio_valor_corte('00000000-0000-0000-0000-000000000001'::uuid) IS DISTINCT FROM 100::numeric THEN
    RAISE EXCEPTION USING MESSAGE = 'CP36: o valor de corte por omissao nao e 100';
  END IF;

  -- CP37 patrimonio_json numa linha construída: as chaves novas lá estão, e nenhuma é de custo.
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('forma_aquisicao', 'comprado', 'situacao', 'em_uso', 'marca', 'Dell', 'it_ram_gb', 16));
  v_json := public.patrimonio_json(v_reg);
  IF v_json ->> 'marca' IS DISTINCT FROM 'Dell' OR (v_json ->> 'it_ram_gb')::integer IS DISTINCT FROM 16 OR NOT (v_json ? 'horimetro_em') OR NOT (v_json ? 'fornecedor_id')
     OR v_json ? 'valor_compra' OR v_json ? 'renda_mensal' OR v_json ? 'fornecedor_nome' THEN
    RAISE EXCEPTION USING MESSAGE = 'CP37: patrimonio_json da ficha: ' || v_json::text;
  END IF;

  -- CP38 patrimonio_ler_extra numa linha que não existe: devolve as quatro chaves vazias, e sem custos nunca traz a chave valor.
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('id', gen_random_uuid(), 'organization_id', gen_random_uuid()));
  v_json := public.patrimonio_ler_extra(v_reg, false, false, false);
  IF NOT (v_json ? 'kit_pecas' AND v_json ? 'prazos' AND v_json ? 'prazos_ultimos' AND v_json ? 'fornecedor_nome' AND v_json ? 'pode_ver_fornecedores')
     OR (v_json -> 'pode_ver_fornecedores') <> 'false'::jsonb OR (v_json -> 'fornecedor_nome') <> 'null'::jsonb
     OR jsonb_array_length(v_json -> 'kit_pecas') <> 0 OR jsonb_array_length(v_json -> 'prazos') <> 0 OR position('"valor"' IN v_json::text) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CP38: patrimonio_ler_extra numa linha vazia: ' || v_json::text;
  END IF;

  -- CP39 patrimonio_detalhes_aplicar a correr SEM escrever: num ativo que existe, dados que o recusam antes do UPDATE. Um ativo de serviço (qualquer
  -- organização, só lido): a IT não serve ao tipo (ATV62), o nome do computador tem espaços (ATV60), o fornecedor não existe (ATV61) e uma chave
  -- desconhecida é ATV57. Sem nenhum ativo de serviço (base vazia) a conferência salta-se.
  SELECT a.id, a.organization_id INTO v_id, v_org FROM public.ativo a WHERE a.grupo = 'servico' ORDER BY a.id LIMIT 1;
  IF v_id IS NOT NULL THEN
    BEGIN
      PERFORM public.patrimonio_detalhes_aplicar(v_org, v_id, NULL, '{"it_sistema": "Windows"}'::jsonb, false);
      RAISE EXCEPTION USING MESSAGE = 'CP39: IT aceite num ativo de servico';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'ATV62' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.patrimonio_detalhes_aplicar(v_org, v_id, NULL, '{"it_nome_pc": "pc ana"}'::jsonb, false);
      RAISE EXCEPTION USING MESSAGE = 'CP39: nome de computador com espacos aceite';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'ATV60' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.patrimonio_detalhes_aplicar(v_org, v_id, NULL, jsonb_build_object('fornecedor_id', gen_random_uuid()), false);
      RAISE EXCEPTION USING MESSAGE = 'CP39: fornecedor inexistente aceite';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'ATV61' THEN RAISE; END IF;
    END;
    BEGIN
      PERFORM public.patrimonio_detalhes_aplicar(v_org, v_id, NULL, '{"nao_existe": 1}'::jsonb, false);
      RAISE EXCEPTION USING MESSAGE = 'CP39: chave desconhecida aceite';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM <> 'ATV57' THEN RAISE; END IF;
    END;
    -- Sem dados (como rpc_ativo_alterar sem p_detalhes) não muda nada e devolve vazio.
    IF cardinality(public.patrimonio_detalhes_aplicar(v_org, v_id, NULL, NULL, false)) <> 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'CP39: p_dados vazio devolveu campos';
    END IF;
  END IF;
  BEGIN
    PERFORM public.patrimonio_detalhes_aplicar('00000000-0000-0000-0000-000000000001'::uuid, gen_random_uuid(), NULL, NULL, false);
    RAISE EXCEPTION USING MESSAGE = 'CP39: patrimonio_detalhes_aplicar aceitou um ativo que nao existe';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ATV14' THEN RAISE; END IF;
  END;

  -- CP40 ativos_validar a CORRER (sem escrever nada): o IMEI de 15 dígitos passa, o de 3 é ATV60.
  PERFORM public.ativos_validar('00000000-0000-0000-0000-000000000001'::uuid, NULL, 'pessoa', 'Teste', 'telemovel', NULL, public.ativos_hoje(), 100::numeric, 0::numeric,
                                12, 0::numeric, NULL, '356938035643809', NULL, NULL, NULL, 'manual', NULL, 'comprado', NULL, NULL, NULL);
  BEGIN
    PERFORM public.ativos_validar('00000000-0000-0000-0000-000000000001'::uuid, NULL, 'pessoa', 'Teste', 'telemovel', NULL, public.ativos_hoje(), 100::numeric, 0::numeric,
                                  12, 0::numeric, NULL, '123', NULL, NULL, NULL, 'manual', NULL, 'comprado', NULL, NULL, NULL);
    RAISE EXCEPTION USING MESSAGE = 'CP40: ativos_validar aceitou um IMEI de 3 digitos';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ATV60' THEN RAISE; END IF;
  END;
END
$conferir$;

COMMIT;
