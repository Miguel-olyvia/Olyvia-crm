-- ============================================================
-- 20270134200000 erp_toconline
-- ============================================================
-- 03/12/2026 (Rúben): a Eticadata sai e o grupo passa a faturar no TOConline. «No passo dos pagamentos, ligar a fatura e as várias
-- faturas e saber se já foi paga. Se houver uma forma mais direta do que a referência, emitir logo. Também as notas de crédito.»
--
-- O TOConline tem API (OAuth2) e é ele que certifica os documentos: a Olyvia pode pedir-lhe a fatura e a nota de crédito e ficar com o
-- número e o id. O pagamento lê-se no TOConline pelo servidor (a mesma verificação automática de 10 em 10 minutos que havia para a
-- Eticadata: pg_cron → erp-verificar-pagamentos → neg_erp_registar_leitura; só muda de onde vem a leitura).
--
--   1. erp_ligacoes: a ligação de cada organização ao TOConline (o estado, a empresa, quem ligou, o último erro). Sem segredos.
--      Lê-se no ecrã do Financeiro; escreve-se só pelas Edge Functions (service_role).
--   2. Os segredos (o cliente da API e os tokens OAuth) ficam no Vault, um por organização ('toconline:<org>'), lidos e gravados só
--      pelas Edge Functions (fn_erp_toc_ler / fn_erp_toc_gravar, service_role).
--   3. erp_oauth_pedidos: o «state» do OAuth (15 minutos), para o regresso do TOConline saber de que organização e de quem é.
--   4. erp_documentos: cada documento que a Olyvia pediu ao TOConline (fatura, fatura-recibo, nota de crédito), por negócio e chave.
--      Antes de emitir, a função procura aqui: o mesmo pedido outra vez (um duplo clique, a rede a falhar a meio) devolve o mesmo
--      documento em vez de emitir dois.
--   5. fn_neg_erp_valor_esperado: o valor com IVA que a base espera para a fatura de uma prestação (a mesma conta do
--      neg_registar_fatura). A função de emissão recusa um documento cujo total não bata com ele.
--   6. As mensagens da verificação automática deixam de dizer «Eticadata» (neg_erp_registar_leitura, troca de texto guardada sobre a
--      definição viva): dizem «no ERP» e o nome vem do campo 'erp' da leitura (TOConline ou Eticadata).
-- ============================================================
SET lock_timeout = '5s';

-- ------------------------------------------------------------------ 1. a ligação de cada organização
CREATE TABLE IF NOT EXISTS public.erp_ligacoes (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  erp             text NOT NULL DEFAULT 'toconline' CHECK (erp IN ('toconline')),
  estado          text NOT NULL DEFAULT 'por_ligar' CHECK (estado IN ('por_ligar', 'ligado', 'erro', 'desligado')),
  empresa         text,
  api_url         text,
  serie_ft        text,
  serie_nc        text,
  isencao         text CHECK (isencao IS NULL OR isencao ~ '^M[0-9]{2}$'),   -- o motivo das linhas a 0% (M31 ou M35, autoliquidação)
  configurado_por uuid REFERENCES public.anew_users(id) ON DELETE SET NULL,
  configurado_em  timestamptz,
  ligado_por      uuid REFERENCES public.anew_users(id) ON DELETE SET NULL,
  ligado_em       timestamptz,
  ultimo_erro     text,
  ultimo_erro_em  timestamptz,
  atualizado_em   timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.erp_ligacoes IS 'A ligação de cada organização ao ERP (TOConline): estado, empresa, quem ligou, último erro. Sem segredos (estão no Vault, toconline:<org>). Escrita só pelas Edge Functions. 20270134200000.';
ALTER TABLE public.erp_ligacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.erp_ligacoes FROM anon, authenticated;
GRANT SELECT ON public.erp_ligacoes TO authenticated;
DROP POLICY IF EXISTS erp_ligacoes_ler ON public.erp_ligacoes;
CREATE POLICY erp_ligacoes_ler ON public.erp_ligacoes FOR SELECT TO authenticated
  USING (public.is_system_admin_user((SELECT auth.uid()))
    OR public.has_anew_permission_in_org((SELECT auth.uid()), 'negocios.registar_fatura', organization_id)
    OR public.has_anew_permission_in_org((SELECT auth.uid()), 'negocios.validar_pagamento', organization_id));

-- ------------------------------------------------------------------ 2. os segredos no Vault
CREATE OR REPLACE FUNCTION public.fn_erp_toc_ler(p_org uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'vault' AS $$
  SELECT s.decrypted_secret::jsonb FROM vault.decrypted_secrets s WHERE s.name = 'toconline:' || p_org::text LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.fn_erp_toc_ler(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_erp_toc_ler(uuid) TO service_role;

-- p_dados junta-se ao que já lá está (só as chaves que vêm); um valor null apaga a chave.
CREATE OR REPLACE FUNCTION public.fn_erp_toc_gravar(p_org uuid, p_dados jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'vault' AS $$
DECLARE v_id uuid; v_antes jsonb; v_novo jsonb;
BEGIN
  IF p_org IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN RAISE EXCEPTION 'Pedido inválido.'; END IF;
  SELECT s.id, s.decrypted_secret::jsonb INTO v_id, v_antes FROM vault.decrypted_secrets s WHERE s.name = 'toconline:' || p_org::text LIMIT 1;
  v_novo := jsonb_strip_nulls(coalesce(v_antes, '{}'::jsonb) || p_dados);
  IF v_id IS NULL THEN
    PERFORM vault.create_secret(v_novo::text, 'toconline:' || p_org::text, 'TOConline: o cliente da API e os tokens OAuth desta organização (20270134200000).');
  ELSE
    PERFORM vault.update_secret(v_id, v_novo::text);
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.fn_erp_toc_gravar(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_erp_toc_gravar(uuid, jsonb) TO service_role;

-- ------------------------------------------------------------------ 3. o «state» do OAuth
CREATE TABLE IF NOT EXISTS public.erp_oauth_pedidos (
  estado          text PRIMARY KEY CHECK (char_length(estado) >= 32),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL,
  voltar_a        text,
  criado_em       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.erp_oauth_pedidos IS 'OAuth do TOConline: o state de cada pedido de ligação (vale 15 minutos). Só as Edge Functions. 20270134200000.';
ALTER TABLE public.erp_oauth_pedidos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.erp_oauth_pedidos FROM anon, authenticated;

-- ------------------------------------------------------------------ 4. os documentos pedidos ao ERP
CREATE TABLE IF NOT EXISTS public.erp_documentos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  negocio_id      uuid NOT NULL,
  -- a chave do pagamento no negócio: 'c:t1' (parcela do contrato), 'a:AD 2026/1027-1:0' (parcela de adenda), 'nc:<n>' (nota de crédito)
  chave           text NOT NULL CHECK (char_length(chave) BETWEEN 1 AND 120),
  tipo            text NOT NULL CHECK (tipo IN ('FT', 'FR', 'NC')),
  erp             text NOT NULL DEFAULT 'toconline',
  estado          text NOT NULL DEFAULT 'a_emitir' CHECK (estado IN ('a_emitir', 'emitido', 'erro')),
  erp_id          text,
  numero          text,
  total           numeric(14,2),
  atcud           text,
  data            date,
  origem          text,            -- a fatura que a nota de crédito corrige (o número)
  erro            text,
  pedido_por      uuid REFERENCES public.anew_users(id) ON DELETE SET NULL,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  emitido_em      timestamptz,
  FOREIGN KEY (negocio_id, organization_id) REFERENCES public.negocios(id, organization_id),
  UNIQUE (organization_id, negocio_id, chave)
);
COMMENT ON TABLE public.erp_documentos IS 'Os documentos que a Olyvia pediu ao ERP (TOConline): um por negócio e chave do pagamento, para nunca emitir dois. Escrita só pelas Edge Functions. 20270134200000.';
CREATE INDEX IF NOT EXISTS erp_documentos_numero ON public.erp_documentos (organization_id, numero);
ALTER TABLE public.erp_documentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.erp_documentos FROM anon, authenticated;
GRANT SELECT ON public.erp_documentos TO authenticated;
DROP POLICY IF EXISTS erp_documentos_ler ON public.erp_documentos;
CREATE POLICY erp_documentos_ler ON public.erp_documentos FOR SELECT TO authenticated
  USING (public.is_system_admin_user((SELECT auth.uid()))
    OR public.has_anew_permission_in_org((SELECT auth.uid()), 'negocios.registar_fatura', organization_id)
    OR public.has_anew_permission_in_org((SELECT auth.uid()), 'negocios.validar_pagamento', organization_id));

-- ------------------------------------------------------------------ 5. o valor que a base espera para a fatura de uma prestação
-- p_chave como no neg_registar_fatura: 'unica', 't1'… (contrato) ou '<referência da adenda>#<i>'. A mesma conta: a percentagem da
-- prestação sobre o total com IVA, arredondada ao cêntimo; a última leva o resto.
CREATE OR REPLACE FUNCTION public.fn_neg_erp_valor_esperado(p_org uuid, p_negocio uuid, p_chave text)
RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_chave text := btrim(coalesce(p_chave, '')); v_ad adendas; v_q quotes; v_ordem int; v_base numeric; v_pct numeric; v_ultima int; v_ant numeric;
BEGIN
  IF position('#' IN v_chave) > 0 THEN
    SELECT * INTO v_ad FROM adendas WHERE negocio_id = p_negocio AND organization_id = p_org AND referencia = regexp_replace(v_chave, '#[^#]*$', '');
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_ordem := nullif(regexp_replace(v_chave, '^.*#', ''), '')::int + 1;
    SELECT * INTO v_q FROM quotes WHERE adenda_id = v_ad.id AND deleted_at IS NULL AND estado <> 'substituido' ORDER BY versao DESC NULLS LAST LIMIT 1;
    v_base := coalesce(v_ad.total_com_iva, v_q.total_com_iva, 0);
  ELSE
    v_ordem := CASE WHEN v_chave = 'unica' THEN 1 WHEN v_chave ~ '^[tp][0-9]+$' THEN substr(v_chave, 2)::int END;
    IF v_ordem IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO v_q FROM quotes WHERE negocio_id = p_negocio AND organization_id = p_org AND fluxo_emylia AND adenda_id IS NULL
      AND deleted_at IS NULL AND estado = 'aceite' ORDER BY versao DESC NULLS LAST LIMIT 1;
    IF NOT FOUND THEN RETURN NULL; END IF;
    v_base := coalesce(v_q.total_com_iva, v_q.total, 0);
  END IF;
  SELECT p.pct INTO v_pct FROM quote_prestacoes p WHERE p.quote_id = v_q.id AND p.ordem = v_ordem;
  IF v_pct IS NULL THEN RETURN NULL; END IF;
  SELECT max(ordem) INTO v_ultima FROM quote_prestacoes WHERE quote_id = v_q.id;
  SELECT coalesce(sum(round(v_base * p.pct, 2)), 0) INTO v_ant FROM quote_prestacoes p WHERE p.quote_id = v_q.id AND p.ordem < v_ordem;
  RETURN CASE WHEN v_ordem = v_ultima THEN v_base - v_ant ELSE round(v_base * v_pct, 2) END;
END $$;
COMMENT ON FUNCTION public.fn_neg_erp_valor_esperado(uuid, uuid, text) IS 'O valor com IVA que a base espera para a fatura de uma prestação (a conta do neg_registar_fatura). Só o service_role (a emissão no TOConline). 20270134200000.';
REVOKE ALL ON FUNCTION public.fn_neg_erp_valor_esperado(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_neg_erp_valor_esperado(uuid, uuid, text) TO service_role;

-- ------------------------------------------------------------------ 6. as mensagens da verificação automática, sem «Eticadata»
CREATE OR REPLACE FUNCTION pg_temp.trocar_todas(p_def text, p_antes text, p_depois text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(p_antes IN p_def) = 0 THEN
    RAISE EXCEPTION 'Troca: «%» não aparece na definição viva de neg_erp_registar_leitura; rever 20270134200000.', p_antes;
  END IF;
  RETURN replace(p_def, p_antes, p_depois);
END $f$;

DO $m$
DECLARE
  d text := replace(pg_get_functiondef('public.neg_erp_registar_leitura(uuid,jsonb)'::regprocedure), chr(13) || chr(10), chr(10));
BEGIN
  IF position('20270134200000' IN d) > 0 THEN
    RAISE NOTICE 'neg_erp_registar_leitura já tem as mudanças 20270134200000.';
    RETURN;
  END IF;
  -- o nome do ERP vem da leitura (p_erp.erp: 'TOConline'); sem ele, a leitura é da ponte do Eticadata
  -- (comentário de bloco: a linha da declaração continua com a variável de 20270123020000)
  d := pg_temp.trocar_todas(d, 'v_res jsonb; v_texto text;',
    'v_res jsonb; v_texto text; v_erp text := coalesce(nullif(btrim(p_erp->>''erp''), ''''), ''Eticadata''); /* 20270134200000 */');
  -- dentro dos textos do format(): o literal parte-se em dois e o nome entra no meio ('… paga no ' || v_erp || ', mas …')
  d := pg_temp.trocar_todas(d, 'paga no Eticadata', 'paga no '' || v_erp || ''');
  d := pg_temp.trocar_todas(d, 'Pagamento confirmado no Eticadata · %s', 'Pagamento confirmado no '' || v_erp || '' · %s');
  EXECUTE d;
END $m$;

-- ---------------------------------------------------------------- conferir
DO $c$
DECLARE d text := pg_get_functiondef('public.neg_erp_registar_leitura(uuid,jsonb)'::regprocedure);
BEGIN
  IF position('/* 20270134200000 */' IN d) = 0 OR position('Eticadata, mas' IN d) > 0 OR position('v_total_erp numeric' IN d) = 0 THEN
    RAISE EXCEPTION 'CONFERIR: neg_erp_registar_leitura ficou sem as mudanças 20270134200000 (ou perdeu as de 20270123020000)';
  END IF;
  IF has_function_privilege('authenticated', 'public.neg_erp_registar_leitura(uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: neg_erp_registar_leitura ficou aberta a authenticated';
  END IF;
  IF has_function_privilege('authenticated', 'public.fn_erp_toc_ler(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_erp_toc_gravar(uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: os segredos do TOConline ficaram abertos a authenticated';
  END IF;
END $c$;
