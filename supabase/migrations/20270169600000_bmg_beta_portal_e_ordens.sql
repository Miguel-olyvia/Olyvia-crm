-- ==============================================================================
-- 20270169600000 — BMG Beta: o portal só do cliente e as ordens diretas aos técnicos (22/12/2026)
-- ==============================================================================
-- 1. bmg_beta_portal_ligacoes: a ligação de cada cliente ao seu portal (código secreto de 64 letras, só o resumo fica na base).
--    Criar outra ligação desliga a anterior. Uma por cliente, dura um ano, desliga-se com um toque.
-- 2. bmg_beta_portal_ver(código): tudo o que é DESSE cliente (edifícios, ativos, contratos, rotinas, pedidos, serviços, faturas,
--    propostas). Não traz notas internas, custos, nomes de técnicos nem empresas responsáveis.
--    bmg_beta_portal_planta(código, edifício): o desenho em 3D de um edifício dele.
-- 3. bmg_beta_portal_agir(código, ação, dados): o que o cliente pode fazer (pedir, reportar, responder, avaliar, decorar, registar
--    um equipamento, aceitar, assinar, avisar que pagou). Cada ação confirma que o edifício, o ativo ou a proposta são desse cliente.
-- 4. bmg_beta_percurso_agir e bmg_beta_objeto_registar passam a ter o miolo numa função interna, sem mudar o que faziam.
-- 5. bmg_beta_ordem_dar(dados): o supervisor dá uma ordem a um técnico numa só vez (tarefa, técnico e, se vier de um pedido, o pedido).
-- 6. Tarefas: `origem` aceita «ordem»; `recebida_em` diz quando o técnico viu a ordem (bmg_beta_tarefa_recebida).
--    bmg_beta_tarefa_fechar: fecha e diz se o equipamento ficou a funcionar.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_objeto_registar(uuid,text,text,text,text,boolean)') IS NULL
     OR to_regprocedure('public.bmg_beta_percurso_agir(text,text,uuid,text,text)') IS NULL
     OR to_regclass('public.bmg_beta_alteracoes_ativos') IS NULL OR to_regclass('public.bmg_beta_plantas') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 3» e o «BMG 4» (20270169200000 e 20270169500000).';
  END IF;
  IF to_regclass('public.bmg_beta_portal_ligacoes') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END;
$guardas$;

-- ---------- 1. A ligação do cliente ----------
CREATE TABLE public.bmg_beta_portal_ligacoes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id        uuid NOT NULL,
  codigo_resumo     text NOT NULL UNIQUE,
  ate               timestamptz NOT NULL,
  revogada_em       timestamptz NULL,
  ultima_visita_em  timestamptz NULL,
  visitas           integer NOT NULL DEFAULT 0,
  criada_por        uuid NULL DEFAULT auth.uid(),
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_portal_ligacoes_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX bmg_beta_portal_ligacoes_viva_key ON public.bmg_beta_portal_ligacoes (cliente_id) WHERE revogada_em IS NULL;
CREATE INDEX bmg_beta_portal_ligacoes_org_idx ON public.bmg_beta_portal_ligacoes (organization_id);
CREATE INDEX bmg_beta_portal_ligacoes_cliente_idx ON public.bmg_beta_portal_ligacoes (cliente_id, organization_id);
COMMENT ON TABLE public.bmg_beta_portal_ligacoes IS 'BMG Beta: a ligação de cada cliente ao seu portal. O código nunca fica na base, só o resumo.';

ALTER TABLE public.bmg_beta_portal_ligacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_portal_ligacoes FROM PUBLIC, anon, authenticated;
-- o resumo do código não sai para o ecrã
GRANT SELECT (id, organization_id, cliente_id, ate, revogada_em, ultima_visita_em, visitas, created_at) ON public.bmg_beta_portal_ligacoes TO authenticated;
GRANT ALL ON public.bmg_beta_portal_ligacoes TO service_role;
CREATE POLICY bmg_beta_portal_ligacoes_ler ON public.bmg_beta_portal_ligacoes FOR SELECT TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id));

CREATE FUNCTION public.bmg_beta_portal_link(p_cliente uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org    uuid;
  v_codigo text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  SELECT c.organization_id INTO v_org FROM public.bmg_beta_clientes c WHERE c.id = p_cliente AND c.deleted_at IS NULL FOR UPDATE;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services cria a ligação do cliente.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.bmg_beta_portal_ligacoes SET revogada_em = now() WHERE cliente_id = p_cliente AND revogada_em IS NULL;
  INSERT INTO public.bmg_beta_portal_ligacoes (organization_id, cliente_id, codigo_resumo, ate, criada_por)
  VALUES (v_org, p_cliente, encode(sha256(convert_to(v_codigo, 'UTF8')), 'hex'), now() + interval '365 days', auth.uid());
  RETURN v_codigo;
END;
$function$;

CREATE FUNCTION public.bmg_beta_portal_desligar(p_cliente uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT c.organization_id INTO v_org FROM public.bmg_beta_clientes c WHERE c.id = p_cliente;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services desliga o portal do cliente.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.bmg_beta_portal_ligacoes SET revogada_em = now() WHERE cliente_id = p_cliente AND revogada_em IS NULL;
  RETURN FOUND;
END;
$function$;

-- A ligação de um código, se ainda estiver viva. Sem linha: código errado, velho ou desligado (não se diz qual).
CREATE FUNCTION public.bmg_beta_portal_do_codigo(p_codigo text)
RETURNS SETOF public.bmg_beta_portal_ligacoes LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT l.* FROM public.bmg_beta_portal_ligacoes l
    JOIN public.bmg_beta_clientes c ON c.id = l.cliente_id AND c.deleted_at IS NULL
   WHERE p_codigo ~ '^[0-9a-f]{64}$' AND l.codigo_resumo = encode(sha256(convert_to(p_codigo, 'UTF8')), 'hex')
     AND l.revogada_em IS NULL AND l.ate > now() AND public.org_modulo_ativo(l.organization_id, 'bmg_crm')
$function$;

-- ---------- 2. O que o cliente vê ----------
CREATE FUNCTION public.bmg_beta_portal_ver(p_codigo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l      public.bmg_beta_portal_ligacoes%ROWTYPE;
  v_eds  uuid[];
  v_de   timestamptz := now() - interval '190 days';
  v_ate  timestamptz := now() + interval '35 days';
BEGIN
  SELECT * INTO l FROM public.bmg_beta_portal_do_codigo(p_codigo);
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'BMS401: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  -- as visitas da equipa não contam, e recarregar a página também não
  IF NOT public.bmg_beta_membro(l.organization_id) THEN
    UPDATE public.bmg_beta_portal_ligacoes SET visitas = visitas + 1, ultima_visita_em = now()
     WHERE id = l.id AND (ultima_visita_em IS NULL OR ultima_visita_em < now() - interval '15 minutes');
  END IF;
  SELECT coalesce(array_agg(e.id), '{}') INTO v_eds FROM public.bmg_beta_edificios e WHERE e.cliente_id = l.cliente_id AND e.deleted_at IS NULL;

  RETURN jsonb_build_object(
    'org', l.organization_id, 'cliente_id', l.cliente_id, 'ate', l.ate,
    'empresa', (SELECT o.name FROM public.anew_organizations o WHERE o.id = l.organization_id),
    'clientes', (SELECT jsonb_agg(jsonb_build_object('id', c.id, 'organization_id', c.organization_id, 'nome', c.nome, 'nif', c.nif, 'morada_faturacao', c.morada_faturacao,
        'contacto_nome', c.contacto_nome, 'contacto_email', c.contacto_email, 'contacto_telefone', c.contacto_telefone, 'tem_avenca', c.tem_avenca))
      FROM public.bmg_beta_clientes c WHERE c.id = l.cliente_id),
    'edificios', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'organization_id', e.organization_id, 'cliente_id', e.cliente_id, 'nome', e.nome,
        'sigla', e.sigla, 'morada', e.morada, 'latitude', e.latitude, 'longitude', e.longitude, 'created_at', e.created_at))
      FROM public.bmg_beta_edificios e WHERE e.id = ANY (v_eds)), '[]'::jsonb),
    'ativos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'organization_id', a.organization_id, 'edificio_id', a.edificio_id, 'codigo', a.codigo,
        'nome', a.nome, 'tipo', a.tipo, 'categoria', a.categoria, 'subcategoria', a.subcategoria, 'piso', a.piso, 'espaco_id', a.espaco_id, 'pos_x', a.pos_x, 'pos_y', a.pos_y, 'pos_z', a.pos_z,
        'incluido_contrato', a.incluido_contrato, 'criticidade', a.criticidade, 'estado', a.estado, 'marca', a.marca, 'modelo', a.modelo,
        'fim_garantia', a.fim_garantia, 'inspecao_obrigatoria', a.inspecao_obrigatoria, 'proxima_inspecao', a.proxima_inspecao,
        'uso', a.uso, 'area_m2', a.area_m2, 'tipo_posto', a.tipo_posto, 'horario', a.horario, 'negocio_id', a.negocio_id, 'created_at', a.created_at))
      FROM (SELECT x.* FROM public.bmg_beta_ativos x WHERE x.edificio_id = ANY (v_eds) AND x.deleted_at IS NULL ORDER BY x.nome LIMIT 5000) a), '[]'::jsonb),
    -- só para saber que equipamentos esperam por orçamento: nem títulos, nem valores, nem notas
    'negocios', coalesce((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'organization_id', n.organization_id, 'cliente_id', n.cliente_id, 'edificio_id', n.edificio_id, 'fase', n.fase))
      FROM public.bmg_beta_negocios n WHERE n.cliente_id = l.cliente_id AND n.edificio_id = ANY (v_eds) AND n.deleted_at IS NULL), '[]'::jsonb),
    'contratos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', k.id, 'organization_id', k.organization_id, 'cliente_id', k.cliente_id, 'titulo', k.titulo,
        'estado', k.estado, 'data_inicio', k.data_inicio, 'data_fim', k.data_fim, 'tem_avenca', k.tem_avenca, 'valor_avenca', k.valor_avenca,
        'periodicidade_pagamento', k.periodicidade_pagamento, 'assinado_em', k.assinado_em))
      FROM public.bmg_beta_contratos k WHERE k.cliente_id = l.cliente_id AND k.estado <> 'rascunho' AND k.deleted_at IS NULL), '[]'::jsonb),
    'rotinas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'organization_id', r.organization_id, 'contrato_id', r.contrato_id, 'edificio_id', r.edificio_id,
        'ativo_id', r.ativo_id, 'servico', r.servico, 'nome', r.nome, 'frequencia', r.frequencia, 'dias_semana', r.dias_semana, 'hora_inicio', r.hora_inicio,
        'duracao_min', r.duracao_min, 'data_inicio', r.data_inicio, 'data_fim', r.data_fim, 'ativa', r.ativa))
      FROM public.bmg_beta_rotinas r JOIN public.bmg_beta_contratos k ON k.id = r.contrato_id AND k.estado <> 'rascunho' AND k.deleted_at IS NULL
     WHERE r.edificio_id = ANY (v_eds) AND r.deleted_at IS NULL), '[]'::jsonb),
    'pedidos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'organization_id', p.organization_id, 'cliente_id', p.cliente_id, 'edificio_id', p.edificio_id,
        'ativo_id', p.ativo_id, 'tipo', p.tipo, 'servico', p.servico, 'titulo', p.titulo,
        -- o que a equipa escreveu num pedido interno é para a equipa
        'descricao', CASE WHEN p.origem = 'portal' THEN p.descricao END, 'origem', p.origem, 'estado', p.estado,
        -- o valor só depois de a BMG o enviar
        'valor_proposto', CASE WHEN p.estado IN ('proposta_enviada', 'aceite', 'tarefa_criada') THEN p.valor_proposto END,
        'destino', p.destino, 'motivo_recusa', p.motivo_recusa, 'fotos', '[]'::jsonb, 'tarefa_id', p.tarefa_id, 'pre_visualizacao', p.pre_visualizacao,
        'resposta_pre_visualizacao', p.resposta_pre_visualizacao, 'respondido_em', p.respondido_em, 'created_at', p.created_at, 'updated_at', p.updated_at))
      FROM (SELECT x.* FROM public.bmg_beta_pedidos x WHERE x.cliente_id = l.cliente_id AND x.deleted_at IS NULL ORDER BY x.created_at DESC LIMIT 500) p), '[]'::jsonb),
    'tarefas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'organization_id', t.organization_id, 'cliente_id', t.cliente_id, 'edificio_id', t.edificio_id,
        'ativo_id', t.ativo_id, 'origem', t.origem, 'rotina_id', t.rotina_id, 'pedido_id', t.pedido_id, 'servico', t.servico, 'titulo', t.titulo,
        'inicio_previsto', t.inicio_previsto, 'duracao_min', t.duracao_min, 'estado', t.estado, 'checkin_em', t.checkin_em, 'checkout_em', t.checkout_em))
      FROM (SELECT x.* FROM public.bmg_beta_tarefas x WHERE x.cliente_id = l.cliente_id AND x.edificio_id = ANY (v_eds) AND x.deleted_at IS NULL
               AND x.inicio_previsto BETWEEN v_de AND v_ate ORDER BY x.inicio_previsto DESC LIMIT 6000) t), '[]'::jsonb),
    'avaliacoes', coalesce((SELECT jsonb_agg(jsonb_build_object('tarefa_id', v.tarefa_id, 'organization_id', v.organization_id, 'edificio_id', v.edificio_id, 'estrelas', v.estrelas,
        'comentario', v.comentario, 'pre_visualizacao', v.pre_visualizacao, 'created_at', v.created_at))
      FROM public.bmg_beta_avaliacoes v WHERE v.edificio_id = ANY (v_eds) AND v.created_at > v_de), '[]'::jsonb),
    'alteracoes', coalesce((SELECT jsonb_agg(jsonb_build_object('id', q.id, 'organization_id', q.organization_id, 'edificio_id', q.edificio_id, 'ativo_id', q.ativo_id, 'acao', q.acao,
        'dados', q.dados, 'nota', q.nota, 'estado', q.estado, 'motivo_recusa', q.motivo_recusa, 'pre_visualizacao', q.pre_visualizacao,
        'created_at', q.created_at, 'decidido_em', q.decidido_em))
      FROM (SELECT x.* FROM public.bmg_beta_alteracoes_ativos x WHERE x.edificio_id = ANY (v_eds) AND x.deleted_at IS NULL ORDER BY x.created_at DESC LIMIT 300) q), '[]'::jsonb),
    'faturas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'organization_id', f.organization_id, 'cliente_id', f.cliente_id, 'contrato_id', f.contrato_id, 'descricao', f.descricao,
        'periodo_inicio', f.periodo_inicio, 'periodo_fim', f.periodo_fim, 'valor', f.valor, 'iva_taxa', f.iva_taxa, 'total', f.total, 'vencimento', f.vencimento,
        'estado', f.estado, 'pagamento_avisado_em', f.pagamento_avisado_em, 'paga_em', f.paga_em, 'documento', f.documento))
      FROM public.bmg_beta_faturas f WHERE f.cliente_id = l.cliente_id AND f.estado <> 'anulada'), '[]'::jsonb),
    'percursos', coalesce((SELECT jsonb_agg(public.bmg_beta_percurso_interno(p.id) ORDER BY p.created_at DESC)
      FROM public.bmg_beta_propostas p JOIN public.bmg_beta_negocios n ON n.id = p.negocio_id AND n.deleted_at IS NULL
     WHERE p.cliente_id = l.cliente_id AND p.estado <> 'substituida'), '[]'::jsonb));
END;
$function$;

CREATE FUNCTION public.bmg_beta_portal_planta(p_codigo text, p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l public.bmg_beta_portal_ligacoes%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.bmg_beta_portal_do_codigo(p_codigo);
  IF l.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = p_edificio AND e.cliente_id = l.cliente_id AND e.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMS401: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object('dados', p.dados, 'versao', p.versao) FROM public.bmg_beta_plantas p WHERE p.edificio_id = p_edificio);
END;
$function$;

-- ---------- 3. Os miolos sem a parte de quem chama ----------
-- Iguais ao que já corria; quem os chama já confirmou quem é. Ninguém os chama de fora.
CREATE FUNCTION public.bmg_beta_percurso_agir_interno(p_acao text, p_proposta uuid, p_nome text, p_motivo text, p_equipa boolean, p_codigo_por uuid, p_codigo_em timestamptz)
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
    IF p.estado <> 'enviada' THEN
      RAISE EXCEPTION 'BMS201: esta proposta já foi respondida.' USING ERRCODE = '23514';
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

  ELSIF p_acao = 'assinar' THEN
    SELECT * INTO k FROM public.bmg_beta_contratos WHERE proposta_id = p.id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND OR k.estado <> 'por_assinar' THEN
      RAISE EXCEPTION 'BMS202: este contrato não está à espera de assinatura.' USING ERRCODE = '23514';
    END IF;
    IF length(v_nome) < 3 THEN
      RAISE EXCEPTION 'BMS202: escreva o seu nome completo para assinar.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_contratos SET estado = 'assinado', assinado_em = now(), assinado_nome = v_nome, assinado_por = auth.uid(),
           assinado_pre_visualizacao = p_equipa, assinado_codigo_por = p_codigo_por,
           assinado_codigo_em = p_codigo_em, assinado_resumo = encode(sha256(convert_to(k.conteudo::text, 'UTF8')), 'hex') WHERE id = k.id;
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

CREATE OR REPLACE FUNCTION public.bmg_beta_percurso_agir(p_acao text, p_codigo text DEFAULT NULL, p_proposta uuid DEFAULT NULL, p_nome text DEFAULT NULL, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_id  uuid;
  p     public.bmg_beta_propostas%ROWTYPE;
BEGIN
  v_id := CASE WHEN p_codigo IS NOT NULL THEN public.bmg_beta_proposta_do_codigo(p_codigo) ELSE p_proposta END;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'BMS204: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  -- a ligação passa a abrir a proposta corrigida: quem tem a página aberta na antiga não responde à nova sem a ver
  IF p_codigo IS NOT NULL AND p_proposta IS DISTINCT FROM v_id THEN
    RAISE EXCEPTION 'BMS201: esta proposta foi atualizada. Veja a nova antes de responder.' USING ERRCODE = '23514';
  END IF;
  SELECT q.* INTO p FROM public.bmg_beta_propostas q WHERE q.id = v_id;
  IF p.id IS NULL OR (p_codigo IS NULL AND NOT public.bmg_beta_pode_editar(p.organization_id)) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para responder a esta proposta.' USING ERRCODE = '42501';
  END IF;
  -- com a ligação também se confirma se é alguém da equipa: a resposta fica marcada
  RETURN public.bmg_beta_percurso_agir_interno(p_acao, v_id, p_nome, p_motivo, p_codigo IS NULL OR public.bmg_beta_membro(p.organization_id),
    CASE WHEN p_codigo IS NOT NULL THEN p.codigo_criado_por END, CASE WHEN p_codigo IS NOT NULL THEN p.codigo_criado_em END);
END;
$function$;

CREATE FUNCTION public.bmg_beta_objeto_registar_interno(p_edificio uuid, p_objeto text, p_nome text, p_categoria text, p_subcategoria text, p_portal boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e          public.bmg_beta_edificios%ROWTYPE;
  v_dados    jsonb;
  v_piso     integer;
  v_lugar    integer;
  v_nivel    integer;
  o          jsonb;
  v_nome     text := btrim(coalesce(p_nome, ''));
  v_rot      integer;
  v_negocio  uuid;
  v_novo     boolean := false;
  v_ativo    uuid;
BEGIN
  SELECT * INTO e FROM public.bmg_beta_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMS104: sem permissão para registar equipamentos neste edifício.' USING ERRCODE = '42501';
  END IF;
  IF length(v_nome) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'BMS304: o equipamento precisa de um nome (até 120 letras).' USING ERRCODE = '23514';
  END IF;

  -- tranca a planta: dois toques no mesmo objeto, ou dois registos ao mesmo tempo, passam um de cada vez
  SELECT p.dados INTO v_dados FROM public.bmg_beta_plantas p WHERE p.edificio_id = e.id FOR UPDATE;
  SELECT n.i - 1, q.i - 1, (n.v ->> 'nivel')::integer, q.v INTO v_piso, v_lugar, v_nivel, o
    FROM jsonb_array_elements(v_dados -> 'pisos') WITH ORDINALITY AS n(v, i)
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(n.v -> 'objetos') = 'array' THEN n.v -> 'objetos' ELSE '[]'::jsonb END) WITH ORDINALITY AS q(v, i)
   WHERE q.v ->> 'id' = p_objeto LIMIT 1;
  IF o IS NULL THEN
    RAISE EXCEPTION 'BMS305: este objeto já não está no desenho. Pode já estar registado: atualize a página.' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(o -> 'x') IS DISTINCT FROM 'number' OR jsonb_typeof(o -> 'z') IS DISTINCT FROM 'number'
     OR abs((o ->> 'x')::numeric) > 300 OR abs((o ->> 'z')::numeric) > 300 OR v_nivel IS NULL OR v_nivel NOT BETWEEN -5 AND 60 THEN
    RAISE EXCEPTION 'BMS304: a posição deste objeto não se consegue ler.' USING ERRCODE = '23514';
  END IF;
  v_rot := CASE WHEN o ->> 'rot' IN ('90', '180', '270') THEN (o ->> 'rot')::integer ELSE 0 END;

  -- o orçamento em aberto deste edifício, se houver; com a proposta já enviada abre-se outro, para não mudar o que o cliente está a ver
  SELECT x.id INTO v_negocio FROM public.bmg_beta_negocios x
   WHERE x.edificio_id = e.id AND x.fase IN ('lead', 'qualificacao', 'orcamento') AND x.deleted_at IS NULL
   ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE;
  IF v_negocio IS NULL THEN
    INSERT INTO public.bmg_beta_negocios (organization_id, cliente_id, edificio_id, origem, titulo, contacto_nome, contacto_email, contacto_telefone, servicos, fase)
    SELECT e.organization_id, c.id, e.id, 'edificio', left('Equipamentos: ' || e.nome, 200), c.contacto_nome, c.contacto_email, c.contacto_telefone, ARRAY['manutencao'], 'orcamento'
      FROM public.bmg_beta_clientes c WHERE c.id = e.cliente_id
    RETURNING id INTO v_negocio;
    v_novo := true;
  ELSE
    UPDATE public.bmg_beta_negocios SET servicos = array_append(servicos, 'manutencao') WHERE id = v_negocio AND NOT ('manutencao' = ANY (servicos));
  END IF;

  INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo, categoria, subcategoria, piso, pos_x, pos_z, incluido_contrato, negocio_id, objeto_3d, registo_previsao)
  VALUES (e.organization_id, e.id, v_nome, 'equipamento', nullif(left(btrim(coalesce(p_categoria, '')), 80), ''), nullif(left(btrim(coalesce(p_subcategoria, '')), 80), ''),
          -- o piso escreve-se pelo nome, como na ficha e no ecrã (nomeDoNivel em regrasConstrucao.ts)
          CASE WHEN v_nivel = 0 THEN 'RC' WHEN v_nivel = -1 THEN 'Cave' WHEN v_nivel < 0 THEN 'Cave ' || (-v_nivel) ELSE 'Piso ' || v_nivel END,
          round((o ->> 'x')::numeric, 2), round((o ->> 'z')::numeric, 2), false, v_negocio, left(coalesce(o ->> 'modelo', '') || ' ' || p_objeto, 120), coalesce(p_portal, false))
  RETURNING id INTO v_ativo;

  v_dados := v_dados #- ARRAY['pisos', v_piso::text, 'objetos', v_lugar::text];
  IF v_rot <> 0 THEN
    v_dados := jsonb_set(v_dados, '{rotacoes}', (CASE WHEN jsonb_typeof(v_dados -> 'rotacoes') = 'object' THEN v_dados -> 'rotacoes' ELSE '{}'::jsonb END) || jsonb_build_object(v_ativo::text, v_rot));
  END IF;
  UPDATE public.bmg_beta_plantas SET dados = v_dados WHERE edificio_id = e.id;

  RETURN jsonb_build_object('ativo_id', v_ativo, 'negocio_id', v_negocio, 'negocio_novo', v_novo);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_objeto_registar(p_edificio uuid, p_objeto text, p_nome text, p_categoria text DEFAULT NULL, p_subcategoria text DEFAULT NULL, p_portal boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NOT coalesce((SELECT public.bmg_beta_pode_editar(e.organization_id) FROM public.bmg_beta_edificios e WHERE e.id = p_edificio AND e.deleted_at IS NULL), false) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para registar equipamentos neste edifício.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_objeto_registar_interno(p_edificio, p_objeto, p_nome, p_categoria, p_subcategoria, p_portal);
END;
$function$;

-- ---------- 4. O que o cliente faz ----------
CREATE FUNCTION public.bmg_beta_portal_agir(p_codigo text, p_acao text, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l          public.bmg_beta_portal_ligacoes%ROWTYPE;
  d          jsonb := coalesce(p_dados, '{}'::jsonb);
  v_equipa   boolean;
  v_ed       uuid;
  v_ativo    uuid;
  v_id       uuid;
  pd         public.bmg_beta_pedidos%ROWTYPE;
  v_dados    jsonb;
  v_versao   integer;
  v_pisos    jsonb;
  v_n        integer;
BEGIN
  SELECT * INTO l FROM public.bmg_beta_portal_do_codigo(p_codigo);
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'BMS401: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(d) <> 'object' THEN
    RAISE EXCEPTION 'BMS402: não se percebeu o pedido.' USING ERRCODE = '22023';
  END IF;
  -- alguém da equipa a experimentar pela ligação: fica marcado, como na pré-visualização
  v_equipa := public.bmg_beta_membro(l.organization_id);

  -- o edifício e o ativo, quando vêm, têm de ser deste cliente
  v_ed := nullif(d ->> 'edificio_id', '')::uuid;
  v_ativo := nullif(d ->> 'ativo_id', '')::uuid;
  IF v_ativo IS NOT NULL THEN
    SELECT a.edificio_id INTO v_id FROM public.bmg_beta_ativos a WHERE a.id = v_ativo AND a.deleted_at IS NULL;
    IF v_id IS NULL OR (v_ed IS NOT NULL AND v_ed <> v_id) THEN
      RAISE EXCEPTION 'BMS403: este equipamento não está na sua lista.' USING ERRCODE = '42501';
    END IF;
    v_ed := v_id;
  END IF;
  IF v_ed IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = v_ed AND e.cliente_id = l.cliente_id AND e.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMS403: este edifício não está na sua lista.' USING ERRCODE = '42501';
  END IF;

  -- uma ligação que foi parar a mãos erradas não enche a BMG de pedidos
  IF p_acao IN ('pedido', 'alteracao', 'registar') THEN
    PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_portal:' || l.cliente_id::text));
    SELECT (SELECT count(*) FROM public.bmg_beta_pedidos x WHERE x.cliente_id = l.cliente_id AND x.origem = 'portal' AND x.created_at > now() - interval '1 day')
         + (SELECT count(*) FROM public.bmg_beta_alteracoes_ativos x JOIN public.bmg_beta_edificios e ON e.id = x.edificio_id WHERE e.cliente_id = l.cliente_id AND x.created_at > now() - interval '1 day')
         + (SELECT count(*) FROM public.bmg_beta_ativos x JOIN public.bmg_beta_edificios e ON e.id = x.edificio_id WHERE e.cliente_id = l.cliente_id AND x.objeto_3d IS NOT NULL AND x.created_at > now() - interval '1 day')
      INTO v_n;
    IF v_n >= 60 THEN
      RAISE EXCEPTION 'BMS404: já fez muitos pedidos hoje. Fale com a BMG Services ou tente amanhã.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_acao = 'pedido' THEN
    IF v_ed IS NULL THEN
      RAISE EXCEPTION 'BMS402: escolha o edifício.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_beta_pedidos (organization_id, cliente_id, edificio_id, ativo_id, tipo, servico, titulo, descricao, origem, estado, pre_visualizacao)
    VALUES (l.organization_id, l.cliente_id, v_ed, v_ativo, d ->> 'tipo', nullif(d ->> 'servico', ''), btrim(coalesce(d ->> 'titulo', '')),
            nullif(btrim(coalesce(d ->> 'descricao', '')), ''), 'portal', 'recebido', v_equipa)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id);

  ELSIF p_acao = 'responder' THEN
    SELECT * INTO pd FROM public.bmg_beta_pedidos x WHERE x.id = (d ->> 'pedido_id')::uuid AND x.cliente_id = l.cliente_id AND x.deleted_at IS NULL FOR UPDATE;
    IF pd.id IS NULL OR pd.estado <> 'proposta_enviada' OR pd.valor_proposto IS DISTINCT FROM (d ->> 'valor')::numeric THEN
      RETURN NULL;  -- mudou entretanto: o ecrã atualiza e diz
    END IF;
    IF coalesce((d ->> 'aceitar')::boolean, false) THEN
      UPDATE public.bmg_beta_pedidos SET estado = 'aceite',
             destino = CASE WHEN pd.tipo = 'rotina_nova' AND EXISTS (SELECT 1 FROM public.bmg_beta_contratos k WHERE k.cliente_id = l.cliente_id AND k.estado = 'ativo' AND k.tem_avenca AND k.deleted_at IS NULL)
                            THEN 'avenca' ELSE 'fatura' END,
             resposta_pre_visualizacao = v_equipa, respondido_por = auth.uid(), respondido_em = now() WHERE id = pd.id;
    ELSE
      UPDATE public.bmg_beta_pedidos SET estado = 'recusado', motivo_recusa = left(btrim(coalesce(d ->> 'motivo', '')), 1000),
             resposta_pre_visualizacao = v_equipa, respondido_por = auth.uid(), respondido_em = now() WHERE id = pd.id;
    END IF;
    RETURN jsonb_build_object('id', pd.id);

  ELSIF p_acao = 'avaliar' THEN
    v_id := (d ->> 'tarefa_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas t WHERE t.id = v_id AND t.cliente_id = l.cliente_id AND t.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'BMS403: este serviço não está na sua lista.' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.bmg_beta_avaliacoes (tarefa_id, organization_id, edificio_id, estrelas, comentario, pre_visualizacao)
    SELECT t.id, t.organization_id, t.edificio_id, (d ->> 'estrelas')::smallint, nullif(left(btrim(coalesce(d ->> 'comentario', '')), 500), ''), v_equipa
      FROM public.bmg_beta_tarefas t WHERE t.id = v_id
    ON CONFLICT (tarefa_id) DO UPDATE SET estrelas = excluded.estrelas, comentario = excluded.comentario;
    RETURN jsonb_build_object('tarefa_id', v_id);

  ELSIF p_acao = 'alteracao' THEN
    IF v_ed IS NULL THEN
      RAISE EXCEPTION 'BMS402: escolha o edifício.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_beta_alteracoes_ativos (organization_id, edificio_id, ativo_id, acao, dados, nota, pre_visualizacao)
    VALUES (l.organization_id, v_ed, v_ativo, d ->> 'acao', coalesce(d -> 'dados', '{}'::jsonb), nullif(left(btrim(coalesce(d ->> 'nota', '')), 500), ''), v_equipa)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id);

  ELSIF p_acao = 'planta' THEN
    -- o cliente só decora: do que mandou aproveitam-se os objetos de cada piso e as rotações. As salas, as paredes, as portas,
    -- as escadas, o telhado e os pisos ficam os que a BMG desenhou, mande ele o que mandar.
    SELECT p.dados, p.versao INTO v_dados, v_versao FROM public.bmg_beta_plantas p WHERE p.edificio_id = v_ed FOR UPDATE;
    IF v_dados IS NULL OR v_versao IS DISTINCT FROM (d ->> 'versao')::integer THEN
      RETURN NULL;  -- outra pessoa guardou primeiro
    END IF;
    IF jsonb_typeof(d #> '{dados,pisos}') IS DISTINCT FROM 'array' OR octet_length(d::text) > 2000000 THEN
      RAISE EXCEPTION 'BMS402: não se conseguiu ler o desenho.' USING ERRCODE = '23514';
    END IF;
    SELECT jsonb_agg(b.v || jsonb_build_object('objetos', coalesce((
             SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', o.v -> 'id', 'modelo', o.v -> 'modelo', 'x', o.v -> 'x', 'z', o.v -> 'z', 'rot', o.v -> 'rot', 'cor', o.v -> 'cor')) ORDER BY o.i)
               FROM jsonb_array_elements(d #> '{dados,pisos}') AS n(v)
              CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(n.v -> 'objetos') = 'array' THEN n.v -> 'objetos' ELSE '[]'::jsonb END) WITH ORDINALITY AS o(v, i)
              WHERE n.v -> 'nivel' = b.v -> 'nivel' AND o.i <= 1500 AND jsonb_typeof(o.v -> 'id') = 'string' AND jsonb_typeof(o.v -> 'modelo') = 'string'
                AND length(o.v ->> 'id') <= 60 AND length(o.v ->> 'modelo') <= 80
                AND jsonb_typeof(o.v -> 'x') = 'number' AND jsonb_typeof(o.v -> 'z') = 'number'), '[]'::jsonb)) ORDER BY b.i)
      INTO v_pisos FROM jsonb_array_elements(v_dados -> 'pisos') WITH ORDINALITY AS b(v, i);
    v_dados := jsonb_set(v_dados, '{pisos}', coalesce(v_pisos, '[]'::jsonb));
    IF jsonb_typeof(d #> '{dados,rotacoes}') = 'object' THEN
      v_dados := jsonb_set(v_dados, '{rotacoes}', coalesce((
        SELECT jsonb_object_agg(r.key, r.value) FROM jsonb_each(d #> '{dados,rotacoes}') r JOIN public.bmg_beta_ativos a ON a.id::text = r.key AND a.edificio_id = v_ed
         WHERE r.value IN ('0'::jsonb, '90'::jsonb, '180'::jsonb, '270'::jsonb)), '{}'::jsonb));
    END IF;
    UPDATE public.bmg_beta_plantas SET dados = v_dados WHERE edificio_id = v_ed RETURNING versao INTO v_versao;
    RETURN jsonb_build_object('versao', v_versao);

  ELSIF p_acao = 'mover' THEN
    IF v_ativo IS NULL OR NOT coalesce(abs((d ->> 'x')::numeric) <= 300 AND abs((d ->> 'z')::numeric) <= 300, false) THEN
      RAISE EXCEPTION 'BMS402: não se percebeu o sítio.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_ativos SET pos_x = round((d ->> 'x')::numeric, 2), pos_z = round((d ->> 'z')::numeric, 2) WHERE id = v_ativo;
    RETURN jsonb_build_object('id', v_ativo);

  ELSIF p_acao = 'registar' THEN
    IF v_ed IS NULL THEN
      RAISE EXCEPTION 'BMS402: escolha o edifício.' USING ERRCODE = '23514';
    END IF;
    RETURN public.bmg_beta_objeto_registar_interno(v_ed, d ->> 'objeto', d ->> 'nome', d ->> 'categoria', d ->> 'subcategoria', v_equipa);

  ELSIF p_acao = 'percurso' THEN
    v_id := (d ->> 'proposta')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_propostas p WHERE p.id = v_id AND p.cliente_id = l.cliente_id AND p.estado <> 'substituida') THEN
      RAISE EXCEPTION 'BMS201: esta proposta foi atualizada. Veja a nova antes de responder.' USING ERRCODE = '23514';
    END IF;
    RETURN public.bmg_beta_percurso_agir_interno(d ->> 'acao', v_id, d ->> 'nome', d ->> 'motivo', v_equipa, l.criada_por, l.created_at);
  END IF;
  RAISE EXCEPTION 'BMS402: ação desconhecida.' USING ERRCODE = '22023';
END;
$function$;

-- ---------- 5. As ordens diretas ----------
DO $origem$
DECLARE
  v_nome text;
BEGIN
  SELECT c.conname INTO STRICT v_nome FROM pg_constraint c
   WHERE c.conrelid = 'public.bmg_beta_tarefas'::regclass AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%origem%avaria%';
  EXECUTE format('ALTER TABLE public.bmg_beta_tarefas DROP CONSTRAINT %I', v_nome);
END;
$origem$;
ALTER TABLE public.bmg_beta_tarefas
  ADD CONSTRAINT bmg_beta_tarefas_origem_check CHECK (origem IN ('rotina', 'pedido', 'avaria', 'ordem')),
  ADD COLUMN recebida_em timestamptz NULL;
COMMENT ON COLUMN public.bmg_beta_tarefas.recebida_em IS 'Quando o técnico abriu a ordem no telemóvel. Volta a vazio se a tarefa mudar de técnico.';

CREATE FUNCTION public.bmg_beta_trg_tarefas_recebida()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.tecnico_pessoa_id IS DISTINCT FROM OLD.tecnico_pessoa_id THEN
    NEW.recebida_em := NULL;
  ELSIF current_user IN ('authenticated', 'anon') THEN
    NEW.recebida_em := OLD.recebida_em;  -- só o próprio técnico, pelo botão
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_tarefas_recebida BEFORE UPDATE ON public.bmg_beta_tarefas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_tarefas_recebida();

CREATE FUNCTION public.bmg_beta_tarefa_recebida(p_tarefa uuid)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_em timestamptz;
BEGIN
  -- só o técnico da tarefa: a equipa que a abre não conta como vista
  UPDATE public.bmg_beta_tarefas t SET recebida_em = now()
   WHERE t.id = p_tarefa AND t.recebida_em IS NULL AND t.estado = 'atribuida' AND t.deleted_at IS NULL AND public.bmg_beta_membro(t.empresa_responsavel_id)
     AND EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                  WHERE pc.pessoa_id = t.tecnico_pessoa_id AND pc.estado = 'activa' AND u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL)
  RETURNING t.recebida_em INTO v_em;
  RETURN v_em;
END;
$function$;

CREATE FUNCTION public.bmg_beta_ordem_dar(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  d          jsonb := coalesce(p_dados, '{}'::jsonb);
  e          public.bmg_beta_edificios%ROWTYPE;
  pd         public.bmg_beta_pedidos%ROWTYPE;
  v_ativo    public.bmg_beta_ativos%ROWTYPE;
  v_inicio   timestamptz := (d ->> 'inicio')::timestamptz;
  v_duracao  integer := (d ->> 'duracao_min')::integer;
  v_pessoa   uuid := nullif(d ->> 'pessoa_id', '')::uuid;
  v_servico  text := nullif(d ->> 'servico', '');
  v_id       uuid;
BEGIN
  SELECT * INTO e FROM public.bmg_beta_edificios WHERE id = (d ->> 'edificio_id')::uuid AND deleted_at IS NULL;
  IF e.id IS NULL OR NOT public.bmg_beta_pode_editar(e.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services dá ordens de trabalho.' USING ERRCODE = '42501';
  END IF;
  IF v_inicio IS NULL OR v_inicio < now() - interval '1 day' OR v_duracao IS NULL OR v_duracao NOT BETWEEN 5 AND 1440 THEN
    RAISE EXCEPTION 'BMS105: indique a hora de início e uma duração entre 5 minutos e 24 horas.' USING ERRCODE = '23514';
  END IF;
  IF nullif(d ->> 'ativo_id', '') IS NOT NULL THEN
    SELECT * INTO v_ativo FROM public.bmg_beta_ativos WHERE id = (d ->> 'ativo_id')::uuid AND edificio_id = e.id AND deleted_at IS NULL FOR UPDATE;
    IF v_ativo.id IS NULL THEN
      RAISE EXCEPTION 'BMS004: o equipamento já não está neste edifício.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF nullif(d ->> 'pedido_id', '') IS NOT NULL THEN
    -- a resposta a um pedido do cliente: o pedido anda sozinho até à tarefa. Se já é um orçamento, espera-se pela resposta dele.
    SELECT * INTO pd FROM public.bmg_beta_pedidos WHERE id = (d ->> 'pedido_id')::uuid AND deleted_at IS NULL FOR UPDATE;
    IF pd.id IS NULL OR pd.cliente_id <> e.cliente_id OR (pd.edificio_id IS NOT NULL AND pd.edificio_id <> e.id) THEN
      RAISE EXCEPTION 'BMS106: este pedido não é deste edifício.' USING ERRCODE = '23514';
    END IF;
    IF pd.estado NOT IN ('recebido', 'em_analise', 'incluido', 'aceite') THEN
      RAISE EXCEPTION 'BMS106: este pedido está «%»: ainda não pode passar a ordem.', public.bmg_beta_nome_estado(pd.estado) USING ERRCODE = '23514';
    END IF;
    IF pd.estado = 'recebido' THEN
      UPDATE public.bmg_beta_pedidos SET estado = 'em_analise' WHERE id = pd.id;
    END IF;
    IF pd.estado IN ('recebido', 'em_analise') THEN
      UPDATE public.bmg_beta_pedidos SET estado = 'incluido' WHERE id = pd.id;
    END IF;
    UPDATE public.bmg_beta_pedidos SET edificio_id = e.id, servico = coalesce(v_servico, servico) WHERE id = pd.id;
    v_id := public.bmg_beta_pedido_criar_tarefa(pd.id, v_inicio, v_duracao);
    UPDATE public.bmg_beta_tarefas SET titulo = coalesce(nullif(btrim(coalesce(d ->> 'titulo', '')), ''), titulo),
           descricao = coalesce(nullif(btrim(coalesce(d ->> 'descricao', '')), ''), descricao) WHERE id = v_id;
  ELSE
    v_servico := coalesce(v_servico, CASE v_ativo.tipo WHEN 'espaco' THEN 'limpeza' WHEN 'posto' THEN 'concierge' ELSE 'manutencao' END);
    INSERT INTO public.bmg_beta_tarefas (organization_id, cliente_id, edificio_id, ativo_id, origem, servico, titulo, descricao, empresa_responsavel_id, inicio_previsto, duracao_min, estado)
    VALUES (e.organization_id, e.cliente_id, e.id, v_ativo.id, CASE WHEN v_ativo.estado IN ('avaria', 'reparacao') THEN 'avaria' ELSE 'ordem' END, v_servico,
            btrim(coalesce(d ->> 'titulo', '')), nullif(btrim(coalesce(d ->> 'descricao', '')), ''),
            coalesce(v_ativo.empresa_responsavel_id, (SELECT h.child_org_id FROM public.anew_hierarchy h
               JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio = v_servico
              WHERE h.parent_org_id = e.organization_id AND lower(h.relationship_type) = 'parent_of' LIMIT 1)),
            v_inicio, v_duracao, 'por_atribuir')
    RETURNING id INTO v_id;
  END IF;

  -- ocupado ou ausente: a mensagem é a de sempre e não fica nada a meio
  IF v_pessoa IS NOT NULL THEN
    PERFORM public.bmg_beta_atribuir_tarefa(v_id, v_pessoa);
  END IF;
  -- com a ordem dada, o cliente vê que já se está a tratar
  UPDATE public.bmg_beta_ativos a SET estado = 'reparacao'
    FROM public.bmg_beta_tarefas t WHERE t.id = v_id AND a.id = t.ativo_id AND a.estado = 'avaria' AND t.servico = 'manutencao';
  RETURN v_id;
END;
$function$;

-- Fecha a tarefa (com as regras de sempre) e diz como ficou o equipamento.
CREATE FUNCTION public.bmg_beta_tarefa_fechar(p_tarefa uuid, p_notas text, p_fotos text[], p_resolvido boolean DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  PERFORM public.bmg_beta_tarefa_checkout(p_tarefa, p_notas, p_fotos);
  IF p_resolvido IS NOT NULL THEN
    UPDATE public.bmg_beta_ativos a SET estado = CASE WHEN p_resolvido THEN 'ok' ELSE 'avaria' END
      FROM public.bmg_beta_tarefas t
     WHERE t.id = p_tarefa AND a.id = t.ativo_id AND a.tipo = 'equipamento' AND a.estado IN ('avaria', 'reparacao', 'ok');
  END IF;
END;
$function$;

-- ---------- 6. Permissões ----------
REVOKE ALL ON FUNCTION public.bmg_beta_portal_do_codigo(text), public.bmg_beta_percurso_agir_interno(text, uuid, text, text, boolean, uuid, timestamptz),
  public.bmg_beta_objeto_registar_interno(uuid, text, text, text, text, boolean), public.bmg_beta_trg_tarefas_recebida() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_portal_link(uuid), public.bmg_beta_portal_desligar(uuid), public.bmg_beta_ordem_dar(jsonb),
  public.bmg_beta_tarefa_recebida(uuid), public.bmg_beta_tarefa_fechar(uuid, text, text[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_portal_link(uuid), public.bmg_beta_portal_desligar(uuid), public.bmg_beta_ordem_dar(jsonb),
  public.bmg_beta_tarefa_recebida(uuid), public.bmg_beta_tarefa_fechar(uuid, text, text[], boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_beta_portal_ver(text), public.bmg_beta_portal_planta(text, uuid), public.bmg_beta_portal_agir(text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bmg_beta_portal_ver(text), public.bmg_beta_portal_planta(text, uuid), public.bmg_beta_portal_agir(text, text, jsonb) TO anon, authenticated, service_role;

-- ---------- 7. Ensaio com dados inventados, desfeito no fim ----------
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_cli uuid; v_cli2 uuid; v_ed uuid; v_ed2 uuid; v_at uuid; v_at2 uuid; v_cod text; v_cod2 text; r jsonb; v_id uuid; v_ped uuid; v_ok boolean; v_txt text;
  v_neg uuid; v_prop uuid;
  v_manut jsonb := '{"linhas":[{"servico":"manutencao","descricao":"Ensaio","valor":90}],"periodicidade":"Mensal","condicoes":"Ensaio"}';
BEGIN
  SELECT m.organization_id, u.auth_user_id INTO v_org, v_user
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'E0: não há ninguém na BMG Services para o ensaio.'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO PORTAL A') RETURNING id INTO v_cli;
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO PORTAL B') RETURNING id INTO v_cli2;
    INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla) VALUES (v_org, v_cli, 'Ensaio A', 'ENSPA') RETURNING id INTO v_ed;
    INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla) VALUES (v_org, v_cli2, 'Ensaio B', 'ENSPB') RETURNING id INTO v_ed2;
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo, estado, notas) VALUES (v_org, v_ed, 'Ensaio AC', 'equipamento', 'avaria', 'SEGREDO') RETURNING id INTO v_at;
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo) VALUES (v_org, v_ed2, 'Ensaio AC B', 'equipamento') RETURNING id INTO v_at2;
    INSERT INTO public.bmg_beta_plantas (edificio_id, organization_id, dados) VALUES (v_ed, v_org,
      '{"v":1,"pisos":[{"nivel":0,"salas":[{"id":"s1","larg":5,"prof":4}],"objetos":[{"id":"tv1","modelo":"k_televisao","x":2.5,"z":0.5,"rot":90}]}]}');
    v_cod := public.bmg_beta_portal_link(v_cli);
    v_cod2 := public.bmg_beta_portal_link(v_cli);

    -- o cliente, sem sessão
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_ver(v_cod); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E1: a ligação antiga continuou a abrir'; END IF;
    r := public.bmg_beta_portal_ver(v_cod2);
    IF jsonb_array_length(r -> 'edificios') <> 1 OR jsonb_array_length(r -> 'ativos') <> 1 OR r::text LIKE '%SEGREDO%' OR r::text LIKE '%' || v_ed2::text || '%' THEN RAISE EXCEPTION 'E2: o portal mostra o que não devia'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_planta(v_cod2, v_ed2); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E3: abriu o desenho de outro cliente'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_agir(v_cod2, 'pedido', jsonb_build_object('ativo_id', v_at2, 'tipo', 'avaria', 'titulo', 'x')); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E4: pediu para o equipamento de outro cliente'; END IF;

    v_ped := (public.bmg_beta_portal_agir(v_cod2, 'pedido', jsonb_build_object('edificio_id', v_ed, 'ativo_id', v_at, 'tipo', 'avaria', 'servico', 'manutencao', 'titulo', 'Não arrefece')) ->> 'id')::uuid;
    IF (SELECT p.pre_visualizacao FROM public.bmg_beta_pedidos p WHERE p.id = v_ped) THEN RAISE EXCEPTION 'E5: o pedido do cliente ficou como da equipa'; END IF;

    -- decorar: muda os objetos e não muda as salas
    r := public.bmg_beta_portal_agir(v_cod2, 'planta', jsonb_build_object('edificio_id', v_ed, 'versao', 1, 'dados',
      '{"v":1,"pisos":[{"nivel":0,"salas":[],"objetos":[{"id":"tv1","modelo":"k_televisao","x":1,"z":1,"rot":0},{"id":"c1","modelo":"cadeira","x":2,"z":2,"rot":0,"mau":"x"}]},{"nivel":1,"salas":[],"objetos":[]}]}'::jsonb));
    SELECT jsonb_array_length(p.dados -> 'pisos') || ' ' || jsonb_array_length(p.dados #> '{pisos,0,salas}') || ' ' || jsonb_array_length(p.dados #> '{pisos,0,objetos}') || ' ' || (p.dados::text LIKE '%mau%')
      INTO v_txt FROM public.bmg_beta_plantas p WHERE p.edificio_id = v_ed;
    IF v_txt IS DISTINCT FROM '1 1 2 false' OR (r ->> 'versao')::integer <> 2 THEN RAISE EXCEPTION 'E6: decorar mudou o que não devia: %', v_txt; END IF;
    r := public.bmg_beta_portal_agir(v_cod2, 'registar', jsonb_build_object('edificio_id', v_ed, 'objeto', 'tv1', 'nome', 'Televisão'));
    IF r ->> 'ativo_id' IS NULL THEN RAISE EXCEPTION 'E7: não registou o equipamento'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_ordem_dar(jsonb_build_object('edificio_id', v_ed, 'titulo', 'x', 'inicio', now(), 'duracao_min', 30)); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E8: o cliente deu uma ordem'; END IF;

    -- o supervisor responde ao pedido com uma ordem
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_id := public.bmg_beta_ordem_dar(jsonb_build_object('edificio_id', v_ed, 'pedido_id', v_ped, 'titulo', 'Ver o AC', 'inicio', now() + interval '1 hour', 'duracao_min', 60));
    SELECT t.origem || ' ' || t.estado || ' ' || p.estado || ' ' || a.estado INTO v_txt FROM public.bmg_beta_tarefas t JOIN public.bmg_beta_pedidos p ON p.id = t.pedido_id JOIN public.bmg_beta_ativos a ON a.id = t.ativo_id WHERE t.id = v_id;
    IF v_txt IS DISTINCT FROM 'avaria por_atribuir tarefa_criada reparacao' THEN RAISE EXCEPTION 'E9: %', v_txt; END IF;
    v_id := public.bmg_beta_ordem_dar(jsonb_build_object('edificio_id', v_ed, 'titulo', 'Arrumar a sala', 'servico', 'limpeza', 'inicio', now() + interval '3 hours', 'duracao_min', 30));
    IF (SELECT t.origem FROM public.bmg_beta_tarefas t WHERE t.id = v_id) <> 'ordem' THEN RAISE EXCEPTION 'E10: a ordem não ficou como ordem'; END IF;

    -- a venda pelo portal: propor, aceitar, assinar, avisar que pagou, tudo com o código do cliente
    SELECT n.id INTO v_neg FROM public.bmg_beta_negocios n WHERE n.edificio_id = v_ed;
    v_prop := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_manut);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    PERFORM public.bmg_beta_portal_agir(v_cod2, 'percurso', jsonb_build_object('acao', 'aceitar', 'proposta', v_prop, 'nome', 'Cliente de Ensaio'));
    PERFORM public.bmg_beta_portal_agir(v_cod2, 'percurso', jsonb_build_object('acao', 'assinar', 'proposta', v_prop, 'nome', 'Cliente de Ensaio'));
    r := public.bmg_beta_portal_agir(v_cod2, 'percurso', jsonb_build_object('acao', 'avisar_pagamento', 'proposta', v_prop));
    IF r #>> '{contrato,estado}' IS DISTINCT FROM 'assinado' OR (r #>> '{contrato,pre_visualizacao}')::boolean OR r #>> '{fatura,pagamento_avisado_em}' IS NULL THEN RAISE EXCEPTION 'E11: %', r; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_contratos k WHERE k.proposta_id = v_prop AND k.assinado_codigo_por = v_user) THEN RAISE EXCEPTION 'E12: a assinatura não guardou de quem veio a ligação'; END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    PERFORM public.bmg_beta_portal_desligar(v_cli);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_portal_ver(v_cod2); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E13: o portal desligado continuou a abrir'; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_clientes WHERE nome LIKE 'ENSAIO PORTAL %') THEN RAISE EXCEPTION 'E14: o ensaio deixou dados'; END IF;
END;
$ensaio$;

DO $verificar$
BEGIN
  IF has_function_privilege('anon', 'public.bmg_beta_portal_link(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_ordem_dar(jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_tarefa_fechar(uuid,text,text[],boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_objeto_registar(uuid,text,text,text,text,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_portal_do_codigo(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_objeto_registar_interno(uuid,text,text,text,text,boolean)', 'EXECUTE')
     OR has_table_privilege('anon', 'public.bmg_beta_portal_ligacoes', 'SELECT')
     OR has_column_privilege('authenticated', 'public.bmg_beta_portal_ligacoes', 'codigo_resumo', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_beta_portal_ligacoes', 'INSERT')
     OR NOT has_function_privilege('anon', 'public.bmg_beta_portal_ver(text)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.bmg_beta_percurso_agir(text,text,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões não ficaram como deviam.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
