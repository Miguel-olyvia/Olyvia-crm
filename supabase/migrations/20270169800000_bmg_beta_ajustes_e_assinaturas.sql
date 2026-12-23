-- ==============================================================================
-- 20270169800000 — BMG Beta: ajustes à proposta e as duas assinaturas (22/12/2026)
-- ==============================================================================
-- 1. O cliente passa a poder pedir um ajuste, além de aceitar ou recusar. O negócio volta ao orçamento com o que ele escreveu; a proposta
--    seguinte abre na mesma ligação e mostra o que ele pediu e o que mudou. Repete-se até fecharem. Enquanto espera, ainda pode aceitar.
-- 2. O contrato leva duas assinaturas: o cliente no portal e, a seguir, a BMG Services (bmg_beta_contrato_assinar).
-- 3. O valor a pagar só nasce com a segunda assinatura. Os contratos já assinados, com valor a pagar, seguem como estavam.
-- Não apaga nem altera linhas que já existem.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 5» (20270169600000).';
  END IF;
  IF to_regprocedure('public.bmg_beta_contrato_assinar(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END;
$guardas$;

-- ---------- 1. O pedido de ajuste ----------
DO $estado$
DECLARE
  v_nome text;
BEGIN
  SELECT c.conname INTO STRICT v_nome FROM pg_constraint c
   WHERE c.conrelid = 'public.bmg_beta_propostas'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%substituida%';
  EXECUTE format('ALTER TABLE public.bmg_beta_propostas DROP CONSTRAINT %I', v_nome);
END;
$estado$;
ALTER TABLE public.bmg_beta_propostas
  ADD CONSTRAINT bmg_beta_propostas_estado_check CHECK (estado IN ('enviada', 'ajuste', 'aceite', 'recusada', 'substituida')),
  ADD COLUMN ajuste_em      timestamptz NULL,
  ADD COLUMN ajuste_pedido  text NULL CHECK (ajuste_pedido IS NULL OR length(ajuste_pedido) <= 1000),
  ADD COLUMN ajuste_edificio uuid NULL,
  ADD CONSTRAINT bmg_beta_propostas_ajuste CHECK (estado <> 'ajuste' OR (ajuste_em IS NOT NULL AND ajuste_pedido IS NOT NULL));
COMMENT ON COLUMN public.bmg_beta_propostas.ajuste_edificio IS 'O edifício do negócio quando o cliente pediu o ajuste. Se entretanto mudou, a proposta antiga já não se aceita: era para outro edifício.';
COMMENT ON COLUMN public.bmg_beta_propostas.ajuste_pedido IS 'O que o cliente pediu para mudar. Fica na proposta que ele estava a ver, mesmo depois de substituída.';

-- a proposta nova responde ao ajuste: a que estava à espera fica substituída, seja qual for o caminho por onde a nova entrou
CREATE FUNCTION public.bmg_beta_trg_proposta_responde()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  UPDATE public.bmg_beta_propostas SET estado = 'substituida' WHERE negocio_id = NEW.negocio_id AND id <> NEW.id AND estado = 'ajuste';
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_proposta_responde() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_propostas_responde AFTER INSERT ON public.bmg_beta_propostas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_proposta_responde();

-- ---------- 2. A assinatura da BMG Services ----------
ALTER TABLE public.bmg_beta_contratos
  ADD COLUMN bmg_assinado_em    timestamptz NULL,
  ADD COLUMN bmg_assinado_nome  text NULL CHECK (bmg_assinado_nome IS NULL OR length(bmg_assinado_nome) <= 200),
  ADD COLUMN bmg_assinado_por   uuid NULL;
COMMENT ON COLUMN public.bmg_beta_contratos.bmg_assinado_em IS 'Quando a BMG Services assinou, depois do cliente. Vazio num contrato assinado antes de 22/12/2026.';

-- o mesmo gatilho de antes, agora também a guardar a segunda assinatura
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_contrato_percurso()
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
    NEW.bmg_assinado_em := NULL; NEW.bmg_assinado_nome := NULL; NEW.bmg_assinado_por := NULL;
    RETURN NEW;
  END IF;
  NEW.proposta_id := OLD.proposta_id; NEW.conteudo := OLD.conteudo; NEW.assinado_em := OLD.assinado_em;
  NEW.assinado_nome := OLD.assinado_nome; NEW.assinado_por := OLD.assinado_por; NEW.assinado_resumo := OLD.assinado_resumo;
  NEW.assinado_pre_visualizacao := OLD.assinado_pre_visualizacao;
  NEW.assinado_codigo_por := OLD.assinado_codigo_por; NEW.assinado_codigo_em := OLD.assinado_codigo_em;
  NEW.bmg_assinado_em := OLD.bmg_assinado_em; NEW.bmg_assinado_nome := OLD.bmg_assinado_nome; NEW.bmg_assinado_por := OLD.bmg_assinado_por;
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

-- ---------- 3. O que o cliente faz ----------
-- Igual ao que corria, com «ajustar» e sem a fatura na assinatura do cliente.
CREATE OR REPLACE FUNCTION public.bmg_beta_percurso_agir_interno(p_acao text, p_proposta uuid, p_nome text, p_motivo text, p_equipa boolean, p_codigo_por uuid, p_codigo_em timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p         public.bmg_beta_propostas%ROWTYPE;
  n         public.bmg_beta_negocios%ROWTYPE;
  k         public.bmg_beta_contratos%ROWTYPE;
  v_nome    text := left(btrim(coalesce(p_nome, '')), 200);
  v_hoje    date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_inicio  date;
  v_valor   numeric(12, 2);
BEGIN
  -- a mesma ordem de bloqueio do envio (negócio e depois proposta), para um envio e uma resposta ao mesmo tempo não se prenderem
  SELECT x.* INTO n FROM public.bmg_beta_negocios x WHERE x.id = (SELECT q.negocio_id FROM public.bmg_beta_propostas q WHERE q.id = p_proposta) FOR UPDATE;
  SELECT q.* INTO p FROM public.bmg_beta_propostas q WHERE q.id = p_proposta FOR UPDATE;
  IF p.id IS NULL THEN
    RAISE EXCEPTION 'BMS204: esta proposta já não existe.' USING ERRCODE = '42501';
  END IF;
  IF n.deleted_at IS NOT NULL OR n.fase = 'perdido' THEN
    RAISE EXCEPTION 'BMS201: esta proposta já não está disponível. Fale com a BMG Services.' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('bmg_beta.fluxo', 'sim', true);

  IF p_acao IN ('aceitar', 'recusar') THEN
    -- quem pediu um ajuste ainda pode mudar de ideias enquanto a proposta nova não chega
    IF p.estado NOT IN ('enviada', 'ajuste') THEN
      RAISE EXCEPTION 'BMS201: esta proposta já foi respondida.' USING ERRCODE = '23514';
    END IF;
    IF p_acao = 'aceitar' AND p.estado = 'ajuste' AND n.edificio_id IS DISTINCT FROM p.ajuste_edificio THEN
      RAISE EXCEPTION 'BMS201: esta proposta já não se pode aceitar. A nova está a caminho.' USING ERRCODE = '23514';
    END IF;
    IF p_acao = 'recusar' THEN
      UPDATE public.bmg_beta_propostas SET estado = 'recusada', respondida_em = now(), respondida_nome = nullif(v_nome, ''), respondida_por = auth.uid(),
             motivo_recusa = left(nullif(btrim(coalesce(p_motivo, '')), ''), 1000), pre_visualizacao = p_equipa WHERE id = p.id;
      UPDATE public.bmg_beta_negocios SET fase = 'orcamento' WHERE id = n.id;
    ELSE
      IF p.validade < v_hoje THEN
        RAISE EXCEPTION 'BMS201: o prazo desta proposta terminou. Peça uma nova à BMG Services.' USING ERRCODE = '23514';
      END IF;
      v_inicio := greatest(p.data_inicio, v_hoje);
      v_valor := p.valor_mes * p.meses;
      UPDATE public.bmg_beta_propostas SET estado = 'aceite', respondida_em = now(), respondida_nome = nullif(v_nome, ''), respondida_por = auth.uid(),
             pre_visualizacao = p_equipa WHERE id = p.id;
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

  ELSIF p_acao = 'ajustar' THEN
    IF p.estado <> 'enviada' THEN
      RAISE EXCEPTION 'BMS201: esta proposta já foi respondida.' USING ERRCODE = '23514';
    END IF;
    IF length(regexp_replace(coalesce(p_motivo, ''), '\s', '', 'g')) < 3 THEN
      RAISE EXCEPTION 'BMS201: diga o que quer ajustar.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_propostas SET estado = 'ajuste', ajuste_em = now(), ajuste_pedido = left(btrim(p_motivo), 1000), ajuste_edificio = n.edificio_id,
           respondida_em = now(), respondida_nome = nullif(v_nome, ''), respondida_por = auth.uid(), pre_visualizacao = p_equipa WHERE id = p.id;
    UPDATE public.bmg_beta_negocios SET fase = 'orcamento' WHERE id = n.id;

  ELSIF p_acao = 'assinar' THEN
    SELECT * INTO k FROM public.bmg_beta_contratos WHERE proposta_id = p.id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND OR k.estado <> 'por_assinar' THEN
      RAISE EXCEPTION 'BMS202: este contrato não está à espera de assinatura.' USING ERRCODE = '23514';
    END IF;
    IF length(regexp_replace(v_nome, '\s', '', 'g')) < 3 THEN
      RAISE EXCEPTION 'BMS202: escreva o seu nome completo para assinar.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_contratos SET estado = 'assinado', assinado_em = now(), assinado_nome = v_nome, assinado_por = auth.uid(),
           assinado_pre_visualizacao = p_equipa, assinado_codigo_por = p_codigo_por,
           assinado_codigo_em = p_codigo_em, assinado_resumo = encode(sha256(convert_to(k.conteudo::text, 'UTF8')), 'hex') WHERE id = k.id;
    -- a fatura só nasce quando a BMG Services também assinar (bmg_beta_contrato_assinar)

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

-- ---------- 4. A BMG Services assina, e só então há o que pagar ----------
CREATE FUNCTION public.bmg_beta_contrato_assinar(p_contrato uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  k        public.bmg_beta_contratos%ROWTYPE;
  p        public.bmg_beta_propostas%ROWTYPE;
  v_nome   text;
  v_hoje   date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_id     uuid;
BEGIN
  -- a mesma ordem de bloqueio das respostas do cliente: primeiro o negócio
  PERFORM 1 FROM public.bmg_beta_negocios z WHERE z.id = (SELECT x.negocio_id FROM public.bmg_beta_contratos x WHERE x.id = p_contrato) FOR UPDATE;
  SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = p_contrato AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(k.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services assina contratos.' USING ERRCODE = '42501';
  END IF;
  IF k.estado = 'terminado' THEN
    RAISE EXCEPTION 'BMS202: este contrato já terminou.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_negocios z WHERE z.id = k.negocio_id AND (z.deleted_at IS NOT NULL OR z.fase = 'perdido')) THEN
    RAISE EXCEPTION 'BMS202: este negócio está perdido ou apagado. Volta a abri-lo antes de assinar.' USING ERRCODE = '23514';
  END IF;
  IF k.bmg_assinado_em IS NOT NULL OR EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.contrato_id = k.id AND f.estado <> 'anulada') THEN
    RAISE EXCEPTION 'BMS202: este contrato já está fechado dos dois lados.' USING ERRCODE = '23514';
  END IF;
  IF k.estado <> 'assinado' OR k.assinado_em IS NULL OR k.proposta_id IS NULL THEN
    RAISE EXCEPTION 'BMS202: primeiro assina o cliente.' USING ERRCODE = '23514';
  END IF;
  -- assina-se o mesmo texto que o cliente assinou
  IF k.assinado_resumo IS DISTINCT FROM encode(sha256(convert_to(k.conteudo::text, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION 'BMS202: o texto deste contrato não é o que o cliente assinou. Não o assines e avisa quem trata da Olyvia.' USING ERRCODE = '23514';
  END IF;
  SELECT left(btrim(u.name), 200) INTO v_nome FROM public.anew_users u WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL LIMIT 1;
  IF coalesce(v_nome, '') = '' THEN
    RAISE EXCEPTION 'BMS202: falta o teu nome no teu perfil da Olyvia. Escreve-o lá e volta a assinar.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO STRICT p FROM public.bmg_beta_propostas WHERE id = k.proposta_id;

  PERFORM set_config('bmg_beta.fluxo', 'sim', true);
  UPDATE public.bmg_beta_contratos SET bmg_assinado_em = now(), bmg_assinado_nome = v_nome, bmg_assinado_por = auth.uid() WHERE id = k.id;
  PERFORM set_config('bmg_beta.fluxo', '', true);
  INSERT INTO public.bmg_beta_faturas (organization_id, cliente_id, contrato_id, descricao, periodo_inicio, periodo_fim, valor, iva_taxa, vencimento)
  VALUES (k.organization_id, k.cliente_id, k.id, left(k.titulo || ': primeiro pagamento', 300), k.data_inicio,
          (k.data_inicio + make_interval(months => p.meses) - interval '1 day')::date, k.valor_avenca, p.iva_taxa, v_hoje + 8)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_contrato_assinar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_contrato_assinar(uuid) TO authenticated, service_role;

-- ---------- 5. O que se vê ----------
-- Por cima do que já devolvia: o ajuste, a segunda assinatura e as propostas a que o cliente já respondeu neste negócio. Uma que a
-- equipa corrigiu antes de ele responder não aparece, nem uma resposta que a equipa deu na vista do cliente: não foram palavras dele.
CREATE OR REPLACE FUNCTION public.bmg_beta_percurso_interno(p_proposta uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bmg_beta_percurso_base(p.id) || jsonb_build_object(
    'edificio', (SELECT jsonb_build_object('id', e.id, 'nome', e.nome)
                   FROM public.bmg_beta_negocios n JOIN public.bmg_beta_edificios e ON e.id = n.edificio_id
                  WHERE n.id = p.negocio_id AND e.cliente_id = p.cliente_id),
    'fechado', EXISTS (SELECT 1 FROM public.bmg_beta_negocios z WHERE z.id = p.negocio_id AND (z.deleted_at IS NOT NULL OR z.fase = 'perdido')),
    'ajuste', jsonb_build_object('pedido', p.ajuste_pedido, 'em', p.ajuste_em,
      'aceita', p.estado = 'ajuste' AND p.validade >= (now() AT TIME ZONE 'Europe/Lisbon')::date
        AND EXISTS (SELECT 1 FROM public.bmg_beta_negocios z WHERE z.id = p.negocio_id AND z.edificio_id IS NOT DISTINCT FROM p.ajuste_edificio)),
    'bmg', (SELECT jsonb_build_object('em', k.bmg_assinado_em, 'nome', k.bmg_assinado_nome,
                     'falta', k.estado = 'assinado' AND k.bmg_assinado_em IS NULL
                       AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.contrato_id = k.id AND f.estado <> 'anulada'))
              FROM public.bmg_beta_contratos k WHERE k.proposta_id = p.id AND k.deleted_at IS NULL),
    'anteriores', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'enviada_em', a.created_at, 'linhas', a.linhas, 'valor_mes', a.valor_mes, 'iva_taxa', a.iva_taxa,
                         'periodicidade', a.periodicidade, 'meses', a.meses, 'duracao_meses', a.duracao_meses, 'data_inicio', a.data_inicio,
                         'condicoes_mudaram', a.condicoes IS DISTINCT FROM p.condicoes,
                         'pedido', CASE WHEN a.estado = 'recusada' THEN a.motivo_recusa ELSE a.ajuste_pedido END,
                         'em', CASE WHEN a.estado = 'recusada' THEN a.respondida_em ELSE a.ajuste_em END) ORDER BY a.created_at DESC)
        FROM (SELECT x.* FROM public.bmg_beta_propostas x
               WHERE x.negocio_id = p.negocio_id AND x.cliente_id = p.cliente_id AND x.created_at < p.created_at
                 AND (x.ajuste_em IS NOT NULL OR x.estado = 'recusada') AND NOT x.pre_visualizacao
               ORDER BY x.created_at DESC LIMIT 10) a), '[]'::jsonb))
    FROM public.bmg_beta_propostas p WHERE p.id = p_proposta
$function$;

-- ---------- 6. Ensaio com dados inventados, desfeito no fim ----------
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_cli uuid; v_ed uuid; v_neg uuid; v_p1 uuid; v_p2 uuid; v_k uuid; v_cod text; r jsonb; v_ok boolean; v_txt text;
  v_dados jsonb := '{"linhas":[{"servico":"manutencao","descricao":"Ensaio","valor":300}],"periodicidade":"Trimestral","condicoes":"Ensaio"}';
BEGIN
  SELECT m.organization_id, u.auth_user_id INTO v_org, v_user
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND btrim(u.name) <> ''
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'E0: não há ninguém na BMG Services para o ensaio.'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO AJUSTE') RETURNING id INTO v_cli;
    INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla) VALUES (v_org, v_cli, 'ENSAIO AJUSTE', 'ENSAJ') RETURNING id INTO v_ed;
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo) VALUES (v_org, v_ed, 'AC', 'equipamento');
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, cliente_id, edificio_id, servicos, fase) VALUES (v_org, 'ENSAIO AJUSTE', v_cli, v_ed, ARRAY['manutencao'], 'orcamento') RETURNING id INTO v_neg;
    v_p1 := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_dados);
    v_cod := public.bmg_beta_proposta_link(v_p1);

    -- o cliente, sem sessão, pede um ajuste
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('ajustar', v_cod, v_p1, 'Cliente', ' '); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E1: pediu um ajuste sem dizer qual'; END IF;
    r := public.bmg_beta_percurso_agir('ajustar', v_cod, v_p1, 'Cliente', 'Preço: 250 por mês');
    IF r #>> '{proposta,estado}' IS DISTINCT FROM 'ajuste' OR r #>> '{ajuste,pedido}' IS DISTINCT FROM 'Preço: 250 por mês' OR NOT (r #>> '{ajuste,aceita}')::boolean THEN RAISE EXCEPTION 'E2: %', r; END IF;
    IF (SELECT n.fase FROM public.bmg_beta_negocios n WHERE n.id = v_neg) <> 'orcamento' THEN RAISE EXCEPTION 'E3: o negócio não voltou ao orçamento'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('ajustar', v_cod, v_p1, 'Cliente', 'Outra coisa'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E4: pediu dois ajustes à mesma proposta'; END IF;

    -- a equipa responde com outra: a mesma ligação abre a nova, que mostra o que ele pediu
    -- (no ensaio corre tudo no mesmo instante: a primeira recua uma hora para haver um antes e um depois)
    UPDATE public.bmg_beta_propostas SET created_at = now() - interval '1 hour' WHERE id = v_p1;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_p2 := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, jsonb_set(v_dados, '{linhas,0,valor}', '250'));
    IF (SELECT q.estado FROM public.bmg_beta_propostas q WHERE q.id = v_p1) <> 'substituida' THEN RAISE EXCEPTION 'E5: a proposta ajustada continuou aberta'; END IF;
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    r := public.bmg_beta_percurso_ver(v_cod);
    IF (r ->> 'id')::uuid IS DISTINCT FROM v_p2 OR jsonb_array_length(r -> 'anteriores') <> 1 OR (r #>> '{anteriores,0,valor_mes}')::numeric <> 300 OR r #>> '{anteriores,0,pedido}' IS DISTINCT FROM 'Preço: 250 por mês' THEN RAISE EXCEPTION 'E6: %', r; END IF;

    -- pede outro e afinal aceita como está; assina, e ainda não há nada a pagar
    PERFORM public.bmg_beta_percurso_agir('ajustar', v_cod, v_p2, 'Cliente', 'Começar mais tarde');
    PERFORM public.bmg_beta_percurso_agir('aceitar', v_cod, v_p2, 'Cliente');
    r := public.bmg_beta_percurso_agir('assinar', v_cod, v_p2, 'Cliente de Ensaio');
    v_k := (r #>> '{contrato,id}')::uuid;
    IF r #>> '{contrato,estado}' IS DISTINCT FROM 'assinado' OR r ->> 'fatura' IS NOT NULL OR NOT (r #>> '{bmg,falta}')::boolean THEN RAISE EXCEPTION 'E7: %', r; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_percurso_agir('avisar_pagamento', v_cod, v_p2); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E8: avisou que pagou antes de haver o que pagar'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contrato_assinar(v_k); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E9: o cliente assinou pela BMG Services'; END IF;

    -- a BMG Services assina: nasce o valor a pagar, uma só vez
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    UPDATE public.bmg_beta_contratos SET bmg_assinado_nome = 'À mão', bmg_assinado_em = now() WHERE id = v_k;
    IF (SELECT x.bmg_assinado_em FROM public.bmg_beta_contratos x WHERE x.id = v_k) IS NOT NULL THEN RAISE EXCEPTION 'E10: a assinatura escreveu-se à mão'; END IF;
    PERFORM public.bmg_beta_contrato_assinar(v_k);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_contrato_assinar(v_k); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E11: a BMG Services assinou duas vezes'; END IF;
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    r := public.bmg_beta_percurso_agir('avisar_pagamento', v_cod, v_p2);
    IF (r #>> '{bmg,falta}')::boolean OR r #>> '{bmg,nome}' IS NULL OR (r #>> '{fatura,valor}')::numeric <> 750 OR r #>> '{fatura,pagamento_avisado_em}' IS NULL THEN RAISE EXCEPTION 'E12: %', r; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    PERFORM public.bmg_beta_fatura_recebida((r #>> '{fatura,id}')::uuid);
    SELECT n.fase || ' ' || k.estado INTO v_txt FROM public.bmg_beta_negocios n JOIN public.bmg_beta_contratos k ON k.negocio_id = n.id WHERE n.id = v_neg;
    IF v_txt IS DISTINCT FROM 'em_servico ativo' THEN RAISE EXCEPTION 'E13: %', v_txt; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_clientes WHERE nome = 'ENSAIO AJUSTE') THEN RAISE EXCEPTION 'E14: o ensaio deixou dados'; END IF;
END;
$ensaio$;

DO $verificar$
BEGIN
  IF has_function_privilege('anon', 'public.bmg_beta_contrato_assinar(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_beta_contrato_assinar(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_percurso_interno(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_percurso_interno(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões não ficaram como deviam.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
