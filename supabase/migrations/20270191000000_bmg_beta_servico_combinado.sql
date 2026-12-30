-- ==============================================================================
-- 20270191000000 — BMG Beta: serviços novos e ajustes de avença já combinados com quem é cliente (30/12/2026)
-- ==============================================================================
-- Pedido: juntar serviços a um cliente ativo para faturar, e ajustar a avença, com a mesma estrutura do levantamento do Pipeline.
-- O orçamento é o mesmo. No fim escolhe-se: vai para o portal (como sempre), ou já está combinado com o cliente. Neste caso:
-- 1. a proposta fica guardada como aceite, com o nome de quem disse que sim, e quem da equipa o escreveu;
-- 2. o contrato fica logo ativo, sem assinatura, e diz isso mesmo (combinado_em, combinado_por, combinado_nome);
-- 3. a cobrança começa no primeiro dia do serviço. Num ajuste, o contrato antigo acaba na véspera e as rotinas passam para o novo.
-- Só serve a quem já tem um contrato a decorrer: um cliente novo continua a assinar e a pagar primeiro.
-- Não apaga nem altera dados.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_unica_marcar(uuid)') IS NULL THEN RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 58» (o trabalho de uma só vez).'; END IF;
  IF to_regprocedure('public.bmg_beta_cobrancas_gerar_base(uuid)') IS NULL THEN RAISE EXCEPTION 'G2: falta correr primeiro o «BMG 59» (quem trouxe e os aumentos).'; END IF;
  IF to_regprocedure('public.bmg_beta_servico_combinado(uuid,jsonb,text)') IS NOT NULL THEN RAISE EXCEPTION 'G3: esta migração já correu.'; END IF;
END;
$guardas$;

ALTER TABLE public.bmg_beta_contratos
  ADD COLUMN combinado_em    timestamptz NULL,
  ADD COLUMN combinado_nome  text NULL CHECK (combinado_nome IS NULL OR length(combinado_nome) <= 200),
  ADD COLUMN combinado_por   uuid NULL;
COMMENT ON COLUMN public.bmg_beta_contratos.combinado_em IS 'O contrato começou sem assinatura, porque a equipa já o tinha combinado com quem é cliente. combinado_nome: quem do cliente disse que sim.';

-- só a função abaixo escreve isto: à mão, fica o que lá estava
CREATE FUNCTION public.bmg_beta_trg_contrato_combinado()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF coalesce(current_setting('bmg_beta.fluxo', true), '') = 'sim' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.combinado_em := NULL; NEW.combinado_nome := NULL; NEW.combinado_por := NULL;
  ELSE
    NEW.combinado_em := OLD.combinado_em; NEW.combinado_nome := OLD.combinado_nome; NEW.combinado_por := OLD.combinado_por;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_contratos_combinado BEFORE INSERT OR UPDATE ON public.bmg_beta_contratos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_contrato_combinado();

/* O orçamento passa a contrato ativo, sem esperar pelo portal. Tudo ou nada. Devolve o contrato. */
CREATE FUNCTION public.bmg_beta_servico_combinado(p_negocio uuid, p_dados jsonb, p_quem text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  n           public.bmg_beta_negocios%ROWTYPE;
  k           public.bmg_beta_contratos%ROWTYPE;
  v_hoje      date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_quem      text := left(btrim(coalesce(p_quem, '')), 200);
  v_proposta  uuid;
  v_iva       numeric;
  v_unica     boolean;
BEGIN
  SELECT * INTO n FROM public.bmg_beta_negocios WHERE id = p_negocio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT coalesce(public.bmg_beta_pode_editar(n.organization_id), false) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services pode fazer isto.' USING ERRCODE = '42501';
  END IF;
  IF length(regexp_replace(v_quem, '\s', '', 'g')) < 3 THEN
    RAISE EXCEPTION 'BMS648: escreve o nome de quem disse que sim, do lado do cliente.' USING ERRCODE = '23514';
  END IF;
  IF n.cliente_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_contratos c WHERE c.cliente_id = n.cliente_id AND c.organization_id = n.organization_id
       AND c.estado IN ('ativo', 'suspenso') AND c.deleted_at IS NULL AND (c.data_fim IS NULL OR c.data_fim >= v_hoje)) THEN
    RAISE EXCEPTION 'BMS648: só dá para quem já tem um contrato a decorrer. A um cliente novo, envia a proposta para o portal.' USING ERRCODE = '23514';
  END IF;
  -- a mudança marcada no contrato antigo ficava a meio
  IF n.renova_contrato_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_beta_aumentos a WHERE a.contrato_id = n.renova_contrato_id AND a.aplicado_em IS NULL) THEN
    RAISE EXCEPTION 'BMS646: há uma mudança da avença marcada. Tira-a primeiro, no cartão do contrato.' USING ERRCODE = '23514';
  END IF;

  -- um trabalho de uma só vez não substitui uma avença: acabava com ela
  IF n.renova_contrato_id IS NOT NULL AND p_dados ->> 'periodicidade' = 'Única' THEN
    RAISE EXCEPTION 'BMS648: uma avença não se troca por um trabalho de uma só vez. Usa «Juntar serviço».' USING ERRCODE = '23514';
  END IF;

  -- as mesmas verificações de sempre: as linhas, a soma, as datas e o levantamento
  v_proposta := public.bmg_beta_proposta_enviar(p_negocio, n.cliente_id, NULL, p_dados);
  PERFORM public.bmg_beta_percurso_agir_interno('aceitar', v_proposta, v_quem, NULL, true, NULL, NULL);
  SELECT * INTO STRICT k FROM public.bmg_beta_contratos WHERE proposta_id = v_proposta AND deleted_at IS NULL FOR UPDATE;
  SELECT p.iva_taxa, p.periodicidade = 'Única' INTO STRICT v_iva, v_unica FROM public.bmg_beta_propostas p WHERE p.id = v_proposta;

  -- passa pelo «assinado» para os equipamentos novos entrarem no contrato, como na venda
  PERFORM set_config('bmg_beta.fluxo', 'sim', true);
  UPDATE public.bmg_beta_contratos SET estado = 'assinado', combinado_em = now(), combinado_nome = v_quem, combinado_por = auth.uid() WHERE id = k.id;
  UPDATE public.bmg_beta_contratos SET estado = 'ativo', cobranca_desde = CASE WHEN v_unica THEN NULL ELSE k.data_inicio END WHERE id = k.id;
  PERFORM set_config('bmg_beta.fluxo', '', true);

  IF v_unica THEN
    PERFORM public.bmg_beta_unica_marcar(k.id);
    SELECT * INTO STRICT k FROM public.bmg_beta_contratos WHERE id = k.id;
    INSERT INTO public.bmg_beta_faturas (organization_id, cliente_id, contrato_id, descricao, periodo_inicio, periodo_fim, valor, iva_taxa, vencimento)
    VALUES (k.organization_id, k.cliente_id, k.id, left(k.titulo, 300), k.data_inicio, k.data_fim, k.valor_avenca, v_iva, greatest(v_hoje, k.data_fim) + 8);
  ELSE
    UPDATE public.bmg_beta_clientes SET tem_avenca = true WHERE id = k.cliente_id AND NOT tem_avenca;
  END IF;
  UPDATE public.bmg_beta_negocios SET fase = 'em_servico' WHERE id = n.id;
  -- num ajuste, o contrato antigo acaba na véspera. Se ainda falta mais de um mês, trata disso a tarefa da noite
  PERFORM public.bmg_beta_renovacao_seguir(k.id);
  IF NOT v_unica THEN
    PERFORM public.bmg_beta_cobrancas_gerar_interno(k.organization_id);
  END IF;
  RETURN k.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_trg_contrato_combinado() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_servico_combinado(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_servico_combinado(uuid, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
