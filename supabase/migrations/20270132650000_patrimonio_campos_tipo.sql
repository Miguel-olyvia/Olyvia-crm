-- 20270132650000: P3b do plano dos Ativos (30/11). Campos por tipo de ativo, configuráveis sem migration: o Super Admin define, por organização, grupo e tipo
-- (com subtipo opcional), que campos cada tipo de ativo leva (texto, número, inteiro, data, sim/não ou lista de opções); os valores guardam-se numa coluna
-- jsonb do próprio ativo e são validados à gravação por uma função da base.
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a 20270132600000 (juntar_acabamentos_mudelar), e a das licenças (P4) é a 20270132400000;
-- P1, P2, P3 e as requisições estão aplicadas. As âncoras abaixo são as dos corpos REAIS (pg_get_functiondef) de patrimonio_detalhes_aplicar e patrimonio_json
-- (a versão da P3) e a definição real de ativo_eventos_campos (a da P2, com ocupacao_corrigida e armazem_casa_id).
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/hooks/ativos, src/pages/ativos, src/translations) !!! --------------------------------------------
--  A lista e o detalhe do ativo passam a trazer subtipo_id e campos_tipo (patrimonio_json, que rpc_ativos_listar e rpc_ativo_ler já chamam: sem consulta
--  nova por linha). O código novo sem a migration funciona (o separador «Campos» diz «ainda não disponível»); a migration sem o código novo não parte nada
--  (as chaves a mais da lista são ignoradas).
--
-- O QUE FAZ
--  1. Três tabelas, só pelas RPC (RLS ligada e FORCE, nenhuma política, NENHUM GRANT: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a
--     tabela e sequência novas, por isso o REVOKE é explícito): ativo_subtipo (separa, dentro de um tipo, o que tem campos diferentes: impressora, monitor,
--     servidor...), ativo_campo_def (a definição de cada campo: chave imutável, rótulos pt e en, tipo de dado, opções, limites, formato fechado, unidade,
--     obrigatório, ordem) e ativo_campo_def_evento (o histórico das definições, só de acrescentar; não usa patrimonio_eventos).
--     NENHUMA chave, rótulo ou ajuda pode ter nome de segredo ou de custo (palavra-passe, PIN, PUK, chave de produto ou de recuperação, cartão, valor): CHECK
--     com patrimonio_texto_segredo. Um valor de texto com o formato de uma chave de produto, do BitLocker ou de um cartão (Luhn) é recusado (ATV86).
--  2. ativo ganha subtipo_id (chave composta com a organização) e campos_tipo jsonb NOT NULL DEFAULT '{}' (teto de 8 KB; DEFAULT constante, não reescreve a
--     tabela) e um gatilho de restrição DIFERIDO que confirma que o subtipo é do mesmo grupo e tipo do ativo (diferido porque em rpc_ativo_alterar o tipo muda
--     no UPDATE e o subtipo só se limpa a seguir, em patrimonio_detalhes_aplicar). Como o patrimonio_custo_zero_coerente da P1, é SECURITY DEFINER (o gatilho
--     diferido corre no COMMIT com o papel da sessão, authenticated, sem direitos nas tabelas) e relê a linha VIVA (o evento diferido traz a versão do UPDATE).
--  3. Funções internas, sem EXECUTE para ninguém de fora: patrimonio_texto_segredo, patrimonio_valor_segredo, patrimonio_chaves_reservadas,
--     patrimonio_campos_fixos, patrimonio_campo_def_validar (e o gatilho), patrimonio_campo_valor_validar (a ÚNICA regra de valor, usada ao gravar e ao apertar
--     limites), patrimonio_campos_aplicar (lê as definições do tipo UMA vez), patrimonio_campo_evento, patrimonio_campos_sugeridos (a lista, uma só fonte) e
--     patrimonio_campos_sugeridos_inserir.
--  4. Oito RPC (SECURITY DEFINER, search_path vazio, só authenticated): rpc_patrimonio_campos_ler (ativos.view), rpc_ativo_campos_gravar (ativos.edit, SEM exigir
--     custos: estes campos nunca têm custos) e, só com ativos.campos.config, rpc_ativo_campo_def_gravar, rpc_ativo_campo_def_apagar, rpc_ativo_campo_def_ordenar,
--     rpc_ativo_subtipo_gravar, rpc_ativo_subtipo_apagar e rpc_patrimonio_campos_sugeridos_aplicar.
--  5. Duas substituições exactas no corpo real, cada âncora UMA só vez (senão a migration pára): patrimonio_json (acrescenta subtipo_id e campos_tipo, da própria
--     linha) e patrimonio_detalhes_aplicar (as duas chaves novas de p_detalhes; a coerência corre sempre). rpc_ativo_criar e rpc_ativo_alterar NÃO mudam: já chamam
--     patrimonio_detalhes_aplicar, e em rpc_ativo_alterar já a chamam ANTES do RETURN cedo (um p_detalhes sozinho nunca se perde nem diz «alterado: false»).
--  6. ativo_eventos_campos: DROP e ADD a partir da definição REAL (lista da P2 mais subtipo_id e campos_tipo, cardinalidade 41), com guarda.
--  7. A permissão ativos.campos.config (categoria assets, 787), só ao papel global super_admin (decisão do dono, 30/11).
--  8. Carga: os subtipos e campos sugeridos na nike e na Mudelar do RH (3242e925-da26-459a-8258-be04d904e355; só se a organização existe nesta base e ainda não
--     tem definições nem subtipos; ordem do dono, 30/11). As outras organizações ficam sem definições até o Super Admin carregar em «Aplicar os campos sugeridos».
--  9. As colunas fixas da P3 (marca, modelo, fornecedor, garantia, código antigo, IT, horímetro) e o IMEI em num_serie FICAM COMO ESTÃO: têm FK, CHECK, índices e
--     leitores que o jsonb não tem. Os nomes passam a chaves reservadas.
--
-- Códigos novos: ATV85 definição ou subtipo inválido, ATV86 parece um segredo ou um custo, ATV87 valor inválido para o campo (o DETAIL diz a chave), ATV88 campo ou
-- subtipo que não serve a este tipo, ou desativado, ATV89 campo obrigatório em falta, ATV90 definição, opção ou subtipo em uso (desative em vez de apagar).
-- Não mexe: rpc_ativos_listar, rpc_ativo_ler, rpc_ativo_criar, rpc_ativo_alterar, as requisições, a Frota, cg_*.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_src text;
  v_def text;
BEGIN
  -- CT01 Nada do que esta migration cria existe ainda.
  IF to_regclass('public.ativo_subtipo') IS NOT NULL OR to_regclass('public.ativo_campo_def') IS NOT NULL OR to_regclass('public.ativo_campo_def_evento') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CT01: ja existe ativo_subtipo, ativo_campo_def ou ativo_campo_def_evento';
  END IF;
  SELECT count(*) INTO v_n FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'ativo' AND c.column_name::text IN ('subtipo_id', 'campos_tipo');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT01: ativo ja tem subtipo_id ou campos_tipo: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_texto_segredo', 'patrimonio_valor_segredo', 'patrimonio_chaves_reservadas', 'patrimonio_campos_fixos', 'patrimonio_campo_def_validar',
                             'patrimonio_campo_def_guarda', 'patrimonio_campo_valor_validar', 'patrimonio_campos_aplicar', 'patrimonio_subtipo_coerente', 'patrimonio_campo_evento',
                             'patrimonio_campos_sugeridos', 'patrimonio_campos_sugeridos_inserir', 'rpc_patrimonio_campos_ler', 'rpc_ativo_campos_gravar', 'rpc_ativo_campo_def_gravar',
                             'rpc_ativo_campo_def_apagar', 'rpc_ativo_campo_def_ordenar', 'rpc_ativo_subtipo_gravar', 'rpc_ativo_subtipo_apagar', 'rpc_patrimonio_campos_sugeridos_aplicar');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT01: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- CT02 A permissão nova ainda não existe e o display_order 787 está livre.
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code = 'ativos.campos.config' OR p.display_order = 787;
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT02: a permissao ativos.campos.config ou o display_order = 787 ja existem: ' || v_n::text;
  END IF;
  -- CT03 As dependências existem: a P1 e a P3 (patrimonio_pode, os leitores de chaves, patrimonio_detalhes_aplicar), a base dos Ativos e o histórico imutável da P4.
  IF to_regprocedure('public.ativos_exigir(uuid, text)') IS NULL
     OR to_regprocedure('public.ativos_evento(uuid, uuid, text, uuid, uuid, text[])') IS NULL
     OR to_regprocedure('public.patrimonio_pode(uuid, text)') IS NULL
     OR to_regprocedure('public.patrimonio_json(public.ativo)') IS NULL
     OR to_regprocedure('public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)') IS NULL
     OR to_regprocedure('public.patrimonio_eventos_imutavel()') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CT03: falta uma funcao de que esta migration depende (P1, P3, P4 ou a base dos Ativos)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.ativo'::regclass AND k.conname::text = 'ativo_id_org_key';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT03: falta ativo_id_org_key em ativo';
  END IF;
  IF to_regclass('public.anew_organizations') IS NULL OR to_regclass('public.anew_users') IS NULL OR to_regclass('public.anew_role_permissions') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'CT03: falta uma tabela de que as definicoes dependem';
  END IF;
  -- CT04 patrimonio_json e patrimonio_detalhes_aplicar são as da P3 (ainda sem campos_tipo).
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.patrimonio_json(public.ativo)'::regprocedure;
  IF position('campos_tipo' IN v_src) > 0 OR position('horimetro_em' IN v_src) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT04: patrimonio_json nao esta como a P3 a deixou';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)'::regprocedure;
  IF position('campos_tipo' IN v_src) > 0 OR position('c_chaves' IN v_src) = 0 OR position('horimetro_em' IN v_src) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT04: patrimonio_detalhes_aplicar nao esta como a P3 a deixou';
  END IF;
  -- CT05 ativo_eventos_campos é a da P2 (traz horimetro_em, ocupacao_corrigida e armazem_casa_id, e ainda não traz campos_tipo); ativo_eventos_tipo_valido não se toca.
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname::text = 'ativo_eventos_campos';
  IF v_def IS NULL OR position('horimetro_em' IN v_def) = 0 OR position('ocupacao_corrigida' IN v_def) = 0 OR position('armazem_casa_id' IN v_def) = 0 OR position('campos_tipo' IN v_def) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT05: ativo_eventos_campos nao esta como a P2 a deixou';
  END IF;
  -- CT06 Os papéis globais: exatamente um super_admin.
  SELECT count(*) INTO v_n FROM public.anew_roles r WHERE r.code = 'super_admin' AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT06: papel global de sistema super_admin: ' || v_n::text || ' (esperado 1)';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. as funções que as CHECK usam
-- Nada disto se chama de fora: as CHECK correm com o dono das RPC. IMMUTABLE e só com pg_catalog (search_path vazio).
CREATE FUNCTION public.patrimonio_texto_segredo(p_texto text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT regexp_replace(translate(lower(coalesce(p_texto, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+', '_', 'g')
         ~ '(^|_)(pin|puk|pwd|pass|passwd|password|senha|passe|token|secret|segredo|otp|cvv|cvc|cartao|card|valor|custo|preco|renda|mensalidade|iva|passcode|pincode|price|cost|amount|fee|rent|montante|despesa|pagamento|aluguer|prestacao)(_|$)|palavra_?passe|chave_?(de_?)?(produto|licenca|ativacao|acesso|recuperacao)|product_?key|licen[cs]e_?key|serial_?key|recovery_?key|bitlocker_?key|api_?key|chave_?wi_?fi|wi_?fi_?key|codigo_?(de_?)?(desbloqueio|acesso|ativacao|seguranca)'
$$;

CREATE FUNCTION public.patrimonio_valor_segredo(p_valor text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_m    text[];
  v_d    text;
  v_i    integer;
  v_s    integer;
  v_x    integer;
  v_dobra boolean;
BEGIN
  IF p_valor IS NULL THEN
    RETURN false;
  END IF;
  IF p_valor ~* '[A-Z0-9]{5}(-[A-Z0-9]{5}){4}' OR p_valor ~ '[0-9]{6}(-[0-9]{6}){7}' THEN
    RETURN true;
  END IF;
  FOR v_m IN SELECT regexp_matches(p_valor, '(?:^|[^0-9])([0-9](?:[ -]?[0-9]){15,18})(?:[^0-9]|$)', 'g') LOOP
    v_d := regexp_replace(v_m[1], '[ -]', '', 'g');
    v_s := 0;
    v_dobra := false;
    FOR v_i IN REVERSE length(v_d)..1 LOOP
      v_x := substr(v_d, v_i, 1)::integer;
      IF v_dobra THEN
        v_x := v_x * 2;
        IF v_x > 9 THEN
          v_x := v_x - 9;
        END IF;
      END IF;
      v_s := v_s + v_x;
      v_dobra := NOT v_dobra;
    END LOOP;
    IF v_s % 10 = 0 THEN
      RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END
$$;

-- Os nomes que uma chave de campo não pode ter: todas as colunas de ativo (incluindo as duas novas) e os nomes das outras partes (a linha, o IMEI, a matrícula).
CREATE FUNCTION public.patrimonio_chaves_reservadas()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY['id', 'organization_id', 'grupo', 'tipo', 'nome', 'codigo', 'num_serie', 'cat_equipamento_id', 'data_compra', 'valor_compra', 'valor_residual', 'vida_meses',
               'manutencao_ano', 'centro_custo_id', 'localizacao', 'notas', 'estado', 'desativado_em', 'desativado_motivo', 'desativado_nota', 'created_at', 'created_by',
               'updated_at', 'updated_by', 'forma_aquisicao', 'renda_mensal', 'inicio_aluguer', 'fim_aluguer', 'vida_origem', 'warehouse_id', 'armazem_casa_id', 'situacao',
               'modalidade', 'marca', 'modelo', 'fornecedor_id', 'garantia_ate', 'codigo_antigo', 'it_nome_pc', 'it_sistema', 'it_ram_gb', 'it_disco_gb', 'horimetro_horas',
               'horimetro_em', 'subtipo_id', 'campos_tipo', 'imei', 'subtipo', 'operador', 'linha', 'numero_linha', 'matricula', 'licenca']::text[]
$$;

-- Os campos fixos (colunas da ficha) de cada tipo, só de leitura no ecrã de configuração.
CREATE FUNCTION public.patrimonio_campos_fixos(p_grupo text, p_tipo text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY['marca', 'modelo', 'fornecedor_id', 'garantia_ate', 'codigo_antigo']::text[]
         || CASE WHEN (p_grupo = 'pessoa' AND p_tipo = 'portatil') OR (p_grupo = 'estrutura' AND p_tipo = 'eletronica')
                 THEN ARRAY['it_nome_pc', 'it_sistema', 'it_ram_gb', 'it_disco_gb']::text[] ELSE '{}'::text[] END
         || CASE WHEN p_grupo = 'servico' THEN ARRAY['horimetro_horas', 'horimetro_em']::text[] ELSE '{}'::text[] END
         || CASE WHEN p_grupo = 'pessoa' AND p_tipo = 'telemovel' THEN ARRAY['imei']::text[] ELSE '{}'::text[] END
$$;

-- ------------------------------------------------------------------------------------------------ 2. as tabelas
CREATE TABLE public.ativo_subtipo (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  grupo           text NOT NULL,
  tipo            text,
  chave           text NOT NULL,
  rotulo_pt       text NOT NULL,
  rotulo_en       text,
  ordem           smallint NOT NULL DEFAULT 100,
  ativo           boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid,
  CONSTRAINT ativo_subtipo_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT ativo_subtipo_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.anew_organizations(id) ON DELETE RESTRICT,
  CONSTRAINT ativo_subtipo_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT ativo_subtipo_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT ativo_subtipo_grupo CHECK (grupo IN ('pessoa', 'estrutura', 'servico')),
  -- As mesmas listas de ativo_tipo_coerente, sem viatura (vive na Frota) nem fardamento (fica no Stock); servico não tem tipo.
  CONSTRAINT ativo_subtipo_tipo CHECK ((grupo = 'pessoa' AND tipo IN ('telemovel', 'portatil', 'ferramentas', 'outro'))
                                    OR (grupo = 'estrutura' AND tipo IN ('instalacoes', 'mobiliario', 'eletronica', 'outro'))
                                    OR (grupo = 'servico' AND tipo IS NULL)),
  CONSTRAINT ativo_subtipo_chave CHECK (chave ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT ativo_subtipo_rotulo_pt CHECK (rotulo_pt = btrim(rotulo_pt) AND length(rotulo_pt) BETWEEN 1 AND 60 AND rotulo_pt !~ '[[:cntrl:]]'),
  CONSTRAINT ativo_subtipo_rotulo_en CHECK (rotulo_en IS NULL OR (rotulo_en = btrim(rotulo_en) AND length(rotulo_en) BETWEEN 1 AND 60 AND rotulo_en !~ '[[:cntrl:]]')),
  CONSTRAINT ativo_subtipo_ordem CHECK (ordem BETWEEN 1 AND 999),
  CONSTRAINT ativo_subtipo_sem_segredo CHECK (NOT public.patrimonio_texto_segredo(chave) AND NOT public.patrimonio_texto_segredo(rotulo_pt)
                                           AND NOT public.patrimonio_texto_segredo(coalesce(rotulo_en, '')))
);
CREATE UNIQUE INDEX ativo_subtipo_chave_key ON public.ativo_subtipo (organization_id, grupo, (coalesce(tipo, '-')), chave);
CREATE INDEX idx_ativo_subtipo_org ON public.ativo_subtipo (organization_id, grupo, tipo);
CREATE INDEX idx_ativo_subtipo_created_by ON public.ativo_subtipo (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX idx_ativo_subtipo_updated_by ON public.ativo_subtipo (updated_by) WHERE updated_by IS NOT NULL;

CREATE TABLE public.ativo_campo_def (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  grupo           text NOT NULL,
  tipo            text,
  subtipo_id      uuid,
  chave           text NOT NULL,
  rotulo_pt       text NOT NULL,
  rotulo_en       text,
  ajuda_pt        text,
  ajuda_en        text,
  tipo_dado       text NOT NULL,
  opcoes          jsonb,
  texto_max       smallint,
  minimo          numeric,
  maximo          numeric,
  casas           smallint,
  formato         text,
  unidade         text,
  obrigatorio     boolean NOT NULL DEFAULT false,
  ordem           smallint NOT NULL DEFAULT 100,
  ativo           boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid,
  CONSTRAINT ativo_campo_def_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT ativo_campo_def_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.anew_organizations(id) ON DELETE RESTRICT,
  CONSTRAINT ativo_campo_def_subtipo_fkey FOREIGN KEY (subtipo_id, organization_id) REFERENCES public.ativo_subtipo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT ativo_campo_def_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT ativo_campo_def_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT ativo_campo_def_grupo CHECK (grupo IN ('pessoa', 'estrutura', 'servico')),
  CONSTRAINT ativo_campo_def_tipo CHECK ((grupo = 'pessoa' AND tipo IN ('telemovel', 'portatil', 'ferramentas', 'outro'))
                                      OR (grupo = 'estrutura' AND tipo IN ('instalacoes', 'mobiliario', 'eletronica', 'outro'))
                                      OR (grupo = 'servico' AND tipo IS NULL)),
  CONSTRAINT ativo_campo_def_chave CHECK (chave ~ '^[a-z][a-z0-9_]{1,39}$'),
  CONSTRAINT ativo_campo_def_chave_livre CHECK (chave <> ALL (public.patrimonio_chaves_reservadas())),
  CONSTRAINT ativo_campo_def_rotulo_pt CHECK (rotulo_pt = btrim(rotulo_pt) AND length(rotulo_pt) BETWEEN 1 AND 60 AND rotulo_pt !~ '[[:cntrl:]]'),
  CONSTRAINT ativo_campo_def_rotulo_en CHECK (rotulo_en IS NULL OR (rotulo_en = btrim(rotulo_en) AND length(rotulo_en) BETWEEN 1 AND 60 AND rotulo_en !~ '[[:cntrl:]]')),
  CONSTRAINT ativo_campo_def_ajuda_pt CHECK (ajuda_pt IS NULL OR (ajuda_pt = btrim(ajuda_pt) AND length(ajuda_pt) BETWEEN 1 AND 200 AND ajuda_pt !~ '[[:cntrl:]]')),
  CONSTRAINT ativo_campo_def_ajuda_en CHECK (ajuda_en IS NULL OR (ajuda_en = btrim(ajuda_en) AND length(ajuda_en) BETWEEN 1 AND 200 AND ajuda_en !~ '[[:cntrl:]]')),
  CONSTRAINT ativo_campo_def_tipo_dado CHECK (tipo_dado IN ('texto', 'numero', 'inteiro', 'data', 'sim_nao', 'lista')),
  -- As opções só existem num campo de lista, e só como um array de 1 a 100 (cada uma bem formada e única: validado por patrimonio_campo_def_validar).
  CONSTRAINT ativo_campo_def_opcoes CHECK ((tipo_dado = 'lista') = (opcoes IS NOT NULL)),
  CONSTRAINT ativo_campo_def_opcoes_forma CHECK (opcoes IS NULL OR (jsonb_typeof(opcoes) = 'array' AND jsonb_array_length(opcoes) BETWEEN 1 AND 100)),
  CONSTRAINT ativo_campo_def_texto_max CHECK (texto_max IS NULL OR (tipo_dado = 'texto' AND texto_max BETWEEN 1 AND 500)),
  CONSTRAINT ativo_campo_def_limites CHECK ((minimo IS NULL AND maximo IS NULL) OR (tipo_dado IN ('numero', 'inteiro') AND (minimo IS NULL OR maximo IS NULL OR minimo <= maximo))),
  -- Um teto nos limites: um número de cartão de 16 dígitos nunca cabe num campo numérico (patrimonio_valor_segredo só corre em texto).
  CONSTRAINT ativo_campo_def_limites_teto CHECK ((minimo IS NULL OR abs(minimo) <= 1e12) AND (maximo IS NULL OR abs(maximo) <= 1e12)),
  CONSTRAINT ativo_campo_def_casas CHECK (casas IS NULL OR (tipo_dado = 'numero' AND casas BETWEEN 0 AND 4)),
  -- Lista fechada de formatos, nunca uma expressão escrita por quem configura.
  CONSTRAINT ativo_campo_def_formato CHECK (formato IS NULL OR (tipo_dado = 'texto' AND formato IN ('imei', 'mac', 'ipv4'))),
  CONSTRAINT ativo_campo_def_unidade CHECK (unidade IS NULL OR (tipo_dado IN ('numero', 'inteiro') AND unidade = btrim(unidade) AND length(unidade) BETWEEN 1 AND 12
                                                                AND unidade !~ '[[:cntrl:]]' AND unidade !~* '(€|\$|%|\meur\w*|\musd\M)')),
  CONSTRAINT ativo_campo_def_ordem CHECK (ordem BETWEEN 1 AND 999),
  CONSTRAINT ativo_campo_def_sem_segredo CHECK (NOT public.patrimonio_texto_segredo(chave) AND NOT public.patrimonio_texto_segredo(rotulo_pt)
                                             AND NOT public.patrimonio_texto_segredo(coalesce(rotulo_en, '')) AND NOT public.patrimonio_texto_segredo(coalesce(ajuda_pt, ''))
                                             AND NOT public.patrimonio_texto_segredo(coalesce(ajuda_en, '')))
);
-- Uma chave tem um só significado dentro do tipo, seja qual for o subtipo.
CREATE UNIQUE INDEX ativo_campo_def_chave_key ON public.ativo_campo_def (organization_id, grupo, (coalesce(tipo, '-')), chave);
CREATE INDEX idx_ativo_campo_def_tipo ON public.ativo_campo_def (organization_id, grupo, tipo);
CREATE INDEX idx_ativo_campo_def_subtipo ON public.ativo_campo_def (subtipo_id, organization_id) WHERE subtipo_id IS NOT NULL;
CREATE INDEX idx_ativo_campo_def_created_by ON public.ativo_campo_def (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX idx_ativo_campo_def_updated_by ON public.ativo_campo_def (updated_by) WHERE updated_by IS NOT NULL;

-- O histórico das definições e dos subtipos: só de acrescentar. Sem chave estrangeira para def_id nem para subtipo_id, para o apagado ficar no histórico; o
-- ator não leva chave estrangeira (o gatilho que recusa UPDATE bloquearia o ON DELETE SET NULL de um utilizador apagado): actor_auth_uid guarda quem foi.
CREATE TABLE public.ativo_campo_def_evento (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL,
  def_id          uuid,
  subtipo_id      uuid,
  tipo            text NOT NULL,
  campos          text[] NOT NULL DEFAULT '{}'::text[],
  actor           uuid,
  actor_auth_uid  uuid,
  em              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ativo_campo_def_evento_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.anew_organizations(id) ON DELETE RESTRICT,
  CONSTRAINT ativo_campo_def_evento_um_so CHECK (num_nonnulls(def_id, subtipo_id) = 1),
  CONSTRAINT ativo_campo_def_evento_tipo CHECK (tipo IN ('criado', 'alterado', 'desativado', 'reativado', 'apagado')),
  CONSTRAINT ativo_campo_def_evento_campos CHECK (cardinality(campos) <= 20 AND campos <@ ARRAY['grupo', 'tipo', 'subtipo_id', 'chave', 'rotulo_pt', 'rotulo_en', 'ajuda_pt', 'ajuda_en',
    'tipo_dado', 'opcoes', 'texto_max', 'minimo', 'maximo', 'casas', 'formato', 'unidade', 'obrigatorio', 'ordem', 'ativo']::text[])
);
CREATE INDEX idx_ativo_campo_def_evento_org ON public.ativo_campo_def_evento (organization_id, id DESC);

ALTER TABLE public.ativo_subtipo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_subtipo FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_campo_def ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_campo_def FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_campo_def_evento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ativo_campo_def_evento FORCE ROW LEVEL SECURITY;

-- Direitos: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela e sequência nova. Nada disto se lê nem escreve de fora.
REVOKE ALL ON TABLE public.ativo_subtipo FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.ativo_campo_def FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.ativo_campo_def_evento FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.ativo_campo_def_evento_id_seq FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.ativo_subtipo IS 'Subtipos de um tipo de ativo (impressora, monitor, tablet...), por organização: separam o que tem campos diferentes dentro do mesmo tipo. Só se escreve pelas rpc_ativo_subtipo_*. RLS FORCE, sem políticas e sem grants. Desde 20270132650000.';
COMMENT ON TABLE public.ativo_campo_def IS 'Definição dos campos por tipo de ativo (e subtipo opcional), por organização; os valores vivem em ativo.campos_tipo. Nenhuma chave, rótulo ou ajuda com nome de segredo ou de custo. Só se escreve pelas rpc_ativo_campo_def_*. RLS FORCE, sem políticas e sem grants. Desde 20270132650000.';
COMMENT ON TABLE public.ativo_campo_def_evento IS 'Histórico das definições de campos e dos subtipos: só de acrescentar (gatilho recusa UPDATE, DELETE e TRUNCATE). Sem chave estrangeira para a definição, para o apagado ficar no histórico. RLS FORCE, sem políticas e sem grants. Desde 20270132650000.';

-- O histórico só se acrescenta (a mesma função da P4).
CREATE TRIGGER trg_ativo_campo_def_evento_sem_alterar
  BEFORE UPDATE OR DELETE ON public.ativo_campo_def_evento
  FOR EACH ROW EXECUTE FUNCTION public.patrimonio_eventos_imutavel();
CREATE TRIGGER trg_ativo_campo_def_evento_sem_truncate
  BEFORE TRUNCATE ON public.ativo_campo_def_evento
  FOR EACH STATEMENT EXECUTE FUNCTION public.patrimonio_eventos_imutavel();

-- ------------------------------------------------------------------------------------------------ 3. as colunas novas em ativo
-- DEFAULT constante: não reescreve a tabela. O nome é campos_tipo (e não campos) porque rpc_ativo_alterar já devolve uma chave «campos» e ativo_eventos tem uma coluna campos.
ALTER TABLE public.ativo ADD COLUMN subtipo_id uuid, ADD COLUMN campos_tipo jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.ativo
  ADD CONSTRAINT ativo_subtipo_fkey FOREIGN KEY (subtipo_id, organization_id) REFERENCES public.ativo_subtipo(id, organization_id) ON DELETE RESTRICT,
  ADD CONSTRAINT ativo_campos_tipo CHECK (jsonb_typeof(campos_tipo) = 'object' AND octet_length(campos_tipo::text) <= 8192);
CREATE INDEX idx_ativo_subtipo ON public.ativo (organization_id, subtipo_id) WHERE subtipo_id IS NOT NULL;
COMMENT ON COLUMN public.ativo.subtipo_id IS 'O subtipo do ativo (do mesmo grupo e tipo; coerência confirmada por um gatilho diferido). Desde 20270132650000.';
COMMENT ON COLUMN public.ativo.campos_tipo IS 'Os valores dos campos por tipo (definidos em ativo_campo_def): {chave: valor}, no máximo 8 KB. Nunca guarda segredos nem custos. Escreve-se só por patrimonio_detalhes_aplicar. Desde 20270132650000.';

-- O subtipo é do mesmo grupo e tipo do ativo. Diferido: em rpc_ativo_alterar o tipo muda no UPDATE e o subtipo só se limpa a seguir.
-- SECURITY DEFINER (dona postgres, search_path vazio, sem EXECUTE para ninguém): o gatilho diferido corre no COMMIT com o papel activo nessa altura (authenticated,
-- pela PostgREST), que não tem direitos em ativo_subtipo (REVOKE ALL acima). Relê a linha VIVA: o evento diferido traz a versão do UPDATE em que foi posto em fila
-- (em rpc_ativo_alterar, o primeiro UPDATE tem o tipo novo e o subtipo antigo, e patrimonio_detalhes_aplicar limpa o subtipo a seguir).
CREATE FUNCTION public.patrimonio_subtipo_coerente()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_org     uuid;
  v_subtipo uuid;
  v_grupo   text;
  v_tipo    text;
BEGIN
  SELECT a.organization_id, a.subtipo_id, a.grupo, a.tipo INTO v_org, v_subtipo, v_grupo, v_tipo FROM public.ativo a WHERE a.id = NEW.id;
  IF NOT FOUND OR v_subtipo IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ativo_subtipo s
                  WHERE s.id = v_subtipo AND s.organization_id = v_org AND s.grupo = v_grupo AND s.tipo IS NOT DISTINCT FROM v_tipo) THEN
    RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = 'O subtipo não serve ao grupo e ao tipo do ativo.';
  END IF;
  RETURN NULL;
END
$$;
CREATE CONSTRAINT TRIGGER patrimonio_subtipo_coerente AFTER INSERT OR UPDATE OF subtipo_id, grupo, tipo ON public.ativo DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.patrimonio_subtipo_coerente();

-- ------------------------------------------------------------------------------------------------ 4. a validação (uma só regra para gravar valores e para apertar limites)
-- A coerência que as CHECK não fazem: as opções bem formadas e únicas, os limites por tipo de dado e o subtipo do mesmo grupo e tipo.
CREATE FUNCTION public.patrimonio_campo_def_validar(r public.ativo_campo_def)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_o      jsonb;
  v_k      text;
  v_chaves text[] := '{}'::text[];
BEGIN
  IF r.tipo_dado = 'lista' THEN
    FOR v_o IN SELECT jsonb_array_elements(r.opcoes) LOOP
      IF jsonb_typeof(v_o) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_o) k WHERE k NOT IN ('chave', 'rotulo_pt', 'rotulo_en', 'ativa')) THEN
        RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Cada opção tem chave, rótulo e se está ativa.';
      END IF;
      IF jsonb_typeof(v_o -> 'chave') <> 'string' OR (v_o ->> 'chave') !~ '^[a-z0-9][a-z0-9_]{0,39}$' THEN
        RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'A chave de uma opção: letras minúsculas, dígitos e _, até 40 caracteres.';
      END IF;
      IF jsonb_typeof(v_o -> 'rotulo_pt') <> 'string' OR (v_o ->> 'rotulo_pt') <> btrim(v_o ->> 'rotulo_pt') OR length(v_o ->> 'rotulo_pt') NOT BETWEEN 1 AND 60
         OR (v_o ->> 'rotulo_pt') ~ '[[:cntrl:]]' THEN
        RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O rótulo de uma opção: de 1 a 60 caracteres.';
      END IF;
      IF v_o ? 'rotulo_en' AND jsonb_typeof(v_o -> 'rotulo_en') <> 'null'
         AND (jsonb_typeof(v_o -> 'rotulo_en') <> 'string' OR (v_o ->> 'rotulo_en') <> btrim(v_o ->> 'rotulo_en') OR length(v_o ->> 'rotulo_en') NOT BETWEEN 1 AND 60
              OR (v_o ->> 'rotulo_en') ~ '[[:cntrl:]]') THEN
        RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O rótulo em inglês de uma opção: de 1 a 60 caracteres.';
      END IF;
      IF NOT (v_o ? 'ativa') OR jsonb_typeof(v_o -> 'ativa') <> 'boolean' THEN
        RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Cada opção diz se está ativa.';
      END IF;
      v_k := v_o ->> 'chave';
      IF v_k = ANY (v_chaves) THEN
        RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'As chaves das opções não se repetem.';
      END IF;
      IF public.patrimonio_texto_segredo(v_k) OR public.patrimonio_texto_segredo(v_o ->> 'rotulo_pt') OR public.patrimonio_texto_segredo(coalesce(v_o ->> 'rotulo_en', '')) THEN
        RAISE EXCEPTION 'ATV86' USING ERRCODE = 'P0001', DETAIL = 'Uma opção com nome de palavra-passe, PIN, chave, cartão ou custo.';
      END IF;
      v_chaves := v_chaves || v_k;
    END LOOP;
  END IF;
  IF r.tipo_dado = 'inteiro' AND ((r.minimo IS NOT NULL AND r.minimo <> trunc(r.minimo)) OR (r.maximo IS NOT NULL AND r.maximo <> trunc(r.maximo))) THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Os limites de um campo inteiro são números inteiros.';
  END IF;
  IF r.minimo IS NOT NULL AND r.maximo IS NOT NULL AND r.minimo > r.maximo THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O mínimo não pode ser maior do que o máximo.';
  END IF;
  IF r.subtipo_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ativo_subtipo s
                                               WHERE s.id = r.subtipo_id AND s.organization_id = r.organization_id AND s.grupo = r.grupo AND s.tipo IS NOT DISTINCT FROM r.tipo) THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O subtipo tem de ser do mesmo grupo e tipo do campo.';
  END IF;
END
$$;

CREATE FUNCTION public.patrimonio_campo_def_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM public.patrimonio_campo_def_validar(NEW);
  RETURN NEW;
END
$$;
CREATE TRIGGER trg_ativo_campo_def_guarda
  BEFORE INSERT OR UPDATE ON public.ativo_campo_def
  FOR EACH ROW EXECUTE FUNCTION public.patrimonio_campo_def_guarda();

-- A única regra de valor: devolve NULL se o valor serve ou 'ATVnn|motivo' se não. Usada por patrimonio_campos_aplicar (ao gravar) e por
-- rpc_ativo_campo_def_gravar (ao apertar limites: só passa se todos os valores guardados passarem). Não olha a «ativa» da definição nem a opção desativada.
CREATE FUNCTION public.patrimonio_campo_valor_validar(p_def public.ativo_campo_def, p_val jsonb)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_txt   text;
  v_n     numeric;
  v_d     date;
  v_casas integer;
BEGIN
  IF p_val IS NULL OR jsonb_typeof(p_val) = 'null' THEN
    RETURN NULL;
  END IF;
  IF p_def.tipo_dado = 'texto' THEN
    IF jsonb_typeof(p_val) <> 'string' THEN
      RETURN 'ATV87|tem de ser texto.';
    END IF;
    v_txt := btrim(p_val #>> '{}');
    IF length(v_txt) > coalesce(p_def.texto_max, 120) OR v_txt ~ '[[:cntrl:]]' THEN
      RETURN 'ATV87|no máximo ' || coalesce(p_def.texto_max, 120)::text || ' caracteres, sem caracteres de controlo.';
    END IF;
    IF public.patrimonio_valor_segredo(v_txt) THEN
      RETURN 'ATV86|parece uma chave de produto, uma chave de recuperação ou um número de cartão: não se guardam aqui.';
    END IF;
    IF p_def.formato = 'imei' AND v_txt !~ '^[0-9]{15}$' THEN
      RETURN 'ATV87|um IMEI tem 15 dígitos.';
    END IF;
    IF p_def.formato = 'mac' AND v_txt !~ '^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$' THEN
      RETURN 'ATV87|endereço MAC inválido.';
    END IF;
    IF p_def.formato = 'ipv4' AND v_txt !~ '^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$' THEN
      RETURN 'ATV87|endereço IPv4 inválido.';
    END IF;
    RETURN NULL;
  ELSIF p_def.tipo_dado IN ('numero', 'inteiro') THEN
    IF jsonb_typeof(p_val) <> 'number' THEN
      RETURN 'ATV87|tem de ser um número.';
    END IF;
    v_n := (p_val #>> '{}')::numeric;
    IF v_n < coalesce(p_def.minimo, 0) OR v_n > coalesce(p_def.maximo, 999999999) THEN
      RETURN 'ATV87|fora dos limites do campo.';
    END IF;
    IF p_def.tipo_dado = 'inteiro' THEN
      IF v_n <> trunc(v_n) THEN
        RETURN 'ATV87|tem de ser um número inteiro.';
      END IF;
    ELSE
      v_casas := coalesce(p_def.casas, 2);
      IF v_n <> round(v_n, v_casas) THEN
        RETURN 'ATV87|casas decimais a mais.';
      END IF;
    END IF;
    RETURN NULL;
  ELSIF p_def.tipo_dado = 'data' THEN
    IF jsonb_typeof(p_val) <> 'string' OR (p_val #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RETURN 'ATV87|data AAAA-MM-DD.';
    END IF;
    BEGIN
      v_d := (p_val #>> '{}')::date;
    EXCEPTION WHEN OTHERS THEN
      RETURN 'ATV87|a data não existe.';
    END;
    IF v_d < DATE '2000-01-01' OR v_d > DATE '2100-01-01' THEN
      RETURN 'ATV87|data fora do intervalo permitido.';
    END IF;
    RETURN NULL;
  ELSIF p_def.tipo_dado = 'sim_nao' THEN
    IF jsonb_typeof(p_val) <> 'boolean' THEN
      RETURN 'ATV87|tem de ser sim ou não.';
    END IF;
    RETURN NULL;
  ELSIF p_def.tipo_dado = 'lista' THEN
    IF jsonb_typeof(p_val) <> 'string' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_def.opcoes) o
                                                       WHERE o ->> 'chave' = (p_val #>> '{}') AND coalesce((o ->> 'ativa')::boolean, true)) THEN
      RETURN 'ATV87|tem de ser uma das opções ativas.';
    END IF;
    RETURN NULL;
  END IF;
  RETURN 'ATV87|tipo de dado desconhecido.';
END
$$;

-- Aplica as mudanças de campos_tipo a um ativo e devolve o campos_tipo novo. Lê as definições do tipo UMA vez (índice organization_id, grupo, tipo). Uma chave que
-- não existe no tipo, ou cujo subtipo não é o do ativo, dá ATV88; null (ou texto vazio) apaga QUALQUER chave guardada, mesmo a que já não existe neste tipo ou
-- não serve ao subtipo (é o que o ecrã manda ao mudar de tipo ou de subtipo: só os valores não nulos passam pelas validações); numa definição desativada o valor
-- guardado fica e só se pode apagar.
-- Depois corre sempre a coerência (todas as chaves do resultado são do tipo e do subtipo do ativo) e, com p_exigir, os obrigatórios (ATV89).
CREATE FUNCTION public.patrimonio_campos_aplicar(p_org uuid, p_grupo text, p_tipo text, p_subtipo_id uuid, p_atual jsonb, p_mudancas jsonb, p_exigir boolean)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v        jsonb := coalesce(p_atual, '{}'::jsonb);
  v_mud    jsonb;
  v_defs   jsonb;
  v_chave  text;
  v_raw    jsonb;
  v_defj   jsonb;
  v_def    public.ativo_campo_def;
  v_err    text;
  v_lista  text;
  v_vazio  boolean;
BEGIN
  IF p_mudancas IS NULL OR jsonb_typeof(p_mudancas) = 'null' THEN
    v_mud := '{}'::jsonb;
  ELSIF jsonb_typeof(p_mudancas) <> 'object' THEN
    RAISE EXCEPTION 'ATV87' USING ERRCODE = 'P0001', DETAIL = 'campos_tipo: tem de ser um objeto.';
  ELSE
    v_mud := p_mudancas;
  END IF;
  IF v = '{}'::jsonb AND v_mud = '{}'::jsonb AND NOT coalesce(p_exigir, false) THEN
    RETURN v;
  END IF;

  SELECT coalesce(jsonb_object_agg(d.chave, to_jsonb(d)), '{}'::jsonb) INTO v_defs
    FROM public.ativo_campo_def d
   WHERE d.organization_id = p_org AND d.grupo = p_grupo AND d.tipo IS NOT DISTINCT FROM p_tipo;

  FOR v_chave, v_raw IN SELECT k.key, k.value FROM jsonb_each(v_mud) k LOOP
    v_vazio := jsonb_typeof(v_raw) = 'null' OR (jsonb_typeof(v_raw) = 'string' AND btrim(v_raw #>> '{}') = '');
    IF v_vazio AND v ? v_chave THEN
      v := v - v_chave;
      CONTINUE;
    END IF;
    v_defj := v_defs -> v_chave;
    IF v_defj IS NULL THEN
      RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = v_chave || ': este campo não existe neste tipo de ativo.';
    END IF;
    v_def := jsonb_populate_record(NULL::public.ativo_campo_def, v_defj);
    IF v_def.subtipo_id IS NOT NULL AND v_def.subtipo_id IS DISTINCT FROM p_subtipo_id THEN
      RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = v_chave || ': este campo não serve ao subtipo do ativo.';
    END IF;
    IF v_vazio THEN
      CONTINUE;
    END IF;
    IF NOT v_def.ativo THEN
      RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = v_chave || ': o campo está desativado: só se pode apagar o valor.';
    END IF;
    v_err := public.patrimonio_campo_valor_validar(v_def, v_raw);
    IF v_err IS NOT NULL THEN
      RAISE EXCEPTION USING MESSAGE = split_part(v_err, '|', 1), ERRCODE = 'P0001', DETAIL = v_chave || ': ' || split_part(v_err, '|', 2);
    END IF;
    v := jsonb_set(v, ARRAY[v_chave], CASE WHEN v_def.tipo_dado = 'texto' THEN to_jsonb(btrim(v_raw #>> '{}')) ELSE v_raw END, true);
  END LOOP;

  -- A coerência corre sempre: o tipo ou o subtipo podem ter mudado noutro campo.
  FOR v_chave IN SELECT jsonb_object_keys(v) LOOP
    v_defj := v_defs -> v_chave;
    IF v_defj IS NULL OR ((v_defj ->> 'subtipo_id') IS NOT NULL AND (v_defj ->> 'subtipo_id')::uuid IS DISTINCT FROM p_subtipo_id) THEN
      v_lista := concat_ws(', ', v_lista, v_chave);
    END IF;
  END LOOP;
  IF v_lista IS NOT NULL THEN
    RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = v_lista || ': apague estes valores antes de mudar o tipo ou o subtipo.';
  END IF;

  IF coalesce(p_exigir, false) THEN
    FOR v_chave, v_defj IN SELECT k.key, k.value FROM jsonb_each(v_defs) k ORDER BY (k.value ->> 'ordem')::integer, k.key LOOP
      IF coalesce((v_defj ->> 'ativo')::boolean, false) AND coalesce((v_defj ->> 'obrigatorio')::boolean, false)
         AND ((v_defj ->> 'subtipo_id') IS NULL OR (v_defj ->> 'subtipo_id')::uuid IS NOT DISTINCT FROM p_subtipo_id)
         AND NOT (v ? v_chave) THEN
        RAISE EXCEPTION 'ATV89' USING ERRCODE = 'P0001', DETAIL = v_chave || ': campo obrigatório.';
      END IF;
    END LOOP;
  END IF;

  IF octet_length(v::text) > 8192 THEN
    RAISE EXCEPTION 'ATV87' USING ERRCODE = 'P0001', DETAIL = 'campos_tipo: no máximo 8 KB de valores.';
  END IF;
  RETURN v;
END
$$;

-- O histórico das definições e dos subtipos (só de acrescentar).
CREATE FUNCTION public.patrimonio_campo_evento(p_org uuid, p_def_id uuid, p_subtipo_id uuid, p_tipo text, p_actor uuid, p_campos text[])
RETURNS void
LANGUAGE sql
SET search_path = ''
AS $$
  INSERT INTO public.ativo_campo_def_evento (organization_id, def_id, subtipo_id, tipo, campos, actor, actor_auth_uid)
  VALUES (p_org, p_def_id, p_subtipo_id, p_tipo, coalesce(p_campos, '{}'::text[]), p_actor, auth.uid())
$$;

-- ------------------------------------------------------------------------------------------------ 5. os campos e subtipos sugeridos (uma só fonte)
CREATE FUNCTION public.patrimonio_campos_sugeridos()
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT $sug${"subtipos":[{"grupo":"pessoa","tipo":"portatil","chave":"portatil","rotulo_pt":"Portátil","rotulo_en":"Laptop","ordem":10},{"grupo":"pessoa","tipo":"portatil","chave":"tablet","rotulo_pt":"Tablet","rotulo_en":"Tablet","ordem":20},{"grupo":"pessoa","tipo":"portatil","chave":"pc_fixo","rotulo_pt":"PC fixo","rotulo_en":"Desktop PC","ordem":30},{"grupo":"estrutura","tipo":"eletronica","chave":"impressora","rotulo_pt":"Impressora","rotulo_en":"Printer","ordem":10},{"grupo":"estrutura","tipo":"eletronica","chave":"monitor","rotulo_pt":"Monitor","rotulo_en":"Monitor","ordem":20},{"grupo":"estrutura","tipo":"eletronica","chave":"servidor","rotulo_pt":"Servidor","rotulo_en":"Server","ordem":30},{"grupo":"estrutura","tipo":"eletronica","chave":"rede","rotulo_pt":"Rede","rotulo_en":"Network","ordem":40},{"grupo":"estrutura","tipo":"eletronica","chave":"projetor","rotulo_pt":"Projetor","rotulo_en":"Projector","ordem":50},{"grupo":"estrutura","tipo":"eletronica","chave":"outro","rotulo_pt":"Outro","rotulo_en":"Other","ordem":60},{"grupo":"servico","tipo":null,"chave":"limpeza","rotulo_pt":"Limpeza","rotulo_en":"Cleaning","ordem":10},{"grupo":"servico","tipo":null,"chave":"armazem","rotulo_pt":"Armazém","rotulo_en":"Warehouse","ordem":20},{"grupo":"servico","tipo":null,"chave":"obra","rotulo_pt":"Obra","rotulo_en":"Construction","ordem":30}],"campos":[{"grupo":"pessoa","tipo":"telemovel","subtipo":null,"chave":"imei_2","rotulo_pt":"IMEI 2 (dual SIM)","rotulo_en":"IMEI 2 (dual SIM)","tipo_dado":"texto","ordem":10,"formato":"imei","texto_max":15},{"grupo":"pessoa","tipo":"telemovel","subtipo":null,"chave":"armazenamento_gb","rotulo_pt":"Armazenamento","rotulo_en":"Storage","tipo_dado":"inteiro","ordem":20,"unidade":"GB","minimo":1,"maximo":4096},{"grupo":"pessoa","tipo":"telemovel","subtipo":null,"chave":"cor","rotulo_pt":"Cor","rotulo_en":"Colour","tipo_dado":"texto","ordem":30,"texto_max":40},{"grupo":"pessoa","tipo":"telemovel","subtipo":null,"chave":"sistema","rotulo_pt":"Sistema","rotulo_en":"Operating system","tipo_dado":"lista","ordem":40,"opcoes":[{"chave":"android","rotulo_pt":"Android","rotulo_en":"Android","ativa":true},{"chave":"ios","rotulo_pt":"iOS","rotulo_en":"iOS","ativa":true},{"chave":"outro","rotulo_pt":"Outro","rotulo_en":"Other","ativa":true}]},{"grupo":"pessoa","tipo":"telemovel","subtipo":null,"chave":"esim","rotulo_pt":"eSIM","rotulo_en":"eSIM","tipo_dado":"sim_nao","ordem":50},{"grupo":"pessoa","tipo":"telemovel","subtipo":null,"chave":"capa_pelicula","rotulo_pt":"Capa e película","rotulo_en":"Case and screen protector","tipo_dado":"sim_nao","ordem":60},{"grupo":"pessoa","tipo":"portatil","subtipo":null,"chave":"processador","rotulo_pt":"Processador","rotulo_en":"Processor","tipo_dado":"texto","ordem":10,"texto_max":80},{"grupo":"pessoa","tipo":"portatil","subtipo":null,"chave":"ecra_polegadas","rotulo_pt":"Ecrã","rotulo_en":"Screen","tipo_dado":"numero","ordem":20,"unidade":"pol.","casas":1,"minimo":7,"maximo":49},{"grupo":"pessoa","tipo":"portatil","subtipo":null,"chave":"mac_address","rotulo_pt":"Endereço MAC","rotulo_en":"MAC address","tipo_dado":"texto","ordem":30,"formato":"mac","texto_max":17},{"grupo":"pessoa","tipo":"portatil","subtipo":null,"chave":"carregador","rotulo_pt":"Carregador incluído","rotulo_en":"Charger included","tipo_dado":"sim_nao","ordem":40},{"grupo":"pessoa","tipo":"portatil","subtipo":null,"chave":"disco_encriptado","rotulo_pt":"Disco encriptado (BitLocker/FileVault)","rotulo_en":"Disk encrypted (BitLocker/FileVault)","tipo_dado":"sim_nao","ordem":50},{"grupo":"pessoa","tipo":"portatil","subtipo":null,"chave":"teclado","rotulo_pt":"Teclado","rotulo_en":"Keyboard","tipo_dado":"lista","ordem":60,"opcoes":[{"chave":"pt","rotulo_pt":"Português","rotulo_en":"Portuguese","ativa":true},{"chave":"es","rotulo_pt":"Espanhol","rotulo_en":"Spanish","ativa":true},{"chave":"us","rotulo_pt":"Americano","rotulo_en":"US","ativa":true},{"chave":"outro","rotulo_pt":"Outro","rotulo_en":"Other","ativa":true}]},{"grupo":"pessoa","tipo":"portatil","subtipo":"tablet","chave":"imei_dados","rotulo_pt":"IMEI (dados móveis)","rotulo_en":"IMEI (mobile data)","tipo_dado":"texto","ordem":70,"formato":"imei","texto_max":15},{"grupo":"estrutura","tipo":"eletronica","subtipo":"impressora","chave":"tecnologia","rotulo_pt":"Tecnologia","rotulo_en":"Technology","tipo_dado":"lista","ordem":10,"opcoes":[{"chave":"laser","rotulo_pt":"Laser","rotulo_en":"Laser","ativa":true},{"chave":"jato_de_tinta","rotulo_pt":"Jato de tinta","rotulo_en":"Inkjet","ativa":true},{"chave":"termica","rotulo_pt":"Térmica","rotulo_en":"Thermal","ativa":true}]},{"grupo":"estrutura","tipo":"eletronica","subtipo":"impressora","chave":"a_cores","rotulo_pt":"A cores","rotulo_en":"Colour","tipo_dado":"sim_nao","ordem":20},{"grupo":"estrutura","tipo":"eletronica","subtipo":"impressora","chave":"multifuncoes","rotulo_pt":"Multifunções","rotulo_en":"Multifunction","tipo_dado":"sim_nao","ordem":30},{"grupo":"estrutura","tipo":"eletronica","subtipo":"impressora","chave":"ligacao","rotulo_pt":"Ligação","rotulo_en":"Connection","tipo_dado":"lista","ordem":40,"opcoes":[{"chave":"usb","rotulo_pt":"USB","rotulo_en":"USB","ativa":true},{"chave":"rede","rotulo_pt":"Rede","rotulo_en":"Network","ativa":true},{"chave":"wifi","rotulo_pt":"Wi-Fi","rotulo_en":"Wi-Fi","ativa":true}]},{"grupo":"estrutura","tipo":"eletronica","subtipo":"impressora","chave":"contador_paginas","rotulo_pt":"Contador de páginas","rotulo_en":"Page counter","tipo_dado":"inteiro","ordem":50,"minimo":0,"maximo":100000000},{"grupo":"estrutura","tipo":"eletronica","subtipo":"impressora","chave":"consumivel_ref","rotulo_pt":"Referência do toner ou tinteiro","rotulo_en":"Toner or ink cartridge reference","tipo_dado":"texto","ordem":60,"texto_max":60},{"grupo":"estrutura","tipo":"eletronica","subtipo":"monitor","chave":"polegadas","rotulo_pt":"Tamanho","rotulo_en":"Size","tipo_dado":"numero","ordem":70,"unidade":"pol.","casas":1,"minimo":5,"maximo":120},{"grupo":"estrutura","tipo":"eletronica","subtipo":"monitor","chave":"resolucao","rotulo_pt":"Resolução","rotulo_en":"Resolution","tipo_dado":"lista","ordem":80,"opcoes":[{"chave":"full_hd","rotulo_pt":"Full HD","rotulo_en":"Full HD","ativa":true},{"chave":"2k","rotulo_pt":"2K","rotulo_en":"2K","ativa":true},{"chave":"4k","rotulo_pt":"4K","rotulo_en":"4K","ativa":true},{"chave":"outra","rotulo_pt":"Outra","rotulo_en":"Other","ativa":true}]},{"grupo":"estrutura","tipo":"eletronica","subtipo":"monitor","chave":"entradas","rotulo_pt":"Entradas","rotulo_en":"Inputs","tipo_dado":"texto","ordem":90,"texto_max":60},{"grupo":"estrutura","tipo":"eletronica","subtipo":null,"chave":"endereco_ip","rotulo_pt":"Endereço IP","rotulo_en":"IP address","tipo_dado":"texto","ordem":100,"formato":"ipv4","texto_max":15},{"grupo":"estrutura","tipo":"eletronica","subtipo":null,"chave":"mac_address","rotulo_pt":"Endereço MAC","rotulo_en":"MAC address","tipo_dado":"texto","ordem":110,"formato":"mac","texto_max":17},{"grupo":"estrutura","tipo":"eletronica","subtipo":null,"chave":"localizacao_rack","rotulo_pt":"Localização no rack","rotulo_en":"Rack location","tipo_dado":"texto","ordem":120,"texto_max":40},{"grupo":"pessoa","tipo":"ferramentas","subtipo":null,"chave":"alimentacao","rotulo_pt":"Alimentação","rotulo_en":"Power supply","tipo_dado":"lista","ordem":10,"opcoes":[{"chave":"bateria","rotulo_pt":"Bateria","rotulo_en":"Battery","ativa":true},{"chave":"corrente","rotulo_pt":"Corrente","rotulo_en":"Mains","ativa":true},{"chave":"ar_comprimido","rotulo_pt":"Ar comprimido","rotulo_en":"Compressed air","ativa":true},{"chave":"manual","rotulo_pt":"Manual","rotulo_en":"Manual","ativa":true}]},{"grupo":"pessoa","tipo":"ferramentas","subtipo":null,"chave":"voltagem_v","rotulo_pt":"Voltagem","rotulo_en":"Voltage","tipo_dado":"numero","ordem":20,"unidade":"V","casas":1,"minimo":0,"maximo":1000},{"grupo":"pessoa","tipo":"ferramentas","subtipo":null,"chave":"bateria_ah","rotulo_pt":"Bateria","rotulo_en":"Battery","tipo_dado":"numero","ordem":30,"unidade":"Ah","casas":1,"minimo":0,"maximo":1000},{"grupo":"pessoa","tipo":"ferramentas","subtipo":null,"chave":"mala","rotulo_pt":"Com mala","rotulo_en":"With case","tipo_dado":"sim_nao","ordem":40},{"grupo":"servico","tipo":null,"subtipo":null,"chave":"potencia_w","rotulo_pt":"Potência","rotulo_en":"Power","tipo_dado":"numero","ordem":10,"unidade":"W","casas":0,"minimo":0,"maximo":1000000},{"grupo":"servico","tipo":null,"subtipo":null,"chave":"alimentacao","rotulo_pt":"Alimentação","rotulo_en":"Power supply","tipo_dado":"lista","ordem":20,"opcoes":[{"chave":"230v","rotulo_pt":"230 V","rotulo_en":"230 V","ativa":true},{"chave":"400v","rotulo_pt":"400 V","rotulo_en":"400 V","ativa":true},{"chave":"bateria","rotulo_pt":"Bateria","rotulo_en":"Battery","ativa":true},{"chave":"gasolina","rotulo_pt":"Gasolina","rotulo_en":"Petrol","ativa":true},{"chave":"gasoleo","rotulo_pt":"Gasóleo","rotulo_en":"Diesel","ativa":true},{"chave":"ar_comprimido","rotulo_pt":"Ar comprimido","rotulo_en":"Compressed air","ativa":true}]},{"grupo":"servico","tipo":null,"subtipo":null,"chave":"peso_kg","rotulo_pt":"Peso","rotulo_en":"Weight","tipo_dado":"numero","ordem":30,"unidade":"kg","casas":1,"minimo":0,"maximo":100000},{"grupo":"servico","tipo":null,"subtipo":null,"chave":"ano_fabrico","rotulo_pt":"Ano de fabrico","rotulo_en":"Year of manufacture","tipo_dado":"inteiro","ordem":40,"minimo":1950,"maximo":2100},{"grupo":"servico","tipo":null,"subtipo":null,"chave":"marcacao_ce","rotulo_pt":"Marcação CE","rotulo_en":"CE marking","tipo_dado":"sim_nao","ordem":50},{"grupo":"estrutura","tipo":"mobiliario","subtipo":null,"chave":"material","rotulo_pt":"Material","rotulo_en":"Material","tipo_dado":"lista","ordem":10,"opcoes":[{"chave":"madeira","rotulo_pt":"Madeira","rotulo_en":"Wood","ativa":true},{"chave":"metal","rotulo_pt":"Metal","rotulo_en":"Metal","ativa":true},{"chave":"plastico","rotulo_pt":"Plástico","rotulo_en":"Plastic","ativa":true},{"chave":"vidro","rotulo_pt":"Vidro","rotulo_en":"Glass","ativa":true},{"chave":"misto","rotulo_pt":"Misto","rotulo_en":"Mixed","ativa":true}]},{"grupo":"estrutura","tipo":"mobiliario","subtipo":null,"chave":"dimensoes_cm","rotulo_pt":"Dimensões (L x P x A)","rotulo_en":"Dimensions (W x D x H)","tipo_dado":"texto","ordem":20,"texto_max":40},{"grupo":"estrutura","tipo":"mobiliario","subtipo":null,"chave":"cor","rotulo_pt":"Cor","rotulo_en":"Colour","tipo_dado":"texto","ordem":30,"texto_max":40},{"grupo":"estrutura","tipo":"instalacoes","subtipo":null,"chave":"area_m2","rotulo_pt":"Área","rotulo_en":"Area","tipo_dado":"numero","ordem":10,"unidade":"m²","casas":1,"minimo":0,"maximo":10000000},{"grupo":"estrutura","tipo":"instalacoes","subtipo":null,"chave":"potencia_contratada_kva","rotulo_pt":"Potência contratada","rotulo_en":"Contracted power","tipo_dado":"numero","ordem":20,"unidade":"kVA","casas":1,"minimo":0,"maximo":100000},{"grupo":"estrutura","tipo":"instalacoes","subtipo":null,"chave":"certificado_energetico","rotulo_pt":"Certificado energético","rotulo_en":"Energy certificate","tipo_dado":"lista","ordem":30,"opcoes":[{"chave":"a_mais","rotulo_pt":"A+","rotulo_en":"A+","ativa":true},{"chave":"a","rotulo_pt":"A","rotulo_en":"A","ativa":true},{"chave":"b","rotulo_pt":"B","rotulo_en":"B","ativa":true},{"chave":"b_menos","rotulo_pt":"B-","rotulo_en":"B-","ativa":true},{"chave":"c","rotulo_pt":"C","rotulo_en":"C","ativa":true},{"chave":"d","rotulo_pt":"D","rotulo_en":"D","ativa":true},{"chave":"e","rotulo_pt":"E","rotulo_en":"E","ativa":true},{"chave":"f","rotulo_pt":"F","rotulo_en":"F","ativa":true}]},{"grupo":"estrutura","tipo":"instalacoes","subtipo":null,"chave":"alvara_utilizacao","rotulo_pt":"Alvará de utilização","rotulo_en":"Occupancy permit","tipo_dado":"texto","ordem":40,"texto_max":60}]}$sug$::jsonb
$$;

-- Insere os subtipos e campos sugeridos que faltam (ON CONFLICT DO NOTHING pela chave): nunca altera o que a organização já mudou. Nenhum é obrigatório.
-- Devolve quantos inseriu. Um campo ligado a um subtipo que a organização apagou fica de fora (nunca alarga o âmbito).
CREATE FUNCTION public.patrimonio_campos_sugeridos_inserir(p_org uuid, p_actor uuid)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_sug    jsonb := public.patrimonio_campos_sugeridos();
  v_s      jsonb;
  v_n_sub  integer := 0;
  v_n_cam  integer := 0;
  v_id     uuid;
  v_sub    uuid;
BEGIN
  FOR v_s IN SELECT jsonb_array_elements(v_sug -> 'subtipos') LOOP
    v_id := NULL;
    INSERT INTO public.ativo_subtipo (organization_id, grupo, tipo, chave, rotulo_pt, rotulo_en, ordem, created_by, updated_by)
    VALUES (p_org, v_s ->> 'grupo', v_s ->> 'tipo', v_s ->> 'chave', v_s ->> 'rotulo_pt', v_s ->> 'rotulo_en', (v_s ->> 'ordem')::smallint, p_actor, p_actor)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
      v_n_sub := v_n_sub + 1;
      PERFORM public.patrimonio_campo_evento(p_org, NULL, v_id, 'criado', p_actor, ARRAY['chave']::text[]);
    END IF;
  END LOOP;
  FOR v_s IN SELECT jsonb_array_elements(v_sug -> 'campos') LOOP
    v_sub := NULL;
    IF (v_s ->> 'subtipo') IS NOT NULL THEN
      SELECT st.id INTO v_sub FROM public.ativo_subtipo st
       WHERE st.organization_id = p_org AND st.grupo = v_s ->> 'grupo' AND st.tipo IS NOT DISTINCT FROM (v_s ->> 'tipo') AND st.chave = v_s ->> 'subtipo';
      IF v_sub IS NULL THEN
        CONTINUE;
      END IF;
    END IF;
    v_id := NULL;
    INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, subtipo_id, chave, rotulo_pt, rotulo_en, tipo_dado, opcoes, texto_max, minimo, maximo, casas, formato, unidade,
                                        obrigatorio, ordem, created_by, updated_by)
    VALUES (p_org, v_s ->> 'grupo', v_s ->> 'tipo', v_sub, v_s ->> 'chave', v_s ->> 'rotulo_pt', v_s ->> 'rotulo_en', v_s ->> 'tipo_dado', v_s -> 'opcoes',
            (v_s ->> 'texto_max')::smallint, (v_s ->> 'minimo')::numeric, (v_s ->> 'maximo')::numeric, (v_s ->> 'casas')::smallint, v_s ->> 'formato', v_s ->> 'unidade',
            false, (v_s ->> 'ordem')::smallint, p_actor, p_actor)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN
      v_n_cam := v_n_cam + 1;
      PERFORM public.patrimonio_campo_evento(p_org, v_id, NULL, 'criado', p_actor, ARRAY['chave']::text[]);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('subtipos', v_n_sub, 'campos', v_n_cam);
END
$$;

-- ------------------------------------------------------------------------------------------------ 6. direitos das funções internas
-- O pg_default_acl dá EXECUTE a anon, authenticated e service_role a toda a função nova: as internas não se chamam de fora.
REVOKE ALL ON FUNCTION public.patrimonio_texto_segredo(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_valor_segredo(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_chaves_reservadas() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campos_fixos(text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campo_def_validar(public.ativo_campo_def) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campo_def_guarda() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campo_valor_validar(public.ativo_campo_def, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campos_aplicar(uuid, text, text, uuid, jsonb, jsonb, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_subtipo_coerente() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campo_evento(uuid, uuid, uuid, text, uuid, text[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campos_sugeridos() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_campos_sugeridos_inserir(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ 7. as RPC
-- Ler: os subtipos e as definições da organização (ativas e desativadas), as chaves fixas de cada tipo e, só com ativos.campos.config, quantos ativos têm valor
-- em cada definição e em cada opção (uma passagem pelos ativos com valores, no máximo 2000).
CREATE FUNCTION public.rpc_patrimonio_campos_ler(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cfg boolean;
  v_sub jsonb;
  v_def jsonb;
  v_uso jsonb := '[]'::jsonb;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.view');
  v_cfg := public.patrimonio_pode(p_organization_id, 'ativos.campos.config');

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'grupo', s.grupo, 'tipo', s.tipo, 'chave', s.chave, 'rotulo_pt', s.rotulo_pt, 'rotulo_en', s.rotulo_en,
                                               'ordem', s.ordem, 'ativo', s.ativo) ORDER BY s.grupo, s.tipo NULLS FIRST, s.ordem, s.chave), '[]'::jsonb)
    INTO v_sub
    FROM public.ativo_subtipo s
   WHERE s.organization_id = p_organization_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'grupo', d.grupo, 'tipo', d.tipo, 'subtipo_id', d.subtipo_id, 'chave', d.chave, 'rotulo_pt', d.rotulo_pt,
                                               'rotulo_en', d.rotulo_en, 'ajuda_pt', d.ajuda_pt, 'ajuda_en', d.ajuda_en, 'tipo_dado', d.tipo_dado, 'opcoes', d.opcoes,
                                               'texto_max', d.texto_max, 'minimo', d.minimo, 'maximo', d.maximo, 'casas', d.casas, 'formato', d.formato,
                                               'unidade', d.unidade, 'obrigatorio', d.obrigatorio, 'ordem', d.ordem, 'ativo', d.ativo)
                           ORDER BY d.grupo, d.tipo NULLS FIRST, d.ordem, d.chave), '[]'::jsonb)
    INTO v_def
    FROM public.ativo_campo_def d
   WHERE d.organization_id = p_organization_id;

  IF v_cfg THEN
    WITH sel AS (
      SELECT a.grupo, a.tipo, a.campos_tipo
        FROM public.ativo a
       WHERE a.organization_id = p_organization_id AND a.campos_tipo <> '{}'::jsonb
       LIMIT 2000
    ), u AS (
      SELECT s.grupo, s.tipo, k.key AS chave, k.value AS valor
        FROM sel s CROSS JOIN LATERAL jsonb_each(s.campos_tipo) k
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('def_id', d.id, 'n', x.n, 'opcoes', y.opc)), '[]'::jsonb)
      INTO v_uso
      FROM public.ativo_campo_def d
      CROSS JOIN LATERAL (SELECT count(*)::integer AS n FROM u WHERE u.grupo = d.grupo AND u.tipo IS NOT DISTINCT FROM d.tipo AND u.chave = d.chave) x
      CROSS JOIN LATERAL (SELECT coalesce(jsonb_object_agg(o.v, o.c), '{}'::jsonb) AS opc
                            FROM (SELECT u2.valor #>> '{}' AS v, count(*)::integer AS c
                                    FROM u u2
                                   WHERE d.tipo_dado = 'lista' AND u2.grupo = d.grupo AND u2.tipo IS NOT DISTINCT FROM d.tipo AND u2.chave = d.chave
                                   GROUP BY 1) o) y
     WHERE d.organization_id = p_organization_id;
  END IF;

  RETURN jsonb_build_object(
    'subtipos', v_sub,
    'defs', v_def,
    'fixos', (SELECT jsonb_object_agg(f.g || '/' || coalesce(f.t, '-'), to_jsonb(public.patrimonio_campos_fixos(f.g, f.t)))
                FROM (VALUES ('pessoa', 'telemovel'), ('pessoa', 'portatil'), ('pessoa', 'ferramentas'), ('pessoa', 'outro'),
                             ('estrutura', 'instalacoes'), ('estrutura', 'mobiliario'), ('estrutura', 'eletronica'), ('estrutura', 'outro'),
                             ('servico', NULL::text)) AS f(g, t)),
    'pode_configurar', v_cfg,
    'uso', v_uso);
END
$$;

-- «Editar características» do detalhe: grava o subtipo e os valores de um ativo. ativos.edit, SEM exigir ativos.custos.view (estes campos nunca têm custos: a regra
-- do segredo recusa-os). Os valores não mudados mantêm-se; null apaga. Um só evento «alterado».
CREATE FUNCTION public.rpc_ativo_campos_gravar(p_ativo_id uuid, p_organization_id uuid, p_subtipo_id uuid, p_campos jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor  uuid;
  v_atual  public.ativo;
  v_campos text[];
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  SELECT * INTO v_atual FROM public.ativo a WHERE a.id = p_ativo_id AND a.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  IF v_atual.estado <> 'ativo' THEN
    RAISE EXCEPTION 'ATV15' USING ERRCODE = 'P0001', DETAIL = 'Este ativo está desativado. Reative-o antes de o alterar.';
  END IF;
  v_campos := public.patrimonio_detalhes_aplicar(p_organization_id, p_ativo_id, v_actor,
                                                 jsonb_build_object('subtipo_id', p_subtipo_id, 'campos_tipo', p_campos), false);
  IF cardinality(v_campos) = 0 THEN
    RETURN jsonb_build_object('id', p_ativo_id, 'alterado', false, 'campos', '[]'::jsonb);
  END IF;
  PERFORM public.ativos_evento(p_organization_id, p_ativo_id, 'alterado', v_actor, NULL, v_campos);
  RETURN jsonb_build_object('id', p_ativo_id, 'alterado', true, 'campos', to_jsonb(v_campos));
END
$$;

-- Cria (p_id nulo) ou altera uma definição de campo, com lista fechada de chaves. Chave, grupo, tipo, subtipo e tipo de dado só mudam enquanto nenhum ativo tiver
-- valor (ATV90). Apertar limites (texto_max, minimo, maximo, casas, formato) só se todos os valores guardados passarem (ATV90 com o número de ativos); tirar uma
-- opção usada também. Ligar o obrigatório não recusa: devolve quantos ativos ficam incompletos. Regista o evento.
CREATE FUNCTION public.rpc_ativo_campo_def_gravar(p_id uuid, p_organization_id uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_chaves constant text[] := ARRAY['grupo', 'tipo', 'subtipo_id', 'chave', 'rotulo_pt', 'rotulo_en', 'ajuda_pt', 'ajuda_en', 'tipo_dado', 'opcoes', 'texto_max',
                                    'minimo', 'maximo', 'casas', 'formato', 'unidade', 'obrigatorio', 'ativo', 'ordem'];
  v_actor  uuid;
  v_k      text;
  v_a      public.ativo_campo_def;
  v_n      public.ativo_campo_def;
  v_novo   boolean := p_id IS NULL;
  v_campos text[];
  v_uso    integer := 0;
  v_falham integer;
  v_inc    integer := 0;
  v_con    text;
  v_evento text;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.campos.config');
  IF jsonb_typeof(p_dados) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Os dados do campo vêm num objeto.';
  END IF;
  FOR v_k IN SELECT jsonb_object_keys(p_dados) LOOP
    IF NOT (v_k = ANY (c_chaves)) THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Há um dado do campo que não existe.';
    END IF;
  END LOOP;

  IF v_novo THEN
    v_a := jsonb_populate_record(NULL::public.ativo_campo_def, jsonb_build_object('id', gen_random_uuid(), 'organization_id', p_organization_id, 'obrigatorio', false, 'ativo', true));
  ELSE
    SELECT * INTO v_a FROM public.ativo_campo_def d WHERE d.id = p_id AND d.organization_id = p_organization_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O campo não existe.';
    END IF;
  END IF;
  BEGIN
    v_n := jsonb_populate_record(v_a, p_dados);
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Um dos dados do campo não tem o formato certo.';
  END;
  IF v_n.grupo IS NULL OR v_n.chave IS NULL OR v_n.rotulo_pt IS NULL OR v_n.tipo_dado IS NULL OR v_n.obrigatorio IS NULL OR v_n.ativo IS NULL THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O campo precisa de grupo, chave, rótulo e tipo de dado.';
  END IF;

  IF v_novo THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('ativo_campo_def:' || p_organization_id::text || ':' || v_n.grupo || ':' || coalesce(v_n.tipo, '-'), 0));
    SELECT count(*)::integer INTO v_uso FROM public.ativo_campo_def d
     WHERE d.organization_id = p_organization_id AND d.grupo = v_n.grupo AND d.tipo IS NOT DISTINCT FROM v_n.tipo;
    IF v_uso >= 60 THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'No máximo 60 campos por tipo de ativo.';
    END IF;
    v_n.ordem := coalesce(v_n.ordem, least(coalesce((SELECT max(d.ordem) FROM public.ativo_campo_def d
                                                      WHERE d.organization_id = p_organization_id AND d.grupo = v_n.grupo AND d.tipo IS NOT DISTINCT FROM v_n.tipo), 0) + 1, 999));
  ELSE
    -- O que se guardou ao abrir: chave e âmbito só mudam sem valores; limites só apertam se os valores couberem.
    SELECT count(*)::integer INTO v_uso FROM public.ativo a
     WHERE a.organization_id = p_organization_id AND a.grupo = v_a.grupo AND a.tipo IS NOT DISTINCT FROM v_a.tipo AND a.campos_tipo ? v_a.chave;
    IF v_uso > 0 AND (v_n.chave, v_n.grupo, v_n.tipo, v_n.subtipo_id, v_n.tipo_dado) IS DISTINCT FROM (v_a.chave, v_a.grupo, v_a.tipo, v_a.subtipo_id, v_a.tipo_dado) THEN
      RAISE EXCEPTION 'ATV90' USING ERRCODE = 'P0001', DETAIL = 'A chave, o tipo, o subtipo e o tipo de dado só mudam enquanto nenhum ativo tiver valor (há ' || v_uso::text || '). Desative o campo e crie outro.';
    END IF;
    IF v_uso > 0 AND v_n.tipo_dado <> 'lista'
       AND (v_n.texto_max, v_n.minimo, v_n.maximo, v_n.casas, v_n.formato) IS DISTINCT FROM (v_a.texto_max, v_a.minimo, v_a.maximo, v_a.casas, v_a.formato) THEN
      SELECT count(*)::integer INTO v_falham FROM public.ativo a
       WHERE a.organization_id = p_organization_id AND a.grupo = v_a.grupo AND a.tipo IS NOT DISTINCT FROM v_a.tipo AND a.campos_tipo ? v_a.chave
         AND public.patrimonio_campo_valor_validar(v_n, a.campos_tipo -> v_a.chave) IS NOT NULL;
      IF v_falham > 0 THEN
        RAISE EXCEPTION 'ATV90' USING ERRCODE = 'P0001', DETAIL = 'Há ' || v_falham::text || ' ativos com valores que não cabem nos novos limites.';
      END IF;
    END IF;
    IF v_uso > 0 AND v_a.tipo_dado = 'lista' AND v_n.tipo_dado = 'lista' THEN
      SELECT count(*)::integer INTO v_falham FROM public.ativo a
       WHERE a.organization_id = p_organization_id AND a.grupo = v_a.grupo AND a.tipo IS NOT DISTINCT FROM v_a.tipo AND a.campos_tipo ? v_a.chave
         AND (a.campos_tipo ->> v_a.chave) IN (SELECT o ->> 'chave' FROM jsonb_array_elements(v_a.opcoes) o)
         AND NOT ((a.campos_tipo ->> v_a.chave) IN (SELECT o2 ->> 'chave' FROM jsonb_array_elements(v_n.opcoes) o2));
      IF v_falham > 0 THEN
        RAISE EXCEPTION 'ATV90' USING ERRCODE = 'P0001', DETAIL = 'Há ' || v_falham::text || ' ativos com uma opção que se quer apagar: desative-a em vez de a apagar.';
      END IF;
    END IF;
  END IF;

  v_campos := array_remove(ARRAY[
    CASE WHEN v_n.grupo       IS DISTINCT FROM v_a.grupo       THEN 'grupo' END,
    CASE WHEN v_n.tipo        IS DISTINCT FROM v_a.tipo        THEN 'tipo' END,
    CASE WHEN v_n.subtipo_id  IS DISTINCT FROM v_a.subtipo_id  THEN 'subtipo_id' END,
    CASE WHEN v_n.chave       IS DISTINCT FROM v_a.chave       THEN 'chave' END,
    CASE WHEN v_n.rotulo_pt   IS DISTINCT FROM v_a.rotulo_pt   THEN 'rotulo_pt' END,
    CASE WHEN v_n.rotulo_en   IS DISTINCT FROM v_a.rotulo_en   THEN 'rotulo_en' END,
    CASE WHEN v_n.ajuda_pt    IS DISTINCT FROM v_a.ajuda_pt    THEN 'ajuda_pt' END,
    CASE WHEN v_n.ajuda_en    IS DISTINCT FROM v_a.ajuda_en    THEN 'ajuda_en' END,
    CASE WHEN v_n.tipo_dado   IS DISTINCT FROM v_a.tipo_dado   THEN 'tipo_dado' END,
    CASE WHEN v_n.opcoes      IS DISTINCT FROM v_a.opcoes      THEN 'opcoes' END,
    CASE WHEN v_n.texto_max   IS DISTINCT FROM v_a.texto_max   THEN 'texto_max' END,
    CASE WHEN v_n.minimo      IS DISTINCT FROM v_a.minimo      THEN 'minimo' END,
    CASE WHEN v_n.maximo      IS DISTINCT FROM v_a.maximo      THEN 'maximo' END,
    CASE WHEN v_n.casas       IS DISTINCT FROM v_a.casas       THEN 'casas' END,
    CASE WHEN v_n.formato     IS DISTINCT FROM v_a.formato     THEN 'formato' END,
    CASE WHEN v_n.unidade     IS DISTINCT FROM v_a.unidade     THEN 'unidade' END,
    CASE WHEN v_n.obrigatorio IS DISTINCT FROM v_a.obrigatorio THEN 'obrigatorio' END,
    CASE WHEN v_n.ordem       IS DISTINCT FROM v_a.ordem       THEN 'ordem' END,
    CASE WHEN v_n.ativo       IS DISTINCT FROM v_a.ativo       THEN 'ativo' END
  ]::text[], NULL);
  IF NOT v_novo AND cardinality(v_campos) = 0 THEN
    RETURN jsonb_build_object('id', p_id, 'alterado', false, 'incompletos', 0);
  END IF;

  -- Ligar o obrigatório não recusa: diz quantos ativos ativos do âmbito ficam sem valor.
  IF v_n.obrigatorio AND v_n.ativo AND (v_novo OR NOT v_a.obrigatorio) THEN
    SELECT count(*)::integer INTO v_inc FROM public.ativo a
     WHERE a.organization_id = p_organization_id AND a.grupo = v_n.grupo AND a.tipo IS NOT DISTINCT FROM v_n.tipo AND a.estado = 'ativo'
       AND (v_n.subtipo_id IS NULL OR a.subtipo_id = v_n.subtipo_id) AND NOT (a.campos_tipo ? v_n.chave);
  END IF;

  BEGIN
    IF v_novo THEN
      INSERT INTO public.ativo_campo_def (id, organization_id, grupo, tipo, subtipo_id, chave, rotulo_pt, rotulo_en, ajuda_pt, ajuda_en, tipo_dado, opcoes, texto_max, minimo,
                                          maximo, casas, formato, unidade, obrigatorio, ordem, ativo, created_by, updated_by)
      VALUES (v_n.id, p_organization_id, v_n.grupo, v_n.tipo, v_n.subtipo_id, v_n.chave, v_n.rotulo_pt, v_n.rotulo_en, v_n.ajuda_pt, v_n.ajuda_en, v_n.tipo_dado, v_n.opcoes,
              v_n.texto_max, v_n.minimo, v_n.maximo, v_n.casas, v_n.formato, v_n.unidade, v_n.obrigatorio, v_n.ordem, v_n.ativo, v_actor, v_actor);
    ELSE
      UPDATE public.ativo_campo_def d
         SET grupo = v_n.grupo, tipo = v_n.tipo, subtipo_id = v_n.subtipo_id, chave = v_n.chave, rotulo_pt = v_n.rotulo_pt, rotulo_en = v_n.rotulo_en, ajuda_pt = v_n.ajuda_pt,
             ajuda_en = v_n.ajuda_en, tipo_dado = v_n.tipo_dado, opcoes = v_n.opcoes, texto_max = v_n.texto_max, minimo = v_n.minimo, maximo = v_n.maximo, casas = v_n.casas,
             formato = v_n.formato, unidade = v_n.unidade, obrigatorio = v_n.obrigatorio, ordem = v_n.ordem, ativo = v_n.ativo, updated_at = now(), updated_by = v_actor
       WHERE d.id = p_id AND d.organization_id = p_organization_id;
    END IF;
  EXCEPTION
    WHEN check_violation THEN
      GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
      IF v_con = 'ativo_campo_def_sem_segredo' THEN
        RAISE EXCEPTION 'ATV86' USING ERRCODE = 'P0001', DETAIL = 'Não se guardam palavras-passe, PIN, PUK, chaves nem números de cartão; os custos têm campos próprios.';
      END IF;
      -- O DETAIL é o que o ecrã mostra (ATV85 está em COM_DETALHE_DA_BASE): as regras que se tocam à mão dizem-se por extenso, as outras pelo nome da regra.
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = CASE v_con
        WHEN 'ativo_campo_def_chave_livre' THEN 'Este identificador é o nome de um campo da ficha ou está reservado: escolha outro.'
        WHEN 'ativo_campo_def_chave' THEN 'O identificador tem de ter de 2 a 40 caracteres: minúsculas, dígitos e _, a começar por uma letra.'
        WHEN 'ativo_campo_def_unidade' THEN 'A unidade não pode ter moedas nem percentagens, e só serve a campos numéricos.'
        WHEN 'ativo_campo_def_limites_teto' THEN 'Os limites não podem passar de um bilião (1 000 000 000 000).'
        ELSE 'A definição não cumpre a regra ' || coalesce(v_con, 'do campo') || '.' END;
    WHEN unique_violation THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Já existe um campo com esta chave neste tipo de ativo.';
    WHEN foreign_key_violation THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O subtipo não existe nesta organização.';
  END;

  v_evento := CASE WHEN v_novo THEN 'criado'
                   WHEN v_campos = ARRAY['ativo']::text[] AND NOT v_n.ativo THEN 'desativado'
                   WHEN v_campos = ARRAY['ativo']::text[] THEN 'reativado'
                   ELSE 'alterado' END;
  PERFORM public.patrimonio_campo_evento(p_organization_id, v_n.id, NULL, v_evento, v_actor, v_campos);
  RETURN jsonb_build_object('id', v_n.id, 'alterado', true, 'incompletos', v_inc);
END
$$;

-- Apagar só sem valores; com valores, ATV90 («desative-o»).
CREATE FUNCTION public.rpc_ativo_campo_def_apagar(p_id uuid, p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_a     public.ativo_campo_def;
  v_uso   integer;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.campos.config');
  SELECT * INTO v_a FROM public.ativo_campo_def d WHERE d.id = p_id AND d.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O campo não existe.';
  END IF;
  SELECT count(*)::integer INTO v_uso FROM public.ativo a
   WHERE a.organization_id = p_organization_id AND a.grupo = v_a.grupo AND a.tipo IS NOT DISTINCT FROM v_a.tipo AND a.campos_tipo ? v_a.chave;
  IF v_uso > 0 THEN
    RAISE EXCEPTION 'ATV90' USING ERRCODE = 'P0001', DETAIL = 'Há ' || v_uso::text || ' ativos com valor neste campo: desative-o em vez de o apagar.';
  END IF;
  DELETE FROM public.ativo_campo_def d WHERE d.id = p_id AND d.organization_id = p_organization_id;
  PERFORM public.patrimonio_campo_evento(p_organization_id, p_id, NULL, 'apagado', v_actor, '{}'::text[]);
  RETURN jsonb_build_object('id', p_id, 'apagado', true);
END
$$;

-- A lista inteira do tipo, por ordem; ATV85 se não bater com as definições do tipo.
CREATE FUNCTION public.rpc_ativo_campo_def_ordenar(p_organization_id uuid, p_grupo text, p_tipo text, p_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor  uuid;
  v_atuais uuid[];
  v_n      integer;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.campos.config');
  PERFORM pg_advisory_xact_lock(hashtextextended('ativo_campo_def:' || p_organization_id::text || ':' || coalesce(p_grupo, '') || ':' || coalesce(p_tipo, '-'), 0));
  SELECT array_agg(d.id ORDER BY d.id) INTO v_atuais FROM public.ativo_campo_def d
   WHERE d.organization_id = p_organization_id AND d.grupo = p_grupo AND d.tipo IS NOT DISTINCT FROM p_tipo;
  IF v_atuais IS NULL OR p_ids IS NULL OR cardinality(p_ids) <> cardinality(v_atuais)
     OR (SELECT array_agg(x ORDER BY x) FROM unnest(p_ids) x) IS DISTINCT FROM v_atuais THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'A lista tem de trazer todos os campos do tipo, uma só vez.';
  END IF;
  WITH alt AS (
    UPDATE public.ativo_campo_def d
       SET ordem = o.n::smallint, updated_at = now(), updated_by = v_actor
      FROM unnest(p_ids) WITH ORDINALITY AS o(id, n)
     WHERE d.id = o.id AND d.organization_id = p_organization_id AND d.ordem IS DISTINCT FROM o.n::smallint
    RETURNING d.id
  ), ev AS (
    INSERT INTO public.ativo_campo_def_evento (organization_id, def_id, tipo, campos, actor, actor_auth_uid)
    SELECT p_organization_id, alt.id, 'alterado', ARRAY['ordem']::text[], v_actor, auth.uid() FROM alt
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_n FROM ev;
  RETURN jsonb_build_object('alterados', v_n);
END
$$;

-- Cria (p_id nulo) ou altera um subtipo. Chave, grupo e tipo só mudam enquanto nenhum ativo nem definição o usar (ATV90). No máximo 30 por tipo.
CREATE FUNCTION public.rpc_ativo_subtipo_gravar(p_id uuid, p_organization_id uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_chaves constant text[] := ARRAY['grupo', 'tipo', 'chave', 'rotulo_pt', 'rotulo_en', 'ordem', 'ativo'];
  v_actor  uuid;
  v_k      text;
  v_a      public.ativo_subtipo;
  v_n      public.ativo_subtipo;
  v_novo   boolean := p_id IS NULL;
  v_campos text[];
  v_uso    integer := 0;
  v_con    text;
  v_evento text;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.campos.config');
  IF jsonb_typeof(p_dados) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Os dados do subtipo vêm num objeto.';
  END IF;
  FOR v_k IN SELECT jsonb_object_keys(p_dados) LOOP
    IF NOT (v_k = ANY (c_chaves)) THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Há um dado do subtipo que não existe.';
    END IF;
  END LOOP;
  IF v_novo THEN
    v_a := jsonb_populate_record(NULL::public.ativo_subtipo, jsonb_build_object('id', gen_random_uuid(), 'organization_id', p_organization_id, 'ativo', true));
  ELSE
    SELECT * INTO v_a FROM public.ativo_subtipo s WHERE s.id = p_id AND s.organization_id = p_organization_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O subtipo não existe.';
    END IF;
  END IF;
  BEGIN
    v_n := jsonb_populate_record(v_a, p_dados);
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Um dos dados do subtipo não tem o formato certo.';
  END;
  IF v_n.grupo IS NULL OR v_n.chave IS NULL OR v_n.rotulo_pt IS NULL OR v_n.ativo IS NULL THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O subtipo precisa de grupo, chave e rótulo.';
  END IF;

  IF v_novo THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('ativo_subtipo:' || p_organization_id::text || ':' || v_n.grupo || ':' || coalesce(v_n.tipo, '-'), 0));
    SELECT count(*)::integer INTO v_uso FROM public.ativo_subtipo s
     WHERE s.organization_id = p_organization_id AND s.grupo = v_n.grupo AND s.tipo IS NOT DISTINCT FROM v_n.tipo;
    IF v_uso >= 30 THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'No máximo 30 subtipos por tipo de ativo.';
    END IF;
    v_n.ordem := coalesce(v_n.ordem, least(coalesce((SELECT max(s.ordem) FROM public.ativo_subtipo s
                                                      WHERE s.organization_id = p_organization_id AND s.grupo = v_n.grupo AND s.tipo IS NOT DISTINCT FROM v_n.tipo), 0) + 1, 999));
  ELSIF (v_n.chave, v_n.grupo, v_n.tipo) IS DISTINCT FROM (v_a.chave, v_a.grupo, v_a.tipo) THEN
    SELECT (SELECT count(*) FROM public.ativo a WHERE a.organization_id = p_organization_id AND a.subtipo_id = p_id)
         + (SELECT count(*) FROM public.ativo_campo_def d WHERE d.organization_id = p_organization_id AND d.subtipo_id = p_id) INTO v_uso;
    IF v_uso > 0 THEN
      RAISE EXCEPTION 'ATV90' USING ERRCODE = 'P0001', DETAIL = 'A chave e o tipo de um subtipo só mudam enquanto nenhum ativo nem campo o usar.';
    END IF;
  END IF;

  v_campos := array_remove(ARRAY[
    CASE WHEN v_n.grupo     IS DISTINCT FROM v_a.grupo     THEN 'grupo' END,
    CASE WHEN v_n.tipo      IS DISTINCT FROM v_a.tipo      THEN 'tipo' END,
    CASE WHEN v_n.chave     IS DISTINCT FROM v_a.chave     THEN 'chave' END,
    CASE WHEN v_n.rotulo_pt IS DISTINCT FROM v_a.rotulo_pt THEN 'rotulo_pt' END,
    CASE WHEN v_n.rotulo_en IS DISTINCT FROM v_a.rotulo_en THEN 'rotulo_en' END,
    CASE WHEN v_n.ordem     IS DISTINCT FROM v_a.ordem     THEN 'ordem' END,
    CASE WHEN v_n.ativo     IS DISTINCT FROM v_a.ativo     THEN 'ativo' END
  ]::text[], NULL);
  IF NOT v_novo AND cardinality(v_campos) = 0 THEN
    RETURN jsonb_build_object('id', p_id, 'alterado', false);
  END IF;

  BEGIN
    IF v_novo THEN
      INSERT INTO public.ativo_subtipo (id, organization_id, grupo, tipo, chave, rotulo_pt, rotulo_en, ordem, ativo, created_by, updated_by)
      VALUES (v_n.id, p_organization_id, v_n.grupo, v_n.tipo, v_n.chave, v_n.rotulo_pt, v_n.rotulo_en, v_n.ordem, v_n.ativo, v_actor, v_actor);
    ELSE
      UPDATE public.ativo_subtipo s
         SET grupo = v_n.grupo, tipo = v_n.tipo, chave = v_n.chave, rotulo_pt = v_n.rotulo_pt, rotulo_en = v_n.rotulo_en, ordem = v_n.ordem, ativo = v_n.ativo,
             updated_at = now(), updated_by = v_actor
       WHERE s.id = p_id AND s.organization_id = p_organization_id;
    END IF;
  EXCEPTION
    WHEN check_violation THEN
      GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
      IF v_con = 'ativo_subtipo_sem_segredo' THEN
        RAISE EXCEPTION 'ATV86' USING ERRCODE = 'P0001', DETAIL = 'Não se guardam palavras-passe, PIN, PUK, chaves nem números de cartão; os custos têm campos próprios.';
      END IF;
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O subtipo não cumpre a regra ' || coalesce(v_con, 'do subtipo') || '.';
    WHEN unique_violation THEN
      RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'Já existe um subtipo com esta chave neste tipo de ativo.';
  END;

  v_evento := CASE WHEN v_novo THEN 'criado'
                   WHEN v_campos = ARRAY['ativo']::text[] AND NOT v_n.ativo THEN 'desativado'
                   WHEN v_campos = ARRAY['ativo']::text[] THEN 'reativado'
                   ELSE 'alterado' END;
  PERFORM public.patrimonio_campo_evento(p_organization_id, NULL, v_n.id, v_evento, v_actor, v_campos);
  RETURN jsonb_build_object('id', v_n.id, 'alterado', true);
END
$$;

-- Apagar só sem ativos nem definições (ATV90).
CREATE FUNCTION public.rpc_ativo_subtipo_apagar(p_id uuid, p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_uso   integer;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.campos.config');
  PERFORM 1 FROM public.ativo_subtipo s WHERE s.id = p_id AND s.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV85' USING ERRCODE = 'P0001', DETAIL = 'O subtipo não existe.';
  END IF;
  SELECT (SELECT count(*) FROM public.ativo a WHERE a.organization_id = p_organization_id AND a.subtipo_id = p_id)
       + (SELECT count(*) FROM public.ativo_campo_def d WHERE d.organization_id = p_organization_id AND d.subtipo_id = p_id) INTO v_uso;
  IF v_uso > 0 THEN
    RAISE EXCEPTION 'ATV90' USING ERRCODE = 'P0001', DETAIL = 'Há ativos ou campos com este subtipo: desative-o em vez de o apagar.';
  END IF;
  DELETE FROM public.ativo_subtipo s WHERE s.id = p_id AND s.organization_id = p_organization_id;
  PERFORM public.patrimonio_campo_evento(p_organization_id, NULL, p_id, 'apagado', v_actor, '{}'::text[]);
  RETURN jsonb_build_object('id', p_id, 'apagado', true);
END
$$;

-- «Aplicar os campos sugeridos»: insere os subtipos e campos sugeridos que faltam; nunca altera o que a organização já mudou.
CREATE FUNCTION public.rpc_patrimonio_campos_sugeridos_aplicar(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.campos.config');
  PERFORM pg_advisory_xact_lock(hashtextextended('ativo_campo_def_sugeridos:' || p_organization_id::text, 0));
  RETURN public.patrimonio_campos_sugeridos_inserir(p_organization_id, v_actor);
END
$$;

-- ------------------------------------------------------------------------------------------------ 8. direitos das RPC
REVOKE ALL ON FUNCTION public.rpc_patrimonio_campos_ler(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_campos_ler(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_campos_gravar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_campos_gravar(uuid, uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_campo_def_gravar(uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_campo_def_gravar(uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_campo_def_apagar(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_campo_def_apagar(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_campo_def_ordenar(uuid, text, text, uuid[]) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_campo_def_ordenar(uuid, text, text, uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_subtipo_gravar(uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_subtipo_gravar(uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_subtipo_apagar(uuid, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_subtipo_apagar(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_campos_sugeridos_aplicar(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_campos_sugeridos_aplicar(uuid) TO authenticated;

COMMENT ON FUNCTION public.rpc_patrimonio_campos_ler(uuid) IS
'Os subtipos e as definições de campos da organização, as chaves fixas de cada tipo e, só com ativos.campos.config, quantos ativos têm valor em cada definição e opção (ativos.view). Desde 20270132650000.';
COMMENT ON FUNCTION public.rpc_ativo_campos_gravar(uuid, uuid, uuid, jsonb) IS
'Grava o subtipo e os valores dos campos por tipo de um ativo (ativos.edit; não exige custos: estes campos nunca os têm). Contrato: p_subtipo_id é SEMPRE aplicado (null limpa o subtipo: mande o atual para o manter); p_campos só leva o que muda (null apaga uma chave; os não mencionados mantêm-se) e, se for null, conta como pedido de campos e exige os obrigatórios (ATV89). ATV14, ATV15, ATV86 a ATV89. Desde 20270132650000.';
COMMENT ON FUNCTION public.rpc_ativo_campo_def_gravar(uuid, uuid, jsonb) IS
'Cria (p_id nulo) ou altera a definição de um campo por tipo (ativos.campos.config). ATV85, ATV86, ATV90; devolve quantos ativos ficam incompletos ao ligar o obrigatório. Desde 20270132650000.';
COMMENT ON FUNCTION public.rpc_ativo_campo_def_apagar(uuid, uuid) IS
'Apaga a definição de um campo sem valores (ativos.campos.config); com valores, ATV90. Desde 20270132650000.';
COMMENT ON FUNCTION public.rpc_ativo_campo_def_ordenar(uuid, text, text, uuid[]) IS
'Reordena os campos de um tipo: a lista inteira, por ordem (ativos.campos.config). ATV85. Desde 20270132650000.';
COMMENT ON FUNCTION public.rpc_ativo_subtipo_gravar(uuid, uuid, jsonb) IS
'Cria (p_id nulo) ou altera um subtipo de ativo (ativos.campos.config). ATV85, ATV86, ATV90. Desde 20270132650000.';
COMMENT ON FUNCTION public.rpc_ativo_subtipo_apagar(uuid, uuid) IS
'Apaga um subtipo sem ativos nem campos (ativos.campos.config); em uso, ATV90. Desde 20270132650000.';
COMMENT ON FUNCTION public.rpc_patrimonio_campos_sugeridos_aplicar(uuid) IS
'Insere os subtipos e campos sugeridos que faltam, sem alterar o que a organização já mudou (ativos.campos.config). Desde 20270132650000.';

-- ------------------------------------------------------------------------------------------------ 9. a permissão nova, só no Super Admin
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('ativos.campos.config', 'Ativos: configurar os campos por tipo',
   'Definir os subtipos e os campos de cada tipo de ativo (texto, número, data, sim ou não, lista de opções), ordená-los, desativá-los e aplicar os campos sugeridos. Quem só edita ativos preenche os valores mas não define os campos.',
   'assets', NULL, 787, true, 'organization', false);

-- Só ao papel global super_admin (decisão do dono, 30/11), no mesmo padrão da 20270132350000: protect_system_role_permissions só deixa escrever em papéis de sistema com
-- a claim de service_role, LOCAL e reposta logo a seguir. Nenhum gatilho é desligado.
DO $conceder$
DECLARE
  v_role       uuid;
  v_n          integer;
  v_prev_claim text;
BEGIN
  SELECT r.id INTO v_role FROM public.anew_roles r
   WHERE r.code = 'super_admin' AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
  v_prev_claim := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  VALUES (v_role, 'ativos.campos.config', NULL::uuid)
  ON CONFLICT (role_id, permission_code) DO NOTHING;
  PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp WHERE rp.permission_code = 'ativos.campos.config';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT10: ativos.campos.config devia estar so no Super Admin (ha ' || v_n::text || ')';
  END IF;
END
$conceder$;

-- ------------------------------------------------------------------------------------------------ 10. substituições exactas
-- Cada âncora tem de aparecer UMA só vez no corpo real, senão a migration pára. As âncoras são de uma só linha (o corpo real tem fins de linha CRLF); os
-- textos novos levam os fins de linha deste ficheiro. CREATE OR REPLACE com o texto de pg_get_functiondef mantém o dono, o search_path vazio e as ACL.

-- 10.1 patrimonio_json: o subtipo e os campos por tipo, da própria linha (rpc_ativos_listar e rpc_ativo_ler já a chamam: nenhuma consulta nova por linha).
DO $subs_json$
DECLARE
  v_def   text := pg_get_functiondef('public.patrimonio_json(public.ativo)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$'horimetro_em', r.horimetro_em)$a$,
    $a$'horimetro_em', r.horimetro_em, 'subtipo_id', r.subtipo_id, 'campos_tipo', r.campos_tipo)$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CT20: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em patrimonio_json (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], v_pares[v_i + 1]);
  END LOOP;
  EXECUTE v_def;
END
$subs_json$;

-- 10.2 patrimonio_detalhes_aplicar: as chaves subtipo_id e campos_tipo de p_detalhes. A coerência corre sempre (o tipo pode ter mudado noutro campo). Só se exigem os
-- obrigatórios num ativo novo ou quando campos_tipo vem no pedido. rpc_ativo_criar e rpc_ativo_alterar já chamam esta função (a segunda ANTES do RETURN cedo).
DO $subs_detalhes$
DECLARE
  v_def   text := pg_get_functiondef('public.patrimonio_detalhes_aplicar(uuid,uuid,uuid,jsonb,boolean)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$'it_disco_gb', 'horimetro_horas', 'horimetro_em'];$a$,
    $a$'it_disco_gb', 'horimetro_horas', 'horimetro_em', 'subtipo_id', 'campos_tipo'];$a$,
    $a$v_base := coalesce(v_n.data_compra, v_n.inicio_aluguer);$a$,
    $a$IF jsonb_typeof(p_dados) = 'object' AND p_dados ? 'subtipo_id' THEN
    IF jsonb_typeof(p_dados -> 'subtipo_id') NOT IN ('string', 'null') THEN
      RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = 'subtipo_id: tem de ser um identificador.';
    END IF;
    v_t := nullif(btrim(p_dados ->> 'subtipo_id'), '');
    IF v_t IS NULL THEN
      v_n.subtipo_id := NULL;
    ELSIF v_t !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = 'subtipo_id: identificador inválido.';
    ELSE
      v_n.subtipo_id := v_t::uuid;
    END IF;
  END IF;
  IF v_n.subtipo_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ativo_subtipo s WHERE s.id = v_n.subtipo_id AND s.organization_id = p_org
       AND s.grupo = v_n.grupo AND s.tipo IS NOT DISTINCT FROM v_n.tipo AND (s.ativo OR v_n.subtipo_id = v_a.subtipo_id)) THEN
    RAISE EXCEPTION 'ATV88' USING ERRCODE = 'P0001', DETAIL = 'O subtipo não existe, está desativado ou não serve a este tipo de ativo: limpe o subtipo antes de mudar o tipo.';
  END IF;
  v_n.campos_tipo := public.patrimonio_campos_aplicar(p_org, v_n.grupo, v_n.tipo, v_n.subtipo_id, v_a.campos_tipo,
    CASE WHEN jsonb_typeof(p_dados) = 'object' AND p_dados ? 'campos_tipo' THEN p_dados -> 'campos_tipo' ELSE '{}'::jsonb END,
    coalesce(p_novo, false) OR coalesce(jsonb_typeof(p_dados) = 'object' AND p_dados ? 'campos_tipo', false));
  v_base := coalesce(v_n.data_compra, v_n.inicio_aluguer);$a$,
    $a$CASE WHEN v_n.horimetro_em    IS DISTINCT FROM v_a.horimetro_em    THEN 'horimetro_em' END$a$,
    $a$CASE WHEN v_n.horimetro_em    IS DISTINCT FROM v_a.horimetro_em    THEN 'horimetro_em' END,
    CASE WHEN v_n.subtipo_id      IS DISTINCT FROM v_a.subtipo_id      THEN 'subtipo_id' END,
    CASE WHEN v_n.campos_tipo     IS DISTINCT FROM v_a.campos_tipo     THEN 'campos_tipo' END$a$,
    $a$it_disco_gb = v_n.it_disco_gb, horimetro_horas = v_n.horimetro_horas, horimetro_em = v_n.horimetro_em, updated_by = p_actor$a$,
    $a$it_disco_gb = v_n.it_disco_gb, horimetro_horas = v_n.horimetro_horas, horimetro_em = v_n.horimetro_em, subtipo_id = v_n.subtipo_id, campos_tipo = v_n.campos_tipo, updated_by = p_actor$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CT21: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em patrimonio_detalhes_aplicar (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], v_pares[v_i + 1]);
  END LOOP;
  EXECUTE v_def;
END
$subs_detalhes$;

-- 10.3 ativo_eventos_campos: a definição REAL (a da P2, com ocupacao_corrigida e armazem_casa_id) alargada com subtipo_id e campos_tipo (cardinalidade 41). Parte do
-- texto real, nunca de uma cópia: a regra de ocupacao_corrigida fica como está. ativo_eventos_tipo_valido não se toca.
DO $eventos_campos$
DECLARE
  v_def  text;
  v_novo text;
BEGIN
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname::text = 'ativo_eventos_campos';
  IF v_def IS NULL OR (length(v_def) - length(replace(v_def, '''horimetro_em''::text]', ''))) / length('''horimetro_em''::text]') <> 1
     OR (length(v_def) - length(replace(v_def, 'cardinality(campos) <= 39', ''))) / length('cardinality(campos) <= 39') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT22: a definicao real de ativo_eventos_campos nao tem as ancoras esperadas';
  END IF;
  v_novo := replace(replace(v_def, '''horimetro_em''::text]', '''horimetro_em''::text, ''subtipo_id''::text, ''campos_tipo''::text]'), 'cardinality(campos) <= 39', 'cardinality(campos) <= 41');
  ALTER TABLE public.ativo_eventos DROP CONSTRAINT ativo_eventos_campos;
  EXECUTE 'ALTER TABLE public.ativo_eventos ADD CONSTRAINT ativo_eventos_campos ' || v_novo;
  IF (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname::text IN ('ativo_eventos_campos', 'ativo_eventos_tipo_valido')) <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT22: ativo_eventos_campos ou ativo_eventos_tipo_valido em falta depois da troca';
  END IF;
END
$eventos_campos$;

-- ------------------------------------------------------------------------------------------------ 11. a carga: a nike e a Mudelar do RH
-- Os subtipos e campos sugeridos, nenhum obrigatório. A Mudelar do RH (3242e925-da26-459a-8258-be04d904e355) recebe-os por ordem do dono (30/11), só se a
-- organização existe nesta base e ainda não tem definições nem subtipos. As outras organizações ficam sem definições até o Super Admin carregar em «Aplicar os
-- campos sugeridos».
DO $carga_nike$
DECLARE
  v_res jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = 'b6ffce4f-f630-4933-833a-008649757a33'::uuid) THEN
    v_res := public.patrimonio_campos_sugeridos_inserir('b6ffce4f-f630-4933-833a-008649757a33'::uuid, NULL::uuid);
    IF (v_res ->> 'campos')::integer < 40 OR (v_res ->> 'subtipos')::integer < 10 THEN
      RAISE EXCEPTION USING MESSAGE = 'CT30: a carga da nike inseriu campos a menos: ' || v_res::text;
    END IF;
  END IF;
END
$carga_nike$;

DO $carga_mudelar$
DECLARE
  v_mud uuid := '3242e925-da26-459a-8258-be04d904e355'::uuid;
  v_res jsonb;
BEGIN
  IF EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = v_mud)
     AND NOT EXISTS (SELECT 1 FROM public.ativo_campo_def d WHERE d.organization_id = v_mud)
     AND NOT EXISTS (SELECT 1 FROM public.ativo_subtipo s WHERE s.organization_id = v_mud) THEN
    v_res := public.patrimonio_campos_sugeridos_inserir(v_mud, NULL::uuid);
    IF (v_res ->> 'campos')::integer < 40 OR (v_res ->> 'subtipos')::integer < 10 THEN
      RAISE EXCEPTION USING MESSAGE = 'CT31: a carga da Mudelar inseriu campos a menos: ' || v_res::text;
    END IF;
  END IF;
END
$carga_mudelar$;

-- As funções e as colunas novas: a cache do PostgREST tem de as ver.
NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------ conferir
DO $conferir$
DECLARE
  v_n      integer;
  v_t      text;
  v_f      text;
  v_oid    oid;
  v_papel  text;
  v_def    text;
  v_msg    text;
  v_nike   uuid := 'b6ffce4f-f630-4933-833a-008649757a33'::uuid;
  v_mud    uuid := '3242e925-da26-459a-8258-be04d904e355'::uuid;
  v_res    jsonb;
BEGIN
  -- CT40 As três tabelas: RLS ligada e FORCE, nenhuma política, e nenhum privilégio para anon, authenticated nem service_role; a sequência também.
  FOREACH v_t IN ARRAY ARRAY['public.ativo_subtipo', 'public.ativo_campo_def', 'public.ativo_campo_def_evento'] LOOP
    v_oid := to_regclass(v_t);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'CT40: falta a tabela ' || v_t;
    END IF;
    SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid = v_oid AND c.relrowsecurity AND c.relforcerowsecurity;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CT40: a tabela ' || v_t || ' nao tem RLS ligada e FORCE';
    END IF;
    SELECT count(*) INTO v_n FROM pg_policy p WHERE p.polrelid = v_oid;
    IF v_n <> 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'CT40: a tabela ' || v_t || ' tem politicas: ' || v_n::text;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION USING MESSAGE = 'CT40: a tabela ' || v_t || ' ficou com privilegios para ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_sequence_privilege(v_papel, 'public.ativo_campo_def_evento_id_seq'::regclass, 'USAGE, SELECT, UPDATE') THEN
      RAISE EXCEPTION USING MESSAGE = 'CT40: a sequencia ativo_campo_def_evento_id_seq ficou com privilegios para ' || v_papel;
    END IF;
  END LOOP;

  -- CT41 Nenhuma coluna das tabelas novas guarda um segredo (nem um custo).
  SELECT count(*) INTO v_n FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name::text IN ('ativo_subtipo', 'ativo_campo_def', 'ativo_campo_def_evento')
     AND public.patrimonio_texto_segredo(c.column_name::text);
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT41: ha colunas que parecem guardar um segredo ou um custo: ' || v_n::text;
  END IF;

  -- CT42 O histórico recusa alterar e apagar; o subtipo do ativo tem o gatilho diferido; a definição tem o gatilho de guarda.
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
     AND ((t.tgrelid = 'public.ativo_campo_def_evento'::regclass AND t.tgname::text IN ('trg_ativo_campo_def_evento_sem_alterar', 'trg_ativo_campo_def_evento_sem_truncate'))
       OR (t.tgrelid = 'public.ativo_campo_def'::regclass AND t.tgname::text = 'trg_ativo_campo_def_guarda')
       OR (t.tgrelid = 'public.ativo'::regclass AND t.tgname::text = 'patrimonio_subtipo_coerente' AND t.tgdeferrable AND t.tginitdeferred));
  IF v_n <> 4 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT42: gatilhos novos: ' || v_n::text || ' de 4';
  END IF;

  -- CT43 As funções internas não se chamam de fora; as oito RPC são SECURITY DEFINER, com search_path vazio, só de authenticated (anon e service_role nunca).
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_texto_segredo(text)', 'public.patrimonio_valor_segredo(text)', 'public.patrimonio_chaves_reservadas()',
                             'public.patrimonio_campos_fixos(text, text)', 'public.patrimonio_campo_def_validar(public.ativo_campo_def)', 'public.patrimonio_campo_def_guarda()',
                             'public.patrimonio_campo_valor_validar(public.ativo_campo_def, jsonb)', 'public.patrimonio_campos_aplicar(uuid, text, text, uuid, jsonb, jsonb, boolean)',
                             'public.patrimonio_subtipo_coerente()', 'public.patrimonio_campo_evento(uuid, uuid, uuid, text, uuid, text[])', 'public.patrimonio_campos_sugeridos()',
                             'public.patrimonio_campos_sugeridos_inserir(uuid, uuid)', 'public.patrimonio_json(public.ativo)',
                             'public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'CT43: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'CT43: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('rpc_patrimonio_campos_ler', 'rpc_ativo_campos_gravar', 'rpc_ativo_campo_def_gravar', 'rpc_ativo_campo_def_apagar', 'rpc_ativo_campo_def_ordenar',
                             'rpc_ativo_subtipo_gravar', 'rpc_ativo_subtipo_apagar', 'rpc_patrimonio_campos_sugeridos_aplicar')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 8 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT43: as oito RPC tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated (encontradas ' || v_n::text || ' de 8)';
  END IF;
  -- O gatilho diferido corre no COMMIT com o papel da sessão: tem de ser SECURITY DEFINER, com search_path vazio.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'patrimonio_subtipo_coerente' AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig);
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT43: a funcao patrimonio_subtipo_coerente tem de ser SECURITY DEFINER com search_path vazio';
  END IF;
  -- E uma só função de cada nome (nunca duas versões), incluindo as duas substituídas.
  FOREACH v_f IN ARRAY ARRAY['patrimonio_json', 'patrimonio_detalhes_aplicar', 'rpc_patrimonio_campos_ler', 'rpc_ativo_campos_gravar', 'rpc_ativo_campo_def_gravar',
                             'rpc_ativo_campo_def_apagar', 'rpc_ativo_campo_def_ordenar', 'rpc_ativo_subtipo_gravar', 'rpc_ativo_subtipo_apagar', 'rpc_patrimonio_campos_sugeridos_aplicar'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CT43: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;

  -- CT44 As substituições estão no corpo real; as funções que NÃO se mexem continuam sem a chave nova (rpc_ativo_alterar já aplica p_detalhes antes do RETURN cedo).
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.patrimonio_json(public.ativo)'::regprocedure;
  IF position('campos_tipo' IN v_def) = 0 OR position('subtipo_id' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT44: patrimonio_json nao leva subtipo_id e campos_tipo';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)'::regprocedure;
  IF position('patrimonio_campos_aplicar' IN v_def) = 0 OR position('campos_tipo = v_n.campos_tipo' IN v_def) = 0 OR position('''subtipo_id'', ''campos_tipo'']' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT44: patrimonio_detalhes_aplicar nao trata subtipo_id e campos_tipo';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = to_regprocedure('public.rpc_ativo_alterar(uuid, uuid, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, boolean, jsonb)');
  IF v_def IS NULL OR position('patrimonio_detalhes_aplicar' IN v_def) = 0 OR position('patrimonio_detalhes_aplicar' IN v_def) > position('''alterado'', false' IN v_def) THEN
    RAISE EXCEPTION USING MESSAGE = 'CT44: rpc_ativo_alterar nao aplica p_detalhes antes do RETURN cedo';
  END IF;
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname::text = 'ativo_eventos_campos';
  IF position('campos_tipo' IN v_def) = 0 OR position('subtipo_id' IN v_def) = 0 OR position('ocupacao_corrigida' IN v_def) = 0 OR position('armazem_casa_id' IN v_def) = 0
     OR position('<= 41' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT44: ativo_eventos_campos nao ficou com a lista alargada e a regra de ocupacao_corrigida';
  END IF;

  -- CT45 A regra do segredo a correr (só leitura): nomes e rótulos recusados e aceites, e os valores.
  FOREACH v_t IN ARRAY ARRAY['pin', 'pin_sim', 'puk', 'palavra_passe', 'senha', 'product_key', 'cartao', 'valor', 'custo', 'price', 'purchase_cost', 'amount', 'fee', 'rent', 'montante',
                             'despesa', 'pagamento', 'aluguer', 'prestacao', 'passcode', 'pincode', 'api_key', 'chave_wifi', 'wifi_key'] LOOP
    IF NOT public.patrimonio_texto_segredo(v_t) THEN
      RAISE EXCEPTION USING MESSAGE = 'CT45: patrimonio_texto_segredo aceitou ' || v_t;
    END IF;
  END LOOP;
  FOREACH v_t IN ARRAY ARRAY['pintura', 'chave_armario', 'imei_2', 'endereco_ip', 'current', 'feedback', 'parent', 'prestador'] LOOP
    IF public.patrimonio_texto_segredo(v_t) THEN
      RAISE EXCEPTION USING MESSAGE = 'CT45: patrimonio_texto_segredo recusou ' || v_t;
    END IF;
  END LOOP;
  IF NOT public.patrimonio_valor_segredo('XXXXX-XXXXX-XXXXX-XXXXX-XXXXX') OR NOT public.patrimonio_valor_segredo('123456-234567-345678-456789-567890-678901-789012-890123')
     OR NOT public.patrimonio_valor_segredo('4111 1111 1111 1111') THEN
    RAISE EXCEPTION USING MESSAGE = 'CT45: patrimonio_valor_segredo aceitou uma chave de produto, uma chave do BitLocker ou um cartao';
  END IF;
  IF public.patrimonio_valor_segredo('356938035643809') OR public.patrimonio_valor_segredo('A1B2C3D4E5F6') OR public.patrimonio_valor_segredo('4111 1111 1111 1112') THEN
    RAISE EXCEPTION USING MESSAGE = 'CT45: patrimonio_valor_segredo recusou um IMEI, um numero de serie ou 16 digitos que nao passam o Luhn';
  END IF;

  -- CT46 As CHECK a recusar o que não serve (tentativas de INSERT que têm de falhar; se uma passar, a migration inteira desfaz-se).
  IF EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = v_nike) THEN
    BEGIN
      INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, chave, rotulo_pt, tipo_dado) VALUES (v_nike, 'pessoa', 'portatil', 'pin', 'Teste', 'texto');
      RAISE EXCEPTION USING MESSAGE = 'CT46: uma chave com o nome pin foi aceite';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, chave, rotulo_pt, tipo_dado) VALUES (v_nike, 'pessoa', 'portatil', 'marca', 'Teste', 'texto');
      RAISE EXCEPTION USING MESSAGE = 'CT46: uma chave reservada (marca) foi aceite';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, chave, rotulo_pt, tipo_dado, unidade) VALUES (v_nike, 'pessoa', 'portatil', 'teste_unidade', 'Teste', 'numero', '€');
      RAISE EXCEPTION USING MESSAGE = 'CT46: uma unidade com € foi aceite';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, chave, rotulo_pt, tipo_dado, unidade) VALUES (v_nike, 'pessoa', 'portatil', 'teste_unidade', 'Teste', 'numero', '$');
      RAISE EXCEPTION USING MESSAGE = 'CT46: uma unidade com $ foi aceite';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, chave, rotulo_pt, tipo_dado, unidade) VALUES (v_nike, 'pessoa', 'portatil', 'teste_unidade', 'Teste', 'numero', 'euros');
      RAISE EXCEPTION USING MESSAGE = 'CT46: uma unidade com euros foi aceite';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, chave, rotulo_pt, tipo_dado, maximo) VALUES (v_nike, 'pessoa', 'portatil', 'teste_teto', 'Teste', 'numero', 9999999999999999);
      RAISE EXCEPTION USING MESSAGE = 'CT46: um maximo acima do teto foi aceite';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.ativo_subtipo (organization_id, grupo, tipo, chave, rotulo_pt) VALUES (v_nike, 'pessoa', 'viatura', 'teste', 'Teste');
      RAISE EXCEPTION USING MESSAGE = 'CT46: um subtipo de viatura foi aceite';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.ativo_campo_def (organization_id, grupo, tipo, chave, rotulo_pt, tipo_dado, opcoes) VALUES (v_nike, 'pessoa', 'portatil', 'teste_lista', 'Teste', 'texto', '[]'::jsonb);
      RAISE EXCEPTION USING MESSAGE = 'CT46: opcoes num campo que nao e uma lista foram aceites';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    -- CT47 patrimonio_campos_aplicar a correr sobre as definições da nike (só leitura): um valor bom passa, e cada recusa dá o código certo.
    v_res := public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'telemovel', NULL, '{}'::jsonb, '{"imei_2": "356938035643809", "esim": true, "sistema": "ios", "armazenamento_gb": 128}'::jsonb, false);
    IF v_res ->> 'imei_2' <> '356938035643809' OR (v_res -> 'esim') <> 'true'::jsonb OR v_res ->> 'sistema' <> 'ios' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: patrimonio_campos_aplicar nao guardou os valores: ' || v_res::text;
    END IF;
    v_res := public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'telemovel', NULL, v_res, '{"esim": null}'::jsonb, false);
    IF v_res ? 'esim' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: null nao apagou o valor';
    END IF;
    -- null apaga qualquer chave guardada, mesmo a que já não existe neste tipo (mudar de tipo) ou não serve ao subtipo (mudar de subtipo).
    v_res := public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'portatil', NULL, '{"alimentacao": "bateria", "teclado": "pt"}'::jsonb, '{"alimentacao": null}'::jsonb, false);
    IF v_res ? 'alimentacao' OR v_res ->> 'teclado' <> 'pt' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: null nao apagou uma chave que ja nao existe no tipo: ' || v_res::text;
    END IF;
    v_res := public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'portatil', NULL, '{"imei_dados": "356938035643809"}'::jsonb, '{"imei_dados": null}'::jsonb, false);
    IF v_res ? 'imei_dados' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: null nao apagou uma chave de um subtipo que ja nao e o do ativo: ' || v_res::text;
    END IF;
    v_msg := NULL;
    BEGIN PERFORM public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'telemovel', NULL, '{}'::jsonb, '{"imei_2": "123"}'::jsonb, false);
    EXCEPTION WHEN raise_exception THEN v_msg := SQLERRM; END;
    IF v_msg IS DISTINCT FROM 'ATV87' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: um IMEI invalido nao deu ATV87: ' || coalesce(v_msg, 'aceitou');
    END IF;
    v_msg := NULL;
    BEGIN PERFORM public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'telemovel', NULL, '{}'::jsonb, '{"nao_existe": "x"}'::jsonb, false);
    EXCEPTION WHEN raise_exception THEN v_msg := SQLERRM; END;
    IF v_msg IS DISTINCT FROM 'ATV88' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: uma chave que nao existe nao deu ATV88: ' || coalesce(v_msg, 'aceitou');
    END IF;
    v_msg := NULL;
    BEGIN PERFORM public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'telemovel', NULL, '{}'::jsonb, '{"cor": "ABCDE-12345-FGHIJ-67890-KLMNO"}'::jsonb, false);
    EXCEPTION WHEN raise_exception THEN v_msg := SQLERRM; END;
    IF v_msg IS DISTINCT FROM 'ATV86' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: uma chave de produto nao deu ATV86: ' || coalesce(v_msg, 'aceitou');
    END IF;
    v_msg := NULL;
    BEGIN PERFORM public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'portatil', NULL, '{}'::jsonb, '{"imei_dados": "356938035643809"}'::jsonb, false);
    EXCEPTION WHEN raise_exception THEN v_msg := SQLERRM; END;
    IF v_msg IS DISTINCT FROM 'ATV88' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: um campo do subtipo tablet num portatil sem subtipo nao deu ATV88: ' || coalesce(v_msg, 'aceitou');
    END IF;
    v_msg := NULL;
    BEGIN PERFORM public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'ferramentas', NULL, '{"alimentacao": "bateria"}'::jsonb, '{}'::jsonb, false);
          PERFORM public.patrimonio_campos_aplicar(v_nike, 'pessoa', 'portatil', NULL, '{"alimentacao": "bateria"}'::jsonb, '{}'::jsonb, false);
    EXCEPTION WHEN raise_exception THEN v_msg := SQLERRM; END;
    IF v_msg IS DISTINCT FROM 'ATV88' THEN
      RAISE EXCEPTION USING MESSAGE = 'CT47: um valor de outro tipo nao deu ATV88 na coerencia: ' || coalesce(v_msg, 'aceitou');
    END IF;
  END IF;

  -- CT48 Nenhuma definição sugerida é obrigatória e todas passam a validação; a carga só tocou a nike e a Mudelar do RH.
  SELECT count(*) INTO v_n FROM public.ativo_campo_def d WHERE d.obrigatorio;
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT48: ha definicoes obrigatorias logo apos a carga: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM public.ativo_campo_def d WHERE d.organization_id NOT IN (v_nike, v_mud);
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT48: a carga tocou outra organizacao alem da nike e da Mudelar do RH: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM public.ativo_subtipo s WHERE s.organization_id NOT IN (v_nike, v_mud);
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT48: a carga de subtipos tocou outra organizacao alem da nike e da Mudelar do RH: ' || v_n::text;
  END IF;

  -- CT49 A permissão: exatamente um papel a tem, e é o super_admin.
  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code = 'ativos.campos.config' AND r.code = 'super_admin' AND r.is_system = true AND r.organization_id IS NULL;
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT49: o super_admin nao tem ativos.campos.config';
  END IF;
  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp WHERE rp.permission_code = 'ativos.campos.config';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'CT49: ativos.campos.config devia estar so num papel (ha ' || v_n::text || ')';
  END IF;

  -- CT50 As RPC a correr: sem sessão (auth.uid() nulo) cada uma recusa com 42501 antes de ler o que quer que seja.
  BEGIN PERFORM public.rpc_patrimonio_campos_ler(gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_patrimonio_campos_ler aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_ativo_campos_gravar(gen_random_uuid(), gen_random_uuid(), NULL, '{}'::jsonb); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_ativo_campos_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_ativo_campo_def_gravar(NULL, gen_random_uuid(), '{}'::jsonb); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_ativo_campo_def_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_ativo_campo_def_apagar(gen_random_uuid(), gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_ativo_campo_def_apagar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_ativo_campo_def_ordenar(gen_random_uuid(), 'pessoa', 'portatil', ARRAY[gen_random_uuid()]); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_ativo_campo_def_ordenar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_ativo_subtipo_gravar(NULL, gen_random_uuid(), '{}'::jsonb); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_ativo_subtipo_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_ativo_subtipo_apagar(gen_random_uuid(), gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_ativo_subtipo_apagar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_patrimonio_campos_sugeridos_aplicar(gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'CT50: rpc_patrimonio_campos_sugeridos_aplicar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END
$conferir$;

COMMIT;
