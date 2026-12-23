-- ==============================================================================
-- 20270170600000 — BMG Beta: orçamento por linhas, proposta em documento e contrato com minuta (23/12/2026)
-- ==============================================================================
-- 1. O orçamento a meio guarda-se sozinho (com custos e margens): só o lê quem pode editar na BMG Services, nunca o cliente.
-- 2. Os modelos da casa: valores de partida, dados da empresa e minutas de contrato.
-- 3. A proposta passa a levar cada área, equipamento e posto, com a rotina e o valor, e a ordem do documento que o cliente vê.
-- 4. Depois de o cliente aceitar, a equipa confere tudo e prepara o contrato (partes e cláusulas). Só então o cliente o pode assinar, e só
--    assina o texto que tem à frente: se mudou entretanto, tem de o ler outra vez. Os contratos que já esperavam assinatura ficam como preparados.
-- 5. O cliente também pode dizer que postos de front desk tem, com o horário, no levantamento que faz no portal.
-- Não apaga nada. Só marca como preparados os contratos que já existiam (preparado_em).
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_negocio_eventos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 11» (20270170300000).';
  END IF;
  IF to_regclass('public.bmg_beta_orcamentos') IS NOT NULL OR to_regclass('public.bmg_beta_modelos') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END;
$guardas$;

-- ---------- 1. O orçamento a meio e os modelos da casa ----------
CREATE TABLE public.bmg_beta_orcamentos (
  negocio_id        uuid PRIMARY KEY,
  organization_id   uuid NOT NULL,
  dados             jsonb NOT NULL CHECK (jsonb_typeof(dados) = 'object' AND octet_length(dados::text) <= 1000000),
  -- sobe a cada gravação: duas pessoas no mesmo orçamento não se apagam uma à outra
  versao            integer NOT NULL DEFAULT 1,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid NULL,
  CONSTRAINT bmg_beta_orcamentos_negocio_fkey FOREIGN KEY (negocio_id, organization_id)
    REFERENCES public.bmg_beta_negocios (id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_beta_orcamentos_org_idx ON public.bmg_beta_orcamentos (organization_id);
COMMENT ON TABLE public.bmg_beta_orcamentos IS 'BMG Beta: o rascunho do orçamento de cada negócio, com custos e margens. NUNCA se mostra ao cliente.';

CREATE TABLE public.bmg_beta_modelos (
  organization_id   uuid PRIMARY KEY REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  precos            jsonb NULL CHECK (precos IS NULL OR (jsonb_typeof(precos) = 'object' AND octet_length(precos::text) <= 20000)),
  empresa           jsonb NULL CHECK (empresa IS NULL OR (jsonb_typeof(empresa) = 'object' AND octet_length(empresa::text) <= 5000)),
  minutas           jsonb NULL CHECK (minutas IS NULL OR (jsonb_typeof(minutas) = 'array' AND octet_length(minutas::text) <= 1000000)),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid NULL
);
COMMENT ON TABLE public.bmg_beta_modelos IS 'BMG Beta: valores de partida dos orçamentos, dados da empresa e minutas de contrato.';

CREATE FUNCTION public.bmg_beta_trg_orcamento_versao()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.negocio_id := OLD.negocio_id; NEW.organization_id := OLD.organization_id; NEW.versao := OLD.versao + 1;
  ELSE
    NEW.versao := 1;
  END IF;
  NEW.updated_at := now(); NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_orcamento_versao() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_orcamentos_versao BEFORE INSERT OR UPDATE ON public.bmg_beta_orcamentos FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_orcamento_versao();
-- o mesmo gatilho das definições: quem mudou por último
CREATE TRIGGER bmg_beta_modelos_autor BEFORE INSERT OR UPDATE ON public.bmg_beta_modelos FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_definicoes_autor();
CREATE TRIGGER bmg_beta_modelos_updated_at BEFORE UPDATE ON public.bmg_beta_modelos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.bmg_beta_orcamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_modelos    ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_orcamentos, public.bmg_beta_modelos FROM anon, PUBLIC, authenticated;
GRANT ALL ON public.bmg_beta_orcamentos, public.bmg_beta_modelos TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_orcamentos, public.bmg_beta_modelos TO authenticated;
CREATE POLICY bmg_beta_orcamentos_ler ON public.bmg_beta_orcamentos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_orcamentos_criar ON public.bmg_beta_orcamentos FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_orcamentos_editar ON public.bmg_beta_orcamentos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_modelos_ler ON public.bmg_beta_modelos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_modelos_criar ON public.bmg_beta_modelos FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_modelos_editar ON public.bmg_beta_modelos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ---------- 2. A proposta com todas as linhas ----------
DO $linhas$
DECLARE
  v_nome text;
BEGIN
  SELECT c.conname INTO STRICT v_nome FROM pg_constraint c
   WHERE c.conrelid = 'public.bmg_beta_propostas'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%40000%';
  EXECUTE format('ALTER TABLE public.bmg_beta_propostas DROP CONSTRAINT %I', v_nome);
END;
$linhas$;
ALTER TABLE public.bmg_beta_propostas
  ADD CONSTRAINT bmg_beta_propostas_linhas_check CHECK (jsonb_typeof(linhas) = 'array' AND octet_length(linhas::text) <= 400000),
  ADD COLUMN documento jsonb NULL CHECK (documento IS NULL OR (jsonb_typeof(documento) = 'object' AND octet_length(documento::text) <= 200000));
COMMENT ON COLUMN public.bmg_beta_propostas.linhas IS 'Um serviço por linha, com «itens» (cada área, equipamento ou posto, a rotina e o valor). Nunca leva custos nem margens.';
COMMENT ON COLUMN public.bmg_beta_propostas.documento IS 'Por que ordem aparecem as partes da proposta, os textos que a equipa juntou e se se mostram os valores de cada linha.';

-- Só passa o que está nesta lista: um custo ou uma margem que venha do orçamento fica pelo caminho.
CREATE FUNCTION public.bmg_beta_itens_limpos(p_itens jsonb, p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  i        jsonb;
  r        jsonb := '[]'::jsonb;
  v_freq   text;
  v_valor  numeric;
  v_qtd    numeric;
BEGIN
  IF jsonb_typeof(p_itens) IS DISTINCT FROM 'array' THEN
    RETURN '[]'::jsonb;
  END IF;
  IF jsonb_array_length(p_itens) > 200 THEN
    RAISE EXCEPTION 'BMS201: cada serviço leva até 200 linhas. Junta algumas.' USING ERRCODE = '23514';
  END IF;
  FOR i IN SELECT x FROM jsonb_array_elements(p_itens) AS x LOOP
    v_freq := nullif(i ->> 'freq', '');
    v_valor := CASE WHEN jsonb_typeof(i -> 'valor') = 'number' THEN round((i ->> 'valor')::numeric, 2) END;
    v_qtd := CASE WHEN jsonb_typeof(i -> 'qtd') = 'number' THEN round((i ->> 'qtd')::numeric) ELSE 1 END;
    IF btrim(coalesce(i ->> 'nome', '')) = '' THEN
      RAISE EXCEPTION 'BMS201: há uma linha sem nome.' USING ERRCODE = '23514';
    END IF;
    IF v_valor IS NULL OR v_valor NOT BETWEEN 0 AND 1000000 OR v_qtd NOT BETWEEN 1 AND 1000 THEN
      RAISE EXCEPTION 'BMS201: confirma o valor e a quantidade de «%».', left(btrim(i ->> 'nome'), 80) USING ERRCODE = '23514';
    END IF;
    IF v_freq IS NOT NULL AND v_freq NOT IN ('diaria', 'semanal', 'quinzenal', 'mensal', 'bimestral', 'trimestral', 'semestral', 'anual') THEN
      RAISE EXCEPTION 'BMS201: a rotina de «%» não se percebe.', left(btrim(i ->> 'nome'), 80) USING ERRCODE = '23514';
    END IF;
    r := r || jsonb_build_object(
      'nome', left(btrim(i ->> 'nome'), 200), 'detalhe', left(btrim(coalesce(i ->> 'detalhe', '')), 500), 'qtd', v_qtd,
      'm2', CASE WHEN jsonb_typeof(i -> 'm2') = 'number' AND (i ->> 'm2')::numeric BETWEEN 0 AND 1000000 THEN round((i ->> 'm2')::numeric, 2) END,
      'valor', v_valor, 'freq', v_freq,
      'dias', coalesce((SELECT jsonb_agg(DISTINCT d.v::integer ORDER BY d.v::integer) FROM jsonb_array_elements_text(CASE WHEN v_freq IS NOT NULL AND jsonb_typeof(i -> 'dias') = 'array' THEN i -> 'dias' ELSE '[]'::jsonb END) AS d(v) WHERE d.v ~ '^[1-7]$'), '[]'::jsonb),
      'hora', CASE WHEN v_freq IS NOT NULL AND i ->> 'hora' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN i ->> 'hora' END,
      'min', CASE WHEN v_freq IS NOT NULL AND jsonb_typeof(i -> 'min') = 'number' AND (i ->> 'min')::numeric BETWEEN 1 AND 100000 THEN round((i ->> 'min')::numeric) END,
      -- só ativos do edifício deste negócio: é deles que nasce o plano de serviço
      'ativos', coalesce((SELECT jsonb_agg(a.id ORDER BY z.n) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(i -> 'ativos') = 'array' THEN i -> 'ativos' ELSE '[]'::jsonb END) WITH ORDINALITY AS z(v, n)
                           JOIN public.bmg_beta_ativos a ON a.id::text = z.v WHERE a.edificio_id = p_edificio AND a.deleted_at IS NULL), '[]'::jsonb));
  END LOOP;
  RETURN r;
END;
$function$;

CREATE FUNCTION public.bmg_beta_documento_limpo(p_doc jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
DECLARE
  b  jsonb;
  r  jsonb := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(p_doc -> 'blocos') IS DISTINCT FROM 'array' THEN
    RETURN NULL;
  END IF;
  IF jsonb_array_length(p_doc -> 'blocos') > 40 THEN
    RAISE EXCEPTION 'BMS201: a proposta tem partes a mais. Junta alguns textos.' USING ERRCODE = '23514';
  END IF;
  FOR b IN SELECT x FROM jsonb_array_elements(p_doc -> 'blocos') AS x LOOP
    CONTINUE WHEN coalesce(b ->> 'tipo', '') NOT IN ('servico', 'texto', 'valor', 'condicoes');
    CONTINUE WHEN b ->> 'tipo' = 'servico' AND coalesce(b ->> 'servico', '') NOT IN ('limpeza', 'manutencao', 'concierge');
    r := r || (jsonb_build_object('id', left(coalesce(b ->> 'id', ''), 60), 'tipo', b ->> 'tipo')
      || CASE b ->> 'tipo' WHEN 'servico' THEN jsonb_build_object('servico', b ->> 'servico')
                           WHEN 'texto' THEN jsonb_build_object('titulo', left(btrim(coalesce(b ->> 'titulo', '')), 200), 'texto', left(btrim(coalesce(b ->> 'texto', '')), 5000))
                           ELSE '{}'::jsonb END);
  END LOOP;
  IF octet_length(r::text) > 190000 THEN
    RAISE EXCEPTION 'BMS201: a proposta ficou comprida demais. Encurta os textos.' USING ERRCODE = '23514';
  END IF;
  RETURN jsonb_build_object('v', 1, 'blocos', r, 'precos', CASE WHEN p_doc ->> 'precos' = 'servicos' THEN 'servicos' ELSE 'itens' END);
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_itens_limpos(jsonb, uuid), public.bmg_beta_documento_limpo(jsonb) FROM PUBLIC, anon, authenticated;

-- Igual ao que corria, com as linhas de cada serviço, o título e o documento. Quem envia sem eles (a app de antes) continua a poder.
CREATE OR REPLACE FUNCTION public.bmg_beta_proposta_enviar(p_negocio uuid, p_cliente uuid, p_cliente_nome text, p_dados jsonb)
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
  v_soma      numeric;
  v_itens     jsonb;
  v_doc       jsonb;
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
  v_doc := public.bmg_beta_documento_limpo(p_dados -> 'documento');
  FOR l IN SELECT x FROM jsonb_array_elements(p_dados -> 'linhas') AS x LOOP
    IF coalesce(l ->> 'servico', '') NOT IN ('limpeza', 'manutencao', 'concierge') OR jsonb_typeof(l -> 'valor') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'BMS201: cada linha precisa do serviço e do valor por mês.' USING ERRCODE = '23514';
    END IF;
    v_valor := round((l ->> 'valor')::numeric, 2);
    IF v_valor <= 0 OR v_valor > 1000000 THEN
      RAISE EXCEPTION 'BMS201: o valor por mês de cada serviço tem de ser maior do que zero.' USING ERRCODE = '23514';
    END IF;
    v_itens := public.bmg_beta_itens_limpos(l -> 'itens', n.edificio_id);
    IF jsonb_array_length(v_itens) > 0 THEN
      SELECT sum((x ->> 'valor')::numeric) INTO v_soma FROM jsonb_array_elements(v_itens) AS x;
      -- o total de um serviço é a soma das linhas que o cliente vê (um cêntimo por linha de folga, dos arredondamentos)
      IF abs(v_soma - v_valor) > 0.01 * jsonb_array_length(v_itens) THEN
        RAISE EXCEPTION 'BMS201: a soma das linhas (%) não dá o valor do serviço (%). Abre o orçamento outra vez.', v_soma, v_valor USING ERRCODE = '23514';
      END IF;
      IF v_doc ->> 'precos' = 'servicos' THEN
        SELECT jsonb_agg(x || '{"valor":null}'::jsonb ORDER BY o) INTO v_itens FROM jsonb_array_elements(v_itens) WITH ORDINALITY AS y(x, o);
      END IF;
    END IF;
    v_total := v_total + v_valor;
    v_servicos := array_append(v_servicos, l ->> 'servico');
    v_linhas := v_linhas || (jsonb_build_object('servico', l ->> 'servico', 'descricao', left(btrim(coalesce(l ->> 'descricao', '')), 500), 'valor', v_valor)
                || CASE WHEN jsonb_array_length(v_itens) > 0 THEN jsonb_build_object('itens', v_itens) ELSE '{}'::jsonb END);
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

  INSERT INTO public.bmg_beta_propostas (organization_id, negocio_id, cliente_id, titulo, linhas, documento, valor_mes, iva_taxa, periodicidade, meses,
         duracao_meses, data_inicio, validade, mensagem, condicoes, codigo_resumo, codigo_ate, codigo_criado_por, codigo_criado_em)
  VALUES (n.organization_id, n.id, v_cliente, left(coalesce(nullif(btrim(p_dados ->> 'titulo'), ''), n.titulo), 200), v_linhas, v_doc, v_total,
         coalesce((p_dados ->> 'iva_taxa')::numeric, 23), v_per, v_meses,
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

-- ---------- 3. Preparar o contrato ----------
ALTER TABLE public.bmg_beta_contratos
  ADD COLUMN preparado_em   timestamptz NULL,
  ADD COLUMN preparado_por  uuid NULL;
COMMENT ON COLUMN public.bmg_beta_contratos.preparado_em IS 'Quando a equipa conferiu a proposta aceite e escreveu o contrato. Vazio: o cliente ainda não o pode assinar.';

-- As funções grandes mudam só na linha que interessa: lê-se a que está na base, troca-se, e se a linha não estiver lá para tudo.
CREATE FUNCTION pg_temp.trocar(p_funcao regprocedure, p_trocas text[]) RETURNS void LANGUAGE plpgsql AS $function$
DECLARE
  v_def   text := pg_get_functiondef(p_funcao);
  v_i     integer;
BEGIN
  FOR v_i IN 1 .. array_length(p_trocas, 1) LOOP
    IF (length(v_def) - length(replace(v_def, p_trocas[v_i][1], ''))) <> length(p_trocas[v_i][1]) THEN
      RAISE EXCEPTION 'T1: em % não se encontrou uma só vez «%».', p_funcao, p_trocas[v_i][1];
    END IF;
    v_def := replace(v_def, p_trocas[v_i][1], p_trocas[v_i][2]);
  END LOOP;
  EXECUTE v_def;
END;
$function$;

-- o que a preparação escreve não se muda à mão
SELECT pg_temp.trocar('public.bmg_beta_trg_contrato_percurso()'::regprocedure, ARRAY[
  ['NEW.bmg_assinado_em := NULL;', 'NEW.preparado_em := NULL; NEW.preparado_por := NULL; NEW.bmg_assinado_em := NULL;'],
  ['NEW.bmg_assinado_em := OLD.bmg_assinado_em;', 'NEW.preparado_em := OLD.preparado_em; NEW.preparado_por := OLD.preparado_por; NEW.bmg_assinado_em := OLD.bmg_assinado_em;']]);

-- os contratos que já existiam seguem como estavam
DO $antigos$
BEGIN
  PERFORM set_config('bmg_beta.fluxo', 'sim', true);
  UPDATE public.bmg_beta_contratos SET preparado_em = created_at WHERE proposta_id IS NOT NULL AND preparado_em IS NULL;
  PERFORM set_config('bmg_beta.fluxo', '', true);
END;
$antigos$;

CREATE FUNCTION public.bmg_beta_contrato_preparar(p_contrato uuid, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  k           public.bmg_beta_contratos%ROWTYPE;
  e           jsonb := p_dados -> 'empresa';
  c           jsonb := p_dados -> 'cliente';
  x           jsonb;
  v_clausulas jsonb := '[]'::jsonb;
  v_limpo     jsonb;
BEGIN
  -- a mesma ordem de bloqueio das respostas do cliente: primeiro o negócio
  PERFORM 1 FROM public.bmg_beta_negocios z WHERE z.id = (SELECT y.negocio_id FROM public.bmg_beta_contratos y WHERE y.id = p_contrato) FOR UPDATE;
  SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = p_contrato AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(k.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services prepara contratos.' USING ERRCODE = '42501';
  END IF;
  IF k.proposta_id IS NULL OR k.estado <> 'por_assinar' THEN
    RAISE EXCEPTION 'BMS202: este contrato já não se pode mudar.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_negocios z WHERE z.id = k.negocio_id AND (z.deleted_at IS NOT NULL OR z.fase = 'perdido')) THEN
    RAISE EXCEPTION 'BMS202: este negócio está perdido ou apagado. Volta a abri-lo primeiro.' USING ERRCODE = '23514';
  END IF;

  IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(c) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'BMS202: faltam os dados das duas partes.' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(e ->> 'nome', '')) = '' OR btrim(coalesce(e ->> 'morada', '')) = ''
     OR btrim(coalesce(c ->> 'nome', '')) = '' OR btrim(coalesce(c ->> 'morada', '')) = '' THEN
    RAISE EXCEPTION 'BMS202: falta o nome ou a morada de uma das partes.' USING ERRCODE = '23514';
  END IF;
  IF coalesce(e ->> 'nif', '') !~ '^[0-9]{9}$' OR coalesce(c ->> 'nif', '') !~ '^[0-9]{9}$' THEN
    RAISE EXCEPTION 'BMS202: confirma o NIF das duas partes (9 algarismos).' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(p_dados -> 'clausulas') IS DISTINCT FROM 'array' OR jsonb_array_length(p_dados -> 'clausulas') NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'BMS202: o contrato precisa de cláusulas (até 60).' USING ERRCODE = '23514';
  END IF;
  FOR x IN SELECT y FROM jsonb_array_elements(p_dados -> 'clausulas') AS y LOOP
    IF btrim(coalesce(x ->> 'titulo', '')) = '' OR btrim(coalesce(x ->> 'texto', '')) = '' OR length(x ->> 'titulo') > 200 OR length(x ->> 'texto') > 20000 THEN
      RAISE EXCEPTION 'BMS202: há uma cláusula sem título ou sem texto, ou comprida demais.' USING ERRCODE = '23514';
    END IF;
    -- um espaço por preencher não pode chegar ao cliente
    IF (x ->> 'texto') ~ '\{\{[^}]*\}\}' OR (x ->> 'titulo') ~ '\{\{[^}]*\}\}' THEN
      RAISE EXCEPTION 'BMS202: a cláusula «%» tem um espaço por preencher.', x ->> 'titulo' USING ERRCODE = '23514';
    END IF;
    v_clausulas := v_clausulas || jsonb_build_object('titulo', btrim(x ->> 'titulo'), 'texto', btrim(x ->> 'texto'));
  END LOOP;
  IF octet_length(v_clausulas::text) > 300000 THEN
    RAISE EXCEPTION 'BMS202: o contrato ficou comprido demais.' USING ERRCODE = '23514';
  END IF;

  -- as linhas, os valores, as datas e as condições são os que o cliente aceitou: não se recebem daqui
  v_limpo := jsonb_build_object(
    'empresa', left(btrim(e ->> 'nome'), 200),
    'empresa_dados', jsonb_build_object('nome', left(btrim(e ->> 'nome'), 200), 'nif', e ->> 'nif', 'morada', left(btrim(e ->> 'morada'), 500), 'representante', left(btrim(coalesce(e ->> 'representante', '')), 200)),
    'cliente', jsonb_build_object('nome', left(btrim(c ->> 'nome'), 200), 'nif', c ->> 'nif', 'morada', left(btrim(c ->> 'morada'), 500), 'representante', left(btrim(coalesce(c ->> 'representante', '')), 200)),
    'edificio', nullif(left(btrim(coalesce(p_dados ->> 'edificio', '')), 300), ''),
    'clausulas', v_clausulas);
  PERFORM set_config('bmg_beta.fluxo', 'sim', true);
  UPDATE public.bmg_beta_contratos SET conteudo = k.conteudo || v_limpo, preparado_em = now(), preparado_por = auth.uid() WHERE id = k.id;
  PERFORM set_config('bmg_beta.fluxo', '', true);
  -- a ficha do cliente fica com o que lhe faltava; o que já lá estava não se muda
  UPDATE public.bmg_beta_clientes z SET nif = coalesce(z.nif, c ->> 'nif'), morada_faturacao = coalesce(nullif(btrim(z.morada_faturacao), ''), left(btrim(c ->> 'morada'), 500))
   WHERE z.id = k.cliente_id AND (z.nif IS NULL OR nullif(btrim(z.morada_faturacao), '') IS NULL);
  RETURN k.id;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_contrato_preparar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_contrato_preparar(uuid, jsonb) TO authenticated, service_role;

-- Assina-se só um contrato preparado, e só o texto que está à frente: a página manda a versão que leu.
SELECT pg_temp.trocar('public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)'::regprocedure, ARRAY[
  ['IF length(regexp_replace(v_nome, ', $novo$IF k.preparado_em IS NULL THEN
      RAISE EXCEPTION 'BMS202: estamos a preparar o contrato. Avisamos quando estiver pronto para assinar.' USING ERRCODE = '23514';
    END IF;
    IF p_motivo IS DISTINCT FROM encode(sha256(convert_to(k.conteudo::text, 'UTF8')), 'hex') THEN
      RAISE EXCEPTION 'BMS202: o contrato mudou entretanto. Atualize a página e leia-o outra vez antes de assinar.' USING ERRCODE = '23514';
    END IF;
    IF length(regexp_replace(v_nome, $novo$]]);

-- O que se vê, por cima do que já devolvia: o documento da proposta, e se o contrato está pronto para assinar e em que versão.
-- O tempo de cada trabalho é conta da casa (dele tira-se o ritmo e o custo): ao cliente só se diz o dos postos, que é o horário.
CREATE FUNCTION public.bmg_beta_linhas_publicas(p_linhas jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN jsonb_typeof(p_linhas) = 'array' THEN coalesce((
    SELECT jsonb_agg(CASE WHEN l.v ->> 'servico' IS DISTINCT FROM 'concierge' AND jsonb_typeof(l.v -> 'itens') = 'array'
             THEN jsonb_set(l.v, '{itens}', coalesce((SELECT jsonb_agg(CASE WHEN jsonb_typeof(i.v) = 'object' THEN i.v - 'min' ELSE i.v END ORDER BY i.n) FROM jsonb_array_elements(l.v -> 'itens') WITH ORDINALITY AS i(v, n)), '[]'::jsonb))
             ELSE l.v END ORDER BY l.n)
      FROM jsonb_array_elements(p_linhas) WITH ORDINALITY AS l(v, n)), '[]'::jsonb) ELSE p_linhas END
$function$;
ALTER FUNCTION public.bmg_beta_percurso_interno(uuid) RENAME TO bmg_beta_percurso_ate_ao_contrato;
CREATE FUNCTION public.bmg_beta_percurso_interno(p_proposta uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT b.j || jsonb_build_object('proposta', (b.j -> 'proposta') || jsonb_build_object('documento', p.documento, 'linhas', public.bmg_beta_linhas_publicas(p.linhas)),
              'anteriores', CASE WHEN jsonb_typeof(b.j -> 'anteriores') = 'array' THEN coalesce((SELECT jsonb_agg(a.v || jsonb_build_object('linhas', public.bmg_beta_linhas_publicas(a.v -> 'linhas')) ORDER BY a.n)
                                                                          FROM jsonb_array_elements(b.j -> 'anteriores') WITH ORDINALITY AS a(v, n)), '[]'::jsonb) ELSE b.j -> 'anteriores' END)
         || CASE WHEN jsonb_typeof(b.j -> 'contrato') = 'object' THEN jsonb_build_object('contrato', (b.j -> 'contrato')
              || (SELECT jsonb_build_object('conteudo', k.conteudo || jsonb_build_object('linhas', public.bmg_beta_linhas_publicas(k.conteudo -> 'linhas')), 'preparado', k.preparado_em IS NOT NULL, 'versao', encode(sha256(convert_to(k.conteudo::text, 'UTF8')), 'hex'))
                    FROM public.bmg_beta_contratos k WHERE k.proposta_id = p.id AND k.deleted_at IS NULL)) ELSE '{}'::jsonb END
    FROM public.bmg_beta_propostas p CROSS JOIN LATERAL (SELECT public.bmg_beta_percurso_ate_ao_contrato(p.id) AS j OFFSET 0) b
   WHERE p.id = p_proposta
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_percurso_interno(uuid), public.bmg_beta_percurso_ate_ao_contrato(uuid), public.bmg_beta_linhas_publicas(jsonb) FROM PUBLIC, anon, authenticated;

-- ---------- 4. Os postos no levantamento do cliente ----------
SELECT pg_temp.trocar('public.bmg_beta_portal_levantamento(text,text,jsonb)'::regprocedure, ARRAY[
  ['uso text)', 'uso text, horario text, pessoas_por_turno numeric)'],
  ['SELECT left(btrim(x.nome), 190) AS nome, x.tipo, x.area_m2, x.uso', 'SELECT left(btrim(x.nome), 190) AS nome, x.tipo, x.area_m2, x.uso, x.horario, x.pessoas_por_turno'],
  ['x.tipo IN (''espaco'', ''equipamento'')', 'x.tipo IN (''espaco'', ''equipamento'', ''posto'')'],
  ['nome, tipo, area_m2, uso, incluido_contrato)', 'nome, tipo, area_m2, uso, incluido_contrato, horario, pessoas_por_turno)'],
  ['THEN nullif(left(i.uso, 60), '''') END, false', 'THEN nullif(left(i.uso, 60), '''') END, false, CASE WHEN i.tipo = ''posto'' THEN nullif(left(btrim(i.horario), 120), '''') END, CASE WHEN i.tipo = ''posto'' AND i.pessoas_por_turno BETWEEN 0 AND 50 THEN round(i.pessoas_por_turno)::integer END'],
  ['uma área ou um equipamento.', 'uma área, um equipamento ou um posto.'],
  ['''uso'', a.uso) ORDER BY', '''uso'', a.uso, ''horario'', a.horario) ORDER BY'],
  ['''negocio_id'', x.id, ''servicos''', '''negocio_id'', x.id, ''aceita_postos'', true, ''servicos''']]);

-- ---------- 5. Ensaio com dados inventados, desfeito no fim ----------
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_cli uuid; v_ed uuid; v_at uuid; v_neg uuid; v_p uuid; v_k uuid; v_cod text; r jsonb; v_ok boolean; v_n integer; v_txt text;
  v_dados jsonb; v_partes jsonb;
BEGIN
  SELECT m.organization_id, u.auth_user_id INTO v_org, v_user
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND btrim(u.name) <> ''
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'E0: não há ninguém na BMG Services para o ensaio.'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO CONTRATO') RETURNING id INTO v_cli;
    INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla) VALUES (v_org, v_cli, 'ENSAIO CONTRATO', 'ENSCO') RETURNING id INTO v_ed;
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo) VALUES (v_org, v_ed, 'AC', 'equipamento') RETURNING id INTO v_at;
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, cliente_id, edificio_id, servicos, fase) VALUES (v_org, 'ENSAIO CONTRATO', v_cli, v_ed, ARRAY['manutencao'], 'orcamento') RETURNING id INTO v_neg;

    -- o rascunho: a versão sobe sozinha
    INSERT INTO public.bmg_beta_orcamentos (negocio_id, organization_id, dados) VALUES (v_neg, v_org, '{"v":1}');
    UPDATE public.bmg_beta_orcamentos SET dados = '{"v":2}', versao = 40 WHERE negocio_id = v_neg AND versao = 1 RETURNING versao INTO v_n;
    IF v_n IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'E1: versão %', v_n; END IF;

    v_dados := jsonb_build_object('titulo', 'Proposta de ensaio', 'periodicidade', 'Mensal', 'condicoes', 'Ensaio',
      'documento', '{"v":1,"precos":"itens","segredo":1,"blocos":[{"id":"a","tipo":"texto","titulo":"Olá","texto":"T","custo":3},{"id":"b","tipo":"servico","servico":"manutencao"},{"id":"c","tipo":"estranho"}]}'::jsonb,
      'linhas', jsonb_build_array(jsonb_build_object('servico', 'manutencao', 'descricao', 'Ensaio', 'valor', 300, 'itens', jsonb_build_array(
        jsonb_build_object('nome', 'AC', 'detalhe', 'RC', 'qtd', 1, 'm2', NULL, 'valor', 200, 'custo', 90, 'margem', 0.5, 'freq', 'semanal', 'dias', '[3,1,9]'::jsonb, 'hora', '09:00', 'min', 60, 'ativos', jsonb_build_array(v_at, gen_random_uuid())),
        jsonb_build_object('nome', 'Filtros', 'qtd', 2, 'valor', 100, 'freq', NULL)))));
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, jsonb_set(v_dados, '{linhas,0,valor}', '350')); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E2: aceitou uma soma que não dá certo'; END IF;
    -- só os totais de cada serviço
    v_p := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, jsonb_set(v_dados, '{documento,precos}', '"servicos"'));
    IF (SELECT jsonb_typeof(q.linhas #> '{0,itens,0,valor}') FROM public.bmg_beta_propostas q WHERE q.id = v_p) IS DISTINCT FROM 'null' THEN RAISE EXCEPTION 'E3: mostrou o valor das linhas'; END IF;
    v_p := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_dados);
    v_cod := public.bmg_beta_proposta_link(v_p);

    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    r := public.bmg_beta_percurso_ver(v_cod);
    IF (r -> 'proposta')::text ~ 'custo|margem|segredo|estranho|"min"' THEN RAISE EXCEPTION 'E4: passou para o cliente o que é da casa: %', r; END IF;
    IF r #>> '{proposta,titulo}' IS DISTINCT FROM 'Proposta de ensaio' OR r #> '{proposta,linhas,0,itens,0,dias}' IS DISTINCT FROM '[1,3]'::jsonb
       OR r #> '{proposta,linhas,0,itens,0,ativos}' IS DISTINCT FROM jsonb_build_array(v_at) OR jsonb_array_length(r #> '{proposta,documento,blocos}') <> 2 THEN RAISE EXCEPTION 'E5: %', r; END IF;

    -- aceita, mas ainda não assina
    r := public.bmg_beta_percurso_agir('aceitar', v_cod, v_p, 'Cliente');
    v_k := (r #>> '{contrato,id}')::uuid;
    IF (r #>> '{contrato,preparado}')::boolean IS DISTINCT FROM false OR jsonb_array_length(r #> '{contrato,conteudo,linhas,0,itens}') <> 2 THEN RAISE EXCEPTION 'E6: %', r; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('assinar', v_cod, v_p, 'Cliente de Ensaio', r #>> '{contrato,versao}'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E7: assinou um contrato por preparar'; END IF;
    v_partes := '{"empresa":{"nome":"BMG Ensaio","nif":"500000000","morada":"Rua A","representante":"Pessoa A"},"cliente":{"nome":"Cliente Ensaio","nif":"500000001","morada":"Rua B"},"edificio":"Edifício","linhas":[],"clausulas":[{"titulo":"Objeto","texto":"Texto da cláusula."}]}';
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contrato_preparar(v_k, v_partes); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E8: o cliente preparou o próprio contrato'; END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    UPDATE public.bmg_beta_contratos SET preparado_em = now() WHERE id = v_k;
    IF (SELECT x.preparado_em FROM public.bmg_beta_contratos x WHERE x.id = v_k) IS NOT NULL THEN RAISE EXCEPTION 'E9: marcou-se como preparado à mão'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contrato_preparar(v_k, jsonb_set(v_partes, '{cliente,nif}', '"12"')); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E10: aceitou um NIF errado'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contrato_preparar(v_k, jsonb_set(v_partes, '{clausulas,0,texto}', '"Vale {{valor}}"')); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E11: seguiu com um espaço por preencher'; END IF;
    PERFORM public.bmg_beta_contrato_preparar(v_k, v_partes);
    SELECT c.nif INTO v_txt FROM public.bmg_beta_clientes c WHERE c.id = v_cli;
    IF v_txt IS DISTINCT FROM '500000001' THEN RAISE EXCEPTION 'E12: a ficha do cliente ficou sem NIF'; END IF;

    -- o cliente lê; a equipa emenda; ele não assina o que não leu
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    r := public.bmg_beta_percurso_ver(v_cod);
    IF NOT (r #>> '{contrato,preparado}')::boolean OR r #>> '{contrato,conteudo,clausulas,0,titulo}' IS DISTINCT FROM 'Objeto' OR (r -> 'contrato')::text ~ '"min"' OR jsonb_array_length(r #> '{contrato,conteudo,linhas}') <> 1 THEN RAISE EXCEPTION 'E13: %', r; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    PERFORM public.bmg_beta_contrato_preparar(v_k, jsonb_set(v_partes, '{clausulas,0,texto}', '"Outro texto."'));
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('assinar', v_cod, v_p, 'Cliente de Ensaio', r #>> '{contrato,versao}'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E14: assinou um texto que não leu'; END IF;
    r := public.bmg_beta_percurso_ver(v_cod);
    r := public.bmg_beta_percurso_agir('assinar', v_cod, v_p, 'Cliente de Ensaio', r #>> '{contrato,versao}');
    IF r #>> '{contrato,estado}' IS DISTINCT FROM 'assinado' THEN RAISE EXCEPTION 'E15: %', r; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contrato_preparar(v_k, v_partes); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E16: mudou um contrato assinado'; END IF;
    PERFORM public.bmg_beta_contrato_assinar(v_k);

    -- um posto dito pelo cliente
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, servicos, fase) VALUES (v_org, 'ENSAIO CONTRATO POSTO', ARRAY['concierge'], 'lead') RETURNING id INTO v_neg;
    v_cod := public.bmg_beta_levantamento_pedir(v_neg) ->> 'codigo';
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    PERFORM public.bmg_beta_portal_levantamento(v_cod, 'imovel', '{"nome":"Torre","sigla":"TORRE"}');
    r := public.bmg_beta_portal_levantamento(v_cod, 'lista', jsonb_build_object('negocio_id', v_neg, 'linhas', '[{"nome":"Receção","tipo":"posto","horario":"08:00-17:00, dias úteis","pessoas_por_turno":1}]'::jsonb));
    IF NOT (r #>> '{imoveis,0,aceita_postos}')::boolean OR r #>> '{imoveis,0,ativos,0,horario}' IS DISTINCT FROM '08:00-17:00, dias úteis' THEN RAISE EXCEPTION 'E17: %', r; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_clientes WHERE nome = 'ENSAIO CONTRATO') THEN RAISE EXCEPTION 'E18: o ensaio deixou dados'; END IF;
END;
$ensaio$;

DO $verificar$
DECLARE
  f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.bmg_beta_percurso_interno(uuid)', 'public.bmg_beta_percurso_ate_ao_contrato(uuid)', 'public.bmg_beta_itens_limpos(jsonb,uuid)', 'public.bmg_beta_documento_limpo(jsonb)', 'public.bmg_beta_linhas_publicas(jsonb)',
      'public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)']::regprocedure[] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('authenticated', f, 'EXECUTE') THEN RAISE EXCEPTION 'V1: % ficou aberta.', f; END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.bmg_beta_contrato_preparar(uuid,jsonb)', 'EXECUTE') OR has_function_privilege('anon', 'public.bmg_beta_proposta_enviar(uuid,uuid,text,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_beta_contrato_preparar(uuid,jsonb)', 'EXECUTE') OR NOT has_function_privilege('anon', 'public.bmg_beta_portal_levantamento(text,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: as permissões das funções não ficaram como deviam.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_beta_orcamentos', 'SELECT') OR has_table_privilege('anon', 'public.bmg_beta_modelos', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_orcamentos', 'DELETE')
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.oid IN ('public.bmg_beta_orcamentos'::regclass, 'public.bmg_beta_modelos'::regclass) AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V3: as tabelas dos custos não ficaram fechadas.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
