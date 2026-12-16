-- ==============================================================================
-- 20270165010000 — BMG-Services, Fase 5 (2/3): Portal do cliente (administração do condomínio)
-- ==============================================================================
-- Desenho: vault/olyvia-edificios/f5-desenho-bd.md. Protótipo: vPortal() e o formulário «Comunicar uma avaria ou pedido».
-- Reaproveita o padrão dos portais que já existem na app (sem os alterar):
--  · Conta: utilizador do Supabase Auth com email e password temporária enviada por email, como o portal do cliente da Mudelar
--    (create-client-portal-access) e o login partilhado (portal-login). A conta é criada pela Edge Function NOVA bmg-portal
--    (ação «convidar»), com user_metadata.admin_created = 'true' para o handle_new_user NÃO criar anew_users nem ficha: o
--    cliente BMG não é membro de nenhuma empresa e não vê nada da app fora das RPC bmg_portal_*.
--  · Aceitação forte por OTP/SMS, como a assinatura do portal Mudelar («OTP_SMS_VERIFIED»): aprovar ou recusar uma estimativa
--    de corretiva exige um código SMS verificado há menos de 10 minutos em sms_otp_codes (mesma tabela, reference_type
--    'bmg_estimativa', purpose 'bmg_estimativa_decisao'), consumido de forma atómica por bmg_portal_decidir_estimativa.
--    O envio e a verificação do código são da Edge Function bmg-portal (ações «enviar_codigo» e «verificar_codigo»).
--  · O portão da corretiva (bmg_trg_ocorrencia_corretiva, Fase 1) não muda: continua a exigir uma estimativa «aprovada».
--
-- O que cria (só objetos NOVOS; nenhuma função existente é alterada):
--  · Tabelas: bmg_portal_utilizadores (acesso do cliente; organization_id = a dona, BMGest), bmg_portal_edificios (que edifícios
--    vê), bmg_portal_pedidos (pedidos feitos no portal), bmg_portal_registos (registo de acessos e atos, RGPD).
--  · Retenção RGPD (bmg_portal_rgpd_limpar, pg_cron 'bmg-portal-retencao-diaria' às 02:40): registos com mais de 24 meses
--    apagam-se; acessos revogados há mais de 12 meses ficam anonimizados (nome, email, telefone, cargo, conta e o nome nos
--    pedidos).
--  · RPC da gestão (bmg.portal.gerir na dona): bmg_ler_portal_acessos, bmg_guardar_portal_utilizador, bmg_suspender_portal_utilizador,
--    bmg_revogar_portal_utilizador, bmg_portal_preparar_convite, bmg_portal_ligar_conta, bmg_portal_tratar_pedido.
--  · RPC do cliente (conta do portal): bmg_portal_eu, bmg_portal_aceitar_privacidade, bmg_portal_ler (também pré-visualização da
--    gestão), bmg_portal_pedir, bmg_portal_ler_relatorio, bmg_portal_otp_alvo, bmg_portal_decidir_estimativa.
-- O cliente nunca vê custos internos (material, custo de visitas, orçamentos de fornecedores), responsáveis, notas internas nem
-- outros edifícios/empresas: tudo passa por estas RPC (as tabelas não têm política de leitura para ele).
-- Reversão: supabase/rascunhos/f5/REVERTER-f5.sql (secção 2).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_relatorio_envios') IS NULL THEN RAISE EXCEPTION 'G1: falta 20270165000000.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.portal.gerir') THEN
    RAISE EXCEPTION 'G1: falta a permissão bmg.portal.gerir.';
  END IF;
  IF to_regclass('public.sms_otp_codes') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sms_otp_codes' AND column_name = 'consumed_at')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'sms_otp_codes' AND column_name = 'auth_user_id') THEN
    RAISE EXCEPTION 'G1: sms_otp_codes não tem auth_user_id/consumed_at.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RAISE EXCEPTION 'G1: falta a extensão pg_cron.'; END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-portal-retencao-diaria') THEN
    RAISE EXCEPTION 'G2: a tarefa bmg-portal-retencao-diaria já existe.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_portal_utilizadores', 'bmg_portal_edificios', 'bmg_portal_pedidos', 'bmg_portal_registos')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_portal\_%') THEN
    RAISE EXCEPTION 'G2: já há funções bmg_portal_*.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_ler_portal_acessos', 'bmg_guardar_portal_utilizador',
                'bmg_suspender_portal_utilizador', 'bmg_revogar_portal_utilizador')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_portal_utilizadores (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations(id),     -- a dona dos edifícios (BMGest)
  auth_user_id     uuid NULL,                                                   -- conta do Supabase Auth (só depois do convite)
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  email            text NOT NULL CHECK (length(email) <= 254 AND email = lower(btrim(email))
                                        AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  telefone         text NULL CHECK (telefone IS NULL OR (length(telefone) <= 40 AND telefone ~ '^\+?[0-9 ]{9,20}$')),
  entidade         text NULL CHECK (entidade IS NULL OR length(entidade) <= 200),    -- administração / condomínio
  cargo            text NULL CHECK (cargo IS NULL OR length(cargo) <= 120),
  pode_aprovar     boolean NOT NULL DEFAULT false,                               -- aprova estimativas (com código SMS)
  estado           text NOT NULL DEFAULT 'convidado' CHECK (estado IN ('convidado', 'ativo', 'suspenso', 'revogado')),
  convidado_em     timestamptz NULL,
  convidado_por    uuid NULL,
  conta_ligada_em  timestamptz NULL,
  ultimo_acesso_em timestamptz NULL,
  privacidade_em   timestamptz NULL,                                             -- leu e aceitou o aviso de privacidade
  revogado_em      timestamptz NULL,
  revogado_por     uuid NULL,
  revogado_motivo  text NULL CHECK (revogado_motivo IS NULL OR length(revogado_motivo) <= 1000),
  anonimizado_em   timestamptz NULL,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  updated_by       uuid NULL,
  CONSTRAINT bmg_portal_utilizadores_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_portal_utilizadores_revogado CHECK ((estado = 'revogado') = (revogado_em IS NOT NULL)),
  CONSTRAINT bmg_portal_utilizadores_aprovar_tel CHECK (NOT pode_aprovar OR telefone IS NOT NULL OR anonimizado_em IS NOT NULL)
);
CREATE UNIQUE INDEX bmg_portal_utilizadores_conta_uq ON public.bmg_portal_utilizadores (auth_user_id)
  WHERE auth_user_id IS NOT NULL AND estado <> 'revogado';
CREATE UNIQUE INDEX bmg_portal_utilizadores_email_uq ON public.bmg_portal_utilizadores (organization_id, email) WHERE estado <> 'revogado';
CREATE INDEX bmg_portal_utilizadores_org_idx ON public.bmg_portal_utilizadores (organization_id);
CREATE INDEX bmg_portal_utilizadores_auth_idx ON public.bmg_portal_utilizadores (auth_user_id) WHERE auth_user_id IS NOT NULL;
COMMENT ON TABLE public.bmg_portal_utilizadores IS
  'BMG Fase 5: acesso de um cliente (administração de condomínio) ao portal. Dados mínimos (RGPD): nome, email, telefone (só para o código SMS), entidade e cargo. Escrita só por RPC.';

CREATE TABLE public.bmg_portal_edificios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  utilizador_id    uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  desde            date NOT NULL DEFAULT current_date,
  ate              date NULL,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_portal_edificios_uq UNIQUE (utilizador_id, edificio_id),
  CONSTRAINT bmg_portal_edificios_utilizador_fkey FOREIGN KEY (utilizador_id, organization_id)
    REFERENCES public.bmg_portal_utilizadores(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_portal_edificios_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_portal_edificios_datas CHECK (ate IS NULL OR ate >= desde)
);
CREATE INDEX bmg_portal_edificios_utilizador_idx ON public.bmg_portal_edificios (utilizador_id, organization_id);
CREATE INDEX bmg_portal_edificios_edificio_idx ON public.bmg_portal_edificios (edificio_id, organization_id);
CREATE INDEX bmg_portal_edificios_org_idx ON public.bmg_portal_edificios (organization_id);

CREATE TABLE public.bmg_portal_pedidos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,                                -- a dona do edifício
  edificio_id       uuid NOT NULL,
  utilizador_id     uuid NULL,
  autor_nome        text NULL CHECK (autor_nome IS NULL OR length(autor_nome) <= 200),
  tipo              text NOT NULL CHECK (tipo IN ('avaria', 'pedido')),   -- avaria → ocorrência logo; pedido → fica pendente
  titulo            text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  descricao         text NULL CHECK (descricao IS NULL OR length(descricao) <= 4000),
  espaco_id         uuid NULL,
  servico           text NULL CHECK (servico IS NULL OR servico IN ('fm', 'manutencao', 'limpeza', 'concierge')),
  urgente           boolean NOT NULL DEFAULT false,
  estado            text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'convertido', 'respondido', 'recusado')),
  ocorrencia_id     uuid NULL REFERENCES public.bmg_ocorrencias(id) ON DELETE SET NULL,
  resposta          text NULL CHECK (resposta IS NULL OR length(resposta) <= 2000),
  tratado_em        timestamptz NULL,
  tratado_por       uuid NULL,
  tratado_por_nome  text NULL,
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_portal_pedidos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_portal_pedidos_utilizador_fkey FOREIGN KEY (utilizador_id, organization_id)
    REFERENCES public.bmg_portal_utilizadores(id, organization_id) ON DELETE SET NULL (utilizador_id),
  CONSTRAINT bmg_portal_pedidos_espaco_fkey FOREIGN KEY (espaco_id, edificio_id)
    REFERENCES public.bmg_espacos(id, edificio_id) ON DELETE SET NULL (espaco_id),
  CONSTRAINT bmg_portal_pedidos_tratado CHECK ((estado = 'pendente') = (tratado_em IS NULL)),
  CONSTRAINT bmg_portal_pedidos_ocorrencia CHECK (estado = 'convertido' OR ocorrencia_id IS NULL),
  CONSTRAINT bmg_portal_pedidos_resposta CHECK (estado NOT IN ('respondido', 'recusado') OR resposta IS NOT NULL)
);
CREATE INDEX bmg_portal_pedidos_edificio_idx ON public.bmg_portal_pedidos (edificio_id, organization_id, created_at DESC);
CREATE INDEX bmg_portal_pedidos_pendentes_idx ON public.bmg_portal_pedidos (organization_id) WHERE estado = 'pendente';
CREATE INDEX bmg_portal_pedidos_utilizador_idx ON public.bmg_portal_pedidos (utilizador_id, organization_id) WHERE utilizador_id IS NOT NULL;
CREATE INDEX bmg_portal_pedidos_ocorrencia_idx ON public.bmg_portal_pedidos (ocorrencia_id) WHERE ocorrencia_id IS NOT NULL;
CREATE INDEX bmg_portal_pedidos_espaco_idx ON public.bmg_portal_pedidos (espaco_id, edificio_id) WHERE espaco_id IS NOT NULL;
COMMENT ON TABLE public.bmg_portal_pedidos IS
  'BMG Fase 5: pedidos feitos pelo cliente no portal. Avaria = ocorrência criada logo (origem portal); pedido = fica pendente até a gestão responder, recusar ou converter em ocorrência.';

CREATE TABLE public.bmg_portal_registos (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL,
  utilizador_id   uuid NULL,
  auth_user_id    uuid NULL,
  acao            text NOT NULL CHECK (acao IN ('convite', 'conta_ligada', 'acesso', 'privacidade', 'pedido', 'estimativa_aprovada',
                                                  'estimativa_recusada', 'suspenso', 'reativado', 'revogado', 'dados_alterados')),
  edificio_id     uuid NULL,
  ref_id          uuid NULL,
  detalhe         jsonb NULL CHECK (detalhe IS NULL OR pg_column_size(detalhe) <= 4000),
  por             uuid NULL,
  em              timestamptz NOT NULL DEFAULT now(),
  demo            boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_portal_registos_utilizador_fkey FOREIGN KEY (utilizador_id, organization_id)
    REFERENCES public.bmg_portal_utilizadores(id, organization_id) ON DELETE SET NULL (utilizador_id)
);
CREATE INDEX bmg_portal_registos_utilizador_idx ON public.bmg_portal_registos (utilizador_id, organization_id, em DESC);
CREATE INDEX bmg_portal_registos_org_em_idx ON public.bmg_portal_registos (organization_id, em);
COMMENT ON TABLE public.bmg_portal_registos IS 'BMG Fase 5: registo de acessos e atos do portal (RGPD: apaga-se aos 24 meses).';

CREATE TRIGGER trg_bmg_portal_utilizadores_updated_at BEFORE UPDATE ON public.bmg_portal_utilizadores
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_portal_pedidos_updated_at BEFORE UPDATE ON public.bmg_portal_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_portal_utilizadores_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_portal_utilizadores
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_portal_edificios_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_portal_edificios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_portal_pedidos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_portal_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_portal_utilizadores, public.bmg_portal_edificios, public.bmg_portal_pedidos, public.bmg_portal_registos
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_portal_utilizadores, public.bmg_portal_edificios, public.bmg_portal_pedidos TO authenticated;
GRANT ALL ON public.bmg_portal_utilizadores, public.bmg_portal_edificios, public.bmg_portal_pedidos, public.bmg_portal_registos TO service_role;

ALTER TABLE public.bmg_portal_utilizadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_portal_edificios    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_portal_pedidos      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_portal_registos     ENABLE ROW LEVEL SECURITY;

-- Leitura direta só para a gestão (bmg.portal.gerir na dona). O cliente lê pelas RPC bmg_portal_*. Os registos não têm política.
CREATE POLICY bmg_portal_utilizadores_ler ON public.bmg_portal_utilizadores AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.portal.gerir')));
CREATE POLICY bmg_portal_edificios_ler ON public.bmg_portal_edificios AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.portal.gerir')));
CREATE POLICY bmg_portal_pedidos_ler ON public.bmg_portal_pedidos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.portal.gerir')));

-- ==============================================================================
-- 2. Auxiliares internas (sem EXECUTE para authenticated)
-- ==============================================================================
-- O acesso ATIVO da conta da sessão (NULL se não for cliente do portal, ou se estiver suspenso/revogado).
CREATE FUNCTION public.bmg_portal_sessao()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT u.id FROM public.bmg_portal_utilizadores u
   WHERE u.auth_user_id = auth.uid() AND auth.uid() IS NOT NULL AND u.estado = 'ativo'
     AND public.org_modulo_ativo(u.organization_id, 'bmg_edificios')
   LIMIT 1
$function$;

-- O cliente da sessão vê este edifício (ligação em vigor e edifício ativo)?
CREATE FUNCTION public.bmg_portal_ve_edificio(p_utilizador uuid, p_edificio uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p_utilizador IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.bmg_portal_edificios pe JOIN public.bmg_edificios e ON e.id = pe.edificio_id AND e.organization_id = pe.organization_id
     WHERE pe.utilizador_id = p_utilizador AND pe.edificio_id = p_edificio AND e.deleted_at IS NULL
       AND pe.desde <= public.bmg_hoje() AND (pe.ate IS NULL OR pe.ate >= public.bmg_hoje()))
$function$;

-- Acesso ao portal de um edifício: o cliente (ligado ao edifício) ou a gestão (bmg.portal.gerir na dona → pré-visualização).
-- Devolve 'cliente' ou 'gestao'; sem acesso → BMG004 (não revela que o edifício existe).
CREATE FUNCTION public.bmg_portal_exigir_edificio(p_edificio uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  v_dona uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_u IS NOT NULL THEN
    IF public.bmg_portal_ve_edificio(v_u, p_edificio) THEN RETURN 'cliente'; END IF;
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF v_dona IS NOT NULL AND public.org_modulo_ativo(v_dona, 'bmg_edificios') AND public.bmg_pode('bmg.portal.gerir', v_dona) THEN
    RETURN 'gestao';
  END IF;
  RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
END;
$function$;

CREATE FUNCTION public.bmg_portal_registar(p_utilizador uuid, p_acao text, p_edificio uuid DEFAULT NULL, p_ref uuid DEFAULT NULL,
                                           p_detalhe jsonb DEFAULT NULL)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  INSERT INTO public.bmg_portal_registos (organization_id, utilizador_id, auth_user_id, acao, edificio_id, ref_id, detalhe, por, demo)
  SELECT u.organization_id, u.id, u.auth_user_id, p_acao, p_edificio, p_ref, p_detalhe, auth.uid(), u.demo
    FROM public.bmg_portal_utilizadores u WHERE u.id = p_utilizador
$function$;

-- A empresa que trata o pedido no edifício: o serviço pedido (se estiver ligado e em vigor), senão a manutenção (como o
-- protótipo: BM24 se o edifício a tiver), senão a dona.
CREATE FUNCTION public.bmg_portal_empresa_servico(p_edificio uuid, p_servico text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(
    (SELECT l.organization_id FROM public.bmg_edificio_orgs l
      WHERE l.edificio_id = p_edificio AND (l.ate IS NULL OR l.ate >= current_date)
        AND l.papel = CASE p_servico WHEN 'fm' THEN 'gestor' WHEN 'manutencao' THEN 'manutencao' WHEN 'limpeza' THEN 'limpeza'
                                     WHEN 'concierge' THEN 'concierge' END
      ORDER BY l.desde LIMIT 1),
    (SELECT l.organization_id FROM public.bmg_edificio_orgs l
      WHERE l.edificio_id = p_edificio AND (l.ate IS NULL OR l.ate >= current_date) AND l.papel = 'manutencao'
      ORDER BY l.desde LIMIT 1),
    (SELECT e.organization_id FROM public.bmg_edificios e WHERE e.id = p_edificio))
$function$;

-- Cria a ocorrência de um pedido do portal (origem 'portal', tipo 'pedido', sem responsável → «Pedido do portal por atribuir»).
-- Prioridade: urgente → alta, senão média. SLA: o do contrato em vigor da empresa (urgente/normal), se houver.
CREATE FUNCTION public.bmg_portal_criar_ocorrencia(p_pedido uuid, p_org uuid, p_prioridade text, p_por_nome text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pd public.bmg_portal_pedidos%ROWTYPE;
  v_ano integer := extract(year FROM (now() AT TIME ZONE 'Europe/Lisbon'))::integer;
  v_num text; v_id uuid; v_sla smallint; v_demo boolean;
BEGIN
  SELECT * INTO pd FROM public.bmg_portal_pedidos WHERE id = p_pedido;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = pd.edificio_id AND l.organization_id = p_org
                    AND (l.ate IS NULL OR l.ate >= current_date)) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  IF NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  SELECT CASE WHEN p_prioridade = 'alta' THEN c.sla_urgente_h ELSE c.sla_normal_h END INTO v_sla
    FROM public.bmg_contratos c
   WHERE c.edificio_id = pd.edificio_id AND c.organization_id = p_org AND c.estado IN ('ativo', 'denunciado')
   ORDER BY c.servico_codigo LIMIT 1;
  SELECT e.demo INTO v_demo FROM public.bmg_edificios e WHERE e.id = pd.edificio_id;
  v_num := 'OC-' || v_ano || '-' || lpad(public.bmg_proximo_numero(p_org, 'OC', v_ano)::text, 4, '0');
  INSERT INTO public.bmg_ocorrencias (organization_id, edificio_id, numero, espaco_id, titulo, descricao, tipo, prioridade, origem,
                                      criada_em, sla_horas, demo, created_by, updated_by)
  VALUES (p_org, pd.edificio_id, v_num, pd.espaco_id, btrim(pd.titulo), pd.descricao, 'pedido', p_prioridade, 'portal',
          now(), v_sla, coalesce(v_demo, false), auth.uid(), auth.uid())
  RETURNING id INTO v_id;
  INSERT INTO public.bmg_ocorrencia_eventos (organization_id, edificio_id, ocorrencia_id, tipo, texto, dados, por, por_nome, demo)
  VALUES (p_org, pd.edificio_id, v_id, 'criada', left('Ocorrência registada a partir do portal do cliente: ' || btrim(pd.titulo), 4000),
          jsonb_build_object('pedido_portal_id', pd.id, 'urgente', pd.urgente), auth.uid(), p_por_nome, coalesce(v_demo, false));
  RETURN v_id;
END;
$function$;

-- Faturas do edifício como o cliente as vê (sem anuladas).
CREATE FUNCTION public.bmg_portal_faturas_json(p_edificio uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.d DESC, x.n DESC), '[]'::jsonb) FROM (
    SELECT f.data_emissao AS d, f.numero AS n, jsonb_build_object(
      'id', f.id, 'numero', f.numero, 'servico', public.bmg_servico_cliente(f.organization_id),
      'data_emissao', f.data_emissao, 'data_vencimento', f.data_vencimento, 'valor', f.valor_total,
      'referente', (SELECT string_agg(to_char(a.mes, 'YYYY-MM'), ', ' ORDER BY a.mes) FROM public.bmg_avencas a
                     WHERE a.fatura_id = f.id AND a.anulada_em IS NULL),
      'extras', (SELECT count(*) FROM public.bmg_fatura_extras x WHERE x.fatura_id = f.id AND x.estado = 'faturado'),
      'em_divida', greatest(f.valor_total - public.bmg_fatura_cobrado(f.id), 0),
      'estado', public.bmg_fatura_estado_cobranca(f.estado, f.valor_total, public.bmg_fatura_cobrado(f.id), f.data_vencimento)) AS j
      FROM public.bmg_faturas f
     WHERE f.edificio_id = p_edificio AND f.estado = 'registada'
     ORDER BY f.data_emissao DESC, f.numero DESC LIMIT 24) x
$function$;

-- ==============================================================================
-- 3. RPC da gestão (bmg.portal.gerir na dona)
-- ==============================================================================
CREATE FUNCTION public.bmg_ler_portal_acessos(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  PERFORM public.bmg_exigir('bmg.portal.gerir', p_org, 'gerir o portal do cliente');
  RETURN jsonb_build_object(
    'utilizadores', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', u.id, 'nome', u.nome, 'email', u.email, 'telefone', u.telefone, 'entidade', u.entidade, 'cargo', u.cargo,
        'pode_aprovar', u.pode_aprovar, 'estado', u.estado, 'tem_conta', u.auth_user_id IS NOT NULL,
        'convidado_em', u.convidado_em, 'conta_ligada_em', u.conta_ligada_em, 'ultimo_acesso_em', u.ultimo_acesso_em,
        'privacidade_em', u.privacidade_em, 'revogado_em', u.revogado_em, 'revogado_motivo', u.revogado_motivo, 'demo', u.demo,
        'edificios', coalesce((SELECT jsonb_agg(jsonb_build_object('edificio_id', pe.edificio_id, 'nome', e.nome, 'desde', pe.desde, 'ate', pe.ate)
                                                ORDER BY e.nome)
                                 FROM public.bmg_portal_edificios pe JOIN public.bmg_edificios e ON e.id = pe.edificio_id
                                WHERE pe.utilizador_id = u.id), '[]'::jsonb),
        'pedidos_pendentes', (SELECT count(*) FROM public.bmg_portal_pedidos pd WHERE pd.utilizador_id = u.id AND pd.estado = 'pendente'))
        ORDER BY (u.estado = 'revogado'), u.nome)
      FROM public.bmg_portal_utilizadores u WHERE u.organization_id = p_org AND u.anonimizado_em IS NULL), '[]'::jsonb),
    'pedidos', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', pd.id, 'edificio_id', pd.edificio_id, 'edificio_nome', e.nome, 'autor_nome', pd.autor_nome, 'tipo', pd.tipo,
        'titulo', pd.titulo, 'descricao', pd.descricao, 'espaco_nome', s.nome, 'servico', pd.servico, 'urgente', pd.urgente,
        'estado', pd.estado, 'resposta', pd.resposta, 'criado_em', pd.created_at, 'tratado_em', pd.tratado_em,
        'tratado_por_nome', pd.tratado_por_nome, 'ocorrencia_id', pd.ocorrencia_id, 'ocorrencia_numero', o.numero)
        ORDER BY (pd.estado = 'pendente') DESC, pd.created_at DESC)
      FROM public.bmg_portal_pedidos pd JOIN public.bmg_edificios e ON e.id = pd.edificio_id
      LEFT JOIN public.bmg_espacos s ON s.id = pd.espaco_id LEFT JOIN public.bmg_ocorrencias o ON o.id = pd.ocorrencia_id
     WHERE pd.organization_id = p_org AND (pd.estado = 'pendente' OR pd.created_at >= now() - interval '90 days')), '[]'::jsonb),
    -- sino do gestor FM: ocorrências do portal ainda sem responsável
    'por_atribuir', coalesce((SELECT jsonb_agg(jsonb_build_object('ocorrencia_id', o.id, 'numero', o.numero, 'titulo', o.titulo,
        'edificio_id', o.edificio_id, 'edificio_nome', e.nome, 'empresa', public.bmg_nome_curto(o.organization_id), 'criada_em', o.criada_em,
        'gestor_nome', public.bmg_pessoa_nome(e.gestor_pessoa_id)) ORDER BY o.criada_em)
      FROM public.bmg_ocorrencias o JOIN public.bmg_edificios e ON e.id = o.edificio_id
     WHERE e.organization_id = p_org AND o.origem = 'portal' AND o.estado <> 'resolvida' AND o.responsavel_pessoa_id IS NULL), '[]'::jsonb),
    'permissoes', jsonb_build_object('gerir', true));
END;
$function$;

-- Cria/atualiza um acesso. Campos: id ou organization_id; nome, email, telefone, entidade, cargo, pode_aprovar, edificios [uuid]
-- (substitui a lista: os que saem ficam com «até» = hoje). Com conta já ligada, o email não muda (criar outro acesso).
CREATE FUNCTION public.bmg_guardar_portal_utilizador(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_org uuid;
  v_email text := lower(btrim(coalesce(p ->> 'email', '')));
  v_tel text := nullif(regexp_replace(btrim(coalesce(p ->> 'telefone', '')), '\s+', ' ', 'g'), '');
  v_eds uuid[];
  v_c text;
BEGIN
  IF v_id IS NOT NULL THEN
    SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Acesso não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := u.organization_id;
  ELSE
    v_org := nullif(p ->> 'organization_id', '')::uuid;
  END IF;
  PERFORM public.bmg_exigir('bmg.portal.gerir', v_org, 'gerir o portal do cliente');
  IF u.id IS NOT NULL AND u.estado = 'revogado' THEN
    RAISE EXCEPTION 'BMG072: Este acesso foi revogado: crie um acesso novo.' USING ERRCODE = '23514';
  END IF;
  IF p ? 'edificios' THEN
    IF jsonb_typeof(p -> 'edificios') <> 'array' THEN RAISE EXCEPTION 'BMG005: edificios tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    v_eds := ARRAY(SELECT DISTINCT (x)::uuid FROM jsonb_array_elements_text(p -> 'edificios') x);
    IF EXISTS (SELECT 1 FROM unnest(v_eds) x WHERE NOT EXISTS (
                 SELECT 1 FROM public.bmg_edificios e WHERE e.id = x AND e.organization_id = v_org AND e.deleted_at IS NULL)) THEN
      RAISE EXCEPTION 'BMG004: Edifício não encontrado nesta empresa.' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  IF u.id IS NULL THEN
    IF v_eds IS NULL OR cardinality(v_eds) = 0 THEN
      RAISE EXCEPTION 'BMG005: escolha pelo menos um edifício.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.bmg_portal_utilizadores (organization_id, nome, email, telefone, entidade, cargo, pode_aprovar, demo, created_by, updated_by)
    VALUES (v_org, btrim(coalesce(p ->> 'nome', '')), v_email, v_tel, nullif(btrim(p ->> 'entidade'), ''), nullif(btrim(p ->> 'cargo'), ''),
            coalesce((p ->> 'pode_aprovar')::boolean, false),
            EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.id = ANY (v_eds) AND e.demo), auth.uid(), auth.uid())
    RETURNING * INTO u;
  ELSE
    IF p ? 'email' AND v_email <> u.email AND u.auth_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'BMG072: Com a conta já criada, o email não muda: revogue e crie um acesso novo.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_portal_utilizadores SET
      nome         = CASE WHEN p ? 'nome' THEN btrim(coalesce(p ->> 'nome', '')) ELSE nome END,
      email        = CASE WHEN p ? 'email' THEN v_email ELSE email END,
      telefone     = CASE WHEN p ? 'telefone' THEN v_tel ELSE telefone END,
      entidade     = CASE WHEN p ? 'entidade' THEN nullif(btrim(p ->> 'entidade'), '') ELSE entidade END,
      cargo        = CASE WHEN p ? 'cargo' THEN nullif(btrim(p ->> 'cargo'), '') ELSE cargo END,
      pode_aprovar = CASE WHEN p ? 'pode_aprovar' THEN coalesce((p ->> 'pode_aprovar')::boolean, false) ELSE pode_aprovar END,
      updated_by   = auth.uid()
     WHERE id = u.id RETURNING * INTO u;
    PERFORM public.bmg_portal_registar(u.id, 'dados_alterados', NULL, NULL, jsonb_build_object('campos', (SELECT jsonb_agg(k) FROM jsonb_object_keys(p) k WHERE k NOT IN ('id', 'organization_id'))));
  END IF;

  IF v_eds IS NOT NULL THEN
    -- os que saem: terminam hoje (ou apagam-se se começavam hoje)
    DELETE FROM public.bmg_portal_edificios WHERE utilizador_id = u.id AND NOT (edificio_id = ANY (v_eds)) AND desde >= current_date;
    UPDATE public.bmg_portal_edificios SET ate = current_date
     WHERE utilizador_id = u.id AND NOT (edificio_id = ANY (v_eds)) AND (ate IS NULL OR ate > current_date);
    -- os que entram (ou voltam)
    INSERT INTO public.bmg_portal_edificios (organization_id, utilizador_id, edificio_id, demo, created_by)
    SELECT v_org, u.id, x, u.demo, auth.uid() FROM unnest(v_eds) x
    ON CONFLICT (utilizador_id, edificio_id) DO UPDATE SET ate = NULL;
  END IF;
  RETURN u.id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_suspender_portal_utilizador(p_id uuid, p_suspender boolean DEFAULT true)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_novo text;
BEGIN
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Acesso não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.portal.gerir', u.organization_id, 'gerir o portal do cliente');
  IF u.estado = 'revogado' THEN RAISE EXCEPTION 'BMG072: Este acesso foi revogado.' USING ERRCODE = '23514'; END IF;
  v_novo := CASE WHEN coalesce(p_suspender, true) THEN 'suspenso'
                 WHEN u.auth_user_id IS NULL THEN 'convidado' ELSE 'ativo' END;
  UPDATE public.bmg_portal_utilizadores SET estado = v_novo, updated_by = auth.uid() WHERE id = u.id;
  PERFORM public.bmg_portal_registar(u.id, CASE WHEN v_novo = 'suspenso' THEN 'suspenso' ELSE 'reativado' END);
  RETURN v_novo;
END;
$function$;

-- Revoga: o cliente deixa de entrar logo; as ligações aos edifícios terminam hoje. Os dados pessoais anonimizam-se 12 meses depois.
CREATE FUNCTION public.bmg_revogar_portal_utilizador(p_id uuid, p_motivo text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  u public.bmg_portal_utilizadores%ROWTYPE;
BEGIN
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Acesso não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.portal.gerir', u.organization_id, 'gerir o portal do cliente');
  IF u.estado = 'revogado' THEN RAISE EXCEPTION 'BMG072: Este acesso já foi revogado.' USING ERRCODE = '23514'; END IF;
  UPDATE public.bmg_portal_utilizadores SET estado = 'revogado', revogado_em = now(), revogado_por = auth.uid(),
         revogado_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 1000), ''), updated_by = auth.uid()
   WHERE id = u.id;
  DELETE FROM public.bmg_portal_edificios WHERE utilizador_id = u.id AND desde >= current_date;
  UPDATE public.bmg_portal_edificios SET ate = current_date WHERE utilizador_id = u.id AND (ate IS NULL OR ate > current_date);
  PERFORM public.bmg_portal_registar(u.id, 'revogado', NULL, NULL, jsonb_build_object('motivo', nullif(btrim(coalesce(p_motivo, '')), '')));
END;
$function$;

-- Chamada pela Edge Function bmg-portal (ação «convidar») com o JWT de QUEM convida: confirma a permissão e devolve os dados
-- do convite. Não cria a conta (isso é da Edge Function, com a chave de serviço).
CREATE FUNCTION public.bmg_portal_preparar_convite(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  u public.bmg_portal_utilizadores%ROWTYPE;
BEGIN
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Acesso não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.portal.gerir', u.organization_id, 'convidar para o portal do cliente');
  IF u.estado IN ('revogado', 'suspenso') THEN
    RAISE EXCEPTION 'BMG072: Acesso suspenso ou revogado: reative-o antes de convidar.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_portal_utilizadores SET convidado_em = now(), convidado_por = auth.uid(), updated_by = auth.uid() WHERE id = u.id;
  PERFORM public.bmg_portal_registar(u.id, 'convite');
  RETURN jsonb_build_object('id', u.id, 'organization_id', u.organization_id, 'nome', u.nome, 'email', u.email,
    'entidade', u.entidade, 'auth_user_id', u.auth_user_id,
    'conta_existe', u.auth_user_id IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u.auth_user_id),
    'empresa', public.bmg_nome_curto(u.organization_id),
    'edificios', (SELECT jsonb_agg(e.nome ORDER BY e.nome) FROM public.bmg_portal_edificios pe JOIN public.bmg_edificios e ON e.id = pe.edificio_id
                   WHERE pe.utilizador_id = u.id AND (pe.ate IS NULL OR pe.ate >= current_date)));
END;
$function$;

-- Liga a conta do Supabase Auth ao acesso (Edge Function bmg-portal, com o JWT de quem convida). A conta tem de existir, ter o
-- MESMO email do acesso e não ser de um colaborador (sem associações ativas que não sejam de cliente) — o padrão de
-- create-client-portal-access (portal_email_is_crm_user). Substitui uma ligação antiga só se essa conta já não existir.
CREATE FUNCTION public.bmg_portal_ligar_conta(p_id uuid, p_auth_user uuid)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_email text;
BEGIN
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Acesso não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.portal.gerir', u.organization_id, 'convidar para o portal do cliente');
  IF u.estado IN ('revogado', 'suspenso') THEN
    RAISE EXCEPTION 'BMG072: Acesso suspenso ou revogado.' USING ERRCODE = '23514';
  END IF;
  SELECT lower(a.email) INTO v_email FROM auth.users a WHERE a.id = p_auth_user;
  IF v_email IS NULL OR v_email <> u.email THEN
    RAISE EXCEPTION 'BMG072: A conta não existe ou o email não coincide com o do acesso.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_users au JOIN public.anew_memberships m ON m.user_id = au.id
              WHERE au.auth_user_id = p_auth_user AND m.status = 'active' AND m.role_is_client IS NOT TRUE) THEN
    RAISE EXCEPTION 'BMG072: Este email é de um colaborador: o portal do cliente usa contas próprias.' USING ERRCODE = '23514';
  END IF;
  IF u.auth_user_id IS NOT NULL AND u.auth_user_id <> p_auth_user AND EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u.auth_user_id) THEN
    RAISE EXCEPTION 'BMG072: Este acesso já tem outra conta.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_portal_utilizadores x WHERE x.auth_user_id = p_auth_user AND x.id <> u.id AND x.estado <> 'revogado') THEN
    RAISE EXCEPTION 'BMG072: Esta conta já está ligada a outro acesso do portal.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_portal_utilizadores SET auth_user_id = p_auth_user, conta_ligada_em = coalesce(conta_ligada_em, now()),
         estado = 'ativo', updated_by = auth.uid()
   WHERE id = u.id;
  PERFORM public.bmg_portal_registar(u.id, 'conta_ligada');
  RETURN 'ativo';
END;
$function$;

-- Trata um pedido pendente: 'converter' (em ocorrência; dados: servico ou organization_id, prioridade), 'responder' ou 'recusar'
-- (dados: resposta, obrigatória). Devolve {estado, ocorrencia_id}.
CREATE FUNCTION public.bmg_portal_tratar_pedido(p_id uuid, p_acao text, p_dados jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  pd public.bmg_portal_pedidos%ROWTYPE;
  v_org uuid; v_oc uuid; v_prio text; v_nome text := public.bmg_nome_utilizador();
  v_resp text := nullif(btrim(coalesce(p ->> 'resposta', '')), '');
BEGIN
  SELECT * INTO pd FROM public.bmg_portal_pedidos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pedido não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.portal.gerir', pd.organization_id, 'tratar pedidos do portal');
  IF pd.estado <> 'pendente' THEN RAISE EXCEPTION 'BMG076: Este pedido já foi tratado.' USING ERRCODE = '23514'; END IF;
  IF p_acao = 'converter' THEN
    v_org := coalesce(nullif(p ->> 'organization_id', '')::uuid, public.bmg_portal_empresa_servico(pd.edificio_id, coalesce(nullif(p ->> 'servico', ''), pd.servico)));
    v_prio := coalesce(nullif(p ->> 'prioridade', ''), CASE WHEN pd.urgente THEN 'alta' ELSE 'media' END);
    IF v_prio NOT IN ('alta', 'media', 'baixa') THEN RAISE EXCEPTION 'BMG005: prioridade inválida.' USING ERRCODE = '22023'; END IF;
    v_oc := public.bmg_portal_criar_ocorrencia(pd.id, v_org, v_prio, v_nome);
    UPDATE public.bmg_portal_pedidos SET estado = 'convertido', ocorrencia_id = v_oc, resposta = v_resp, tratado_em = now(),
           tratado_por = auth.uid(), tratado_por_nome = v_nome WHERE id = pd.id;
  ELSIF p_acao IN ('responder', 'recusar') THEN
    IF v_resp IS NULL OR length(v_resp) > 2000 THEN RAISE EXCEPTION 'BMG005: a resposta é obrigatória (até 2000 caracteres).' USING ERRCODE = '22023'; END IF;
    UPDATE public.bmg_portal_pedidos SET estado = CASE WHEN p_acao = 'responder' THEN 'respondido' ELSE 'recusado' END,
           resposta = v_resp, tratado_em = now(), tratado_por = auth.uid(), tratado_por_nome = v_nome WHERE id = pd.id;
  ELSE
    RAISE EXCEPTION 'BMG005: ação inválida (converter, responder ou recusar).' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object('estado', (SELECT estado FROM public.bmg_portal_pedidos WHERE id = pd.id), 'ocorrencia_id', v_oc);
END;
$function$;

-- ==============================================================================
-- 4. RPC do cliente
-- ==============================================================================
-- Quem sou: {acesso, utilizador{...}, edificios[...]}. Para uma conta que não é do portal devolve {acesso:false}.
-- Regista o acesso (uma vez por dia) e atualiza ultimo_acesso_em.
CREATE FUNCTION public.bmg_portal_eu()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  u public.bmg_portal_utilizadores%ROWTYPE;
BEGIN
  IF v_u IS NULL THEN
    RETURN jsonb_build_object('acesso', false,
      'estado', (SELECT x.estado FROM public.bmg_portal_utilizadores x WHERE x.auth_user_id = auth.uid() AND auth.uid() IS NOT NULL
                  ORDER BY (x.estado = 'revogado'), x.updated_at DESC LIMIT 1));
  END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = v_u;
  IF u.ultimo_acesso_em IS NULL OR (u.ultimo_acesso_em AT TIME ZONE 'Europe/Lisbon')::date < public.bmg_hoje() THEN
    PERFORM public.bmg_portal_registar(u.id, 'acesso');
  END IF;
  UPDATE public.bmg_portal_utilizadores SET ultimo_acesso_em = now() WHERE id = u.id;
  RETURN jsonb_build_object('acesso', true, 'marca', 'BMG-Services',
    'utilizador', jsonb_build_object('id', u.id, 'nome', u.nome, 'email', u.email, 'telefone', u.telefone, 'entidade', u.entidade,
                                     'cargo', u.cargo, 'pode_aprovar', u.pode_aprovar, 'privacidade_em', u.privacidade_em),
    'edificios', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'morada', e.morada) ORDER BY e.nome)
                             FROM public.bmg_portal_edificios pe JOIN public.bmg_edificios e ON e.id = pe.edificio_id
                            WHERE pe.utilizador_id = u.id AND e.deleted_at IS NULL AND pe.desde <= public.bmg_hoje()
                              AND (pe.ate IS NULL OR pe.ate >= public.bmg_hoje())), '[]'::jsonb));
END;
$function$;

CREATE FUNCTION public.bmg_portal_aceitar_privacidade()
RETURNS timestamptz LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  v_em timestamptz;
BEGIN
  IF v_u IS NULL THEN RAISE EXCEPTION 'BMG075: Sem acesso ao portal do cliente.' USING ERRCODE = '42501'; END IF;
  UPDATE public.bmg_portal_utilizadores SET privacidade_em = coalesce(privacidade_em, now()) WHERE id = v_u RETURNING privacidade_em INTO v_em;
  PERFORM public.bmg_portal_registar(v_u, 'privacidade');
  RETURN v_em;
END;
$function$;

-- A página do portal de um edifício (cliente) ou a sua pré-visualização (gestão com bmg.portal.gerir na dona).
CREATE FUNCTION public.bmg_portal_ler(p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_modo text := public.bmg_portal_exigir_edificio(p_edificio);
  v_u uuid := public.bmg_portal_sessao();
  e public.bmg_edificios%ROWTYPE;
  v_aprova boolean := false;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio;
  IF v_modo = 'cliente' THEN
    SELECT pode_aprovar INTO v_aprova FROM public.bmg_portal_utilizadores WHERE id = v_u;
  END IF;
  RETURN jsonb_build_object(
    'modo', v_modo, 'pre_visualizacao', v_modo = 'gestao', 'marca', 'BMG-Services',
    'edificio', jsonb_build_object('id', e.id, 'nome', e.nome, 'morada', e.morada, 'cliente', e.admin_nome,
      'maquete', jsonb_build_object('pisos', e.pisos, 'caves', e.caves, 'fracoes_por_piso', e.fracoes_por_piso, 'ano', e.ano,
        'estilo', e.estilo, 'cobertura', e.cobertura, 'cor', e.cor, 'largura', e.largura, 'profundidade', e.profundidade,
        'altura_piso', e.altura_piso)),
    'gestor', jsonb_build_object('nome', coalesce(public.bmg_pessoa_nome(e.gestor_pessoa_id), 'BMG-Services'),
      'telefone', (SELECT p.telefone_trabalho FROM public.pessoas p WHERE p.id = e.gestor_pessoa_id)),
    'espacos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome) ORDER BY s.nivel, s.nome)
                           FROM public.bmg_espacos s WHERE s.edificio_id = e.id), '[]'::jsonb),
    'servicos', coalesce((SELECT jsonb_agg(DISTINCT CASE l.papel WHEN 'gestor' THEN 'fm' ELSE l.papel END)
                            FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND (l.ate IS NULL OR l.ate >= current_date)), '[]'::jsonb),
    'ocorrencias', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', o.id, 'numero', o.numero, 'titulo', o.titulo, 'servico', public.bmg_servico_cliente(o.organization_id),
        'espaco', s.nome, 'criada_em', o.criada_em, 'resolvida_em', o.resolvida_em, 'origem_portal', o.origem = 'portal',
        'estado', o.estado, 'estado_cliente', CASE o.estado WHEN 'aberta' THEN 'Recebida' WHEN 'em_curso' THEN 'Em tratamento' ELSE 'Resolvida' END,
        'resposta_ate', CASE WHEN o.sla_horas IS NULL OR o.estado = 'resolvida' THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END,
        'estimativa', (SELECT jsonb_build_object('id', x.id, 'versao', x.versao, 'valor', x.valor, 'descricao', x.descricao,
                                                 'estado', x.estado, 'enviada_em', x.enviada_em, 'decidida_em', x.decidida_em,
                                                 'pode_decidir', v_aprova AND x.estado = 'enviada')
                         FROM public.bmg_estimativas x
                        WHERE x.ocorrencia_id = o.id AND x.estado IN ('enviada', 'aprovada', 'recusada')
                        ORDER BY x.versao DESC LIMIT 1))
        ORDER BY (o.estado = 'resolvida'), o.criada_em DESC)
      FROM (SELECT * FROM public.bmg_ocorrencias oo WHERE oo.edificio_id = e.id
             AND (oo.estado <> 'resolvida' OR oo.resolvida_em >= now() - interval '90 days')
             ORDER BY (oo.estado = 'resolvida'), oo.criada_em DESC LIMIT 50) o
      LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id), '[]'::jsonb),
    'em_tratamento', (SELECT count(*) FROM public.bmg_ocorrencias o WHERE o.edificio_id = e.id AND o.estado <> 'resolvida'),
    'pedidos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', pd.id, 'tipo', pd.tipo, 'titulo', pd.titulo, 'estado', pd.estado,
        'urgente', pd.urgente, 'criado_em', pd.created_at, 'resposta', pd.resposta, 'tratado_em', pd.tratado_em,
        'ocorrencia_numero', (SELECT o.numero FROM public.bmg_ocorrencias o WHERE o.id = pd.ocorrencia_id))
        ORDER BY pd.created_at DESC)
      FROM (SELECT * FROM public.bmg_portal_pedidos x WHERE x.edificio_id = e.id ORDER BY x.created_at DESC LIMIT 30) pd), '[]'::jsonb),
    'contratos', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'numero', c.numero, 'servico', public.bmg_servico_cliente(c.organization_id), 'servico_nome', c.servico_nome,
        'valor_mensal', public.bmg_contrato_valor_em(c.id, public.bmg_hoje()), 'periodicidade', c.periodicidade,
        'inicio', c.inicio, 'renovacao', c.renovacao, 'renovacao_automatica', c.renovacao_automatica, 'duracao_meses', c.duracao_meses,
        'sla_urgente_h', c.sla_urgente_h, 'sla_normal_h', c.sla_normal_h,
        'estado', public.bmg_contrato_estado_vista(c.estado, c.renovacao), 'fim_em', c.fim_em) ORDER BY c.servico_codigo)
      FROM public.bmg_contratos c WHERE c.edificio_id = e.id AND c.estado IN ('ativo', 'denunciado')), '[]'::jsonb),
    'faturas', public.bmg_portal_faturas_json(e.id),
    'relatorios', coalesce((SELECT jsonb_agg(jsonb_build_object('mes', x.mes, 'versao', x.versao, 'enviado_em', x.enviado_em,
                                                                'retificado', x.versao > 1) ORDER BY x.mes DESC)
      FROM (SELECT DISTINCT ON (v.mes) v.mes, v.versao, v.enviado_em FROM public.bmg_relatorio_envios v
             WHERE v.edificio_id = e.id ORDER BY v.mes DESC, v.versao DESC LIMIT 24) x), '[]'::jsonb),
    'permissoes', jsonb_build_object('pedir', v_modo = 'cliente', 'aprovar_estimativas', v_aprova));
END;
$function$;

-- Novo pedido do cliente. Dados: tipo ('avaria' por omissão | 'pedido'), titulo, descricao, espaco_id, urgente, servico
-- ('fm','manutencao','limpeza','concierge'; opcional). Avaria → ocorrência criada logo. Máx. 20 pedidos por conta e dia.
CREATE FUNCTION public.bmg_portal_pedir(p_edificio uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_modo text := public.bmg_portal_exigir_edificio(p_edificio);
  v_u uuid := public.bmg_portal_sessao();
  u public.bmg_portal_utilizadores%ROWTYPE;
  e public.bmg_edificios%ROWTYPE;
  v_tipo text := coalesce(nullif(p ->> 'tipo', ''), 'avaria');
  v_serv text := nullif(p ->> 'servico', '');
  v_esp uuid := nullif(p ->> 'espaco_id', '')::uuid;
  v_urg boolean := coalesce((p ->> 'urgente')::boolean, false);
  v_id uuid; v_oc uuid; v_org uuid; v_c text;
BEGIN
  IF v_modo <> 'cliente' THEN
    RAISE EXCEPTION 'BMG075: Na pré-visualização não se fazem pedidos: só o cliente pede pelo portal.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = v_u;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio;
  IF v_tipo NOT IN ('avaria', 'pedido') THEN RAISE EXCEPTION 'BMG005: tipo inválido.' USING ERRCODE = '22023'; END IF;
  IF nullif(btrim(p ->> 'titulo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: Descreva o que se passa.' USING ERRCODE = '22023'; END IF;
  IF v_esp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.id = v_esp AND s.edificio_id = e.id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF (SELECT count(*) FROM public.bmg_portal_pedidos x WHERE x.utilizador_id = u.id AND x.created_at >= now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'BMG074: Limite de pedidos por dia atingido. Contacte o seu gestor de Facility Management.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.bmg_portal_pedidos (organization_id, edificio_id, utilizador_id, autor_nome, tipo, titulo, descricao, espaco_id,
                                         servico, urgente, demo)
  VALUES (e.organization_id, e.id, u.id, u.nome, v_tipo, btrim(p ->> 'titulo'), nullif(btrim(p ->> 'descricao'), ''), v_esp,
          v_serv, v_urg, u.demo OR e.demo)
  RETURNING id INTO v_id;
  IF v_tipo = 'avaria' THEN
    v_org := public.bmg_portal_empresa_servico(e.id, v_serv);
    v_oc := public.bmg_portal_criar_ocorrencia(v_id, v_org, CASE WHEN v_urg THEN 'alta' ELSE 'media' END,
                                               'Portal: ' || u.nome || coalesce(' (' || u.entidade || ')', ''));
    UPDATE public.bmg_portal_pedidos SET estado = 'convertido', ocorrencia_id = v_oc, tratado_em = now() WHERE id = v_id;
  END IF;
  PERFORM public.bmg_portal_registar(u.id, 'pedido', e.id, v_id, jsonb_build_object('tipo', v_tipo, 'ocorrencia_id', v_oc));
  RETURN jsonb_build_object('pedido_id', v_id, 'estado', CASE WHEN v_oc IS NULL THEN 'pendente' ELSE 'convertido' END,
    'ocorrencia_id', v_oc, 'ocorrencia_numero', (SELECT o.numero FROM public.bmg_ocorrencias o WHERE o.id = v_oc));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Relatório enviado (a última versão) de um mês; sem mês = o último enviado. Cliente ou pré-visualização da gestão.
CREATE FUNCTION public.bmg_portal_ler_relatorio(p_edificio uuid, p_mes date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_modo text := public.bmg_portal_exigir_edificio(p_edificio);
  v public.bmg_relatorio_envios%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.bmg_relatorio_envios x
   WHERE x.edificio_id = p_edificio AND (p_mes IS NULL OR x.mes = date_trunc('month', p_mes)::date)
   ORDER BY x.mes DESC, x.versao DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ainda não há relatório enviado para este mês.' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object('modo', v_modo, 'mes', v.mes, 'versao', v.versao, 'enviado_em', v.enviado_em,
                            'retificacao', v.motivo_retificacao, 'documento', v.conteudo);
END;
$function$;

-- Para a Edge Function bmg-portal (ação «enviar_codigo», com o JWT do cliente): confirma que o cliente pode decidir esta
-- estimativa e devolve o telefone do próprio acesso para o código SMS.
CREATE FUNCTION public.bmg_portal_otp_alvo(p_estimativa uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  u public.bmg_portal_utilizadores%ROWTYPE;
  x public.bmg_estimativas%ROWTYPE;
BEGIN
  IF v_u IS NULL THEN RAISE EXCEPTION 'BMG075: Sem acesso ao portal do cliente.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = v_u;
  SELECT * INTO x FROM public.bmg_estimativas WHERE id = p_estimativa;
  IF NOT FOUND OR NOT public.bmg_portal_ve_edificio(v_u, x.edificio_id) THEN
    RAISE EXCEPTION 'BMG004: Estimativa não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT u.pode_aprovar THEN RAISE EXCEPTION 'BMG075: Este acesso não aprova estimativas.' USING ERRCODE = '42501'; END IF;
  IF x.estado <> 'enviada' THEN RAISE EXCEPTION 'BMG012: Só se aprova ou recusa uma estimativa enviada ao cliente.' USING ERRCODE = '23514'; END IF;
  IF u.telefone IS NULL THEN RAISE EXCEPTION 'BMG073: Sem telemóvel para o código SMS: peça ao gestor para o registar.' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('telefone', u.telefone, 'nome', u.nome, 'estimativa_id', x.id, 'valor', x.valor);
END;
$function$;

-- O cliente aprova ou recusa uma estimativa de corretiva. Exige um código SMS verificado há menos de 10 minutos para ESTA
-- estimativa e ESTA conta (sms_otp_codes: reference_type 'bmg_estimativa', purpose 'bmg_estimativa_decisao'), consumido aqui
-- de forma atómica (não se reutiliza). Mesmo efeito que bmg_aprovar_estimativa (Fase 1): estimativa aprovada/recusada, valor
-- extra nas fora de contrato, evento na ocorrência. O portão da corretiva continua no gatilho da Fase 1.
CREATE FUNCTION public.bmg_portal_decidir_estimativa(p_estimativa uuid, p_aprovada boolean, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_est public.bmg_estimativas%ROWTYPE;
  o public.bmg_ocorrencias%ROWTYPE;
  v_otp uuid;
  v_nome text;
  v_nota text := nullif(left(btrim(coalesce(p_nota, '')), 2000), '');
BEGIN
  IF v_u IS NULL THEN RAISE EXCEPTION 'BMG075: Sem acesso ao portal do cliente.' USING ERRCODE = '42501'; END IF;
  IF p_aprovada IS NULL THEN RAISE EXCEPTION 'BMG005: p_aprovada é obrigatório.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = v_u;
  SELECT * INTO v_est FROM public.bmg_estimativas WHERE id = p_estimativa FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_portal_ve_edificio(v_u, v_est.edificio_id) THEN
    RAISE EXCEPTION 'BMG004: Estimativa não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT u.pode_aprovar THEN RAISE EXCEPTION 'BMG075: Este acesso não aprova estimativas.' USING ERRCODE = '42501'; END IF;
  IF v_est.estado IN ('aprovada', 'recusada', 'substituida') THEN
    RAISE EXCEPTION 'BMG011: Esta estimativa já foi decidida e não pode ser alterada.' USING ERRCODE = '23514';
  END IF;
  IF v_est.estado <> 'enviada' THEN
    RAISE EXCEPTION 'BMG012: Só se aprova ou recusa uma estimativa enviada ao cliente.' USING ERRCODE = '23514';
  END IF;
  -- código SMS: o mais recente verificado e por consumir, desta conta e desta estimativa
  UPDATE public.sms_otp_codes c SET consumed_at = now()
   WHERE c.id = (SELECT s.id FROM public.sms_otp_codes s
                  WHERE s.auth_user_id = auth.uid() AND s.reference_id = p_estimativa AND s.reference_type = 'bmg_estimativa'
                    AND s.purpose = 'bmg_estimativa_decisao' AND s.verified_at IS NOT NULL AND s.consumed_at IS NULL
                    AND s.verified_at >= now() - interval '10 minutes'
                  ORDER BY s.verified_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
     AND c.consumed_at IS NULL
  RETURNING c.id INTO v_otp;
  IF v_otp IS NULL THEN
    RAISE EXCEPTION 'BMG073: Confirme a decisão com o código enviado por SMS (válido 10 minutos depois de verificado).' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = v_est.ocorrencia_id FOR UPDATE;
  v_nome := left('Portal: ' || u.nome || coalesce(' (' || u.entidade || ')', ''), 200);
  UPDATE public.bmg_estimativas SET estado = CASE WHEN p_aprovada THEN 'aprovada' ELSE 'recusada' END,
         decidida_em = now(), decidida_por = auth.uid(), decidida_por_nome = v_nome, nota_decisao = v_nota
   WHERE id = v_est.id;
  IF p_aprovada AND o.fora_contrato AND o.orcamento_extra = 0 THEN
    UPDATE public.bmg_ocorrencias SET orcamento_extra = v_est.valor, updated_by = auth.uid() WHERE id = o.id;
  END IF;
  INSERT INTO public.bmg_ocorrencia_eventos (organization_id, edificio_id, ocorrencia_id, tipo, texto, dados, por, por_nome, demo)
  VALUES (o.organization_id, o.edificio_id, o.id, 'aprovacao',
          left(CASE WHEN p_aprovada THEN 'Cliente aprovou a estimativa v' ELSE 'Cliente recusou a estimativa v' END || v_est.versao
               || ' no portal (código SMS)' || CASE WHEN v_nota IS NULL THEN '' ELSE ': ' || v_nota END, 4000),
          jsonb_build_object('estimativa_id', v_est.id, 'aprovada', p_aprovada, 'via', 'portal', 'portal_utilizador_id', u.id,
                             'otp_id', v_otp, 'prova', 'OTP_SMS_VERIFIED'),
          auth.uid(), v_nome, o.demo);
  PERFORM public.bmg_portal_registar(u.id, CASE WHEN p_aprovada THEN 'estimativa_aprovada' ELSE 'estimativa_recusada' END,
                                     o.edificio_id, v_est.id, jsonb_build_object('otp_id', v_otp, 'valor', v_est.valor));
  RETURN jsonb_build_object('estimativa_id', v_est.id, 'estado', CASE WHEN p_aprovada THEN 'aprovada' ELSE 'recusada' END,
                            'decidida_em', now());
END;
$function$;

-- ==============================================================================
-- 5. Retenção RGPD (só service_role / pg_cron)
-- ==============================================================================
CREATE FUNCTION public.bmg_portal_rgpd_limpar()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_reg bigint; v_anon bigint;
BEGIN
  DELETE FROM public.bmg_portal_registos WHERE em < now() - interval '24 months';
  GET DIAGNOSTICS v_reg = ROW_COUNT;
  WITH a AS (
    UPDATE public.bmg_portal_utilizadores SET nome = 'Utilizador removido', email = 'removido-' || id::text || '@anonimizado.invalid',
           telefone = NULL, cargo = NULL, auth_user_id = NULL, pode_aprovar = false, anonimizado_em = now()
     WHERE estado = 'revogado' AND anonimizado_em IS NULL AND revogado_em < now() - interval '12 months'
    RETURNING id)
  SELECT count(*) INTO v_anon FROM a;
  UPDATE public.bmg_portal_pedidos pd SET autor_nome = 'Utilizador removido'
    FROM public.bmg_portal_utilizadores u
   WHERE pd.utilizador_id = u.id AND u.anonimizado_em IS NOT NULL AND pd.autor_nome IS DISTINCT FROM 'Utilizador removido';
  RETURN jsonb_build_object('registos_apagados', v_reg, 'acessos_anonimizados', v_anon);
END;
$function$;

-- ==============================================================================
-- 6. Privilégios das funções e tarefa diária
-- ==============================================================================
DO $priv$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND (p.proname LIKE 'bmg\_portal\_%' OR p.proname IN ('bmg_ler_portal_acessos',
              'bmg_guardar_portal_utilizador', 'bmg_suspender_portal_utilizador', 'bmg_revogar_portal_utilizador')) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    IF f.proname NOT IN ('bmg_portal_sessao', 'bmg_portal_ve_edificio', 'bmg_portal_exigir_edificio', 'bmg_portal_registar',
                         'bmg_portal_empresa_servico', 'bmg_portal_criar_ocorrencia', 'bmg_portal_faturas_json', 'bmg_portal_rgpd_limpar') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
  END LOOP;
END;
$priv$;

SELECT cron.schedule('bmg-portal-retencao-diaria', '40 2 * * *', 'SELECT public.bmg_portal_rgpd_limpar()');

-- ==============================================================================
-- 7. Verificação
-- ==============================================================================
DO $verif$
BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname IN ('bmg_portal_utilizadores', 'bmg_portal_edificios', 'bmg_portal_pedidos', 'bmg_portal_registos')
         AND c.relrowsecurity) <> 4 THEN
    RAISE EXCEPTION 'V1: tabelas sem RLS.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_portal_criar_ocorrencia(uuid, uuid, text, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_portal_rgpd_limpar()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_portal_ler(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_portal_decidir_estimativa(uuid, boolean, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: privilégios das funções errados.';
  END IF;
  IF has_table_privilege('authenticated', 'public.bmg_portal_registos', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_portal_pedidos', 'INSERT')
     OR has_table_privilege('anon', 'public.bmg_portal_utilizadores', 'SELECT') THEN
    RAISE EXCEPTION 'V3: privilégios das tabelas errados.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-portal-retencao-diaria') THEN RAISE EXCEPTION 'V4: falta a tarefa diária.'; END IF;
END;
$verif$;

COMMIT;
