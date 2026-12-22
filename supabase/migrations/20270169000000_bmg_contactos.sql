-- ==============================================================================
-- 20270169000000 — BMG-Services, CRM → Pessoas, fase 2 (fatia A): as pessoas dos clientes numa tabela própria + leitura única
-- ==============================================================================
-- Hoje o ecrã «Pessoas» (src/components/bmg/pessoas/pessoasBmg.ts) junta no browser os contactos que vêm em campos soltos
-- (bmg_oportunidades.contacto_*, bmg_edificios.admin_nome/contacto_nome/telefone, bmg_portal_utilizadores), com uma RPC por
-- lead e por edifício (limite 100). Esta migração passa essa junção para a base, com as MESMAS regras:
--  · normalização: email em minúsculas e sem espaços; telefone só dígitos, sem o indicativo 351/00351 à frente de 9 dígitos;
--    nome em minúsculas, sem acentos e com os espaços normalizados (bmg_contacto_norm);
--  · junção dentro da empresa: email → telefone (≥ 6 dígitos) → nome normalizado + entidade (ou + edifício ligado). Um registo com
--    email/telefone só se junta pelo nome a uma pessoa SEM email nem telefone (o ecrã nunca junta dois emails diferentes só pelo nome);
--  · papel pela função/cargo (bmg_contacto_papel = derivarPapel do ecrã, a mesma ordem de força);
--  · fora: colaboradores das empresas BMG (a empresa e as filhas: anew_users com associação staff e fichas de pessoas), por
--    email/telefone, e por nome só quando o registo não tem email nem telefone; e, no edifício, o administrador/contacto cujo nome
--    é o nome do próprio edifício (a lead ganha escreve o nome do edifício em admin_nome).
--
-- O que cria (só objetos NOVOS; a única função existente alterada é bmg_fechar_lead):
--  · Auxiliares imutáveis: bmg_contacto_norm, bmg_contacto_norm_tel, bmg_contacto_email, bmg_contacto_papel, bmg_contacto_papel_ordem.
--  · Tabelas: bmg_contactos (a pessoa), bmg_contacto_ligacoes (pessoa ↔ lead ou edifício, com papel, influência e origem_campo:
--    qual campo da fonte criou a ligação), bmg_contacto_registos (contactos feitos: canal, data, resumo, próximo passo).
--  · Sincronização (SECURITY DEFINER, search_path ''): bmg_contacto_interno, bmg_contacto_resolver, bmg_contacto_ligar_campo,
--    bmg_contacto_limpar_orfao, bmg_contacto_sync_lead/_edificio/_portal e os gatilhos AFTER em bmg_oportunidades, bmg_edificios,
--    bmg_portal_utilizadores e bmg_portal_edificios. Os gatilhos NUNCA partem a escrita da fonte: um erro na sincronização fica em
--    WARNING (a RPC que escreveu continua), salvo com SET bmg.contactos_estrito = 'on' (testes).
--  · Carga inicial das três fontes (portal → leads → edifícios, a prioridade do nome no ecrã) e das ligações das leads já ganhas
--    para o edifício criado.
--  · RPC de leitura bmg_ler_pessoas(p_org): pessoas + ligações + último contacto + portal + pode_editar, numa chamada.
--  · bmg_fechar_lead (a partir da definição VIVA, igual a 20270163600000, md5 do prosrc 9b5e98e57a66136e5c5daf13d4ca7d0a): ao ganhar,
--    as ligações da lead passam para o edifício criado (a mesma pessoa, logo com o email), origem_campo 'lead.ganha'.
--
-- Permissões (as do ecrã, pela mesma auxiliar bmg_pode/bmg_orgs_com_perm): ligações a leads só com bmg.comercial.ver (empresas do
-- âmbito com o módulo bmg_comercial, como bmg_ler_leads); a edifícios só com bmg.edificios.ver (como bmg_ler_carteira); o portal
-- só com bmg.portal.gerir na empresa (como bmg_ler_portal_acessos). Sem nenhuma das três → BMG002.
-- Escrita só pelas funções (RLS ligada, authenticated só com SELECT e políticas mais estreitas do que a RPC).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_oportunidades') IS NULL OR to_regclass('public.bmg_edificios') IS NULL
     OR to_regclass('public.bmg_portal_utilizadores') IS NULL OR to_regclass('public.bmg_portal_edificios') IS NULL
     OR to_regclass('public.bmg_portal_pedidos') IS NULL OR to_regclass('public.bmg_op_propostas') IS NULL
     OR to_regclass('public.bmg_op_followups') IS NULL OR to_regclass('public.bmg_edificio_orgs') IS NULL
     OR to_regclass('public.pessoas') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas das Fases 1, 2 e 5.';
  END IF;
  IF to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL OR to_regprocedure('public.bmg_pode(text, uuid)') IS NULL
     OR to_regprocedure('public.bmg_orgs_com_perm(text)') IS NULL OR to_regprocedure('public.bmg_orgs_ambito(uuid)') IS NULL
     OR to_regprocedure('public.bmg_trg_org_modulo()') IS NULL OR to_regprocedure('public.bmg_hoje()') IS NULL
     OR to_regprocedure('public.update_updated_at_column()') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam auxiliares bmg_*.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_portal_utilizadores'::regclass
                  AND conname = 'bmg_portal_utilizadores_id_org_key')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_edificios'::regclass AND conname = 'bmg_edificios_id_org_key')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_oportunidades'::regclass AND conname = 'bmg_oportunidades_id_org_key') THEN
    RAISE EXCEPTION 'G1: faltam as chaves (id, organization_id) das fontes.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_contactos', 'bmg_contacto_ligacoes', 'bmg_contacto_registos')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND (p.proname LIKE 'bmg\_contacto\_%' OR p.proname = 'bmg_ler_pessoas')) THEN
    RAISE EXCEPTION 'G2: já há funções bmg_contacto_* / bmg_ler_pessoas.';
  END IF;
  -- bmg_fechar_lead tem de ser a versão de que esta migração parte (a viva em 22/12/2026 = 20270163600000)
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = 'public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure)
     IS DISTINCT FROM '9b5e98e57a66136e5c5daf13d4ca7d0a' THEN
    RAISE EXCEPTION 'G3: bmg_fechar_lead mudou desde 20270163600000: refazer o CREATE OR REPLACE a partir da definição viva.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Auxiliares imutáveis (as contas do ecrã)
-- ==============================================================================
-- normalizar(): minúsculas, sem acentos, espaços normalizados
CREATE FUNCTION public.bmg_contacto_norm(p text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $function$
  SELECT btrim(regexp_replace(translate(lower(coalesce(p, '')),
                                        'áàâãäåāéèêëēíìîïóòôõöøúùûüçñýÿ',
                                        'aaaaaaaeeeeeiiiioooooouuuucnyy'), '\s+', ' ', 'g'))
$function$;

-- normalizarTelefone(): só dígitos; 351/00351 à frente de 9 dígitos sai
CREATE FUNCTION public.bmg_contacto_norm_tel(p text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $function$
  SELECT CASE WHEN x.d ~ '^(00)?351[0-9]{9}$' THEN right(x.d, 9) ELSE x.d END
    FROM (SELECT regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') AS d) x
$function$;

-- normalizarEmail() + formato: um email que não passa o formato não serve de chave (fica NULL na pessoa)
CREATE FUNCTION public.bmg_contacto_email(p text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $function$
  SELECT CASE WHEN x.e ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(x.e) <= 254 THEN x.e END
    FROM (SELECT lower(btrim(coalesce(p, ''))) AS e) x
$function$;

-- derivarPapel(funcao, decisorCargo) do ecrã (\y = fronteira de palavra)
CREATE FUNCTION public.bmg_contacto_papel(p_funcao text, p_decisor_cargo text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $function$
DECLARE
  f  text := public.bmg_contacto_norm(p_funcao);
  dc text := public.bmg_contacto_norm(p_decisor_cargo);
BEGIN
  IF dc <> '' AND (f = '' OR f = dc) THEN RETURN 'decisor'; END IF;
  IF f = '' THEN RETURN 'contacto'; END IF;
  IF f ~ '\y(ceo|coo|cfo|board|conselho de administracao|presidente|diretora? geral|directora? geral|socioa?[ -]gerente|decisora?)\y' THEN
    RETURN 'decisor';
  END IF;
  IF f ~ 'administra|\ycondominio|gestao de condominio' THEN RETURN 'administrador'; END IF;
  IF f ~ 'facility|gestora? (de|do) contrato|gestao (de|do) contrato' THEN RETURN 'gestor'; END IF;
  IF f ~ '\ycondomin[oa]s?\y|fracao|morador|residente|inquilin' THEN RETURN 'condomino'; END IF;
  IF f ~ 'porteir|portaria|concierge|rececionist|recepcionist' THEN RETURN 'porteiro'; END IF;
  RETURN 'contacto';
END;
$function$;

-- a ordem de força dos papéis (PAPEIS do ecrã): menor = mais forte
CREATE FUNCTION public.bmg_contacto_papel_ordem(p_papel text)
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = ''
AS $function$
  SELECT coalesce(array_position(ARRAY['decisor', 'administrador', 'gestor', 'condomino', 'porteiro', 'contacto'], p_papel), 99)
$function$;

-- ==============================================================================
-- 2. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_contactos (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL REFERENCES public.anew_organizations(id),
  nome                  text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  email                 text NULL CHECK (email IS NULL OR (length(email) <= 254 AND email = lower(btrim(email))
                                                           AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  telefone              text NULL CHECK (telefone IS NULL OR length(telefone) <= 40),
  entidade              text NULL CHECK (entidade IS NULL OR length(entidade) <= 200),
  cargo                 text NULL CHECK (cargo IS NULL OR length(cargo) <= 120),
  notas                 text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  origem                text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'lead', 'edificio', 'portal', 'importacao')),
  portal_utilizador_id  uuid NULL,
  nome_norm             text GENERATED ALWAYS AS (public.bmg_contacto_norm(nome)) STORED,
  entidade_norm         text GENERATED ALWAYS AS (public.bmg_contacto_norm(entidade)) STORED,
  telefone_norm         text GENERATED ALWAYS AS (public.bmg_contacto_norm_tel(telefone)) STORED,
  demo                  boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NULL,
  updated_by            uuid NULL,
  deleted_at            timestamptz NULL,
  CONSTRAINT bmg_contactos_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_contactos_portal_fkey FOREIGN KEY (portal_utilizador_id, organization_id)
    REFERENCES public.bmg_portal_utilizadores(id, organization_id) ON DELETE SET NULL (portal_utilizador_id)
);
CREATE UNIQUE INDEX bmg_contactos_email_uq ON public.bmg_contactos (organization_id, email)
  WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX bmg_contactos_portal_uq ON public.bmg_contactos (portal_utilizador_id)
  WHERE portal_utilizador_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX bmg_contactos_portal_fk_idx ON public.bmg_contactos (portal_utilizador_id, organization_id) WHERE portal_utilizador_id IS NOT NULL;
CREATE INDEX bmg_contactos_tel_idx ON public.bmg_contactos (organization_id, telefone_norm) WHERE deleted_at IS NULL AND telefone_norm <> '';
CREATE INDEX bmg_contactos_nome_idx ON public.bmg_contactos (organization_id, nome_norm) WHERE deleted_at IS NULL;
CREATE INDEX bmg_contactos_org_idx ON public.bmg_contactos (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_contactos_demo_idx ON public.bmg_contactos (demo) WHERE demo;
COMMENT ON TABLE public.bmg_contactos IS
  'BMG CRM → Pessoas: uma pessoa de um cliente (contacto de lead, de edifício ou do portal), única por email na empresa. Os campos *_norm são as chaves de junção do ecrã. Escrita só pelas funções bmg_contacto_*.';

CREATE TABLE public.bmg_contacto_ligacoes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  contacto_id      uuid NOT NULL,
  oportunidade_id  uuid NULL,
  edificio_id      uuid NULL,
  papel            text NOT NULL DEFAULT 'contacto'
                     CHECK (papel IN ('decisor', 'administrador', 'gestor', 'condomino', 'porteiro', 'contacto')),
  influencia       text NULL CHECK (influencia IS NULL OR influencia IN ('decide', 'filtra', 'influencia')),
  nota             text NULL CHECK (nota IS NULL OR length(nota) <= 1000),
  -- o campo da fonte que criou a ligação (NULL = ligação manual): os gatilhos só mexem na «sua»
  origem_campo     text NULL CHECK (origem_campo IS NULL OR origem_campo IN ('lead.contacto', 'edificio.admin', 'edificio.contacto',
                                                                                'portal', 'lead.ganha')),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  updated_by       uuid NULL,
  CONSTRAINT bmg_contacto_ligacoes_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_contacto_ligacoes_um_alvo CHECK (num_nonnulls(oportunidade_id, edificio_id) = 1),
  CONSTRAINT bmg_contacto_ligacoes_campo_alvo CHECK (
    origem_campo IS NULL
    OR (origem_campo = 'lead.contacto' AND oportunidade_id IS NOT NULL)
    OR (origem_campo IN ('edificio.admin', 'edificio.contacto', 'portal', 'lead.ganha') AND edificio_id IS NOT NULL)),
  CONSTRAINT bmg_contacto_ligacoes_contacto_fkey FOREIGN KEY (contacto_id, organization_id)
    REFERENCES public.bmg_contactos(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_contacto_ligacoes_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_contacto_ligacoes_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE
);
-- uma ligação por campo da fonte
CREATE UNIQUE INDEX bmg_contacto_ligacoes_campo_lead_uq ON public.bmg_contacto_ligacoes (oportunidade_id)
  WHERE origem_campo = 'lead.contacto';
CREATE UNIQUE INDEX bmg_contacto_ligacoes_campo_edificio_uq ON public.bmg_contacto_ligacoes (edificio_id, origem_campo)
  WHERE origem_campo IN ('edificio.admin', 'edificio.contacto');
-- uma ligação por pessoa, alvo e origem (cada fonte é dona da sua; o papel na leitura é o mais forte)
CREATE UNIQUE INDEX bmg_contacto_ligacoes_lead_uq ON public.bmg_contacto_ligacoes (contacto_id, oportunidade_id, coalesce(origem_campo, ''))
  WHERE oportunidade_id IS NOT NULL;
CREATE UNIQUE INDEX bmg_contacto_ligacoes_edificio_uq ON public.bmg_contacto_ligacoes (contacto_id, edificio_id, coalesce(origem_campo, ''))
  WHERE edificio_id IS NOT NULL;
CREATE INDEX bmg_contacto_ligacoes_contacto_fk_idx ON public.bmg_contacto_ligacoes (contacto_id, organization_id);
CREATE INDEX bmg_contacto_ligacoes_op_fk_idx ON public.bmg_contacto_ligacoes (oportunidade_id, organization_id) WHERE oportunidade_id IS NOT NULL;
CREATE INDEX bmg_contacto_ligacoes_edificio_fk_idx ON public.bmg_contacto_ligacoes (edificio_id, organization_id) WHERE edificio_id IS NOT NULL;
CREATE INDEX bmg_contacto_ligacoes_org_idx ON public.bmg_contacto_ligacoes (organization_id);
COMMENT ON TABLE public.bmg_contacto_ligacoes IS
  'BMG CRM → Pessoas: a pessoa numa lead ou num edifício (exatamente um), com papel, influência e o campo da fonte que a criou (origem_campo; NULL = manual).';

CREATE TABLE public.bmg_contacto_registos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  contacto_id      uuid NOT NULL,
  oportunidade_id  uuid NULL,
  edificio_id      uuid NULL,
  canal            text NOT NULL CHECK (canal IN ('telefone', 'email', 'reuniao', 'visita', 'whatsapp', 'outro')),
  em               timestamptz NOT NULL DEFAULT now(),
  resumo           text NOT NULL CHECK (length(btrim(resumo)) BETWEEN 1 AND 2000),
  proximo_passo    text NULL CHECK (proximo_passo IS NULL OR length(proximo_passo) <= 500),
  proximo_em       date NULL,
  por_nome         text NULL CHECK (por_nome IS NULL OR length(por_nome) <= 200),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  updated_by       uuid NULL,
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_contacto_registos_alvo CHECK (num_nonnulls(oportunidade_id, edificio_id) <= 1),
  CONSTRAINT bmg_contacto_registos_contacto_fkey FOREIGN KEY (contacto_id, organization_id)
    REFERENCES public.bmg_contactos(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_contacto_registos_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE SET NULL (oportunidade_id),
  CONSTRAINT bmg_contacto_registos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE SET NULL (edificio_id)
);
CREATE INDEX bmg_contacto_registos_contacto_em_idx ON public.bmg_contacto_registos (contacto_id, em DESC) WHERE deleted_at IS NULL;
CREATE INDEX bmg_contacto_registos_contacto_fk_idx ON public.bmg_contacto_registos (contacto_id, organization_id);
CREATE INDEX bmg_contacto_registos_op_fk_idx ON public.bmg_contacto_registos (oportunidade_id, organization_id) WHERE oportunidade_id IS NOT NULL;
CREATE INDEX bmg_contacto_registos_edificio_fk_idx ON public.bmg_contacto_registos (edificio_id, organization_id) WHERE edificio_id IS NOT NULL;
CREATE INDEX bmg_contacto_registos_org_idx ON public.bmg_contacto_registos (organization_id);
COMMENT ON TABLE public.bmg_contacto_registos IS
  'BMG CRM → Pessoas: um contacto feito com a pessoa (canal, quando, resumo, próximo passo), opcionalmente sobre uma lead ou um edifício.';

-- gatilhos comuns
CREATE TRIGGER trg_bmg_contactos_updated_at BEFORE UPDATE ON public.bmg_contactos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_contacto_ligacoes_updated_at BEFORE UPDATE ON public.bmg_contacto_ligacoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_contacto_registos_updated_at BEFORE UPDATE ON public.bmg_contacto_registos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_contactos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contactos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_contacto_ligacoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contacto_ligacoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_contacto_registos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contacto_registos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

-- privilégios de tabela: só leitura a authenticated
REVOKE ALL ON public.bmg_contactos, public.bmg_contacto_ligacoes, public.bmg_contacto_registos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_contactos, public.bmg_contacto_ligacoes, public.bmg_contacto_registos TO authenticated;
GRANT ALL ON public.bmg_contactos, public.bmg_contacto_ligacoes, public.bmg_contacto_registos TO service_role;

-- ==============================================================================
-- 3. RLS (só leitura; escrita só pelas funções). A app lê por bmg_ler_pessoas; a leitura direta é de propósito MAIS estreita:
--    pessoas e registos só a quem vê as duas fontes (bmg.comercial.ver E bmg.edificios.ver) na empresa da pessoa; ligações a leads
--    com bmg.comercial.ver, a edifícios com bmg.edificios.ver.
-- ==============================================================================
ALTER TABLE public.bmg_contactos         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_contacto_ligacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_contacto_registos ENABLE ROW LEVEL SECURITY;

CREATE POLICY bmg_contactos_ler ON public.bmg_contactos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver'))
       AND organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
CREATE POLICY bmg_contacto_registos_ler ON public.bmg_contacto_registos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver'))
       AND organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
CREATE POLICY bmg_contacto_ligacoes_ler ON public.bmg_contacto_ligacoes AS PERMISSIVE FOR SELECT TO authenticated
USING ((oportunidade_id IS NOT NULL AND organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')))
       OR (edificio_id IS NOT NULL AND organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver'))));

-- ==============================================================================
-- 4. Sincronização (internas, sem EXECUTE para clientes)
-- ==============================================================================
-- Colaborador das empresas BMG (a empresa da fonte e as filhas): utilizador com associação staff ou ficha de pessoa.
-- Por email; por telefone só quando o registo não tem email (22/12: telefone partilhado/fictício não esconde um cliente com email);
-- por nome só quando o registo não tem email nem telefone.
CREATE FUNCTION public.bmg_contacto_interno(p_org uuid, p_email text, p_telefone text, p_nome text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_orgs uuid[] := ARRAY(SELECT public.bmg_orgs_ambito(p_org));
  v_e text := public.bmg_contacto_email(p_email);
  v_t text := nullif(public.bmg_contacto_norm_tel(p_telefone), '');
  v_n text := public.bmg_contacto_norm(p_nome);
BEGIN
  IF length(v_t) < 6 THEN v_t := NULL; END IF;
  IF v_e IS NULL AND v_t IS NULL THEN
    IF v_n = '' THEN RETURN false; END IF;
    RETURN EXISTS (SELECT 1 FROM public.anew_users u
                     JOIN public.anew_memberships m ON m.user_id = u.id AND m.role_is_client IS NOT TRUE
                    WHERE m.organization_id = ANY (v_orgs) AND u.deleted_at IS NULL AND public.bmg_contacto_norm(u.name) = v_n)
        OR EXISTS (SELECT 1 FROM public.pessoas p
                    WHERE p.organization_id = ANY (v_orgs) AND p.deleted_at IS NULL
                      AND (public.bmg_contacto_norm(p.nome_completo) = v_n
                           OR public.bmg_contacto_norm(concat_ws(' ', p.primeiro_nome, p.apelido)) = v_n));
  END IF;
  IF v_e IS NOT NULL THEN v_t := NULL; END IF;
  RETURN EXISTS (SELECT 1 FROM public.anew_users u
                   JOIN public.anew_memberships m ON m.user_id = u.id AND m.role_is_client IS NOT TRUE
                  WHERE m.organization_id = ANY (v_orgs) AND u.deleted_at IS NULL
                    AND ((v_e IS NOT NULL AND lower(btrim(u.email)) = v_e)
                         OR (v_t IS NOT NULL AND public.bmg_contacto_norm_tel(u.phone) = v_t)))
      OR EXISTS (SELECT 1 FROM public.pessoas p
                  WHERE p.organization_id = ANY (v_orgs) AND p.deleted_at IS NULL
                    AND ((v_e IS NOT NULL AND (lower(btrim(p.email_trabalho)) = v_e OR lower(btrim(p.email_pessoal)) = v_e))
                         OR (v_t IS NOT NULL AND public.bmg_contacto_norm_tel(p.telefone_trabalho) = v_t)));
END;
$function$;

-- A pessoa de um registo (cria ou reaproveita), pela junção do ecrã. p_atual = a pessoa que o mesmo campo já tinha (editar o campo
-- atualiza essa pessoa se foi a fonte dela que a criou; nos outros casos só se preenchem os campos vazios). Devolve NULL sem nome.
CREATE FUNCTION public.bmg_contacto_resolver(p_org uuid, p_nome text, p_email text, p_telefone text, p_entidade text,
                                             p_edificios uuid[], p_cargo text, p_origem text, p_demo boolean, p_atual uuid)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_nome  text := left(nullif(btrim(p_nome), ''), 200);
  v_email text := public.bmg_contacto_email(p_email);
  v_tel   text := left(nullif(btrim(p_telefone), ''), 40);
  v_tn    text := public.bmg_contacto_norm_tel(p_telefone);
  v_nn    text := public.bmg_contacto_norm(p_nome);
  v_en    text := public.bmg_contacto_norm(p_entidade);
  v_ent   text := left(nullif(btrim(p_entidade), ''), 200);
  v_cargo text := left(nullif(btrim(p_cargo), ''), 120);
  v_forte boolean;
  c public.bmg_contactos%ROWTYPE;
  v_dono boolean;
BEGIN
  IF v_nome IS NULL THEN RETURN NULL; END IF;
  IF length(v_tn) < 6 THEN v_tn := NULL; END IF;     -- o ecrã só junta por telefone com 6 dígitos ou mais
  v_forte := v_email IS NOT NULL OR v_tn IS NOT NULL;

  -- 1. email
  IF v_email IS NOT NULL THEN
    SELECT * INTO c FROM public.bmg_contactos x
     WHERE x.organization_id = p_org AND x.email = v_email AND x.deleted_at IS NULL;
  END IF;
  -- 2. telefone (junta sempre, como no ecrã; a pessoa do próprio campo primeiro)
  IF c.id IS NULL AND v_tn IS NOT NULL THEN
    SELECT * INTO c FROM public.bmg_contactos x
     WHERE x.organization_id = p_org AND x.telefone_norm = v_tn AND x.deleted_at IS NULL
     ORDER BY (x.id = p_atual) DESC NULLS LAST, x.created_at, x.id LIMIT 1;
  END IF;
  -- 3. nome + entidade (ou + edifício ligado / entidade de uma lead ou edifício ligado). Com email/telefone só se adota uma pessoa
  --    SEM email nem telefone (no ecrã, o registo só com nome junta-se ao que tem chave forte).
  IF c.id IS NULL THEN
    SELECT * INTO c FROM public.bmg_contactos x
     WHERE x.organization_id = p_org AND x.nome_norm = v_nn AND x.deleted_at IS NULL
       AND (NOT v_forte OR (x.email IS NULL AND length(x.telefone_norm) < 6))
       AND (x.entidade_norm = v_en
            OR EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l
                         LEFT JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id
                         LEFT JOIN public.bmg_edificios e ON e.id = l.edificio_id
                        WHERE l.contacto_id = x.id
                          AND (l.edificio_id = ANY (coalesce(p_edificios, ARRAY[]::uuid[]))
                               OR (v_en <> '' AND (public.bmg_contacto_norm(o.nome) = v_en OR public.bmg_contacto_norm(e.nome) = v_en)))))
     ORDER BY (x.id = p_atual) DESC NULLS LAST, (x.email IS NOT NULL OR length(x.telefone_norm) >= 6) DESC, x.created_at, x.id
     LIMIT 1;
  END IF;

  IF c.id IS NULL THEN
    INSERT INTO public.bmg_contactos AS k (organization_id, nome, email, telefone, entidade, cargo, origem, demo, created_by, updated_by)
    VALUES (p_org, v_nome, v_email, v_tel, v_ent, v_cargo, p_origem, coalesce(p_demo, false), auth.uid(), auth.uid())
    ON CONFLICT (organization_id, email) WHERE email IS NOT NULL AND deleted_at IS NULL
    DO UPDATE SET updated_at = k.updated_at
    RETURNING k.id INTO c.id;
    RETURN c.id;
  END IF;

  -- a fonte é «dona» da pessoa quando foi ela que a criou e é o mesmo campo (editar o campo = corrigir a pessoa)
  v_dono := c.id = p_atual AND c.origem = p_origem;
  UPDATE public.bmg_contactos x SET
    nome       = CASE WHEN v_dono THEN v_nome ELSE x.nome END,
    email      = CASE WHEN v_dono THEN coalesce(v_email, x.email) ELSE coalesce(x.email, v_email) END,
    telefone   = CASE WHEN v_dono THEN coalesce(v_tel, x.telefone) ELSE coalesce(x.telefone, v_tel) END,
    entidade   = coalesce(x.entidade, v_ent),
    cargo      = CASE WHEN v_dono THEN coalesce(v_cargo, x.cargo) ELSE coalesce(x.cargo, v_cargo) END,
    updated_by = auth.uid()
   WHERE x.id = c.id
     AND (x.nome, x.email, x.telefone, x.entidade, x.cargo) IS DISTINCT FROM
         (CASE WHEN v_dono THEN v_nome ELSE x.nome END,
          CASE WHEN v_dono THEN coalesce(v_email, x.email) ELSE coalesce(x.email, v_email) END,
          CASE WHEN v_dono THEN coalesce(v_tel, x.telefone) ELSE coalesce(x.telefone, v_tel) END,
          coalesce(x.entidade, v_ent),
          CASE WHEN v_dono THEN coalesce(v_cargo, x.cargo) ELSE coalesce(x.cargo, v_cargo) END);
  RETURN c.id;
END;
$function$;

-- Uma pessoa criada por uma fonte que ficou sem nada (sem ligações, registos, portal nem notas) sai: o ecrã deixava de a mostrar.
CREATE FUNCTION public.bmg_contacto_limpar_orfao(p_id uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  DELETE FROM public.bmg_contactos c
   WHERE c.id = p_id AND c.origem IN ('lead', 'edificio', 'portal') AND c.portal_utilizador_id IS NULL AND c.notas IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.contacto_id = c.id)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_registos r WHERE r.contacto_id = c.id)
$function$;

-- A ligação de um campo da fonte (lead.contacto / edificio.admin / edificio.contacto): cria, aponta para a nova pessoa ou apaga.
CREATE FUNCTION public.bmg_contacto_ligar_campo(p_org uuid, p_contacto uuid, p_op uuid, p_ed uuid, p_campo text, p_papel text,
                                                p_demo boolean)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_lig uuid;
  v_old uuid;
BEGIN
  SELECT l.id, l.contacto_id INTO v_lig, v_old FROM public.bmg_contacto_ligacoes l
   WHERE l.origem_campo = p_campo
     AND ((p_op IS NOT NULL AND l.oportunidade_id = p_op) OR (p_ed IS NOT NULL AND l.edificio_id = p_ed))
   FOR UPDATE;
  IF p_contacto IS NULL THEN
    IF v_lig IS NOT NULL THEN
      DELETE FROM public.bmg_contacto_ligacoes WHERE id = v_lig;
      PERFORM public.bmg_contacto_limpar_orfao(v_old);
    END IF;
    RETURN;
  END IF;
  IF v_lig IS NULL THEN
    INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, oportunidade_id, edificio_id, papel, origem_campo, demo,
                                              created_by, updated_by)
    VALUES (p_org, p_contacto, p_op, p_ed, coalesce(p_papel, 'contacto'), p_campo, coalesce(p_demo, false), auth.uid(), auth.uid())
    ON CONFLICT DO NOTHING;
  ELSE
    UPDATE public.bmg_contacto_ligacoes SET contacto_id = p_contacto, papel = coalesce(p_papel, 'contacto'), updated_by = auth.uid()
     WHERE id = v_lig AND (contacto_id, papel) IS DISTINCT FROM (p_contacto, coalesce(p_papel, 'contacto'));
    IF v_old IS DISTINCT FROM p_contacto THEN PERFORM public.bmg_contacto_limpar_orfao(v_old); END IF;
  END IF;
END;
$function$;

-- O contacto da lead (registoDeLead do ecrã): papel pela função e pelo «Decisor (cargo)»; entidade = nome da lead.
CREATE FUNCTION public.bmg_contacto_sync_lead(p_op uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_email text;
  v_tel text;
  v_papel text;
  v_cargo text;
  v_atual uuid;
  v_id uuid;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  IF NOT FOUND OR o.deleted_at IS NOT NULL THEN RETURN; END IF;
  v_email := public.bmg_contacto_email(o.email);
  v_tel := nullif(btrim(o.telefone), '');
  SELECT l.contacto_id INTO v_atual FROM public.bmg_contacto_ligacoes l WHERE l.oportunidade_id = o.id AND l.origem_campo = 'lead.contacto';
  IF nullif(btrim(o.contacto_nome), '') IS NOT NULL
     AND NOT public.bmg_contacto_interno(o.organization_id, v_email, v_tel, o.contacto_nome) THEN
    v_papel := public.bmg_contacto_papel(o.contacto_funcao, o.decisor_cargo);
    v_cargo := coalesce(nullif(btrim(o.contacto_funcao), ''), CASE WHEN v_papel = 'decisor' THEN nullif(btrim(o.decisor_cargo), '') END);
    v_id := public.bmg_contacto_resolver(o.organization_id, o.contacto_nome, v_email, v_tel, o.nome,
                                         CASE WHEN o.edificio_id IS NULL THEN ARRAY[]::uuid[] ELSE ARRAY[o.edificio_id] END,
                                         v_cargo, 'lead', o.demo, v_atual);
  END IF;
  PERFORM public.bmg_contacto_ligar_campo(o.organization_id, v_id, o.id, NULL, 'lead.contacto', v_papel, o.demo);
END;
$function$;

-- O contacto e o administrador da ficha do edifício (registosDeEdificio do ecrã): o telefone é do contacto; sem contacto, do
-- administrador; o mesmo nome nos dois = uma pessoa, administrador. Novo: «Nome · cargo» (como a lead ganha escreve) separa o
-- cargo; e o nome igual ao do edifício não é uma pessoa.
CREATE FUNCTION public.bmg_contacto_sync_edificio(p_ed uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_ne text;
  v_c text;
  v_cc text;
  v_a text;
  v_tel text;
  v_atel text;
  v_papel_c text := 'contacto';
  v_atual uuid;
  v_id_c uuid;
  v_id_a uuid;
  k integer;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_ed;
  IF NOT FOUND OR e.deleted_at IS NOT NULL THEN RETURN; END IF;
  v_ne := public.bmg_contacto_norm(e.nome);
  v_c := nullif(btrim(e.contacto_nome), '');
  k := position(' · ' IN coalesce(v_c, ''));
  IF k > 1 THEN
    v_cc := nullif(btrim(substr(v_c, k + 3)), '');
    v_c := nullif(btrim(left(v_c, k - 1)), '');
  END IF;
  v_a := nullif(btrim(e.admin_nome), '');
  IF public.bmg_contacto_norm(v_c) = v_ne THEN v_c := NULL; v_cc := NULL; END IF;
  IF public.bmg_contacto_norm(v_a) = v_ne THEN v_a := NULL; END IF;
  v_tel := nullif(btrim(e.telefone), '');
  IF v_a IS NOT NULL AND v_c IS NOT NULL AND public.bmg_contacto_norm(v_a) = public.bmg_contacto_norm(v_c) THEN
    v_papel_c := 'administrador';
    v_a := NULL;
  END IF;
  v_atel := CASE WHEN v_c IS NULL THEN v_tel END;

  IF v_c IS NOT NULL AND NOT public.bmg_contacto_interno(e.organization_id, NULL, v_tel, v_c) THEN
    SELECT l.contacto_id INTO v_atual FROM public.bmg_contacto_ligacoes l WHERE l.edificio_id = e.id AND l.origem_campo = 'edificio.contacto';
    v_id_c := public.bmg_contacto_resolver(e.organization_id, v_c, NULL, v_tel, e.nome, ARRAY[e.id], v_cc, 'edificio', e.demo, v_atual);
  END IF;
  PERFORM public.bmg_contacto_ligar_campo(e.organization_id, v_id_c, NULL, e.id, 'edificio.contacto', v_papel_c, e.demo);

  v_atual := NULL;
  IF v_a IS NOT NULL AND NOT public.bmg_contacto_interno(e.organization_id, NULL, v_atel, v_a) THEN
    SELECT l.contacto_id INTO v_atual FROM public.bmg_contacto_ligacoes l WHERE l.edificio_id = e.id AND l.origem_campo = 'edificio.admin';
    v_id_a := public.bmg_contacto_resolver(e.organization_id, v_a, NULL, v_atel, e.nome, ARRAY[e.id], NULL, 'edificio', e.demo, v_atual);
  END IF;
  PERFORM public.bmg_contacto_ligar_campo(e.organization_id, v_id_a, NULL, e.id, 'edificio.admin', 'administrador', e.demo);
END;
$function$;

-- O acesso ao portal (registoDePortal do ecrã): a pessoa fica com portal_utilizador_id e uma ligação 'portal' por edifício do
-- acesso. Anonimizado (RGPD), interno ou sem nome: sai a ligação ao portal e a pessoa, se ficar órfã.
CREATE FUNCTION public.bmg_contacto_sync_portal(p_utilizador uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_old uuid;
  v_id uuid;
  v_email text;
  v_tel text;
  v_papel text;
  v_eds uuid[];
BEGIN
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = p_utilizador;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT c.id INTO v_old FROM public.bmg_contactos c WHERE c.portal_utilizador_id = u.id AND c.deleted_at IS NULL;
  v_eds := ARRAY(SELECT pe.edificio_id FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = u.id);
  v_email := public.bmg_contacto_email(u.email);
  v_tel := nullif(btrim(u.telefone), '');
  v_papel := public.bmg_contacto_papel(u.cargo, NULL);
  IF u.anonimizado_em IS NULL AND nullif(btrim(u.nome), '') IS NOT NULL
     AND NOT public.bmg_contacto_interno(u.organization_id, v_email, v_tel, u.nome) THEN
    v_id := public.bmg_contacto_resolver(u.organization_id, u.nome, v_email, v_tel, u.entidade, v_eds, u.cargo, 'portal', u.demo, v_old);
  END IF;

  IF v_old IS NOT NULL AND v_old IS DISTINCT FROM v_id THEN
    UPDATE public.bmg_contactos SET portal_utilizador_id = NULL, updated_by = auth.uid() WHERE id = v_old;
    DELETE FROM public.bmg_contacto_ligacoes l
     WHERE l.contacto_id = v_old AND l.origem_campo = 'portal' AND l.edificio_id = ANY (v_eds);
    PERFORM public.bmg_contacto_limpar_orfao(v_old);
  END IF;
  IF v_id IS NULL THEN RETURN; END IF;

  -- o acesso fica na pessoa; um acesso revogado não tira o lugar a um em vigor
  UPDATE public.bmg_contactos c SET portal_utilizador_id = u.id, updated_by = auth.uid()
   WHERE c.id = v_id AND c.portal_utilizador_id IS DISTINCT FROM u.id
     AND (c.portal_utilizador_id IS NULL
          OR (u.estado <> 'revogado'
              AND EXISTS (SELECT 1 FROM public.bmg_portal_utilizadores x WHERE x.id = c.portal_utilizador_id
                             AND (x.estado = 'revogado' OR x.anonimizado_em IS NOT NULL))));
  INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, edificio_id, papel, origem_campo, demo, created_by, updated_by)
  SELECT u.organization_id, v_id, x, v_papel, 'portal', u.demo, auth.uid(), auth.uid() FROM unnest(v_eds) x
  ON CONFLICT DO NOTHING;
  UPDATE public.bmg_contacto_ligacoes l SET papel = v_papel, updated_by = auth.uid()
   WHERE l.contacto_id = v_id AND l.origem_campo = 'portal' AND l.edificio_id = ANY (v_eds) AND l.papel <> v_papel;
END;
$function$;

-- ------------------------------------------------------------------ gatilhos
-- Um erro na sincronização nunca parte a escrita da fonte (fica em WARNING), salvo em modo estrito (testes).
CREATE FUNCTION public.bmg_contacto_trg_lead()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.contacto_nome, OLD.contacto_funcao, OLD.telefone, OLD.email, OLD.decisor_cargo, OLD.deleted_at)
                          IS NOT DISTINCT FROM
                          (NEW.contacto_nome, NEW.contacto_funcao, NEW.telefone, NEW.email, NEW.decisor_cargo, NEW.deleted_at) THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM public.bmg_contacto_sync_lead(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    IF current_setting('bmg.contactos_estrito', true) = 'on' THEN RAISE; END IF;
    RAISE WARNING 'bmg_contactos: a pessoa da lead % ficou por sincronizar (%: %).', NEW.id, SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_contacto_trg_edificio()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.nome, OLD.admin_nome, OLD.contacto_nome, OLD.telefone, OLD.deleted_at)
                          IS NOT DISTINCT FROM (NEW.nome, NEW.admin_nome, NEW.contacto_nome, NEW.telefone, NEW.deleted_at) THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM public.bmg_contacto_sync_edificio(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    IF current_setting('bmg.contactos_estrito', true) = 'on' THEN RAISE; END IF;
    RAISE WARNING 'bmg_contactos: as pessoas do edifício % ficaram por sincronizar (%: %).', NEW.id, SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_contacto_trg_portal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.nome, OLD.email, OLD.telefone, OLD.entidade, OLD.cargo, OLD.estado, OLD.anonimizado_em)
                          IS NOT DISTINCT FROM
                          (NEW.nome, NEW.email, NEW.telefone, NEW.entidade, NEW.cargo, NEW.estado, NEW.anonimizado_em) THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM public.bmg_contacto_sync_portal(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    IF current_setting('bmg.contactos_estrito', true) = 'on' THEN RAISE; END IF;
    RAISE WARNING 'bmg_contactos: a pessoa do acesso ao portal % ficou por sincronizar (%: %).', NEW.id, SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_contacto_trg_portal_edificio()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  BEGIN
    IF TG_OP = 'DELETE' THEN
      DELETE FROM public.bmg_contacto_ligacoes l
       USING public.bmg_contactos c
       WHERE c.portal_utilizador_id = OLD.utilizador_id AND l.contacto_id = c.id
         AND l.origem_campo = 'portal' AND l.edificio_id = OLD.edificio_id;
    ELSE
      PERFORM public.bmg_contacto_sync_portal(NEW.utilizador_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    IF current_setting('bmg.contactos_estrito', true) = 'on' THEN RAISE; END IF;
    RAISE WARNING 'bmg_contactos: a ligação ao portal ficou por sincronizar (%: %).', SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END;
$function$;

-- os gatilhos ficam ANTES da carga: o bloqueio do CREATE TRIGGER segura as fontes até ao COMMIT (nada escapa à carga)
CREATE TRIGGER trg_bmg_oportunidades_60_contactos
  AFTER INSERT OR UPDATE OF contacto_nome, contacto_funcao, telefone, email, decisor_cargo, deleted_at ON public.bmg_oportunidades
  FOR EACH ROW EXECUTE FUNCTION public.bmg_contacto_trg_lead();
CREATE TRIGGER trg_bmg_edificios_60_contactos
  AFTER INSERT OR UPDATE OF nome, admin_nome, contacto_nome, telefone, deleted_at ON public.bmg_edificios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_contacto_trg_edificio();
CREATE TRIGGER trg_bmg_portal_utilizadores_60_contactos
  AFTER INSERT OR UPDATE OF nome, email, telefone, entidade, cargo, estado, anonimizado_em ON public.bmg_portal_utilizadores
  FOR EACH ROW EXECUTE FUNCTION public.bmg_contacto_trg_portal();
CREATE TRIGGER trg_bmg_portal_edificios_60_contactos
  AFTER INSERT OR DELETE ON public.bmg_portal_edificios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_contacto_trg_portal_edificio();

-- ==============================================================================
-- 5. Carga inicial (idempotente: as sincronizações e o ON CONFLICT podem correr outra vez sem duplicar)
--    Portal → leads → edifícios: a ordem de prioridade do nome no ecrã (portal, lead, edifício) e as chaves fortes antes das fracas.
--    Sem o bloco de exceção dos gatilhos: um erro aqui pára a migração.
-- ==============================================================================
DO $carga$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT u.id FROM public.bmg_portal_utilizadores u ORDER BY u.created_at, u.id LOOP
    PERFORM public.bmg_contacto_sync_portal(r.id);
  END LOOP;
  FOR r IN SELECT o.id FROM public.bmg_oportunidades o WHERE o.deleted_at IS NULL ORDER BY o.created_at, o.id LOOP
    PERFORM public.bmg_contacto_sync_lead(r.id);
  END LOOP;
  FOR r IN SELECT e.id FROM public.bmg_edificios e WHERE e.deleted_at IS NULL ORDER BY e.created_at, e.id LOOP
    PERFORM public.bmg_contacto_sync_edificio(r.id);
  END LOOP;
  -- leads já ganhas: as pessoas da lead passam para o edifício criado (o que bmg_fechar_lead faz daqui em diante)
  INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, edificio_id, papel, influencia, nota, origem_campo, demo)
  SELECT DISTINCT ON (l.contacto_id, o.edificio_id)
         o.organization_id, l.contacto_id, o.edificio_id, l.papel, l.influencia, l.nota, 'lead.ganha', o.demo
    FROM public.bmg_contacto_ligacoes l
    JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id
    JOIN public.bmg_edificios e ON e.id = o.edificio_id AND e.organization_id = o.organization_id AND e.deleted_at IS NULL
   WHERE o.resultado = 'ganha' AND o.deleted_at IS NULL
   ORDER BY l.contacto_id, o.edificio_id, public.bmg_contacto_papel_ordem(l.papel), l.created_at
  ON CONFLICT DO NOTHING;
END;
$carga$;

-- ==============================================================================
-- 6. Leitura única: bmg_ler_pessoas(p_org)
-- ==============================================================================
-- pessoas: [{ id, nome, email, telefone, entidade, cargo, notas, origem, demo, criado_em, papel (o mais forte das ligações visíveis;
--   sem ligações, pelo cargo), ligacoes [{ tipo lead|edificio, id, nome, papel, influencia, nota, origens, numero, etapa, resultado,
--   proxima_acao, proposta_apresentada_em, alerta_d30 | estado, portal_desde, portal_ate }], ultimo_contacto (o mais recente entre
--   os registos, R1/visita/proposta apresentada/follow-ups feitos — só datas passadas — e os pedidos do portal), proxima_acao (da
--   lead em curso), portal { utilizador_id, estado, pode_aprovar, tem_conta, convidado_em, conta_ligada_em, ultimo_acesso_em,
--   revogado_em, pedidos_pendentes } (só com bmg.portal.gerir), registos [20 mais recentes], n_registos, pode_editar }],
-- permissoes { leads, edificios, portal, editar }, total.
CREATE FUNCTION public.bmg_ler_pessoas(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_leads   boolean;
  v_eds     boolean;
  v_portal  boolean;
  v_orgs_l  uuid[] := ARRAY[]::uuid[];
  v_orgs_e  uuid[] := ARRAY[]::uuid[];
  v_orgs    uuid[];
  v_editar  uuid[];
  v_hoje    date := public.bmg_hoje();
  v_pessoas jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  v_leads  := public.bmg_pode('bmg.comercial.ver', p_org);
  v_eds    := public.bmg_pode('bmg.edificios.ver', p_org);
  v_portal := public.bmg_pode('bmg.portal.gerir', p_org);
  IF NOT (v_leads OR v_eds OR v_portal) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para % nesta empresa.', 'ver as pessoas' USING ERRCODE = '42501';
  END IF;
  -- as mesmas empresas que bmg_ler_leads e bmg_ler_carteira leem
  IF v_leads THEN
    v_orgs_l := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                       WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')) AND public.org_modulo_ativo(a, 'bmg_comercial'));
  END IF;
  IF v_eds THEN
    v_orgs_e := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
  END IF;
  v_orgs := ARRAY(SELECT unnest(v_orgs_l) UNION SELECT unnest(v_orgs_e) UNION SELECT p_org WHERE v_portal);
  v_editar := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.comercial.editar') UNION SELECT public.bmg_orgs_com_perm('bmg.edificios.editar'));

  WITH
  eds AS (
    SELECT e.id FROM public.bmg_edificios e
     WHERE e.deleted_at IS NULL
       AND (e.organization_id = ANY (v_orgs_e)
            OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs eo WHERE eo.edificio_id = e.id AND eo.organization_id = ANY (v_orgs_e)
                          AND (eo.ate IS NULL OR eo.ate >= current_date)))
  ),
  pus AS (
    SELECT u.* FROM public.bmg_portal_utilizadores u
     WHERE v_portal AND u.organization_id = p_org AND u.anonimizado_em IS NULL
  ),
  lig AS (
    SELECT l.contacto_id, 'lead'::text AS tipo, l.oportunidade_id AS ref, l.papel, l.influencia, l.nota, l.origem_campo, l.created_at
      FROM public.bmg_contacto_ligacoes l
      JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id AND o.deleted_at IS NULL
     WHERE o.organization_id = ANY (v_orgs_l)
    UNION ALL
    SELECT l.contacto_id, 'edificio'::text, l.edificio_id, l.papel, l.influencia, l.nota, l.origem_campo, l.created_at
      FROM public.bmg_contacto_ligacoes l
     WHERE l.edificio_id IS NOT NULL
       AND (l.edificio_id IN (SELECT eds.id FROM eds)
            OR (l.origem_campo = 'portal'
                AND EXISTS (SELECT 1 FROM public.bmg_contactos c JOIN pus ON pus.id = c.portal_utilizador_id WHERE c.id = l.contacto_id)
                AND EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.id = l.edificio_id AND e.deleted_at IS NULL)))
  ),
  pes AS (
    SELECT c.* FROM public.bmg_contactos c
     WHERE c.deleted_at IS NULL
       AND (c.id IN (SELECT lig.contacto_id FROM lig)
            OR c.portal_utilizador_id IN (SELECT pus.id FROM pus)
            OR (c.organization_id = ANY (v_orgs) AND c.portal_utilizador_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes x WHERE x.contacto_id = c.id)))
  ),
  lg AS (   -- uma ligação por pessoa e alvo: o papel mais forte das várias origens
    SELECT lig.contacto_id, lig.tipo, lig.ref,
           (array_agg(lig.papel ORDER BY public.bmg_contacto_papel_ordem(lig.papel), lig.created_at))[1] AS papel,
           (array_agg(lig.influencia ORDER BY public.bmg_contacto_papel_ordem(lig.papel), lig.created_at)
              FILTER (WHERE lig.influencia IS NOT NULL))[1] AS influencia,
           (array_agg(lig.nota ORDER BY lig.created_at DESC) FILTER (WHERE lig.nota IS NOT NULL))[1] AS nota,
           array_agg(DISTINCT coalesce(lig.origem_campo, 'manual')) AS origens
      FROM lig GROUP BY lig.contacto_id, lig.tipo, lig.ref
  ),
  lj AS (
    SELECT lg.contacto_id, lg.tipo, lg.papel, coalesce(o.nome, e.nome) AS nome_ref,
           jsonb_build_object(
             'tipo', lg.tipo, 'id', lg.ref, 'nome', coalesce(o.nome, e.nome), 'papel', lg.papel, 'influencia', lg.influencia,
             'nota', lg.nota, 'origens', to_jsonb(lg.origens)
           ) || CASE WHEN lg.tipo = 'lead' THEN jsonb_build_object(
             'numero', o.numero, 'etapa', o.etapa, 'resultado', o.resultado, 'proxima_acao', o.proxima_acao,
             'proposta_apresentada_em', CASE WHEN pr.estado = 'apresentada' THEN pr.apresentada_em END,
             'alerta_d30', pr.estado = 'apresentada' AND v_hoje - pr.apresentada_em >= 30 AND o.resultado IS NULL)
           ELSE jsonb_build_object('estado', e.estado, 'portal_desde', pe.desde, 'portal_ate', pe.ate) END AS j
      FROM lg
      LEFT JOIN public.bmg_oportunidades o ON lg.tipo = 'lead' AND o.id = lg.ref
      LEFT JOIN LATERAL (SELECT p.estado, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE lg.tipo = 'lead' AND p.oportunidade_id = lg.ref AND p.estado <> 'substituida' LIMIT 1) pr ON true
      LEFT JOIN public.bmg_edificios e ON lg.tipo = 'edificio' AND e.id = lg.ref
      LEFT JOIN LATERAL (SELECT x.desde, x.ate FROM public.bmg_contactos c
                           JOIN pus ON pus.id = c.portal_utilizador_id
                           JOIN public.bmg_portal_edificios x ON x.utilizador_id = pus.id AND x.edificio_id = lg.ref
                          WHERE lg.tipo = 'edificio' AND c.id = lg.contacto_id LIMIT 1) pe ON true
  ),
  dl AS (   -- datas reais da lead do contacto (só passadas): R1, visita, proposta apresentada, follow-ups feitos
    SELECT lig.contacto_id, max(x.d) AS ultimo,
           min(o.proxima_acao) FILTER (WHERE o.resultado IS NULL) AS proxima_acao
      FROM lig
      JOIN public.bmg_oportunidades o ON o.id = lig.ref
      LEFT JOIN LATERAL (SELECT p.id, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE p.oportunidade_id = o.id AND p.estado <> 'substituida' LIMIT 1) pr ON true
      LEFT JOIN LATERAL (
        SELECT max(z.d) FILTER (WHERE z.d <= v_hoje) AS d FROM (
          SELECT o.r1_em AS d UNION ALL SELECT o.visita_em UNION ALL SELECT pr.apresentada_em
          UNION ALL SELECT f.feito_em FROM public.bmg_op_followups f WHERE f.proposta_id = pr.id) z
      ) x ON true
     WHERE lig.tipo = 'lead' AND lig.origem_campo = 'lead.contacto'
     GROUP BY lig.contacto_id
  ),
  dp AS (   -- pedidos do portal do acesso da pessoa
    SELECT c.id AS contacto_id, max(pd.created_at) AS ultimo, count(*) FILTER (WHERE pd.estado = 'pendente') AS pendentes
      FROM pes c JOIN pus ON pus.id = c.portal_utilizador_id
      JOIN public.bmg_portal_pedidos pd ON pd.utilizador_id = pus.id
     GROUP BY c.id
  ),
  rg AS (   -- registos visíveis: gerais, ou sobre uma lead/edifício que o utilizador vê
    SELECT r.* FROM public.bmg_contacto_registos r
     WHERE r.deleted_at IS NULL AND r.contacto_id IN (SELECT pes.id FROM pes)
       AND ((r.oportunidade_id IS NULL AND r.edificio_id IS NULL)
            OR (r.oportunidade_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_oportunidades o WHERE o.id = r.oportunidade_id
                                                            AND o.deleted_at IS NULL AND o.organization_id = ANY (v_orgs_l)))
            OR (r.edificio_id IS NOT NULL AND r.edificio_id IN (SELECT eds.id FROM eds)))
  ),
  rm AS (
    SELECT rg.contacto_id, max(rg.em) FILTER (WHERE rg.em <= now()) AS ultimo, count(*) AS n FROM rg GROUP BY rg.contacto_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'nome', c.nome, 'email', c.email, 'telefone', c.telefone, 'entidade', c.entidade, 'cargo', c.cargo,
           'notas', c.notas, 'origem', c.origem, 'demo', c.demo, 'criado_em', c.created_at,
           'papel', coalesce((SELECT lj.papel FROM lj WHERE lj.contacto_id = c.id ORDER BY public.bmg_contacto_papel_ordem(lj.papel) LIMIT 1),
                             public.bmg_contacto_papel(c.cargo, NULL)),
           'ligacoes', coalesce((SELECT jsonb_agg(lj.j ORDER BY (lj.tipo = 'edificio'), lj.nome_ref) FROM lj WHERE lj.contacto_id = c.id),
                                '[]'::jsonb),
           'ultimo_contacto', greatest((dl.ultimo::timestamp AT TIME ZONE 'Europe/Lisbon'), dp.ultimo, rm.ultimo),
           'proxima_acao', dl.proxima_acao,
           'portal', CASE WHEN pu.id IS NOT NULL THEN jsonb_build_object(
                       'utilizador_id', pu.id, 'estado', pu.estado, 'pode_aprovar', pu.pode_aprovar, 'tem_conta', pu.auth_user_id IS NOT NULL,
                       'convidado_em', pu.convidado_em, 'conta_ligada_em', pu.conta_ligada_em, 'ultimo_acesso_em', pu.ultimo_acesso_em,
                       'revogado_em', pu.revogado_em, 'pedidos_pendentes', coalesce(dp.pendentes, 0)) END,
           'registos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', z.id, 'canal', z.canal, 'em', z.em, 'resumo', z.resumo,
                                                                     'proximo_passo', z.proximo_passo, 'proximo_em', z.proximo_em,
                                                                     'por_nome', z.por_nome, 'oportunidade_id', z.oportunidade_id,
                                                                     'edificio_id', z.edificio_id) ORDER BY z.em DESC)
                                   FROM (SELECT * FROM rg WHERE rg.contacto_id = c.id ORDER BY rg.em DESC LIMIT 20) z), '[]'::jsonb),
           'n_registos', coalesce(rm.n, 0),
           'pode_editar', c.organization_id = ANY (v_editar)
         ) ORDER BY c.nome_norm, c.id), '[]'::jsonb)
    INTO v_pessoas
    FROM pes c
    LEFT JOIN dl ON dl.contacto_id = c.id
    LEFT JOIN dp ON dp.contacto_id = c.id
    LEFT JOIN rm ON rm.contacto_id = c.id
    LEFT JOIN pus pu ON pu.id = c.portal_utilizador_id;

  RETURN jsonb_build_object(
    'pessoas', v_pessoas,
    'total', jsonb_array_length(v_pessoas),
    'permissoes', jsonb_build_object('leads', v_leads, 'edificios', v_eds, 'portal', v_portal, 'editar', p_org = ANY (v_editar)));
END;
$function$;

-- ==============================================================================
-- 7. bmg_fechar_lead: a definição VIVA (= 20270163600000) + o passo 7 (as pessoas da lead passam para o edifício).
--    Mesma assinatura, SECURITY DEFINER, search_path ''. CREATE OR REPLACE mantém dono e privilégios.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_fechar_lead(p_id uuid, p_resultado text, p_dados jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_data date := coalesce(nullif(p ->> 'data', '')::date, public.bmg_hoje());
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_motivo text; v_fase text; v_conc text;
  v_ed uuid;
  v_esc jsonb;
  v_ss text[];
  v_org uuid;
  v_inicio date := public.bmg_hoje() + 15;
  v_ct uuid;
  v_cts jsonb := '[]'::jsonb;
  v_eq integer := 0;
  v_lev_nivel text;
  r record;
  x jsonb;
  v_esp uuid;
  v_vis integer;
  v_aceite public.bmg_op_publicacoes%ROWTYPE;
  v_nivel text;
  v_prev jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'fechar leads');
  IF p_resultado IS NULL OR p_resultado NOT IN ('ganha', 'perdida', 'reativavel') THEN
    RAISE EXCEPTION 'BMG005: p_resultado inválido (ganha, perdida ou reativavel).' USING ERRCODE = '22023';
  END IF;
  IF o.resultado IN ('ganha', 'perdida') THEN
    RAISE EXCEPTION 'BMG054: A lead já está fechada (%).', o.resultado USING ERRCODE = '23514';
  END IF;
  IF o.resultado = 'reativavel' AND p_resultado = 'reativavel' THEN
    RAISE EXCEPTION 'BMG054: A lead já está reativável.' USING ERRCODE = '23514';
  END IF;
  IF v_data > public.bmg_hoje() THEN RAISE EXCEPTION 'BMG005: a data do fecho não pode ser futura.' USING ERRCODE = '22023'; END IF;

  -- ---------------------------------------------------------------- perdida
  IF p_resultado = 'perdida' THEN
    v_motivo := nullif(btrim(p ->> 'motivo'), '');
    v_fase := coalesce(nullif(p ->> 'fase', ''), o.etapa);
    v_conc := nullif(btrim(p ->> 'concorrente'), '');
    IF v_motivo IS NULL OR lower(regexp_replace(v_motivo, '[^[:alpha:]]', '', 'g')) IN ('preco', 'preço', 'price', 'caro') THEN
      RAISE EXCEPTION 'BMG063: Indique o motivo real da perda (não basta «preço»).' USING ERRCODE = '22023';
    END IF;
    IF v_conc IS NULL THEN RAISE EXCEPTION 'BMG063: Indique o concorrente.' USING ERRCODE = '22023'; END IF;
    IF public.bmg_op_idx(v_fase) IS NULL THEN RAISE EXCEPTION 'BMG005: fase inválida.' USING ERRCODE = '22023'; END IF;
    UPDATE public.bmg_oportunidades SET resultado = 'perdida', classificacao = 'perdida', fechada_em = v_data,
           fecho_motivo = left(v_motivo, 2000), fecho_fase = v_fase, fecho_concorrente = left(v_conc, 200),
           motivo_classificacao = left(v_motivo, 2000), updated_by = auth.uid()
     WHERE id = o.id;
    PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead perdida em «' || v_fase || '»: ' || v_motivo || ' (concorrente: ' || v_conc || ')');
    RETURN jsonb_build_object('ok', true, 'resultado', 'perdida', 'bloqueios', '[]'::jsonb);
  END IF;

  -- ---------------------------------------------------------------- reativável
  IF p_resultado = 'reativavel' THEN
    UPDATE public.bmg_oportunidades SET resultado = 'reativavel', classificacao = 'reativavel', fechada_em = v_data,
           fecho_motivo = nullif(left(btrim(p ->> 'motivo'), 2000), ''),
           motivo_classificacao = coalesce(nullif(left(btrim(p ->> 'motivo'), 2000), ''), motivo_classificacao),
           updated_by = auth.uid()
     WHERE id = o.id;
    INSERT INTO public.bmg_op_reativacoes AS r (oportunidade_id, organization_id, meses, data, demo)
    SELECT o.id, o.organization_id, m, (v_data + make_interval(months => m))::date, o.demo FROM unnest(ARRAY[3, 6, 12]) m
    ON CONFLICT (oportunidade_id, meses) DO UPDATE SET data = EXCLUDED.data, feita_em = NULL, resultado = NULL;
    PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead reativável: reativações aos 3, 6 e 12 meses criadas');
    RETURN jsonb_build_object('ok', true, 'resultado', 'reativavel', 'bloqueios', '[]'::jsonb,
      'reativacoes', (SELECT jsonb_agg(jsonb_build_object('id', id, 'meses', meses, 'data', data) ORDER BY meses)
                        FROM public.bmg_op_reativacoes WHERE oportunidade_id = o.id));
  END IF;

  -- ---------------------------------------------------------------- ganha
  IF o.resultado IS NOT NULL THEN
    RAISE EXCEPTION 'BMG054: Reabra a lead antes de a marcar como ganha.' USING ERRCODE = '23514';
  END IF;
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF o.etapa <> 'fecho' THEN
    b := b || jsonb_build_object('codigo', 'etapa', 'titulo', 'Etapa Fecho', 'separador', 'fecho',
      'texto', 'A jornada avança passo a passo: leve a lead até «Fecho» antes de a marcar como ganha.');
  END IF;
  IF v_pr.estado IS DISTINCT FROM 'apresentada' THEN
    b := b || jsonb_build_object('codigo', 'apresentada', 'titulo', 'Proposta por apresentar', 'separador', 'proposta',
      'texto', 'Só se ganha uma lead com a proposta apresentada na R2.');
  ELSE
    SELECT * INTO v_orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id;
    -- F2d: o pacote do ganho = o indicado, senão o aceite pelo cliente no portal, senão o congelado
    SELECT * INTO v_aceite FROM public.bmg_op_publicacoes pb WHERE pb.proposta_id = v_pr.id AND pb.estado = 'aceite'
     ORDER BY pb.decidida_em DESC LIMIT 1;
    v_nivel := coalesce(nullif(p ->> 'pacote', ''), v_aceite.pacote_aceite, v_orc.pacote_escolhido);
    IF v_nivel NOT IN ('Good', 'Better', 'Best') THEN
      RAISE EXCEPTION 'BMG005: pacote inválido (Good, Better ou Best).' USING ERRCODE = '22023';
    END IF;
    v_esc := (SELECT pk FROM jsonb_array_elements(v_orc.calculo -> 'pacotes') pk WHERE pk ->> 'nivel' = v_nivel);
    IF v_nivel = v_orc.pacote_escolhido THEN
      IF NOT coalesce((v_orc.calculo ->> 'controlo_verde')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
          'texto', 'O pacote escolhido tem de estar verde.');
      END IF;
    ELSIF NOT coalesce((v_esc ->> 'verde')::boolean, false) OR coalesce((v_esc ->> 'preco_mensal')::numeric, 0) <= 0 THEN
      b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
        'texto', 'O pacote ' || v_nivel || ' não está verde no orçamento congelado: só se ganha com um pacote verde.');
    END IF;
  END IF;
  IF nullif(btrim(o.localizacao), '') IS NULL THEN
    b := b || jsonb_build_object('codigo', 'morada', 'titulo', 'Localização', 'separador', 'resumo',
      'texto', 'Preencha a localização (morada): é a morada do edifício que vai ser criado.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.organization_id = o.organization_id AND e.deleted_at IS NULL
              AND lower(btrim(e.nome)) = lower(btrim(o.nome))) THEN
    b := b || jsonb_build_object('codigo', 'nome', 'titulo', 'Nome do edifício', 'separador', 'resumo',
      'texto', 'Já existe um edifício «' || o.nome || '» na carteira: mude o nome da lead antes de a ganhar.');
  END IF;
  IF jsonb_array_length(b) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'resultado', NULL, 'bloqueios', b);
  END IF;

  v_ss := ARRAY(SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s);
  v_prev := CASE WHEN v_nivel = v_orc.pacote_escolhido THEN v_orc.calculo -> 'contratos_previstos'
                 ELSE public.bmg_op_contratos_pacote(v_orc.calculo, v_nivel, o.organization_id) END;
  v_lev_nivel := o.nivel;   -- F2g (20270163600000): o nível do edifício é o da lead (fonte única; a ficha sincroniza)

  -- 1. edifício (dono = a BMGest da lead), «em arranque»
  INSERT INTO public.bmg_edificios (organization_id, nome, morada, zona, lat, lng, tipo, nivel, modelo, estado, concierge,
                                    admin_nome, contacto_nome, telefone, gestor_pessoa_id, notas, pisos, caves, fracoes_por_piso,
                                    estilo, cobertura, demo, created_by, updated_by)
  VALUES (o.organization_id, btrim(o.nome), btrim(o.localizacao), o.zona, o.lat, o.lng, o.nicho, v_lev_nivel,
          o.modelo, 'em_arranque', 'S4' = ANY (v_ss), o.nome,
          btrim(o.contacto_nome || coalesce(' · ' || nullif(btrim(o.contacto_funcao), ''), '')), o.telefone,
          o.responsavel_pessoa_id, 'Criado a partir da lead ganha ' || o.numero || '.',
          o.pisos, o.caves, o.fracoes_por_piso, o.estilo, CASE WHEN o.estilo = 'azulejo' THEN 'telhado' ELSE 'plana' END,
          o.demo, auth.uid(), auth.uid())
  RETURNING id INTO v_ed;
  INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
  VALUES (v_ed, o.organization_id, o.organization_id, 'gestor', auth.uid(), o.demo);
  -- 2. empresas que prestam S2/S3/S4 (BM24, BMClean, BMConcierge), ligadas com o papel = tipo de negócio da empresa
  FOREACH x IN ARRAY ARRAY[jsonb_build_object('c', 'S2'), jsonb_build_object('c', 'S3'), jsonb_build_object('c', 'S4')] LOOP
    IF (x ->> 'c') = ANY (v_ss) THEN
      v_org := public.bmg_op_org_servico(o.organization_id, x ->> 'c');
      IF v_org IS NULL OR NOT public.org_modulo_ativo(v_org, 'bmg_edificios') THEN
        RAISE EXCEPTION 'BMG064: Não há empresa ativa para o serviço % (BM24/BMClean/BMConcierge).', x ->> 'c' USING ERRCODE = '23514';
      END IF;
      IF v_org <> o.organization_id THEN
        INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
        VALUES (v_ed, o.organization_id, v_org,
                (SELECT op.tipo_negocio FROM public.org_perfil op WHERE op.organization_id = v_org), auth.uid(), o.demo)
        ON CONFLICT (edificio_id, organization_id) DO NOTHING;
      END IF;
    END IF;
  END LOOP;
  -- 3. espaços base
  PERFORM public.bmg_garantir_espacos(v_ed);
  -- 4. equipamentos do levantamento (com S2 no pacote): um por sistema que existe
  IF 'S2' = ANY (v_ss) THEN
    v_org := public.bmg_op_org_servico(o.organization_id, 'S2');
    FOR r IN SELECT l.linha_chave AS sistema, l.rotulo, l.meta ->> 'equipamento_tipo' AS equipamento_tipo,
                    l.meta ->> 'espaco_tipo' AS espaco_tipo,
                    (l.valores ->> 'sistemas.unidades')::numeric::integer AS unidades,
                    (l.valores ->> 'sistemas.visitas_ano')::numeric::integer AS visitas_ano,
                    l.valores ->> 'sistemas.executa' AS executa,
                    (l.valores ->> 'sistemas.euro_visita')::numeric AS euro_visita
               FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') l
              WHERE (l.valores ->> 'sistemas.existe')::boolean IS TRUE ORDER BY l.ordem LOOP
      v_vis := greatest(1, coalesce(r.visitas_ano, 1));
      SELECT id INTO v_esp FROM public.bmg_espacos WHERE edificio_id = v_ed AND tipo = r.espaco_tipo ORDER BY nivel DESC LIMIT 1;
      INSERT INTO public.bmg_equipamentos (organization_id, edificio_id, espaco_id, nome, tipo, proxima_revisao, estado, visitas_ano,
                                           subcontratado, custo_visita, notas, demo, created_by, updated_by)
      VALUES (v_org, v_ed, CASE WHEN r.espaco_tipo IS NULL THEN NULL ELSE v_esp END,
              left(r.rotulo || CASE WHEN coalesce(r.unidades, 0) > 1 THEN ' (' || r.unidades || ')' ELSE '' END, 150),
              r.equipamento_tipo, v_inicio + round(365.0 / v_vis)::integer, 'operacional', least(v_vis, 365),
              r.executa = 'subcontrato', CASE WHEN r.executa = 'subcontrato' THEN r.euro_visita END,
              'Do levantamento (' || o.numero || ') · executa ' || CASE WHEN r.executa = 'subcontrato' THEN 'subcontrato' ELSE 'BM24' END
                || ' · ' || v_vis || ' visitas por ano', o.demo, auth.uid(), auth.uid());
      v_eq := v_eq + 1;
      v_esp := NULL;
    END LOOP;
  END IF;
  -- 5. um contrato por serviço do pacote, pelo gancho da F3 (ativo, início a +15 dias, 12 meses, renovação automática)
  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(v_prev, '[]'::jsonb)) LOOP
    v_ct := public.bmg_contrato_criar(jsonb_build_object(
              'edificio_id', v_ed, 'organization_id', x ->> 'organization_id', 'servico_codigo', x ->> 'servico_codigo',
              'valor_mensal_inicial', (x ->> 'valor_mensal')::numeric, 'inicio', v_inicio, 'duracao_meses', 12,
              'renovacao_automatica', true, 'aviso_denuncia_dias', 60, 'estado', 'ativo',
              'sla_urgente_h', (x ->> 'sla_urgente_h')::integer, 'sla_normal_h', (x ->> 'sla_normal_h')::integer,
              'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.5,
              'notas', 'Pacote ' || v_nivel || ' da proposta da lead ' || o.numero
                       || CASE WHEN o.demo THEN ' [DEMO]' ELSE '' END || '.'),
            'lead_ganha', o.id);
    v_cts := v_cts || jsonb_build_object('id', v_ct, 'servico_codigo', x ->> 'servico_codigo', 'valor_mensal', x -> 'valor_mensal',
                                         'numero', (SELECT numero FROM public.bmg_contratos WHERE id = v_ct));
  END LOOP;
  -- 6. a lead
  UPDATE public.bmg_oportunidades SET resultado = 'ganha', fechada_em = v_data, edificio_id = v_ed,
         arranque_em = public.bmg_hoje() + 7, avaliacao_em = public.bmg_hoje() + 90,
         fecho_motivo = nullif(left(btrim(p ->> 'motivo'), 2000), ''), updated_by = auth.uid()
   WHERE id = o.id;
  -- 7. (20270169000000) as pessoas da lead passam para o edifício: a mesma pessoa (logo com o email), o papel mais forte que tinha
  --    na lead. Nunca impede o ganho: um erro aqui fica em WARNING.
  BEGIN
    INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, edificio_id, papel, influencia, nota, origem_campo, demo,
                                              created_by, updated_by)
    SELECT DISTINCT ON (l.contacto_id) o.organization_id, l.contacto_id, v_ed, l.papel, l.influencia, l.nota, 'lead.ganha', o.demo,
           auth.uid(), auth.uid()
      FROM public.bmg_contacto_ligacoes l
     WHERE l.oportunidade_id = o.id
     ORDER BY l.contacto_id, public.bmg_contacto_papel_ordem(l.papel), l.created_at
    ON CONFLICT DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    IF current_setting('bmg.contactos_estrito', true) = 'on' THEN RAISE; END IF;
    RAISE WARNING 'bmg_contactos: as pessoas da lead % ficaram por passar para o edifício (%: %).', o.id, SQLSTATE, SQLERRM;
  END;
  PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead ganha (pacote ' || v_nivel
    || CASE WHEN v_aceite.id IS NULL THEN ''
            WHEN v_aceite.pacote_aceite = v_nivel THEN ', aceite pelo cliente no portal a ' || to_char(v_aceite.decidida_em AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY')
            ELSE '; no portal o cliente aceitou o ' || v_aceite.pacote_aceite END
    || '): edifício, ' || jsonb_array_length(v_cts) || ' contratos'
    || CASE WHEN v_eq > 0 THEN ', ' || v_eq || ' equipamentos' ELSE '' END
    || ', reunião de arranque a ' || to_char(public.bmg_hoje() + 7, 'DD/MM/YYYY') || ' e avaliação aos 3 meses criados');
  RETURN jsonb_build_object('ok', true, 'resultado', 'ganha', 'bloqueios', '[]'::jsonb, 'edificio_id', v_ed,
                            'contratos', v_cts, 'equipamentos', v_eq, 'pacote', v_nivel,
                            'pacote_aceite_portal', v_aceite.pacote_aceite,
                            'arranque_em', public.bmg_hoje() + 7, 'avaliacao_em', public.bmg_hoje() + 90);
END;
$function$;

-- ==============================================================================
-- 8. Privilégios das funções
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND (p.proname LIKE 'bmg\_contacto\_%' OR p.proname = 'bmg_ler_pessoas') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname = 'bmg_ler_pessoas' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 9. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bmg_contactos', 'bmg_contacto_ligacoes', 'bmg_contacto_registos'] LOOP
    IF has_table_privilege('anon', 'public.' || t, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'V1: privilégios de tabela a mais em %.', t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V2: há tabelas bmg_* sem RLS.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_contacto_resolver(uuid, text, text, text, text, uuid[], text, text, boolean, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_contacto_sync_lead(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_pessoas(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_pessoas(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_fechar_lead(uuid, text, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_fechar_lead(uuid, text, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: privilégios de função errados.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure
                  AND prosecdef AND prosrc LIKE '%lead.ganha%') THEN
    RAISE EXCEPTION 'V4: bmg_fechar_lead sem o passo das pessoas.';
  END IF;
  -- a carga respeitou as regras: nenhum nome = nome de um edifício da empresa, nenhuma pessoa sem nome
  IF EXISTS (SELECT 1 FROM public.bmg_contactos c JOIN public.bmg_contacto_ligacoes l ON l.contacto_id = c.id
               JOIN public.bmg_edificios e ON e.id = l.edificio_id AND l.origem_campo IN ('edificio.admin', 'edificio.contacto')
              WHERE c.nome_norm = public.bmg_contacto_norm(e.nome)) THEN
    RAISE EXCEPTION 'V5: entrou como pessoa o nome do próprio edifício.';
  END IF;
END;
$verificar$;

COMMIT;
