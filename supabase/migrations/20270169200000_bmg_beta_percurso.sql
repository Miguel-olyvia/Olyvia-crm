-- ==============================================================================
-- BMG Services Beta: o percurso simples, da lead ao início do serviço (22/12/2026)
-- ==============================================================================
-- Lead › Chamada › Orçamento › Proposta no portal › Aceite gera o contrato › Assinatura gera a fatura › Pagamento › Em serviço.
--
--  1. bmg_beta_negocios: as chamadas do comercial (chamadas, ultima_chamada_em, ultima_chamada, proximo_contacto).
--  2. bmg_beta_propostas: a proposta enviada ao cliente, com as linhas por serviço e a resposta.
--  3. bmg_beta_contratos: dois estados novos (por_assinar, assinado), a proposta de onde nasceu, o texto que o cliente viu
--     (conteudo) e a assinatura. Um gatilho não deixa escrever isto à mão: só pelas funções do percurso.
--  4. bmg_beta_faturas: o valor a pagar em cada período. A Olyvia PREPARA e não emite: a fatura certificada sai do TOConline.
--  5. bmg_beta_definicoes: como o cliente paga (texto escrito pela BMG Services).
--  6. Funções. Equipa: bmg_beta_proposta_enviar, bmg_beta_proposta_link, bmg_beta_percursos, bmg_beta_fatura_recebida.
--     Cliente com a ligação da proposta, SEM conta: bmg_beta_percurso_ver e bmg_beta_percurso_agir. São as únicas abertas a anon.
--     O código da ligação tem 244 bits de acaso, guarda-se só o resumo (sha256), dura 60 dias e gerar outro anula o anterior.
--  7. Ensaio: corre o percurso inteiro com dados inventados e desfaz tudo. Se algum passo falhar, nada desta migração fica.
--
-- Erros: BMS104 sem permissão · BMS201 proposta inválida ou já respondida · BMS202 contrato do percurso · BMS203 fatura · BMS204 ligação.
-- Não apaga nem altera linhas que já existem.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_contratos') IS NULL OR to_regclass('public.bmg_beta_negocios') IS NULL
     OR to_regclass('public.bmg_beta_clientes') IS NULL
     OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_membro(uuid)') IS NULL
     OR to_regprocedure('public.org_modulo_ativo(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a estrutura da BMG Beta (20270166100000 a 20270168000000).';
  END IF;
  IF to_regclass('public.bmg_beta_propostas') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: a tabela bmg_beta_propostas já existe (esta migração já correu).';
  END IF;
END;
$guardas$;

-- ---------- 1. As chamadas do comercial ----------
ALTER TABLE public.bmg_beta_negocios
  ADD COLUMN chamadas           integer     NOT NULL DEFAULT 0 CHECK (chamadas >= 0),
  ADD COLUMN ultima_chamada_em  timestamptz NULL,
  ADD COLUMN ultima_chamada     text        NULL CHECK (ultima_chamada IS NULL OR ultima_chamada IN ('atendeu', 'nao_atendeu')),
  ADD COLUMN proximo_contacto   date        NULL;

-- ---------- 2. Propostas ----------
-- Uma chave composta no negócio, para a proposta não poder apontar para um negócio de outra empresa.
ALTER TABLE public.bmg_beta_negocios ADD CONSTRAINT bmg_beta_negocios_id_org_key UNIQUE (id, organization_id);

CREATE TABLE public.bmg_beta_propostas (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  negocio_id        uuid NOT NULL,
  cliente_id        uuid NOT NULL,
  titulo            text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  -- [{ "servico": "limpeza", "descricao": "…", "valor": 850 }]: o valor é por mês, sem IVA
  linhas            jsonb NOT NULL CHECK (jsonb_typeof(linhas) = 'array' AND octet_length(linhas::text) <= 40000),
  valor_mes         numeric(12, 2) NOT NULL CHECK (valor_mes > 0),
  iva_taxa          numeric(5, 2) NOT NULL DEFAULT 23 CHECK (iva_taxa IN (0, 6, 23)),
  periodicidade     text NOT NULL CHECK (periodicidade IN ('Mensal', 'Trimestral', 'Semestral', 'Anual')),
  meses             integer NOT NULL CHECK (meses IN (1, 3, 6, 12)),
  duracao_meses     integer NOT NULL CHECK (duracao_meses BETWEEN 1 AND 60),
  data_inicio       date NOT NULL,
  validade          date NOT NULL,
  mensagem          text NULL CHECK (mensagem IS NULL OR length(mensagem) <= 2000),
  condicoes         text NOT NULL CHECK (length(btrim(condicoes)) BETWEEN 1 AND 20000),
  estado            text NOT NULL DEFAULT 'enviada' CHECK (estado IN ('enviada', 'aceite', 'recusada', 'substituida')),
  respondida_em     timestamptz NULL,
  respondida_nome   text NULL CHECK (respondida_nome IS NULL OR length(respondida_nome) <= 200),
  respondida_por    uuid NULL,
  motivo_recusa     text NULL CHECK (motivo_recusa IS NULL OR length(motivo_recusa) <= 1000),
  -- respondeu a equipa, a ver o portal como o cliente
  pre_visualizacao  boolean NOT NULL DEFAULT false,
  codigo_resumo     text NULL,
  codigo_ate        timestamptz NULL,
  -- quem da equipa criou a ligação do cliente, e quando
  codigo_criado_por uuid NULL,
  codigo_criado_em  timestamptz NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NULL DEFAULT auth.uid(),
  CONSTRAINT bmg_beta_propostas_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_beta_propostas_negocio_fkey FOREIGN KEY (negocio_id, organization_id)
    REFERENCES public.bmg_beta_negocios (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_propostas_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_propostas_negocio_idx ON public.bmg_beta_propostas (negocio_id, created_at DESC);
CREATE INDEX bmg_beta_propostas_cliente_idx ON public.bmg_beta_propostas (cliente_id, created_at DESC);
CREATE INDEX bmg_beta_propostas_org_idx ON public.bmg_beta_propostas (organization_id);
CREATE UNIQUE INDEX bmg_beta_propostas_codigo_key ON public.bmg_beta_propostas (codigo_resumo) WHERE codigo_resumo IS NOT NULL;
-- uma só proposta em aberto (ou aceite) por negócio
CREATE UNIQUE INDEX bmg_beta_propostas_viva_key ON public.bmg_beta_propostas (negocio_id) WHERE estado IN ('enviada', 'aceite');

-- ---------- 3. O contrato que nasce da proposta ----------
DO $estado$
DECLARE
  v_nome text;
BEGIN
  SELECT c.conname INTO STRICT v_nome FROM pg_constraint c
   WHERE c.conrelid = 'public.bmg_beta_contratos'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%suspenso%';
  EXECUTE format('ALTER TABLE public.bmg_beta_contratos DROP CONSTRAINT %I', v_nome);
END;
$estado$;
ALTER TABLE public.bmg_beta_contratos
  ADD CONSTRAINT bmg_beta_contratos_estado_check CHECK (estado IN ('rascunho', 'por_assinar', 'assinado', 'ativo', 'suspenso', 'terminado')),
  ADD COLUMN proposta_id                 uuid NULL,
  ADD COLUMN conteudo                    jsonb NULL,
  ADD COLUMN assinado_em                 timestamptz NULL,
  ADD COLUMN assinado_nome               text NULL CHECK (assinado_nome IS NULL OR length(assinado_nome) <= 200),
  ADD COLUMN assinado_por                uuid NULL,
  ADD COLUMN assinado_resumo             text NULL,
  ADD COLUMN assinado_pre_visualizacao   boolean NOT NULL DEFAULT false,
  -- quem criou a ligação com que se assinou, e quando: a assinatura sem conta fica com esse rasto
  ADD COLUMN assinado_codigo_por         uuid NULL,
  ADD COLUMN assinado_codigo_em          timestamptz NULL,
  ADD CONSTRAINT bmg_beta_contratos_proposta_fkey FOREIGN KEY (proposta_id, organization_id)
    REFERENCES public.bmg_beta_propostas (id, organization_id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX bmg_beta_contratos_proposta_key ON public.bmg_beta_contratos (proposta_id) WHERE proposta_id IS NOT NULL;
COMMENT ON COLUMN public.bmg_beta_contratos.conteudo IS 'O que o cliente leu e assinou, tal como estava. Não muda depois.';
COMMENT ON COLUMN public.bmg_beta_contratos.assinado_resumo IS 'sha256 do conteudo no momento da assinatura.';

-- Fora das funções do percurso (que ligam bmg_beta.fluxo só na sua transação) não se escreve a assinatura nem se salta um passo.
CREATE FUNCTION public.bmg_beta_trg_contrato_percurso()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF coalesce(current_setting('bmg_beta.fluxo', true), '') = 'sim' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado IN ('por_assinar', 'assinado') THEN
      RAISE EXCEPTION 'BMS202: este estado só vem da resposta do cliente à proposta.' USING ERRCODE = '23514';
    END IF;
    NEW.proposta_id := NULL; NEW.conteudo := NULL; NEW.assinado_em := NULL; NEW.assinado_nome := NULL;
    NEW.assinado_por := NULL; NEW.assinado_resumo := NULL; NEW.assinado_pre_visualizacao := false;
    NEW.assinado_codigo_por := NULL; NEW.assinado_codigo_em := NULL;
    RETURN NEW;
  END IF;
  NEW.proposta_id := OLD.proposta_id; NEW.conteudo := OLD.conteudo; NEW.assinado_em := OLD.assinado_em;
  NEW.assinado_nome := OLD.assinado_nome; NEW.assinado_por := OLD.assinado_por; NEW.assinado_resumo := OLD.assinado_resumo;
  NEW.assinado_pre_visualizacao := OLD.assinado_pre_visualizacao;
  NEW.assinado_codigo_por := OLD.assinado_codigo_por; NEW.assinado_codigo_em := OLD.assinado_codigo_em;
  IF NEW.estado IS DISTINCT FROM OLD.estado
     AND (NEW.estado IN ('por_assinar', 'assinado') OR (OLD.estado IN ('por_assinar', 'assinado') AND NEW.estado <> 'terminado')) THEN
    RAISE EXCEPTION 'BMS202: este contrato segue com a assinatura e o pagamento do cliente. Só se pode terminar.' USING ERRCODE = '23514';
  END IF;
  IF OLD.proposta_id IS NOT NULL AND OLD.estado = 'terminado' AND NEW.estado <> 'terminado'
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_faturas x WHERE x.contrato_id = OLD.id AND x.estado = 'paga') THEN
    RAISE EXCEPTION 'BMS202: um contrato terminado antes do pagamento não se reativa. Envia uma proposta nova.' USING ERRCODE = '23514';
  END IF;
  IF OLD.estado IN ('por_assinar', 'assinado')
     AND (NEW.cliente_id, NEW.negocio_id, NEW.titulo, NEW.data_inicio, NEW.data_fim, NEW.tem_avenca, NEW.valor_avenca, NEW.periodicidade_pagamento, NEW.deleted_at)
         IS DISTINCT FROM
         (OLD.cliente_id, OLD.negocio_id, OLD.titulo, OLD.data_inicio, OLD.data_fim, OLD.tem_avenca, OLD.valor_avenca, OLD.periodicidade_pagamento, OLD.deleted_at) THEN
    RAISE EXCEPTION 'BMS202: o cliente está a tratar deste contrato: não se muda a meio.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_contratos_percurso BEFORE INSERT OR UPDATE ON public.bmg_beta_contratos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_contrato_percurso();

-- ---------- 4. Faturas (preparadas, não emitidas) ----------
CREATE TABLE public.bmg_beta_faturas (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id           uuid NOT NULL,
  contrato_id          uuid NOT NULL,
  descricao            text NOT NULL CHECK (length(btrim(descricao)) BETWEEN 1 AND 300),
  periodo_inicio       date NOT NULL,
  periodo_fim          date NOT NULL,
  valor                numeric(12, 2) NOT NULL CHECK (valor > 0),
  iva_taxa             numeric(5, 2) NOT NULL CHECK (iva_taxa IN (0, 6, 23)),
  total                numeric(12, 2) GENERATED ALWAYS AS (round(valor * (1 + iva_taxa / 100), 2)) STORED,
  vencimento           date NOT NULL,
  estado               text NOT NULL DEFAULT 'preparada' CHECK (estado IN ('preparada', 'paga', 'anulada')),
  -- o cliente disse que já pagou: a BMG Services confirma quando o dinheiro entra
  pagamento_avisado_em timestamptz NULL,
  paga_em              timestamptz NULL,
  confirmada_por       uuid NULL,
  -- o número da fatura certificada (TOConline), quando houver
  documento            text NULL CHECK (documento IS NULL OR length(documento) <= 80),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_faturas_datas CHECK (periodo_fim >= periodo_inicio),
  CONSTRAINT bmg_beta_faturas_contrato_fkey FOREIGN KEY (contrato_id, organization_id)
    REFERENCES public.bmg_beta_contratos (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_faturas_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX bmg_beta_faturas_periodo_key ON public.bmg_beta_faturas (contrato_id, periodo_inicio) WHERE estado <> 'anulada';
CREATE INDEX bmg_beta_faturas_cliente_idx ON public.bmg_beta_faturas (cliente_id, created_at DESC);
CREATE INDEX bmg_beta_faturas_org_idx ON public.bmg_beta_faturas (organization_id);
COMMENT ON TABLE public.bmg_beta_faturas IS 'BMG Beta: valores a pagar, preparados pela Olyvia. NÃO são documentos fiscais: a fatura certificada emite-se no TOConline.';

-- ---------- 5. Como o cliente paga ----------
CREATE TABLE public.bmg_beta_definicoes (
  organization_id   uuid PRIMARY KEY REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  como_pagar        text NULL CHECK (como_pagar IS NULL OR length(como_pagar) <= 1000),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid NULL
);
-- quem mudou as instruções de pagamento por último: escreve-o a base, não quem grava
CREATE FUNCTION public.bmg_beta_trg_definicoes_autor()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_definicoes_autor() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_definicoes_autor BEFORE INSERT OR UPDATE ON public.bmg_beta_definicoes FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_definicoes_autor();

CREATE TRIGGER bmg_beta_propostas_updated_at  BEFORE UPDATE ON public.bmg_beta_propostas  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_faturas_updated_at    BEFORE UPDATE ON public.bmg_beta_faturas    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_definicoes_updated_at BEFORE UPDATE ON public.bmg_beta_definicoes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Terminar um contrato antes do pagamento: anula o valor a pagar e o negócio volta ao orçamento, para se poder enviar outra proposta.
CREATE FUNCTION public.bmg_beta_trg_contrato_desistiu()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  UPDATE public.bmg_beta_faturas SET estado = 'anulada' WHERE contrato_id = NEW.id AND estado = 'preparada';
  UPDATE public.bmg_beta_propostas SET estado = 'substituida' WHERE id = NEW.proposta_id;
  UPDATE public.bmg_beta_negocios SET fase = 'orcamento' WHERE id = NEW.negocio_id AND fase = 'contrato';
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_contrato_desistiu() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_contratos_desistiu AFTER UPDATE OF estado ON public.bmg_beta_contratos
  FOR EACH ROW WHEN (OLD.estado IN ('por_assinar', 'assinado') AND NEW.estado = 'terminado' AND NEW.proposta_id IS NOT NULL)
  EXECUTE FUNCTION public.bmg_beta_trg_contrato_desistiu();

ALTER TABLE public.bmg_beta_propostas  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_faturas    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_definicoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_propostas, public.bmg_beta_faturas, public.bmg_beta_definicoes FROM anon, PUBLIC, authenticated;
GRANT ALL ON public.bmg_beta_propostas, public.bmg_beta_faturas, public.bmg_beta_definicoes TO service_role;
-- Propostas e faturas: só leitura. Escrevem-se pelas funções.
GRANT SELECT ON public.bmg_beta_propostas, public.bmg_beta_faturas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_definicoes TO authenticated;

CREATE POLICY bmg_beta_propostas_ler ON public.bmg_beta_propostas FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bmg_beta_faturas_ler ON public.bmg_beta_faturas FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bmg_beta_definicoes_ler ON public.bmg_beta_definicoes FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bmg_beta_definicoes_criar ON public.bmg_beta_definicoes FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_definicoes_editar ON public.bmg_beta_definicoes FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ==============================================================================
-- 6. Funções
-- ==============================================================================

-- 6.1 O que o cliente vê de uma proposta, com o contrato e o pagamento dela. Só colunas que são para o cliente.
CREATE FUNCTION public.bmg_beta_percurso_interno(p_proposta uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'id', p.id, 'negocio_id', p.negocio_id, 'empresa', o.name,
    'cliente', jsonb_build_object('nome', c.nome, 'contacto', c.contacto_nome),
    'proposta', jsonb_build_object(
      'titulo', p.titulo, 'linhas', p.linhas, 'valor_mes', p.valor_mes, 'iva_taxa', p.iva_taxa, 'periodicidade', p.periodicidade,
      'meses', p.meses, 'duracao_meses', p.duracao_meses, 'data_inicio', p.data_inicio, 'validade', p.validade,
      'mensagem', p.mensagem, 'condicoes', p.condicoes, 'estado', p.estado, 'enviada_em', p.created_at,
      'respondida_em', p.respondida_em, 'respondida_nome', p.respondida_nome, 'motivo_recusa', p.motivo_recusa,
      'pre_visualizacao', p.pre_visualizacao,
      'fora_de_prazo', p.estado = 'enviada' AND p.validade < (now() AT TIME ZONE 'Europe/Lisbon')::date),
    'contrato', (SELECT jsonb_build_object('id', k.id, 'estado', k.estado, 'conteudo', k.conteudo, 'data_inicio', k.data_inicio,
                        'data_fim', k.data_fim, 'assinado_em', k.assinado_em, 'assinado_nome', k.assinado_nome,
                        'pre_visualizacao', k.assinado_pre_visualizacao)
                   FROM public.bmg_beta_contratos k WHERE k.proposta_id = p.id AND k.deleted_at IS NULL),
    'fatura', (SELECT jsonb_build_object('id', f.id, 'descricao', f.descricao, 'periodo_inicio', f.periodo_inicio, 'periodo_fim', f.periodo_fim,
                      'valor', f.valor, 'iva_taxa', f.iva_taxa, 'total', f.total, 'vencimento', f.vencimento, 'estado', f.estado,
                      'pagamento_avisado_em', f.pagamento_avisado_em, 'paga_em', f.paga_em, 'documento', f.documento)
                 FROM public.bmg_beta_faturas f JOIN public.bmg_beta_contratos k ON k.id = f.contrato_id
                WHERE k.proposta_id = p.id AND f.estado <> 'anulada' ORDER BY f.periodo_inicio LIMIT 1),
    'como_pagar', (SELECT d.como_pagar FROM public.bmg_beta_definicoes d WHERE d.organization_id = p.organization_id))
    FROM public.bmg_beta_propostas p
    JOIN public.bmg_beta_clientes c ON c.id = p.cliente_id
    JOIN public.anew_organizations o ON o.id = p.organization_id
   WHERE p.id = p_proposta
$function$;

-- 6.2 A equipa envia a proposta. Sem cliente, cria-o com os contactos do negócio. A anterior fica «substituída» e passa-lhe a ligação.
CREATE FUNCTION public.bmg_beta_proposta_enviar(p_negocio uuid, p_cliente uuid, p_cliente_nome text, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  n           public.bmg_beta_negocios%ROWTYPE;
  v_hoje      date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_cliente   uuid;
  v_linhas    jsonb := '[]'::jsonb;
  v_servicos  text[] := '{}';
  v_total     numeric(12, 2) := 0;
  v_valor     numeric;
  v_per       text := coalesce(p_dados ->> 'periodicidade', 'Mensal');
  v_meses     integer;
  v_inicio    date;
  v_resumo    text;
  v_cod_por   uuid;
  v_cod_em    timestamptz;
  v_validade  date;
  v_id        uuid;
  l           jsonb;
BEGIN
  SELECT * INTO n FROM public.bmg_beta_negocios WHERE id = p_negocio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(n.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services envia propostas.' USING ERRCODE = '42501';
  END IF;
  IF n.fase = 'perdido' THEN
    RAISE EXCEPTION 'BMS201: este negócio está perdido. Reabre-o primeiro.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_propostas p WHERE p.negocio_id = n.id AND p.estado = 'aceite') THEN
    RAISE EXCEPTION 'BMS201: o cliente já aceitou uma proposta deste negócio.' USING ERRCODE = '23514';
  END IF;

  IF p_dados IS NULL OR jsonb_typeof(p_dados -> 'linhas') IS DISTINCT FROM 'array' OR jsonb_array_length(p_dados -> 'linhas') NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'BMS201: a proposta precisa de pelo menos um serviço.' USING ERRCODE = '23514';
  END IF;
  FOR l IN SELECT x FROM jsonb_array_elements(p_dados -> 'linhas') AS x LOOP
    IF coalesce(l ->> 'servico', '') NOT IN ('limpeza', 'manutencao', 'concierge') OR jsonb_typeof(l -> 'valor') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'BMS201: cada linha precisa do serviço e do valor por mês.' USING ERRCODE = '23514';
    END IF;
    v_valor := round((l ->> 'valor')::numeric, 2);
    IF v_valor <= 0 OR v_valor > 1000000 THEN
      RAISE EXCEPTION 'BMS201: o valor por mês de cada serviço tem de ser maior do que zero.' USING ERRCODE = '23514';
    END IF;
    v_total := v_total + v_valor;
    v_servicos := array_append(v_servicos, l ->> 'servico');
    v_linhas := v_linhas || jsonb_build_object('servico', l ->> 'servico', 'descricao', left(btrim(coalesce(l ->> 'descricao', '')), 500), 'valor', v_valor);
  END LOOP;
  v_meses := CASE v_per WHEN 'Mensal' THEN 1 WHEN 'Trimestral' THEN 3 WHEN 'Semestral' THEN 6 WHEN 'Anual' THEN 12 END;
  IF v_meses IS NULL THEN
    RAISE EXCEPTION 'BMS201: escolhe de quanto em quanto tempo se paga.' USING ERRCODE = '23514';
  END IF;
  v_inicio := coalesce((p_dados ->> 'data_inicio')::date, v_hoje + 15);
  IF v_inicio < v_hoje THEN
    RAISE EXCEPTION 'BMS201: a data de início já passou.' USING ERRCODE = '23514';
  END IF;

  v_cliente := coalesce(n.cliente_id, p_cliente);
  IF v_cliente IS NULL THEN
    INSERT INTO public.bmg_beta_clientes (organization_id, nome, contacto_nome, contacto_email, contacto_telefone)
    VALUES (n.organization_id, left(btrim(coalesce(nullif(btrim(p_cliente_nome), ''), n.titulo)), 200), n.contacto_nome, n.contacto_email, n.contacto_telefone)
    RETURNING id INTO v_cliente;
  ELSIF NOT EXISTS (SELECT 1 FROM public.bmg_beta_clientes c WHERE c.id = v_cliente AND c.organization_id = n.organization_id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMS201: esse cliente não é desta empresa.' USING ERRCODE = '23514';
  END IF;

  -- a ligação que o cliente já tem passa a abrir a proposta nova (só se o cliente for o mesmo)
  SELECT p.codigo_resumo, p.codigo_criado_por, p.codigo_criado_em INTO v_resumo, v_cod_por, v_cod_em FROM public.bmg_beta_propostas p
   WHERE p.negocio_id = n.id AND p.cliente_id = v_cliente AND p.codigo_resumo IS NOT NULL AND p.codigo_ate > now() ORDER BY p.created_at DESC LIMIT 1;
  v_validade := v_hoje + least(greatest(coalesce((p_dados ->> 'validade_dias')::integer, 30), 1), 180);
  UPDATE public.bmg_beta_propostas SET codigo_resumo = NULL, codigo_ate = NULL,
         estado = CASE WHEN estado = 'enviada' THEN 'substituida' ELSE estado END
   WHERE negocio_id = n.id AND (codigo_resumo IS NOT NULL OR estado = 'enviada');

  INSERT INTO public.bmg_beta_propostas (organization_id, negocio_id, cliente_id, titulo, linhas, valor_mes, iva_taxa, periodicidade, meses,
         duracao_meses, data_inicio, validade, mensagem, condicoes, codigo_resumo, codigo_ate, codigo_criado_por, codigo_criado_em)
  VALUES (n.organization_id, n.id, v_cliente, n.titulo, v_linhas, v_total, coalesce((p_dados ->> 'iva_taxa')::numeric, 23), v_per, v_meses,
         coalesce((p_dados ->> 'duracao_meses')::integer, 12), v_inicio, v_validade,
         nullif(btrim(p_dados ->> 'mensagem'), ''), coalesce(p_dados ->> 'condicoes', ''), v_resumo,
         CASE WHEN v_resumo IS NOT NULL THEN v_validade + interval '60 days' END, v_cod_por, v_cod_em)
  RETURNING id INTO v_id;

  UPDATE public.bmg_beta_negocios SET fase = 'proposta', cliente_id = v_cliente, valor_mensal = v_total,
         servicos = ARRAY(SELECT DISTINCT s FROM unnest(v_servicos) AS s ORDER BY s)
   WHERE id = n.id;
  RETURN v_id;
END;
$function$;

-- 6.3 A ligação para o cliente. O código só se vê aqui, uma vez; gerar outro anula o anterior.
CREATE FUNCTION public.bmg_beta_proposta_link(p_proposta uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org     uuid;
  v_codigo  text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  SELECT p.organization_id INTO v_org FROM public.bmg_beta_propostas p WHERE p.id = p_proposta AND p.estado <> 'substituida' FOR UPDATE;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services cria a ligação do cliente.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.bmg_beta_propostas SET codigo_resumo = encode(sha256(convert_to(v_codigo, 'UTF8')), 'hex'), codigo_ate = greatest(now(), validade::timestamptz) + interval '60 days',
         codigo_criado_por = auth.uid(), codigo_criado_em = now()
   WHERE id = p_proposta;
  RETURN v_codigo;
END;
$function$;

CREATE FUNCTION public.bmg_beta_proposta_do_codigo(p_codigo text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p.id FROM public.bmg_beta_propostas p
    JOIN public.bmg_beta_negocios n ON n.id = p.negocio_id
   WHERE p_codigo ~ '^[0-9a-f]{64}$' AND p.codigo_resumo = encode(sha256(convert_to(p_codigo, 'UTF8')), 'hex')
     AND p.codigo_ate > now() AND n.deleted_at IS NULL
$function$;

-- 6.4 O cliente, com a ligação e sem conta, vê o seu percurso.
CREATE FUNCTION public.bmg_beta_percurso_ver(p_codigo text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_id uuid := public.bmg_beta_proposta_do_codigo(p_codigo);
BEGIN
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'BMS204: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_percurso_interno(v_id);
END;
$function$;

-- 6.5 A equipa vê os percursos de um cliente (o portal em pré-visualização e a ficha), o mais recente primeiro.
CREATE FUNCTION public.bmg_beta_percursos(p_cliente uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT c.organization_id INTO v_org FROM public.bmg_beta_clientes c WHERE c.id = p_cliente;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver as propostas deste cliente.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(public.bmg_beta_percurso_interno(p.id) ORDER BY p.created_at DESC)
                     FROM public.bmg_beta_propostas p WHERE p.cliente_id = p_cliente AND p.estado <> 'substituida'), '[]'::jsonb);
END;
$function$;

-- 6.6 O que o cliente faz: aceitar, recusar, assinar, avisar que pagou. Com o código (o cliente) ou com a proposta (a equipa, no portal).
CREATE FUNCTION public.bmg_beta_percurso_agir(p_acao text, p_codigo text DEFAULT NULL, p_proposta uuid DEFAULT NULL, p_nome text DEFAULT NULL, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p         public.bmg_beta_propostas%ROWTYPE;
  n         public.bmg_beta_negocios%ROWTYPE;
  k         public.bmg_beta_contratos%ROWTYPE;
  v_id      uuid;
  v_equipa  boolean;
  v_nome    text := left(btrim(coalesce(p_nome, '')), 200);
  v_hoje    date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_inicio  date;
  v_valor   numeric(12, 2);
BEGIN
  v_id := CASE WHEN p_codigo IS NOT NULL THEN public.bmg_beta_proposta_do_codigo(p_codigo) ELSE p_proposta END;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'BMS204: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  -- a ligação passa a abrir a proposta corrigida: quem tem a página aberta na antiga não responde à nova sem a ver
  IF p_codigo IS NOT NULL AND p_proposta IS DISTINCT FROM v_id THEN
    RAISE EXCEPTION 'BMS201: esta proposta foi atualizada. Veja a nova antes de responder.' USING ERRCODE = '23514';
  END IF;
  -- a mesma ordem de bloqueio do envio (negócio e depois proposta), para um envio e uma resposta ao mesmo tempo não se prenderem
  SELECT x.* INTO n FROM public.bmg_beta_negocios x WHERE x.id = (SELECT q.negocio_id FROM public.bmg_beta_propostas q WHERE q.id = v_id) FOR UPDATE;
  SELECT q.* INTO p FROM public.bmg_beta_propostas q WHERE q.id = v_id FOR UPDATE;
  IF p.id IS NULL OR (p_codigo IS NULL AND NOT public.bmg_beta_pode_editar(p.organization_id)) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para responder a esta proposta.' USING ERRCODE = '42501';
  END IF;
  -- com a ligação também se confirma se é alguém da equipa: a resposta fica marcada
  v_equipa := p_codigo IS NULL OR public.bmg_beta_membro(p.organization_id);
  IF n.deleted_at IS NOT NULL OR n.fase = 'perdido' THEN
    RAISE EXCEPTION 'BMS201: esta proposta já não está disponível. Fale com a BMG Services.' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('bmg_beta.fluxo', 'sim', true);

  IF p_acao IN ('aceitar', 'recusar') THEN
    IF p.estado <> 'enviada' THEN
      RAISE EXCEPTION 'BMS201: esta proposta já foi respondida.' USING ERRCODE = '23514';
    END IF;
    IF p_acao = 'recusar' THEN
      UPDATE public.bmg_beta_propostas SET estado = 'recusada', respondida_em = now(), respondida_nome = nullif(v_nome, ''), respondida_por = auth.uid(),
             motivo_recusa = left(nullif(btrim(coalesce(p_motivo, '')), ''), 1000), pre_visualizacao = v_equipa WHERE id = p.id;
      UPDATE public.bmg_beta_negocios SET fase = 'orcamento' WHERE id = n.id;
    ELSE
      IF p.validade < v_hoje THEN
        RAISE EXCEPTION 'BMS201: o prazo desta proposta terminou. Peça uma nova à BMG Services.' USING ERRCODE = '23514';
      END IF;
      v_inicio := greatest(p.data_inicio, v_hoje);
      v_valor := p.valor_mes * p.meses;
      UPDATE public.bmg_beta_propostas SET estado = 'aceite', respondida_em = now(), respondida_nome = nullif(v_nome, ''), respondida_por = auth.uid(),
             pre_visualizacao = v_equipa WHERE id = p.id;
      INSERT INTO public.bmg_beta_contratos (organization_id, cliente_id, negocio_id, proposta_id, titulo, estado, data_inicio, data_fim, tem_avenca,
             valor_avenca, periodicidade_pagamento, conteudo)
      SELECT p.organization_id, p.cliente_id, p.negocio_id, p.id, p.titulo, 'por_assinar', v_inicio,
             (v_inicio + make_interval(months => p.duracao_meses) - interval '1 day')::date, true, v_valor, p.periodicidade,
             jsonb_build_object('empresa', o.name, 'cliente', jsonb_build_object('nome', c.nome, 'nif', c.nif, 'morada', c.morada_faturacao),
               'titulo', p.titulo, 'linhas', p.linhas, 'valor_mes', p.valor_mes, 'valor_periodo', v_valor, 'iva_taxa', p.iva_taxa,
               'periodicidade', p.periodicidade, 'duracao_meses', p.duracao_meses, 'data_inicio', v_inicio, 'condicoes', p.condicoes)
        FROM public.bmg_beta_clientes c, public.anew_organizations o WHERE c.id = p.cliente_id AND o.id = p.organization_id;
      UPDATE public.bmg_beta_negocios SET fase = 'contrato' WHERE id = n.id;
    END IF;

  ELSIF p_acao = 'assinar' THEN
    SELECT * INTO k FROM public.bmg_beta_contratos WHERE proposta_id = p.id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND OR k.estado <> 'por_assinar' THEN
      RAISE EXCEPTION 'BMS202: este contrato não está à espera de assinatura.' USING ERRCODE = '23514';
    END IF;
    IF length(v_nome) < 3 THEN
      RAISE EXCEPTION 'BMS202: escreva o seu nome completo para assinar.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_contratos SET estado = 'assinado', assinado_em = now(), assinado_nome = v_nome, assinado_por = auth.uid(),
           assinado_pre_visualizacao = v_equipa, assinado_codigo_por = CASE WHEN p_codigo IS NOT NULL THEN p.codigo_criado_por END,
           assinado_codigo_em = CASE WHEN p_codigo IS NOT NULL THEN p.codigo_criado_em END, assinado_resumo = encode(sha256(convert_to(k.conteudo::text, 'UTF8')), 'hex') WHERE id = k.id;
    INSERT INTO public.bmg_beta_faturas (organization_id, cliente_id, contrato_id, descricao, periodo_inicio, periodo_fim, valor, iva_taxa, vencimento)
    VALUES (k.organization_id, k.cliente_id, k.id, left(k.titulo || ': primeiro pagamento', 300), k.data_inicio,
            (k.data_inicio + make_interval(months => p.meses) - interval '1 day')::date, k.valor_avenca, p.iva_taxa, v_hoje + 8);

  ELSIF p_acao = 'avisar_pagamento' THEN
    UPDATE public.bmg_beta_faturas f SET pagamento_avisado_em = now() FROM public.bmg_beta_contratos c
     WHERE c.proposta_id = p.id AND c.estado = 'assinado' AND f.contrato_id = c.id AND f.estado = 'preparada' AND f.pagamento_avisado_em IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'BMS203: não há nenhum pagamento por avisar.' USING ERRCODE = '23514';
    END IF;

  ELSE
    RAISE EXCEPTION 'BMS201: ação desconhecida.' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('bmg_beta.fluxo', '', true);
  RETURN public.bmg_beta_percurso_interno(p.id);
END;
$function$;

-- 6.7 A BMG Services confirma que o dinheiro entrou: o contrato fica ativo e o serviço começa. Devolve o cliente.
CREATE FUNCTION public.bmg_beta_fatura_recebida(p_fatura uuid, p_documento text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f         public.bmg_beta_faturas%ROWTYPE;
  k         public.bmg_beta_contratos%ROWTYPE;
  v_inicio  date;
BEGIN
  -- a mesma ordem de bloqueio das respostas do cliente: primeiro o negócio
  PERFORM 1 FROM public.bmg_beta_negocios z WHERE z.id = (
    SELECT y.negocio_id FROM public.bmg_beta_faturas x JOIN public.bmg_beta_contratos y ON y.id = x.contrato_id WHERE x.id = p_fatura) FOR UPDATE;
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(f.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services confirma pagamentos.' USING ERRCODE = '42501';
  END IF;
  IF f.estado <> 'preparada' THEN
    RAISE EXCEPTION 'BMS203: este pagamento já está tratado.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = f.contrato_id FOR UPDATE;
  IF k.deleted_at IS NOT NULL OR k.estado = 'terminado' THEN
    RAISE EXCEPTION 'BMS203: o contrato deste pagamento terminou.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_faturas SET estado = 'paga', paga_em = now(), confirmada_por = auth.uid(), documento = left(nullif(btrim(coalesce(p_documento, '')), ''), 80)
   WHERE id = f.id;
  IF k.estado = 'assinado' THEN
    PERFORM set_config('bmg_beta.fluxo', 'sim', true);
    v_inicio := greatest(k.data_inicio, (now() AT TIME ZONE 'Europe/Lisbon')::date);
    UPDATE public.bmg_beta_contratos SET estado = 'ativo', data_inicio = v_inicio, data_fim = k.data_fim + (v_inicio - k.data_inicio) WHERE id = k.id;
    UPDATE public.bmg_beta_faturas SET periodo_inicio = v_inicio, periodo_fim = f.periodo_fim + (v_inicio - k.data_inicio) WHERE id = f.id;
    PERFORM set_config('bmg_beta.fluxo', '', true);
    UPDATE public.bmg_beta_clientes SET tem_avenca = true WHERE id = k.cliente_id AND NOT tem_avenca;
    UPDATE public.bmg_beta_negocios SET fase = 'em_servico' WHERE id = k.negocio_id AND fase IN ('contrato', 'levantamento');
  END IF;
  RETURN k.cliente_id;
END;
$function$;

-- ---------- Permissões das funções ----------
REVOKE ALL ON FUNCTION public.bmg_beta_trg_contrato_percurso() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_percurso_interno(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_proposta_do_codigo(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_proposta_enviar(uuid, uuid, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_proposta_link(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_percursos(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_fatura_recebida(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_percurso_ver(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bmg_beta_percurso_agir(text, text, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bmg_beta_proposta_enviar(uuid, uuid, text, jsonb), public.bmg_beta_proposta_link(uuid),
                          public.bmg_beta_percursos(uuid), public.bmg_beta_fatura_recebida(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_percurso_ver(text), public.bmg_beta_percurso_agir(text, text, uuid, text, text) TO anon, authenticated, service_role;

-- ==============================================================================
-- 7. Ensaio do percurso (dados inventados; desfaz-se sempre)
-- ==============================================================================
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_neg uuid; v_prop uuid; v_prop2 uuid; v_cod text; v_cli uuid; r jsonb; v_txt text; v_ok boolean;
  v_dados jsonb := '{"linhas":[{"servico":"limpeza","descricao":"Ensaio","valor":800},{"servico":"manutencao","descricao":"","valor":200.5}],"periodicidade":"Trimestral","condicoes":"Ensaio"}';
BEGIN
  SELECT m.organization_id, u.auth_user_id INTO v_org, v_user
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 1;
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'E0: não há ninguém na BMG Services para o ensaio.';
  END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo) VALUES (v_org, 'ENSAIO DO PERCURSO') RETURNING id INTO v_neg;
    v_prop := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_dados);
    v_cod := public.bmg_beta_proposta_link(v_prop);
    -- uma proposta corrigida herda a ligação
    v_prop2 := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_dados);

    -- daqui para a frente, o cliente: sem sessão
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    r := public.bmg_beta_percurso_ver(v_cod);
    IF (r ->> 'id')::uuid IS DISTINCT FROM v_prop2 OR (r #>> '{proposta,valor_mes}')::numeric <> 1000.5 THEN RAISE EXCEPTION 'E1: % ', r; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('aceitar', v_cod, v_prop, 'Cliente de Ensaio'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E12: aceitou uma proposta que não viu'; END IF;
    r := public.bmg_beta_percurso_agir('aceitar', v_cod, v_prop2, 'Cliente de Ensaio');
    IF r #>> '{contrato,estado}' IS DISTINCT FROM 'por_assinar' OR (r #>> '{proposta,pre_visualizacao}')::boolean THEN RAISE EXCEPTION 'E2: %', r; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('aceitar', v_cod, v_prop2); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E3: aceitou duas vezes'; END IF;
    v_ok := false;
    BEGIN UPDATE public.bmg_beta_contratos SET estado = 'ativo' WHERE proposta_id = v_prop2; EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E4: o contrato saltou a assinatura'; END IF;
    r := public.bmg_beta_percurso_agir('assinar', v_cod, v_prop2, 'Cliente de Ensaio');
    IF r #>> '{contrato,estado}' IS DISTINCT FROM 'assinado' OR (r #>> '{fatura,valor}')::numeric <> 3001.5 OR (r #>> '{fatura,total}')::numeric <> 3691.85 THEN RAISE EXCEPTION 'E5: %', r; END IF;
    r := public.bmg_beta_percurso_agir('avisar_pagamento', v_cod, v_prop2);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_recebida((r #>> '{fatura,id}')::uuid); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E6: o cliente confirmou o próprio pagamento'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('avisar_pagamento', NULL, v_prop2); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E7: agiu sem código nem sessão'; END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_cli := public.bmg_beta_fatura_recebida((r #>> '{fatura,id}')::uuid, 'ENSAIO 1');
    SELECT n.fase || ' ' || k.estado || ' ' || f.estado || ' ' || jsonb_array_length(public.bmg_beta_percursos(v_cli)) INTO v_txt
      FROM public.bmg_beta_negocios n JOIN public.bmg_beta_contratos k ON k.negocio_id = n.id JOIN public.bmg_beta_faturas f ON f.contrato_id = k.id WHERE n.id = v_neg;
    IF v_txt IS DISTINCT FROM 'em_servico ativo paga 1' THEN RAISE EXCEPTION 'E8: %', v_txt; END IF;

    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_contratos k WHERE k.proposta_id = v_prop2 AND k.assinado_codigo_por = v_user AND k.assinado_codigo_em IS NOT NULL) THEN
      RAISE EXCEPTION 'E13: a assinatura não guardou de quem veio a ligação';
    END IF;

    -- o cliente desiste antes de pagar: o negócio volta ao orçamento e pode receber outra proposta
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo) VALUES (v_org, 'ENSAIO DO PERCURSO') RETURNING id INTO v_neg;
    v_prop := public.bmg_beta_proposta_enviar(v_neg, v_cli, NULL, v_dados);
    PERFORM public.bmg_beta_percurso_agir('aceitar', NULL, v_prop);
    PERFORM public.bmg_beta_percurso_agir('assinar', NULL, v_prop, 'Equipa de Ensaio');
    UPDATE public.bmg_beta_contratos SET estado = 'terminado' WHERE proposta_id = v_prop;
    SELECT n.fase || ' ' || p.estado || ' ' || f.estado INTO v_txt
      FROM public.bmg_beta_negocios n JOIN public.bmg_beta_propostas p ON p.negocio_id = n.id JOIN public.bmg_beta_contratos k ON k.proposta_id = p.id
      JOIN public.bmg_beta_faturas f ON f.contrato_id = k.id WHERE n.id = v_neg;
    IF v_txt IS DISTINCT FROM 'orcamento substituida anulada' THEN RAISE EXCEPTION 'E10: %', v_txt; END IF;
    v_ok := false;
    BEGIN UPDATE public.bmg_beta_contratos SET estado = 'ativo' WHERE proposta_id = v_prop; EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E11: um contrato por pagar foi reativado'; END IF;
    PERFORM public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_dados);
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_negocios WHERE titulo = 'ENSAIO DO PERCURSO') THEN RAISE EXCEPTION 'E9: o ensaio deixou dados'; END IF;
  RAISE NOTICE 'Ensaio do percurso: tudo certo, sem deixar dados.';
END;
$ensaio$;

-- ---------- 8. Verificação das permissões ----------
DO $verificar$
BEGIN
  IF has_table_privilege('anon', 'public.bmg_beta_propostas', 'SELECT') OR has_table_privilege('anon', 'public.bmg_beta_faturas', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_beta_propostas', 'INSERT') OR has_table_privilege('authenticated', 'public.bmg_beta_propostas', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.bmg_beta_faturas', 'UPDATE')
     OR has_function_privilege('anon', 'public.bmg_beta_fatura_recebida(uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_proposta_link(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_percurso_interno(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.bmg_beta_percurso_ver(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões do percurso não ficaram como deviam.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
