-- ==============================================================================
-- 20270166100000 — BMLar Beta: a estrutura da especificação «Grupo BMG 4 empresas» (v1.6, 16/12/2026)
-- ==============================================================================
-- Só para as empresas do grupo BMLar Beta (anew_organizations.metadata.beta = true), criadas à mão no testarh a 16/12.
-- Não toca no Grupo BMLar do Rafael (BMGest, BM24, BMClean, BMConcierge) nem na Mudelar: as tabelas são novas (bms_*), os
-- módulos novos são bmg_* (desligados por omissão em lib/modulosOrg.ts) e só se ligam nas empresas Beta.
--
-- O que faz:
--  1. Funções de acesso: bms_membro(org) e bms_pode_editar(org).
--  2. Tabelas (secções 3 e 5 da especificação):
--       bms_clientes   Cliente (nome, NIF, morada de faturação, contactos, avença)
--       bms_edificios  Edifício ou lugar do cliente (nome curto, sigla, morada, coordenadas)
--       bms_ativos     Ativo do edifício: Equipamento, Espaço ou Posto, com os campos comuns e os de cada tipo (5.4)
--       bms_negocios   Pipeline: Lead → Qualificação → Orçamento → Proposta → Contrato → Levantamento → Em serviço
--  3. Código do ativo gerado sozinho: SIGLA-PISO-CATEGORIA-NNN (ex. SEDE-RC-AVAC-003).
--  4. RLS: a BMG Services (tipo_negocio gestao_fm) lê e escreve o que é seu; as subempresas leem os edifícios e os ativos
--     de que são a empresa responsável (secção 4.3, «Edifícios onde trabalham»). Ninguém apaga: deleted_at.
--  5. Módulos das empresas Beta: desliga o CRM, o Catálogo, o RH, as Equipas de obra e os Técnicos da Mudelar e liga os bmg_*
--     novos (bmg_crm, bmg_catalogo, bmg_rh, bmg_tecnicos, bmg_overview, bmg_edificios_trabalho, bmg_estetica).
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.org_modulos') IS NULL OR to_regclass('public.org_perfil') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam org_perfil e org_modulos (20270160000000).';
  END IF;
  IF (SELECT count(*) FROM public.anew_organizations WHERE metadata ->> 'beta' = 'true' AND deleted_at IS NULL) <> 5 THEN
    RAISE EXCEPTION 'G2: não encontrei as 5 empresas do BMLar Beta.';
  END IF;
  IF to_regclass('public.bms_clientes') IS NOT NULL THEN
    RAISE EXCEPTION 'G3: as tabelas bms_* já existem.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Acesso
-- ==============================================================================
-- A conta da sessão tem uma associação ativa (não de cliente) à organização? Administrador de sistema: sempre.
CREATE FUNCTION public.bms_membro(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p_org IS NOT NULL AND (SELECT auth.uid()) IS NOT NULL AND (
    EXISTS (SELECT 1
              FROM public.anew_users u
              JOIN public.anew_memberships m ON m.user_id = u.id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
             WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL AND m.organization_id = p_org)
    OR public.is_system_admin_user((SELECT auth.uid())))
$function$;

-- Só a BMG Services (gestao_fm) escreve, e só com o módulo bmg_crm ligado.
CREATE FUNCTION public.bms_pode_editar(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bms_membro(p_org)
     AND public.org_modulo_ativo(p_org, 'bmg_crm')
     AND EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org AND op.tipo_negocio = 'gestao_fm')
$function$;

REVOKE ALL ON FUNCTION public.bms_membro(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bms_pode_editar(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bms_membro(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bms_pode_editar(uuid) TO authenticated;

-- ==============================================================================
-- 2. Tabelas
-- ==============================================================================
CREATE TABLE public.bms_clientes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  nome               text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  nif                text NULL CHECK (nif IS NULL OR nif ~ '^[0-9A-Z]{5,15}$'),
  morada_faturacao   text NULL CHECK (morada_faturacao IS NULL OR length(morada_faturacao) <= 500),
  contacto_nome      text NULL CHECK (contacto_nome IS NULL OR length(contacto_nome) <= 200),
  contacto_email     text NULL CHECK (contacto_email IS NULL OR length(contacto_email) <= 200),
  contacto_telefone  text NULL CHECK (contacto_telefone IS NULL OR length(contacto_telefone) <= 40),
  tem_avenca         boolean NOT NULL DEFAULT false,
  notas              text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid NULL DEFAULT auth.uid(),
  deleted_at         timestamptz NULL,
  CONSTRAINT bms_clientes_id_org_key UNIQUE (id, organization_id)
);
CREATE INDEX bms_clientes_org_idx ON public.bms_clientes (organization_id) WHERE deleted_at IS NULL;

CREATE TABLE public.bms_edificios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id       uuid NOT NULL,
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 120),
  sigla            text NOT NULL CHECK (sigla ~ '^[A-Z0-9]{1,8}$'),
  morada           text NULL CHECK (morada IS NULL OR length(morada) <= 500),
  latitude         numeric(9, 6) NULL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude        numeric(9, 6) NULL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bms_edificios_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bms_edificios_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bms_clientes (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bms_edificios_cliente_idx ON public.bms_edificios (cliente_id) WHERE deleted_at IS NULL;

CREATE TABLE public.bms_ativos (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  edificio_id             uuid NOT NULL,
  codigo                  text NULL,
  nome                    text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  tipo                    text NOT NULL CHECK (tipo IN ('equipamento', 'espaco', 'posto')),
  categoria               text NULL CHECK (categoria IS NULL OR length(categoria) <= 80),
  subcategoria            text NULL CHECK (subcategoria IS NULL OR length(subcategoria) <= 80),
  piso                    text NULL CHECK (piso IS NULL OR length(piso) <= 40),
  espaco_id               uuid NULL REFERENCES public.bms_ativos (id) ON DELETE SET NULL,
  pos_x                   numeric(8, 2) NULL,
  pos_y                   numeric(8, 2) NULL,
  pos_z                   numeric(8, 2) NULL,
  empresa_responsavel_id  uuid NULL REFERENCES public.anew_organizations (id) ON DELETE SET NULL,
  incluido_contrato       boolean NOT NULL DEFAULT true,
  criticidade             text NOT NULL DEFAULT 'media' CHECK (criticidade IN ('alta', 'media', 'baixa')),
  estado                  text NOT NULL DEFAULT 'ok' CHECK (estado IN ('ok', 'avaria', 'reparacao', 'fora_servico')),
  tem_qr                  boolean NOT NULL DEFAULT false,
  -- Equipamento (BM24)
  marca                   text NULL CHECK (marca IS NULL OR length(marca) <= 80),
  modelo                  text NULL CHECK (modelo IS NULL OR length(modelo) <= 80),
  numero_serie            text NULL CHECK (numero_serie IS NULL OR length(numero_serie) <= 80),
  ano_instalacao          integer NULL CHECK (ano_instalacao IS NULL OR ano_instalacao BETWEEN 1900 AND 2100),
  fim_garantia            date NULL,
  caracteristicas         text NULL CHECK (caracteristicas IS NULL OR length(caracteristicas) <= 1000),
  inspecao_obrigatoria    text NULL CHECK (inspecao_obrigatoria IS NULL OR length(inspecao_obrigatoria) <= 300),
  proxima_inspecao        date NULL,
  consumiveis             text NULL CHECK (consumiveis IS NULL OR length(consumiveis) <= 500),
  -- Espaço (BMClean)
  uso                     text NULL CHECK (uso IS NULL OR length(uso) <= 60),
  area_m2                 numeric(10, 2) NULL CHECK (area_m2 IS NULL OR area_m2 >= 0),
  tipo_chao               text NULL CHECK (tipo_chao IS NULL OR length(tipo_chao) <= 60),
  ocupacao                integer NULL CHECK (ocupacao IS NULL OR ocupacao >= 0),
  notas_acesso            text NULL CHECK (notas_acesso IS NULL OR length(notas_acesso) <= 500),
  -- Posto (BMConcierge)
  tipo_posto              text NULL CHECK (tipo_posto IS NULL OR tipo_posto IN ('rececao', 'portaria')),
  horario                 text NULL CHECK (horario IS NULL OR length(horario) <= 120),
  pessoas_por_turno       integer NULL CHECK (pessoas_por_turno IS NULL OR pessoas_por_turno BETWEEN 0 AND 50),
  tarefas_posto           text NULL CHECK (tarefas_posto IS NULL OR length(tarefas_posto) <= 1000),
  notas                   text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  created_by              uuid NULL DEFAULT auth.uid(),
  deleted_at              timestamptz NULL,
  CONSTRAINT bms_ativos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bms_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX bms_ativos_codigo_key ON public.bms_ativos (organization_id, codigo) WHERE codigo IS NOT NULL;
CREATE INDEX bms_ativos_edificio_idx ON public.bms_ativos (edificio_id) WHERE deleted_at IS NULL;
CREATE INDEX bms_ativos_responsavel_idx ON public.bms_ativos (empresa_responsavel_id) WHERE deleted_at IS NULL;

CREATE TABLE public.bms_negocios (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id         uuid NULL,
  titulo             text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 200),
  contacto_nome      text NULL CHECK (contacto_nome IS NULL OR length(contacto_nome) <= 200),
  contacto_email     text NULL CHECK (contacto_email IS NULL OR length(contacto_email) <= 200),
  contacto_telefone  text NULL CHECK (contacto_telefone IS NULL OR length(contacto_telefone) <= 40),
  servicos           text[] NOT NULL DEFAULT '{}'
                     CHECK (servicos <@ ARRAY['limpeza', 'manutencao', 'concierge']::text[]),
  fase               text NOT NULL DEFAULT 'lead'
                     CHECK (fase IN ('lead', 'qualificacao', 'orcamento', 'proposta', 'contrato', 'levantamento', 'em_servico', 'perdido')),
  valor_mensal       numeric(12, 2) NULL CHECK (valor_mensal IS NULL OR valor_mensal >= 0),
  notas              text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid NULL DEFAULT auth.uid(),
  deleted_at         timestamptz NULL,
  CONSTRAINT bms_negocios_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bms_clientes (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bms_negocios_org_idx ON public.bms_negocios (organization_id, fase) WHERE deleted_at IS NULL;
CREATE INDEX bms_negocios_cliente_idx ON public.bms_negocios (cliente_id) WHERE cliente_id IS NOT NULL;

CREATE TRIGGER bms_clientes_updated_at  BEFORE UPDATE ON public.bms_clientes  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bms_edificios_updated_at BEFORE UPDATE ON public.bms_edificios FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bms_ativos_updated_at    BEFORE UPDATE ON public.bms_ativos    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bms_negocios_updated_at  BEFORE UPDATE ON public.bms_negocios  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ==============================================================================
-- 3. Código do ativo: SIGLA-PISO-CATEGORIA-NNN
-- ==============================================================================
CREATE FUNCTION public.bms_parte_codigo(p_txt text, p_max integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT left(regexp_replace(upper(translate(coalesce(p_txt, ''),
           'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ/',
           'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '[^A-Z0-9]', '', 'g'), p_max)
$function$;

CREATE FUNCTION public.bms_trg_codigo_ativo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_sigla text; v_piso text; v_cat text; v_prefixo text; v_n integer;
BEGIN
  IF NEW.codigo IS NOT NULL AND btrim(NEW.codigo) <> '' THEN
    NEW.codigo := upper(btrim(NEW.codigo));
    RETURN NEW;
  END IF;
  SELECT e.sigla INTO v_sigla FROM public.bms_edificios e WHERE e.id = NEW.edificio_id;
  v_piso := nullif(public.bms_parte_codigo(NEW.piso, 4), '');
  v_cat := coalesce(nullif(public.bms_parte_codigo(NEW.categoria, 4), ''),
                    CASE NEW.tipo WHEN 'espaco' THEN 'ESP' WHEN 'posto' THEN 'POST' ELSE 'EQ' END);
  v_prefixo := concat_ws('-', v_sigla, coalesce(v_piso, 'X'), v_cat) || '-';
  -- serializa a numeração do mesmo prefixo (duas inserções em simultâneo não tiram o mesmo número)
  PERFORM pg_advisory_xact_lock(hashtext('bms_codigo:' || NEW.organization_id::text || ':' || v_prefixo));
  SELECT coalesce(max(substring(a.codigo FROM length(v_prefixo) + 1)::integer), 0) + 1 INTO v_n
    FROM public.bms_ativos a
   WHERE a.organization_id = NEW.organization_id AND a.codigo LIKE v_prefixo || '%'
     AND substring(a.codigo FROM length(v_prefixo) + 1) ~ '^[0-9]+$';
  NEW.codigo := v_prefixo || lpad(v_n::text, 3, '0');
  RETURN NEW;
END;
$function$;

CREATE TRIGGER bms_ativos_codigo BEFORE INSERT ON public.bms_ativos FOR EACH ROW EXECUTE FUNCTION public.bms_trg_codigo_ativo();

-- A empresa responsável é a própria BMG Services ou uma das suas filhas diretas (BMClean, BM24, BMConcierge). Sem isto, um ativo
-- com outra organização como responsável abria o edifício a quem não é do grupo (a RLS de leitura das subempresas).
-- O espaço de um ativo é um ativo do tipo «espaco» do mesmo edifício.
CREATE FUNCTION public.bms_trg_validar_ativo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.empresa_responsavel_id IS NOT NULL AND NEW.empresa_responsavel_id <> NEW.organization_id
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h
                      WHERE h.parent_org_id = NEW.organization_id AND h.child_org_id = NEW.empresa_responsavel_id
                        AND lower(h.relationship_type) = 'parent_of') THEN
    RAISE EXCEPTION 'BMS001: a empresa responsável tem de ser uma subempresa desta empresa.' USING ERRCODE = '23514';
  END IF;
  IF NEW.espaco_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bms_ativos e
                                                WHERE e.id = NEW.espaco_id AND e.edificio_id = NEW.edificio_id AND e.tipo = 'espaco') THEN
    RAISE EXCEPTION 'BMS002: o espaço tem de ser um espaço do mesmo edifício.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER bms_ativos_validar BEFORE INSERT OR UPDATE ON public.bms_ativos FOR EACH ROW EXECUTE FUNCTION public.bms_trg_validar_ativo();

-- ==============================================================================
-- 4. RLS
-- ==============================================================================
ALTER TABLE public.bms_clientes  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bms_edificios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bms_ativos    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bms_negocios  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.bms_clientes, public.bms_edificios, public.bms_ativos, public.bms_negocios FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.bms_clientes, public.bms_edificios, public.bms_ativos, public.bms_negocios TO authenticated;
REVOKE DELETE, TRUNCATE ON public.bms_clientes, public.bms_edificios, public.bms_ativos, public.bms_negocios FROM authenticated;

-- Clientes e pipeline: só a BMG Services (a ficha completa do cliente não é das subempresas, secção 4.3).
CREATE POLICY bms_clientes_ler ON public.bms_clientes FOR SELECT TO authenticated
  USING (public.bms_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bms_clientes_criar ON public.bms_clientes FOR INSERT TO authenticated
  WITH CHECK (public.bms_pode_editar(organization_id));
CREATE POLICY bms_clientes_editar ON public.bms_clientes FOR UPDATE TO authenticated
  USING (public.bms_pode_editar(organization_id)) WITH CHECK (public.bms_pode_editar(organization_id));

CREATE POLICY bms_negocios_ler ON public.bms_negocios FOR SELECT TO authenticated
  USING (public.bms_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bms_negocios_criar ON public.bms_negocios FOR INSERT TO authenticated
  WITH CHECK (public.bms_pode_editar(organization_id));
CREATE POLICY bms_negocios_editar ON public.bms_negocios FOR UPDATE TO authenticated
  USING (public.bms_pode_editar(organization_id)) WITH CHECK (public.bms_pode_editar(organization_id));

-- Edifícios e ativos: a BMG Services; e a subempresa responsável por algum ativo do edifício (só leitura).
CREATE POLICY bms_ativos_ler ON public.bms_ativos FOR SELECT TO authenticated
  USING ((public.bms_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR (deleted_at IS NULL AND public.bms_membro(empresa_responsavel_id)));
CREATE POLICY bms_ativos_criar ON public.bms_ativos FOR INSERT TO authenticated
  WITH CHECK (public.bms_pode_editar(organization_id));
CREATE POLICY bms_ativos_editar ON public.bms_ativos FOR UPDATE TO authenticated
  USING (public.bms_pode_editar(organization_id)) WITH CHECK (public.bms_pode_editar(organization_id));

CREATE POLICY bms_edificios_ler ON public.bms_edificios FOR SELECT TO authenticated
  USING ((public.bms_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR (deleted_at IS NULL AND EXISTS (SELECT 1 FROM public.bms_ativos a
                                              WHERE a.edificio_id = bms_edificios.id AND a.deleted_at IS NULL
                                                AND public.bms_membro(a.empresa_responsavel_id))));
CREATE POLICY bms_edificios_criar ON public.bms_edificios FOR INSERT TO authenticated
  WITH CHECK (public.bms_pode_editar(organization_id));
CREATE POLICY bms_edificios_editar ON public.bms_edificios FOR UPDATE TO authenticated
  USING (public.bms_pode_editar(organization_id)) WITH CHECK (public.bms_pode_editar(organization_id));

-- ==============================================================================
-- 5. Módulos das empresas Beta
-- ==============================================================================
DO $modulos$
DECLARE
  v_n integer;
BEGIN
  -- desligar os ecrãs da Mudelar que a especificação troca por versões BMG
  UPDATE public.org_modulos m SET ativo = false
    FROM public.anew_organizations o
   WHERE o.id = m.organization_id AND o.metadata ->> 'beta' = 'true' AND o.deleted_at IS NULL
     AND m.modulo IN ('crm', 'catalogo', 'rh-exemplo', 'equipas-obra', 'tecnicos');

  -- os bmg_* novos: (módulo, mãe, filhas, grupo)
  INSERT INTO public.org_modulos (organization_id, modulo, ativo)
  SELECT o.id, k.modulo,
         CASE p.tipo_negocio WHEN 'gestao_fm' THEN k.mae WHEN 'holding' THEN k.grupo ELSE k.filhas END
    FROM public.anew_organizations o
    JOIN public.org_perfil p ON p.organization_id = o.id
   CROSS JOIN (VALUES
       ('bmg_crm',      true,  false, false),
       ('bmg_catalogo', true,  false, false),
       ('bmg_rh',       true,  true,  false),
       ('bmg_tecnicos', true,  true,  false),
       ('bmg_overview', true,  true,  false),
       ('bmg_edificios_trabalho', false, true, false),
       ('bmg_estetica', true,  true,  true)
     ) AS k(modulo, mae, filhas, grupo)
   WHERE o.metadata ->> 'beta' = 'true' AND o.deleted_at IS NULL
  ON CONFLICT (organization_id, modulo) DO UPDATE SET ativo = EXCLUDED.ativo;

  -- verificação: nenhuma empresa fora do Beta tem os módulos novos
  SELECT count(*) INTO v_n
    FROM public.org_modulos m JOIN public.anew_organizations o ON o.id = m.organization_id
   WHERE m.modulo IN ('bmg_crm', 'bmg_catalogo', 'bmg_rh', 'bmg_tecnicos', 'bmg_overview', 'bmg_edificios_trabalho', 'bmg_estetica')
     AND coalesce(o.metadata ->> 'beta', '') <> 'true';
  IF v_n <> 0 THEN RAISE EXCEPTION 'V1: % linhas dos módulos novos fora do BMLar Beta.', v_n; END IF;
  SELECT count(*) INTO v_n FROM public.org_modulos m JOIN public.anew_organizations o ON o.id = m.organization_id
   WHERE o.metadata ->> 'beta' = 'true' AND m.modulo = 'bmg_estetica' AND m.ativo;
  IF v_n <> 5 THEN RAISE EXCEPTION 'V2: a estética não ficou ligada nas 5 empresas Beta (%).', v_n; END IF;
END;
$modulos$;

COMMIT;
