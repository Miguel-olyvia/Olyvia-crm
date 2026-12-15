-- ==============================================================================
-- 20270160120000 — BMG-Services, Fase 1 (3/3): ocorrências, estimativas, eventos, material (saída de stock), arrecadações e
--                  as leituras agregadas (carteira, ficha do edifício, listas)
-- ==============================================================================
-- Plano: vault/olyvia-edificios/plano-implementacao-rh-pessoas.md (Fase 1); modelo-dados-bmg.md 3.2, 6, 9.2.
-- Contrato: supabase/rascunhos/CONTRATO-fase1.md. RASCUNHO (15/12/2026): ainda não aprovado. Depende de 2027016010/110000.
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada):
--  · Tabelas: bmg_ocorrencias, bmg_estimativas, bmg_ocorrencia_eventos, bmg_ocorrencia_material, bmg_arrecadacoes.
--  · Gatilhos: gate da corretiva (BMG010) e estimativa decidida imutável (BMG011).
--  · RPC de escrita: bmg_criar_ocorrencia, bmg_editar_ocorrencia, bmg_mudar_estado_ocorrencia, bmg_nota_ocorrencia,
--    bmg_guardar_estimativa, bmg_aprovar_estimativa, bmg_aplicar_material.
-- Executar vs editar (regra do utilizador, 15/12: só o Responsável cria; o técnico executa):
--  · bmg.ocorrencias.executar (chave criada em 20270160130000) = mudar o estado no sentido do fluxo (aberta → em curso →
--    resolvida), registar material e notas, nas ocorrências da própria empresa;
--  · bmg.ocorrencias.editar = tudo o que executar faz + alterar os campos (título, prioridade, espaço, responsável, SLA…),
--    reabrir/recuar o estado e preparar estimativas. As RPC de execução aceitam executar OU editar.
--  · RPC de leitura: bmg_ler_carteira, bmg_ler_edificio, bmg_ler_ocorrencias, bmg_ler_ocorrencia, bmg_armazens_ocorrencia,
--    bmg_stock_armazem.
-- Numeração: OC-AAAA-nnnn por empresa e ano (bmg_contadores, bloqueio por linha), UNIQUE (organization_id, numero).
-- Regra do manual: uma corretiva só passa a em_curso/resolvida com uma estimativa APROVADA pelo cliente — gatilho na tabela
-- (vale para qualquer escrita) + verificação na RPC.
-- Material (bmg_aplicar_material): o técnico NÃO tem inventory.edit; a RPC verifica bmg.ocorrencias.executar/editar na empresa da
-- ocorrência e que o armazém é dessa empresa, e faz a MESMA escrita que rpc_decrement_stock faz para uma saída simples
-- (INSERT em stock_movements, movement_type 'saida'; o gatilho existente fn_stock_movements_apply bloqueia a linha de stock,
-- desce a quantidade e recusa saldo negativo). Não altera rpc_decrement_stock nem nenhuma função do inventário.
-- document_type 'ajuste' (o CHECK existente só aceita venda/compra/transferencia/ajuste; não se alarga), document_number =
-- número da ocorrência, reference_id = id da ocorrência. Respeita as reservas FIFO das Encomendas de Cliente nesse armazém
-- (fn_client_order_line_reservations_wh_base, só leitura): nunca consome stock reservado. Decimais: como o inventário
-- (fn_product_requires_integer_qty: unidades contáveis só inteiros).
-- Reversão: DROP das RPC; DROP TABLE bmg_ocorrencia_material, bmg_ocorrencia_eventos, bmg_estimativas, bmg_ocorrencias,
--           bmg_arrecadacoes (só se não houver material aplicado: os movimentos de stock ficam no inventário).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_equipamentos') IS NULL OR to_regclass('public.bmg_espacos') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam 20270160100000 / 20270160110000.';
  END IF;
  IF to_regclass('public.stock_movements') IS NULL OR to_regclass('public.stocks') IS NULL OR to_regclass('public.warehouses') IS NULL
     OR to_regclass('public.products') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas do inventário.';
  END IF;
  IF to_regprocedure('public.fn_stock_movements_apply()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.stock_movements'::regclass AND tgname = 'trg_stock_movements_apply') THEN
    RAISE EXCEPTION 'G1: falta o gatilho trg_stock_movements_apply (o stock não desceria).';
  END IF;
  IF to_regprocedure('public.fn_product_requires_integer_qty(uuid)') IS NULL
     OR to_regprocedure('public.fn_client_order_line_reservations_wh_base(uuid, uuid[])') IS NULL
     OR to_regprocedure('public.current_business_user_id()') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam funções do inventário (inteiros / reservas / utilizador).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.warehouses'::regclass AND conname = 'warehouses_id_org_key') THEN
    RAISE EXCEPTION 'G1: falta UNIQUE (id, organization_id) em warehouses.';
  END IF;
  -- o CHECK de document_type tem de aceitar 'ajuste' (não o alteramos)
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.stock_movements'::regclass
                    AND conname = 'stock_movements_document_type_check' AND pg_get_constraintdef(oid) LIKE '%''ajuste''%') THEN
    RAISE EXCEPTION 'G1: stock_movements.document_type deixou de aceitar ajuste.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_ocorrencias', 'bmg_estimativas', 'bmg_ocorrencia_eventos',
                                                           'bmg_ocorrencia_material', 'bmg_arrecadacoes')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN (
                'bmg_trg_ocorrencia_corretiva', 'bmg_trg_estimativa_imutavel', 'bmg_evento', 'bmg_oc_json', 'bmg_nome_utilizador',
                'bmg_criar_ocorrencia', 'bmg_editar_ocorrencia', 'bmg_mudar_estado_ocorrencia', 'bmg_guardar_estimativa',
                'bmg_aprovar_estimativa', 'bmg_aplicar_material', 'bmg_ler_carteira', 'bmg_ler_edificio', 'bmg_ler_ocorrencias',
                'bmg_ler_ocorrencia', 'bmg_armazens_ocorrencia', 'bmg_stock_armazem', 'bmg_stock_reservado',
                'bmg_exigir_executar', 'bmg_orgs_executar', 'bmg_nota_ocorrencia')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_ocorrencias (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,
  edificio_id           uuid NOT NULL,
  numero                text NOT NULL CHECK (numero ~ '^OC-[0-9]{4}-[0-9]{4,}$'),
  espaco_id             uuid NULL,
  equipamento_id        uuid NULL,
  titulo                text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  descricao             text NULL CHECK (descricao IS NULL OR length(descricao) <= 4000),
  tipo                  text NOT NULL DEFAULT 'pedido' CHECK (tipo IN ('preventiva', 'corretiva', 'pedido')),
  prioridade            text NOT NULL DEFAULT 'media' CHECK (prioridade IN ('alta', 'media', 'baixa')),
  estado                text NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta', 'em_curso', 'resolvida')),
  origem                text NOT NULL DEFAULT 'equipa' CHECK (origem IN ('equipa', 'concierge', 'portal', 'telefone')),
  responsavel_pessoa_id uuid NULL,
  responsavel_nome      text NULL,
  criada_em             timestamptz NOT NULL DEFAULT now(),
  resolvida_em          timestamptz NULL,
  sla_horas             smallint NULL CHECK (sla_horas IS NULL OR sla_horas BETWEEN 1 AND 720),
  fora_contrato         boolean NOT NULL DEFAULT false,
  orcamento_extra       numeric(12,2) NOT NULL DEFAULT 0 CHECK (orcamento_extra >= 0),
  demo                  boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NULL,
  updated_by            uuid NULL,
  CONSTRAINT bmg_ocorrencias_numero_uq UNIQUE (organization_id, numero),
  CONSTRAINT bmg_ocorrencias_id_org_ed_key UNIQUE (id, organization_id, edificio_id),
  CONSTRAINT bmg_ocorrencias_resolvida CHECK ((estado = 'resolvida') = (resolvida_em IS NOT NULL)),
  CONSTRAINT bmg_ocorrencias_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_ocorrencias_espaco_fkey FOREIGN KEY (espaco_id, edificio_id)
    REFERENCES public.bmg_espacos(id, edificio_id) ON DELETE SET NULL (espaco_id),
  CONSTRAINT bmg_ocorrencias_equipamento_fkey FOREIGN KEY (equipamento_id, edificio_id)
    REFERENCES public.bmg_equipamentos(id, edificio_id) ON DELETE SET NULL (equipamento_id),
  CONSTRAINT bmg_ocorrencias_responsavel_fkey FOREIGN KEY (responsavel_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (responsavel_pessoa_id)
);
CREATE INDEX bmg_ocorrencias_org_estado_idx ON public.bmg_ocorrencias (organization_id, estado);
CREATE INDEX bmg_ocorrencias_edificio_estado_idx ON public.bmg_ocorrencias (edificio_id, estado);
CREATE INDEX bmg_ocorrencias_edificio_org_idx ON public.bmg_ocorrencias (edificio_id, organization_id);
CREATE INDEX bmg_ocorrencias_espaco_idx ON public.bmg_ocorrencias (espaco_id) WHERE espaco_id IS NOT NULL;
CREATE INDEX bmg_ocorrencias_equipamento_idx ON public.bmg_ocorrencias (equipamento_id) WHERE equipamento_id IS NOT NULL;
CREATE INDEX bmg_ocorrencias_responsavel_idx ON public.bmg_ocorrencias (responsavel_pessoa_id) WHERE responsavel_pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_ocorrencias IS
  'BMG Fase 1: ocorrências (organization_id = empresa executora). Corretiva só em_curso/resolvida com estimativa aprovada (gatilho).';

CREATE TABLE public.bmg_estimativas (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  edificio_id       uuid NOT NULL,
  ocorrencia_id     uuid NOT NULL,
  versao            smallint NOT NULL CHECK (versao BETWEEN 1 AND 999),
  valor             numeric(12,2) NOT NULL CHECK (valor >= 0),
  descricao         text NULL CHECK (descricao IS NULL OR length(descricao) <= 4000),
  estado            text NOT NULL DEFAULT 'rascunho' CHECK (estado IN ('rascunho', 'enviada', 'aprovada', 'recusada', 'substituida')),
  enviada_em        timestamptz NULL,
  decidida_em       timestamptz NULL,
  decidida_por      uuid NULL,
  decidida_por_nome text NULL,
  nota_decisao      text NULL CHECK (nota_decisao IS NULL OR length(nota_decisao) <= 2000),
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NULL,
  CONSTRAINT bmg_estimativas_ocorrencia_fkey FOREIGN KEY (ocorrencia_id, organization_id, edificio_id)
    REFERENCES public.bmg_ocorrencias(id, organization_id, edificio_id) ON DELETE CASCADE,
  CONSTRAINT bmg_estimativas_versao_uq UNIQUE (ocorrencia_id, versao),
  CONSTRAINT bmg_estimativas_decisao CHECK ((estado IN ('aprovada', 'recusada')) = (decidida_em IS NOT NULL)),
  CONSTRAINT bmg_estimativas_envio CHECK (estado NOT IN ('enviada', 'aprovada', 'recusada') OR enviada_em IS NOT NULL)
);
CREATE UNIQUE INDEX bmg_estimativas_uma_aprovada_uq ON public.bmg_estimativas (ocorrencia_id) WHERE estado = 'aprovada';
CREATE INDEX bmg_estimativas_org_idx ON public.bmg_estimativas (organization_id);
CREATE INDEX bmg_estimativas_oc_fk_idx ON public.bmg_estimativas (ocorrencia_id, organization_id, edificio_id);

CREATE TABLE public.bmg_ocorrencia_eventos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  edificio_id     uuid NOT NULL,
  ocorrencia_id   uuid NOT NULL,
  tipo            text NOT NULL CHECK (tipo IN ('criada', 'editada', 'estado', 'estimativa', 'aprovacao', 'material', 'nota')),
  texto           text NOT NULL CHECK (length(texto) <= 4000),
  dados           jsonb NULL,
  em              timestamptz NOT NULL DEFAULT now(),
  por             uuid NULL,
  por_nome        text NULL,
  demo            boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_oc_eventos_ocorrencia_fkey FOREIGN KEY (ocorrencia_id, organization_id, edificio_id)
    REFERENCES public.bmg_ocorrencias(id, organization_id, edificio_id) ON DELETE CASCADE
);
CREATE INDEX bmg_oc_eventos_oc_em_idx ON public.bmg_ocorrencia_eventos (ocorrencia_id, em DESC);
CREATE INDEX bmg_oc_eventos_org_idx ON public.bmg_ocorrencia_eventos (organization_id);
CREATE INDEX bmg_oc_eventos_oc_fk_idx ON public.bmg_ocorrencia_eventos (ocorrencia_id, organization_id, edificio_id);

CREATE TABLE public.bmg_ocorrencia_material (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  edificio_id       uuid NOT NULL,
  ocorrencia_id     uuid NOT NULL,
  product_id        uuid NOT NULL REFERENCES public.products(id),
  warehouse_id      uuid NOT NULL,
  quantidade        numeric NOT NULL CHECK (quantidade > 0),
  custo_unit        numeric(12,4) NULL,
  stock_movement_id uuid NOT NULL REFERENCES public.stock_movements(id),
  documento         text NOT NULL,
  faturavel         boolean NOT NULL DEFAULT false,
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NULL,
  CONSTRAINT bmg_oc_material_movimento_uq UNIQUE (stock_movement_id),
  -- sem CASCADE: uma ocorrência com material não se apaga (o movimento de stock ficaria órfão)
  CONSTRAINT bmg_oc_material_ocorrencia_fkey FOREIGN KEY (ocorrencia_id, organization_id, edificio_id)
    REFERENCES public.bmg_ocorrencias(id, organization_id, edificio_id),
  CONSTRAINT bmg_oc_material_armazem_fkey FOREIGN KEY (warehouse_id, organization_id)
    REFERENCES public.warehouses(id, organization_id)
);
CREATE INDEX bmg_oc_material_oc_fk_idx ON public.bmg_ocorrencia_material (ocorrencia_id, organization_id, edificio_id);
CREATE INDEX bmg_oc_material_org_idx ON public.bmg_ocorrencia_material (organization_id);
CREATE INDEX bmg_oc_material_produto_idx ON public.bmg_ocorrencia_material (product_id);
CREATE INDEX bmg_oc_material_armazem_idx ON public.bmg_ocorrencia_material (warehouse_id, organization_id);

CREATE TABLE public.bmg_arrecadacoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  edificio_id     uuid NOT NULL,
  warehouse_id    uuid NOT NULL,
  demo            boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid NULL,
  CONSTRAINT bmg_arrecadacoes_armazem_uq UNIQUE (warehouse_id),
  CONSTRAINT bmg_arrecadacoes_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_arrecadacoes_armazem_fkey FOREIGN KEY (warehouse_id, organization_id)
    REFERENCES public.warehouses(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_arrecadacoes_edificio_org_idx ON public.bmg_arrecadacoes (edificio_id, organization_id);
CREATE INDEX bmg_arrecadacoes_org_idx ON public.bmg_arrecadacoes (organization_id);
COMMENT ON TABLE public.bmg_arrecadacoes IS 'BMG Fase 1: ponte armazém → edifício (arrecadação). Sem colunas em warehouses. Escrita por RPC na Fase 4.';

CREATE TRIGGER trg_bmg_ocorrencias_updated_at BEFORE UPDATE ON public.bmg_ocorrencias
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_estimativas_updated_at BEFORE UPDATE ON public.bmg_estimativas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_ocorrencias_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_ocorrencias
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_estimativas_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_estimativas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_oc_eventos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_ocorrencia_eventos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_oc_material_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_ocorrencia_material
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_arrecadacoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_arrecadacoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

-- Gate da corretiva (regra do manual): vale para QUALQUER escrita, não só para as RPC.
CREATE FUNCTION public.bmg_trg_ocorrencia_corretiva()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.tipo = 'corretiva' AND NEW.estado IN ('em_curso', 'resolvida')
     AND (TG_OP = 'INSERT' OR NEW.estado IS DISTINCT FROM OLD.estado OR NEW.tipo IS DISTINCT FROM OLD.tipo)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_estimativas e WHERE e.ocorrencia_id = NEW.id AND e.estado = 'aprovada') THEN
    RAISE EXCEPTION 'BMG010: Uma corretiva só passa a «Em curso» ou «Resolvida» com uma estimativa aprovada pelo cliente.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_bmg_ocorrencias_10_corretiva BEFORE INSERT OR UPDATE OF estado, tipo ON public.bmg_ocorrencias
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_ocorrencia_corretiva();

-- Estimativa decidida/substituída não muda.
CREATE FUNCTION public.bmg_trg_estimativa_imutavel()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF OLD.estado IN ('aprovada', 'recusada', 'substituida') THEN
    RAISE EXCEPTION 'BMG011: Esta estimativa já foi decidida e não pode ser alterada.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_bmg_estimativas_10_imutavel BEFORE UPDATE ON public.bmg_estimativas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_estimativa_imutavel();

-- Privilégios e RLS
REVOKE ALL ON public.bmg_ocorrencias, public.bmg_estimativas, public.bmg_ocorrencia_eventos, public.bmg_ocorrencia_material,
              public.bmg_arrecadacoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_ocorrencias, public.bmg_estimativas, public.bmg_ocorrencia_eventos, public.bmg_arrecadacoes TO authenticated;
-- material: todas as colunas MENOS custo_unit (custo só pela RPC com bmg.custos.ver)
GRANT SELECT (id, organization_id, edificio_id, ocorrencia_id, product_id, warehouse_id, quantidade, stock_movement_id, documento,
              faturavel, demo, created_at, created_by) ON public.bmg_ocorrencia_material TO authenticated;
GRANT ALL ON public.bmg_ocorrencias, public.bmg_estimativas, public.bmg_ocorrencia_eventos, public.bmg_ocorrencia_material,
             public.bmg_arrecadacoes TO service_role;

ALTER TABLE public.bmg_ocorrencias         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_estimativas         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_ocorrencia_eventos  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_ocorrencia_material ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_arrecadacoes        ENABLE ROW LEVEL SECURITY;

-- Ocorrências e filhos: bmg.ocorrencias.ver na empresa da linha, OU edifício onde o utilizador tem ver_grupo_edificio
-- (na dona ou numa empresa ligada). Sem isso, as ocorrências das outras empresas ficam escondidas.
CREATE POLICY bmg_ocorrencias_ler ON public.bmg_ocorrencias AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_grupo_oc()));
CREATE POLICY bmg_estimativas_ler ON public.bmg_estimativas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_grupo_oc()));
CREATE POLICY bmg_oc_eventos_ler ON public.bmg_ocorrencia_eventos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_grupo_oc()));
CREATE POLICY bmg_oc_material_ler ON public.bmg_ocorrencia_material AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_grupo_oc()));
CREATE POLICY bmg_arrecadacoes_ler ON public.bmg_arrecadacoes AS PERMISSIVE FOR SELECT TO authenticated
USING (edificio_id IN (SELECT public.bmg_edificios_visiveis()));

-- ==============================================================================
-- 2. Auxiliares internas (sem EXECUTE para clientes)
-- ==============================================================================
CREATE FUNCTION public.bmg_nome_utilizador()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(nullif(btrim(u.name), ''), u.email) FROM public.anew_users u WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL LIMIT 1
$function$;

CREATE FUNCTION public.bmg_evento(p_oc uuid, p_tipo text, p_texto text, p_dados jsonb DEFAULT NULL)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  INSERT INTO public.bmg_ocorrencia_eventos (organization_id, edificio_id, ocorrencia_id, tipo, texto, dados, por, por_nome, demo)
  SELECT o.organization_id, o.edificio_id, o.id, p_tipo, left(p_texto, 4000), p_dados, auth.uid(), public.bmg_nome_utilizador(), o.demo
    FROM public.bmg_ocorrencias o WHERE o.id = p_oc
$function$;

-- Stock reservado para Encomendas de Cliente num armazém (motor FIFO existente, só leitura).
CREATE FUNCTION public.bmg_stock_reservado(p_org uuid, p_produto uuid, p_armazem uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(sum((e ->> 'qty')::numeric), 0)
    FROM public.fn_client_order_line_reservations_wh_base(p_org, ARRAY[p_produto]) l
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l.warehouse_alloc) = 'array' THEN l.warehouse_alloc ELSE '[]'::jsonb END) e
   WHERE NOT l.is_served AND l.qty_reserved > 0 AND (e ->> 'warehouse_id')::uuid = p_armazem
$function$;

-- Executar: quem tem bmg.ocorrencias.executar OU bmg.ocorrencias.editar na empresa da ocorrência (sessão + módulo + permissão).
CREATE FUNCTION public.bmg_exigir_executar(p_org uuid, p_acao text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF public.bmg_pode('bmg.ocorrencias.editar', p_org) THEN
    PERFORM public.bmg_exigir('bmg.ocorrencias.editar', p_org, p_acao);
  ELSE
    PERFORM public.bmg_exigir('bmg.ocorrencias.executar', p_org, p_acao);
  END IF;
END;
$function$;

-- Organizações (com o módulo ativo) onde a sessão executa ocorrências: executar ∪ editar.
CREATE FUNCTION public.bmg_orgs_executar()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT x FROM (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.executar') AS x
                 UNION SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.editar')) y
   WHERE public.org_modulo_ativo(x, 'bmg_edificios')
$function$;

-- Resumo de uma ocorrência (forma única usada por todas as leituras; ver CONTRATO 1.2).
--   pode_editar = alterar campos / reabrir / estimativas; pode_executar = estado no fluxo, material e notas.
CREATE FUNCTION public.bmg_oc_json(p_id uuid, p_editar uuid[], p_executar uuid[], p_aprovar uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'edificio_id', o.edificio_id, 'edificio_nome', e.nome,
    'organization_id', o.organization_id, 'empresa', public.bmg_nome_curto(o.organization_id),
    'espaco_id', o.espaco_id, 'espaco_nome', s.nome, 'equipamento_id', o.equipamento_id, 'equipamento_nome', q.nome,
    'titulo', o.titulo, 'descricao', o.descricao, 'tipo', o.tipo, 'prioridade', o.prioridade, 'estado', o.estado,
    'origem', o.origem, 'responsavel_pessoa_id', o.responsavel_pessoa_id, 'responsavel_nome', o.responsavel_nome,
    'criada_em', o.criada_em, 'resolvida_em', o.resolvida_em, 'sla_horas', o.sla_horas,
    'sla_limite', CASE WHEN o.sla_horas IS NULL THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END,
    'fora_contrato', o.fora_contrato, 'orcamento_extra', o.orcamento_extra,
    'estimativa', (SELECT jsonb_build_object('id', x.id, 'versao', x.versao, 'valor', x.valor, 'estado', x.estado,
                                             'enviada_em', x.enviada_em, 'decidida_em', x.decidida_em)
                     FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id ORDER BY x.versao DESC LIMIT 1),
    'material_n', (SELECT count(*) FROM public.bmg_ocorrencia_material m WHERE m.ocorrencia_id = o.id),
    'pode_editar', o.organization_id = ANY (p_editar),
    'pode_executar', o.organization_id = ANY (p_executar) OR o.organization_id = ANY (p_editar),
    'pode_aprovar', o.tipo = 'corretiva' AND (o.organization_id = ANY (p_aprovar) OR e.organization_id = ANY (p_aprovar))
                    AND coalesce((SELECT x.estado FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id
                                   ORDER BY x.versao DESC LIMIT 1) = 'enviada', false))
  FROM public.bmg_ocorrencias o
  JOIN public.bmg_edificios e ON e.id = o.edificio_id
  LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id
  LEFT JOIN public.bmg_equipamentos q ON q.id = o.equipamento_id
  WHERE o.id = p_id
$function$;

-- ==============================================================================
-- 3. RPC de escrita
-- ==============================================================================
CREATE FUNCTION public.bmg_criar_ocorrencia(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_ed public.bmg_edificios%ROWTYPE;
  v_org uuid := nullif(p ->> 'organization_id', '')::uuid;
  v_id uuid;
  v_ano integer := extract(year FROM (now() AT TIME ZONE 'Europe/Lisbon'))::integer;
  v_num text;
  v_resp uuid := nullif(p ->> 'responsavel_pessoa_id', '')::uuid;
  v_eq uuid := nullif(p ->> 'equipamento_id', '')::uuid;
  v_esp uuid := nullif(p ->> 'espaco_id', '')::uuid;
  v_criada timestamptz := coalesce(nullif(p ->> 'criada_em', '')::timestamptz, now());
  v_c text;
BEGIN
  SELECT * INTO v_ed FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_org IS NULL THEN RAISE EXCEPTION 'BMG005: organization_id é obrigatório.' USING ERRCODE = '22023'; END IF;
  -- permissão: criar na executora, ou criar na dona do edifício (FM/concierge despacha para as ligadas)
  IF public.bmg_pode('bmg.ocorrencias.criar', v_org) THEN
    PERFORM public.bmg_exigir('bmg.ocorrencias.criar', v_org, 'criar ocorrências');
  ELSE
    PERFORM public.bmg_exigir('bmg.ocorrencias.criar', v_ed.organization_id, 'criar ocorrências');
    IF NOT public.org_modulo_ativo(v_org, 'bmg_edificios') THEN
      RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_ed.id AND l.organization_id = v_org
                    AND (l.ate IS NULL OR l.ate >= current_date)) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  IF nullif(btrim(p ->> 'titulo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: titulo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF v_criada > now() + interval '5 minutes' OR v_criada < now() - interval '1 year' THEN
    RAISE EXCEPTION 'BMG005: criada_em não pode ser futura nem ter mais de um ano.' USING ERRCODE = '22023';
  END IF;
  IF v_resp IS NOT NULL AND NOT public.bmg_pessoa_ativa(v_resp, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF v_esp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = v_esp AND edificio_id = v_ed.id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_eq IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = v_eq AND edificio_id = v_ed.id AND organization_id = v_org) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  v_num := 'OC-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'OC', v_ano)::text, 4, '0');
  INSERT INTO public.bmg_ocorrencias (organization_id, edificio_id, numero, espaco_id, equipamento_id, titulo, descricao, tipo,
                                      prioridade, origem, responsavel_pessoa_id, responsavel_nome, criada_em, sla_horas,
                                      fora_contrato, orcamento_extra, demo, created_by, updated_by)
  VALUES (v_org, v_ed.id, v_num, v_esp, v_eq, btrim(p ->> 'titulo'), nullif(p ->> 'descricao', ''),
          coalesce(nullif(p ->> 'tipo', ''), 'pedido'), coalesce(nullif(p ->> 'prioridade', ''), 'media'),
          coalesce(nullif(p ->> 'origem', ''), 'equipa'), v_resp,
          (SELECT coalesce(nullif(btrim(pp.nome_completo), ''), btrim(pp.primeiro_nome || ' ' || pp.apelido))
             FROM public.pessoas pp WHERE pp.id = v_resp AND pp.organization_id = v_org),
          v_criada, nullif(p ->> 'sla_horas', '')::smallint, coalesce((p ->> 'fora_contrato')::boolean, false),
          coalesce((p ->> 'orcamento_extra')::numeric, 0), v_ed.demo, auth.uid(), auth.uid())
  RETURNING id INTO v_id;
  PERFORM public.bmg_evento(v_id, 'criada', 'Ocorrência registada: ' || btrim(p ->> 'titulo'));
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_editar_ocorrencia(p_id uuid, p_dados jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  o public.bmg_ocorrencias%ROWTYPE;
  v_resp uuid;
  v_c text;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.ocorrencias.editar', o.organization_id, 'editar ocorrências');
  IF p ?| ARRAY['edificio_id', 'organization_id', 'criada_em', 'estado'] THEN
    RAISE EXCEPTION 'BMG005: edificio_id, organization_id, criada_em e estado não se alteram aqui.' USING ERRCODE = '22023';
  END IF;
  IF p ? 'titulo' AND nullif(btrim(p ->> 'titulo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: titulo é obrigatório.' USING ERRCODE = '22023'; END IF;
  v_resp := nullif(p ->> 'responsavel_pessoa_id', '')::uuid;
  IF v_resp IS NOT NULL AND NOT public.bmg_pessoa_ativa(v_resp, o.organization_id) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF nullif(p ->> 'espaco_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = (p ->> 'espaco_id')::uuid AND edificio_id = o.edificio_id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF nullif(p ->> 'equipamento_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = (p ->> 'equipamento_id')::uuid
                        AND edificio_id = o.edificio_id AND organization_id = o.organization_id) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.bmg_ocorrencias x SET
    titulo                = CASE WHEN p ? 'titulo'          THEN btrim(p ->> 'titulo') ELSE x.titulo END,
    descricao             = CASE WHEN p ? 'descricao'       THEN nullif(p ->> 'descricao', '') ELSE x.descricao END,
    espaco_id             = CASE WHEN p ? 'espaco_id'       THEN nullif(p ->> 'espaco_id', '')::uuid ELSE x.espaco_id END,
    equipamento_id        = CASE WHEN p ? 'equipamento_id'  THEN nullif(p ->> 'equipamento_id', '')::uuid ELSE x.equipamento_id END,
    tipo                  = CASE WHEN p ? 'tipo'            THEN coalesce(nullif(p ->> 'tipo', ''), 'pedido') ELSE x.tipo END,
    prioridade            = CASE WHEN p ? 'prioridade'      THEN coalesce(nullif(p ->> 'prioridade', ''), 'media') ELSE x.prioridade END,
    origem                = CASE WHEN p ? 'origem'          THEN coalesce(nullif(p ->> 'origem', ''), 'equipa') ELSE x.origem END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN v_resp ELSE x.responsavel_pessoa_id END,
    responsavel_nome      = CASE WHEN p ? 'responsavel_pessoa_id'
                                 THEN (SELECT coalesce(nullif(btrim(pp.nome_completo), ''), btrim(pp.primeiro_nome || ' ' || pp.apelido))
                                         FROM public.pessoas pp WHERE pp.id = v_resp AND pp.organization_id = x.organization_id)
                                 ELSE x.responsavel_nome END,
    sla_horas             = CASE WHEN p ? 'sla_horas'       THEN nullif(p ->> 'sla_horas', '')::smallint ELSE x.sla_horas END,
    fora_contrato         = CASE WHEN p ? 'fora_contrato'   THEN coalesce((p ->> 'fora_contrato')::boolean, false) ELSE x.fora_contrato END,
    orcamento_extra       = CASE WHEN p ? 'orcamento_extra' THEN coalesce((p ->> 'orcamento_extra')::numeric, 0) ELSE x.orcamento_extra END,
    updated_by            = auth.uid()
  WHERE x.id = p_id;
  PERFORM public.bmg_evento(p_id, 'editada', 'Ocorrência alterada', jsonb_build_object('campos', (SELECT jsonb_agg(k) FROM jsonb_object_keys(p) k)));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
END;
$function$;

CREATE FUNCTION public.bmg_mudar_estado_ocorrencia(p_id uuid, p_estado text, p_nota text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_ocorrencias%ROWTYPE;
  k_rotulo constant jsonb := '{"aberta":"Aberta","em_curso":"Em curso","resolvida":"Resolvida"}';
  k_ordem constant text[] := ARRAY['aberta', 'em_curso', 'resolvida'];
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir_executar(o.organization_id, 'mudar o estado de ocorrências');
  IF p_estado IS NULL OR p_estado NOT IN ('aberta', 'em_curso', 'resolvida') THEN
    RAISE EXCEPTION 'BMG005: estado inválido.' USING ERRCODE = '22023';
  END IF;
  IF p_estado = o.estado THEN RETURN; END IF;
  -- recuar (reabrir uma resolvida, voltar de em curso a aberta) é editar, não executar
  IF array_position(k_ordem, p_estado) < array_position(k_ordem, o.estado) THEN
    PERFORM public.bmg_exigir('bmg.ocorrencias.editar', o.organization_id, 'reabrir ocorrências');
  END IF;
  IF o.tipo = 'corretiva' AND p_estado IN ('em_curso', 'resolvida')
     AND NOT EXISTS (SELECT 1 FROM public.bmg_estimativas e WHERE e.ocorrencia_id = o.id AND e.estado = 'aprovada') THEN
    RAISE EXCEPTION 'BMG010: Uma corretiva só passa a «Em curso» ou «Resolvida» com uma estimativa aprovada pelo cliente.'
      USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_ocorrencias SET estado = p_estado,
         resolvida_em = CASE WHEN p_estado = 'resolvida' THEN now() ELSE NULL END,
         updated_by = auth.uid()
   WHERE id = p_id;
  PERFORM public.bmg_evento(p_id, 'estado', (k_rotulo ->> o.estado) || ' → ' || (k_rotulo ->> p_estado)
                            || CASE WHEN nullif(btrim(p_nota), '') IS NULL THEN '' ELSE ': ' || btrim(p_nota) END,
                            jsonb_build_object('de', o.estado, 'para', p_estado));
END;
$function$;

CREATE FUNCTION public.bmg_guardar_estimativa(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_est public.bmg_estimativas%ROWTYPE;
  o public.bmg_ocorrencias%ROWTYPE;
  v_valor numeric := nullif(p ->> 'valor', '')::numeric;
  v_enviar boolean := coalesce((p ->> 'enviar')::boolean, false);
  v_versao smallint;
  v_c text;
BEGIN
  IF v_id IS NOT NULL THEN
    SELECT * INTO v_est FROM public.bmg_estimativas WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Estimativa não encontrada.' USING ERRCODE = 'P0002'; END IF;
    SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = v_est.ocorrencia_id FOR UPDATE;
  ELSE
    SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = nullif(p ->> 'ocorrencia_id', '')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  PERFORM public.bmg_exigir('bmg.ocorrencias.editar', o.organization_id, 'preparar estimativas');
  IF o.tipo <> 'corretiva' THEN RAISE EXCEPTION 'BMG013: Só as corretivas têm estimativa.' USING ERRCODE = '23514'; END IF;

  IF v_id IS NULL THEN
    IF v_valor IS NULL THEN RAISE EXCEPTION 'BMG005: valor é obrigatório.' USING ERRCODE = '22023'; END IF;
    UPDATE public.bmg_estimativas SET estado = 'substituida'
     WHERE ocorrencia_id = o.id AND estado IN ('rascunho', 'enviada');
    SELECT coalesce(max(versao), 0) + 1 INTO v_versao FROM public.bmg_estimativas WHERE ocorrencia_id = o.id;
    INSERT INTO public.bmg_estimativas (organization_id, edificio_id, ocorrencia_id, versao, valor, descricao, estado, enviada_em,
                                        demo, created_by)
    VALUES (o.organization_id, o.edificio_id, o.id, v_versao, v_valor, nullif(p ->> 'descricao', ''),
            CASE WHEN v_enviar THEN 'enviada' ELSE 'rascunho' END, CASE WHEN v_enviar THEN now() END, o.demo, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    IF v_est.estado NOT IN ('rascunho', 'enviada') THEN
      RAISE EXCEPTION 'BMG011: Esta estimativa já foi decidida e não pode ser alterada.' USING ERRCODE = '23514';
    END IF;
    IF v_est.estado = 'enviada' AND v_valor IS NOT NULL AND v_valor <> v_est.valor THEN
      RAISE EXCEPTION 'BMG011: Esta estimativa já foi enviada ao cliente: para mudar o valor crie uma versão nova.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_estimativas SET
      valor      = coalesce(v_valor, valor),
      descricao  = CASE WHEN p ? 'descricao' THEN nullif(p ->> 'descricao', '') ELSE descricao END,
      estado     = CASE WHEN v_enviar THEN 'enviada' ELSE estado END,
      enviada_em = CASE WHEN v_enviar THEN now() ELSE enviada_em END
    WHERE id = v_id;
    v_versao := v_est.versao;
  END IF;
  PERFORM public.bmg_evento(o.id, 'estimativa',
    'Estimativa v' || v_versao || ' de ' || to_char((SELECT valor FROM public.bmg_estimativas WHERE id = v_id), 'FM999G999G990D00') || ' €'
    || CASE WHEN v_enviar THEN ' enviada ao cliente' ELSE ' guardada' END, jsonb_build_object('estimativa_id', v_id));
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_aprovar_estimativa(p_id uuid, p_aprovada boolean, p_nota text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_est public.bmg_estimativas%ROWTYPE;
  o public.bmg_ocorrencias%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO v_est FROM public.bmg_estimativas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Estimativa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = v_est.ocorrencia_id FOR UPDATE;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = o.edificio_id;
  IF public.bmg_pode('bmg.ocorrencias.aprovar_estimativa', o.organization_id) THEN
    PERFORM public.bmg_exigir('bmg.ocorrencias.aprovar_estimativa', o.organization_id, 'registar a aprovação de estimativas');
  ELSE
    PERFORM public.bmg_exigir('bmg.ocorrencias.aprovar_estimativa', v_dona, 'registar a aprovação de estimativas');
  END IF;
  IF p_aprovada IS NULL THEN RAISE EXCEPTION 'BMG005: p_aprovada é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF v_est.estado IN ('aprovada', 'recusada', 'substituida') THEN
    RAISE EXCEPTION 'BMG011: Esta estimativa já foi decidida e não pode ser alterada.' USING ERRCODE = '23514';
  END IF;
  IF v_est.estado <> 'enviada' THEN
    RAISE EXCEPTION 'BMG012: Só se aprova ou recusa uma estimativa enviada ao cliente.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_estimativas SET estado = CASE WHEN p_aprovada THEN 'aprovada' ELSE 'recusada' END,
         decidida_em = now(), decidida_por = auth.uid(), decidida_por_nome = public.bmg_nome_utilizador(),
         nota_decisao = nullif(btrim(p_nota), '')
   WHERE id = p_id;
  IF p_aprovada AND o.fora_contrato AND o.orcamento_extra = 0 THEN
    UPDATE public.bmg_ocorrencias SET orcamento_extra = v_est.valor, updated_by = auth.uid() WHERE id = o.id;
  END IF;
  PERFORM public.bmg_evento(o.id, 'aprovacao',
    CASE WHEN p_aprovada THEN 'Cliente aprovou a estimativa v' ELSE 'Cliente recusou a estimativa v' END || v_est.versao
    || CASE WHEN nullif(btrim(p_nota), '') IS NULL THEN '' ELSE ': ' || btrim(p_nota) END,
    jsonb_build_object('estimativa_id', p_id, 'aprovada', p_aprovada));
END;
$function$;

-- Nota na linha do tempo (executar ou editar).
CREATE FUNCTION public.bmg_nota_ocorrencia(p_id uuid, p_texto text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_ocorrencias%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir_executar(o.organization_id, 'registar notas');
  IF nullif(btrim(p_texto), '') IS NULL OR length(btrim(p_texto)) > 2000 THEN
    RAISE EXCEPTION 'BMG005: texto é obrigatório (até 2000 caracteres).' USING ERRCODE = '22023';
  END IF;
  PERFORM public.bmg_evento(p_id, 'nota', btrim(p_texto));
END;
$function$;

-- Saída de material: mesma escrita que rpc_decrement_stock faz para uma saída simples, sem pedir inventory.edit.
CREATE FUNCTION public.bmg_aplicar_material(p_ocorrencia uuid, p_armazem uuid, p_produto uuid, p_quantidade numeric)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_ocorrencias%ROWTYPE;
  v_w record;
  v_qtd numeric;
  v_res numeric;
  v_actor uuid;
  v_custo numeric;
  v_mov uuid;
  v_saldo numeric;
  v_mat uuid;
  v_ed_nome text;
  v_prod text;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_ocorrencia FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir_executar(o.organization_id, 'registar material');
  IF o.estado = 'resolvida' THEN
    RAISE EXCEPTION 'BMG023: A ocorrência está resolvida: reabra-a para registar material.' USING ERRCODE = '23514';
  END IF;
  IF p_quantidade IS NULL OR p_quantidade <= 0 THEN
    RAISE EXCEPTION 'BMG005: a quantidade tem de ser positiva.' USING ERRCODE = '22023';
  END IF;
  SELECT w.id, w.organization_id, w.name INTO v_w FROM public.warehouses w
   WHERE w.id = p_armazem AND w.deleted_at IS NULL AND w.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Armazém não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_w.organization_id <> o.organization_id THEN
    RAISE EXCEPTION 'BMG020: O armazém não pertence à empresa da ocorrência.' USING ERRCODE = '42501';
  END IF;
  SELECT p.name INTO v_prod FROM public.products p WHERE p.id = p_produto AND p.deleted_at IS NULL AND NOT p.is_deleted;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Produto não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF public.fn_product_requires_integer_qty(p_produto) AND p_quantidade <> trunc(p_quantidade) THEN
    RAISE EXCEPTION 'BMG022: A unidade deste produto é contável: a quantidade tem de ser inteira.' USING ERRCODE = '23514';
  END IF;

  -- linha de stock bloqueada (a mesma que fn_stock_movements_apply bloqueia a seguir, na mesma transação)
  SELECT s.quantity, s.average_cost INTO v_qtd, v_custo FROM public.stocks s
   WHERE s.product_id = p_produto AND s.warehouse_id = p_armazem AND s.organization_id = o.organization_id AND s.deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND OR v_qtd <= 0 THEN
    RAISE EXCEPTION 'BMG021: Sem stock deste produto neste armazém.' USING ERRCODE = '23514';
  END IF;
  v_res := public.bmg_stock_reservado(o.organization_id, p_produto, p_armazem);
  IF p_quantidade > v_qtd - v_res THEN
    RAISE EXCEPTION 'BMG021: Stock insuficiente: disponível % (reservado para encomendas %).',
      trim_scale(greatest(v_qtd - v_res, 0)), trim_scale(v_res) USING ERRCODE = '23514';
  END IF;

  v_actor := public.current_business_user_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  -- custo médio lido da linha de stocks já bloqueada (fn_stock_movements_custo_medio_atual só corre dentro do gatilho)
  SELECT nome INTO v_ed_nome FROM public.bmg_edificios WHERE id = o.edificio_id;

  INSERT INTO public.stock_movements (organization_id, product_id, warehouse_id, movement_type, quantity, document_number,
                                      document_type, counterparty, notes, created_by, reference_id)
  VALUES (o.organization_id, p_produto, p_armazem, 'saida', p_quantidade, o.numero, 'ajuste', left(v_ed_nome, 200),
          left('Ocorrência ' || o.numero || ' · ' || o.titulo, 500), v_actor, o.id)
  RETURNING id, balance_after INTO v_mov, v_saldo;

  INSERT INTO public.bmg_ocorrencia_material (organization_id, edificio_id, ocorrencia_id, product_id, warehouse_id, quantidade,
                                              custo_unit, stock_movement_id, documento, demo, created_by)
  VALUES (o.organization_id, o.edificio_id, o.id, p_produto, p_armazem, p_quantidade, v_custo, v_mov, o.numero, o.demo, auth.uid())
  RETURNING id INTO v_mat;

  PERFORM public.bmg_evento(o.id, 'material', 'Material: ' || trim_scale(p_quantidade) || ' × ' || v_prod || ' (' || v_w.name || ')',
                            jsonb_build_object('material_id', v_mat, 'stock_movement_id', v_mov));
  RETURN jsonb_build_object('material_id', v_mat, 'stock_movement_id', v_mov, 'documento', o.numero, 'saldo_apos', v_saldo);
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'BMG%' THEN RAISE; END IF;
  IF SQLERRM LIKE 'stock_insuficiente%' THEN
    RAISE EXCEPTION 'BMG021: Stock insuficiente neste armazém.' USING ERRCODE = '23514';
  END IF;
  RAISE;
END;
$function$;

-- ==============================================================================
-- 4. RPC de leitura (agregadas; paginadas; nunca mais de 200 itens por pedido)
-- ==============================================================================
CREATE FUNCTION public.bmg_ler_carteira(p_org uuid, p_limite integer DEFAULT 200, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_lim integer := least(greatest(coalesce(p_limite, 200), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_amb uuid[];
  v_ver_oc uuid[];
  v_grupo uuid[];
  v_total integer;
  v_itens jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.bmg_pode('bmg.edificios.ver', p_org) THEN
    RETURN jsonb_build_object('total', 0, 'limite', v_lim, 'offset', v_off, 'itens', '[]'::jsonb);
  END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                  WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
  v_ver_oc := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_grupo := ARRAY(SELECT public.bmg_edificios_grupo_oc());

  SELECT count(*) INTO v_total FROM public.bmg_edificios e
   WHERE e.deleted_at IS NULL
     AND (e.organization_id = ANY (v_amb)
          OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND l.organization_id = ANY (v_amb)
                        AND (l.ate IS NULL OR l.ate >= current_date)));

  SELECT coalesce(jsonb_agg(j ORDER BY n, i), '[]'::jsonb) INTO v_itens
  FROM (
    SELECT e.nome AS n, e.id AS i, jsonb_build_object(
      'id', e.id, 'nome', e.nome, 'morada', e.morada, 'zona', e.zona, 'lat', e.lat, 'lng', e.lng, 'tipo', e.tipo,
      'nivel', e.nivel, 'modelo', e.modelo, 'estado', e.estado, 'organization_id', e.organization_id, 'foto_url', e.foto_url,
      'empresas', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', l.organization_id, 'nome_curto', public.bmg_nome_curto(l.organization_id),
                                                                'papel', l.papel) ORDER BY (l.papel <> 'gestor'), l.papel), '[]'::jsonb)
                     FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND (l.ate IS NULL OR l.ate >= current_date)),
      'servicos', (SELECT to_jsonb(coalesce(array_agg(s ORDER BY s), ARRAY[]::text[])) FROM (
                     SELECT l.papel AS s FROM public.bmg_edificio_orgs l
                      WHERE l.edificio_id = e.id AND l.papel IN ('limpeza', 'manutencao') AND (l.ate IS NULL OR l.ate >= current_date)
                     UNION SELECT 'concierge' WHERE e.concierge) z),
      'ocorrencias_abertas', (SELECT jsonb_build_object(
                                'total', count(*),
                                'alta', count(*) FILTER (WHERE o.prioridade = 'alta'),
                                'urgente', count(*) FILTER (WHERE o.prioridade = 'alta' AND o.sla_horas IS NOT NULL
                                                             AND o.criada_em + make_interval(hours => o.sla_horas) < now()))
                                FROM public.bmg_ocorrencias o
                               WHERE o.edificio_id = e.id AND o.estado IN ('aberta', 'em_curso')
                                 AND (o.organization_id = ANY (v_ver_oc) OR o.edificio_id = ANY (v_grupo))),
      'maquete', jsonb_build_object('pisos', e.pisos, 'caves', e.caves, 'fracoes_por_piso', e.fracoes_por_piso, 'estilo', e.estilo,
                                    'cobertura', e.cobertura, 'cor', e.cor, 'largura', e.largura, 'profundidade', e.profundidade,
                                    'altura_piso', e.altura_piso, 'ano', e.ano, 'fachadas', e.fachadas)
    ) AS j
    FROM public.bmg_edificios e
    WHERE e.id IN (SELECT c.id FROM public.bmg_edificios c
                    WHERE c.deleted_at IS NULL
                      AND (c.organization_id = ANY (v_amb)
                           OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = c.id AND l.organization_id = ANY (v_amb)
                                         AND (l.ate IS NULL OR l.ate >= current_date)))
                    ORDER BY c.nome, c.id LIMIT v_lim OFFSET v_off)
  ) q;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'itens', v_itens);
END;
$function$;

CREATE FUNCTION public.bmg_ler_edificio(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_ver_man uuid[]; v_dono_ver boolean; v_custos uuid[]; v_ver_oc uuid[]; v_grupo boolean;
  v_editar uuid[]; v_executar uuid[]; v_aprovar uuid[]; v_criar uuid[]; v_man_ed uuid[];
  v_ligadas uuid[];
  v_oc jsonb; v_oc_total integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_id AND deleted_at IS NULL;
  IF NOT FOUND OR p_id NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_ligadas  := ARRAY(SELECT l.organization_id FROM public.bmg_edificio_orgs l WHERE l.edificio_id = p_id AND (l.ate IS NULL OR l.ate >= current_date));
  v_ver_man  := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'));
  v_dono_ver := public.bmg_pode('bmg.edificios.ver', e.organization_id);
  v_custos   := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.custos.ver'));
  v_ver_oc   := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_grupo    := p_id IN (SELECT public.bmg_edificios_grupo_oc());
  v_editar   := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_executar := ARRAY(SELECT public.bmg_orgs_executar());
  v_aprovar  := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.aprovar_estimativa') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_man_ed   := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') x
                       WHERE x = ANY (v_ligadas) AND public.org_modulo_ativo(x, 'bmg_edificios'));
  v_criar    := CASE WHEN public.bmg_pode('bmg.ocorrencias.criar', e.organization_id) THEN v_ligadas
                     ELSE ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.criar') x WHERE x = ANY (v_ligadas)) END;
  v_criar    := ARRAY(SELECT x FROM unnest(v_criar) x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));

  SELECT count(*) INTO v_oc_total FROM public.bmg_ocorrencias o
   WHERE o.edificio_id = p_id AND (o.organization_id = ANY (v_ver_oc) OR v_grupo);
  SELECT coalesce(jsonb_agg(public.bmg_oc_json(t.id, v_editar, v_executar, v_aprovar) ORDER BY t.o1, t.o2, t.criada DESC, t.id), '[]'::jsonb) INTO v_oc
    FROM (SELECT o.id, array_position(ARRAY['aberta', 'em_curso', 'resolvida'], o.estado) AS o1,
                 array_position(ARRAY['alta', 'media', 'baixa'], o.prioridade) AS o2, o.criada_em AS criada
            FROM public.bmg_ocorrencias o
           WHERE o.edificio_id = p_id AND (o.organization_id = ANY (v_ver_oc) OR v_grupo)
           ORDER BY 2, 3, 4 DESC, 1 LIMIT 200) t;

  RETURN jsonb_build_object(
    'edificio', jsonb_build_object(
      'id', e.id, 'organization_id', e.organization_id, 'dono_nome_curto', public.bmg_nome_curto(e.organization_id),
      'nome', e.nome, 'morada', e.morada, 'zona', e.zona, 'lat', e.lat, 'lng', e.lng, 'tipo', e.tipo, 'nivel', e.nivel,
      'modelo', e.modelo, 'estado', e.estado, 'concierge', e.concierge, 'admin_nome', e.admin_nome, 'contacto_nome', e.contacto_nome,
      'telefone', e.telefone, 'gestor_pessoa_id', e.gestor_pessoa_id,
      'gestor_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                        FROM public.pessoas p WHERE p.id = e.gestor_pessoa_id),
      'notas', e.notas, 'foto_url', e.foto_url,
      'servicos', (SELECT to_jsonb(coalesce(array_agg(s ORDER BY s), ARRAY[]::text[])) FROM (
                     SELECT l.papel AS s FROM public.bmg_edificio_orgs l
                      WHERE l.edificio_id = e.id AND l.papel IN ('limpeza', 'manutencao') AND (l.ate IS NULL OR l.ate >= current_date)
                     UNION SELECT 'concierge' WHERE e.concierge) z),
      'maquete', jsonb_build_object('pisos', e.pisos, 'caves', e.caves, 'fracoes_por_piso', e.fracoes_por_piso, 'estilo', e.estilo,
                                    'cobertura', e.cobertura, 'cor', e.cor, 'largura', e.largura, 'profundidade', e.profundidade,
                                    'altura_piso', e.altura_piso, 'ano', e.ano, 'fachadas', e.fachadas),
      'created_at', e.created_at, 'updated_at', e.updated_at),
    'empresas', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', l.organization_id, 'nome_curto', public.bmg_nome_curto(l.organization_id),
                         'papel', l.papel, 'desde', l.desde, 'ate', l.ate, 'ativa', (l.ate IS NULL OR l.ate >= current_date))
                         ORDER BY (l.papel <> 'gestor'), l.papel), '[]'::jsonb)
                   FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id),
    'espacos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'tipo', s.tipo, 'nivel', s.nivel, 'notas', s.notas)
                         ORDER BY CASE s.tipo WHEN 'maquinas' THEN -1000 WHEN 'cobertura' THEN -999 WHEN 'elevador' THEN -998 ELSE -s.nivel END, s.nome), '[]'::jsonb)
                  FROM public.bmg_espacos s WHERE s.edificio_id = e.id),
    'equipamentos', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'id', q.id, 'organization_id', q.organization_id, 'empresa', public.bmg_nome_curto(q.organization_id),
                         'espaco_id', q.espaco_id, 'espaco_nome', s.nome, 'nome', q.nome, 'tipo', q.tipo, 'marca', q.marca,
                         'ultima_revisao', q.ultima_revisao, 'proxima_revisao', q.proxima_revisao, 'estado', q.estado,
                         'tecnico_pessoa_id', q.tecnico_pessoa_id,
                         'tecnico_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                                            FROM public.pessoas p WHERE p.id = q.tecnico_pessoa_id),
                         'visitas_ano', q.visitas_ano, 'subcontratado', q.subcontratado,
                         'custo_visita', CASE WHEN q.organization_id = ANY (v_custos) THEN q.custo_visita END,
                         'notas', q.notas, 'pode_editar', q.organization_id = ANY (v_man_ed)) ORDER BY q.nome), '[]'::jsonb)
                       FROM public.bmg_equipamentos q LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id
                      WHERE q.edificio_id = e.id AND (q.organization_id = ANY (v_ver_man) OR v_dono_ver)),
    'inspecoes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'id', i.id, 'organization_id', i.organization_id, 'empresa', public.bmg_nome_curto(i.organization_id),
                         'tipo', i.tipo, 'equipamento_id', i.equipamento_id, 'equipamento_nome', q.nome,
                         'entidade_inspetora', i.entidade_inspetora, 'ultima', i.ultima, 'validade', i.validade,
                         'tecnico_pessoa_id', i.tecnico_pessoa_id,
                         'tecnico_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                                            FROM public.pessoas p WHERE p.id = i.tecnico_pessoa_id),
                         'notas', i.notas, 'pode_editar', i.organization_id = ANY (v_man_ed)) ORDER BY i.validade NULLS LAST, i.tipo), '[]'::jsonb)
                    FROM public.bmg_inspecoes i LEFT JOIN public.bmg_equipamentos q ON q.id = i.equipamento_id
                   WHERE i.edificio_id = e.id AND (i.organization_id = ANY (v_ver_man) OR v_dono_ver)),
    'ocorrencias', v_oc,
    'ocorrencias_total', v_oc_total,
    'permissoes', jsonb_build_object(
      'editar_edificio', public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'gerir_empresas',  public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'editar_espacos',  public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'criar_ocorrencia', cardinality(v_criar) > 0, 'orgs_criar_ocorrencia', to_jsonb(v_criar),
      'orgs_executar_ocorrencia', to_jsonb(ARRAY(SELECT x FROM unnest(v_executar) x WHERE x = ANY (v_ligadas))),
      'editar_manutencao', cardinality(v_man_ed) > 0, 'orgs_editar_manutencao', to_jsonb(v_man_ed),
      'aprovar_estimativa', e.organization_id = ANY (v_aprovar) OR v_aprovar && v_ligadas,
      'ver_custos', v_custos && v_ligadas)
  );
END;
$function$;

CREATE FUNCTION public.bmg_ler_ocorrencias(p_org uuid, p_filtros jsonb DEFAULT '{}'::jsonb, p_limite integer DEFAULT 50,
                                           p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_amb uuid[]; v_amb_grupo uuid[]; v_eds_grupo uuid[];
  v_editar uuid[]; v_executar uuid[]; v_aprovar uuid[];
  v_estado text := coalesce(nullif(f ->> 'estado', ''), 'abertas');
  v_ed uuid := nullif(f ->> 'edificio_id', '')::uuid;
  v_emp uuid := nullif(f ->> 'empresa_org_id', '')::uuid;
  v_q text := nullif(btrim(f ->> 'pesquisa'), '');
  v_total integer; v_kpis jsonb; v_itens jsonb;
  v_vazio jsonb;
BEGIN
  v_vazio := jsonb_build_object('total', 0, 'limite', v_lim, 'offset', v_off,
               'kpis', jsonb_build_object('abertas', 0, 'sla_ultrapassado', 0, 'sla_em_risco', 0, 'extras_por_faturar', 0),
               'itens', '[]'::jsonb);
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN v_vazio; END IF;
  IF v_estado NOT IN ('abertas', 'aberta', 'em_curso', 'resolvida', 'todas') THEN
    RAISE EXCEPTION 'BMG005: filtro de estado inválido.' USING ERRCODE = '22023';
  END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver')));
  v_amb_grupo := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                        WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver_grupo_edificio')));
  IF cardinality(v_amb) = 0 AND cardinality(v_amb_grupo) = 0 THEN RETURN v_vazio; END IF;
  v_eds_grupo := ARRAY(SELECT DISTINCT l.edificio_id FROM public.bmg_edificio_orgs l
                        WHERE l.organization_id = ANY (v_amb_grupo) AND (l.ate IS NULL OR l.ate >= current_date));
  v_editar  := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_executar := ARRAY(SELECT public.bmg_orgs_executar());
  v_aprovar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.aprovar_estimativa') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));

  WITH base AS (
    SELECT o.id, o.estado, o.prioridade, o.tipo, o.titulo, o.numero, e.nome AS ed_nome, o.criada_em AS criada,
           CASE WHEN o.sla_horas IS NULL THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END AS sla_lim,
           o.sla_horas AS sla_h, o.fora_contrato AS fora, o.orcamento_extra AS extra
      FROM public.bmg_ocorrencias o JOIN public.bmg_edificios e ON e.id = o.edificio_id
     WHERE (o.organization_id = ANY (v_amb) OR o.edificio_id = ANY (v_eds_grupo))
       AND (v_ed IS NULL OR o.edificio_id = v_ed)
       AND (v_emp IS NULL OR o.organization_id = v_emp)
  ), filtrada AS (
    SELECT * FROM base t
     WHERE (CASE v_estado WHEN 'abertas' THEN t.estado IN ('aberta', 'em_curso') WHEN 'todas' THEN true ELSE t.estado = v_estado END)
       AND (nullif(f ->> 'prioridade', '') IS NULL OR t.prioridade = f ->> 'prioridade')
       AND (nullif(f ->> 'tipo', '') IS NULL OR t.tipo = f ->> 'tipo')
       AND (v_q IS NULL OR t.titulo ILIKE '%' || v_q || '%' OR t.numero ILIKE '%' || v_q || '%' OR t.ed_nome ILIKE '%' || v_q || '%')
  ), pagina AS (
    SELECT * FROM filtrada
     ORDER BY sla_lim NULLS LAST, array_position(ARRAY['alta', 'media', 'baixa'], prioridade), criada DESC, id
     LIMIT v_lim OFFSET v_off
  )
  SELECT
    (SELECT jsonb_build_object(
       'abertas', count(*) FILTER (WHERE estado IN ('aberta', 'em_curso')),
       'sla_ultrapassado', count(*) FILTER (WHERE estado IN ('aberta', 'em_curso') AND sla_lim < now()),
       'sla_em_risco', count(*) FILTER (WHERE estado IN ('aberta', 'em_curso') AND sla_lim >= now()
                                        AND sla_lim - now() < make_interval(hours => sla_h) * 0.3),
       'extras_por_faturar', count(*) FILTER (WHERE fora AND extra > 0)) FROM base),
    (SELECT count(*) FROM filtrada),
    (SELECT coalesce(jsonb_agg(public.bmg_oc_json(t.id, v_editar, v_executar, v_aprovar)
                               ORDER BY t.sla_lim NULLS LAST, array_position(ARRAY['alta', 'media', 'baixa'], t.prioridade), t.criada DESC, t.id),
                     '[]'::jsonb) FROM pagina t)
    INTO v_kpis, v_total, v_itens;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'kpis', v_kpis, 'itens', v_itens);
END;
$function$;

CREATE FUNCTION public.bmg_ler_ocorrencia(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_ocorrencias%ROWTYPE;
  v_custos boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_id;
  IF NOT FOUND OR NOT (public.bmg_pode('bmg.ocorrencias.ver', o.organization_id)
                       OR o.edificio_id IN (SELECT public.bmg_edificios_grupo_oc())) THEN
    RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  v_custos := public.bmg_pode('bmg.custos.ver', o.organization_id);
  RETURN jsonb_build_object(
    'ocorrencia', public.bmg_oc_json(p_id,
                    ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios')),
                    ARRAY(SELECT public.bmg_orgs_executar()),
                    ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.aprovar_estimativa') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'))),
    'estimativas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'versao', x.versao, 'valor', x.valor, 'descricao', x.descricao,
                             'estado', x.estado, 'enviada_em', x.enviada_em, 'decidida_em', x.decidida_em,
                             'decidida_por_nome', x.decidida_por_nome, 'nota_decisao', x.nota_decisao, 'created_at', x.created_at)
                             ORDER BY x.versao DESC), '[]'::jsonb)
                      FROM public.bmg_estimativas x WHERE x.ocorrencia_id = p_id),
    'material', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'product_id', m.product_id, 'produto_nome', pr.name, 'sku', pr.sku,
                          'unidade', coalesce(u.code, pr.unidade), 'warehouse_id', m.warehouse_id, 'armazem_nome', w.name,
                          'quantidade', m.quantidade, 'custo_unit', CASE WHEN v_custos THEN m.custo_unit END,
                          'documento', m.documento, 'stock_movement_id', m.stock_movement_id, 'created_at', m.created_at,
                          'por_nome', (SELECT coalesce(nullif(btrim(au.name), ''), au.email) FROM public.anew_users au WHERE au.auth_user_id = m.created_by LIMIT 1))
                          ORDER BY m.created_at), '[]'::jsonb)
                   FROM public.bmg_ocorrencia_material m
                   JOIN public.products pr ON pr.id = m.product_id
                   LEFT JOIN public.uom u ON u.id = pr.uom_id
                   JOIN public.warehouses w ON w.id = m.warehouse_id
                  WHERE m.ocorrencia_id = p_id),
    'eventos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'tipo', v.tipo, 'texto', v.texto, 'em', v.em, 'por_nome', v.por_nome)
                         ORDER BY v.em DESC), '[]'::jsonb)
                  FROM (SELECT * FROM public.bmg_ocorrencia_eventos WHERE ocorrencia_id = p_id ORDER BY em DESC LIMIT 200) v)
  );
END;
$function$;

CREATE FUNCTION public.bmg_armazens_ocorrencia(p_ocorrencia uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_ocorrencias%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_ocorrencia;
  IF NOT FOUND OR auth.uid() IS NULL OR o.organization_id NOT IN (SELECT public.bmg_orgs_executar()) THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', w.id, 'nome', w.name, 'codigo', w.code,
                       'tipo', CASE WHEN a.id IS NOT NULL THEN 'arrecadacao' WHEN w.is_vehicle THEN 'carrinha' ELSE 'armazem' END,
                       'do_edificio', coalesce(a.edificio_id = o.edificio_id, false))
                     ORDER BY (coalesce(a.edificio_id = o.edificio_id, false)) DESC, w.is_vehicle DESC, (a.id IS NOT NULL) DESC, w.name)
      FROM public.warehouses w
      LEFT JOIN public.bmg_arrecadacoes a ON a.warehouse_id = w.id
     WHERE w.organization_id = o.organization_id AND w.deleted_at IS NULL AND w.is_active), '[]'::jsonb);
END;
$function$;

CREATE FUNCTION public.bmg_stock_armazem(p_ocorrencia uuid, p_armazem uuid, p_pesquisa text DEFAULT NULL,
                                         p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_ocorrencias%ROWTYPE;
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_q text := nullif(btrim(p_pesquisa), '');
  v_org_w uuid;
  v_total integer; v_itens jsonb;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_ocorrencia;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir_executar(o.organization_id, 'registar material');
  SELECT organization_id INTO v_org_w FROM public.warehouses WHERE id = p_armazem AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Armazém não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_org_w <> o.organization_id THEN
    RAISE EXCEPTION 'BMG020: O armazém não pertence à empresa da ocorrência.' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_total
    FROM public.stocks s JOIN public.products p ON p.id = s.product_id
   WHERE s.warehouse_id = p_armazem AND s.organization_id = o.organization_id AND s.deleted_at IS NULL AND s.quantity > 0
     AND (v_q IS NULL OR p.name ILIKE '%' || v_q || '%' OR p.sku ILIKE '%' || v_q || '%');
  SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', x.pid, 'nome', x.name, 'sku', x.sku, 'unidade', x.un,
                     'quantidade', x.qty, 'livre', greatest(x.qty - public.bmg_stock_reservado(o.organization_id, x.pid, p_armazem), 0),
                     'inteiro', public.fn_product_requires_integer_qty(x.pid)) ORDER BY x.name, x.pid), '[]'::jsonb)
    INTO v_itens
    FROM (SELECT p.id AS pid, p.name, p.sku, coalesce(u.code, p.unidade) AS un, s.quantity AS qty
            FROM public.stocks s JOIN public.products p ON p.id = s.product_id LEFT JOIN public.uom u ON u.id = p.uom_id
           WHERE s.warehouse_id = p_armazem AND s.organization_id = o.organization_id AND s.deleted_at IS NULL AND s.quantity > 0
             AND (v_q IS NULL OR p.name ILIKE '%' || v_q || '%' OR p.sku ILIKE '%' || v_q || '%')
           ORDER BY p.name, p.id LIMIT v_lim OFFSET v_off) x;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'itens', v_itens);
END;
$function$;

-- ==============================================================================
-- 5. Privilégios das funções
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_trg_ocorrencia_corretiva', 'bmg_trg_estimativa_imutavel', 'bmg_evento', 'bmg_oc_json', 'bmg_nome_utilizador',
              'bmg_stock_reservado', 'bmg_criar_ocorrencia', 'bmg_editar_ocorrencia', 'bmg_mudar_estado_ocorrencia',
              'bmg_exigir_executar', 'bmg_orgs_executar', 'bmg_nota_ocorrencia',
              'bmg_guardar_estimativa', 'bmg_aprovar_estimativa', 'bmg_aplicar_material', 'bmg_ler_carteira', 'bmg_ler_edificio',
              'bmg_ler_ocorrencias', 'bmg_ler_ocorrencia', 'bmg_armazens_ocorrencia', 'bmg_stock_armazem') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname IN ('bmg_criar_ocorrencia', 'bmg_editar_ocorrencia', 'bmg_mudar_estado_ocorrencia', 'bmg_nota_ocorrencia',
                     'bmg_guardar_estimativa',
                     'bmg_aprovar_estimativa', 'bmg_aplicar_material', 'bmg_ler_carteira', 'bmg_ler_edificio',
                     'bmg_ler_ocorrencias', 'bmg_ler_ocorrencia', 'bmg_armazens_ocorrencia', 'bmg_stock_armazem') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

DO $verificar$
BEGIN
  IF has_column_privilege('authenticated', 'public.bmg_ocorrencia_material', 'custo_unit', 'SELECT') THEN
    RAISE EXCEPTION 'V1: custo_unit não pode ser legível diretamente.';
  END IF;
  IF has_table_privilege('authenticated', 'public.bmg_ocorrencias', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_estimativas', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_ocorrencia_eventos', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_ocorrencia_material', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_arrecadacoes', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('anon', 'public.bmg_ocorrencias', 'SELECT') THEN
    RAISE EXCEPTION 'V2: privilégios de tabela a mais.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_evento(uuid, text, text, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_aplicar_material(uuid, uuid, uuid, numeric)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: privilégios de função a mais.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V4: há tabelas bmg_* sem RLS.';
  END IF;
END;
$verificar$;

COMMIT;
