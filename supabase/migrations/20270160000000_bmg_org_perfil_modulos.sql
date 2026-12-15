-- ==============================================================================
-- 20270160000000 — BMG-Services, Fase 0: perfil e módulos da empresa (org_perfil, org_modulos), org_modulo_ativo(),
--                  rpc_org_contexto()
-- ==============================================================================
-- Plano: vault/olyvia-edificios/plano-implementacao-rh-pessoas.md (Fase 0) e modelo-dados-bmg.md (secção 8).
-- RASCUNHO (15/12/2026): ainda não aprovado. Sem dados (a semente é 20270160020000).
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada):
--  · org_perfil  (1 linha por organização): tipo_negocio, tema ('olyvia'|'bmg'), cor_acento (#RRGGBB), logo_path.
--  · org_modulos (organização, módulo, ativo): «módulo» = id de uma secção ou de um item de topo de menuConfig.ts
--    (ex.: 'operacao', 'inventory', 'frota') ou uma chave BMG nova com o prefixo bmg_ (ex.: 'bmg_edificios').
--  · org_minhas_organizacoes(): as organizações onde a conta tem associação ATIVA e não de cliente (auxiliar das políticas).
--  · org_modulo_ativo(org, modulo): chaves bmg_* só são verdadeiras com uma linha ativo=true (desligadas por omissão);
--    as outras só são falsas com uma linha ativo=false (ligadas por omissão). Sem linhas = tudo como hoje.
--  · rpc_org_contexto(org): o que o frontend precisa para o tema e o menu da empresa ativa, num só pedido.
-- Mudelar (e qualquer organização sem linhas): rpc_org_contexto devolve {"tema":null,"cor_acento":null,"tipo_negocio":null,
-- "modulos":{}} e org_modulo_ativo dá o comportamento de hoje (todos os módulos existentes ligados, nenhum bmg_*).
-- Escrita: nenhuma política de escrita para clientes (só migrações / service_role / futuras RPC SECURITY DEFINER).
-- Reversão: DROP FUNCTION rpc_org_contexto(uuid), org_modulo_ativo(uuid,text), org_minhas_organizacoes();
--           DROP TABLE org_modulos, org_perfil.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  -- dependências
  IF to_regclass('public.anew_organizations') IS NULL OR to_regclass('public.anew_memberships') IS NULL
     OR to_regclass('public.anew_users') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam anew_organizations / anew_memberships / anew_users.';
  END IF;
  IF to_regprocedure('public.is_system_admin_user(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta public.is_system_admin_user(uuid).';
  END IF;
  IF to_regprocedure('public.update_updated_at_column()') IS NULL THEN
    RAISE EXCEPTION 'G1: falta public.update_updated_at_column().';
  END IF;
  -- nada disto pode existir (nunca CREATE OR REPLACE de uma função existente)
  IF to_regclass('public.org_perfil') IS NOT NULL OR to_regclass('public.org_modulos') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: org_perfil / org_modulos já existem.';
  END IF;
  IF to_regprocedure('public.org_minhas_organizacoes()') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: public.org_minhas_organizacoes() já existe.';
  END IF;
  IF to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: public.org_modulo_ativo(uuid, text) já existe.';
  END IF;
  IF to_regprocedure('public.rpc_org_contexto(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: public.rpc_org_contexto(uuid) já existe.';
  END IF;
  -- nenhuma outra sobrecarga com o mesmo nome (evita ambiguidades nas chamadas por nome)
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('org_minhas_organizacoes', 'org_modulo_ativo', 'rpc_org_contexto')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes noutra assinatura.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.org_perfil (
  organization_id uuid PRIMARY KEY REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  tipo_negocio    text NOT NULL CHECK (tipo_negocio IN ('obras', 'limpeza', 'manutencao', 'gestao_fm', 'holding')),
  tema            text NOT NULL DEFAULT 'olyvia' CHECK (tema IN ('olyvia', 'bmg')),
  cor_acento      text NULL CHECK (cor_acento IS NULL OR cor_acento ~ '^#[0-9A-Fa-f]{6}$'),
  logo_path       text NULL CHECK (logo_path IS NULL OR (length(logo_path) BETWEEN 1 AND 500 AND logo_path !~ '\.\.')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.org_perfil IS
  'BMG Fase 0: tipo de negócio, tema e acento da organização. Sem linha = tema e menu de hoje (Mudelar). Escrita só por migração/RPC.';

CREATE TABLE public.org_modulos (
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  modulo          text NOT NULL CHECK (modulo ~ '^[a-z][a-z0-9_-]{1,59}$'),
  ativo           boolean NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, modulo)
);
COMMENT ON TABLE public.org_modulos IS
  'BMG Fase 0: módulos por organização (ids de menuConfig.ts ou chaves bmg_*). Regra em org_modulo_ativo(): bmg_* desligados e os restantes ligados por omissão.';

CREATE TRIGGER trg_org_perfil_updated_at BEFORE UPDATE ON public.org_perfil
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_org_modulos_updated_at BEFORE UPDATE ON public.org_modulos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Privilégios: as predefinições do esquema dão tudo a anon/authenticated em tabelas novas; aqui só leitura a authenticated.
REVOKE ALL ON public.org_perfil  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.org_modulos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_perfil  TO authenticated;
GRANT SELECT ON public.org_modulos TO authenticated;
GRANT ALL ON public.org_perfil  TO service_role;
GRANT ALL ON public.org_modulos TO service_role;

-- ==============================================================================
-- 2. Auxiliar das políticas: organizações com associação ativa (não de cliente) da conta da sessão
-- ==============================================================================
-- Sem parâmetro de utilizador: só responde pela própria sessão (auth.uid()), não serve para sondar outras contas.
CREATE FUNCTION public.org_minhas_organizacoes()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT DISTINCT m.organization_id
    FROM public.anew_users u
    JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.auth_user_id = (SELECT auth.uid())
     AND u.deleted_at IS NULL
     AND m.status = 'active'
     AND m.role_is_client IS NOT TRUE
$function$;
REVOKE ALL ON FUNCTION public.org_minhas_organizacoes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.org_minhas_organizacoes() TO authenticated, service_role;

-- ==============================================================================
-- 3. RLS: leitura para membros ativos da organização ou administrador de sistema; nenhuma política de escrita
-- ==============================================================================
ALTER TABLE public.org_perfil  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_modulos ENABLE ROW LEVEL SECURITY;

-- (SELECT ...) = initplan: avaliado uma vez por consulta, não por linha.
CREATE POLICY org_perfil_ler ON public.org_perfil AS PERMISSIVE FOR SELECT TO authenticated
USING (
  (SELECT public.is_system_admin_user((SELECT auth.uid())))
  OR organization_id IN (SELECT public.org_minhas_organizacoes())
);

CREATE POLICY org_modulos_ler ON public.org_modulos AS PERMISSIVE FOR SELECT TO authenticated
USING (
  (SELECT public.is_system_admin_user((SELECT auth.uid())))
  OR organization_id IN (SELECT public.org_minhas_organizacoes())
);

-- ==============================================================================
-- 4. org_modulo_ativo(org, modulo)
-- ==============================================================================
-- SECURITY INVOKER de propósito: chamada pelo cliente, o RLS só deixa ler as linhas das organizações dele (para as outras dá
-- o valor por omissão, sem revelar nada); chamada no início de uma RPC SECURITY DEFINER bmg_*, lê a linha real.
CREATE FUNCTION public.org_modulo_ativo(p_org uuid, p_modulo text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN p_org IS NULL OR p_modulo IS NULL THEN false
    ELSE coalesce(
      (SELECT m.ativo FROM public.org_modulos m WHERE m.organization_id = p_org AND m.modulo = p_modulo),
      -- sem linha: bmg_* desligado; qualquer outro módulo ligado (comportamento de hoje)
      NOT (p_modulo LIKE 'bmg\_%')
    )
  END
$function$;
REVOKE ALL ON FUNCTION public.org_modulo_ativo(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.org_modulo_ativo(uuid, text) TO authenticated, service_role;

-- ==============================================================================
-- 5. rpc_org_contexto(org)
-- ==============================================================================
-- Contrato (sempre jsonb com as 4 chaves, nunca erro):
--   {"tema": text|null, "cor_acento": text|null, "tipo_negocio": text|null, "modulos": {"<modulo>": bool, ...}}
--   · "modulos" traz SÓ as linhas explícitas de org_modulos; o frontend aplica a regra de org_modulo_ativo às chaves sem linha
--     (bmg_* = false, restantes = true).
--   · Organização sem linhas (Mudelar), sessão sem utilizador, org nula, ou quem não é membro ativo (não cliente) nem
--     administrador de sistema: {"tema":null,"cor_acento":null,"tipo_negocio":null,"modulos":{}}.
CREATE FUNCTION public.rpc_org_contexto(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_neutro  constant jsonb := jsonb_build_object('tema', NULL, 'cor_acento', NULL, 'tipo_negocio', NULL, 'modulos', '{}'::jsonb);
  v_perfil  record;
  v_modulos jsonb;
BEGIN
  IF v_uid IS NULL OR p_organization_id IS NULL THEN
    RETURN v_neutro;
  END IF;

  IF NOT (
       public.is_system_admin_user(v_uid)
       OR EXISTS (
         SELECT 1
           FROM public.anew_users u
           JOIN public.anew_memberships m ON m.user_id = u.id
          WHERE u.auth_user_id = v_uid
            AND u.deleted_at IS NULL
            AND m.organization_id = p_organization_id
            AND m.status = 'active'
            AND m.role_is_client IS NOT TRUE)
     ) THEN
    RETURN v_neutro;
  END IF;

  SELECT p.tema, p.cor_acento, p.tipo_negocio INTO v_perfil
    FROM public.org_perfil p
   WHERE p.organization_id = p_organization_id;

  SELECT coalesce(jsonb_object_agg(m.modulo, m.ativo), '{}'::jsonb) INTO v_modulos
    FROM public.org_modulos m
   WHERE m.organization_id = p_organization_id;

  RETURN jsonb_build_object(
    'tema',         v_perfil.tema,
    'cor_acento',   v_perfil.cor_acento,
    'tipo_negocio', v_perfil.tipo_negocio,
    'modulos',      v_modulos
  );
EXCEPTION WHEN OTHERS THEN
  -- O menu/tema nunca pode partir a app: em caso de erro inesperado, o contexto neutro (= comportamento de hoje).
  RAISE WARNING 'rpc_org_contexto(%): % (%)', p_organization_id, SQLERRM, SQLSTATE;
  RETURN v_neutro;
END;
$function$;
REVOKE ALL ON FUNCTION public.rpc_org_contexto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_org_contexto(uuid) TO authenticated, service_role;

-- ==============================================================================
-- 6. Verificação final
-- ==============================================================================
DO $verificar$
BEGIN
  IF EXISTS (SELECT 1 FROM public.org_perfil) OR EXISTS (SELECT 1 FROM public.org_modulos) THEN
    RAISE EXCEPTION 'V1: esta migração não grava dados.';
  END IF;
  IF has_function_privilege('anon', 'public.rpc_org_contexto(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.org_modulo_ativo(uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.org_minhas_organizacoes()', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: anon não pode executar as funções novas.';
  END IF;
  IF has_table_privilege('anon', 'public.org_perfil', 'SELECT') OR has_table_privilege('anon', 'public.org_modulos', 'SELECT')
     OR has_table_privilege('authenticated', 'public.org_perfil', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.org_modulos', 'INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'V3: privilégios de tabela a mais.';
  END IF;
END;
$verificar$;

COMMIT;
