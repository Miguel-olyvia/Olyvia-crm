-- ==============================================================================
-- 20270168000000: BMLar Beta, a operação (18/12/2026)
-- ==============================================================================
-- Especificação «Grupo BMG 4 empresas» (v1.6), secções 7 a 11. Contrato para quem desenvolve:
-- docs/bmg-services/beta-operacao-contrato.md. Contrato de dados: src/lib/bms/tiposOperacao.ts (colunas = campos das interfaces).
--
-- O que cria (só objetos novos; nenhuma tabela ou função que já exista é alterada; em bmg_beta_edificios e bmg_beta_ativos
-- só se juntam duas políticas de leitura):
--  1. Tabelas: bmg_beta_contratos, bmg_beta_rotinas, bmg_beta_pedidos, bmg_beta_tarefas, bmg_beta_levantamentos.
--  2. Gatilhos: updated_at; validação das ligações (cliente, edifício, ativo e empresa responsável da mesma organização,
--     empresa responsável = a mãe ou uma filha direta); passagens de estado do pedido (BMS106); guarda das colunas da tarefa.
--  3. RLS: a mãe (BMG Services) lê tudo e escreve com bmg_beta_pode_editar; as subempresas leem as rotinas e as tarefas que
--     lhes estão entregues (empresa_responsavel_id) e os levantamentos dos edifícios onde têm ativos; não leem contratos nem pedidos.
--  4. RPC: bmg_beta_tecnicos, bmg_beta_gerar_tarefas, bmg_beta_rotina_refazer, bmg_beta_atribuir_tarefa, bmg_beta_tarefa_checkin,
--     bmg_beta_tarefa_checkout, bmg_beta_tarefa_cancelar, bmg_beta_pedido_criar_tarefa. Mais a interna
--     bmg_beta_gerar_tarefas_interno (sem verificação de quem chama; só postgres e service_role, para o editor SQL e scripts).
--  5. Bucket privado bmg-beta e as políticas em storage.objects (só para esse bucket), por tipo de caminho
--     (bmg_beta_ficheiro_permitido), com uma política RESTRICTIVE para nenhuma política de outro bucket o abrir.
--  Gatilho do contrato: um contrato que deixa de estar ativo tira da agenda as tarefas futuras ainda por fazer.
--  A posição do técnico não se guarda: só a distância ao edifício e quem fez o check-in e o check-out.
--  6. O que a subempresa lê para fazer a tarefa: duas políticas SELECT novas (bmg_beta_edificios_ler_entregues e
--     bmg_beta_ativos_ler_entregues, juntam-se às que já existem) e a RPC bmg_beta_clientes_nomes (só id e nome do cliente).
--
-- Códigos de erro (a mensagem começa por «BMSnnn: »; o ecrã tira o prefixo):
--   BMS101 longe do edifício · BMS102 faltam fotos, notas ou motivo · BMS103 técnico ocupado, ausente, ou tarefa atribuída
--   BMS104 sem permissão · BMS105 o estado da tarefa não permite · BMS106 passagem de estado do pedido inválida
--   BMS107 falta a localização. Validação das ligações: BMS001 (empresa responsável, como na 20270166100000), BMS003 edifício
--   de outro cliente, BMS004 ativo de outro edifício, BMS005 negócio de outra empresa ou cliente.
--
-- Não cria módulos novos em org_modulos nem permissões novas.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_clientes') IS NULL OR to_regclass('public.bmg_beta_edificios') IS NULL
     OR to_regclass('public.bmg_beta_ativos') IS NULL OR to_regclass('public.bmg_beta_negocios') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas bmg_beta_* (20270166100000 e 20270166200000).';
  END IF;
  IF to_regprocedure('public.bmg_beta_membro(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam bmg_beta_membro e bmg_beta_pode_editar (20270166200000).';
  END IF;
  IF to_regprocedure('public.fn_rh_pessoa_tecnica(uuid,uuid)') IS NULL OR to_regprocedure('public.fn_rh_oficios_efetivos(uuid,uuid)') IS NULL
     OR to_regprocedure('public.fn_rh_custo_hora_pessoa(uuid,uuid)') IS NULL OR to_regprocedure('public.fn_rh_pessoa_cargo_vigente(uuid,date)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as funções do RH dos técnicos (20261231998000).';
  END IF;
  IF to_regclass('public.pessoas_contas') IS NULL OR to_regclass('public.pessoas_ausencias_dias') IS NULL
     OR to_regclass('public.pessoas_vinculos') IS NULL OR to_regclass('public.ops_skill') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam tabelas do RH (pessoas_contas, pessoas_ausencias_dias, pessoas_vinculos, ops_skill).';
  END IF;
  IF to_regclass('public.bmg_beta_tarefas') IS NOT NULL OR to_regclass('public.bmg_beta_contratos') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: as tabelas da operação já existem (esta migração já correu).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_beta\_%') THEN
    RAISE EXCEPTION 'G2: já há políticas bmg_beta_* em storage.objects.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================

-- Contrato do cliente (secção 8). organization_id = a mãe.
CREATE TABLE public.bmg_beta_contratos (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id          uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id               uuid NOT NULL,
  negocio_id               uuid NULL REFERENCES public.bmg_beta_negocios (id) ON DELETE SET NULL,
  titulo                   text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  estado                   text NOT NULL DEFAULT 'rascunho' CHECK (estado IN ('rascunho', 'ativo', 'suspenso', 'terminado')),
  data_inicio              date NOT NULL,
  data_fim                 date NULL,
  tem_avenca               boolean NOT NULL DEFAULT false,
  valor_avenca             numeric(12, 2) NULL CHECK (valor_avenca IS NULL OR valor_avenca >= 0),
  periodicidade_pagamento  text NULL CHECK (periodicidade_pagamento IS NULL OR length(periodicidade_pagamento) <= 60),
  notas                    text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  created_by               uuid NULL DEFAULT auth.uid(),
  deleted_at               timestamptz NULL,
  CONSTRAINT bmg_beta_contratos_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_beta_contratos_datas CHECK (data_fim IS NULL OR data_fim >= data_inicio),
  CONSTRAINT bmg_beta_contratos_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_contratos_cliente_idx ON public.bmg_beta_contratos (organization_id, cliente_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_contratos_negocio_idx ON public.bmg_beta_contratos (negocio_id) WHERE negocio_id IS NOT NULL;

-- Rotina do contrato: gera as tarefas (secção 8).
CREATE TABLE public.bmg_beta_rotinas (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  contrato_id             uuid NOT NULL,
  edificio_id             uuid NOT NULL,
  ativo_id                uuid NULL REFERENCES public.bmg_beta_ativos (id) ON DELETE SET NULL,
  servico                 text NOT NULL CHECK (servico IN ('limpeza', 'manutencao', 'concierge')),
  nome                    text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  descricao               text NULL CHECK (descricao IS NULL OR length(descricao) <= 2000),
  frequencia              text NOT NULL CHECK (frequencia IN ('diaria', 'semanal', 'quinzenal', 'mensal', 'trimestral', 'semestral', 'anual')),
  dias_semana             integer[] NOT NULL DEFAULT '{}'
                          CHECK (dias_semana <@ ARRAY[1, 2, 3, 4, 5, 6, 7] AND cardinality(dias_semana) <= 7),
  hora_inicio             time NOT NULL DEFAULT '08:00',
  duracao_min             integer NOT NULL DEFAULT 60 CHECK (duracao_min BETWEEN 5 AND 1440),
  especialidade           text NULL CHECK (especialidade IS NULL OR length(especialidade) <= 80),
  empresa_responsavel_id  uuid NULL REFERENCES public.anew_organizations (id) ON DELETE SET NULL,
  data_inicio             date NOT NULL,
  data_fim                date NULL,
  ativa                   boolean NOT NULL DEFAULT true,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  created_by              uuid NULL DEFAULT auth.uid(),
  deleted_at              timestamptz NULL,
  CONSTRAINT bmg_beta_rotinas_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_beta_rotinas_datas CHECK (data_fim IS NULL OR data_fim >= data_inicio),
  CONSTRAINT bmg_beta_rotinas_contrato_fkey FOREIGN KEY (contrato_id, organization_id)
    REFERENCES public.bmg_beta_contratos (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_rotinas_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_rotinas_contrato_idx ON public.bmg_beta_rotinas (contrato_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_rotinas_org_idx ON public.bmg_beta_rotinas (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_rotinas_responsavel_idx ON public.bmg_beta_rotinas (empresa_responsavel_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_rotinas_edificio_idx ON public.bmg_beta_rotinas (edificio_id);
CREATE INDEX bmg_beta_rotinas_ativo_idx ON public.bmg_beta_rotinas (ativo_id) WHERE ativo_id IS NOT NULL;

-- Pedido do cliente (secção 9). A ligação à tarefa (tarefa_id) é acrescentada depois de criar as tarefas.
CREATE TABLE public.bmg_beta_pedidos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id       uuid NOT NULL,
  edificio_id      uuid NULL,
  ativo_id         uuid NULL REFERENCES public.bmg_beta_ativos (id) ON DELETE SET NULL,
  tipo             text NOT NULL CHECK (tipo IN ('rotina_nova', 'servico_pontual', 'avaria')),
  servico          text NULL CHECK (servico IS NULL OR servico IN ('limpeza', 'manutencao', 'concierge')),
  titulo           text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  descricao        text NULL CHECK (descricao IS NULL OR length(descricao) <= 4000),
  origem           text NOT NULL DEFAULT 'interno' CHECK (origem IN ('portal', 'interno')),
  estado           text NOT NULL DEFAULT 'recebido'
                   CHECK (estado IN ('recebido', 'em_analise', 'incluido', 'a_orcamentar', 'proposta_enviada', 'aceite', 'recusado', 'tarefa_criada')),
  valor_proposto   numeric(12, 2) NULL CHECK (valor_proposto IS NULL OR valor_proposto >= 0),
  destino          text NULL CHECK (destino IS NULL OR destino IN ('avenca', 'fatura')),
  motivo_recusa    text NULL CHECK (motivo_recusa IS NULL OR length(motivo_recusa) <= 1000),
  fotos            text[] NOT NULL DEFAULT '{}' CHECK (cardinality(fotos) <= 20),
  tarefa_id        uuid NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_beta_pedidos_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_beta_pedidos_recusa CHECK (estado <> 'recusado' OR length(btrim(coalesce(motivo_recusa, ''))) > 0),
  CONSTRAINT bmg_beta_pedidos_tarefa CHECK (estado <> 'tarefa_criada' OR tarefa_id IS NOT NULL),
  CONSTRAINT bmg_beta_pedidos_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_pedidos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_pedidos_org_estado_idx ON public.bmg_beta_pedidos (organization_id, estado) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_pedidos_cliente_idx ON public.bmg_beta_pedidos (cliente_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_pedidos_edificio_idx ON public.bmg_beta_pedidos (edificio_id) WHERE edificio_id IS NOT NULL;
CREATE INDEX bmg_beta_pedidos_ativo_idx ON public.bmg_beta_pedidos (ativo_id) WHERE ativo_id IS NOT NULL;
CREATE INDEX bmg_beta_pedidos_tarefa_idx ON public.bmg_beta_pedidos (tarefa_id) WHERE tarefa_id IS NOT NULL;

-- Tarefa (secções 10 e 11). organization_id = a mãe (só ela atribui).
CREATE TABLE public.bmg_beta_tarefas (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id              uuid NOT NULL,
  edificio_id             uuid NOT NULL,
  ativo_id                uuid NULL REFERENCES public.bmg_beta_ativos (id) ON DELETE SET NULL,
  origem                  text NOT NULL CHECK (origem IN ('rotina', 'pedido', 'avaria')),
  rotina_id               uuid NULL,
  pedido_id               uuid NULL,
  servico                 text NOT NULL CHECK (servico IN ('limpeza', 'manutencao', 'concierge')),
  titulo                  text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  descricao               text NULL CHECK (descricao IS NULL OR length(descricao) <= 4000),
  especialidade           text NULL CHECK (especialidade IS NULL OR length(especialidade) <= 80),
  empresa_responsavel_id  uuid NULL REFERENCES public.anew_organizations (id) ON DELETE SET NULL,
  inicio_previsto         timestamptz NOT NULL,
  duracao_min             integer NOT NULL DEFAULT 60 CHECK (duracao_min BETWEEN 5 AND 1440),
  estado                  text NOT NULL DEFAULT 'por_atribuir'
                          CHECK (estado IN ('por_atribuir', 'atribuida', 'em_curso', 'concluida', 'cancelada')),
  tecnico_pessoa_id       uuid NULL REFERENCES public.pessoas (id) ON DELETE RESTRICT,
  tecnico_nome            text NULL CHECK (tecnico_nome IS NULL OR length(tecnico_nome) <= 200),
  atribuida_em            timestamptz NULL,
  checkin_em              timestamptz NULL,
  -- A posição do técnico NÃO se guarda (só a distância ao edifício): a RPC recebe a latitude e a longitude, faz a conta e esquece-as.
  checkin_distancia_m     integer NULL CHECK (checkin_distancia_m IS NULL OR checkin_distancia_m >= 0),
  checkin_por             uuid NULL,   -- auth.uid() de quem fez o check-in (a mãe pode fazê-lo em nome do técnico)
  checkout_em             timestamptz NULL,
  checkout_por            uuid NULL,   -- auth.uid() de quem fez o check-out
  notas_fecho             text NULL CHECK (notas_fecho IS NULL OR length(notas_fecho) <= 4000),
  -- Sem CHECK de «pelo menos uma foto» na concluída: a regra vive em bmg_beta_tarefa_checkout (BMS102), para os dados antigos e de exemplo.
  fotos_fecho             text[] NOT NULL DEFAULT '{}' CHECK (cardinality(fotos_fecho) <= 20),
  motivo_cancelamento     text NULL CHECK (motivo_cancelamento IS NULL OR length(motivo_cancelamento) <= 1000),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  created_by              uuid NULL DEFAULT auth.uid(),
  deleted_at              timestamptz NULL,
  CONSTRAINT bmg_beta_tarefas_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_beta_tarefas_tecnico CHECK (CASE estado WHEN 'por_atribuir' THEN tecnico_pessoa_id IS NULL
                                                         WHEN 'cancelada' THEN true
                                                         ELSE tecnico_pessoa_id IS NOT NULL END),
  CONSTRAINT bmg_beta_tarefas_checkin CHECK (estado NOT IN ('em_curso', 'concluida') OR checkin_em IS NOT NULL),
  CONSTRAINT bmg_beta_tarefas_checkout CHECK (estado <> 'concluida' OR checkout_em IS NOT NULL),
  CONSTRAINT bmg_beta_tarefas_cancelamento CHECK (estado <> 'cancelada' OR length(btrim(coalesce(motivo_cancelamento, ''))) > 0),
  CONSTRAINT bmg_beta_tarefas_origem CHECK (origem <> 'rotina' OR rotina_id IS NOT NULL),
  CONSTRAINT bmg_beta_tarefas_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_tarefas_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_tarefas_rotina_fkey FOREIGN KEY (rotina_id, organization_id)
    REFERENCES public.bmg_beta_rotinas (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_tarefas_pedido_fkey FOREIGN KEY (pedido_id, organization_id)
    REFERENCES public.bmg_beta_pedidos (id, organization_id) ON DELETE RESTRICT
);
-- Uma ocorrência por rotina e hora: é o que torna a geração idempotente (ON CONFLICT DO NOTHING).
CREATE UNIQUE INDEX bmg_beta_tarefas_rotina_inicio_key ON public.bmg_beta_tarefas (rotina_id, inicio_previsto)
  WHERE rotina_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX bmg_beta_tarefas_org_inicio_idx ON public.bmg_beta_tarefas (organization_id, inicio_previsto) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_tarefas_org_estado_inicio_idx ON public.bmg_beta_tarefas (organization_id, estado, inicio_previsto) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_tarefas_responsavel_inicio_idx ON public.bmg_beta_tarefas (empresa_responsavel_id, inicio_previsto) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_tarefas_tecnico_inicio_idx ON public.bmg_beta_tarefas (tecnico_pessoa_id, inicio_previsto)
  WHERE tecnico_pessoa_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX bmg_beta_tarefas_edificio_inicio_idx ON public.bmg_beta_tarefas (edificio_id, inicio_previsto) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_tarefas_cliente_idx ON public.bmg_beta_tarefas (cliente_id);
CREATE INDEX bmg_beta_tarefas_ativo_idx ON public.bmg_beta_tarefas (ativo_id) WHERE ativo_id IS NOT NULL;
CREATE INDEX bmg_beta_tarefas_pedido_idx ON public.bmg_beta_tarefas (pedido_id) WHERE pedido_id IS NOT NULL;

ALTER TABLE public.bmg_beta_pedidos ADD CONSTRAINT bmg_beta_pedidos_tarefa_fkey FOREIGN KEY (tarefa_id, organization_id)
  REFERENCES public.bmg_beta_tarefas (id, organization_id) ON DELETE RESTRICT;

-- Levantamento do edifício (secção 7): vídeo, fotos e o modelo 3D (.glb).
CREATE TABLE public.bmg_beta_levantamentos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  edificio_id      uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('video', 'foto', 'modelo')),
  caminho          text NOT NULL CHECK (length(caminho) BETWEEN 1 AND 500 AND position('..' IN caminho) = 0),
  nome_ficheiro    text NOT NULL CHECK (length(btrim(nome_ficheiro)) BETWEEN 1 AND 200),
  tamanho_bytes    bigint NULL CHECK (tamanho_bytes IS NULL OR tamanho_bytes >= 0),
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  deleted_at       timestamptz NULL,
  -- {organization_id}/edificios/{edificio_id}/levantamento/{uuid}-{nome} (ver BUCKET_BETA em tiposOperacao.ts)
  CONSTRAINT bmg_beta_levantamentos_caminho CHECK (caminho LIKE organization_id::text || '/edificios/' || edificio_id::text || '/levantamento/%'),
  CONSTRAINT bmg_beta_levantamentos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_levantamentos_edificio_idx ON public.bmg_beta_levantamentos (edificio_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_levantamentos_org_idx ON public.bmg_beta_levantamentos (organization_id);

-- ==============================================================================
-- 2. Gatilhos
-- ==============================================================================
CREATE TRIGGER bmg_beta_contratos_updated_at      BEFORE UPDATE ON public.bmg_beta_contratos      FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_rotinas_updated_at        BEFORE UPDATE ON public.bmg_beta_rotinas        FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_pedidos_updated_at        BEFORE UPDATE ON public.bmg_beta_pedidos        FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_tarefas_updated_at        BEFORE UPDATE ON public.bmg_beta_tarefas        FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_levantamentos_updated_at  BEFORE UPDATE ON public.bmg_beta_levantamentos  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- O nome de um estado (tarefa ou pedido) para as mensagens de erro.
CREATE FUNCTION public.bmg_beta_nome_estado(p_estado text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE p_estado
    WHEN 'por_atribuir' THEN 'Por atribuir' WHEN 'atribuida' THEN 'Atribuída' WHEN 'em_curso' THEN 'Em curso'
    WHEN 'concluida' THEN 'Concluída' WHEN 'cancelada' THEN 'Cancelada'
    WHEN 'recebido' THEN 'Recebido' WHEN 'em_analise' THEN 'Em análise' WHEN 'incluido' THEN 'Incluído no contrato'
    WHEN 'a_orcamentar' THEN 'A orçamentar' WHEN 'proposta_enviada' THEN 'Proposta enviada' WHEN 'aceite' THEN 'Aceite'
    WHEN 'recusado' THEN 'Recusado' WHEN 'tarefa_criada' THEN 'Tarefa criada'
    ELSE coalesce(p_estado, '') END
$function$;

-- 2.1 Ligações. Os FK compostos já garantem que o cliente e o edifício são da mesma organização. Aqui: o edifício é do cliente
-- (na rotina, do cliente do contrato), o ativo é desse edifício e dessa organização, o negócio é da organização e do cliente,
-- e a empresa responsável é a mãe ou uma filha direta (PARENT_OF), como em bmg_beta_trg_validar_ativo.
-- Uma só função para as cinco tabelas: lê as colunas por to_jsonb(NEW) (as que a tabela não tem ficam nulas).
-- No pedido com ativo e sem edifício, o edifício passa a ser o do ativo.
CREATE FUNCTION public.bmg_beta_trg_validar_operacao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v           jsonb := to_jsonb(NEW);
  v_org       uuid := NEW.organization_id;
  v_cliente   uuid := (v ->> 'cliente_id')::uuid;
  v_edificio  uuid := (v ->> 'edificio_id')::uuid;
  v_ativo     uuid := (v ->> 'ativo_id')::uuid;
  v_empresa   uuid := (v ->> 'empresa_responsavel_id')::uuid;
  v_ed_cli    uuid;
  v_at_ed     uuid;
  v_at_org    uuid;
  v_antes     jsonb;
BEGIN
  -- Numa alteração que não mexe nas ligações (check-out, apagar, mudar o título…) não se valida de novo: assim uma mudança
  -- posterior noutra tabela (por exemplo o ativo mudar de edifício) não impede fechar ou apagar a linha.
  IF TG_OP = 'UPDATE' THEN
    v_antes := to_jsonb(OLD);
    IF NOT EXISTS (SELECT 1 FROM unnest(ARRAY['cliente_id', 'edificio_id', 'ativo_id', 'empresa_responsavel_id', 'negocio_id',
                                              'contrato_id']) AS k
                    WHERE (v -> k) IS DISTINCT FROM (v_antes -> k)) THEN
      RETURN NEW;
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'bmg_beta_rotinas' THEN
    SELECT c.cliente_id INTO v_cliente FROM public.bmg_beta_contratos c
     WHERE c.id = (v ->> 'contrato_id')::uuid AND c.organization_id = v_org;
  END IF;

  IF TG_TABLE_NAME = 'bmg_beta_contratos' AND v ->> 'negocio_id' IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_negocios n
                      WHERE n.id = (v ->> 'negocio_id')::uuid AND n.organization_id = v_org
                        AND (n.cliente_id IS NULL OR n.cliente_id = v_cliente)) THEN
    RAISE EXCEPTION 'BMS005: o negócio tem de ser desta empresa e deste cliente.' USING ERRCODE = '23514';
  END IF;

  IF v_ativo IS NOT NULL THEN
    SELECT a.edificio_id, a.organization_id INTO v_at_ed, v_at_org FROM public.bmg_beta_ativos a WHERE a.id = v_ativo;
    IF v_at_org IS DISTINCT FROM v_org THEN
      RAISE EXCEPTION 'BMS004: o ativo não é desta empresa.' USING ERRCODE = '23514';
    END IF;
    IF v_edificio IS NULL AND TG_TABLE_NAME = 'bmg_beta_pedidos' THEN
      NEW := jsonb_populate_record(NEW, jsonb_build_object('edificio_id', v_at_ed));
      v_edificio := v_at_ed;
    ELSIF v_at_ed IS DISTINCT FROM v_edificio THEN
      RAISE EXCEPTION 'BMS004: o ativo tem de ser do mesmo edifício.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_edificio IS NOT NULL AND v_cliente IS NOT NULL THEN
    SELECT e.cliente_id INTO v_ed_cli FROM public.bmg_beta_edificios e WHERE e.id = v_edificio AND e.organization_id = v_org;
    IF v_ed_cli IS DISTINCT FROM v_cliente THEN
      RAISE EXCEPTION 'BMS003: o edifício não é deste cliente.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF v_empresa IS NOT NULL AND v_empresa <> v_org
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h
                      WHERE h.parent_org_id = v_org AND h.child_org_id = v_empresa AND lower(h.relationship_type) = 'parent_of') THEN
    RAISE EXCEPTION 'BMS001: a empresa responsável tem de ser uma subempresa desta empresa.' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER bmg_beta_contratos_validar     BEFORE INSERT OR UPDATE ON public.bmg_beta_contratos     FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_validar_operacao();
CREATE TRIGGER bmg_beta_rotinas_validar       BEFORE INSERT OR UPDATE ON public.bmg_beta_rotinas       FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_validar_operacao();
CREATE TRIGGER bmg_beta_pedidos_validar       BEFORE INSERT OR UPDATE ON public.bmg_beta_pedidos       FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_validar_operacao();
CREATE TRIGGER bmg_beta_tarefas_validar       BEFORE INSERT OR UPDATE ON public.bmg_beta_tarefas       FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_validar_operacao();
CREATE TRIGGER bmg_beta_levantamentos_validar BEFORE INSERT OR UPDATE ON public.bmg_beta_levantamentos FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_validar_operacao();

-- 2.2 Passagens de estado do pedido (iguais a PASSAGENS_PEDIDO em tiposOperacao.ts): BMS106.
-- SECURITY INVOKER de propósito: conta o current_user de quem escreve. Pelo ecrã (PostgREST) é «authenticated»: um pedido novo
-- começa em «Recebido» e a passagem a «Tarefa criada» (e a tarefa_id) só acontece pela RPC bmg_beta_pedido_criar_tarefa
-- (SECURITY DEFINER: current_user é o dono). O editor SQL (postgres) pode inserir pedidos noutros estados (dados de exemplo).
CREATE FUNCTION public.bmg_beta_trg_pedidos_estado()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  v_rpc boolean := current_user NOT IN ('authenticated', 'anon');
  v_pode text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_rpc AND (NEW.estado <> 'recebido' OR NEW.tarefa_id IS NOT NULL) THEN
      RAISE EXCEPTION 'BMS106: um pedido novo começa em «Recebido».';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.tarefa_id IS DISTINCT FROM OLD.tarefa_id AND NOT v_rpc THEN
    RAISE EXCEPTION 'BMS106: a tarefa do pedido cria-se com o botão «Criar tarefa».';
  END IF;

  IF NEW.estado IS DISTINCT FROM OLD.estado THEN
    v_pode := CASE OLD.estado
      WHEN 'recebido'         THEN ARRAY['em_analise', 'recusado']
      WHEN 'em_analise'       THEN ARRAY['incluido', 'a_orcamentar', 'recusado']
      WHEN 'incluido'         THEN ARRAY['tarefa_criada']
      WHEN 'a_orcamentar'     THEN ARRAY['proposta_enviada', 'recusado']
      WHEN 'proposta_enviada' THEN ARRAY['aceite', 'recusado']
      WHEN 'aceite'           THEN ARRAY['tarefa_criada']
      ELSE ARRAY[]::text[] END;
    IF NOT (NEW.estado = ANY (v_pode)) THEN
      RAISE EXCEPTION 'BMS106: um pedido em «%» não pode passar a «%».',
        public.bmg_beta_nome_estado(OLD.estado), public.bmg_beta_nome_estado(NEW.estado);
    END IF;
    IF NEW.estado = 'tarefa_criada' AND (NOT v_rpc OR NEW.tarefa_id IS NULL) THEN
      RAISE EXCEPTION 'BMS106: a tarefa do pedido cria-se com o botão «Criar tarefa».';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER bmg_beta_pedidos_estado BEFORE INSERT OR UPDATE ON public.bmg_beta_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_pedidos_estado();

-- 2.3 Guarda das colunas da tarefa.
-- Escolha: o mesmo molde de fn_hr_cargos_tecnico_obra_guarda (20261231998000), pelo current_user, em vez de uma variável de
-- sessão. Este gatilho é SECURITY INVOKER: numa escrita direta pelo ecrã (PostgREST) o current_user é «authenticated» e então
-- o estado, o técnico, a atribuição, o check-in, o check-out e o cancelamento NÃO mudam (BMS105), nem a hora, a duração ou a
-- empresa de uma tarefa com técnico (BMS103: tirar o técnico primeiro, senão a hora nova escapava à verificação de técnico
-- ocupado). Dentro das RPC (SECURITY DEFINER) o current_user é o dono das funções e a escrita passa: as regras estão lá
-- (BMS101 a BMS107). O editor SQL (postgres) e o service_role também passam: são de confiança e servem os dados de exemplo.
-- É simples e não depende de nada que o utilizador consiga pôr (uma variável de sessão pode ser posta por qualquer SQL; o
-- current_user não).
-- Numa inserção direta (a mãe com edição) a tarefa nasce «Por atribuir», sem técnico, sem rotina e sem pedido.
CREATE FUNCTION public.bmg_beta_trg_tarefas_guarda()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'por_atribuir' OR NEW.tecnico_pessoa_id IS NOT NULL OR NEW.tecnico_nome IS NOT NULL OR NEW.atribuida_em IS NOT NULL
       OR NEW.checkin_em IS NOT NULL OR NEW.checkin_distancia_m IS NOT NULL OR NEW.checkin_por IS NOT NULL
       OR NEW.checkout_em IS NOT NULL OR NEW.checkout_por IS NOT NULL OR NEW.notas_fecho IS NOT NULL OR cardinality(NEW.fotos_fecho) > 0
       OR NEW.motivo_cancelamento IS NOT NULL OR NEW.rotina_id IS NOT NULL OR NEW.pedido_id IS NOT NULL OR NEW.origem = 'rotina' THEN
      RAISE EXCEPTION 'BMS105: uma tarefa nova começa «Por atribuir»; o técnico, o check-in e o check-out vêm dos botões da tarefa.';
    END IF;
    RETURN NEW;
  END IF;

  IF ROW(NEW.estado, NEW.tecnico_pessoa_id, NEW.tecnico_nome, NEW.atribuida_em, NEW.checkin_em, NEW.checkin_distancia_m,
         NEW.checkin_por, NEW.checkout_em, NEW.checkout_por, NEW.notas_fecho, NEW.fotos_fecho, NEW.motivo_cancelamento,
         NEW.organization_id, NEW.origem, NEW.rotina_id, NEW.pedido_id)
     IS DISTINCT FROM
     ROW(OLD.estado, OLD.tecnico_pessoa_id, OLD.tecnico_nome, OLD.atribuida_em, OLD.checkin_em, OLD.checkin_distancia_m,
         OLD.checkin_por, OLD.checkout_em, OLD.checkout_por, OLD.notas_fecho, OLD.fotos_fecho, OLD.motivo_cancelamento,
         OLD.organization_id, OLD.origem, OLD.rotina_id, OLD.pedido_id) THEN
    RAISE EXCEPTION 'BMS105: o estado, o técnico, o check-in e o check-out só mudam pelos botões da tarefa.';
  END IF;

  -- Uma tarefa começada ou feita fica como estava: o que o técnico fez não passa a ter sido feito noutro sítio ou noutra coisa.
  IF OLD.estado IN ('em_curso', 'concluida')
     AND ROW(NEW.cliente_id, NEW.edificio_id, NEW.ativo_id, NEW.servico, NEW.titulo, NEW.descricao, NEW.especialidade, NEW.created_by)
         IS DISTINCT FROM
         ROW(OLD.cliente_id, OLD.edificio_id, OLD.ativo_id, OLD.servico, OLD.titulo, OLD.descricao, OLD.especialidade, OLD.created_by) THEN
    RAISE EXCEPTION 'BMS105: uma tarefa «%» já não muda de cliente, de lugar nem de descrição.', public.bmg_beta_nome_estado(OLD.estado);
  END IF;

  IF OLD.tecnico_pessoa_id IS NOT NULL
     AND ROW(NEW.inicio_previsto, NEW.duracao_min, NEW.empresa_responsavel_id)
         IS DISTINCT FROM ROW(OLD.inicio_previsto, OLD.duracao_min, OLD.empresa_responsavel_id) THEN
    RAISE EXCEPTION 'BMS103: a tarefa já tem técnico. Tire o técnico antes de mudar a hora, a duração ou a empresa.';
  END IF;

  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at AND OLD.estado IN ('em_curso', 'concluida') THEN
    RAISE EXCEPTION 'BMS105: uma tarefa «%» não se apaga.', public.bmg_beta_nome_estado(OLD.estado);
  END IF;
  RETURN NEW;
END;
$function$;

-- «a_guarda» corre antes de «validar» e de «updated_at» (os gatilhos BEFORE correm por ordem alfabética do nome).
CREATE TRIGGER bmg_beta_tarefas_a_guarda BEFORE INSERT OR UPDATE ON public.bmg_beta_tarefas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_tarefas_guarda();

-- 2.4 Contrato que deixa de estar ativo (suspenso, terminado, rascunho ou apagado): as tarefas FUTURAS das suas rotinas ainda
-- «Por atribuir» ou «Atribuída» saem da agenda (deleted_at). Voltar a «Ativo» não gera nada sozinho: o ecrã chama a geração.
-- SECURITY DEFINER: a escrita nas tarefas passa a guarda (é o sistema a fazê-la, não o utilizador).
CREATE FUNCTION public.bmg_beta_trg_contrato_parou()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  UPDATE public.bmg_beta_tarefas t SET deleted_at = now()
   WHERE t.rotina_id IN (SELECT r.id FROM public.bmg_beta_rotinas r WHERE r.contrato_id = NEW.id AND r.organization_id = NEW.organization_id)
     AND t.deleted_at IS NULL AND t.inicio_previsto > now() AND t.estado IN ('por_atribuir', 'atribuida');
  RETURN NULL;
END;
$function$;

CREATE TRIGGER bmg_beta_contratos_parou AFTER UPDATE OF estado, deleted_at ON public.bmg_beta_contratos
  FOR EACH ROW
  WHEN ((OLD.estado = 'ativo' AND NEW.estado <> 'ativo') OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL))
  EXECUTE FUNCTION public.bmg_beta_trg_contrato_parou();

REVOKE ALL ON FUNCTION public.bmg_beta_trg_contrato_parou() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_validar_operacao() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_pedidos_estado() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_tarefas_guarda() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_nome_estado(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_nome_estado(text) TO authenticated, service_role;

-- ==============================================================================
-- 3. RLS
-- ==============================================================================
ALTER TABLE public.bmg_beta_contratos     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_rotinas       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_pedidos       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_tarefas       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_levantamentos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.bmg_beta_contratos, public.bmg_beta_rotinas, public.bmg_beta_pedidos, public.bmg_beta_tarefas,
              public.bmg_beta_levantamentos FROM anon, PUBLIC, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_contratos, public.bmg_beta_rotinas, public.bmg_beta_pedidos, public.bmg_beta_tarefas,
                                public.bmg_beta_levantamentos TO authenticated;
REVOKE DELETE, TRUNCATE ON public.bmg_beta_contratos, public.bmg_beta_rotinas, public.bmg_beta_pedidos, public.bmg_beta_tarefas,
                           public.bmg_beta_levantamentos FROM authenticated;
GRANT ALL ON public.bmg_beta_contratos, public.bmg_beta_rotinas, public.bmg_beta_pedidos, public.bmg_beta_tarefas,
             public.bmg_beta_levantamentos TO service_role;

-- Contratos e pedidos: só a mãe (preços e venda são dela).
CREATE POLICY bmg_beta_contratos_ler ON public.bmg_beta_contratos FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bmg_beta_contratos_criar ON public.bmg_beta_contratos FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_contratos_editar ON public.bmg_beta_contratos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

CREATE POLICY bmg_beta_pedidos_ler ON public.bmg_beta_pedidos FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bmg_beta_pedidos_criar ON public.bmg_beta_pedidos FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_pedidos_editar ON public.bmg_beta_pedidos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- Rotinas e tarefas: a mãe; e a subempresa a quem estão entregues (só leitura).
CREATE POLICY bmg_beta_rotinas_ler ON public.bmg_beta_rotinas FOR SELECT TO authenticated
  USING ((public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR (deleted_at IS NULL AND public.bmg_beta_membro(empresa_responsavel_id)));
CREATE POLICY bmg_beta_rotinas_criar ON public.bmg_beta_rotinas FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_rotinas_editar ON public.bmg_beta_rotinas FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

CREATE POLICY bmg_beta_tarefas_ler ON public.bmg_beta_tarefas FOR SELECT TO authenticated
  USING ((public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR (deleted_at IS NULL AND public.bmg_beta_membro(empresa_responsavel_id)));
CREATE POLICY bmg_beta_tarefas_criar ON public.bmg_beta_tarefas FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_tarefas_editar ON public.bmg_beta_tarefas FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- Levantamentos: a mãe escreve; a leitura (mãe e subempresas) está na secção 4, depois das funções que usa.
CREATE POLICY bmg_beta_levantamentos_criar ON public.bmg_beta_levantamentos FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_levantamentos_editar ON public.bmg_beta_levantamentos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ==============================================================================
-- 4. O que a subempresa lê para fazer a tarefa (pedido pela frente do Pulse) e ajudantes internos
-- ==============================================================================
-- O técnico precisa da morada e das coordenadas do edifício e do ativo de qualquer tarefa ou rotina entregue à sua empresa,
-- mesmo que essa empresa não seja a responsável por nenhum ativo do edifício (ou por esse ativo). Duas políticas SELECT novas,
-- que se juntam às que já existem (não as mudam). As funções são SECURITY DEFINER (sem recursão de RLS entre edifícios,
-- tarefas e rotinas) e devolvem um conjunto de ids: a política usa «id IN (SELECT …)», que o Postgres corre uma vez por
-- consulta e não uma vez por linha. A ficha do cliente continua fechada às subempresas: só o nome, pela RPC abaixo.

-- As organizações de quem chama (associação ativa, não de cliente). Interna.
CREATE FUNCTION public.bmg_beta_minhas_orgs()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT m.organization_id
    FROM public.anew_users u
    JOIN public.anew_memberships m ON m.user_id = u.id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
   WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL
$function$;

-- Os edifícios com uma tarefa ou uma rotina (não apagadas) entregue a uma organização de quem chama.
CREATE FUNCTION public.bmg_beta_edificios_entregues()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT t.edificio_id FROM public.bmg_beta_tarefas t
   WHERE t.deleted_at IS NULL AND t.empresa_responsavel_id IN (SELECT public.bmg_beta_minhas_orgs())
  UNION
  SELECT r.edificio_id FROM public.bmg_beta_rotinas r
   WHERE r.deleted_at IS NULL AND r.empresa_responsavel_id IN (SELECT public.bmg_beta_minhas_orgs())
$function$;

-- Os ativos referidos por uma tarefa ou uma rotina (não apagadas) entregue a uma organização de quem chama.
CREATE FUNCTION public.bmg_beta_ativos_entregues()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT t.ativo_id FROM public.bmg_beta_tarefas t
   WHERE t.deleted_at IS NULL AND t.ativo_id IS NOT NULL AND t.empresa_responsavel_id IN (SELECT public.bmg_beta_minhas_orgs())
  UNION
  SELECT r.ativo_id FROM public.bmg_beta_rotinas r
   WHERE r.deleted_at IS NULL AND r.ativo_id IS NOT NULL AND r.empresa_responsavel_id IN (SELECT public.bmg_beta_minhas_orgs())
$function$;

-- Os edifícios que a subempresa pode ver: os entregues (acima) e aqueles onde é responsável por algum ativo.
-- Serve a leitura dos levantamentos e dos ficheiros do levantamento no bucket.
CREATE FUNCTION public.bmg_beta_edificios_visiveis()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT x FROM public.bmg_beta_edificios_entregues() AS x
  UNION
  SELECT a.edificio_id FROM public.bmg_beta_ativos a
   WHERE a.deleted_at IS NULL AND a.empresa_responsavel_id IN (SELECT public.bmg_beta_minhas_orgs())
$function$;

CREATE POLICY bmg_beta_edificios_ler_entregues ON public.bmg_beta_edificios FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND id IN (SELECT public.bmg_beta_edificios_entregues()));
CREATE POLICY bmg_beta_ativos_ler_entregues ON public.bmg_beta_ativos FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND id IN (SELECT public.bmg_beta_ativos_entregues()));

-- Levantamentos: a mãe; e a subempresa que pode ver o edifício (ativos lá, ou tarefas ou rotinas entregues). Só leitura.
CREATE POLICY bmg_beta_levantamentos_ler ON public.bmg_beta_levantamentos FOR SELECT TO authenticated
  USING ((public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR (deleted_at IS NULL AND edificio_id IN (SELECT public.bmg_beta_edificios_visiveis())));

REVOKE ALL ON FUNCTION public.bmg_beta_minhas_orgs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_edificios_entregues() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_edificios_visiveis() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_ativos_entregues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_minhas_orgs() TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_edificios_entregues() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_edificios_visiveis() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ativos_entregues() TO authenticated, service_role;

-- ==============================================================================
-- 4b. Ajudantes internos da geração e dos ficheiros
-- ==============================================================================

-- Distância em metros (haversine), a mesma conta de distanciaMetros em tiposOperacao.ts.
CREATE FUNCTION public.bmg_beta_distancia_m(p_lat1 numeric, p_lng1 numeric, p_lat2 numeric, p_lng2 numeric)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT round(2 * 6371000 * asin(least(1::float8, sqrt(
           power(sin(radians((p_lat2 - p_lat1)::float8) / 2), 2)
           + cos(radians(p_lat1::float8)) * cos(radians(p_lat2::float8)) * power(sin(radians((p_lng2 - p_lng1)::float8) / 2), 2)))))::integer
$function$;

-- As datas de uma rotina entre p_de e p_ate (inclusive). p_inicio = data_inicio da rotina (a âncora).
--   diaria     os dias de p_dias (vazio: segunda a sexta)
--   semanal    os dias de p_dias (vazio: o dia da semana de p_inicio)
--   quinzenal  como a semanal, semana sim, semana não, a contar da semana de p_inicio
--   mensal, trimestral, semestral, anual: de 1, 3, 6 ou 12 meses a partir de p_inicio, no mesmo dia do mês
--     (se o mês não tem esse dia, o último dia: é o que o Postgres faz a date + interval de meses).
CREATE FUNCTION public.bmg_beta_datas_rotina(p_freq text, p_dias integer[], p_inicio date, p_de date, p_ate date)
RETURNS SETOF date LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  WITH base AS (
    SELECT CASE WHEN p_freq = 'diaria' THEN coalesce(nullif(p_dias, '{}'::integer[]), ARRAY[1, 2, 3, 4, 5])
                ELSE coalesce(nullif(p_dias, '{}'::integer[]), ARRAY[extract(isodow FROM p_inicio)::integer]) END AS dias,
           CASE p_freq WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END AS passo,
           p_inicio - (extract(isodow FROM p_inicio)::integer - 1) AS segunda_inicio
  )
  SELECT g::date
    FROM base, generate_series(p_de::timestamp, p_ate::timestamp, interval '1 day') AS g
   WHERE p_freq IN ('diaria', 'semanal', 'quinzenal') AND p_de <= p_ate
     AND extract(isodow FROM g)::integer = ANY (base.dias)
     AND (p_freq <> 'quinzenal' OR ((g::date - base.segunda_inicio) / 7) % 2 = 0)
  UNION ALL
  SELECT x.dia
    FROM base
   CROSS JOIN LATERAL (
     SELECT (p_inicio + make_interval(months => k * base.passo))::date AS dia
       FROM generate_series(0, ((extract(year FROM p_ate)::integer - extract(year FROM p_inicio)::integer) * 12
                                + extract(month FROM p_ate)::integer - extract(month FROM p_inicio)::integer) / base.passo + 1) AS k
   ) x
   WHERE base.passo IS NOT NULL AND p_de <= p_ate AND x.dia BETWEEN p_de AND p_ate
$function$;

-- A geração das tarefas, SEM verificação de quem chama. Só para postgres e service_role (editor SQL, scripts) e para as RPC.
-- Rotinas ativas de contratos ativos, de max(hoje, início da rotina, início do contrato) até min(p_ate, fim da rotina, fim do
-- contrato), com p_ate no máximo a 120 dias. Hora = hora_inicio em Europe/Lisbon. Idempotente (índice único rotina + hora).
-- Com p_rotina: só essa rotina e só as ocorrências ainda por vir (é o que bmg_beta_rotina_refazer usa).
-- Nunca cria uma segunda tarefa da mesma rotina no mesmo dia (Europe/Lisbon), mesmo com outra hora.
CREATE FUNCTION public.bmg_beta_gerar_tarefas_interno(p_org uuid, p_ate date DEFAULT NULL, p_rotina uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_ate  date;
  v_n    integer;
BEGIN
  IF p_org IS NULL THEN
    RETURN 0;
  END IF;
  v_ate := least(coalesce(p_ate, v_hoje + 28), v_hoje + 120);
  IF v_ate < v_hoje THEN
    RETURN 0;
  END IF;

  INSERT INTO public.bmg_beta_tarefas (organization_id, cliente_id, edificio_id, ativo_id, origem, rotina_id, servico, titulo, descricao,
                                       especialidade, empresa_responsavel_id, inicio_previsto, duracao_min, estado)
  SELECT r.organization_id, c.cliente_id, r.edificio_id, r.ativo_id, 'rotina', r.id, r.servico, r.nome, r.descricao,
         r.especialidade, r.empresa_responsavel_id, (d.dia + r.hora_inicio) AT TIME ZONE 'Europe/Lisbon', r.duracao_min, 'por_atribuir'
    FROM public.bmg_beta_rotinas r
    JOIN public.bmg_beta_contratos c ON c.id = r.contrato_id AND c.organization_id = r.organization_id
   CROSS JOIN LATERAL public.bmg_beta_datas_rotina(r.frequencia, r.dias_semana, r.data_inicio,
                                                   greatest(v_hoje, r.data_inicio, c.data_inicio),
                                                   least(v_ate, r.data_fim, c.data_fim)) AS d(dia)
   WHERE r.organization_id = p_org AND r.ativa AND r.deleted_at IS NULL
     AND c.estado = 'ativo' AND c.deleted_at IS NULL
     AND (p_rotina IS NULL OR r.id = p_rotina)
     AND (p_rotina IS NULL OR (d.dia + r.hora_inicio) AT TIME ZONE 'Europe/Lisbon' > now())
     -- uma ocorrência por rotina e por dia: se a hora mudou sem passar pelo «refazer», não se cria outra no mesmo dia
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas x
                      WHERE x.rotina_id = r.id AND x.deleted_at IS NULL
                        AND (x.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date = d.dia)
  ON CONFLICT (rotina_id, inicio_previsto) WHERE rotina_id IS NOT NULL AND deleted_at IS NULL DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- Quem lê e quem escreve cada ficheiro do bucket bmg-beta. Caminhos aceites (e mais nenhum):
--   {mae}/edificios/{edificio}/levantamento/{ficheiro}   {mae}/tarefas/{tarefa}/{ficheiro}   {mae}/pedidos/{pedido}/{ficheiro}
-- {mae} é uma organização gestao_fm. Regras:
--   a) a mãe com bmg_beta_pode_editar lê e escreve tudo; a mãe só membro lê tudo e não escreve;
--   b) pedidos: só a mãe;
--   c) levantamento: as filhas só leem, e só dos edifícios que podem ver (ativos lá, ou tarefas ou rotinas entregues);
--   d) tarefas: lê quem é membro da empresa responsável pela tarefa; escreve o técnico da tarefa (conta ativa ligada à pessoa,
--      ainda membro da empresa responsável) e só com a tarefa «Em curso».
-- Usada pelas políticas de storage.objects: ler com (name), carregar com (name, true).
CREATE FUNCTION public.bmg_beta_ficheiro_permitido(p_nome text, p_escrita boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uuid  constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  v_org   uuid;
  v_tipo  text;
  v_id    uuid;
  t       record;
BEGIN
  -- o formato confirma-se antes de qualquer cast a uuid
  IF p_nome IS NULL OR position('..' IN p_nome) > 0
     OR p_nome !~ ('^' || v_uuid || '/(edificios/' || v_uuid || '/levantamento|tarefas/' || v_uuid || '|pedidos/' || v_uuid || ')/[^/]+$') THEN
    RETURN false;
  END IF;
  v_org := split_part(p_nome, '/', 1)::uuid;
  v_tipo := split_part(p_nome, '/', 2);
  v_id := split_part(p_nome, '/', 3)::uuid;

  IF NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = v_org AND op.tipo_negocio = 'gestao_fm') THEN
    RETURN false;
  END IF;
  IF public.bmg_beta_pode_editar(v_org) THEN
    RETURN true;
  END IF;
  IF public.bmg_beta_membro(v_org) THEN
    RETURN NOT coalesce(p_escrita, false);
  END IF;

  IF v_tipo = 'edificios' THEN
    RETURN NOT coalesce(p_escrita, false)
       AND EXISTS (SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = v_id AND e.organization_id = v_org AND e.deleted_at IS NULL)
       AND v_id IN (SELECT public.bmg_beta_edificios_visiveis());
  ELSIF v_tipo = 'tarefas' THEN
    SELECT x.estado, x.tecnico_pessoa_id, x.empresa_responsavel_id INTO t
      FROM public.bmg_beta_tarefas x WHERE x.id = v_id AND x.organization_id = v_org AND x.deleted_at IS NULL;
    IF NOT FOUND OR NOT public.bmg_beta_membro(t.empresa_responsavel_id) THEN
      RETURN false;
    END IF;
    IF NOT coalesce(p_escrita, false) THEN
      RETURN true;
    END IF;
    RETURN t.estado = 'em_curso'
       AND EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                    WHERE pc.pessoa_id = t.tecnico_pessoa_id AND pc.estado = 'activa'
                      AND u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL);
  END IF;
  RETURN false;   -- pedidos: só a mãe
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_distancia_m(numeric, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_datas_rotina(text, integer[], date, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_gerar_tarefas_interno(uuid, date, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_distancia_m(numeric, numeric, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_datas_rotina(text, integer[], date, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_gerar_tarefas_interno(uuid, date, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.bmg_beta_ficheiro_permitido(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ficheiro_permitido(text, boolean) TO authenticated, service_role;

-- ==============================================================================
-- 5. RPC (SECURITY DEFINER, search_path vazio; todas confirmam quem chama antes de fazer seja o que for)
-- ==============================================================================

-- 5.1 Técnicos. Mãe: os das filhas diretas. Filha: os seus. Técnico = pessoa ativa com o cargo vigente técnico de obra
-- (fn_rh_pessoa_tecnica). custo_hora só para a mãe com edição, o administrador de sistema ou quem tem hr.pessoas.retribuicao.view
-- na empresa da pessoa: um técnico não vê o custo dos colegas.
CREATE FUNCTION public.bmg_beta_tecnicos(p_org uuid)
RETURNS SETOF json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo      text;
  v_mae       uuid;
  v_empresas  uuid[];
  v_ve_mae    boolean;
  v_uid       uuid := (SELECT auth.uid());
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  IF p_org IS NULL OR NOT public.bmg_beta_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver os técnicos desta empresa.' USING ERRCODE = '42501';
  END IF;

  SELECT op.tipo_negocio INTO v_tipo FROM public.org_perfil op WHERE op.organization_id = p_org;
  IF v_tipo = 'gestao_fm' THEN
    v_mae := p_org;
    v_empresas := ARRAY(SELECT h.child_org_id FROM public.anew_hierarchy h
                         WHERE h.parent_org_id = p_org AND lower(h.relationship_type) = 'parent_of');
  ELSIF v_tipo IN ('limpeza', 'manutencao', 'concierge') THEN
    v_empresas := ARRAY[p_org];
    SELECT h.parent_org_id INTO v_mae
      FROM public.anew_hierarchy h JOIN public.org_perfil op ON op.organization_id = h.parent_org_id AND op.tipo_negocio = 'gestao_fm'
     WHERE h.child_org_id = p_org AND lower(h.relationship_type) = 'parent_of'
     LIMIT 1;
  ELSE
    RETURN;
  END IF;
  v_ve_mae := (v_mae IS NOT NULL AND public.bmg_beta_pode_editar(v_mae)) OR public.is_system_admin_user(v_uid);

  RETURN QUERY
  SELECT json_build_object(
           'pessoa_id', p.id,
           'nome', p.nome_completo,
           'empresa_id', p.organization_id,
           'empresa_nome', o.name,
           'cargo', coalesce(c.nome, p.cargo),
           'oficios', coalesce((SELECT json_agg(DISTINCT s.nome ORDER BY s.nome)
                                  FROM public.fn_rh_oficios_efetivos(p.organization_id, p.id) e
                                  JOIN public.ops_skill s ON s.id = e.skill_id), '[]'::json),
           'zona', p.local_trabalho,
           'telefone', p.telefone_trabalho,
           'subcontratado', EXISTS (SELECT 1 FROM public.pessoas_vinculos v
                                     WHERE v.pessoa_id = p.id AND v.organization_id = p.organization_id AND v.deleted_at IS NULL
                                       AND v.estado = 'activo' AND v.tipo_contrato = 'prestacao_servicos'),
           'custo_hora', CASE WHEN v_ve_mae OR public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.view', p.organization_id)
                              THEN public.fn_rh_custo_hora_pessoa(p.organization_id, p.id) END,
           'sou_eu', EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                              WHERE pc.pessoa_id = p.id AND pc.estado = 'activa'
                                AND u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL))
    FROM public.pessoas p
    JOIN public.anew_organizations o ON o.id = p.organization_id
    LEFT JOIN public.hr_cargos c ON c.id = public.fn_rh_pessoa_cargo_vigente(p.id) AND c.organization_id = p.organization_id
   WHERE p.organization_id = ANY (v_empresas) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
     AND public.fn_rh_pessoa_tecnica(p.organization_id, p.id)
   ORDER BY o.name, p.nome_completo;
END;
$function$;

-- 5.2 Gerar as tarefas em falta (só a mãe com edição). p_ate nulo: hoje (Europe/Lisbon) + 28 dias.
CREATE FUNCTION public.bmg_beta_gerar_tarefas(p_org uuid, p_ate date DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  IF p_org IS NULL OR NOT public.bmg_beta_pode_editar(p_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services gera as tarefas das rotinas.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_gerar_tarefas_interno(p_org, p_ate, NULL);
END;
$function$;

-- 5.3 Refazer as tarefas futuras de uma rotina (mudou a frequência, a hora, as datas, ou foi desligada).
-- Apaga (deleted_at) as futuras ainda «Por atribuir» ou «Atribuída» e gera de novo até ao mesmo horizonte (no mínimo 28 dias).
-- As passadas, as em curso, as concluídas e as canceladas ficam.
CREATE FUNCTION public.bmg_beta_rotina_refazer(p_rotina uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org  uuid;
  v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_ate  date;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  -- FOR UPDATE: dois «refazer» da mesma rotina não correm ao mesmo tempo
  SELECT r.organization_id INTO v_org FROM public.bmg_beta_rotinas r WHERE r.id = p_rotina FOR UPDATE;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para mudar esta rotina.' USING ERRCODE = '42501';
  END IF;

  SELECT max((t.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date) INTO v_ate
    FROM public.bmg_beta_tarefas t
   WHERE t.rotina_id = p_rotina AND t.deleted_at IS NULL AND t.inicio_previsto > now();

  UPDATE public.bmg_beta_tarefas t SET deleted_at = now()
   WHERE t.rotina_id = p_rotina AND t.deleted_at IS NULL AND t.inicio_previsto > now()
     AND t.estado IN ('por_atribuir', 'atribuida');

  RETURN public.bmg_beta_gerar_tarefas_interno(v_org, greatest(coalesce(v_ate, v_hoje + 28), v_hoje + 28), p_rotina);
END;
$function$;

-- 5.4 Atribuir técnico (só a mãe). p_pessoa nulo tira o técnico. BMS103: ausência aprovada nesse dia ou outra tarefa nessa hora.
-- O técnico tem de ser de uma filha direta da mãe (os mesmos que bmg_beta_tecnicos devolve à mãe). Ausência: só bloqueia um dia
-- inteiro (soma de fraccao_dia aprovada >= 1); meio dia não bloqueia. A empresa responsável passa a ser a empresa da pessoa.
-- Tirar o técnico repõe a empresa de origem: a da rotina; senão a filha do serviço; senão fica como está.
-- anew_hierarchy não tem coluna de estado nem de apagado (confirmado na migração de base): todas as ligações contam.
CREATE FUNCTION public.bmg_beta_atribuir_tarefa(p_tarefa uuid, p_pessoa uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t     public.bmg_beta_tarefas;
  v_p   record;
  v_fim timestamptz;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.bmg_beta_tarefas WHERE id = p_tarefa AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(t.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services atribui técnicos.' USING ERRCODE = '42501';
  END IF;
  IF t.estado NOT IN ('por_atribuir', 'atribuida') THEN
    RAISE EXCEPTION 'BMS105: uma tarefa «%» já não muda de técnico.', public.bmg_beta_nome_estado(t.estado);
  END IF;

  IF p_pessoa IS NULL THEN
    UPDATE public.bmg_beta_tarefas
       SET tecnico_pessoa_id = NULL, tecnico_nome = NULL, atribuida_em = NULL, estado = 'por_atribuir',
           empresa_responsavel_id = coalesce(
             (SELECT r.empresa_responsavel_id FROM public.bmg_beta_rotinas r WHERE r.id = t.rotina_id),
             (SELECT h.child_org_id FROM public.anew_hierarchy h
                JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio = t.servico
               WHERE h.parent_org_id = t.organization_id AND lower(h.relationship_type) = 'parent_of'
               LIMIT 1),
             t.empresa_responsavel_id)
     WHERE id = t.id;
    RETURN;
  END IF;

  SELECT p.id, p.organization_id, p.nome_completo INTO v_p
    FROM public.pessoas p
   WHERE p.id = p_pessoa AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
     AND EXISTS (SELECT 1 FROM public.anew_hierarchy h
                  WHERE h.parent_org_id = t.organization_id AND h.child_org_id = p.organization_id
                    AND lower(h.relationship_type) = 'parent_of');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMS104: essa pessoa não é técnico das subempresas.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.fn_rh_pessoa_tecnica(v_p.organization_id, v_p.id) THEN
    RAISE EXCEPTION 'BMS104: essa pessoa não é técnico das subempresas.' USING ERRCODE = '42501';
  END IF;

  -- duas atribuições à mesma pessoa ao mesmo tempo não passam ambas pela verificação de «ocupado»
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_tecnico:' || p_pessoa::text));

  v_fim := t.inicio_previsto + make_interval(mins => t.duracao_min);
  IF EXISTS (SELECT 1 FROM public.pessoas_ausencias_dias d
              WHERE d.pessoa_id = p_pessoa AND d.estado = 'aprovado'
                AND d.data BETWEEN (t.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date
                               AND ((v_fim - interval '1 second') AT TIME ZONE 'Europe/Lisbon')::date
              GROUP BY d.data
             HAVING sum(d.fraccao_dia) >= 1) THEN
    RAISE EXCEPTION 'BMS103: % está ausente nesse dia.', v_p.nome_completo;
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_tarefas o
              WHERE o.tecnico_pessoa_id = p_pessoa AND o.id <> t.id AND o.deleted_at IS NULL
                AND o.estado IN ('atribuida', 'em_curso')
                AND o.inicio_previsto < v_fim
                AND o.inicio_previsto + make_interval(mins => o.duracao_min) > t.inicio_previsto) THEN
    RAISE EXCEPTION 'BMS103: % já tem outra tarefa nessa hora.', v_p.nome_completo;
  END IF;

  UPDATE public.bmg_beta_tarefas
     SET tecnico_pessoa_id = v_p.id, tecnico_nome = v_p.nome_completo, atribuida_em = now(), estado = 'atribuida',
         empresa_responsavel_id = v_p.organization_id
   WHERE id = t.id;
END;
$function$;

-- 5.5 Check-in. Quem chama: o técnico da tarefa (conta ativa em pessoas_contas e ainda membro da empresa responsável) ou a
-- mãe com edição. Só a partir de 3 horas antes da hora marcada (BMS105); depois, sem limite (uma tarefa atrasada ainda se faz).
-- A posição recebida só serve para a conta da distância: não se guarda. Guarda quem fez (checkin_por).
-- Sem coordenadas: BMS107. Edifício com coordenadas e a mais de 50 m: BMS101. Edifício sem coordenadas: aceita, distância nula.
-- Devolve a distância em metros (ou nulo).
CREATE FUNCTION public.bmg_beta_tarefa_checkin(p_tarefa uuid, p_lat numeric, p_lng numeric)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t       public.bmg_beta_tarefas;
  v_ed    record;
  v_dist  integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.bmg_beta_tarefas WHERE id = p_tarefa AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND
     OR NOT ((EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                       WHERE pc.pessoa_id = t.tecnico_pessoa_id AND pc.estado = 'activa'
                         AND u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL)
              AND public.bmg_beta_membro(t.empresa_responsavel_id))
             OR public.bmg_beta_pode_editar(t.organization_id)) THEN
    RAISE EXCEPTION 'BMS104: esta tarefa não é sua.' USING ERRCODE = '42501';
  END IF;
  IF t.estado <> 'atribuida' THEN
    RAISE EXCEPTION 'BMS105: uma tarefa «%» não começa.', public.bmg_beta_nome_estado(t.estado);
  END IF;
  IF now() < t.inicio_previsto - interval '3 hours' THEN
    RAISE EXCEPTION 'BMS105: ainda é cedo para começar esta tarefa. Pode fazer o check-in a partir das % do dia %.',
      to_char((t.inicio_previsto - interval '3 hours') AT TIME ZONE 'Europe/Lisbon', 'HH24:MI'),
      to_char((t.inicio_previsto - interval '3 hours') AT TIME ZONE 'Europe/Lisbon', 'FMDD');
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'BMS107: ligue a localização do telemóvel para começar a tarefa.';
  END IF;

  SELECT e.latitude, e.longitude INTO v_ed FROM public.bmg_beta_edificios e WHERE e.id = t.edificio_id;
  IF v_ed.latitude IS NOT NULL AND v_ed.longitude IS NOT NULL THEN
    v_dist := public.bmg_beta_distancia_m(p_lat, p_lng, v_ed.latitude, v_ed.longitude);
    IF v_dist > 50 THEN
      RAISE EXCEPTION 'BMS101: está a % m do edifício. Para começar, tem de estar a menos de 50 m.', v_dist;
    END IF;
  END IF;

  UPDATE public.bmg_beta_tarefas
     SET estado = 'em_curso', checkin_em = now(), checkin_distancia_m = v_dist, checkin_por = (SELECT auth.uid())
   WHERE id = t.id;
  RETURN v_dist;
END;
$function$;

-- 5.6 Check-out. Quem chama: como no check-in. Notas e pelo menos uma foto (BMS102). As fotos têm de estar no bucket, em
-- {org}/tarefas/{tarefa}/. Guarda quem fez (checkout_por).
CREATE FUNCTION public.bmg_beta_tarefa_checkout(p_tarefa uuid, p_notas text, p_fotos text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t         public.bmg_beta_tarefas;
  v_notas   text := nullif(btrim(coalesce(p_notas, '')), '');
  v_fotos   text[];
  v_prefixo text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.bmg_beta_tarefas WHERE id = p_tarefa AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND
     OR NOT ((EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                       WHERE pc.pessoa_id = t.tecnico_pessoa_id AND pc.estado = 'activa'
                         AND u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL)
              AND public.bmg_beta_membro(t.empresa_responsavel_id))
             OR public.bmg_beta_pode_editar(t.organization_id)) THEN
    RAISE EXCEPTION 'BMS104: esta tarefa não é sua.' USING ERRCODE = '42501';
  END IF;
  IF t.estado <> 'em_curso' THEN
    RAISE EXCEPTION 'BMS105: uma tarefa «%» não se fecha.', public.bmg_beta_nome_estado(t.estado);
  END IF;

  v_fotos := ARRAY(SELECT DISTINCT btrim(f) FROM unnest(coalesce(p_fotos, '{}'::text[])) AS f WHERE nullif(btrim(f), '') IS NOT NULL);
  IF v_notas IS NULL OR cardinality(v_fotos) = 0 THEN
    RAISE EXCEPTION 'BMS102: para fechar a tarefa, junte as notas e pelo menos uma foto.';
  END IF;
  IF length(v_notas) > 4000 OR cardinality(v_fotos) > 20 THEN
    RAISE EXCEPTION 'BMS102: as notas vão até 4000 letras e as fotos até 20.';
  END IF;
  v_prefixo := t.organization_id::text || '/tarefas/' || t.id::text || '/';
  IF EXISTS (SELECT 1 FROM unnest(v_fotos) AS f
              WHERE left(f, length(v_prefixo)) <> v_prefixo OR position('..' IN f) > 0
                 OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'bmg-beta' AND so.name = f)) THEN
    RAISE EXCEPTION 'BMS102: uma das fotos não chegou a ser carregada. Tente juntá-la de novo.';
  END IF;

  UPDATE public.bmg_beta_tarefas
     SET estado = 'concluida', checkout_em = now(), checkout_por = (SELECT auth.uid()), notas_fecho = v_notas, fotos_fecho = v_fotos
   WHERE id = t.id;
END;
$function$;

-- 5.7 Cancelar (só a mãe; motivo obrigatório). Por atribuir, atribuída ou em curso.
CREATE FUNCTION public.bmg_beta_tarefa_cancelar(p_tarefa uuid, p_motivo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t        public.bmg_beta_tarefas;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.bmg_beta_tarefas WHERE id = p_tarefa AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(t.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services cancela tarefas.' USING ERRCODE = '42501';
  END IF;
  IF t.estado NOT IN ('por_atribuir', 'atribuida', 'em_curso') THEN
    RAISE EXCEPTION 'BMS105: uma tarefa «%» já não se cancela.', public.bmg_beta_nome_estado(t.estado);
  END IF;
  IF v_motivo IS NULL OR length(v_motivo) > 1000 THEN
    RAISE EXCEPTION 'BMS102: escreva o motivo do cancelamento (até 1000 letras).';
  END IF;

  UPDATE public.bmg_beta_tarefas SET estado = 'cancelada', motivo_cancelamento = v_motivo WHERE id = t.id;
END;
$function$;

-- 5.8 Criar a tarefa de um pedido (só a mãe). Pedido «Incluído no contrato» ou «Aceite». Origem «avaria» se o pedido é avaria,
-- senão «pedido». Serviço: o do pedido, ou o do tipo do ativo. Empresa: a responsável pelo ativo, ou a filha desse serviço.
-- O pedido passa a «Tarefa criada». Devolve o id da tarefa.
CREATE FUNCTION public.bmg_beta_pedido_criar_tarefa(p_pedido uuid, p_inicio timestamptz, p_duracao_min integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pd         public.bmg_beta_pedidos;
  v_tipo     text;
  v_resp     uuid;
  v_servico  text;
  v_empresa  uuid;
  v_id       uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO pd FROM public.bmg_beta_pedidos WHERE id = p_pedido AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(pd.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services cria tarefas dos pedidos.' USING ERRCODE = '42501';
  END IF;
  IF pd.estado NOT IN ('incluido', 'aceite') THEN
    RAISE EXCEPTION 'BMS106: só um pedido incluído no contrato ou aceite passa a tarefa (este está «%»).',
      public.bmg_beta_nome_estado(pd.estado);
  END IF;
  IF p_inicio IS NULL OR p_duracao_min IS NULL OR p_duracao_min NOT BETWEEN 5 AND 1440 THEN
    RAISE EXCEPTION 'BMS105: indique a hora de início e uma duração entre 5 minutos e 24 horas.';
  END IF;
  IF pd.edificio_id IS NULL THEN
    RAISE EXCEPTION 'BMS106: o pedido não tem edifício. Indique o edifício antes de criar a tarefa.';
  END IF;

  IF pd.ativo_id IS NOT NULL THEN
    SELECT a.tipo, a.empresa_responsavel_id INTO v_tipo, v_resp FROM public.bmg_beta_ativos a WHERE a.id = pd.ativo_id;
  END IF;
  v_servico := coalesce(pd.servico, CASE v_tipo WHEN 'equipamento' THEN 'manutencao' WHEN 'espaco' THEN 'limpeza'
                                                 WHEN 'posto' THEN 'concierge' END);
  IF v_servico IS NULL THEN
    RAISE EXCEPTION 'BMS106: indique o serviço do pedido antes de criar a tarefa.';
  END IF;
  v_empresa := coalesce(v_resp,
    (SELECT h.child_org_id FROM public.anew_hierarchy h
       JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio = v_servico
      WHERE h.parent_org_id = pd.organization_id AND lower(h.relationship_type) = 'parent_of'
      LIMIT 1));

  INSERT INTO public.bmg_beta_tarefas (organization_id, cliente_id, edificio_id, ativo_id, origem, pedido_id, servico, titulo,
                                       descricao, empresa_responsavel_id, inicio_previsto, duracao_min, estado)
  VALUES (pd.organization_id, pd.cliente_id, pd.edificio_id, pd.ativo_id, CASE WHEN pd.tipo = 'avaria' THEN 'avaria' ELSE 'pedido' END,
          pd.id, v_servico, pd.titulo, pd.descricao, v_empresa, p_inicio, p_duracao_min, 'por_atribuir')
  RETURNING id INTO v_id;

  UPDATE public.bmg_beta_pedidos SET estado = 'tarefa_criada', tarefa_id = v_id WHERE id = pd.id;
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_tecnicos(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_gerar_tarefas(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_rotina_refazer(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_atribuir_tarefa(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_tarefa_checkin(uuid, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_tarefa_checkout(uuid, text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_tarefa_cancelar(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_pedido_criar_tarefa(uuid, timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_tecnicos(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_gerar_tarefas(uuid, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_rotina_refazer(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_atribuir_tarefa(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_tarefa_checkin(uuid, numeric, numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_tarefa_checkout(uuid, text, text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_tarefa_cancelar(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_pedido_criar_tarefa(uuid, timestamptz, integer) TO authenticated, service_role;

-- 5.9 Só o id e o nome dos clientes pedidos: quem chama é membro da organização do cliente (a mãe) ou de uma organização com
-- tarefas ou rotinas (empresa_responsavel_id) desse cliente. Sem sessão não devolve nada. Até 500 ids por chamada.
CREATE FUNCTION public.bmg_beta_clientes_nomes(p_ids uuid[])
RETURNS TABLE (id uuid, nome text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH minhas AS (SELECT public.bmg_beta_minhas_orgs() AS org)
  SELECT c.id, c.nome
    FROM public.bmg_beta_clientes c
   WHERE c.id = ANY (p_ids[1:500]) AND c.deleted_at IS NULL
     AND (c.organization_id IN (SELECT org FROM minhas)
          OR EXISTS (SELECT 1 FROM public.bmg_beta_tarefas t
                      WHERE t.cliente_id = c.id AND t.deleted_at IS NULL AND t.empresa_responsavel_id IN (SELECT org FROM minhas))
          OR EXISTS (SELECT 1 FROM public.bmg_beta_rotinas r JOIN public.bmg_beta_contratos ct ON ct.id = r.contrato_id
                      WHERE ct.cliente_id = c.id AND r.deleted_at IS NULL AND r.empresa_responsavel_id IN (SELECT org FROM minhas)))
   ORDER BY c.nome
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_clientes_nomes(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_clientes_nomes(uuid[]) TO authenticated, service_role;

-- ==============================================================================
-- 6. Bucket privado bmg-beta e políticas em storage.objects
-- ==============================================================================
-- Limite por ficheiro: 200 MB (vídeos do levantamento). ATENÇÃO: o limite global do projeto (Storage > Settings) pode ser menor
-- e é esse que manda; se um vídeo grande falhar, é lá que se sobe. Tipos: imagens, vídeos e o modelo 3D (.glb). O ecrã deve
-- mandar o tipo do .glb como model/gltf-binary (o browser às vezes não o dá); application/octet-stream fica aceite por isso.
-- Caminhos: {mae}/edificios/{edificio}/levantamento/…, {mae}/tarefas/{tarefa}/…, {mae}/pedidos/{pedido}/… (tiposOperacao.ts).
-- Quem lê e quem carrega: ver bmg_beta_ficheiro_permitido (secção 4b).
-- Sem UPDATE nem DELETE para authenticated (substituir = carregar outro ficheiro). O bucket fica fechado a anon.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('bmg-beta', 'bmg-beta', false, 209715200,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
              'video/mp4', 'video/quicktime', 'video/webm', 'model/gltf-binary', 'application/octet-stream'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY bmg_beta_ficheiros_ler ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
USING (bucket_id = 'bmg-beta' AND public.bmg_beta_ficheiro_permitido(name));
CREATE POLICY bmg_beta_ficheiros_criar ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'bmg-beta' AND public.bmg_beta_ficheiro_permitido(name, true));
-- RESTRICTIVE: uma política larga de outro bucket (por exemplo «qualquer authenticated lê») não abre este. O CASE garante que a
-- função só corre nas linhas do bmg-beta.
CREATE POLICY bmg_beta_ficheiros_restrito ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
USING (CASE WHEN bucket_id = 'bmg-beta' THEN public.bmg_beta_ficheiro_permitido(name) ELSE true END)
WITH CHECK (CASE WHEN bucket_id = 'bmg-beta' THEN public.bmg_beta_ficheiro_permitido(name, true) ELSE true END);
CREATE POLICY bmg_beta_ficheiros_fechado_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
USING (bucket_id <> 'bmg-beta') WITH CHECK (bucket_id <> 'bmg-beta');

-- ==============================================================================
-- 7. Verificação
-- ==============================================================================
DO $verificar$
DECLARE
  v_tab integer; v_fun integer; v_pol integer; v_sto integer; v_trg integer;
BEGIN
  SELECT count(*) INTO v_tab FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
     AND c.relname IN ('bmg_beta_contratos', 'bmg_beta_rotinas', 'bmg_beta_pedidos', 'bmg_beta_tarefas', 'bmg_beta_levantamentos');
  SELECT count(*) INTO v_fun FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname IN ('bmg_beta_tecnicos', 'bmg_beta_gerar_tarefas', 'bmg_beta_rotina_refazer',
     'bmg_beta_atribuir_tarefa', 'bmg_beta_tarefa_checkin', 'bmg_beta_tarefa_checkout', 'bmg_beta_tarefa_cancelar',
     'bmg_beta_pedido_criar_tarefa', 'bmg_beta_gerar_tarefas_interno');
  SELECT count(*) INTO v_pol FROM pg_policies
   WHERE schemaname = 'public' AND tablename IN ('bmg_beta_contratos', 'bmg_beta_rotinas', 'bmg_beta_pedidos', 'bmg_beta_tarefas',
                                                 'bmg_beta_levantamentos');
  SELECT count(*) INTO v_sto FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_beta\_%';
  SELECT count(*) INTO v_trg FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
   WHERE NOT t.tgisinternal AND c.relname IN ('bmg_beta_contratos', 'bmg_beta_rotinas', 'bmg_beta_pedidos', 'bmg_beta_tarefas',
                                              'bmg_beta_levantamentos');
  IF v_tab <> 5 OR v_fun <> 9 OR v_pol <> 15 OR v_sto <> 4 OR v_trg <> 13
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-beta' AND NOT public) THEN
    RAISE EXCEPTION 'V1: a estrutura não ficou completa (tabelas %, funções %, políticas %, storage %, gatilhos %).',
      v_tab, v_fun, v_pol, v_sto, v_trg;
  END IF;
  -- o que a subempresa lê para fazer a tarefa (5b)
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
       AND policyname IN ('bmg_beta_edificios_ler_entregues', 'bmg_beta_ativos_ler_entregues')) <> 2
     OR to_regprocedure('public.bmg_beta_clientes_nomes(uuid[])') IS NULL THEN
    RAISE EXCEPTION 'V1: faltam as políticas de leitura das subempresas ou a RPC bmg_beta_clientes_nomes.';
  END IF;
  -- as funções internas não estão abertas a authenticated
  IF has_function_privilege('authenticated', 'public.bmg_beta_gerar_tarefas_interno(uuid,date,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_minhas_orgs()', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: as funções internas não podem estar abertas a authenticated.';
  END IF;
  RAISE NOTICE 'V1 ok: % tabelas com RLS, % funções, % políticas, % políticas de storage, % gatilhos, bucket bmg-beta privado.',
    v_tab, v_fun, v_pol, v_sto, v_trg;
END;
$verificar$;

COMMIT;
