-- ============================================================
-- 20270136700000 importar_venda_fechada
-- ============================================================
-- 9/12/2026 (Importar obra, teste do MD 1586): uma venda fechada FORA da Olyvia (o contrato já assinado em papel, ou uma venda
-- direta sem contrato) entra pelo «Importar obra» dos Negócios. A gravação normal (neg_guardar_negocio) não aceita a proposta nem
-- assina o contrato (só o portal decide, 20270123000000), e o negócio 1113 ficou na fase Negócio, com o orçamento em rascunho e o
-- contrato em draft.
--
-- neg_importar_venda_fechada(org, negócio, assinado, documento) (SECURITY DEFINER):
--   - exige negocios.orcamento.editar, negocios.proposta.decidir e negocios.contrato.editar na organização (fn_cat_exigir);
--   - só num negócio da Emylia, em aberto, não anulado, desta organização;
--   - a versão atual do orçamento (sem adenda) passa a aceite (accepted_at agora); venda_direta = NOT assinado;
--   - com assinado: o contrato principal mais recente (draft, pending_signature ou changes_requested) passa a signed, com
--     signature_reference «IMPORTADO · <ficheiro do contrato assinado>» (o ficheiro fica nos Documentos; signature_method fica vazio:
--     o check só aceita sms / digital / desenho);
--     signed_by_name = o nome da pessoa do negócio. Sem contrato na base, recusa (grava-se o negócio primeiro).
--     A prova é a assinatura da empresa (P3), com quem importa, só se puder assinar contratos (fn_pode_assinar_contratos); sem ela,
--     o negócio fica aberto com o alerta «sem prova» e alguém que assine contratos faz «Marcar como assinado».
--   - a fase passa à mínima dos documentos (fn_neg_fase_minima: 5, porque a obra fica com as Operações à parte, 20270136800000).
--   - o ganho e a fase seguem os gatilhos de sempre (fn_neg_decidir_negocio pelos estados dos documentos).
-- O contexto de auditoria fica com quem importou e a origem 'importacao'.
-- Sem tabelas nem colunas novas.
--
-- Reversão: DROP FUNCTION IF EXISTS public.neg_importar_venda_fechada(uuid, uuid, boolean, text);
-- ============================================================
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.neg_importar_venda_fechada(p_org uuid, p_negocio_id uuid, p_assinado boolean, p_documento text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user uuid := public.fn_cat_exigir(p_org, 'negocios.orcamento.editar');
  v_neg  negocios%ROWTYPE;
  v_q    uuid;
  v_q_estado text;
  v_c    uuid;
  v_c_status text;
  v_nome text;
  v_doc  text := left(btrim(coalesce(p_documento, '')), 200);
  v_empresa boolean := false;
  v_quem text;
BEGIN
  PERFORM public.fn_cat_exigir(p_org, 'negocios.proposta.decidir');
  PERFORM public.fn_cat_exigir(p_org, 'negocios.contrato.editar');
  IF p_assinado IS NULL THEN
    RAISE EXCEPTION 'Falta dizer se o contrato vem assinado.' USING ERRCODE = '22023';
  END IF;
  IF p_assinado AND v_doc = '' THEN
    RAISE EXCEPTION 'Falta o ficheiro do contrato assinado.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_neg FROM negocios
   WHERE id = p_negocio_id AND organization_id = p_org AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'O negócio não existe nesta organização.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT coalesce(v_neg.fluxo_emylia, false) THEN
    RAISE EXCEPTION 'Só um negócio dos Negócios da Olyvia se importa assim.' USING ERRCODE = '22023';
  END IF;
  IF v_neg.estado <> 'aberto' OR v_neg.anulado_em IS NOT NULL THEN
    RAISE EXCEPTION 'O negócio % já não está em aberto.', v_neg.numero USING ERRCODE = '22023';
  END IF;

  SELECT q.id, q.estado INTO v_q, v_q_estado FROM quotes q
   WHERE q.negocio_id = p_negocio_id AND q.deleted_at IS NULL AND q.adenda_id IS NULL
   ORDER BY q.versao DESC NULLS LAST, q.created_at DESC
   LIMIT 1
   FOR UPDATE;
  IF v_q IS NULL THEN
    RAISE EXCEPTION 'O orçamento do negócio % ainda não está na base: grave o negócio e tente outra vez.', v_neg.numero USING ERRCODE = 'P0002';
  END IF;

  SELECT coalesce(nullif(btrim(e.display_name), ''), v_neg.titulo) INTO v_nome FROM anew_entities e WHERE e.id = v_neg.entity_id;

  PERFORM public.set_audit_context(v_user, 'importacao');

  IF p_assinado THEN
    SELECT c.id, c.status INTO v_c, v_c_status FROM client_contracts c
     WHERE c.negocio_id = p_negocio_id AND c.deleted_at IS NULL AND c.adenda_id IS NULL
     ORDER BY c.versao DESC NULLS LAST, c.created_at DESC
     LIMIT 1
     FOR UPDATE;
    IF v_c IS NULL THEN
      RAISE EXCEPTION 'O contrato do negócio % ainda não está na base: grave o negócio e tente outra vez.', v_neg.numero USING ERRCODE = 'P0002';
    END IF;
    IF v_c_status NOT IN ('draft', 'pending_signature', 'changes_requested', 'signed') THEN
      RAISE EXCEPTION 'O contrato do negócio % está «%»: não se dá como assinado.', v_neg.numero, v_c_status USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_q_estado <> 'aceite' THEN
    IF v_q_estado NOT IN ('rascunho', 'enviado') THEN
      RAISE EXCEPTION 'O orçamento do negócio % está «%»: não se dá como aceite.', v_neg.numero, v_q_estado USING ERRCODE = '22023';
    END IF;
    UPDATE quotes SET estado = 'aceite', accepted_at = now(), enviado_em = coalesce(enviado_em, now()),
                      venda_direta = NOT p_assinado, updated_at = now()
     WHERE id = v_q;
  END IF;

  IF p_assinado AND v_c_status <> 'signed' THEN
    -- a prova do contrato em papel é a assinatura da empresa (P3 de fn_neg_prova_contrato, como o «Marcar como assinado»): só com
    -- quem pode assinar contratos pela empresa (fn_pode_assinar_contratos, a regra de rpc_contra_assinar_contrato). Sem ela o contrato
    -- fica assinado pelo cliente, sem prova, e o negócio continua aberto com o alerta «sem prova» (fn_neg_decidir_negocio)
    v_empresa := public.fn_pode_assinar_contratos(v_user, p_org);
    SELECT nullif(btrim(u.name), '') INTO v_quem FROM anew_users u WHERE u.id = v_user;
    UPDATE client_contracts SET
      status = 'signed', quote_id = v_q,
      -- signature_method só aceita sms / digital / desenho (client_contracts_signature_method_check): fica vazio, como em todos os
      -- contratos da base; a referência diz que foi importado e de que ficheiro
      signature_reference = 'IMPORTADO · ' || v_doc,
      signature_date = now(), accepted_at = now(), signed_by_name = v_nome,
      status_changed_by = v_user, status_changed_at = now(),
      company_signature_date = CASE WHEN v_empresa THEN now() ELSE company_signature_date END,
      company_signed_by_id   = CASE WHEN v_empresa THEN v_user ELSE company_signed_by_id END,
      company_signed_by_name = CASE WHEN v_empresa THEN coalesce(v_quem, 'Importado') ELSE company_signed_by_name END,
      contract_body_frozen_html = NULL, contract_frozen_at = NULL, updated_at = now()
     WHERE id = v_c;
  END IF;

  -- 20270136800000 (Rúben, 9/12: «o módulo de operações à parte, que não depende de tudo o que vem antes»): a obra importada fica com as
  -- Operações à parte (o plano, o arranque e o auto não esperam pelo Financeiro nem pelo contrato). Antes da fase: a fase mínima lê-o.
  UPDATE negocios SET ops_independente = true, updated_at = now() WHERE id = p_negocio_id;
  -- a fase que os documentos dão (5 com as Operações à parte; 4 com a proposta aceite), como neg_guardar_negocio faria na próxima
  -- gravação; o ganho vem no fim da transação, pelo gatilho adiado do contrato (fn_neg_fecho_contrato_trg)
  UPDATE negocios SET fase = greatest(coalesce(fase, 0), public.fn_neg_fase_minima(id)), updated_at = now() WHERE id = p_negocio_id;

  SELECT * INTO v_neg FROM negocios WHERE id = p_negocio_id;
  RETURN jsonb_build_object('negocio', v_neg.numero, 'fase', v_neg.fase, 'orcamento', v_q, 'contrato', v_c,
    'assinado_empresa', v_empresa, 'ganho_esperado', p_assinado AND v_empresa);
END;
$function$;

COMMENT ON FUNCTION public.neg_importar_venda_fechada(uuid, uuid, boolean, text) IS
  'Importar obra (9/12/2026): venda fechada fora da Olyvia. Dá a versão atual do orçamento como aceite e, com o contrato assinado em papel, o contrato principal como assinado (signature_reference «IMPORTADO · ficheiro»). Exige negocios.orcamento.editar, proposta.decidir e contrato.editar.';
REVOKE ALL ON FUNCTION public.neg_importar_venda_fechada(uuid, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_importar_venda_fechada(uuid, uuid, boolean, text) TO authenticated;
