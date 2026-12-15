-- ==============================================================================
-- 20270160100000 — BMG-Services, Fase 1 (1/3): edifícios, empresas por edifício, espaços; funções auxiliares de visibilidade
-- ==============================================================================
-- Plano: vault/olyvia-edificios/plano-implementacao-rh-pessoas.md (Fase 1) e modelo-dados-bmg.md (secções 3.1, 5, 9).
-- Contrato para o frontend: supabase/rascunhos/CONTRATO-fase1.md. RASCUNHO (15/12/2026): ainda não aprovado.
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada):
--  · Tabelas: bmg_contadores (numeração por empresa/série/ano), bmg_demo_registos (registo das linhas de demonstração em
--    tabelas partilhadas; sem acesso de clientes), bmg_edificios, bmg_edificio_orgs, bmg_espacos.
--  · Auxiliares: bmg_nome_curto, bmg_orgs_com_perm, bmg_pode, bmg_exigir, bmg_pessoa_ativa, bmg_traduzir_erro,
--    bmg_proximo_numero, bmg_edificios_visiveis, bmg_edificios_dono_perm, bmg_edificios_grupo_oc, bmg_trg_org_modulo,
--    bmg_garantir_espacos, bmg_orgs_ambito.
--  · RPC: bmg_guardar_edificio, bmg_ligar_empresa, bmg_desligar_empresa, bmg_guardar_espaco, bmg_apagar_espaco,
--    bmg_pessoas_resumo.
-- Regras:
--  · Dono do edifício = sempre a BMGest (org_perfil.tipo_negocio='gestao_fm'); a dona tem a linha papel='gestor'.
--    BM24/BMClean ligam-se com papel manutencao/limpeza. O Concierge é um serviço da BMGest (bmg_edificios.concierge).
--  · Visibilidade sem hierarquia: só permissão bmg.* na própria organização (has_anew_permission_in_org, aqui em
--    bmg_orgs_com_perm), nunca get_user_visible_org_ids. A Mudelar não tem bmg.* → não vê nada.
--  · Escrita só por RPC SECURITY DEFINER; tabelas com GRANT SELECT e política de leitura. Gatilho bmg_trg_org_modulo:
--    nenhuma linha bmg_* aceita uma organização sem o módulo bmg_edificios ativo (Mudelar incluída).
--  · Coluna demo (boolean) em todas as tabelas operacionais: identifica os dados de demonstração (DADOS-demo-fase1.sql).
-- Reversão: DROP das funções bmg_* listadas e DROP TABLE bmg_espacos, bmg_edificio_orgs, bmg_edificios,
--           bmg_demo_registos, bmg_contadores (depois de 120 e 110).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.org_modulos') IS NULL OR to_regclass('public.org_perfil') IS NULL
     OR to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a Fase 0 (20270160000000).';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions WHERE code LIKE 'bmg.%') <> 33 THEN
    RAISE EXCEPTION 'G1: falta 20270160010000 (33 permissões bmg.*).';
  END IF;
  IF to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.is_system_admin_user(uuid)') IS NULL
     OR to_regprocedure('public.update_updated_at_column()') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam has_anew_permission_in_org / is_system_admin_user / update_updated_at_column.';
  END IF;
  IF to_regclass('public.pessoas') IS NULL OR to_regclass('public.hr_cargos') IS NULL OR to_regclass('public.anew_hierarchy') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam pessoas / hr_cargos / anew_hierarchy.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.pessoas'::regclass AND conname = 'pessoas_id_org_key') THEN
    RAISE EXCEPTION 'G1: falta UNIQUE (id, organization_id) em pessoas.';
  END IF;
  -- nada disto pode existir (nunca CREATE OR REPLACE de uma função existente; nenhuma sobrecarga com o mesmo nome)
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_contadores', 'bmg_demo_registos', 'bmg_edificios',
                                                           'bmg_edificio_orgs', 'bmg_espacos')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas bmg_* desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN (
                'bmg_nome_curto', 'bmg_orgs_com_perm', 'bmg_pode', 'bmg_exigir', 'bmg_pessoa_ativa', 'bmg_traduzir_erro',
                'bmg_proximo_numero', 'bmg_edificios_visiveis', 'bmg_edificios_dono_perm', 'bmg_edificios_grupo_oc',
                'bmg_trg_org_modulo', 'bmg_garantir_espacos', 'bmg_orgs_ambito', 'bmg_guardar_edificio', 'bmg_ligar_empresa',
                'bmg_desligar_empresa', 'bmg_guardar_espaco', 'bmg_apagar_espaco', 'bmg_pessoas_resumo')) THEN
    RAISE EXCEPTION 'G2: já há funções bmg_* com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_contadores (
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  serie           text NOT NULL CHECK (serie ~ '^[A-Z]{2,4}$'),
  ano             smallint NOT NULL CHECK (ano BETWEEN 2000 AND 2100),
  ultimo          integer NOT NULL DEFAULT 0 CHECK (ultimo >= 0),
  PRIMARY KEY (organization_id, serie, ano)
);
COMMENT ON TABLE public.bmg_contadores IS 'BMG: contador por empresa, série (ex.: OC) e ano. Só por bmg_proximo_numero (bloqueio por linha).';

CREATE TABLE public.bmg_demo_registos (
  tabela      text NOT NULL CHECK (tabela ~ '^[a-z_]{1,63}$'),
  registo_id  uuid NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tabela, registo_id)
);
COMMENT ON TABLE public.bmg_demo_registos IS
  'BMG: linhas criadas pelos dados de demonstração em tabelas PARTILHADAS (warehouses, stocks, products, product_organizations, uom, stock_movements). As tabelas bmg_* usam a coluna demo. Lida só por APAGAR-demo-fase1.sql.';

CREATE TABLE public.bmg_edificios (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations(id),
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 150),
  morada           text NOT NULL CHECK (length(btrim(morada)) BETWEEN 1 AND 300),
  zona             text NULL CHECK (zona IS NULL OR length(zona) <= 120),
  lat              numeric(9,6) NULL CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng              numeric(9,6) NULL CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  tipo             text NULL CHECK (tipo IS NULL OR length(tipo) <= 120),
  nivel            text NOT NULL DEFAULT 'Standard' CHECK (nivel IN ('Standard', 'Premium', 'Luxury')),
  modelo           text NULL CHECK (modelo IS NULL OR modelo IN ('corporate', 'residencial')),
  estado           text NOT NULL DEFAULT 'ativo' CHECK (estado IN ('ativo', 'em_arranque', 'terminado')),
  concierge        boolean NOT NULL DEFAULT false,
  admin_nome       text NULL CHECK (admin_nome IS NULL OR length(admin_nome) <= 200),
  contacto_nome    text NULL CHECK (contacto_nome IS NULL OR length(contacto_nome) <= 200),
  telefone         text NULL CHECK (telefone IS NULL OR length(telefone) <= 40),
  gestor_pessoa_id uuid NULL,
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  foto_url         text NULL CHECK (foto_url IS NULL OR length(foto_url) <= 500),
  -- maquete 3D (parâmetros do protótipo)
  pisos            smallint NOT NULL DEFAULT 4 CHECK (pisos BETWEEN 0 AND 40),
  caves            smallint NOT NULL DEFAULT 0 CHECK (caves BETWEEN 0 AND 6),
  fracoes_por_piso smallint NOT NULL DEFAULT 2 CHECK (fracoes_por_piso BETWEEN 1 AND 8),
  ano              smallint NULL CHECK (ano IS NULL OR ano BETWEEN 1700 AND 2100),
  estilo           text NOT NULL DEFAULT 'moderno' CHECK (estilo IN ('azulejo', 'pombalino', 'moderno', 'vidro')),
  cobertura        text NOT NULL DEFAULT 'plana' CHECK (cobertura IN ('plana', 'telhado', 'mansarda')),
  cor              text NOT NULL DEFAULT '#f4f1ea' CHECK (cor ~ '^#[0-9A-Fa-f]{6}$'),
  largura          numeric(4,1) NOT NULL DEFAULT 20 CHECK (largura BETWEEN 8 AND 80),
  profundidade     numeric(4,1) NOT NULL DEFAULT 15 CHECK (profundidade BETWEEN 9 AND 60),
  altura_piso      numeric(3,1) NOT NULL DEFAULT 3.0 CHECK (altura_piso BETWEEN 2.5 AND 5),
  fachadas         jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(fachadas) = 'object' AND pg_column_size(fachadas) <= 8000),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  updated_by       uuid NULL,
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_edificios_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_edificios_gestor_fkey FOREIGN KEY (gestor_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (gestor_pessoa_id)
);
CREATE UNIQUE INDEX bmg_edificios_org_nome_uq ON public.bmg_edificios (organization_id, lower(btrim(nome))) WHERE deleted_at IS NULL;
CREATE INDEX bmg_edificios_org_idx ON public.bmg_edificios (organization_id);
CREATE INDEX bmg_edificios_gestor_idx ON public.bmg_edificios (gestor_pessoa_id) WHERE gestor_pessoa_id IS NOT NULL;
CREATE INDEX bmg_edificios_demo_idx ON public.bmg_edificios (demo) WHERE demo;
COMMENT ON TABLE public.bmg_edificios IS 'BMG Fase 1: carteira de edifícios. organization_id = dona (sempre a BMGest). Escrita só por RPC.';

CREATE TABLE public.bmg_edificio_orgs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  edificio_id      uuid NOT NULL,
  edificio_org_id  uuid NOT NULL,
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations(id),
  papel            text NOT NULL CHECK (papel IN ('gestor', 'manutencao', 'limpeza')),
  desde            date NOT NULL DEFAULT current_date,
  ate              date NULL,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_edificio_orgs_edificio_fkey FOREIGN KEY (edificio_id, edificio_org_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_edificio_orgs_uq UNIQUE (edificio_id, organization_id),
  CONSTRAINT bmg_edificio_orgs_gestor_e_dona CHECK ((papel = 'gestor') = (organization_id = edificio_org_id)),
  CONSTRAINT bmg_edificio_orgs_datas CHECK (ate IS NULL OR ate >= desde)
);
CREATE INDEX bmg_edificio_orgs_org_idx ON public.bmg_edificio_orgs (organization_id);
CREATE INDEX bmg_edificio_orgs_edificio_org_idx ON public.bmg_edificio_orgs (edificio_id, edificio_org_id);
COMMENT ON TABLE public.bmg_edificio_orgs IS
  'BMG Fase 1: empresas que operam no edifício (gestor = a dona; manutencao = BM24; limpeza = BMClean). ate preenchido = ligação inativa. Peça central da visibilidade.';

CREATE TABLE public.bmg_espacos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 120),
  tipo             text NOT NULL CHECK (tipo IN ('cave', 'rc', 'piso', 'cobertura', 'maquinas', 'elevador', 'outro')),
  nivel            smallint NOT NULL DEFAULT 0 CHECK (nivel BETWEEN -10 AND 60),
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_espacos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_espacos_id_edificio_key UNIQUE (id, edificio_id),
  CONSTRAINT bmg_espacos_uq UNIQUE (edificio_id, tipo, nivel, nome)
);
CREATE INDEX bmg_espacos_org_idx ON public.bmg_espacos (organization_id);
CREATE INDEX bmg_espacos_edificio_org_idx ON public.bmg_espacos (edificio_id, organization_id);
COMMENT ON TABLE public.bmg_espacos IS 'BMG Fase 1: espaços do edifício (organização = dona). Apagar põe espaco_id a NULL nas referências.';

CREATE TRIGGER trg_bmg_edificios_updated_at BEFORE UPDATE ON public.bmg_edificios
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_edificio_orgs_updated_at BEFORE UPDATE ON public.bmg_edificio_orgs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_espacos_updated_at BEFORE UPDATE ON public.bmg_espacos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Privilégios: as predefinições do esquema dão tudo a anon/authenticated em tabelas novas; aqui só leitura a authenticated.
REVOKE ALL ON public.bmg_contadores, public.bmg_demo_registos, public.bmg_edificios, public.bmg_edificio_orgs, public.bmg_espacos
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_edificios, public.bmg_edificio_orgs, public.bmg_espacos TO authenticated;
GRANT ALL ON public.bmg_contadores, public.bmg_demo_registos, public.bmg_edificios, public.bmg_edificio_orgs, public.bmg_espacos
  TO service_role;

-- ==============================================================================
-- 2. Auxiliares
-- ==============================================================================
-- Nome curto: «BMGest, Serviços…» → «BMGest».
CREATE FUNCTION public.bmg_nome_curto(p_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT btrim(split_part(o.name, ',', 1)) FROM public.anew_organizations o WHERE o.id = p_org
$function$;

-- Organizações onde a conta da SESSÃO tem a permissão (associação ativa, não de cliente). Administrador de sistema: todas as
-- organizações com o módulo bmg_edificios ativo. Sem parâmetro de utilizador (não serve para sondar outras contas).
CREATE FUNCTION public.bmg_orgs_com_perm(p_perm text)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT m.organization_id
    FROM public.anew_users u
    JOIN public.anew_memberships m ON m.user_id = u.id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_role_permissions rp ON rp.role_id = m.role_id AND rp.permission_code = p_perm
   WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL AND p_perm LIKE 'bmg.%'
  UNION
  SELECT om.organization_id
    FROM public.org_modulos om
   WHERE om.modulo = 'bmg_edificios' AND om.ativo AND p_perm LIKE 'bmg.%'
     AND (SELECT auth.uid()) IS NOT NULL AND public.is_system_admin_user((SELECT auth.uid()))
$function$;

CREATE FUNCTION public.bmg_pode(p_perm text, p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p_org IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm(p_perm) x WHERE x = p_org)
$function$;

-- Sessão + módulo bmg_edificios ativo na organização + permissão. Erros do contrato BMG001/BMG003/BMG002.
CREATE FUNCTION public.bmg_exigir(p_perm text, p_org uuid, p_acao text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.bmg_pode(p_perm, p_org) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para % nesta empresa.', p_acao USING ERRCODE = '42501';
  END IF;
END;
$function$;

CREATE FUNCTION public.bmg_pessoa_ativa(p_pessoa uuid, p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.pessoas p
                  WHERE p.id = p_pessoa AND p.organization_id = p_org AND p.deleted_at IS NULL
                    AND p.estado_registo = 'activo' AND (p.data_saida IS NULL OR p.data_saida >= current_date))
$function$;

-- Traduz erros de restrição em erros do contrato (chamada nos EXCEPTION das RPC). Sempre levanta.
CREATE FUNCTION public.bmg_traduzir_erro(p_state text, p_constraint text, p_msg text)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
BEGIN
  IF p_state = '23505' THEN
    RAISE EXCEPTION 'BMG009: Já existe um registo igual (%).', coalesce(nullif(p_constraint, ''), p_msg) USING ERRCODE = '23505';
  END IF;
  RAISE EXCEPTION 'BMG005: dados inválidos (%).', coalesce(nullif(p_constraint, ''), p_msg) USING ERRCODE = '22023';
END;
$function$;

-- Próximo número de uma série (bloqueio da linha do contador até ao fim da transação: sem duplicados por concorrência).
CREATE FUNCTION public.bmg_proximo_numero(p_org uuid, p_serie text, p_ano integer)
RETURNS integer LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  INSERT INTO public.bmg_contadores AS c (organization_id, serie, ano, ultimo)
  VALUES (p_org, p_serie, p_ano, 1)
  ON CONFLICT (organization_id, serie, ano) DO UPDATE SET ultimo = c.ultimo + 1
  RETURNING ultimo
$function$;

-- Organização + descendentes (para a vista do Grupo). Só dentro das RPC.
CREATE FUNCTION public.bmg_orgs_ambito(p_org uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH RECURSIVE arv AS (
    SELECT p_org AS id
    UNION
    SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id
  ) SELECT id FROM arv WHERE id IS NOT NULL
$function$;

-- Edifícios visíveis: bmg.edificios.ver na dona, ou numa empresa com ligação ATIVA ao edifício.
CREATE FUNCTION public.bmg_edificios_visiveis()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH o AS (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver') AS org)
  SELECT e.id FROM public.bmg_edificios e
   WHERE e.deleted_at IS NULL AND e.organization_id IN (SELECT org FROM o)
  UNION
  SELECT l.edificio_id FROM public.bmg_edificio_orgs l
   WHERE (l.ate IS NULL OR l.ate >= current_date) AND l.organization_id IN (SELECT org FROM o)
$function$;

-- Edifícios cuja DONA dá ao utilizador a permissão indicada (ex.: a BMGest vê tudo nos seus edifícios).
CREATE FUNCTION public.bmg_edificios_dono_perm(p_perm text)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT e.id FROM public.bmg_edificios e
   WHERE e.deleted_at IS NULL AND e.organization_id IN (SELECT public.bmg_orgs_com_perm(p_perm))
$function$;

-- Edifícios onde o utilizador vê as ocorrências de TODAS as empresas: bmg.ocorrencias.ver_grupo_edificio na dona ou numa
-- empresa com ligação ativa.
CREATE FUNCTION public.bmg_edificios_grupo_oc()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT l.edificio_id FROM public.bmg_edificio_orgs l
   WHERE (l.ate IS NULL OR l.ate >= current_date)
     AND l.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver_grupo_edificio'))
$function$;

-- Gatilho comum: nenhuma linha bmg_* numa organização sem o módulo bmg_edificios ativo (a Mudelar nunca o tem).
CREATE FUNCTION public.bmg_trg_org_modulo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_modulos m
                  WHERE m.organization_id = NEW.organization_id AND m.modulo = 'bmg_edificios' AND m.ativo) THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER trg_bmg_edificios_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_edificios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_edificio_orgs_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_edificio_orgs
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_espacos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_espacos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

-- Espaços base como garantirEspacos() do protótipo: só acrescenta o que falta, nunca apaga.
CREATE FUNCTION public.bmg_garantir_espacos(p_edificio uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  k integer;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio;
  IF NOT FOUND THEN RETURN; END IF;
  FOR k IN 1..e.caves LOOP
    INSERT INTO public.bmg_espacos (organization_id, edificio_id, nome, tipo, nivel, demo, created_by)
    SELECT e.organization_id, e.id, 'Cave -' || k || ' · Garagem', 'cave', -k, e.demo, auth.uid()
     WHERE NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.edificio_id = e.id AND s.tipo = 'cave' AND s.nivel = -k);
  END LOOP;
  INSERT INTO public.bmg_espacos (organization_id, edificio_id, nome, tipo, nivel, demo, created_by)
  SELECT e.organization_id, e.id, CASE WHEN e.concierge THEN 'Rés-do-chão · Hall e portaria' ELSE 'Rés-do-chão · Hall de entrada' END,
         'rc', 0, e.demo, auth.uid()
   WHERE NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.edificio_id = e.id AND s.tipo = 'rc' AND s.nivel = 0);
  FOR k IN 1..e.pisos LOOP
    INSERT INTO public.bmg_espacos (organization_id, edificio_id, nome, tipo, nivel, demo, created_by)
    SELECT e.organization_id, e.id, 'Piso ' || k, 'piso', k, e.demo, auth.uid()
     WHERE NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.edificio_id = e.id AND s.tipo = 'piso' AND s.nivel = k);
  END LOOP;
  INSERT INTO public.bmg_espacos (organization_id, edificio_id, nome, tipo, nivel, demo, created_by)
  SELECT e.organization_id, e.id, x.nome, x.tipo, x.nivel, e.demo, auth.uid()
    FROM (VALUES ('Cobertura', 'cobertura', e.pisos + 1), ('Casa das máquinas', 'maquinas', e.pisos + 2),
                 ('Caixa do elevador', 'elevador', 0)) AS x(nome, tipo, nivel)
   WHERE NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.edificio_id = e.id AND s.tipo = x.tipo);
END;
$function$;

-- ==============================================================================
-- 3. RLS: só leitura; (SELECT …) = initplan / subplano com hash, avaliado uma vez por consulta
-- ==============================================================================
ALTER TABLE public.bmg_contadores    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_demo_registos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_edificios     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_edificio_orgs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_espacos       ENABLE ROW LEVEL SECURITY;
-- bmg_contadores e bmg_demo_registos: sem políticas (nenhum acesso de clientes).

CREATE POLICY bmg_edificios_ler ON public.bmg_edificios AS PERMISSIVE FOR SELECT TO authenticated
USING (id IN (SELECT public.bmg_edificios_visiveis()));

CREATE POLICY bmg_edificio_orgs_ler ON public.bmg_edificio_orgs AS PERMISSIVE FOR SELECT TO authenticated
USING (edificio_id IN (SELECT public.bmg_edificios_visiveis()));

CREATE POLICY bmg_espacos_ler ON public.bmg_espacos AS PERMISSIVE FOR SELECT TO authenticated
USING (edificio_id IN (SELECT public.bmg_edificios_visiveis()));

-- ==============================================================================
-- 4. RPC de escrita: edifícios, empresas, espaços
-- ==============================================================================
CREATE FUNCTION public.bmg_guardar_edificio(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p  jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_org uuid;
  v_e public.bmg_edificios%ROWTYPE;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN
    RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023';
  END IF;
  IF v_id IS NULL THEN
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    PERFORM public.bmg_exigir('bmg.edificios.editar', v_org, 'criar edifícios');
    IF NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = v_org AND op.tipo_negocio = 'gestao_fm') THEN
      RAISE EXCEPTION 'BMG007: O dono do edifício é sempre a BMGest.' USING ERRCODE = '23514';
    END IF;
    IF nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    IF nullif(btrim(p ->> 'morada'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: morada é obrigatória.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_edificios (organization_id, nome, morada, created_by, updated_by)
    VALUES (v_org, btrim(p ->> 'nome'), btrim(p ->> 'morada'), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
    INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, created_by)
    VALUES (v_id, v_org, v_org, 'gestor', auth.uid());
  ELSE
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = v_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_e.organization_id;
    PERFORM public.bmg_exigir('bmg.edificios.editar', v_org, 'editar edifícios');
    IF p ? 'nome' AND nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    IF p ? 'morada' AND nullif(btrim(p ->> 'morada'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: morada é obrigatória.' USING ERRCODE = '22023'; END IF;
  END IF;

  IF p ? 'gestor_pessoa_id' AND nullif(p ->> 'gestor_pessoa_id', '') IS NOT NULL
     AND NOT public.bmg_pessoa_ativa((p ->> 'gestor_pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.bmg_edificios e SET
    nome             = CASE WHEN p ? 'nome'             THEN btrim(p ->> 'nome') ELSE e.nome END,
    morada           = CASE WHEN p ? 'morada'           THEN btrim(p ->> 'morada') ELSE e.morada END,
    zona             = CASE WHEN p ? 'zona'             THEN nullif(btrim(p ->> 'zona'), '') ELSE e.zona END,
    lat              = CASE WHEN p ? 'lat'              THEN (p ->> 'lat')::numeric ELSE e.lat END,
    lng              = CASE WHEN p ? 'lng'              THEN (p ->> 'lng')::numeric ELSE e.lng END,
    tipo             = CASE WHEN p ? 'tipo'             THEN nullif(btrim(p ->> 'tipo'), '') ELSE e.tipo END,
    nivel            = CASE WHEN p ? 'nivel'            THEN coalesce(p ->> 'nivel', 'Standard') ELSE e.nivel END,
    modelo           = CASE WHEN p ? 'modelo'           THEN nullif(p ->> 'modelo', '') ELSE e.modelo END,
    estado           = CASE WHEN p ? 'estado'           THEN coalesce(p ->> 'estado', 'ativo') ELSE e.estado END,
    concierge        = CASE WHEN p ? 'concierge'        THEN coalesce((p ->> 'concierge')::boolean, false) ELSE e.concierge END,
    admin_nome       = CASE WHEN p ? 'admin_nome'       THEN nullif(btrim(p ->> 'admin_nome'), '') ELSE e.admin_nome END,
    contacto_nome    = CASE WHEN p ? 'contacto_nome'    THEN nullif(btrim(p ->> 'contacto_nome'), '') ELSE e.contacto_nome END,
    telefone         = CASE WHEN p ? 'telefone'         THEN nullif(btrim(p ->> 'telefone'), '') ELSE e.telefone END,
    gestor_pessoa_id = CASE WHEN p ? 'gestor_pessoa_id' THEN nullif(p ->> 'gestor_pessoa_id', '')::uuid ELSE e.gestor_pessoa_id END,
    notas            = CASE WHEN p ? 'notas'            THEN nullif(p ->> 'notas', '') ELSE e.notas END,
    foto_url         = CASE WHEN p ? 'foto_url'         THEN nullif(btrim(p ->> 'foto_url'), '') ELSE e.foto_url END,
    pisos            = CASE WHEN p ? 'pisos'            THEN (p ->> 'pisos')::smallint ELSE e.pisos END,
    caves            = CASE WHEN p ? 'caves'            THEN (p ->> 'caves')::smallint ELSE e.caves END,
    fracoes_por_piso = CASE WHEN p ? 'fracoes_por_piso' THEN (p ->> 'fracoes_por_piso')::smallint ELSE e.fracoes_por_piso END,
    ano              = CASE WHEN p ? 'ano'              THEN (p ->> 'ano')::smallint ELSE e.ano END,
    estilo           = CASE WHEN p ? 'estilo'           THEN p ->> 'estilo' ELSE e.estilo END,
    cobertura        = CASE WHEN p ? 'cobertura'        THEN p ->> 'cobertura' ELSE e.cobertura END,
    cor              = CASE WHEN p ? 'cor'              THEN p ->> 'cor' ELSE e.cor END,
    largura          = CASE WHEN p ? 'largura'          THEN (p ->> 'largura')::numeric ELSE e.largura END,
    profundidade     = CASE WHEN p ? 'profundidade'     THEN (p ->> 'profundidade')::numeric ELSE e.profundidade END,
    altura_piso      = CASE WHEN p ? 'altura_piso'      THEN (p ->> 'altura_piso')::numeric ELSE e.altura_piso END,
    fachadas         = CASE WHEN p ? 'fachadas'         THEN coalesce(p -> 'fachadas', '{}'::jsonb) ELSE e.fachadas END,
    updated_by       = auth.uid()
  WHERE e.id = v_id;

  PERFORM public.bmg_garantir_espacos(v_id);
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_ligar_empresa(p_edificio uuid, p_org uuid, p_papel text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_e public.bmg_edificios%ROWTYPE;
BEGIN
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', v_e.organization_id, 'ligar empresas ao edifício');
  IF p_papel IS NULL OR p_papel NOT IN ('manutencao', 'limpeza') THEN
    RAISE EXCEPTION 'BMG005: papel inválido (manutencao ou limpeza).' USING ERRCODE = '22023';
  END IF;
  IF p_org IS NULL OR p_org = v_e.organization_id THEN
    RAISE EXCEPTION 'BMG007: O papel não corresponde ao tipo da empresa.' USING ERRCODE = '23514';
  END IF;
  IF NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org AND op.tipo_negocio = p_papel) THEN
    RAISE EXCEPTION 'BMG007: O papel não corresponde ao tipo da empresa.' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_edificio_orgs AS l (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
  VALUES (v_e.id, v_e.organization_id, p_org, p_papel, auth.uid(), v_e.demo)
  ON CONFLICT (edificio_id, organization_id) DO UPDATE
     SET papel = EXCLUDED.papel, ate = NULL,
         desde = CASE WHEN l.ate IS NULL THEN l.desde ELSE current_date END;
END;
$function$;

CREATE FUNCTION public.bmg_desligar_empresa(p_edificio uuid, p_org uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_e public.bmg_edificios%ROWTYPE;
  v_tem boolean := false;
BEGIN
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', v_e.organization_id, 'desligar empresas do edifício');
  IF p_org = v_e.organization_id THEN
    RAISE EXCEPTION 'BMG008: Não se pode desligar a empresa dona do edifício.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = p_edificio AND organization_id = p_org) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  -- registos da empresa no edifício (as tabelas das migrações seguintes, se já existirem)
  IF to_regclass('public.bmg_equipamentos') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE edificio_id = $1 AND organization_id = $2)
                 OR EXISTS (SELECT 1 FROM public.bmg_inspecoes WHERE edificio_id = $1 AND organization_id = $2)'
      INTO v_tem USING p_edificio, p_org;
  END IF;
  IF NOT v_tem AND to_regclass('public.bmg_ocorrencias') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE edificio_id = $1 AND organization_id = $2)
                 OR EXISTS (SELECT 1 FROM public.bmg_arrecadacoes WHERE edificio_id = $1 AND organization_id = $2)'
      INTO v_tem USING p_edificio, p_org;
  END IF;
  IF v_tem THEN
    UPDATE public.bmg_edificio_orgs SET ate = greatest(current_date, desde)
     WHERE edificio_id = p_edificio AND organization_id = p_org;
  ELSE
    DELETE FROM public.bmg_edificio_orgs WHERE edificio_id = p_edificio AND organization_id = p_org;
  END IF;
END;
$function$;

CREATE FUNCTION public.bmg_guardar_espaco(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_s public.bmg_espacos%ROWTYPE;
  v_e public.bmg_edificios%ROWTYPE;
  v_c text;
BEGIN
  IF v_id IS NULL THEN
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_exigir('bmg.edificios.editar', v_e.organization_id, 'editar espaços');
    IF nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_espacos (organization_id, edificio_id, nome, tipo, nivel, notas, demo, created_by)
    VALUES (v_e.organization_id, v_e.id, btrim(p ->> 'nome'), coalesce(p ->> 'tipo', 'outro'),
            coalesce((p ->> 'nivel')::smallint, 0), nullif(p ->> 'notas', ''), v_e.demo, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_s FROM public.bmg_espacos WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_exigir('bmg.edificios.editar', v_s.organization_id, 'editar espaços');
    IF p ? 'nome' AND nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    UPDATE public.bmg_espacos s SET
      nome  = CASE WHEN p ? 'nome'  THEN btrim(p ->> 'nome') ELSE s.nome END,
      tipo  = CASE WHEN p ? 'tipo'  THEN coalesce(p ->> 'tipo', 'outro') ELSE s.tipo END,
      nivel = CASE WHEN p ? 'nivel' THEN coalesce((p ->> 'nivel')::smallint, 0) ELSE s.nivel END,
      notas = CASE WHEN p ? 'notas' THEN nullif(p ->> 'notas', '') ELSE s.notas END
    WHERE s.id = v_id;
  END IF;
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_apagar_espaco(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_s public.bmg_espacos%ROWTYPE;
BEGIN
  SELECT * INTO v_s FROM public.bmg_espacos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', v_s.organization_id, 'apagar espaços');
  -- As FK das tabelas operacionais são ON DELETE SET NULL (espaco_id): «Sem espaço».
  DELETE FROM public.bmg_espacos WHERE id = p_id;
END;
$function$;

-- Pessoas ativas do RH de uma empresa (id, nome, cargo) para os campos «Responsável» / «Técnico». Nunca contactos/salários.
CREATE FUNCTION public.bmg_pessoas_resumo(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_pode boolean;
BEGIN
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN '[]'::jsonb; END IF;
  v_pode := public.bmg_pode('bmg.ocorrencias.criar', p_org) OR public.bmg_pode('bmg.ocorrencias.editar', p_org)
         OR public.bmg_pode('bmg.manutencao.editar', p_org) OR public.bmg_pode('bmg.edificios.editar', p_org)
         -- o FM/concierge da dona de um edifício a que p_org está ligada (despacha ocorrências para a BM24/BMClean)
         OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l
                     WHERE l.organization_id = p_org AND (l.ate IS NULL OR l.ate >= current_date)
                       AND (public.bmg_pode('bmg.ocorrencias.criar', l.edificio_org_id)
                            OR public.bmg_pode('bmg.edificios.editar', l.edificio_org_id)));
  IF NOT v_pode THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome, 'cargo', x.cargo) ORDER BY x.nome)
      FROM (SELECT p.id,
                   coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido)) AS nome,
                   coalesce(c.nome, nullif(btrim(p.cargo), '')) AS cargo
              FROM public.pessoas p
              LEFT JOIN public.hr_cargos c ON c.id = p.cargo_id AND c.organization_id = p.organization_id
             WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
               AND (p.data_saida IS NULL OR p.data_saida >= current_date)
             ORDER BY 2
             LIMIT 1000) x), '[]'::jsonb);
END;
$function$;

-- ==============================================================================
-- 5. Privilégios das funções: tudo fechado; só as RPC e as auxiliares usadas nas políticas abrem a authenticated
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_nome_curto', 'bmg_orgs_com_perm', 'bmg_pode', 'bmg_exigir', 'bmg_pessoa_ativa', 'bmg_traduzir_erro',
              'bmg_proximo_numero', 'bmg_edificios_visiveis', 'bmg_edificios_dono_perm', 'bmg_edificios_grupo_oc',
              'bmg_trg_org_modulo', 'bmg_garantir_espacos', 'bmg_orgs_ambito', 'bmg_guardar_edificio', 'bmg_ligar_empresa',
              'bmg_desligar_empresa', 'bmg_guardar_espaco', 'bmg_apagar_espaco', 'bmg_pessoas_resumo') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname IN ('bmg_orgs_com_perm', 'bmg_edificios_visiveis', 'bmg_edificios_dono_perm', 'bmg_edificios_grupo_oc',
                     'bmg_guardar_edificio', 'bmg_ligar_empresa', 'bmg_desligar_empresa', 'bmg_guardar_espaco',
                     'bmg_apagar_espaco', 'bmg_pessoas_resumo') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 6. Verificação final
-- ==============================================================================
DO $verificar$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bmg_edificios) OR EXISTS (SELECT 1 FROM public.bmg_contadores) THEN
    RAISE EXCEPTION 'V1: esta migração não grava dados.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_edificios', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_edificios', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_edificio_orgs', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_espacos', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_contadores', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_demo_registos', 'SELECT') THEN
    RAISE EXCEPTION 'V2: privilégios de tabela a mais.';
  END IF;
  IF has_function_privilege('anon', 'public.bmg_guardar_edificio(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_proximo_numero(uuid, text, integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_pode(text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: privilégios de função a mais.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V4: há tabelas bmg_* sem RLS.';
  END IF;
END;
$verificar$;

COMMIT;
