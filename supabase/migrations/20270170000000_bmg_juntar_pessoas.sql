-- ==============================================================================
-- 20270170000000 — BMG-Services, CRM → Pessoas, fase 2: sugerir pessoas duplicadas e juntá-las
-- ==============================================================================
-- Parte das fatias A (20270169000000: tabelas, bmg_contacto_resolver, gatilhos) e B (20270169100000: bmg_contacto_exigir).
--
-- RPC novas (SECURITY DEFINER, search_path '', devolvem jsonb, EXECUTE só a authenticated/service_role):
--  · bmg_ler_duplicados(p_org)  { total, pares: [{ a, b, motivos [telefone|nome_igual|nome_parecido], forca forte|provavel, pode_juntar,
--                               impedimento null|portal|permissao }] } — fortes primeiro, no máximo 200 pares (total = todos). Só ids:
--                               o ecrã cruza-os com bmg_ler_pessoas, por isso só entram pessoas que essa leitura mostra ao utilizador.
--  · bmg_juntar_pessoas(p_dados)  { fica_id, sai_id, campos? { nome, email, telefone, entidade, cargo: fica|sai, notas: fica|sai|ambas } }
--                               → { ok, id, juntada_id, ligacoes, registos, portal_movido }.
--  · bmg_marcar_pessoas_distintas(p_a, p_b) → { ok }: o par deixa de ser sugerido (idempotente, ordem indiferente).
-- Tabelas novas (RLS ligada, sem políticas nem privilégios para clientes: só as funções as leem e escrevem):
--  · bmg_contacto_alias      os valores que as duas pessoas tinham antes da junção e que não ficaram como atuais.
--  · bmg_contacto_distintos  os pares «não são a mesma pessoa» (a_id < b_id).
-- Coluna nova: bmg_contactos.juntada_em_id (anulável) — a pessoa em que esta, arquivada, foi junta.
-- Auxiliar interna (sem EXECUTE para clientes): bmg_contacto_juntar_exige.
-- CREATE OR REPLACE a partir das definições VIVAS (iguais a 20270169000000):
--  · bmg_contacto_resolver (md5 do prosrc 1178a2e90f059160e3af1b77fb00975e) + os passos 1b/2b/3b (aliases) e «um valor posto de lado
--    não volta a entrar». Sem aliases aplicáveis o resultado é o de antes.
--  · bmg_contacto_limpar_orfao (md5 3c4c87ef7d1f579df2c056e8ef7f90a3) + nunca apaga o rasto de uma junção.
--
-- Porque é que a sincronização não volta a criar o duplicado: a lead/edifício/portal continua com os dados antigos; ao mudar, o
-- resolver procura-os primeiro nas pessoas vivas e depois nos aliases (email → alias de email → telefone → alias de telefone → nome +
-- entidade/edifício → alias de nome com a mesma condição) e chega à pessoa que ficou.
--
-- Permissões (sem chaves novas; nada enfraquecido):
--  · juntar e marcar distintas: bmg_contacto_exigir na empresa (bmg.comercial.editar OU bmg.edificios.editar);
--  · juntar, pelo que MUDA de pessoa (as ligações e o acesso da que sai — bmg_contacto_juntar_exige): ligações a leads →
--    bmg.comercial.editar e módulo comercial; a edifícios → bmg.edificios.editar; o acesso ao portal → bmg.portal.gerir;
--  · bmg_ler_duplicados: ver as pessoas (BMG002 sem nenhuma das três de bmg_ler_pessoas); quem vê mas não edita recebe a lista vazia.
--    pode_juntar = as exigências dos DOIS sentidos (o ecrã ainda não sabe qual fica).
--
-- Decisões:
--  · Origem: quem fica passa a origem 'manual'. É o que o resolver usa para decidir se a fonte é «dona» (reescreve nome/email/
--    telefone/cargo) e o que bmg_contacto_limpar_orfao usa para apagar órfãs; no resto (bmg_ler_pessoas) só se mostra. Logo a fonte
--    já não desfaz os valores escolhidos nem apaga a pessoa; em contrapartida, uma correção feita na lead/edifício/portal deixa de
--    passar para ela: só preenche campos vazios, como em qualquer pessoa criada à mão.
--  · Escolha explícita de um valor vazio: respeita-se. O valor posto de lado fica como alias e o resolver não o volta a pôr no campo
--    (por isso há também aliases de entidade e cargo, que não servem para procurar pessoas).
--  · Sem escolha: o valor de quem fica, ou o da que sai se o de quem fica estiver vazio; notas juntas com uma linha em branco.
--  · Portal: dois acessos em vigor (estado <> revogado e não anonimizados) → BMG178. Um em vigor ganha a um revogado; entre dois
--    revogados fica o de quem fica. A que sai mantém o portal_utilizador_id na linha arquivada (rasto; o índice único é só das vivas).
--  · Ligações: mudam todas. Se quem fica já tem a do mesmo alvo e origem, fica essa com o papel e a influência mais fortes e as duas
--    notas (mais de 1000 caracteres juntas → BMG005, para não se perder nada). «ligacoes» conta todas as da que sai, incluindo estas.
--  · A que sai fica arquivada com todos os dados; não há desfazer. demo só se as duas o forem.
--  · Pares «distintas» da que sai passam para quem fica; juntar duas marcadas como distintas é permitido e apaga essa marca.
--  · Nome parecido só conta com entidade ou ligação partilhada; por isso telefone igual + nome parecido sem nada partilhado dá só o
--    motivo «telefone» (provável).
--  · bmg_apagar_pessoa e bmg_fechar_lead não mudam: a primeira trata quem ficou como qualquer pessoa (os aliases de uma pessoa apagada
--    não contam); a segunda copia as ligações da lead, que já são de quem ficou.
--
-- Código novo: BMG178 as duas pessoas têm acesso ao portal em vigor.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, depois de 20270169400000.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.bmg_contactos') IS NULL OR to_regclass('public.bmg_contacto_ligacoes') IS NULL
     OR to_regclass('public.bmg_contacto_registos') IS NULL OR to_regclass('public.bmg_portal_utilizadores') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas da fatia A (20270169000000) / Fase 5 (portal).';
  END IF;
  IF to_regprocedure('extensions.similarity(text, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a extensão pg_trgm no esquema extensions.';
  END IF;
  IF to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL OR to_regprocedure('public.bmg_pode(text, uuid)') IS NULL
     OR to_regprocedure('public.bmg_orgs_com_perm(text)') IS NULL OR to_regprocedure('public.bmg_orgs_ambito(uuid)') IS NULL
     OR to_regprocedure('public.bmg_trg_org_modulo()') IS NULL OR to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NULL
     OR to_regprocedure('public.bmg_traduzir_erro(text, text, text)') IS NULL
     OR to_regprocedure('public.bmg_contacto_papel_ordem(text)') IS NULL OR to_regprocedure('public.bmg_ler_pessoas(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam auxiliares bmg_*.';
  END IF;
  IF to_regclass('public.bmg_contacto_alias') IS NOT NULL OR to_regclass('public.bmg_contacto_distintos') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.bmg_contactos'::regclass AND attname = 'juntada_em_id' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'G2: já existem tabelas ou colunas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public'
                AND p.proname IN ('bmg_ler_duplicados', 'bmg_juntar_pessoas', 'bmg_marcar_pessoas_distintas',
                                  'bmg_contacto_juntar_exige')) THEN
    RAISE EXCEPTION 'G2: já existem funções desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE prosrc ~ 'BMG178') THEN
    RAISE EXCEPTION 'G2: o código BMG178 já é usado por outra função.';
  END IF;
  -- as duas que se substituem e as que dependem delas têm de ser as definições vivas de 23/12/2026
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_contacto_resolver(uuid, text, text, text, text, uuid[], text, text, boolean, uuid)', '1178a2e90f059160e3af1b77fb00975e'),
      ('public.bmg_contacto_limpar_orfao(uuid)',  '3c4c87ef7d1f579df2c056e8ef7f90a3'),
      ('public.bmg_contacto_ligar_campo(uuid, uuid, uuid, uuid, text, text, boolean)', '17e75f162d892fa38d61b30604f9b085'),
      ('public.bmg_contacto_sync_lead(uuid)',     'be14a3330fbc9fc0e8c5f92496a99e4d'),
      ('public.bmg_contacto_sync_edificio(uuid)', 'd7bd52bc1414a6a350b509cf90547740'),
      ('public.bmg_contacto_sync_portal(uuid)',   '4d159f4cd09d5de1387173113ec3b3e2'),
      ('public.bmg_apagar_pessoa(uuid)',          'ec6849183ba1786e95d73b0ac50cc6a5')) v(f, h)
  LOOP
    IF to_regprocedure(r.f) IS NULL THEN
      RAISE EXCEPTION 'G1: falta %.', r.f;
    END IF;
    IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure(r.f)) IS DISTINCT FROM r.h THEN
      RAISE EXCEPTION 'G3: % mudou desde 23/12/2026: rever esta migração a partir da definição viva.', r.f;
    END IF;
  END LOOP;
END;
$guardas$;

-- ==============================================================================
-- 1. Coluna e tabelas
-- ==============================================================================
ALTER TABLE public.bmg_contactos
  ADD COLUMN juntada_em_id uuid NULL,
  ADD CONSTRAINT bmg_contactos_juntada_fkey FOREIGN KEY (juntada_em_id, organization_id)
    REFERENCES public.bmg_contactos(id, organization_id) ON DELETE SET NULL (juntada_em_id),
  ADD CONSTRAINT bmg_contactos_juntada_arquivada CHECK (juntada_em_id IS NULL OR (deleted_at IS NOT NULL AND juntada_em_id <> id));
CREATE INDEX bmg_contactos_juntada_fk_idx ON public.bmg_contactos (juntada_em_id, organization_id) WHERE juntada_em_id IS NOT NULL;
COMMENT ON COLUMN public.bmg_contactos.juntada_em_id IS
  'A pessoa em que esta (arquivada) foi junta por bmg_juntar_pessoas. Os dados desta linha ficam como estavam (rasto).';

CREATE TABLE public.bmg_contacto_alias (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  contacto_id      uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('email', 'telefone', 'nome', 'entidade', 'cargo')),
  valor            text NOT NULL CHECK (length(valor) BETWEEN 1 AND 254),
  -- só nos nomes: a entidade normalizada que a pessoa tinha com esse nome ('' = nenhuma)
  entidade_norm    text NOT NULL DEFAULT '' CHECK (length(entidade_norm) <= 200 AND (tipo = 'nome' OR entidade_norm = '')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_contacto_alias_contacto_fkey FOREIGN KEY (contacto_id, organization_id)
    REFERENCES public.bmg_contactos(id, organization_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX bmg_contacto_alias_uq ON public.bmg_contacto_alias (contacto_id, tipo, valor, entidade_norm);
CREATE INDEX bmg_contacto_alias_procura_idx ON public.bmg_contacto_alias (organization_id, tipo, valor);
CREATE INDEX bmg_contacto_alias_contacto_fk_idx ON public.bmg_contacto_alias (contacto_id, organization_id);
COMMENT ON TABLE public.bmg_contacto_alias IS
  'BMG CRM → Pessoas: valores normalizados que uma pessoa tinha antes de uma junção (bmg_juntar_pessoas). Email, telefone e nome levam a sincronização à pessoa que ficou; entidade e cargo só impedem que um valor posto de lado volte. Só as funções bmg_* leem e escrevem.';

CREATE TABLE public.bmg_contacto_distintos (
  a_id             uuid NOT NULL,
  b_id             uuid NOT NULL,
  organization_id  uuid NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_contacto_distintos_pkey PRIMARY KEY (a_id, b_id),
  CONSTRAINT bmg_contacto_distintos_ordem CHECK (a_id < b_id),
  CONSTRAINT bmg_contacto_distintos_a_fkey FOREIGN KEY (a_id, organization_id)
    REFERENCES public.bmg_contactos(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_contacto_distintos_b_fkey FOREIGN KEY (b_id, organization_id)
    REFERENCES public.bmg_contactos(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_contacto_distintos_a_fk_idx ON public.bmg_contacto_distintos (a_id, organization_id);
CREATE INDEX bmg_contacto_distintos_b_fk_idx ON public.bmg_contacto_distintos (b_id, organization_id);
COMMENT ON TABLE public.bmg_contacto_distintos IS
  'BMG CRM → Pessoas: pares marcados «não são a mesma pessoa» (a_id < b_id); bmg_ler_duplicados não os sugere. Só as funções bmg_* leem e escrevem.';

CREATE TRIGGER trg_bmg_contacto_alias_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contacto_alias
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_contacto_distintos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contacto_distintos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

-- dados pessoais antigos: nenhuma leitura direta (RLS ligada sem políticas e sem privilégios)
ALTER TABLE public.bmg_contacto_alias     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_contacto_distintos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_contacto_alias, public.bmg_contacto_distintos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_contacto_alias, public.bmg_contacto_distintos TO service_role;

-- ==============================================================================
-- 2. bmg_contacto_resolver: a definição VIVA (= 20270169000000) + os passos 1b, 2b e 3b (aliases) e os valores postos de lado.
--    Mesma assinatura, SECURITY DEFINER, search_path ''. CREATE OR REPLACE mantém dono e privilégios.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_contacto_resolver(p_org uuid, p_nome text, p_email text, p_telefone text, p_entidade text,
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
  -- 1b. (20270170000000) o email antigo de uma pessoa juntada (bmg_contacto_alias), sempre para uma pessoa viva
  IF c.id IS NULL AND v_email IS NOT NULL THEN
    SELECT x.* INTO c FROM public.bmg_contacto_alias a
      JOIN public.bmg_contactos x ON x.id = a.contacto_id AND x.organization_id = a.organization_id AND x.deleted_at IS NULL
     WHERE a.organization_id = p_org AND a.tipo = 'email' AND a.valor = v_email
     ORDER BY (x.id = p_atual) DESC NULLS LAST, a.created_at DESC, x.id LIMIT 1;
  END IF;
  -- 2. telefone (junta sempre, como no ecrã; a pessoa do próprio campo primeiro)
  IF c.id IS NULL AND v_tn IS NOT NULL THEN
    SELECT * INTO c FROM public.bmg_contactos x
     WHERE x.organization_id = p_org AND x.telefone_norm = v_tn AND x.deleted_at IS NULL
     ORDER BY (x.id = p_atual) DESC NULLS LAST, x.created_at, x.id LIMIT 1;
  END IF;
  -- 2b. (20270170000000) o telefone antigo de uma pessoa juntada
  IF c.id IS NULL AND v_tn IS NOT NULL THEN
    SELECT x.* INTO c FROM public.bmg_contacto_alias a
      JOIN public.bmg_contactos x ON x.id = a.contacto_id AND x.organization_id = a.organization_id AND x.deleted_at IS NULL
     WHERE a.organization_id = p_org AND a.tipo = 'telefone' AND a.valor = v_tn
     ORDER BY (x.id = p_atual) DESC NULLS LAST, a.created_at DESC, x.id LIMIT 1;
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

  -- 3b. (20270170000000) o nome antigo de uma pessoa juntada, com a mesma condição do passo 3 (a entidade é a atual ou a que tinha com
  --     esse nome)
  IF c.id IS NULL THEN
    SELECT x.* INTO c FROM public.bmg_contacto_alias a
      JOIN public.bmg_contactos x ON x.id = a.contacto_id AND x.organization_id = a.organization_id AND x.deleted_at IS NULL
     WHERE a.organization_id = p_org AND a.tipo = 'nome' AND a.valor = v_nn
       AND (NOT v_forte OR (x.email IS NULL AND length(x.telefone_norm) < 6))
       AND (a.entidade_norm = v_en OR x.entidade_norm = v_en
            OR EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l
                         LEFT JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id
                         LEFT JOIN public.bmg_edificios e ON e.id = l.edificio_id
                        WHERE l.contacto_id = x.id
                          AND (l.edificio_id = ANY (coalesce(p_edificios, ARRAY[]::uuid[]))
                               OR (v_en <> '' AND (public.bmg_contacto_norm(o.nome) = v_en OR public.bmg_contacto_norm(e.nome) = v_en)))))
     ORDER BY (x.id = p_atual) DESC NULLS LAST, a.created_at DESC, x.id LIMIT 1;
  END IF;

  IF c.id IS NULL THEN
    INSERT INTO public.bmg_contactos AS k (organization_id, nome, email, telefone, entidade, cargo, origem, demo, created_by, updated_by)
    VALUES (p_org, v_nome, v_email, v_tel, v_ent, v_cargo, p_origem, coalesce(p_demo, false), auth.uid(), auth.uid())
    ON CONFLICT (organization_id, email) WHERE email IS NOT NULL AND deleted_at IS NULL
    DO UPDATE SET updated_at = k.updated_at
    RETURNING k.id INTO c.id;
    RETURN c.id;
  END IF;

  -- (20270170000000) um valor posto de lado ao juntar não volta a entrar num campo que ficou vazio por escolha
  IF EXISTS (SELECT 1 FROM public.bmg_contacto_alias a WHERE a.contacto_id = c.id) THEN
    IF EXISTS (SELECT 1 FROM public.bmg_contacto_alias a WHERE a.contacto_id = c.id AND a.tipo = 'email' AND a.valor = v_email) THEN
      v_email := NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM public.bmg_contacto_alias a WHERE a.contacto_id = c.id AND a.tipo = 'telefone'
                  AND a.valor = public.bmg_contacto_norm_tel(v_tel)) THEN
      v_tel := NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM public.bmg_contacto_alias a WHERE a.contacto_id = c.id AND a.tipo = 'entidade' AND a.valor = v_en) THEN
      v_ent := NULL;
    END IF;
    IF EXISTS (SELECT 1 FROM public.bmg_contacto_alias a WHERE a.contacto_id = c.id AND a.tipo = 'cargo'
                  AND a.valor = public.bmg_contacto_norm(v_cargo)) THEN
      v_cargo := NULL;
    END IF;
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

-- ==============================================================================
-- 3. bmg_contacto_limpar_orfao: a definição VIVA (= 20270169000000) + o rasto das junções fica.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_contacto_limpar_orfao(p_id uuid)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  DELETE FROM public.bmg_contactos c
   WHERE c.id = p_id AND c.origem IN ('lead', 'edificio', 'portal') AND c.portal_utilizador_id IS NULL AND c.notas IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.contacto_id = c.id)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_registos r WHERE r.contacto_id = c.id)
     -- (20270170000000) o rasto de uma junção (a arquivada e a que ficou com ela) nunca se apaga
     AND c.juntada_em_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_contactos j WHERE j.juntada_em_id = c.id)
$function$;

-- ==============================================================================
-- 4. Auxiliar interna
-- ==============================================================================
-- O que é preciso para juntar p_sai em p_fica, pelo que muda de pessoa: as permissões, e 'dois_acessos' se as duas têm acesso ao
-- portal em vigor. Não verifica nada: bmg_juntar_pessoas exige cada uma, bmg_ler_duplicados soma os dois sentidos.
CREATE FUNCTION public.bmg_contacto_juntar_exige(p_fica uuid, p_sai uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH ac AS (   -- 0 sem acesso, 1 revogado ou anonimizado, 2 em vigor
    SELECT c.id, CASE WHEN u.id IS NULL THEN 0 WHEN u.estado <> 'revogado' AND u.anonimizado_em IS NULL THEN 2 ELSE 1 END AS n
      FROM public.bmg_contactos c LEFT JOIN public.bmg_portal_utilizadores u ON u.id = c.portal_utilizador_id
     WHERE c.id IN (p_fica, p_sai)
  )
  SELECT array_remove(ARRAY[
           CASE WHEN EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.contacto_id = p_sai AND l.oportunidade_id IS NOT NULL)
                THEN 'bmg.comercial.editar' END,
           CASE WHEN EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.contacto_id = p_sai AND l.edificio_id IS NOT NULL)
                THEN 'bmg.edificios.editar' END,
           CASE WHEN f.n = 2 AND s.n = 2 THEN 'dois_acessos' WHEN s.n > f.n THEN 'bmg.portal.gerir' END], NULL)
    FROM ac f, ac s WHERE f.id = p_fica AND s.id = p_sai
$function$;

-- ==============================================================================
-- 5. bmg_ler_duplicados(p_org)
-- ==============================================================================
-- Motivos: telefone (o mesmo, ≥ 6 dígitos); nome_igual (≥ 2 palavras); nome_parecido (só com a mesma entidade ou uma ligação à mesma
-- lead/edifício que o utilizador vê): trigramas ≥ 0,6, ou as palavras de um todas no outro com o primeiro e o último nome iguais. Forte = telefone + nome, ou nome igual + entidade/ligação partilhada; o resto é provável.
-- enable_nestloop desligado só dentro desta função: o planeador não sabe quantas pessoas saem de «pes» (estima 1) e, com milhares de
-- pessoas, escolhia ciclos aninhados sobre a lista toda (passava o limite de tempo).
CREATE FUNCTION public.bmg_ler_duplicados(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET enable_nestloop = off
AS $function$
DECLARE
  v_leads   boolean;
  v_eds     boolean;
  v_portal  boolean;
  v_ambito  uuid[];
  v_orgs_l  uuid[] := ARRAY[]::uuid[];
  v_orgs_e  uuid[] := ARRAY[]::uuid[];
  v_orgs    uuid[];
  v_editar  uuid[];
  v_ed_l    uuid[];
  v_ed_e    uuid[];
  v_ed_p    uuid[];
  v_res     jsonb;
BEGIN
  -- as mesmas recusas e a mesma visibilidade de bmg_ler_pessoas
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
  v_ambito := ARRAY(SELECT public.bmg_orgs_ambito(p_org));
  IF v_leads THEN
    v_orgs_l := ARRAY(SELECT a FROM unnest(v_ambito) a
                       WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')) AND public.org_modulo_ativo(a, 'bmg_comercial'));
  END IF;
  IF v_eds THEN
    v_orgs_e := ARRAY(SELECT a FROM unnest(v_ambito) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
  END IF;
  v_orgs := ARRAY(SELECT unnest(v_orgs_l) UNION SELECT unnest(v_orgs_e) UNION SELECT p_org WHERE v_portal);
  -- onde pode editar pessoas (bmg_contacto_exigir) e o que bmg_juntar_pessoas pode exigir
  v_editar := ARRAY(SELECT a FROM unnest(v_ambito) a
                     WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.editar') UNION SELECT public.bmg_orgs_com_perm('bmg.edificios.editar'))
                       AND public.org_modulo_ativo(a, 'bmg_edificios'));
  IF cardinality(v_editar) = 0 THEN
    RETURN jsonb_build_object('total', 0, 'pares', '[]'::jsonb);
  END IF;
  v_ed_l := ARRAY(SELECT a FROM public.bmg_orgs_com_perm('bmg.comercial.editar') a WHERE public.org_modulo_ativo(a, 'bmg_comercial'));
  v_ed_e := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.edificios.editar'));
  v_ed_p := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.portal.gerir'));

  WITH
  eds AS (
    SELECT e.id FROM public.bmg_edificios e
     WHERE e.deleted_at IS NULL
       AND (e.organization_id = ANY (v_orgs_e)
            OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs eo WHERE eo.edificio_id = e.id AND eo.organization_id = ANY (v_orgs_e)
                          AND (eo.ate IS NULL OR eo.ate >= current_date)))
  ),
  pus AS (
    SELECT u.id FROM public.bmg_portal_utilizadores u
     WHERE v_portal AND u.organization_id = p_org AND u.anonimizado_em IS NULL
  ),
  lig AS MATERIALIZED (
    SELECT DISTINCT z.contacto_id, z.ref FROM (
      SELECT l.contacto_id, l.oportunidade_id AS ref
        FROM public.bmg_contacto_ligacoes l
        JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id AND o.deleted_at IS NULL
       WHERE o.organization_id = ANY (v_orgs_l)
      UNION ALL
      SELECT l.contacto_id, l.edificio_id
        FROM public.bmg_contacto_ligacoes l
       WHERE l.edificio_id IS NOT NULL
         AND (l.edificio_id IN (SELECT eds.id FROM eds)
              OR (l.origem_campo = 'portal'
                  AND EXISTS (SELECT 1 FROM public.bmg_contactos c JOIN pus ON pus.id = c.portal_utilizador_id WHERE c.id = l.contacto_id)
                  AND EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.id = l.edificio_id AND e.deleted_at IS NULL)))) z
  ),
  pes AS MATERIALIZED (
    SELECT c.id, c.organization_id AS org, c.nome_norm AS nn, c.nome_norm LIKE '% %' AS completo, nullif(c.entidade_norm, '') AS en,
           string_to_array(c.nome_norm, ' ') AS ps, split_part(c.nome_norm, ' ', 1) AS pn, split_part(c.nome_norm, ' ', -1) AS un,
           CASE WHEN length(c.telefone_norm) >= 6 THEN c.telefone_norm END AS tel
      FROM public.bmg_contactos c
     WHERE c.deleted_at IS NULL AND c.organization_id = ANY (v_editar)
       AND (c.id IN (SELECT lig.contacto_id FROM lig)
            OR c.portal_utilizador_id IN (SELECT pus.id FROM pus)
            OR (c.organization_id = ANY (v_orgs) AND c.portal_utilizador_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes x WHERE x.contacto_id = c.id)))
  ),
  partilha AS (   -- pares com a mesma entidade ou ligados ao mesmo alvo
    SELECT a.id AS a, b.id AS b FROM pes a JOIN pes b ON b.org = a.org AND b.en = a.en AND a.id < b.id
    UNION ALL
    SELECT la.contacto_id, lb.contacto_id FROM lig la JOIN lig lb ON lb.ref = la.ref AND la.contacto_id < lb.contacto_id
  ),
  cand AS (   -- junto = partilham algo E o nome é igual ou parecido (partilhar só, com nomes diferentes, não conta)
    SELECT a.id AS a, b.id AS b, true AS tel, false AS junto FROM pes a JOIN pes b ON b.org = a.org AND b.tel = a.tel AND a.id < b.id
    UNION ALL
    SELECT a.id, b.id, false, false FROM pes a JOIN pes b ON b.org = a.org AND b.nn = a.nn AND a.id < b.id WHERE a.completo
    UNION ALL
    SELECT a.id, b.id, false, true FROM partilha p JOIN pes a ON a.id = p.a JOIN pes b ON b.id = p.b AND b.org = a.org
     WHERE extensions.similarity(a.nn, b.nn) >= 0.6
        OR (a.pn = b.pn AND a.un = b.un AND (a.ps <@ b.ps OR b.ps <@ a.ps))
  ),
  av AS (
    SELECT z.*, z.junto AND NOT z.igual AS parecido, z.junto AND (z.tel OR z.igual) OR z.tel AND z.igual AS forte
      FROM (SELECT g.a, g.b, g.tel, g.junto, a.org, a.nn, a.completo AND a.nn = b.nn AS igual
              FROM (SELECT cand.a, cand.b, bool_or(cand.tel) AS tel, bool_or(cand.junto) AS junto FROM cand GROUP BY cand.a, cand.b) g
              JOIN pes a ON a.id = g.a JOIN pes b ON b.id = g.b
             WHERE NOT EXISTS (SELECT 1 FROM public.bmg_contacto_distintos d WHERE d.a_id = g.a AND d.b_id = g.b)) z
  ),
  topo AS (
    SELECT av.*, row_number() OVER (ORDER BY av.forte DESC, av.tel DESC, av.igual DESC, av.nn, av.a, av.b) AS ordem
      FROM av ORDER BY ordem LIMIT 200
  )
  SELECT jsonb_build_object(
           'total', (SELECT count(*) FROM av),
           'pares', coalesce(jsonb_agg(jsonb_build_object(
             'a', t.a, 'b', t.b,
             'motivos', to_jsonb(array_remove(ARRAY[CASE WHEN t.tel THEN 'telefone' END, CASE WHEN t.igual THEN 'nome_igual' END,
                                                    CASE WHEN t.parecido THEN 'nome_parecido' END], NULL)),
             'forca', CASE WHEN t.forte THEN 'forte' ELSE 'provavel' END,
             'pode_juntar', i.impedimento IS NULL, 'impedimento', i.impedimento) ORDER BY t.ordem), '[]'::jsonb))
    INTO v_res
    FROM topo t
    CROSS JOIN LATERAL (SELECT public.bmg_contacto_juntar_exige(t.a, t.b) || public.bmg_contacto_juntar_exige(t.b, t.a) AS ex) x
    CROSS JOIN LATERAL (SELECT CASE
        WHEN 'dois_acessos' = ANY (x.ex) THEN 'portal'
        WHEN ('bmg.comercial.editar' = ANY (x.ex) AND NOT t.org = ANY (v_ed_l))
          OR ('bmg.edificios.editar' = ANY (x.ex) AND NOT t.org = ANY (v_ed_e))
          OR ('bmg.portal.gerir' = ANY (x.ex) AND NOT t.org = ANY (v_ed_p)) THEN 'permissao' END AS impedimento) i;
  RETURN v_res;
END;
$function$;
COMMENT ON FUNCTION public.bmg_ler_duplicados(uuid) IS
  'BMG CRM → Pessoas: pares de pessoas que parecem a mesma (só ids, motivos e força), entre as que o utilizador vê e pode editar.';

-- ==============================================================================
-- 6. bmg_juntar_pessoas(p_dados)
-- ==============================================================================
CREATE FUNCTION public.bmg_juntar_pessoas(p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  k jsonb;
  v_fica uuid;
  v_sai uuid;
  f public.bmg_contactos%ROWTYPE;
  s public.bmg_contactos%ROWTYPE;
  v_exige text[];
  v_mover boolean;
  v_nome text;
  v_email text;
  v_tel text;
  v_ent text;
  v_cargo text;
  v_notas text;
  v_nota text;
  v_lig integer := 0;
  v_n integer;
  v_reg integer;
  r record;
  v_c text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOR r IN SELECT jsonb_object_keys(p) AS ch LOOP
    IF r.ch NOT IN ('fica_id', 'sai_id', 'campos') THEN RAISE EXCEPTION 'BMG005: % não se envia aqui.', r.ch USING ERRCODE = '22023'; END IF;
  END LOOP;
  k := CASE WHEN jsonb_typeof(p -> 'campos') = 'null' THEN '{}'::jsonb ELSE coalesce(p -> 'campos', '{}'::jsonb) END;
  IF jsonb_typeof(k) <> 'object' THEN RAISE EXCEPTION 'BMG005: campos tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOR r IN SELECT e.key AS ch, e.value AS v FROM jsonb_each_text(k) e LOOP
    IF r.ch NOT IN ('nome', 'email', 'telefone', 'entidade', 'cargo', 'notas') THEN
      RAISE EXCEPTION 'BMG005: o campo % não se escolhe aqui.', r.ch USING ERRCODE = '22023';
    END IF;
    IF r.v IS NOT NULL AND r.v NOT IN ('fica', 'sai') AND NOT (r.ch = 'notas' AND r.v = 'ambas') THEN
      RAISE EXCEPTION 'BMG005: escolha inválida em % (%).', r.ch, CASE WHEN r.ch = 'notas' THEN 'fica, sai ou ambas' ELSE 'fica ou sai' END
        USING ERRCODE = '22023';
    END IF;
  END LOOP;
  v_fica := nullif(p ->> 'fica_id', '')::uuid;
  v_sai  := nullif(p ->> 'sai_id', '')::uuid;
  IF v_fica IS NULL OR v_sai IS NULL THEN RAISE EXCEPTION 'BMG005: fica_id e sai_id são obrigatórios.' USING ERRCODE = '22023'; END IF;
  IF v_fica = v_sai THEN RAISE EXCEPTION 'BMG005: escolha duas pessoas diferentes.' USING ERRCODE = '22023'; END IF;

  -- as duas linhas sempre pela ordem do id (duas junções cruzadas não se bloqueiam uma à outra)
  PERFORM 1 FROM public.bmg_contactos x WHERE x.id IN (v_fica, v_sai) ORDER BY x.id FOR UPDATE;
  SELECT * INTO f FROM public.bmg_contactos x WHERE x.id = v_fica AND x.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pessoa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO s FROM public.bmg_contactos x WHERE x.id = v_sai AND x.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pessoa não encontrada.' USING ERRCODE = 'P0002'; END IF;

  -- permissões: os dados das duas pessoas e o que muda de pessoa
  PERFORM public.bmg_contacto_exigir(f.organization_id, 'juntar pessoas');
  IF s.organization_id <> f.organization_id THEN
    PERFORM public.bmg_contacto_exigir(s.organization_id, 'juntar pessoas');
    RAISE EXCEPTION 'BMG174: As duas pessoas são de empresas diferentes: só se juntam pessoas da mesma empresa.' USING ERRCODE = '23514';
  END IF;
  v_exige := public.bmg_contacto_juntar_exige(f.id, s.id);
  IF 'bmg.comercial.editar' = ANY (v_exige) THEN
    PERFORM public.bmg_exigir('bmg.comercial.editar', f.organization_id, 'juntar pessoas ligadas a leads');
    IF NOT public.org_modulo_ativo(f.organization_id, 'bmg_comercial') THEN
      RAISE EXCEPTION 'BMG003: O módulo Comercial (leads de edifícios) não está ativo nesta empresa.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF 'bmg.edificios.editar' = ANY (v_exige) THEN
    PERFORM public.bmg_exigir('bmg.edificios.editar', f.organization_id, 'juntar pessoas ligadas a edifícios');
  END IF;
  IF 'dois_acessos' = ANY (v_exige) THEN
    RAISE EXCEPTION 'BMG178: As duas pessoas têm acesso ao portal em vigor: revogue um deles no Portal do cliente antes de as juntar.'
      USING ERRCODE = '23514';
  END IF;
  v_mover := 'bmg.portal.gerir' = ANY (v_exige);
  IF v_mover THEN
    PERFORM public.bmg_exigir('bmg.portal.gerir', f.organization_id, 'mudar o acesso ao portal de pessoa');
  END IF;

  -- os valores finais: a escolha explícita é exata; sem escolha, o de quem fica ou, vazio, o da que sai
  v_nome  := CASE k ->> 'nome'     WHEN 'fica' THEN f.nome     WHEN 'sai' THEN s.nome     ELSE coalesce(nullif(btrim(f.nome), ''), s.nome) END;
  v_email := CASE k ->> 'email'    WHEN 'fica' THEN f.email    WHEN 'sai' THEN s.email    ELSE coalesce(nullif(btrim(f.email), ''), s.email) END;
  v_tel   := CASE k ->> 'telefone' WHEN 'fica' THEN f.telefone WHEN 'sai' THEN s.telefone ELSE coalesce(nullif(btrim(f.telefone), ''), s.telefone) END;
  v_ent   := CASE k ->> 'entidade' WHEN 'fica' THEN f.entidade WHEN 'sai' THEN s.entidade ELSE coalesce(nullif(btrim(f.entidade), ''), s.entidade) END;
  v_cargo := CASE k ->> 'cargo'    WHEN 'fica' THEN f.cargo    WHEN 'sai' THEN s.cargo    ELSE coalesce(nullif(btrim(f.cargo), ''), s.cargo) END;
  v_notas := CASE k ->> 'notas'    WHEN 'fica' THEN f.notas    WHEN 'sai' THEN s.notas
                  ELSE nullif(concat_ws(E'\n\n', nullif(btrim(f.notas), ''),
                                        CASE WHEN btrim(s.notas) IS DISTINCT FROM btrim(f.notas) THEN nullif(btrim(s.notas), '') END), '') END;
  IF nullif(btrim(v_nome), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF length(v_notas) > 4000 THEN
    RAISE EXCEPTION 'BMG005: as notas das duas pessoas juntas passam os 4000 caracteres: escolha só as de uma ou encurte-as.' USING ERRCODE = '22023';
  END IF;

  -- aliases: os que a que sai já tinha passam para quem fica; mais os valores que as duas tinham e que não ficam
  INSERT INTO public.bmg_contacto_alias (organization_id, contacto_id, tipo, valor, entidade_norm, created_at, created_by)
  SELECT a.organization_id, f.id, a.tipo, a.valor, a.entidade_norm, a.created_at, a.created_by
    FROM public.bmg_contacto_alias a WHERE a.contacto_id = s.id
  ON CONFLICT (contacto_id, tipo, valor, entidade_norm) DO NOTHING;
  DELETE FROM public.bmg_contacto_alias a WHERE a.contacto_id = s.id;
  INSERT INTO public.bmg_contacto_alias (organization_id, contacto_id, tipo, valor, entidade_norm, created_by)
  SELECT f.organization_id, f.id, z.tipo, z.valor, z.ent, auth.uid()
    FROM (VALUES ('email', f.email, ''), ('email', s.email, ''),
                 ('telefone', f.telefone_norm, ''), ('telefone', s.telefone_norm, ''),
                 ('nome', f.nome_norm, coalesce(f.entidade_norm, '')), ('nome', s.nome_norm, coalesce(s.entidade_norm, '')),
                 ('entidade', f.entidade_norm, ''), ('entidade', s.entidade_norm, ''),
                 ('cargo', public.bmg_contacto_norm(f.cargo), ''), ('cargo', public.bmg_contacto_norm(s.cargo), '')) z(tipo, valor, ent)
   WHERE nullif(z.valor, '') IS NOT NULL
  ON CONFLICT (contacto_id, tipo, valor, entidade_norm) DO NOTHING;
  -- o que ficou como atual não é alias
  DELETE FROM public.bmg_contacto_alias a
   WHERE a.contacto_id = f.id
     AND ((a.tipo = 'email' AND a.valor = v_email)
          OR (a.tipo = 'telefone' AND a.valor = public.bmg_contacto_norm_tel(v_tel))
          OR (a.tipo = 'nome' AND a.valor = public.bmg_contacto_norm(v_nome) AND a.entidade_norm = public.bmg_contacto_norm(v_ent))
          OR (a.tipo = 'entidade' AND a.valor = public.bmg_contacto_norm(v_ent))
          OR (a.tipo = 'cargo' AND a.valor = public.bmg_contacto_norm(v_cargo)));

  -- ligações ao mesmo alvo com a mesma origem: fica a de quem fica, com o papel e a influência mais fortes e as duas notas
  FOR r IN SELECT a.id AS fid, a.papel AS fp, a.influencia AS fi, a.nota AS fn, b.id AS sid, b.papel AS sp, b.influencia AS si, b.nota AS sn
             FROM public.bmg_contacto_ligacoes b
             JOIN public.bmg_contacto_ligacoes a ON a.contacto_id = f.id
              AND a.oportunidade_id IS NOT DISTINCT FROM b.oportunidade_id AND a.edificio_id IS NOT DISTINCT FROM b.edificio_id
              AND a.origem_campo IS NOT DISTINCT FROM b.origem_campo
            WHERE b.contacto_id = s.id ORDER BY a.id LOOP
    v_nota := nullif(concat_ws(E'\n', nullif(btrim(r.fn), ''),
                               CASE WHEN btrim(r.sn) IS DISTINCT FROM btrim(r.fn) THEN nullif(btrim(r.sn), '') END), '');
    IF length(v_nota) > 1000 THEN
      RAISE EXCEPTION 'BMG005: as notas das duas pessoas na mesma ligação passam os 1000 caracteres juntas: encurte uma antes de juntar.'
        USING ERRCODE = '22023';
    END IF;
    DELETE FROM public.bmg_contacto_ligacoes WHERE id = r.sid;
    UPDATE public.bmg_contacto_ligacoes SET
      papel = CASE WHEN public.bmg_contacto_papel_ordem(r.sp) < public.bmg_contacto_papel_ordem(r.fp) THEN r.sp ELSE r.fp END,
      influencia = (SELECT i FROM unnest(ARRAY['decide', 'filtra', 'influencia']) WITH ORDINALITY u(i, n) WHERE i IN (r.fi, r.si) ORDER BY n LIMIT 1),
      nota = v_nota, updated_by = auth.uid()
     WHERE id = r.fid;
    v_lig := v_lig + 1;
  END LOOP;
  UPDATE public.bmg_contacto_ligacoes SET contacto_id = f.id, updated_by = auth.uid() WHERE contacto_id = s.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_lig := v_lig + v_n;
  -- registos de contacto: todos, também os apagados
  UPDATE public.bmg_contacto_registos SET contacto_id = f.id, updated_by = auth.uid() WHERE contacto_id = s.id;
  GET DIAGNOSTICS v_reg = ROW_COUNT;

  -- «não são a mesma pessoa»: as marcas da que sai passam para quem fica; a do próprio par deixa de fazer sentido
  INSERT INTO public.bmg_contacto_distintos (a_id, b_id, organization_id, created_at, created_by)
  SELECT least(f.id, z.outro), greatest(f.id, z.outro), z.organization_id, z.created_at, z.created_by
    FROM (SELECT d.*, CASE WHEN d.a_id = s.id THEN d.b_id ELSE d.a_id END AS outro
            FROM public.bmg_contacto_distintos d WHERE s.id IN (d.a_id, d.b_id)) z
   WHERE z.outro <> f.id
  ON CONFLICT (a_id, b_id) DO NOTHING;
  DELETE FROM public.bmg_contacto_distintos d WHERE s.id IN (d.a_id, d.b_id);

  -- a que sai é arquivada primeiro (liberta o email e o acesso nos índices únicos das vivas); as já juntas nela apontam para a nova
  UPDATE public.bmg_contactos SET juntada_em_id = f.id, updated_by = auth.uid() WHERE juntada_em_id = s.id;
  UPDATE public.bmg_contactos SET deleted_at = now(), juntada_em_id = f.id, updated_by = auth.uid() WHERE id = s.id;
  UPDATE public.bmg_contactos SET
    nome = v_nome, email = v_email, telefone = v_tel, entidade = v_ent, cargo = v_cargo, notas = v_notas,
    origem = 'manual',   -- nenhuma fonte é dona dela: editar a lead/edifício/portal não desfaz as escolhas (ver cabeçalho)
    portal_utilizador_id = CASE WHEN v_mover THEN s.portal_utilizador_id ELSE f.portal_utilizador_id END,
    demo = f.demo AND s.demo, updated_by = auth.uid()
   WHERE id = f.id;

  RETURN jsonb_build_object('ok', true, 'id', f.id, 'juntada_id', s.id, 'ligacoes', v_lig, 'registos', v_reg, 'portal_movido', v_mover);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;
COMMENT ON FUNCTION public.bmg_juntar_pessoas(jsonb) IS
  'BMG CRM → Pessoas: junta a pessoa sai_id em fica_id (ligações, registos, acesso ao portal e aliases); a que sai fica arquivada com juntada_em_id.';

-- ==============================================================================
-- 7. bmg_marcar_pessoas_distintas(p_a, p_b)
-- ==============================================================================
CREATE FUNCTION public.bmg_marcar_pessoas_distintas(p_a uuid, p_b uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  a public.bmg_contactos%ROWTYPE;
  b public.bmg_contactos%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF p_a IS NULL OR p_b IS NULL OR p_a = p_b THEN
    RAISE EXCEPTION 'BMG005: escolha duas pessoas diferentes.' USING ERRCODE = '22023';
  END IF;
  a := public.bmg_contacto_obter(p_a, 'marcar pessoas como diferentes', false);
  b := public.bmg_contacto_obter(p_b, 'marcar pessoas como diferentes', false);
  IF a.organization_id <> b.organization_id THEN
    RAISE EXCEPTION 'BMG174: As duas pessoas são de empresas diferentes.' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_contacto_distintos (a_id, b_id, organization_id, created_by)
  VALUES (least(a.id, b.id), greatest(a.id, b.id), a.organization_id, auth.uid())
  ON CONFLICT (a_id, b_id) DO NOTHING;
  RETURN jsonb_build_object('ok', true);
END;
$function$;
COMMENT ON FUNCTION public.bmg_marcar_pessoas_distintas(uuid, uuid) IS
  'BMG CRM → Pessoas: marca que as duas não são a mesma pessoa; bmg_ler_duplicados deixa de sugerir o par.';

-- ==============================================================================
-- 8. Privilégios das funções novas (as RPC a authenticated; as auxiliares só a service_role)
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_contacto_juntar_exige(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_contacto_juntar_exige(uuid, uuid) TO service_role;
REVOKE ALL ON FUNCTION public.bmg_ler_duplicados(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_ler_duplicados(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_juntar_pessoas(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_juntar_pessoas(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_marcar_pessoas_distintas(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_marcar_pessoas_distintas(uuid, uuid) TO authenticated, service_role;

-- ==============================================================================
-- 9. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  x text;
BEGIN
  FOREACH x IN ARRAY ARRAY['public.bmg_ler_duplicados(uuid)', 'public.bmg_juntar_pessoas(jsonb)', 'public.bmg_marcar_pessoas_distintas(uuid, uuid)'] LOOP
    IF NOT has_function_privilege('authenticated', x, 'EXECUTE') OR has_function_privilege('anon', x, 'EXECUTE')
       OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = x::regprocedure) THEN
      RAISE EXCEPTION 'V1: privilégios/SECURITY DEFINER errados em %.', x;
    END IF;
  END LOOP;
  FOREACH x IN ARRAY ARRAY['public.bmg_contacto_juntar_exige(uuid, uuid)',
                           'public.bmg_contacto_limpar_orfao(uuid)',
                           'public.bmg_contacto_resolver(uuid, text, text, text, text, uuid[], text, text, boolean, uuid)'] LOOP
    IF has_function_privilege('authenticated', x, 'EXECUTE') OR has_function_privilege('anon', x, 'EXECUTE') THEN
      RAISE EXCEPTION 'V2: auxiliar % exposta a clientes.', x;
    END IF;
  END LOOP;
  FOREACH x IN ARRAY ARRAY['public.bmg_contacto_alias', 'public.bmg_contacto_distintos'] LOOP
    IF has_table_privilege('anon', x, 'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated', x, 'SELECT,INSERT,UPDATE,DELETE')
       OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = x::regclass) THEN
      RAISE EXCEPTION 'V3: privilégios a mais ou sem RLS em %.', x;
    END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.bmg_contactos', 'INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'V4: bmg_contactos com escrita para clientes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_contacto_resolver(uuid, text, text, text, text, uuid[], text, text, boolean, uuid)'::regprocedure
                    AND prosecdef AND prosrc LIKE '%a.tipo = ''email''%' AND prosrc LIKE '%a.tipo = ''telefone''%' AND prosrc LIKE '%a.tipo = ''nome''%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_contacto_limpar_orfao(uuid)'::regprocedure AND prosecdef AND prosrc LIKE '%juntada_em_id%') THEN
    RAISE EXCEPTION 'V5: bmg_contacto_resolver / bmg_contacto_limpar_orfao sem o que esta migração acrescenta.';
  END IF;
END;
$verificar$;

COMMIT;
