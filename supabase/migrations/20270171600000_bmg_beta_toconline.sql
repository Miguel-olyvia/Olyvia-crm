-- ==============================================================================
-- 20270171600000 — BMG Beta: as cobranças ligadas ao TOConline (28/12/2026)
-- ==============================================================================
-- A BMG Services fatura por todas: há uma só ligação, a dela (erp_ligacoes e o Vault, os mesmos da Mudelar).
--   1. bmg_beta_toc_documentos: a fatura do TOConline de cada cobrança. Uma linha por cobrança: nunca saem duas.
--   2. Emitir: a função do servidor (bmg-toconline) reserva, emite e guarda. Os valores saem sempre daqui, nunca do ecrã.
--   3. O pago: de 10 em 10 minutos lê-se o TOConline. Com o recibo, o NIF e o total certos, a cobrança fecha-se sozinha.
--      Sem recibo não se fecha: uma nota de crédito também deixa a fatura sem nada por pagar.
--   4. Uma cobrança com fatura emitida já não muda de valor nem se anula por aqui: primeiro trata-se dela no TOConline.
-- Não altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_cobranca_falhas') IS NULL OR to_regprocedure('public.bmg_beta_fatura_recebida(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 11» (20270170300000).';
  END IF;
  IF to_regclass('public.erp_ligacoes') IS NULL OR to_regprocedure('public.fn_erp_toc_ler(uuid)') IS NULL OR to_regprocedure('public.fn_erp_verificar_agendado()') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a ligação ao TOConline da Mudelar (20270134300000).';
  END IF;
  IF to_regprocedure('public.hr_nif_valido(text)') IS NULL OR to_regprocedure('public.has_anew_permission_in_org(uuid,text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam hr_nif_valido ou has_anew_permission_in_org.';
  END IF;
  IF to_regclass('public.bmg_beta_toc_documentos') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: este ficheiro já correu.';
  END IF;
  -- as duas funções que aqui se refazem têm de ser as que se conhecem
  IF (SELECT md5(btrim(regexp_replace(p.prosrc, '\s+', ' ', 'g'))) FROM pg_proc p WHERE p.oid = 'public.bmg_beta_fatura_recebida(uuid,text)'::regprocedure) <> 'a245c457ff254db390189c6414b2b3e4' THEN
    RAISE EXCEPTION 'G3: bmg_beta_fatura_recebida mudou desde o «BMG 11». É preciso rever este ficheiro.';
  END IF;
  IF (SELECT position('neg_erp_por_verificar(NULL, 1)' IN p.prosrc) = 0 OR position('/erp-verificar-pagamentos' IN p.prosrc) = 0 FROM pg_proc p WHERE p.oid = 'public.fn_erp_verificar_agendado()'::regprocedure) THEN
    RAISE EXCEPTION 'G3: fn_erp_verificar_agendado mudou. É preciso rever este ficheiro.';
  END IF;
END;
$guardas$;

-- ---------- 0. As funções como estavam (para desfazer) ----------
CREATE SCHEMA IF NOT EXISTS copias;
CREATE TABLE copias.bmg_toconline_funcoes AS
SELECT p.oid::regprocedure::text AS funcao, pg_get_functiondef(p.oid) AS definicao, now() AS criado_em
  FROM pg_proc p WHERE p.oid IN ('public.bmg_beta_fatura_recebida(uuid,text)'::regprocedure, 'public.fn_erp_verificar_agendado()'::regprocedure);
ALTER TABLE copias.bmg_toconline_funcoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON copias.bmg_toconline_funcoes FROM PUBLIC, anon, authenticated;

-- ---------- 1. A fatura do TOConline de cada cobrança ----------
CREATE TABLE public.bmg_beta_toc_documentos (
  fatura_id        uuid PRIMARY KEY REFERENCES public.bmg_beta_faturas (id) ON DELETE RESTRICT,
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  -- olyvia: emitida daqui. mao: emitida no TOConline, com o número escrito por alguém
  origem           text NOT NULL DEFAULT 'olyvia' CHECK (origem IN ('olyvia', 'mao')),
  estado           text NOT NULL CHECK (estado IN ('a_emitir', 'emitido', 'erro', 'anulado', 'nao_encontrado')),
  erp_id           text NULL CHECK (erp_id IS NULL OR length(erp_id) <= 40),
  numero           text NULL CHECK (numero IS NULL OR length(numero) <= 80),
  nif              text NULL CHECK (nif IS NULL OR length(nif) <= 20),
  total            numeric(12, 2) NULL,
  em_falta         numeric(12, 2) NULL,
  -- nada por pagar e nenhum recibo: foi abatida com uma nota de crédito, e só assim se deixa anular a cobrança
  creditada        boolean NOT NULL DEFAULT false,
  atcud            text NULL CHECK (atcud IS NULL OR length(atcud) <= 80),
  data             date NULL,
  erro             text NULL CHECK (erro IS NULL OR length(erro) <= 500),
  -- o que alguém tem de ver: a cobrança não se fecha sozinha enquanto isto aqui estiver
  aviso            text NULL CHECK (aviso IS NULL OR length(aviso) <= 500),
  -- os números que já teve e que foram anulados no TOConline
  anulados         text[] NOT NULL DEFAULT '{}',
  pedido_por       uuid NULL,
  pedido_em        timestamptz NULL,
  emitido_em       timestamptz NULL,
  -- a última vez que o servidor a procurou lá, quando ficou a meio
  procurado_em     timestamptz NULL,
  lido_em          timestamptz NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_toc_documentos_emitido CHECK (estado <> 'emitido' OR numero IS NOT NULL)
);
CREATE INDEX bmg_beta_toc_documentos_org_idx ON public.bmg_beta_toc_documentos (organization_id, lido_em);
-- o mesmo número não serve a duas cobranças quando foi a Olyvia que o emitiu
CREATE UNIQUE INDEX bmg_beta_toc_documentos_erp_key ON public.bmg_beta_toc_documentos (organization_id, erp_id) WHERE erp_id IS NOT NULL AND origem = 'olyvia' AND estado = 'emitido';
CREATE TRIGGER bmg_beta_toc_documentos_updated_at BEFORE UPDATE ON public.bmg_beta_toc_documentos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
COMMENT ON TABLE public.bmg_beta_toc_documentos IS 'A fatura do TOConline de cada cobrança da BMG Services. Só a escrevem as funções bmg_beta_toc_*.';
ALTER TABLE public.bmg_beta_toc_documentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_toc_documentos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_beta_toc_documentos TO authenticated;
GRANT SELECT ON public.bmg_beta_toc_documentos TO service_role;
CREATE POLICY bmg_beta_toc_documentos_ler ON public.bmg_beta_toc_documentos FOR SELECT TO authenticated
  USING ((SELECT public.bmg_beta_membro(organization_id)) AND (SELECT public.org_modulo_ativo(organization_id, 'bmg_crm')));

-- ---------- 2. Quem pode, e como está a ligação ----------
-- Emitir é definitivo: além de tratar das cobranças, é preciso a permissão de faturar (ou ser administrador do sistema).
CREATE FUNCTION public.bmg_beta_toc_pode(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(public.bmg_beta_pode_editar(p_org), false)
     AND (coalesce(public.is_system_admin_user((SELECT auth.uid())), false)
          OR coalesce(public.has_anew_permission_in_org((SELECT auth.uid()), 'negocios.registar_fatura', p_org), false))
$function$;

-- Sem segredos: esses só o servidor os lê.
CREATE FUNCTION public.bmg_beta_toc_estado(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l        public.erp_ligacoes%ROWTYPE;
  v_pode   boolean := public.bmg_beta_toc_pode(p_org);
  v_ligar  boolean := coalesce(public.is_system_admin_user((SELECT auth.uid())), false) OR coalesce(public.has_anew_permission_in_org((SELECT auth.uid()), 'pessoas.config', p_org), false);
BEGIN
  IF public.bmg_beta_pode_editar(p_org) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS104: sem permissão.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO l FROM public.erp_ligacoes WHERE organization_id = p_org;
  RETURN jsonb_build_object(
    'pode', v_pode, 'pode_ligar', v_ligar,
    'estado', coalesce(l.estado, 'por_ligar'), 'api_url', l.api_url, 'serie_ft', l.serie_ft, 'serie_nc', l.serie_nc, 'isencao', l.isencao,
    'ligado_em', l.ligado_em, 
    -- a frase vem do TOConline e pode falar de um cliente: só para quem fatura ou trata da ligação
    'ultimo_erro', CASE WHEN v_pode OR v_ligar THEN l.ultimo_erro END, 'ultimo_erro_em', l.ultimo_erro_em,
    'ultima_leitura', (SELECT max(d.lido_em) FROM public.bmg_beta_toc_documentos d WHERE d.organization_id = p_org));
END;
$function$;

-- ---------- 3. O que vai na fatura ----------
CREATE FUNCTION public.bmg_beta_toc_dados_interno(p_fatura uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f        public.bmg_beta_faturas%ROWTYPE;
  c        public.bmg_beta_clientes%ROWTYPE;
  v_partes jsonb;
  v_hoje   date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_nif    text;
  v_nome   text;
  v_morada text;
BEGIN
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.bmg_beta_clientes WHERE id = f.cliente_id;
  -- a ficha do cliente é que manda; o contrato assinado só preenche o que lá faltar
  SELECT k.conteudo -> 'cliente' INTO v_partes FROM public.bmg_beta_contratos k WHERE k.id = f.contrato_id;
  v_nif := regexp_replace(coalesce(nullif(btrim(c.nif), ''), v_partes ->> 'nif', ''), '^PT|\s', '', 'gi');
  v_nome := CASE WHEN nullif(btrim(c.nif), '') IS NULL OR v_partes ->> 'nif' = c.nif THEN coalesce(nullif(btrim(v_partes ->> 'nome'), ''), btrim(c.nome)) ELSE btrim(c.nome) END;
  v_morada := coalesce(nullif(btrim(c.morada_faturacao), ''), nullif(btrim(v_partes ->> 'morada'), ''));
  RETURN jsonb_build_object(
    'fatura_id', f.id, 'org', f.organization_id, 'cliente_id', f.cliente_id, 'estado', f.estado, 'documento', f.documento,
    'referencia', 'OLYVIA BMG ' || f.id::text,
    'a_meio', EXISTS (SELECT 1 FROM public.bmg_beta_toc_documentos x WHERE x.fatura_id = f.id AND x.estado = 'a_emitir'),
    'cliente', jsonb_build_object('nif', v_nif, 'nome', left(v_nome, 200), 'morada', left(v_morada, 200), 'cp', substring(v_morada FROM '\m\d{4}-\d{3}\M')),
    'linha', left(f.descricao, 220) || ' (' || CASE WHEN f.periodo_inicio = f.periodo_fim THEN to_char(f.periodo_inicio, 'DD/MM/YYYY') ELSE to_char(f.periodo_inicio, 'DD/MM/YYYY') || ' a ' || to_char(f.periodo_fim, 'DD/MM/YYYY') END || ')',
    'valor', f.valor, 'iva_taxa', f.iva_taxa, 'total', f.total, 'data', v_hoje, 'vencimento', greatest(f.vencimento, v_hoje),
    'falta', CASE
      WHEN f.estado = 'anulada' THEN 'Esta cobrança está anulada.'
      WHEN v_nif = '' THEN 'Falta o NIF do cliente. Escreve-o na ficha dele.'
      WHEN v_nif !~ '^[0-9]{9}$' THEN 'O NIF deste cliente não é português. Esta fatura faz-se no TOConline.'
      WHEN public.hr_nif_valido(v_nif) IS NOT TRUE THEN 'O NIF do cliente está errado. Corrige-o na ficha dele.'
      WHEN v_morada IS NULL THEN 'Falta a morada de faturação do cliente. Escreve-a na ficha dele.' END);
END;
$function$;

CREATE FUNCTION public.bmg_beta_toc_dados(p_fatura uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT f.organization_id INTO v_org FROM public.bmg_beta_faturas f WHERE f.id = p_fatura;
  IF v_org IS NULL OR public.bmg_beta_toc_pode(v_org) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS104: sem permissão para faturar.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_toc_dados_interno(p_fatura);
END;
$function$;

-- ---------- 4. Emitir: reservar, guardar, ou dizer que não saiu ----------
-- Devolve {acao, dados, documento}. acao: 'emitir' (é a nossa vez), 'ja' (já saiu) ou 'a_meio' (um pedido anterior ficou sem resposta).
CREATE FUNCTION public.bmg_beta_toc_reservar(p_fatura uuid, p_uid uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f       public.bmg_beta_faturas%ROWTYPE;
  d       public.bmg_beta_toc_documentos%ROWTYPE;
  v_dados jsonb;
BEGIN
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS104: esta cobrança não existe.' USING ERRCODE = '42501'; END IF;
  v_dados := public.bmg_beta_toc_dados_interno(p_fatura);
  SELECT * INTO d FROM public.bmg_beta_toc_documentos WHERE fatura_id = p_fatura FOR UPDATE;
  IF d.estado = 'emitido' AND d.origem = 'olyvia' THEN RETURN jsonb_build_object('acao', 'ja', 'dados', v_dados, 'documento', to_jsonb(d)); END IF;
  IF d.estado = 'a_emitir' THEN RETURN jsonb_build_object('acao', 'a_meio', 'dados', v_dados, 'documento', to_jsonb(d)); END IF;
  IF f.documento IS NOT NULL THEN
    RAISE EXCEPTION 'BMS206: esta cobrança já tem a fatura %.', f.documento USING ERRCODE = '23514';
  END IF;
  IF v_dados ->> 'falta' IS NOT NULL THEN
    RAISE EXCEPTION 'BMS206: %', v_dados ->> 'falta' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_beta_toc_documentos AS x (fatura_id, organization_id, origem, estado, nif, total, pedido_por, pedido_em)
  VALUES (f.id, f.organization_id, 'olyvia', 'a_emitir', v_dados #>> '{cliente,nif}', f.total, p_uid, now())
  ON CONFLICT (fatura_id) DO UPDATE SET origem = 'olyvia', estado = 'a_emitir', erp_id = NULL, numero = NULL, nif = excluded.nif, total = excluded.total, em_falta = NULL, creditada = false,
     atcud = NULL, data = NULL, erro = NULL, aviso = NULL, pedido_por = excluded.pedido_por, pedido_em = excluded.pedido_em, emitido_em = NULL, procurado_em = NULL, lido_em = NULL
  RETURNING * INTO d;
  RETURN jsonb_build_object('acao', 'emitir', 'dados', v_dados, 'documento', to_jsonb(d));
END;
$function$;

CREATE FUNCTION public.bmg_beta_toc_emitida(p_fatura uuid, p_doc jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_numero text := left(nullif(btrim(coalesce(p_doc ->> 'numero', '')), ''), 80);
  v_id     text := nullif(btrim(coalesce(p_doc ->> 'id', '')), '');
BEGIN
  IF v_numero IS NULL OR v_id IS NULL THEN RAISE EXCEPTION 'BMS206: o TOConline não deu o número da fatura.' USING ERRCODE = '23514'; END IF;
  PERFORM 1 FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  UPDATE public.bmg_beta_toc_documentos d SET estado = 'emitido', erp_id = v_id, numero = v_numero, atcud = left(nullif(p_doc ->> 'atcud', ''), 80),
         data = coalesce(nullif(p_doc ->> 'data', '')::date, (now() AT TIME ZONE 'Europe/Lisbon')::date), emitido_em = now(), erro = NULL,
         -- se o TOConline fez outra conta, não se finge que está certo
         aviso = CASE WHEN abs(coalesce(nullif(p_doc ->> 'total', '')::numeric, d.total) - d.total) > 0.01
                      THEN 'O TOConline fez a fatura com ' || replace(p_doc ->> 'total', '.', ',') || ' € e aqui estão ' || replace(d.total::text, '.', ',') || ' €. Confirma no TOConline.' END
   WHERE d.fatura_id = p_fatura AND d.estado = 'a_emitir';
  IF NOT FOUND THEN
    -- outra pessoa, ou o relógio, já guardou esta mesma fatura entretanto
    IF EXISTS (SELECT 1 FROM public.bmg_beta_toc_documentos d WHERE d.fatura_id = p_fatura AND d.estado = 'emitido' AND (d.erp_id = v_id OR (d.erp_id IS NULL AND d.numero = v_numero))) THEN RETURN; END IF;
    RAISE EXCEPTION 'BMS206: esta fatura não estava a ser emitida.' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('bmg_beta.toc', 'sim', true);
  UPDATE public.bmg_beta_faturas SET documento = v_numero WHERE id = p_fatura;
  PERFORM set_config('bmg_beta.toc', '', true);
END;
$function$;

-- Só quando o TOConline recusou: nada saiu.
CREATE FUNCTION public.bmg_beta_toc_recusada(p_fatura uuid, p_erro text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $function$
  UPDATE public.bmg_beta_toc_documentos SET estado = 'erro', erro = left(coalesce(nullif(btrim(p_erro), ''), 'O TOConline recusou a fatura.'), 500) WHERE fatura_id = p_fatura AND estado = 'a_emitir'
$function$;

-- O mesmo número noutra cobrança desta empresa: com o mesmo cliente e o mesmo valor todos os meses, uma fatura só podia fechar duas.
CREATE FUNCTION public.bmg_beta_toc_repetida(p_fatura uuid, p_numero text, p_erp_id text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.bmg_beta_faturas f
      JOIN public.bmg_beta_faturas o ON o.organization_id = f.organization_id AND o.id <> f.id AND o.estado <> 'anulada'
      LEFT JOIN public.bmg_beta_toc_documentos d ON d.fatura_id = o.id AND d.estado = 'emitido'
     WHERE f.id = p_fatura
       AND (upper(regexp_replace(o.documento, '\s', '', 'g')) = upper(regexp_replace(p_numero, '\s', '', 'g')) OR d.erp_id = p_erp_id))
$function$;

-- Ficou a meio e a Olyvia não a encontrou: quem foi ver ao TOConline diz se saiu (com o número) ou se não saiu. Serve também para corrigir
-- esse número enquanto o TOConline não o confirmar (erp_id em falta). A cobrança continua protegida como as que a Olyvia emitiu.
CREATE FUNCTION public.bmg_beta_toc_destrancar(p_fatura uuid, p_numero text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f        public.bmg_beta_faturas%ROWTYPE;
  v_numero text := left(nullif(btrim(coalesce(p_numero, '')), ''), 80);
BEGIN
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF NOT FOUND OR public.bmg_beta_toc_pode(f.organization_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS104: sem permissão para faturar.' USING ERRCODE = '42501';
  END IF;
  IF public.bmg_beta_toc_repetida(f.id, v_numero) THEN
    RAISE EXCEPTION 'BMS206: a fatura % já está noutra cobrança. Confirma o número.', v_numero USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_toc_documentos SET estado = CASE WHEN v_numero IS NULL THEN 'erro' ELSE 'emitido' END, numero = v_numero, aviso = NULL, em_falta = NULL, creditada = false, lido_em = NULL,
         erro = CASE WHEN v_numero IS NULL THEN 'A tentativa anterior não chegou a sair.' END, emitido_em = CASE WHEN v_numero IS NOT NULL THEN now() END
   WHERE fatura_id = f.id AND origem = 'olyvia' AND ((estado = 'a_emitir' AND pedido_em < now() - interval '2 minutes') OR (estado = 'emitido' AND erp_id IS NULL));
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS206: esta fatura ainda está a ser emitida, ou já se resolveu. Atualiza a página.' USING ERRCODE = '23514'; END IF;
  PERFORM set_config('bmg_beta.toc', 'sim', true);
  UPDATE public.bmg_beta_faturas SET documento = v_numero WHERE id = f.id;
  PERFORM set_config('bmg_beta.toc', '', true);
END;
$function$;

-- ---------- 5. Uma cobrança com fatura não muda sozinha ----------
CREATE FUNCTION public.bmg_beta_trg_fatura_com_documento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  d public.bmg_beta_toc_documentos%ROWTYPE;
BEGIN
  IF current_setting('bmg_beta.toc', true) = 'sim' THEN RETURN NEW; END IF;
  SELECT * INTO d FROM public.bmg_beta_toc_documentos x WHERE x.fatura_id = NEW.id AND x.estado IN ('a_emitir', 'emitido') AND x.origem = 'olyvia';
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NEW.documento IS DISTINCT FROM OLD.documento THEN
    RAISE EXCEPTION 'BMS206: o número desta fatura vem do TOConline e não se muda à mão.' USING ERRCODE = '23514';
  END IF;
  -- creditada: já houve nota de crédito, e aí pode anular-se
  IF NEW.estado = 'anulada' AND OLD.estado <> 'anulada' AND NOT d.creditada THEN
    IF NEW.anulada_por IS NOT NULL THEN
      RAISE EXCEPTION 'BMS206: %. Anula-a primeiro no TOConline, ou faz lá a nota de crédito. A Olyvia vê sozinha.',
        CASE WHEN d.numero IS NULL THEN 'a fatura desta cobrança está a ser emitida' ELSE 'esta cobrança já tem a fatura ' || d.numero END USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_toc_documentos SET aviso = 'O serviço parou depois de a fatura sair. Vê se é preciso uma nota de crédito no TOConline.' WHERE fatura_id = NEW.id;
    RETURN NULL;
  END IF;
  IF NEW.valor IS DISTINCT FROM OLD.valor OR NEW.iva_taxa IS DISTINCT FROM OLD.iva_taxa THEN
    UPDATE public.bmg_beta_toc_documentos SET aviso = 'O contrato passou a acabar mais cedo depois de a fatura sair: o certo seriam ' || replace(NEW.valor::text, '.', ',') || ' € sem IVA. Vê se é preciso uma nota de crédito no TOConline.' WHERE fatura_id = NEW.id;
    NEW.valor := OLD.valor; NEW.iva_taxa := OLD.iva_taxa; NEW.periodo_fim := OLD.periodo_fim;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_faturas_toc BEFORE UPDATE OF estado, valor, iva_taxa, documento ON public.bmg_beta_faturas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_fatura_com_documento();

-- ---------- 6. Receber: o mesmo de sempre, também para o servidor ----------
CREATE FUNCTION public.bmg_beta_fatura_receber_interno(p_fatura uuid, p_documento text, p_por uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f         public.bmg_beta_faturas%ROWTYPE;
  k         public.bmg_beta_contratos%ROWTYPE;
  v_inicio  date;
  v_fim     date;
  v_ate     date;
BEGIN
  -- a mesma ordem de bloqueio das respostas do cliente: primeiro o negócio
  PERFORM 1 FROM public.bmg_beta_negocios z WHERE z.id = (
    SELECT y.negocio_id FROM public.bmg_beta_faturas x JOIN public.bmg_beta_contratos y ON y.id = x.contrato_id WHERE x.id = p_fatura) FOR UPDATE;
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMS104: esta cobrança não existe.' USING ERRCODE = '42501';
  END IF;
  IF f.estado <> 'preparada' THEN
    RAISE EXCEPTION 'BMS203: este pagamento já está tratado.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_faturas SET estado = 'paga', paga_em = now(), confirmada_por = p_por,
         documento = coalesce(left(nullif(btrim(coalesce(p_documento, '')), ''), 80), documento)
   WHERE id = f.id;
  IF f.contrato_id IS NOT NULL THEN
    -- só se bloqueia o contrato que vai mudar: numa renovação bloqueia-se primeiro o contrato e depois as cobranças dele
    SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = f.contrato_id;
    IF k.estado = 'assinado' THEN
      SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = f.contrato_id FOR UPDATE;
    END IF;
    IF k.estado = 'assinado' AND k.deleted_at IS NULL THEN
      PERFORM set_config('bmg_beta.fluxo', 'sim', true);
      v_inicio := greatest(k.data_inicio, (now() AT TIME ZONE 'Europe/Lisbon')::date);
      v_fim := k.data_fim;
      v_ate := f.periodo_fim;
      IF v_inicio > k.data_inicio THEN
        -- pagou depois da data: tudo se empurra, em meses certos
        SELECT (v_inicio + make_interval(months => p.duracao_meses))::date - 1, (v_inicio + make_interval(months => p.meses))::date - 1 INTO v_fim, v_ate
          FROM public.bmg_beta_propostas p WHERE p.id = k.proposta_id;
        v_fim := coalesce(v_fim, k.data_fim + (v_inicio - k.data_inicio));
        v_ate := least(coalesce(v_ate, f.periodo_fim + (v_inicio - k.data_inicio)), v_fim);
      END IF;
      UPDATE public.bmg_beta_contratos SET estado = 'ativo', data_inicio = v_inicio, data_fim = v_fim WHERE id = k.id;
      UPDATE public.bmg_beta_faturas SET periodo_inicio = v_inicio, periodo_fim = v_ate WHERE id = f.id;
      PERFORM set_config('bmg_beta.fluxo', '', true);
      UPDATE public.bmg_beta_clientes SET tem_avenca = true WHERE id = k.cliente_id AND NOT tem_avenca;
      UPDATE public.bmg_beta_negocios SET fase = 'em_servico' WHERE id = k.negocio_id AND fase IN ('contrato', 'levantamento');
      -- confirmar o dinheiro nunca falha por causa de uma rotina antiga: se falhar aqui, a da noite volta a tentar
      BEGIN
        PERFORM public.bmg_beta_renovacao_seguir(k.id);
      EXCEPTION WHEN OTHERS THEN
        PERFORM public.bmg_beta_cobranca_falhou(k.organization_id, 'renovacao', k.id, k.titulo, SQLERRM, SQLSTATE);
      END;
    END IF;
  END IF;
  RETURN f.cliente_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_fatura_recebida(p_fatura uuid, p_documento text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF public.bmg_beta_pode_editar((SELECT f.organization_id FROM public.bmg_beta_faturas f WHERE f.id = p_fatura)) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services confirma pagamentos.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_fatura_receber_interno(p_fatura, p_documento, auth.uid());
END;
$function$;

-- ---------- 7. Ler o pago ----------
-- As cobranças por pagar que já têm número de fatura, primeiro as que não se leem há mais tempo. Só de empresas ligadas.
CREATE FUNCTION public.bmg_beta_toc_por_verificar(p_org uuid DEFAULT NULL, p_limite integer DEFAULT 60)
RETURNS TABLE (fatura_id uuid, organization_id uuid, numero text, erp_id text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT f.id, f.organization_id, f.documento, CASE WHEN d.numero = f.documento THEN d.erp_id END
    FROM public.bmg_beta_faturas f
    JOIN public.erp_ligacoes l ON l.organization_id = f.organization_id AND l.estado IN ('ligado', 'erro')
    LEFT JOIN public.bmg_beta_toc_documentos d ON d.fatura_id = f.id
   WHERE f.estado = 'preparada' AND f.documento IS NOT NULL AND (p_org IS NULL OR f.organization_id = p_org) AND d.estado IS DISTINCT FROM 'a_emitir'
     -- um número que não existe lá volta a procurar-se de 6 em 6 horas, ou logo que alguém o corrija
     AND (d.estado IS DISTINCT FROM 'nao_encontrado' OR d.numero IS DISTINCT FROM f.documento OR d.lido_em < now() - interval '6 hours')
   ORDER BY d.lido_em NULLS FIRST, f.id
   LIMIT greatest(1, least(coalesce(p_limite, 60), 200))
$function$;

-- As que ficaram a meio há mais de dois minutos: o servidor procura-as no TOConline pela referência e guarda-as. Nunca emite.
-- Marca-as como procuradas, para dar a vez a todas: uma que nunca saiu não tapa as seguintes.
CREATE FUNCTION public.bmg_beta_toc_a_meio(p_org uuid DEFAULT NULL, p_limite integer DEFAULT 10)
RETURNS TABLE (fatura_id uuid, organization_id uuid, referencia text) LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH x AS (
    SELECT d.fatura_id AS id
      FROM public.bmg_beta_toc_documentos d
      JOIN public.erp_ligacoes l ON l.organization_id = d.organization_id AND l.estado IN ('ligado', 'erro')
     WHERE d.estado = 'a_emitir' AND d.pedido_em < now() - interval '2 minutes' AND (p_org IS NULL OR d.organization_id = p_org)
     ORDER BY d.procurado_em NULLS FIRST, d.pedido_em
     LIMIT greatest(1, least(coalesce(p_limite, 10), 50))
       FOR UPDATE OF d SKIP LOCKED)
  UPDATE public.bmg_beta_toc_documentos t SET procurado_em = now() FROM x WHERE t.fatura_id = x.id
  RETURNING t.fatura_id, t.organization_id, 'OLYVIA BMG ' || t.fatura_id::text
$function$;

-- p_leitura: o que se leu no TOConline {encontrada, erp_ref, numero, nif, total, emFalta, estado, data, atcud, pagoPorRecibo, temRecibos}.
-- pagoPorRecibo: o que os recibos dizem que se recebeu DESTA fatura; null quando não se conseguiu saber.
-- Com {recusada: "…"} o TOConline não aceitou o número: fica dito, e passa-se à seguinte.
CREATE FUNCTION public.bmg_beta_toc_registar_leitura(p_fatura uuid, p_leitura jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f          public.bmg_beta_faturas%ROWTYPE;
  d          public.bmg_beta_toc_documentos%ROWTYPE;
  v_dados    jsonb;
  v_nif      text;
  v_total    numeric;
  v_falta    numeric;
  v_recibos  numeric;
  v_erp_id   text;
  v_aviso    text;
  v_certa    boolean;
  v_acao     text := 'por_pagar';
BEGIN
  -- a mesma ordem de bloqueio de quando se recebe: primeiro o negócio
  PERFORM 1 FROM public.bmg_beta_negocios z WHERE z.id = (
    SELECT y.negocio_id FROM public.bmg_beta_faturas x JOIN public.bmg_beta_contratos y ON y.id = x.contrato_id WHERE x.id = p_fatura) FOR UPDATE;
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF NOT FOUND OR f.estado <> 'preparada' OR f.documento IS NULL THEN RETURN jsonb_build_object('acao', 'ignorada'); END IF;
  IF jsonb_typeof(p_leitura -> 'encontrada') IS DISTINCT FROM 'boolean' THEN RETURN jsonb_build_object('acao', 'erro', 'msg', 'Leitura inválida.'); END IF;
  SELECT * INTO d FROM public.bmg_beta_toc_documentos WHERE fatura_id = f.id FOR UPDATE;
  IF d.estado = 'a_emitir' THEN RETURN jsonb_build_object('acao', 'ignorada'); END IF;
  -- escrita à mão: passa a ter linha própria, sempre com o número que lá está agora
  IF d.fatura_id IS NULL OR (d.origem = 'mao' OR d.estado <> 'emitido') AND d.numero IS DISTINCT FROM f.documento THEN
    INSERT INTO public.bmg_beta_toc_documentos (fatura_id, organization_id, origem, estado, numero) VALUES (f.id, f.organization_id, 'mao', 'emitido', f.documento)
    ON CONFLICT (fatura_id) DO UPDATE SET origem = 'mao', estado = 'emitido', numero = excluded.numero, erp_id = NULL, nif = NULL, total = NULL, em_falta = NULL, creditada = false, atcud = NULL, data = NULL, erro = NULL, aviso = NULL
    RETURNING * INTO d;
  END IF;

  IF nullif(p_leitura ->> 'recusada', '') IS NOT NULL THEN
    UPDATE public.bmg_beta_toc_documentos SET lido_em = now(), aviso = left('O TOConline não aceitou o número ' || f.documento || '. Confirma-o. ' || (p_leitura ->> 'recusada'), 500) WHERE fatura_id = f.id;
    RETURN jsonb_build_object('acao', 'nao_existe');
  END IF;

  IF NOT (p_leitura ->> 'encontrada')::boolean THEN
    UPDATE public.bmg_beta_toc_documentos SET lido_em = now(), estado = CASE WHEN origem = 'mao' THEN 'nao_encontrado' ELSE estado END, aviso = 'O TOConline não tem a fatura ' || f.documento || '. Confirma o número.' WHERE fatura_id = f.id;
    RETURN jsonb_build_object('acao', 'nao_existe');
  END IF;

  v_total := round((p_leitura ->> 'total')::numeric, 2);
  v_falta := round((p_leitura ->> 'emFalta')::numeric, 2);
  IF v_total IS NULL OR v_falta IS NULL THEN RETURN jsonb_build_object('acao', 'erro', 'msg', 'Leitura sem valores.'); END IF;

  IF p_leitura ->> 'estado' = 'anulada' THEN
    UPDATE public.bmg_beta_toc_documentos SET estado = 'anulado', anulados = array_append(anulados, f.documento), numero = NULL, erp_id = NULL, em_falta = NULL, creditada = false, lido_em = now(), erro = NULL,
           aviso = 'A fatura ' || f.documento || ' foi anulada no TOConline. Emite outra, ou anula esta cobrança.' WHERE fatura_id = f.id;
    PERFORM set_config('bmg_beta.toc', 'sim', true);
    UPDATE public.bmg_beta_faturas SET documento = NULL WHERE id = f.id;
    PERFORM set_config('bmg_beta.toc', '', true);
    RETURN jsonb_build_object('acao', 'por_confirmar');
  END IF;

  v_dados := public.bmg_beta_toc_dados_interno(f.id);
  v_nif := CASE WHEN d.origem = 'olyvia' THEN d.nif ELSE nullif(v_dados #>> '{cliente,nif}', '') END;
  v_recibos := round((p_leitura ->> 'pagoPorRecibo')::numeric, 2);
  v_erp_id := left(nullif(regexp_replace(coalesce(p_leitura ->> 'erp_ref', ''), '^toconline:', ''), ''), 40);

  IF v_nif IS NULL THEN
    v_aviso := 'Falta o NIF do cliente na ficha dele: sem ele não se confirma que a fatura ' || f.documento || ' é desta cobrança.'; v_acao := 'nif_diferente';
  ELSIF btrim(coalesce(p_leitura ->> 'nif', '')) <> v_nif THEN
    v_aviso := 'A fatura ' || f.documento || ' está no NIF de outro cliente. Confirma o número.'; v_acao := 'nif_diferente';
  ELSIF abs(v_total - f.total) > 0.01 THEN
    v_aviso := 'A fatura ' || f.documento || ' é de ' || replace(v_total::text, '.', ',') || ' € e a cobrança é de ' || replace(f.total::text, '.', ',') || ' €. Confirma no TOConline.'; v_acao := 'por_confirmar';
  ELSIF public.bmg_beta_toc_repetida(f.id, f.documento, v_erp_id) THEN
    v_aviso := 'A fatura ' || f.documento || ' está em mais do que uma cobrança. Cada uma tem de ter a sua: corrige o número da que está errada.'; v_acao := 'por_confirmar';
  ELSIF v_falta <= 0 THEN
    IF v_recibos IS NULL THEN
      v_aviso := 'No TOConline já não falta pagar nada, mas não se conseguiu ler o recibo. Confirma lá e, se entrou, marca como recebida.'; v_acao := 'por_confirmar';
    ELSIF v_recibos >= f.total - 0.02 THEN
      v_acao := 'validada';
    ELSE
      v_aviso := 'No TOConline já não falta pagar nada, mas os recibos não chegam ao total. Pode ser uma nota de crédito. Confirma e escolhe: receber ou anular.'; v_acao := 'por_confirmar';
    END IF;
  END IF;

  v_certa := v_nif IS NOT NULL AND btrim(coalesce(p_leitura ->> 'nif', '')) = v_nif AND abs(v_total - f.total) <= 0.01 AND NOT public.bmg_beta_toc_repetida(f.id, f.documento, v_erp_id);
  IF v_acao = 'validada' THEN
    BEGIN
      PERFORM public.bmg_beta_fatura_receber_interno(f.id, NULL, NULL);
    EXCEPTION WHEN OTHERS THEN
      v_acao := 'erro';
      v_aviso := left('Está paga no TOConline, mas não se conseguiu fechar aqui. Confirma à mão. ' || SQLERRM, 500);
    END;
  END IF;
  UPDATE public.bmg_beta_toc_documentos SET lido_em = now(), estado = 'emitido', erro = NULL, em_falta = greatest(v_falta, 0),
         -- de quem é a fatura só se dá por certo com o NIF, o total e o número a bater: sem isso não se guarda nada dela (podia ser de outro cliente)
         erp_id = CASE WHEN v_certa THEN coalesce(erp_id, v_erp_id) ELSE erp_id END, total = CASE WHEN v_certa THEN v_total ELSE total END,
         atcud = CASE WHEN v_certa THEN coalesce(left(nullif(p_leitura ->> 'atcud', ''), 80), atcud) ELSE atcud END, data = CASE WHEN v_certa THEN coalesce(nullif(p_leitura ->> 'data', '')::date, data) ELSE data END,
         creditada = v_certa AND v_falta <= 0 AND v_recibos = 0 AND (p_leitura ->> 'temRecibos') IS NOT DISTINCT FROM 'false',
         -- o aviso de que o contrato mudou só sai quando alguém tratar dele, ou quando a cobrança se fechar
         aviso = CASE WHEN v_aviso IS NOT NULL OR v_acao = 'validada' OR aviso NOT LIKE '%nota de crédito no TOConline.' THEN v_aviso ELSE aviso END
   WHERE fatura_id = f.id;
  RETURN jsonb_build_object('acao', v_acao, 'msg', v_aviso);
END;
$function$;

-- O relógio de 10 em 10 minutos é o que já havia: passa a acordar também quando a BMG tem faturas por ler.
CREATE OR REPLACE FUNCTION public.fn_erp_verificar_agendado()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions', 'vault'
AS $function$
DECLARE
  v_url text; v_chave text;
BEGIN
  -- nada por pagar: não acorda a função nem a ponte
  IF NOT EXISTS (SELECT 1 FROM public.neg_erp_por_verificar(NULL, 1)) AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_toc_por_verificar(NULL, 1)) 
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_toc_documentos d JOIN public.erp_ligacoes l ON l.organization_id = d.organization_id AND l.estado IN ('ligado', 'erro') WHERE d.estado = 'a_emitir' AND d.pedido_em < now() - interval '2 minutes') THEN RETURN; END IF;
  SELECT s.decrypted_secret INTO v_url FROM vault.decrypted_secrets s WHERE s.name = 'erp_funcoes_url' LIMIT 1;
  SELECT s.decrypted_secret INTO v_chave FROM vault.decrypted_secrets s WHERE s.name = 'erp_verificar_segredo' LIMIT 1;
  IF v_url IS NULL OR v_chave IS NULL THEN
    RAISE WARNING 'fn_erp_verificar_agendado: falta % no Vault; a verificação no ERP não correu.',
      CASE WHEN v_url IS NULL THEN 'erp_funcoes_url' ELSE 'erp_verificar_segredo' END;
    RETURN;
  END IF;
  PERFORM net.http_post(
    url := rtrim(v_url, '/') || '/erp-verificar-pagamentos',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_chave, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
END $function$;

-- ---------- 8. Permissões ----------
REVOKE ALL ON FUNCTION public.bmg_beta_toc_dados_interno(uuid), public.bmg_beta_toc_reservar(uuid, uuid), public.bmg_beta_toc_emitida(uuid, jsonb), public.bmg_beta_toc_recusada(uuid, text),
  public.bmg_beta_trg_fatura_com_documento(), public.bmg_beta_fatura_receber_interno(uuid, text, uuid), public.bmg_beta_toc_por_verificar(uuid, integer),
  public.bmg_beta_toc_registar_leitura(uuid, jsonb), public.bmg_beta_toc_repetida(uuid, text, text), public.bmg_beta_toc_a_meio(uuid, integer), public.fn_erp_verificar_agendado() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_toc_pode(uuid), public.bmg_beta_toc_estado(uuid), public.bmg_beta_toc_dados(uuid), public.bmg_beta_toc_destrancar(uuid, text), public.bmg_beta_fatura_recebida(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_toc_pode(uuid), public.bmg_beta_toc_estado(uuid), public.bmg_beta_toc_dados(uuid), public.bmg_beta_toc_destrancar(uuid, text), public.bmg_beta_fatura_recebida(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_toc_reservar(uuid, uuid), public.bmg_beta_toc_emitida(uuid, jsonb), public.bmg_beta_toc_recusada(uuid, text), public.bmg_beta_toc_por_verificar(uuid, integer),
  public.bmg_beta_toc_registar_leitura(uuid, jsonb), public.bmg_beta_toc_a_meio(uuid, integer) TO service_role;

-- ---------- 9. Ensaio (não deixa nada) ----------
DO $ensaio$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_org uuid; v_user uuid; v_cli uuid; v_k uuid; v_f uuid; v_f2 uuid; v_f3 uuid; v_ok boolean := false; r jsonb; v_txt text; v_n integer;
  v_boa jsonb := '{"encontrada":true,"erp_ref":"toconline:77","numero":"FT ENS/1","nif":"500000000","total":123,"emFalta":0,"estado":"paga","pagoPorRecibo":123,"temRecibos":true}';
BEGIN
  FOR v_org, v_user IN
    SELECT op.organization_id, u.auth_user_id FROM public.org_perfil op CROSS JOIN public.anew_users u
     WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
       AND (public.is_system_admin_user(u.auth_user_id) OR public.has_anew_permission_in_org(u.auth_user_id, 'negocios.registar_fatura', op.organization_id)) LIMIT 50
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_ok := public.bmg_beta_toc_pode(v_org);
    EXIT WHEN v_ok;
  END LOOP;
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION 'E0: não há ninguém que possa faturar na BMG Services para o ensaio.'; END IF;
  BEGIN
    INSERT INTO public.erp_ligacoes (organization_id, estado) VALUES (v_org, 'ligado') ON CONFLICT (organization_id) DO UPDATE SET estado = 'ligado';
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO TOCONLINE') RETURNING id INTO v_cli;
    v_f := public.bmg_beta_cobranca_criar(jsonb_build_object('cliente_id', v_cli, 'descricao', 'Ensaio TOConline', 'valor', 100));
    IF public.bmg_beta_toc_dados(v_f) ->> 'falta' IS NULL THEN RAISE EXCEPTION 'E1: deixava faturar sem NIF'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_toc_reservar(v_f, v_user); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E2: reservou sem NIF'; END IF;
    UPDATE public.bmg_beta_clientes SET nif = '500000000', morada_faturacao = 'Rua do Ensaio 1, 1000-001 Lisboa' WHERE id = v_cli;
    r := public.bmg_beta_toc_reservar(v_f, v_user);
    IF r ->> 'acao' <> 'emitir' OR r #>> '{dados,cliente,cp}' <> '1000-001' OR (r #>> '{dados,total}')::numeric <> 123 THEN RAISE EXCEPTION 'E3: %', r; END IF;
    IF public.bmg_beta_toc_reservar(v_f, v_user) ->> 'acao' <> 'a_meio' THEN RAISE EXCEPTION 'E4: deixava emitir duas vezes'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_toc_destrancar(v_f); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E5: destrancou uma que ainda está a sair'; END IF;
    PERFORM public.bmg_beta_toc_emitida(v_f, '{"id":"77","numero":"FT ENS/1","total":123}');
    IF (SELECT f.documento FROM public.bmg_beta_faturas f WHERE f.id = v_f) IS DISTINCT FROM 'FT ENS/1' OR public.bmg_beta_toc_reservar(v_f, v_user) ->> 'acao' <> 'ja' THEN RAISE EXCEPTION 'E6: não ficou emitida'; END IF;
    -- guardada duas vezes ao mesmo tempo, com a mesma fatura: não é erro
    PERFORM public.bmg_beta_toc_emitida(v_f, '{"id":"77","numero":"FT ENS/1","total":123}');
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_mudar(v_f, 'anular', 'Ensaio'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E7: anulou uma cobrança com fatura'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_mudar(v_f, 'documento', 'FT 9/9'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E8: mudou o número de uma fatura emitida'; END IF;
    SELECT count(*) INTO v_n FROM public.bmg_beta_toc_por_verificar(v_org, 200) x WHERE x.fatura_id = v_f AND x.erp_id = '77';
    IF v_n <> 1 THEN RAISE EXCEPTION 'E9: não se ia ler'; END IF;
    IF public.bmg_beta_toc_registar_leitura(v_f, v_boa || '{"nif":"500000001"}') ->> 'acao' <> 'nif_diferente' OR public.bmg_beta_toc_registar_leitura(v_f, v_boa || '{"total":120}') ->> 'acao' <> 'por_confirmar'
       OR public.bmg_beta_toc_registar_leitura(v_f, v_boa || '{"pagoPorRecibo":null}') ->> 'acao' <> 'por_confirmar' OR public.bmg_beta_toc_registar_leitura(v_f, v_boa || '{"emFalta":50}') ->> 'acao' <> 'por_pagar'
       OR public.bmg_beta_toc_registar_leitura(v_f, v_boa || '{"pagoPorRecibo":23}') ->> 'acao' <> 'por_confirmar' THEN RAISE EXCEPTION 'E10: fechou o que não devia'; END IF;
    IF (SELECT f.estado FROM public.bmg_beta_faturas f WHERE f.id = v_f) <> 'preparada' THEN RAISE EXCEPTION 'E11: fechou o que não devia'; END IF;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    r := public.bmg_beta_toc_registar_leitura(v_f, v_boa);
    IF r ->> 'acao' IS DISTINCT FROM 'validada' OR (SELECT f.estado FROM public.bmg_beta_faturas f WHERE f.id = v_f) <> 'paga' THEN RAISE EXCEPTION 'E12: paga lá e aberta aqui (%)', r; END IF;
    IF public.bmg_beta_toc_registar_leitura(v_f, v_boa) ->> 'acao' <> 'ignorada' THEN RAISE EXCEPTION 'E13: tratou duas vezes o mesmo pagamento'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);

    -- emitida à mão no TOConline, com um número errado e depois o certo; e outra que lá foi anulada
    v_f2 := public.bmg_beta_cobranca_criar(jsonb_build_object('cliente_id', v_cli, 'descricao', 'Ensaio à mão', 'valor', 100));
    PERFORM public.bmg_beta_fatura_mudar(v_f2, 'documento', 'FT ENS/9');
    r := public.bmg_beta_toc_registar_leitura(v_f2, '{"encontrada":false}');
    IF r ->> 'acao' IS DISTINCT FROM 'nao_existe' OR EXISTS (SELECT 1 FROM public.bmg_beta_toc_por_verificar(v_org, 200) x WHERE x.fatura_id = v_f2) THEN RAISE EXCEPTION 'E14: %', 'número errado'; END IF;
    -- o número da outra cobrança, já paga, do mesmo cliente e com o mesmo valor: não pode fechar esta
    PERFORM public.bmg_beta_fatura_mudar(v_f2, 'documento', 'ft ens/1 ');
    r := public.bmg_beta_toc_registar_leitura(v_f2, v_boa);
    IF r ->> 'acao' IS DISTINCT FROM 'por_confirmar' OR (SELECT f.estado FROM public.bmg_beta_faturas f WHERE f.id = v_f2) <> 'preparada' OR (SELECT d.erp_id FROM public.bmg_beta_toc_documentos d WHERE d.fatura_id = v_f2) IS NOT NULL THEN RAISE EXCEPTION 'E14b: a mesma fatura fechava duas cobranças (%)', r; END IF;
    PERFORM public.bmg_beta_toc_registar_leitura(v_f2, '{"encontrada":false,"recusada":"número inválido"}');
    IF (SELECT d.aviso FROM public.bmg_beta_toc_documentos d WHERE d.fatura_id = v_f2) NOT LIKE '%não aceitou%' THEN RAISE EXCEPTION 'E14c: não disse que o número foi recusado'; END IF;
    PERFORM public.bmg_beta_fatura_mudar(v_f2, 'documento', 'FT ENS/2');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_toc_por_verificar(v_org, 200) x WHERE x.fatura_id = v_f2) THEN RAISE EXCEPTION 'E15: corrigiu-se o número e não se voltou a ler'; END IF;
    r := public.bmg_beta_toc_registar_leitura(v_f2, v_boa || '{"estado":"anulada","emFalta":123}');
    IF r ->> 'acao' IS DISTINCT FROM 'por_confirmar' OR (SELECT f.documento FROM public.bmg_beta_faturas f WHERE f.id = v_f2) IS NOT NULL THEN RAISE EXCEPTION 'E16: anulada no TOConline'; END IF;
    IF public.bmg_beta_toc_reservar(v_f2, v_user) ->> 'acao' <> 'emitir' THEN RAISE EXCEPTION 'E17: não deixou emitir outra'; END IF;
    PERFORM public.bmg_beta_toc_recusada(v_f2, 'Ensaio');
    IF public.bmg_beta_toc_reservar(v_f2, v_user) ->> 'acao' <> 'emitir' THEN RAISE EXCEPTION 'E18: não deixou tentar outra vez'; END IF;
    UPDATE public.bmg_beta_toc_documentos SET pedido_em = now() - interval '5 minutes' WHERE fatura_id = v_f2;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_toc_a_meio(v_org) x WHERE x.fatura_id = v_f2) OR (public.bmg_beta_toc_dados(v_f2) ->> 'a_meio')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'E18b: ninguém a ia procurar'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_toc_destrancar(v_f2, 'FT ENS/1'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E18c: aceitou o número de outra cobrança'; END IF;
    PERFORM public.bmg_beta_toc_destrancar(v_f2, 'FT ENS/33');
    PERFORM public.bmg_beta_toc_destrancar(v_f2, 'FT ENS/3');
    IF (SELECT f.documento FROM public.bmg_beta_faturas f WHERE f.id = v_f2) IS DISTINCT FROM 'FT ENS/3' THEN RAISE EXCEPTION 'E19: não guardou o número de quem foi ver'; END IF;
    -- continua protegida, e só se pode anular depois da nota de crédito
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_mudar(v_f2, 'documento', NULL); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E19b: deixou apagar o número'; END IF;
    PERFORM public.bmg_beta_toc_registar_leitura(v_f2, v_boa || '{"erp_ref":"toconline:79","pagoPorRecibo":null}');
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_mudar(v_f2, 'anular', 'Ensaio'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E19c: deixou anular uma que pode estar paga'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_toc_destrancar(v_f2); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E19d: deixou dizer que não saiu uma que o TOConline confirmou'; END IF;
    PERFORM public.bmg_beta_toc_registar_leitura(v_f2, v_boa || '{"erp_ref":"toconline:79","pagoPorRecibo":0,"temRecibos":false}');
    PERFORM public.bmg_beta_fatura_mudar(v_f2, 'anular', 'Ensaio');
    IF (SELECT f.estado FROM public.bmg_beta_faturas f WHERE f.id = v_f2) <> 'anulada' THEN RAISE EXCEPTION 'E19e: não deixou anular depois da nota de crédito'; END IF;

    -- o contrato acaba mais cedo com a fatura já emitida: o valor fica e avisa-se
    INSERT INTO public.bmg_beta_contratos (organization_id, cliente_id, titulo, estado, data_inicio, tem_avenca, valor_avenca, periodicidade_pagamento, cobranca_desde)
    VALUES (v_org, v_cli, 'ENSAIO TOCONLINE', 'ativo', v_hoje - 200, true, 100, 'Mensal', v_hoje + 3) RETURNING id INTO v_k;
    PERFORM public.bmg_beta_cobrancas_atualizar(v_org);
    SELECT f.id INTO v_f3 FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k AND f.estado = 'preparada';
    PERFORM public.bmg_beta_toc_reservar(v_f3, v_user);
    PERFORM public.bmg_beta_toc_emitida(v_f3, '{"id":"78","numero":"FT ENS/4","total":123}');
    UPDATE public.bmg_beta_contratos SET data_fim = v_hoje + 10 WHERE id = v_k;
    PERFORM public.bmg_beta_fatura_acertar(v_f3);
    SELECT f.valor || ' ' || (d.aviso IS NOT NULL) INTO v_txt FROM public.bmg_beta_faturas f JOIN public.bmg_beta_toc_documentos d ON d.fatura_id = f.id WHERE f.id = v_f3;
    IF v_txt <> '100.00 true' THEN RAISE EXCEPTION 'E20: %', v_txt; END IF;
    UPDATE public.bmg_beta_contratos SET estado = 'suspenso' WHERE id = v_k;
    IF (SELECT f.estado FROM public.bmg_beta_faturas f WHERE f.id = v_f3) <> 'preparada' THEN RAISE EXCEPTION 'E21: anulou uma cobrança com fatura'; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  IF EXISTS (SELECT 1 FROM public.bmg_beta_clientes WHERE nome = 'ENSAIO TOCONLINE') OR EXISTS (SELECT 1 FROM public.bmg_beta_toc_documentos) THEN RAISE EXCEPTION 'E22: o ensaio deixou dados'; END IF;
END;
$ensaio$;

DO $verificar$
DECLARE
  x text;
BEGIN
  FOREACH x IN ARRAY ARRAY['bmg_beta_toc_dados_interno(uuid)', 'bmg_beta_toc_reservar(uuid,uuid)', 'bmg_beta_toc_emitida(uuid,jsonb)', 'bmg_beta_toc_recusada(uuid,text)', 'bmg_beta_fatura_receber_interno(uuid,text,uuid)',
    'bmg_beta_toc_por_verificar(uuid,integer)', 'bmg_beta_toc_registar_leitura(uuid,jsonb)', 'bmg_beta_toc_repetida(uuid,text,text)', 'bmg_beta_toc_a_meio(uuid,integer)', 'fn_erp_verificar_agendado()'] LOOP
    IF has_function_privilege('authenticated', 'public.' || x, 'EXECUTE') OR has_function_privilege('anon', 'public.' || x, 'EXECUTE') THEN RAISE EXCEPTION 'V1: % ficou aberta.', x; END IF;
  END LOOP;
  FOREACH x IN ARRAY ARRAY['bmg_beta_toc_pode(uuid)', 'bmg_beta_toc_estado(uuid)', 'bmg_beta_toc_dados(uuid)', 'bmg_beta_toc_destrancar(uuid,text)', 'bmg_beta_fatura_recebida(uuid,text)'] LOOP
    IF NOT has_function_privilege('authenticated', 'public.' || x, 'EXECUTE') OR has_function_privilege('anon', 'public.' || x, 'EXECUTE') THEN RAISE EXCEPTION 'V2: % com as permissões erradas.', x; END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.bmg_beta_toc_documentos', 'INSERT, UPDATE, DELETE') OR has_table_privilege('anon', 'public.bmg_beta_toc_documentos', 'SELECT')
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bmg_beta_toc_documentos'::regclass) THEN RAISE EXCEPTION 'V3: a tabela ficou mal guardada.'; END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
