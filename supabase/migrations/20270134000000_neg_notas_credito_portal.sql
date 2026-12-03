-- ============================================================
-- 20270134000000 — Negócio: notas de crédito com PDF no portal do cliente e registo de abertura
-- ============================================================
-- Pedido 03/12/2026 (aprovado): nos Pagamentos do negócio, «+ Registar nota de crédito» (número no Eticadata, valor sem IVA, motivo,
--   PDF obrigatório), só com uma fatura já registada. O PDF vai para o portal do cliente; quando o cliente o abre ou baixa, fica
--   registado (primeira vez, última e quantas) e quem registou a nota recebe um aviso.
-- Sem tabelas, colunas nem tipos novos:
--   · negocio_respostas, chave 'nc_lista': a lista das notas (JSON). Só neg_nc_registar a escreve.
--   · negocio_respostas, chaves 'nc_aberta_<id do documento>': a abertura pelo cliente (JSON). Só portal_nc_aberta as escreve.
--   · documents: o PDF, ligado ao contrato do negócio, visible_to_client = true (como «Enviar um documento ao cliente»).
-- O que faz:
--   1. fn_neg_nc_chave(text): as chaves acima.
--   2. neg_guardar_negocio (parte da definição viva, md5 d694d297e17b79cb612d82cb173f4141): o apagar/inserir das respostas deixa
--      de mexer nessas chaves (o ecrã grava o que leu; sem isto, uma gravação apagava a abertura ou a nota). Nada mais muda.
--   3. fn_documents_portal_exige_permissao: aceita também a linha que neg_nc_registar insere nesta transação (marcada com
--      set_config local com o id exato do documento). Para todo o resto a regra é a mesma (portal.manage ou negocios.proposta.enviar).
--   4. neg_nc_registar(...): exige negocios.registar_fatura no âmbito do negócio, uma fatura registada, o contrato do negócio e o
--      PDF no caminho do contrato; insere o documento e junta a nota a 'nc_lista'.
--   5. portal_nc_aberta(p_documento_id): só a conta de portal do cliente do negócio (fn_portal_msg_negocio, a mesma regra da
--      vista do portal); regista a abertura e, à primeira, avisa quem registou a nota (alert_settings como o client-portal-action).
--      Um documento que não é nota de crédito não faz nada.
-- Reversão: repor as duas funções alteradas pela definição anterior (sem as linhas «20270134000000»); DROP FUNCTION
--   neg_nc_registar, portal_nc_aberta, fn_neg_nc_chave; apagar as chaves nc_* de negocio_respostas se for preciso.
-- ============================================================
SET lock_timeout = '5s';

-- 1. As chaves da nota de crédito -----------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_neg_nc_chave(p_chave text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT coalesce(p_chave = 'nc_lista' OR p_chave LIKE 'nc\_aberta\_%', false)
$function$;

-- 2 e 3. Funções existentes: só as linhas da nota de crédito -------------------------
DO $patch$
DECLARE
  d0 text; d text;
  a_del text := 'DELETE FROM negocio_respostas WHERE negocio_id = p_negocio_id;';
  a_ins text := 'FROM jsonb_array_elements(public.fn_neg_lista(p_linhas->''respostas'')) x;';
  a_trg text := 'IF NOT (public.fn_cat_pode(NEW.organization_id, ''portal.manage'')';
  n int;
BEGIN
  d0 := pg_get_functiondef('public.neg_guardar_negocio(uuid,uuid,jsonb)'::regprocedure);
  IF position('fn_neg_nc_chave' IN d0) = 0 THEN
    IF md5(d0) <> 'd694d297e17b79cb612d82cb173f4141' THEN
      RAISE EXCEPTION 'Guarda: neg_guardar_negocio mudou desde a leitura (md5 diferente). Rever à mão.';
    END IF;
    n := (length(d0) - length(replace(d0, a_del, ''))) / length(a_del) * 10 + (length(d0) - length(replace(d0, a_ins, ''))) / length(a_ins);
    IF n <> 11 THEN RAISE EXCEPTION 'Guarda: neg_guardar_negocio sem os textos de referência (uma vez cada).'; END IF;
    d := replace(d0, a_del, 'DELETE FROM negocio_respostas WHERE negocio_id = p_negocio_id AND NOT public.fn_neg_nc_chave(campo_chave); -- 20270134000000: as notas de crédito e a abertura no portal ficam');
    d := replace(d, a_ins, 'FROM jsonb_array_elements(public.fn_neg_lista(p_linhas->''respostas'')) x WHERE NOT public.fn_neg_nc_chave(x->>''campo_chave''); -- 20270134000000');
    EXECUTE d;
  END IF;

  d0 := pg_get_functiondef('public.fn_documents_portal_exige_permissao()'::regprocedure);
  IF position('olyvia.nc_documento' IN d0) = 0 THEN
    IF (length(d0) - length(replace(d0, a_trg, ''))) / length(a_trg) <> 1 THEN
      RAISE EXCEPTION 'Guarda: fn_documents_portal_exige_permissao sem o texto de referência (uma vez).';
    END IF;
    d := replace(d0, a_trg,
      E'-- 20270134000000: o PDF da nota de crédito que neg_nc_registar insere (já verificou negocios.registar_fatura)\n'
      || E'  IF TG_OP = ''INSERT'' AND NEW.id::text = current_setting(''olyvia.nc_documento'', true) THEN\n    RETURN NEW;\n  END IF;\n  '
      || a_trg);
    EXECUTE d;
  END IF;
END
$patch$;

-- 4. Registar a nota de crédito -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.neg_nc_registar(p_org uuid, p_negocio_numero integer, p_numero text, p_valor numeric, p_motivo text,
                                                 p_caminho text, p_ficheiro text, p_tipo text DEFAULT NULL, p_tamanho bigint DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_neg public.negocios;
  v_ct uuid;
  v_doc uuid := gen_random_uuid();
  v_user uuid := public.current_business_user_id();
  v_nome text;
  v_num text := btrim(coalesce(p_numero, ''));
  v_lista jsonb;
  v_nota jsonb;
BEGIN
  IF NOT public.fn_cat_pode(p_org, 'negocios.registar_fatura') THEN
    RAISE EXCEPTION 'Sem permissão (negocios.registar_fatura) para registar a nota de crédito.' USING ERRCODE = 'CT001';
  END IF;
  SELECT * INTO v_neg FROM public.negocios WHERE organization_id = p_org AND numero = p_negocio_numero AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Negócio não encontrado nesta organização.' USING ERRCODE = 'NE003'; END IF;
  IF NOT public.fn_neg_no_ambito(v_neg, 'negocios.registar_fatura') THEN
    RAISE EXCEPTION 'Sem permissão (negocios.registar_fatura): este negócio está fora do seu âmbito.' USING ERRCODE = 'CT001';
  END IF;
  IF v_num = '' THEN RAISE EXCEPTION 'Escreva o número da nota de crédito.' USING ERRCODE = 'check_violation'; END IF;
  IF p_valor IS NULL OR p_valor <= 0 THEN RAISE EXCEPTION 'Indique o valor da nota de crédito (maior do que 0).' USING ERRCODE = 'check_violation'; END IF;
  IF coalesce(p_motivo, '') NOT IN ('retificacao', 'desconto', 'devolucao') THEN
    RAISE EXCEPTION 'Motivo inválido (retificação, desconto ou devolução).' USING ERRCODE = 'check_violation';
  END IF;
  IF v_neg.fatura_numero IS NULL AND NOT EXISTS (SELECT 1 FROM public.faturas f WHERE f.negocio_id = v_neg.id AND f.estado <> 'anulada') THEN
    RAISE EXCEPTION 'A nota de crédito corrige uma fatura: registe primeiro a fatura do negócio.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT c.id INTO v_ct FROM public.client_contracts c WHERE c.negocio_id = v_neg.id ORDER BY c.created_at DESC LIMIT 1;
  IF v_ct IS NULL THEN RAISE EXCEPTION 'O negócio não tem contrato: o PDF da nota de crédito liga-se ao contrato.' USING ERRCODE = 'check_violation'; END IF;
  IF coalesce(p_caminho, '') NOT LIKE p_org::text || '/contract/' || v_ct::text || '/%' OR p_caminho LIKE '%..%' THEN
    RAISE EXCEPTION 'Caminho do PDF inválido para este negócio.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce((SELECT r.valor::jsonb FROM public.negocio_respostas r
                    WHERE r.negocio_id = v_neg.id AND r.campo_chave = 'nc_lista' AND r.divisao = '' AND r.valor ~ '^\s*\['), '[]'::jsonb)
    INTO v_lista;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lista) e WHERE upper(e->>'numero') = upper(v_num)) THEN
    RAISE EXCEPTION 'A nota de crédito % já está registada neste negócio.', v_num USING ERRCODE = 'unique_violation';
  END IF;

  PERFORM set_config('olyvia.nc_documento', v_doc::text, true);
  INSERT INTO public.documents (id, organization_id, entity_type, entity_id, file_name, file_url, file_type, file_size, document_type,
                                notes, uploaded_by, visible_to_client)
  VALUES (v_doc, p_org, 'contract', v_ct, coalesce(nullif(btrim(p_ficheiro), ''), v_num || '.pdf'), p_caminho, p_tipo, p_tamanho, 'other',
          format('Nota de crédito %s do negócio %s', v_num, v_neg.numero), v_user, true);
  PERFORM set_config('olyvia.nc_documento', '', true);

  SELECT coalesce(u.name, u.email) INTO v_nome FROM public.anew_users u WHERE u.id = v_user;
  v_nota := jsonb_build_object('id', v_doc, 'numero', v_num, 'valor', round(p_valor, 2), 'motivo', p_motivo, 'doc', p_caminho,
                               'ficheiro', coalesce(nullif(btrim(p_ficheiro), ''), v_num || '.pdf'), 'em', now(),
                               'por', auth.uid(), 'porNome', v_nome);
  v_lista := v_lista || jsonb_build_array(v_nota);
  INSERT INTO public.negocio_respostas (organization_id, negocio_id, campo_chave, divisao, valor, sugerido, atualizado_por)
  VALUES (p_org, v_neg.id, 'nc_lista', '', v_lista::text, false, v_user)
  ON CONFLICT (negocio_id, campo_chave, divisao) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now(), atualizado_por = EXCLUDED.atualizado_por;
  RETURN jsonb_build_object('nota', v_nota, 'lista', v_lista);
END;
$function$;
REVOKE ALL ON FUNCTION public.neg_nc_registar(uuid, integer, text, numeric, text, text, text, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_nc_registar(uuid, integer, text, numeric, text, text, text, text, bigint) TO authenticated, service_role;

-- 5. O cliente abriu a nota no portal ------------------------------------------------
CREATE OR REPLACE FUNCTION public.portal_nc_aberta(p_documento_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_negid uuid;
  v_neg public.negocios;
  v_nota jsonb;
  v_ab jsonb;
  v_chave text := 'nc_aberta_' || p_documento_id::text;
  v_primeira boolean;
BEGIN
  IF p_documento_id IS NULL THEN RETURN NULL; END IF;
  -- o negócio da nota: o contrato do documento
  SELECT c.negocio_id INTO v_negid
    FROM public.documents dc JOIN public.client_contracts c ON c.id = dc.entity_id
   WHERE dc.id = p_documento_id AND dc.entity_type = 'contract' AND dc.visible_to_client;
  IF v_negid IS NULL THEN RETURN NULL; END IF;
  -- só a conta de portal do cliente do negócio (a mesma regra de portal_neg_vista)
  v_neg := public.fn_portal_msg_negocio(v_negid);
  SELECT e INTO v_nota
    FROM public.negocio_respostas r, jsonb_array_elements(CASE WHEN r.valor ~ '^\s*\[' THEN r.valor::jsonb ELSE '[]'::jsonb END) e
   WHERE r.negocio_id = v_neg.id AND r.campo_chave = 'nc_lista' AND r.divisao = '' AND e->>'id' = p_documento_id::text;
  IF v_nota IS NULL THEN RETURN NULL; END IF; -- não é uma nota de crédito

  SELECT CASE WHEN r.valor ~ '^\s*\{' THEN r.valor::jsonb END INTO v_ab
    FROM public.negocio_respostas r WHERE r.negocio_id = v_neg.id AND r.campo_chave = v_chave AND r.divisao = '';
  v_primeira := v_ab IS NULL;
  v_ab := jsonb_build_object('primeira', coalesce(v_ab->'primeira', to_jsonb(now())), 'ultima', now(),
                             'vezes', coalesce((v_ab->>'vezes')::int, 0) + 1);
  INSERT INTO public.negocio_respostas (organization_id, negocio_id, campo_chave, divisao, valor, sugerido)
  VALUES (v_neg.organization_id, v_neg.id, v_chave, '', v_ab::text, false)
  ON CONFLICT (negocio_id, campo_chave, divisao) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now();

  IF v_primeira AND (v_nota->>'por') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.alert_settings s WHERE s.organization_id = v_neg.organization_id
                       AND s.alert_type = 'client_viewed_credit_note' AND s.kind = 'notification' AND s.is_active = false) THEN
    INSERT INTO public.notifications (user_id, organization_id, type, kind, title, message, priority, entity_type, entity_id, data)
    VALUES ((v_nota->>'por')::uuid, v_neg.organization_id, 'client_viewed_credit_note', 'notification',
            format('Cliente abriu a nota de crédito %s', v_nota->>'numero'),
            format('O cliente abriu no portal a nota de crédito %s do negócio %s.', v_nota->>'numero', v_neg.numero),
            'low', 'negocio', v_neg.id,
            jsonb_build_object('negocio_id', v_neg.id, 'negocio_numero', v_neg.numero, 'documento_id', p_documento_id, 'numero', v_nota->>'numero'));
  END IF;
  RETURN v_ab;
END;
$function$;
REVOKE ALL ON FUNCTION public.portal_nc_aberta(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_nc_aberta(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
