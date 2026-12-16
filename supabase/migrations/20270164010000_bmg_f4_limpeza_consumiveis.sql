-- ==============================================================================
-- 20270164010000 — BMG-Services, Fase 4 (2/5): plano de limpeza, «Feita hoje», consumíveis da arrecadação e pedidos de reposição
-- ==============================================================================
-- Desenho: vault/olyvia-edificios/f4-desenho-bd.md. Depende de 20270164000000 e das Fases 0/1/3.
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada):
--  · Tabelas: bmg_limpeza_tarefas (plano: tarefa, espaço, frequência em dias, última vez, responsável do RH),
--    bmg_limpeza_registos («Feita hoje»: um registo por tarefa e dia; anula-se, nunca se apaga),
--    bmg_consumos (consumo de limpeza tirado da arrecadação: a saída de stock CS-AAAA-nnnn),
--    bmg_reposicoes (pedido de reposição de um artigo da arrecadação abaixo do mínimo).
--  · Auxiliares: bmg_f4_exigir, bmg_f4_pode, bmg_pessoa_nome, bmg_pessoa_da_sessao.
--  · RPC de escrita: bmg_guardar_tarefa_limpeza, bmg_apagar_tarefa_limpeza, bmg_limpeza_feita, bmg_anular_limpeza,
--    bmg_criar_arrecadacao, bmg_guardar_consumivel, bmg_registar_consumo, bmg_pedir_reposicao, bmg_tratar_reposicao.
--  · RPC de leitura: bmg_ler_limpeza, bmg_ler_consumiveis, bmg_produtos_arrecadacao, bmg_ler_reposicoes.
-- Inventário (sem mudar o funcionamento da Mudelar):
--  · A arrecadação é um armazém normal (warehouses) ligado ao edifício por bmg_arrecadacoes (Fase 1). Criar a arrecadação
--    insere o armazém como a app o cria.
--  · Mínimo/máximo do artigo: a MESMA escrita de rpc_fleet_set_van_minimum (UPDATE de stocks.minimum_quantity ou linha nova
--    com quantidade 0); a quantidade e o custo só mudam por movimentos (a guarda trg_stocks_00_guarda_escrita_direta fica).
--  · Consumo: a MESMA escrita de bmg_aplicar_material (INSERT em stock_movements 'saida', document_type 'ajuste'; o gatilho
--    existente desce o stock e recusa saldo negativo; respeita as reservas FIFO das Encomendas de Cliente).
--  · Pedido de reposição: fica registado na BMG; a transferência ou a encomenda a fornecedor faz-se no Inventário, como hoje
--    (nada automático), e liga-se ao pedido (purchase_order_id).
-- Quem pode (permissão na empresa da linha OU na dona do edifício — a BMGest):
--  · ver: bmg.limpeza.ver · planear/mínimos/arrecadação/tratar pedidos: bmg.limpeza.editar ·
--    «Feita hoje», consumo e pedir reposição: bmg.limpeza.registar (ou editar).
-- Reversão: supabase/rascunhos/f4/REVERTER-f4.sql (secção 2).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.equipas.ver') THEN
    RAISE EXCEPTION 'G1: falta 20270164000000 (bmg.equipas.*).';
  END IF;
  IF to_regclass('public.bmg_arrecadacoes') IS NULL OR to_regprocedure('public.bmg_stock_reservado(uuid, uuid, uuid)') IS NULL
     OR to_regprocedure('public.bmg_hoje()') IS NULL OR to_regprocedure('public.bmg_evento(uuid, text, text, jsonb)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as Fases 1/3 (bmg_arrecadacoes, bmg_stock_reservado, bmg_hoje).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.stock_movements'::regclass AND tgname = 'trg_stock_movements_apply')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.stocks'::regclass AND tgname = 'trg_stocks_00_guarda_escrita_direta') THEN
    RAISE EXCEPTION 'G1: faltam os gatilhos do inventário (movimentos / guarda de stocks).';
  END IF;
  IF to_regprocedure('public.fn_product_requires_integer_qty(uuid)') IS NULL OR to_regprocedure('public.current_business_user_id()') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam funções do inventário.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.stock_movements'::regclass
                    AND conname = 'stock_movements_document_type_check' AND pg_get_constraintdef(oid) LIKE '%''ajuste''%') THEN
    RAISE EXCEPTION 'G1: stock_movements.document_type deixou de aceitar ajuste.';
  END IF;
  IF to_regclass('public.pessoas_contas') IS NULL THEN RAISE EXCEPTION 'G1: falta pessoas_contas (RH).'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_limpeza_tarefas', 'bmg_limpeza_registos', 'bmg_consumos', 'bmg_reposicoes')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN (
                'bmg_f4_exigir', 'bmg_f4_pode', 'bmg_pessoa_nome', 'bmg_pessoa_da_sessao',
                'bmg_guardar_tarefa_limpeza', 'bmg_apagar_tarefa_limpeza', 'bmg_limpeza_feita', 'bmg_anular_limpeza',
                'bmg_criar_arrecadacao', 'bmg_guardar_consumivel', 'bmg_registar_consumo', 'bmg_pedir_reposicao',
                'bmg_tratar_reposicao', 'bmg_ler_limpeza', 'bmg_ler_consumiveis', 'bmg_produtos_arrecadacao', 'bmg_ler_reposicoes')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_limpeza_tarefas (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,                       -- a empresa de limpeza (BMClean) ligada ao edifício
  edificio_id           uuid NOT NULL,
  espaco_id             uuid NULL,
  tarefa                text NOT NULL CHECK (length(btrim(tarefa)) BETWEEN 1 AND 200),
  frequencia_dias       smallint NOT NULL DEFAULT 7 CHECK (frequencia_dias BETWEEN 1 AND 365),
  ultima_em             date NULL,                           -- última vez feita (vazio = por fazer: «para hoje»)
  responsavel_pessoa_id uuid NULL,
  notas                 text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  ativa                 boolean NOT NULL DEFAULT true,
  demo                  boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NULL,
  updated_by            uuid NULL,
  CONSTRAINT bmg_limpeza_tarefas_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_limpeza_tarefas_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_limpeza_tarefas_espaco_fkey FOREIGN KEY (espaco_id, edificio_id)
    REFERENCES public.bmg_espacos(id, edificio_id) ON DELETE SET NULL (espaco_id),
  CONSTRAINT bmg_limpeza_tarefas_responsavel_fkey FOREIGN KEY (responsavel_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (responsavel_pessoa_id)
);
CREATE INDEX bmg_limpeza_tarefas_edificio_org_idx ON public.bmg_limpeza_tarefas (edificio_id, organization_id);
CREATE INDEX bmg_limpeza_tarefas_org_idx ON public.bmg_limpeza_tarefas (organization_id) WHERE ativa;
CREATE INDEX bmg_limpeza_tarefas_espaco_idx ON public.bmg_limpeza_tarefas (espaco_id, edificio_id) WHERE espaco_id IS NOT NULL;
CREATE INDEX bmg_limpeza_tarefas_resp_idx ON public.bmg_limpeza_tarefas (responsavel_pessoa_id, organization_id) WHERE responsavel_pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_limpeza_tarefas IS
  'BMG Fase 4: plano de limpeza do edifício (organization_id = a BMClean). Próxima = última + frequência; sem última = para hoje. Escrita só por RPC.';

CREATE TABLE public.bmg_limpeza_registos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  edificio_id     uuid NOT NULL,
  tarefa_id       uuid NOT NULL,
  feita_em        date NOT NULL,
  pessoa_id       uuid NULL,                                 -- quem a fez (RH), se se souber
  nota            text NULL CHECK (nota IS NULL OR length(nota) <= 1000),
  ultima_antes    date NULL,                                 -- ultima_em da tarefa antes deste registo (para anular)
  registado_por   uuid NULL,
  registado_por_nome text NULL,
  registado_em    timestamptz NOT NULL DEFAULT now(),
  anulado_em      timestamptz NULL,
  anulado_por     uuid NULL,
  anulado_motivo  text NULL CHECK (anulado_motivo IS NULL OR length(anulado_motivo) <= 1000),
  demo            boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_limpeza_registos_tarefa_fkey FOREIGN KEY (tarefa_id, organization_id)
    REFERENCES public.bmg_limpeza_tarefas(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_limpeza_registos_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (pessoa_id),
  CONSTRAINT bmg_limpeza_registos_anulado CHECK ((anulado_em IS NULL) = (anulado_motivo IS NULL))
);
CREATE UNIQUE INDEX bmg_limpeza_registos_dia_uq ON public.bmg_limpeza_registos (tarefa_id, feita_em) WHERE anulado_em IS NULL;
CREATE INDEX bmg_limpeza_registos_tarefa_idx ON public.bmg_limpeza_registos (tarefa_id, organization_id);
CREATE INDEX bmg_limpeza_registos_edificio_idx ON public.bmg_limpeza_registos (edificio_id, feita_em DESC);
CREATE INDEX bmg_limpeza_registos_org_idx ON public.bmg_limpeza_registos (organization_id);
CREATE INDEX bmg_limpeza_registos_pessoa_idx ON public.bmg_limpeza_registos (pessoa_id, organization_id) WHERE pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_limpeza_registos IS 'BMG Fase 4: «Feita hoje» — uma linha por tarefa e dia. Anula-se (com motivo), nunca se apaga.';

CREATE TABLE public.bmg_consumos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  edificio_id       uuid NOT NULL,
  arrecadacao_id    uuid NOT NULL REFERENCES public.bmg_arrecadacoes(id),
  warehouse_id      uuid NOT NULL,
  product_id        uuid NOT NULL REFERENCES public.products(id),
  quantidade        numeric NOT NULL CHECK (quantidade > 0),
  custo_unit        numeric(12,4) NULL,
  stock_movement_id uuid NOT NULL REFERENCES public.stock_movements(id),
  documento         text NOT NULL,
  nota              text NULL CHECK (nota IS NULL OR length(nota) <= 500),
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NULL,
  CONSTRAINT bmg_consumos_movimento_uq UNIQUE (stock_movement_id),
  CONSTRAINT bmg_consumos_armazem_fkey FOREIGN KEY (warehouse_id, organization_id) REFERENCES public.warehouses(id, organization_id)
);
CREATE INDEX bmg_consumos_edificio_idx ON public.bmg_consumos (edificio_id, created_at DESC);
CREATE INDEX bmg_consumos_arrecadacao_idx ON public.bmg_consumos (arrecadacao_id);
CREATE INDEX bmg_consumos_org_idx ON public.bmg_consumos (organization_id);
CREATE INDEX bmg_consumos_produto_idx ON public.bmg_consumos (product_id);
CREATE INDEX bmg_consumos_armazem_idx ON public.bmg_consumos (warehouse_id, organization_id);
COMMENT ON TABLE public.bmg_consumos IS 'BMG Fase 4: consumíveis gastos na limpeza, tirados da arrecadação (saída de stock CS-AAAA-nnnn).';

CREATE TABLE public.bmg_reposicoes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  edificio_id       uuid NOT NULL,
  arrecadacao_id    uuid NOT NULL REFERENCES public.bmg_arrecadacoes(id) ON DELETE CASCADE,
  warehouse_id      uuid NOT NULL,
  product_id        uuid NOT NULL REFERENCES public.products(id),
  quantidade        numeric NOT NULL CHECK (quantidade > 0),
  estado            text NOT NULL DEFAULT 'pedido' CHECK (estado IN ('pedido', 'em_curso', 'satisfeito', 'anulado')),
  purchase_order_id uuid NULL REFERENCES public.purchase_orders(id) ON DELETE SET NULL,
  nota              text NULL CHECK (nota IS NULL OR length(nota) <= 1000),
  pedido_por        uuid NULL,
  pedido_por_nome   text NULL,
  pedido_em         timestamptz NOT NULL DEFAULT now(),
  tratado_por       uuid NULL,
  tratado_por_nome  text NULL,
  tratado_em        timestamptz NULL,
  nota_tratamento   text NULL CHECK (nota_tratamento IS NULL OR length(nota_tratamento) <= 1000),
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_reposicoes_armazem_fkey FOREIGN KEY (warehouse_id, organization_id) REFERENCES public.warehouses(id, organization_id)
);
CREATE UNIQUE INDEX bmg_reposicoes_aberta_uq ON public.bmg_reposicoes (warehouse_id, product_id) WHERE estado IN ('pedido', 'em_curso');
CREATE INDEX bmg_reposicoes_org_estado_idx ON public.bmg_reposicoes (organization_id, estado);
CREATE INDEX bmg_reposicoes_edificio_idx ON public.bmg_reposicoes (edificio_id);
CREATE INDEX bmg_reposicoes_arrecadacao_idx ON public.bmg_reposicoes (arrecadacao_id);
CREATE INDEX bmg_reposicoes_produto_idx ON public.bmg_reposicoes (product_id);
CREATE INDEX bmg_reposicoes_po_idx ON public.bmg_reposicoes (purchase_order_id) WHERE purchase_order_id IS NOT NULL;
CREATE INDEX bmg_reposicoes_armazem_idx ON public.bmg_reposicoes (warehouse_id, organization_id);
COMMENT ON TABLE public.bmg_reposicoes IS
  'BMG Fase 4: pedido de reposição de um artigo da arrecadação. Um aberto (pedido/em curso) por armazém e artigo. A encomenda/transferência faz-se no Inventário e liga-se aqui.';

CREATE TRIGGER trg_bmg_limpeza_tarefas_updated_at BEFORE UPDATE ON public.bmg_limpeza_tarefas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_reposicoes_updated_at BEFORE UPDATE ON public.bmg_reposicoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_limpeza_tarefas_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_limpeza_tarefas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_limpeza_registos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_limpeza_registos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_consumos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_consumos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_reposicoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_reposicoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_limpeza_tarefas, public.bmg_limpeza_registos, public.bmg_consumos, public.bmg_reposicoes
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_limpeza_tarefas, public.bmg_limpeza_registos, public.bmg_reposicoes TO authenticated;
-- consumos: todas as colunas MENOS custo_unit (custo só pela RPC com bmg.custos.ver)
GRANT SELECT (id, organization_id, edificio_id, arrecadacao_id, warehouse_id, product_id, quantidade, stock_movement_id, documento,
              nota, demo, created_at, created_by) ON public.bmg_consumos TO authenticated;
GRANT ALL ON public.bmg_limpeza_tarefas, public.bmg_limpeza_registos, public.bmg_consumos, public.bmg_reposicoes TO service_role;

ALTER TABLE public.bmg_limpeza_tarefas  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_limpeza_registos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_consumos         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_reposicoes       ENABLE ROW LEVEL SECURITY;

-- Ler: bmg.limpeza.ver na empresa da linha OU na dona do edifício (o Gestor FM da BMGest vê a limpeza dos seus edifícios).
CREATE POLICY bmg_limpeza_tarefas_ler ON public.bmg_limpeza_tarefas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver')));
CREATE POLICY bmg_limpeza_registos_ler ON public.bmg_limpeza_registos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver')));
CREATE POLICY bmg_consumos_ler ON public.bmg_consumos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver')));
CREATE POLICY bmg_reposicoes_ler ON public.bmg_reposicoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver')));

-- ==============================================================================
-- 2. Auxiliares (internas: sem EXECUTE para clientes)
-- ==============================================================================
-- Pode: alguma das permissões na empresa da linha (com o módulo ativo) OU na dona do edifício (com o módulo ativo).
CREATE FUNCTION public.bmg_f4_pode(p_perms text[], p_org uuid, p_dona uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM unnest(p_perms) c
     WHERE (p_org IS NOT NULL AND public.org_modulo_ativo(p_org, 'bmg_edificios') AND public.bmg_pode(c, p_org))
        OR (p_dona IS NOT NULL AND public.org_modulo_ativo(p_dona, 'bmg_edificios') AND public.bmg_pode(c, p_dona)))
$function$;

-- Exigir (erros do contrato BMG001/BMG003/BMG002).
CREATE FUNCTION public.bmg_f4_exigir(p_perms text[], p_org uuid, p_dona uuid, p_acao text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.bmg_f4_pode(p_perms, p_org, p_dona) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para % nesta empresa.', p_acao USING ERRCODE = '42501';
  END IF;
END;
$function$;

CREATE FUNCTION public.bmg_pessoa_nome(p_pessoa uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido)) FROM public.pessoas p WHERE p.id = p_pessoa
$function$;

-- A ficha do RH da conta da sessão numa empresa (pessoas_contas ativa), se houver.
CREATE FUNCTION public.bmg_pessoa_da_sessao(p_org uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT pc.pessoa_id FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
   WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.organization_id = p_org AND pc.revogada_em IS NULL
   ORDER BY pc.ligada_em DESC LIMIT 1
$function$;

-- ==============================================================================
-- 3. RPC de escrita: plano de limpeza
-- ==============================================================================
CREATE FUNCTION public.bmg_guardar_tarefa_limpeza(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_t public.bmg_limpeza_tarefas%ROWTYPE;
  v_e public.bmg_edificios%ROWTYPE;
  v_org uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    IF v_org IS NULL THEN
      SELECT l.organization_id INTO v_org FROM public.bmg_edificio_orgs l
       WHERE l.edificio_id = v_e.id AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date)
       ORDER BY l.desde LIMIT 1;
    END IF;
    IF v_org IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_e.id AND l.organization_id = v_org
                                       AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date)) THEN
      RAISE EXCEPTION 'BMG060: Este edifício não tem uma empresa de limpeza ligada.' USING ERRCODE = '23514';
    END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_org, v_e.organization_id, 'planear a limpeza');
    IF nullif(btrim(p ->> 'tarefa'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: a tarefa é obrigatória.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_limpeza_tarefas (organization_id, edificio_id, tarefa, demo, created_by, updated_by)
    VALUES (v_org, v_e.id, btrim(p ->> 'tarefa'), v_e.demo, auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_t FROM public.bmg_limpeza_tarefas WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa de limpeza não encontrada.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_t.organization_id;
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = v_t.edificio_id;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_org, v_e.organization_id, 'planear a limpeza');
    IF p ? 'tarefa' AND nullif(btrim(p ->> 'tarefa'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: a tarefa é obrigatória.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p ? 'responsavel_pessoa_id' AND nullif(p ->> 'responsavel_pessoa_id', '') IS NOT NULL
     AND NOT public.bmg_pessoa_ativa((p ->> 'responsavel_pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF p ? 'ultima_em' AND nullif(p ->> 'ultima_em', '') IS NOT NULL AND (p ->> 'ultima_em')::date > public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG005: a última vez não pode ser no futuro.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.bmg_limpeza_tarefas t SET
    tarefa                = CASE WHEN p ? 'tarefa'                THEN btrim(p ->> 'tarefa') ELSE t.tarefa END,
    espaco_id             = CASE WHEN p ? 'espaco_id'             THEN nullif(p ->> 'espaco_id', '')::uuid ELSE t.espaco_id END,
    frequencia_dias       = CASE WHEN p ? 'frequencia_dias'       THEN coalesce((p ->> 'frequencia_dias')::smallint, 7) ELSE t.frequencia_dias END,
    ultima_em             = CASE WHEN p ? 'ultima_em'             THEN nullif(p ->> 'ultima_em', '')::date ELSE t.ultima_em END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN nullif(p ->> 'responsavel_pessoa_id', '')::uuid ELSE t.responsavel_pessoa_id END,
    notas                 = CASE WHEN p ? 'notas'                 THEN nullif(p ->> 'notas', '') ELSE t.notas END,
    ativa                 = CASE WHEN p ? 'ativa'                 THEN coalesce((p ->> 'ativa')::boolean, true) ELSE t.ativa END,
    updated_by            = auth.uid()
  WHERE t.id = v_id;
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

-- Sem registos: apaga. Com registos: fica arquivada (ativa=false) para não perder o histórico. Devolve 'apagada' | 'arquivada'.
CREATE FUNCTION public.bmg_apagar_tarefa_limpeza(p_id uuid)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_t public.bmg_limpeza_tarefas%ROWTYPE;
BEGIN
  SELECT * INTO v_t FROM public.bmg_limpeza_tarefas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa de limpeza não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_t.organization_id,
                               (SELECT organization_id FROM public.bmg_edificios WHERE id = v_t.edificio_id), 'apagar tarefas de limpeza');
  IF EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = p_id) THEN
    UPDATE public.bmg_limpeza_tarefas SET ativa = false, updated_by = auth.uid() WHERE id = p_id;
    RETURN 'arquivada';
  END IF;
  DELETE FROM public.bmg_limpeza_tarefas WHERE id = p_id;
  RETURN 'apagada';
END;
$function$;

-- «Feita hoje» (ou noutro dia dos últimos 30). p_pessoa vazio = a ficha do RH de quem regista, senão o responsável da tarefa.
CREATE FUNCTION public.bmg_limpeza_feita(p_tarefa uuid, p_dia date DEFAULT NULL, p_pessoa uuid DEFAULT NULL, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_t public.bmg_limpeza_tarefas%ROWTYPE;
  v_hoje date := public.bmg_hoje();
  v_dia date := coalesce(p_dia, public.bmg_hoje());
  v_pessoa uuid;
  v_id uuid;
  v_ultima date;
BEGIN
  SELECT * INTO v_t FROM public.bmg_limpeza_tarefas WHERE id = p_tarefa FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa de limpeza não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], v_t.organization_id,
                               (SELECT organization_id FROM public.bmg_edificios WHERE id = v_t.edificio_id), 'registar a limpeza');
  IF NOT v_t.ativa THEN RAISE EXCEPTION 'BMG069: Esta tarefa está arquivada.' USING ERRCODE = '23514'; END IF;
  IF v_dia > v_hoje OR v_dia < v_hoje - 30 THEN
    RAISE EXCEPTION 'BMG063: A data tem de ser de hoje ou dos últimos 30 dias.' USING ERRCODE = '23514';
  END IF;
  IF p_pessoa IS NOT NULL AND NOT public.bmg_pessoa_ativa(p_pessoa, v_t.organization_id) THEN
    RAISE EXCEPTION 'BMG014: A pessoa tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  v_pessoa := coalesce(p_pessoa, public.bmg_pessoa_da_sessao(v_t.organization_id), v_t.responsavel_pessoa_id);
  IF EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = p_tarefa AND r.feita_em = v_dia AND r.anulado_em IS NULL) THEN
    RAISE EXCEPTION 'BMG063: Esta tarefa já está registada como feita nesse dia.' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.bmg_limpeza_registos (organization_id, edificio_id, tarefa_id, feita_em, pessoa_id, nota, ultima_antes,
                                           registado_por, registado_por_nome, demo)
  VALUES (v_t.organization_id, v_t.edificio_id, v_t.id, v_dia, v_pessoa, nullif(left(btrim(p_nota), 1000), ''), v_t.ultima_em,
          auth.uid(), public.bmg_nome_utilizador(), v_t.demo)
  RETURNING id INTO v_id;
  v_ultima := greatest(coalesce(v_t.ultima_em, v_dia), v_dia);
  UPDATE public.bmg_limpeza_tarefas SET ultima_em = v_ultima WHERE id = v_t.id;
  RETURN jsonb_build_object('registo_id', v_id, 'ultima_em', v_ultima, 'proxima_em', v_ultima + v_t.frequencia_dias,
                            'pessoa_id', v_pessoa, 'pessoa_nome', public.bmg_pessoa_nome(v_pessoa));
END;
$function$;

-- Anular um «Feita» (engano). Quem tem editar anula qualquer um; quem só regista anula os próprios nas 24 h seguintes.
CREATE FUNCTION public.bmg_anular_limpeza(p_registo uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_r public.bmg_limpeza_registos%ROWTYPE;
  v_t public.bmg_limpeza_tarefas%ROWTYPE;
  v_dona uuid;
  v_outra date;
  v_ultima date;
BEGIN
  SELECT * INTO v_r FROM public.bmg_limpeza_registos WHERE id = p_registo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Registo não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_t FROM public.bmg_limpeza_tarefas WHERE id = v_r.tarefa_id FOR UPDATE;
  v_dona := (SELECT organization_id FROM public.bmg_edificios WHERE id = v_r.edificio_id);
  IF NOT public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], v_r.organization_id, v_dona) THEN
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.registar'], v_r.organization_id, v_dona, 'anular registos de limpeza');
    IF v_r.registado_por IS DISTINCT FROM auth.uid() OR v_r.registado_em < now() - interval '24 hours' THEN
      RAISE EXCEPTION 'BMG002: Só pode anular os próprios registos nas 24 horas seguintes.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_r.anulado_em IS NOT NULL THEN RAISE EXCEPTION 'BMG068: Este registo já foi anulado.' USING ERRCODE = '23514'; END IF;
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
  UPDATE public.bmg_limpeza_registos SET anulado_em = now(), anulado_por = auth.uid(), anulado_motivo = left(btrim(p_motivo), 1000)
   WHERE id = p_registo;
  v_ultima := v_t.ultima_em;
  IF v_t.ultima_em = v_r.feita_em THEN
    SELECT max(feita_em) INTO v_outra FROM public.bmg_limpeza_registos WHERE tarefa_id = v_t.id AND anulado_em IS NULL;
    v_ultima := greatest(v_outra, v_r.ultima_antes);   -- greatest ignora NULL; os dois NULL = NULL (volta a «para hoje»)
    UPDATE public.bmg_limpeza_tarefas SET ultima_em = v_ultima WHERE id = v_t.id;
  END IF;
  RETURN jsonb_build_object('ultima_em', v_ultima, 'proxima_em', CASE WHEN v_ultima IS NULL THEN public.bmg_hoje() ELSE v_ultima + v_t.frequencia_dias END);
END;
$function$;

-- ==============================================================================
-- 4. RPC de escrita: arrecadação e consumíveis (Inventário)
-- ==============================================================================
-- Cria o armazém (como a app) e liga-o ao edifício. Só a empresa de limpeza ligada ao edifício; uma por empresa e edifício.
CREATE FUNCTION public.bmg_criar_arrecadacao(p_edificio uuid, p_org uuid DEFAULT NULL, p_nome text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_e public.bmg_edificios%ROWTYPE;
  v_org uuid := p_org;
  v_actor uuid;
  v_code text;
  v_wh uuid;
  v_id uuid;
BEGIN
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_org IS NULL THEN
    SELECT l.organization_id INTO v_org FROM public.bmg_edificio_orgs l
     WHERE l.edificio_id = v_e.id AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date) ORDER BY l.desde LIMIT 1;
  END IF;
  IF v_org IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_e.id AND l.organization_id = v_org
                                     AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date)) THEN
    RAISE EXCEPTION 'BMG060: Este edifício não tem uma empresa de limpeza ligada.' USING ERRCODE = '23514';
  END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_org, v_e.organization_id, 'criar a arrecadação');
  IF EXISTS (SELECT 1 FROM public.bmg_arrecadacoes a JOIN public.warehouses w ON w.id = a.warehouse_id
              WHERE a.edificio_id = v_e.id AND a.organization_id = v_org AND w.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMG066: Este edifício já tem uma arrecadação desta empresa.' USING ERRCODE = '23505';
  END IF;
  v_actor := public.current_business_user_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_code := 'ARR-' || upper(left(replace(v_e.id::text, '-', ''), 8));
  IF EXISTS (SELECT 1 FROM public.warehouses WHERE organization_id = v_org AND code = v_code) THEN
    v_code := v_code || '-' || to_char(now() AT TIME ZONE 'Europe/Lisbon', 'YYMMDDHH24MISS');
  END IF;
  INSERT INTO public.warehouses (organization_id, name, code, address, city, is_active, serves_customers, is_vehicle, created_by)
  VALUES (v_org, left(coalesce(nullif(btrim(p_nome), ''), 'Arrecadação · ' || v_e.nome), 200), v_code, left(v_e.morada, 300),
          NULL, true, false, false, v_actor)
  RETURNING id INTO v_wh;
  INSERT INTO public.bmg_arrecadacoes (organization_id, edificio_id, warehouse_id, demo, created_by)
  VALUES (v_org, v_e.id, v_wh, v_e.demo, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

-- Mínimo (e máximo) de um artigo na arrecadação: a mesma escrita de rpc_fleet_set_van_minimum. A quantidade não muda aqui.
CREATE FUNCTION public.bmg_guardar_consumivel(p_arrecadacao uuid, p_produto uuid, p_minimo numeric, p_maximo numeric DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_a public.bmg_arrecadacoes%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO v_a FROM public.bmg_arrecadacoes WHERE id = p_arrecadacao;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Arrecadação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  v_dona := (SELECT organization_id FROM public.bmg_edificios WHERE id = v_a.edificio_id);
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_a.organization_id, v_dona, 'definir os mínimos da arrecadação');
  IF NOT EXISTS (SELECT 1 FROM public.warehouses w WHERE w.id = v_a.warehouse_id AND w.deleted_at IS NULL AND w.is_active) THEN
    RAISE EXCEPTION 'BMG004: O armazém da arrecadação está inativo.' USING ERRCODE = 'P0002';
  END IF;
  IF p_minimo IS NULL OR p_minimo < 0 OR (p_maximo IS NOT NULL AND (p_maximo < 0 OR (p_maximo > 0 AND p_maximo < p_minimo))) THEN
    RAISE EXCEPTION 'BMG005: mínimo/máximo inválidos (o máximo, se indicado, não pode ser menor que o mínimo).' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = p_produto AND p.deleted_at IS NULL AND NOT p.is_deleted
                    AND (p.organization_id = v_a.organization_id
                         OR EXISTS (SELECT 1 FROM public.product_organizations po WHERE po.product_id = p.id AND po.organization_id = v_a.organization_id))) THEN
    RAISE EXCEPTION 'BMG004: Produto não encontrado nesta empresa.' USING ERRCODE = 'P0002';
  END IF;
  IF public.fn_product_requires_integer_qty(p_produto) AND (p_minimo <> trunc(p_minimo) OR coalesce(p_maximo, 0) <> trunc(coalesce(p_maximo, 0))) THEN
    RAISE EXCEPTION 'BMG022: A unidade deste produto é contável: a quantidade tem de ser inteira.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stocks s WHERE s.product_id = p_produto AND s.warehouse_id = v_a.warehouse_id AND s.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'BMG005: a linha de stock deste artigo foi apagada no Inventário: restaure-a lá primeiro.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.stocks SET minimum_quantity = p_minimo,
                           maximum_quantity = CASE WHEN p_maximo IS NULL THEN maximum_quantity ELSE p_maximo END
   WHERE product_id = p_produto AND warehouse_id = v_a.warehouse_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    INSERT INTO public.stocks (organization_id, product_id, warehouse_id, quantity, minimum_quantity, maximum_quantity, reorder_point, created_by)
    VALUES (v_a.organization_id, p_produto, v_a.warehouse_id, 0, p_minimo, coalesce(p_maximo, 0), 0, public.current_business_user_id());
  END IF;
END;
$function$;

-- Consumo de limpeza: saída de stock da arrecadação (a mesma escrita de bmg_aplicar_material), documento CS-AAAA-nnnn.
CREATE FUNCTION public.bmg_registar_consumo(p_arrecadacao uuid, p_produto uuid, p_quantidade numeric, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_a public.bmg_arrecadacoes%ROWTYPE;
  v_e public.bmg_edificios%ROWTYPE;
  v_w record;
  v_qtd numeric; v_min numeric; v_custo numeric; v_res numeric; v_saldo numeric;
  v_actor uuid; v_mov uuid; v_id uuid; v_doc text; v_prod text;
BEGIN
  SELECT * INTO v_a FROM public.bmg_arrecadacoes WHERE id = p_arrecadacao;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Arrecadação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = v_a.edificio_id;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], v_a.organization_id, v_e.organization_id, 'registar consumos');
  IF p_quantidade IS NULL OR p_quantidade <= 0 THEN RAISE EXCEPTION 'BMG005: a quantidade tem de ser positiva.' USING ERRCODE = '22023'; END IF;
  SELECT w.id, w.organization_id, w.name INTO v_w FROM public.warehouses w WHERE w.id = v_a.warehouse_id AND w.deleted_at IS NULL AND w.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: O armazém da arrecadação está inativo.' USING ERRCODE = 'P0002'; END IF;
  SELECT p.name INTO v_prod FROM public.products p WHERE p.id = p_produto AND p.deleted_at IS NULL AND NOT p.is_deleted;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Produto não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF public.fn_product_requires_integer_qty(p_produto) AND p_quantidade <> trunc(p_quantidade) THEN
    RAISE EXCEPTION 'BMG022: A unidade deste produto é contável: a quantidade tem de ser inteira.' USING ERRCODE = '23514';
  END IF;
  SELECT s.quantity, s.minimum_quantity, s.average_cost INTO v_qtd, v_min, v_custo FROM public.stocks s
   WHERE s.product_id = p_produto AND s.warehouse_id = v_a.warehouse_id AND s.organization_id = v_a.organization_id AND s.deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND OR v_qtd <= 0 THEN RAISE EXCEPTION 'BMG021: Sem stock deste produto na arrecadação.' USING ERRCODE = '23514'; END IF;
  v_res := public.bmg_stock_reservado(v_a.organization_id, p_produto, v_a.warehouse_id);
  IF p_quantidade > v_qtd - v_res THEN
    RAISE EXCEPTION 'BMG021: Stock insuficiente: disponível % (reservado para encomendas %).',
      trim_scale(greatest(v_qtd - v_res, 0)), trim_scale(v_res) USING ERRCODE = '23514';
  END IF;
  v_actor := public.current_business_user_id();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_doc := 'CS-' || extract(year FROM public.bmg_hoje())::int || '-'
        || lpad(public.bmg_proximo_numero(v_a.organization_id, 'CS', extract(year FROM public.bmg_hoje())::int)::text, 4, '0');

  INSERT INTO public.stock_movements (organization_id, product_id, warehouse_id, movement_type, quantity, document_number,
                                      document_type, counterparty, notes, created_by, reference_id)
  VALUES (v_a.organization_id, p_produto, v_a.warehouse_id, 'saida', p_quantidade, v_doc, 'ajuste', left(v_e.nome, 200),
          left('Consumo de limpeza · ' || v_e.nome || coalesce(' · ' || nullif(btrim(p_nota), ''), ''), 500), v_actor, v_a.id)
  RETURNING id, balance_after INTO v_mov, v_saldo;

  INSERT INTO public.bmg_consumos (organization_id, edificio_id, arrecadacao_id, warehouse_id, product_id, quantidade, custo_unit,
                                   stock_movement_id, documento, nota, demo, created_by)
  VALUES (v_a.organization_id, v_a.edificio_id, v_a.id, v_a.warehouse_id, p_produto, p_quantidade, v_custo, v_mov, v_doc,
          nullif(left(btrim(p_nota), 500), ''), v_a.demo, auth.uid())
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('consumo_id', v_id, 'stock_movement_id', v_mov, 'documento', v_doc, 'saldo_apos', v_saldo,
                            'abaixo_minimo', coalesce(v_min, 0) > 0 AND v_saldo <= v_min);
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM LIKE 'BMG%' THEN RAISE; END IF;
  IF SQLERRM LIKE 'stock_insuficiente%' THEN RAISE EXCEPTION 'BMG021: Stock insuficiente na arrecadação.' USING ERRCODE = '23514'; END IF;
  RAISE;
END;
$function$;

-- Pedir reposição. Quantidade por omissão: até ao máximo (ou 2× o mínimo) menos o que há, no mínimo 1.
CREATE FUNCTION public.bmg_pedir_reposicao(p_arrecadacao uuid, p_produto uuid, p_quantidade numeric DEFAULT NULL, p_nota text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_a public.bmg_arrecadacoes%ROWTYPE;
  v_s record;
  v_q numeric;
  v_id uuid;
BEGIN
  SELECT * INTO v_a FROM public.bmg_arrecadacoes WHERE id = p_arrecadacao;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Arrecadação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], v_a.organization_id,
                               (SELECT organization_id FROM public.bmg_edificios WHERE id = v_a.edificio_id), 'pedir reposições');
  SELECT s.quantity, s.minimum_quantity, s.maximum_quantity INTO v_s FROM public.stocks s
   WHERE s.product_id = p_produto AND s.warehouse_id = v_a.warehouse_id AND s.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Este artigo não está na arrecadação (defina primeiro o mínimo).' USING ERRCODE = 'P0002'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_reposicoes r WHERE r.warehouse_id = v_a.warehouse_id AND r.product_id = p_produto
                AND r.estado IN ('pedido', 'em_curso')) THEN
    RAISE EXCEPTION 'BMG065: Já há um pedido de reposição aberto para este artigo.' USING ERRCODE = '23505';
  END IF;
  v_q := coalesce(p_quantidade,
                  greatest(1, coalesce(nullif(v_s.maximum_quantity, 0), coalesce(v_s.minimum_quantity, 0) * 2, 1) - coalesce(v_s.quantity, 0)));
  IF v_q <= 0 THEN RAISE EXCEPTION 'BMG005: a quantidade tem de ser positiva.' USING ERRCODE = '22023'; END IF;
  IF public.fn_product_requires_integer_qty(p_produto) THEN v_q := ceil(v_q); END IF;
  INSERT INTO public.bmg_reposicoes (organization_id, edificio_id, arrecadacao_id, warehouse_id, product_id, quantidade, nota,
                                     pedido_por, pedido_por_nome, demo)
  VALUES (v_a.organization_id, v_a.edificio_id, v_a.id, v_a.warehouse_id, p_produto, v_q, nullif(left(btrim(p_nota), 1000), ''),
          auth.uid(), public.bmg_nome_utilizador(), v_a.demo)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

-- Tratar um pedido: em_curso (com a encomenda do Inventário, se houver), satisfeito ou anulado. Quem pediu pode anular o seu
-- enquanto está «pedido»; o resto é de quem tem bmg.limpeza.editar.
CREATE FUNCTION public.bmg_tratar_reposicao(p_id uuid, p_estado text, p_purchase_order uuid DEFAULT NULL, p_nota text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_r public.bmg_reposicoes%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO v_r FROM public.bmg_reposicoes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pedido de reposição não encontrado.' USING ERRCODE = 'P0002'; END IF;
  v_dona := (SELECT organization_id FROM public.bmg_edificios WHERE id = v_r.edificio_id);
  IF p_estado = 'anulado' AND v_r.estado = 'pedido' AND v_r.pedido_por = auth.uid() THEN
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], v_r.organization_id, v_dona, 'anular o pedido');
  ELSE
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_r.organization_id, v_dona, 'tratar pedidos de reposição');
  END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('em_curso', 'satisfeito', 'anulado')
     OR v_r.estado NOT IN ('pedido', 'em_curso') OR (p_estado = 'em_curso' AND v_r.estado = 'em_curso' AND p_purchase_order IS NULL) THEN
    RAISE EXCEPTION 'BMG069: Mudança de estado inválida (% → %).', v_r.estado, coalesce(p_estado, '—') USING ERRCODE = '23514';
  END IF;
  IF p_purchase_order IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.purchase_orders po WHERE po.id = p_purchase_order AND po.deleted_at IS NULL
          AND po.organization_id IN (v_r.organization_id, v_dona)) THEN
    RAISE EXCEPTION 'BMG004: Encomenda a fornecedor não encontrada nesta empresa.' USING ERRCODE = 'P0002';
  END IF;
  IF p_estado = 'anulado' AND nullif(btrim(p_nota), '') IS NULL THEN
    RAISE EXCEPTION 'BMG005: indique o motivo para anular.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_reposicoes SET
    estado = p_estado,
    purchase_order_id = coalesce(p_purchase_order, purchase_order_id),
    tratado_por = auth.uid(), tratado_por_nome = public.bmg_nome_utilizador(), tratado_em = now(),
    nota_tratamento = coalesce(nullif(left(btrim(p_nota), 1000), ''), nota_tratamento)
  WHERE id = p_id;
END;
$function$;

-- ==============================================================================
-- 5. RPC de leitura
-- ==============================================================================
-- Separador Limpeza da ficha do edifício: plano, faixa dos próximos p_dias (como faixaLimpeza do protótipo: cada tarefa conta
-- no dia da PRÓXIMA vez; «em atraso» à parte) e registos recentes.
CREATE FUNCTION public.bmg_ler_limpeza(p_edificio uuid, p_dias integer DEFAULT 14)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_hoje date := public.bmg_hoje();
  v_dias integer := least(greatest(coalesce(p_dias, 14), 1), 60);
  v_dono_ver boolean;
  v_ver uuid[];
  v_lig uuid[];
  v_editar uuid[]; v_registar uuid[];
  v_t jsonb; v_faixa jsonb; v_reg jsonb; v_res jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND OR p_edificio NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_dono_ver := public.bmg_pode('bmg.limpeza.ver', e.organization_id);
  v_ver := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'));
  v_lig := ARRAY(SELECT l.organization_id FROM public.bmg_edificio_orgs l
                  WHERE l.edificio_id = p_edificio AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date));
  v_editar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], x, e.organization_id));
  v_registar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], x, e.organization_id));

  WITH t AS (
    SELECT lt.*, CASE WHEN lt.ultima_em IS NULL THEN v_hoje ELSE lt.ultima_em + lt.frequencia_dias END AS prox
      FROM public.bmg_limpeza_tarefas lt
     WHERE lt.edificio_id = p_edificio AND lt.ativa AND (v_dono_ver OR lt.organization_id = ANY (v_ver))
  )
  SELECT
    coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'organization_id', t.organization_id, 'empresa', public.bmg_nome_curto(t.organization_id),
      'tarefa', t.tarefa, 'espaco_id', t.espaco_id, 'espaco_nome', s.nome, 'frequencia_dias', t.frequencia_dias,
      'ultima_em', t.ultima_em, 'proxima_em', t.prox, 'dias_ate', t.prox - v_hoje,
      'estado', CASE WHEN t.prox < v_hoje THEN 'atraso' WHEN t.prox = v_hoje THEN 'hoje' ELSE 'em_dia' END,
      'dias_atraso', greatest(v_hoje - t.prox, 0),
      'responsavel_pessoa_id', t.responsavel_pessoa_id, 'responsavel_nome', public.bmg_pessoa_nome(t.responsavel_pessoa_id),
      'notas', t.notas, 'feita_hoje', t.ultima_em = v_hoje,
      'registo_hoje_id', (SELECT r.id FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = t.id AND r.feita_em = v_hoje AND r.anulado_em IS NULL),
      'pode_editar', t.organization_id = ANY (v_editar), 'pode_registar', t.organization_id = ANY (v_registar))
      ORDER BY t.prox, t.tarefa, t.id), '[]'::jsonb),
    jsonb_build_object('total', count(*), 'atraso', count(*) FILTER (WHERE t.prox < v_hoje),
                       'hoje', count(*) FILTER (WHERE t.prox = v_hoje), 'em_dia', count(*) FILTER (WHERE t.prox > v_hoje),
                       'feitas_hoje', count(*) FILTER (WHERE t.ultima_em = v_hoje)),
    (SELECT jsonb_agg(jsonb_build_object('dia', d::date, 'hoje', d::date = v_hoje,
                                         'n', (SELECT count(*) FROM t t2 WHERE t2.prox = d::date)) ORDER BY d)
       FROM generate_series(v_hoje, v_hoje + v_dias - 1, interval '1 day') d)
    INTO v_t, v_res, v_faixa
    FROM t LEFT JOIN public.bmg_espacos s ON s.id = t.espaco_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tarefa_id', r.tarefa_id, 'tarefa', lt.tarefa, 'feita_em', r.feita_em,
                     'pessoa_nome', public.bmg_pessoa_nome(r.pessoa_id), 'registado_por_nome', r.registado_por_nome,
                     'registado_em', r.registado_em, 'nota', r.nota, 'anulado', r.anulado_em IS NOT NULL, 'anulado_motivo', r.anulado_motivo,
                     'pode_anular', r.anulado_em IS NULL AND (r.organization_id = ANY (v_editar)
                                    OR (r.organization_id = ANY (v_registar) AND r.registado_por = auth.uid() AND r.registado_em >= now() - interval '24 hours')))
                     ORDER BY r.feita_em DESC, r.registado_em DESC), '[]'::jsonb)
    INTO v_reg
    FROM (SELECT * FROM public.bmg_limpeza_registos r0
           WHERE r0.edificio_id = p_edificio AND (v_dono_ver OR r0.organization_id = ANY (v_ver))
           ORDER BY r0.feita_em DESC, r0.registado_em DESC LIMIT 30) r
    JOIN public.bmg_limpeza_tarefas lt ON lt.id = r.tarefa_id;

  RETURN jsonb_build_object(
    'edificio_id', p_edificio, 'hoje', v_hoje,
    'ver', v_dono_ver OR v_ver && v_lig,
    'resumo', coalesce(v_res, jsonb_build_object('total', 0, 'atraso', 0, 'hoje', 0, 'em_dia', 0, 'feitas_hoje', 0)),
    'faixa', jsonb_build_object('atraso', coalesce((v_res ->> 'atraso')::int, 0), 'dias', coalesce(v_faixa, '[]'::jsonb)),
    'tarefas', coalesce(v_t, '[]'::jsonb),
    'registos_recentes', v_reg,
    'empresas_limpeza', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', x, 'nome_curto', public.bmg_nome_curto(x))), '[]'::jsonb) FROM unnest(v_lig) x),
    'permissoes', jsonb_build_object('editar', cardinality(v_editar) > 0, 'registar', cardinality(v_registar) > 0,
                                     'orgs_editar', to_jsonb(v_editar), 'orgs_registar', to_jsonb(v_registar)));
END;
$function$;

-- Separador Consumíveis: arrecadação(ões) do edifício com os artigos (stock, mínimo, estado, pedido aberto), pedidos recentes,
-- consumos e o material debitado nas ocorrências. Custos só com bmg.custos.ver.
CREATE FUNCTION public.bmg_ler_consumiveis(p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_dono_ver boolean; v_ver uuid[]; v_lig uuid[]; v_editar uuid[]; v_registar uuid[];
  v_custos uuid[]; v_ver_oc uuid[]; v_grupo boolean;
  v_arr jsonb; v_ped jsonb; v_cons jsonb; v_mat jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND OR p_edificio NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_dono_ver := public.bmg_pode('bmg.limpeza.ver', e.organization_id);
  v_ver := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'));
  v_lig := ARRAY(SELECT l.organization_id FROM public.bmg_edificio_orgs l
                  WHERE l.edificio_id = p_edificio AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date));
  v_editar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], x, e.organization_id));
  v_registar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], x, e.organization_id));
  v_custos := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.custos.ver'));
  v_ver_oc := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_grupo := p_edificio IN (SELECT public.bmg_edificios_grupo_oc());

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'warehouse_id', w.id, 'nome', w.name, 'codigo', w.code, 'ativo', w.is_active AND w.deleted_at IS NULL,
           'organization_id', a.organization_id, 'empresa', public.bmg_nome_curto(a.organization_id),
           'pode_editar', a.organization_id = ANY (v_editar), 'pode_registar', a.organization_id = ANY (v_registar),
           'artigos', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                          'product_id', p.id, 'nome', p.name, 'sku', p.sku, 'unidade', coalesce(u.code, p.unidade),
                          'quantidade', s.quantity, 'minimo', s.minimum_quantity, 'maximo', s.maximum_quantity,
                          'abaixo_minimo', s.minimum_quantity > 0 AND s.quantity <= s.minimum_quantity,
                          'inteiro', public.fn_product_requires_integer_qty(p.id),
                          'custo_unit', CASE WHEN a.organization_id = ANY (v_custos) OR e.organization_id = ANY (v_custos) THEN s.average_cost END,
                          'reposicao', (SELECT jsonb_build_object('id', r.id, 'estado', r.estado, 'quantidade', r.quantidade,
                                                'pedido_em', r.pedido_em, 'pedido_por_nome', r.pedido_por_nome,
                                                'purchase_order_id', r.purchase_order_id,
                                                'po_numero', (SELECT po.order_number FROM public.purchase_orders po WHERE po.id = r.purchase_order_id))
                                          FROM public.bmg_reposicoes r
                                         WHERE r.warehouse_id = w.id AND r.product_id = p.id AND r.estado IN ('pedido', 'em_curso')))
                          ORDER BY (s.minimum_quantity > 0 AND s.quantity <= s.minimum_quantity) DESC, p.name), '[]'::jsonb)
                         FROM public.stocks s JOIN public.products p ON p.id = s.product_id LEFT JOIN public.uom u ON u.id = p.uom_id
                        WHERE s.warehouse_id = w.id AND s.deleted_at IS NULL),
           'n_abaixo', (SELECT count(*) FROM public.stocks s WHERE s.warehouse_id = w.id AND s.deleted_at IS NULL
                           AND s.minimum_quantity > 0 AND s.quantity <= s.minimum_quantity))
         ORDER BY w.name), '[]'::jsonb)
    INTO v_arr
    FROM public.bmg_arrecadacoes a JOIN public.warehouses w ON w.id = a.warehouse_id AND w.deleted_at IS NULL
   WHERE a.edificio_id = p_edificio AND (v_dono_ver OR a.organization_id = ANY (v_ver));

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'estado', r.estado, 'product_id', r.product_id, 'produto_nome', p.name,
                     'quantidade', r.quantidade, 'arrecadacao_id', r.arrecadacao_id, 'pedido_em', r.pedido_em, 'pedido_por_nome', r.pedido_por_nome,
                     'nota', r.nota, 'tratado_em', r.tratado_em, 'tratado_por_nome', r.tratado_por_nome, 'nota_tratamento', r.nota_tratamento,
                     'purchase_order_id', r.purchase_order_id,
                     'po_numero', (SELECT po.order_number FROM public.purchase_orders po WHERE po.id = r.purchase_order_id),
                     'pode_tratar', r.estado IN ('pedido', 'em_curso') AND r.organization_id = ANY (v_editar),
                     'pode_anular', r.estado IN ('pedido', 'em_curso') AND (r.organization_id = ANY (v_editar)
                                     OR (r.estado = 'pedido' AND r.pedido_por = auth.uid() AND r.organization_id = ANY (v_registar))))
                     ORDER BY (r.estado IN ('pedido', 'em_curso')) DESC, r.pedido_em DESC), '[]'::jsonb)
    INTO v_ped
    FROM (SELECT * FROM public.bmg_reposicoes r0 WHERE r0.edificio_id = p_edificio AND (v_dono_ver OR r0.organization_id = ANY (v_ver))
           ORDER BY (r0.estado IN ('pedido', 'em_curso')) DESC, r0.pedido_em DESC LIMIT 50) r
    JOIN public.products p ON p.id = r.product_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'documento', c.documento, 'product_id', c.product_id, 'produto_nome', p.name,
                     'quantidade', c.quantidade, 'nota', c.nota, 'created_at', c.created_at,
                     'por_nome', (SELECT coalesce(nullif(btrim(au.name), ''), au.email) FROM public.anew_users au WHERE au.auth_user_id = c.created_by LIMIT 1),
                     'custo_unit', CASE WHEN c.organization_id = ANY (v_custos) OR e.organization_id = ANY (v_custos) THEN c.custo_unit END)
                     ORDER BY c.created_at DESC), '[]'::jsonb)
    INTO v_cons
    FROM (SELECT * FROM public.bmg_consumos c0 WHERE c0.edificio_id = p_edificio AND (v_dono_ver OR c0.organization_id = ANY (v_ver))
           ORDER BY c0.created_at DESC LIMIT 50) c
    JOIN public.products p ON p.id = c.product_id;

  -- material debitado nas ocorrências do edifício (Fase 1), para quem vê essas ocorrências
  SELECT jsonb_build_object(
           'total', CASE WHEN e.organization_id = ANY (v_custos) THEN coalesce(sum(m.quantidade * coalesce(m.custo_unit, 0)), 0) END,
           'itens', coalesce(jsonb_agg(jsonb_build_object('ocorrencia_id', o.id, 'numero', o.numero, 'titulo', o.titulo,
                       'empresa', public.bmg_nome_curto(o.organization_id), 'produto_nome', p.name, 'quantidade', m.quantidade,
                       'custo', CASE WHEN o.organization_id = ANY (v_custos) OR e.organization_id = ANY (v_custos) THEN m.quantidade * m.custo_unit END,
                       'created_at', m.created_at) ORDER BY m.created_at DESC), '[]'::jsonb))
    INTO v_mat
    FROM public.bmg_ocorrencia_material m
    JOIN public.bmg_ocorrencias o ON o.id = m.ocorrencia_id
    JOIN public.products p ON p.id = m.product_id
   WHERE m.edificio_id = p_edificio AND (o.organization_id = ANY (v_ver_oc) OR v_grupo);

  RETURN jsonb_build_object(
    'edificio_id', p_edificio,
    'ver', v_dono_ver OR v_ver && v_lig,
    'arrecadacoes', v_arr,
    'n_abaixo', (SELECT coalesce(sum((x ->> 'n_abaixo')::int), 0) FROM jsonb_array_elements(v_arr) x),
    'pedidos', v_ped,
    'consumos', v_cons,
    'material_ocorrencias', v_mat,
    'permissoes', jsonb_build_object(
      'criar_arrecadacao', EXISTS (SELECT 1 FROM unnest(v_editar) x
                                    WHERE NOT EXISTS (SELECT 1 FROM public.bmg_arrecadacoes a JOIN public.warehouses w ON w.id = a.warehouse_id
                                                       WHERE a.edificio_id = p_edificio AND a.organization_id = x AND w.deleted_at IS NULL)),
      'orgs_editar', to_jsonb(v_editar), 'orgs_registar', to_jsonb(v_registar),
      'ver_custos', v_custos && (v_lig || e.organization_id)));
END;
$function$;

-- Produtos da empresa da arrecadação para «Novo artigo» (próprios ou partilhados com ela).
CREATE FUNCTION public.bmg_produtos_arrecadacao(p_arrecadacao uuid, p_pesquisa text DEFAULT NULL, p_limite integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_a public.bmg_arrecadacoes%ROWTYPE;
  v_q text := nullif(btrim(p_pesquisa), '');
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
BEGIN
  SELECT * INTO v_a FROM public.bmg_arrecadacoes WHERE id = p_arrecadacao;
  IF NOT FOUND OR NOT public.bmg_f4_pode(ARRAY['bmg.limpeza.editar', 'bmg.limpeza.registar'], v_a.organization_id,
                                          (SELECT organization_id FROM public.bmg_edificios WHERE id = v_a.edificio_id)) THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('product_id', x.id, 'nome', x.name, 'sku', x.sku, 'unidade', x.un, 'inteiro', x.inteiro,
                                        'na_arrecadacao', x.na) ORDER BY x.name, x.id)
      FROM (SELECT p.id, p.name, p.sku, coalesce(u.code, p.unidade) AS un, public.fn_product_requires_integer_qty(p.id) AS inteiro,
                   EXISTS (SELECT 1 FROM public.stocks s WHERE s.product_id = p.id AND s.warehouse_id = v_a.warehouse_id AND s.deleted_at IS NULL) AS na
              FROM public.products p LEFT JOIN public.uom u ON u.id = p.uom_id
             WHERE p.deleted_at IS NULL AND NOT p.is_deleted AND p.manages_stock
               AND (p.organization_id = v_a.organization_id
                    OR EXISTS (SELECT 1 FROM public.product_organizations po WHERE po.product_id = p.id AND po.organization_id = v_a.organization_id))
               AND (v_q IS NULL OR p.name ILIKE '%' || v_q || '%' OR p.sku ILIKE '%' || v_q || '%')
             ORDER BY p.name, p.id LIMIT v_lim) x), '[]'::jsonb);
END;
$function$;

-- Lista dos pedidos de reposição (todas as arrecadações do âmbito de p_org): para o painel «Pedidos de material».
-- p_filtros: estado ('abertos' por omissão | 'pedido' | 'em_curso' | 'satisfeito' | 'anulado' | 'todos'), edificio_id.
CREATE FUNCTION public.bmg_ler_reposicoes(p_org uuid, p_filtros jsonb DEFAULT '{}'::jsonb, p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_estado text := coalesce(nullif(f ->> 'estado', ''), 'abertos');
  v_ed uuid := nullif(f ->> 'edificio_id', '')::uuid;
  v_amb uuid[]; v_total integer; v_itens jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN jsonb_build_object('total', 0, 'itens', '[]'::jsonb); END IF;
  IF v_estado NOT IN ('abertos', 'pedido', 'em_curso', 'satisfeito', 'anulado', 'todos') THEN
    RAISE EXCEPTION 'BMG005: filtro de estado inválido.' USING ERRCODE = '22023';
  END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver')));
  IF cardinality(v_amb) = 0 THEN RETURN jsonb_build_object('total', 0, 'limite', v_lim, 'offset', v_off, 'itens', '[]'::jsonb); END IF;
  WITH base AS (
    SELECT r.* FROM public.bmg_reposicoes r JOIN public.bmg_edificios e ON e.id = r.edificio_id
     WHERE (r.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb))
       AND (v_ed IS NULL OR r.edificio_id = v_ed)
       AND (CASE v_estado WHEN 'abertos' THEN r.estado IN ('pedido', 'em_curso') WHEN 'todos' THEN true ELSE r.estado = v_estado END)
  )
  SELECT (SELECT count(*) FROM base),
         (SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'id', b.id, 'estado', b.estado, 'edificio_id', b.edificio_id, 'edificio_nome', e.nome,
                   'organization_id', b.organization_id, 'empresa', public.bmg_nome_curto(b.organization_id),
                   'arrecadacao_id', b.arrecadacao_id, 'warehouse_id', b.warehouse_id, 'armazem_nome', w.name,
                   'product_id', b.product_id, 'produto_nome', p.name, 'sku', p.sku, 'quantidade', b.quantidade,
                   'stock_atual', s.quantity, 'minimo', s.minimum_quantity,
                   'pedido_em', b.pedido_em, 'pedido_por_nome', b.pedido_por_nome, 'nota', b.nota,
                   'purchase_order_id', b.purchase_order_id,
                   'po_numero', (SELECT po.order_number FROM public.purchase_orders po WHERE po.id = b.purchase_order_id),
                   'tratado_em', b.tratado_em, 'tratado_por_nome', b.tratado_por_nome,
                   'pode_tratar', b.estado IN ('pedido', 'em_curso') AND public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], b.organization_id, e.organization_id))
                   ORDER BY (b.estado IN ('pedido', 'em_curso')) DESC, b.pedido_em DESC, b.id), '[]'::jsonb)
            FROM (SELECT * FROM base ORDER BY (estado IN ('pedido', 'em_curso')) DESC, pedido_em DESC, id LIMIT v_lim OFFSET v_off) b
            JOIN public.bmg_edificios e ON e.id = b.edificio_id
            JOIN public.warehouses w ON w.id = b.warehouse_id
            JOIN public.products p ON p.id = b.product_id
            LEFT JOIN public.stocks s ON s.warehouse_id = b.warehouse_id AND s.product_id = b.product_id AND s.deleted_at IS NULL)
    INTO v_total, v_itens;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'itens', v_itens);
END;
$function$;

-- ==============================================================================
-- 6. Privilégios das funções: tudo fechado; só as RPC abrem a authenticated
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_f4_exigir', 'bmg_f4_pode', 'bmg_pessoa_nome', 'bmg_pessoa_da_sessao',
              'bmg_guardar_tarefa_limpeza', 'bmg_apagar_tarefa_limpeza', 'bmg_limpeza_feita', 'bmg_anular_limpeza',
              'bmg_criar_arrecadacao', 'bmg_guardar_consumivel', 'bmg_registar_consumo', 'bmg_pedir_reposicao',
              'bmg_tratar_reposicao', 'bmg_ler_limpeza', 'bmg_ler_consumiveis', 'bmg_produtos_arrecadacao', 'bmg_ler_reposicoes') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname NOT IN ('bmg_f4_exigir', 'bmg_f4_pode', 'bmg_pessoa_nome', 'bmg_pessoa_da_sessao') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

COMMIT;
