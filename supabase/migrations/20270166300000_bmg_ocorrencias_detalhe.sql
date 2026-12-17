-- ==============================================================================
-- 20270166300000 — BMG-Services: mais detalhe nas ocorrências (quem reportou, quando foi detetada, categoria, impacto,
--                  acesso ao local) e fotografias da ocorrência
-- ==============================================================================
-- PROPOSTA (17/12/2026): escrita, NÃO aplicada. Aplicar só com aprovação explícita do utilizador.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
--
-- O que faz:
--  1. bmg_ocorrencias: 10 colunas novas (todas acrescentadas sem reescrever a tabela):
--       reportado_por_nome / reportado_por_fracao / reportado_por_contacto (text, anuláveis, limites por CHECK),
--       detetada_em (timestamptz, anulável; CHECK imutável: não depois do registo = criada_em + 5 min; «não no futuro» e
--         «no máximo 1 ano antes do registo» validados na RPC — now() num CHECK não é seguro),
--       categoria (text, anulável, CHECK na lista), acesso (text, anulável, CHECK na lista) + acesso_notas (text, anulável),
--       afeta_residentes / risco_seguranca / edificio_parado (boolean NOT NULL DEFAULT false: sem reescrita em PG ≥ 11; as
--         escritas existentes que não nomeiam as colunas — portal, concierge — ficam com false; filtros/KPIs sem NULL).
--     Privacidade: reportado_por_contacto deixa de ser legível diretamente por authenticated (SELECT por coluna, como
--     bmg_ocorrencia_material.custo_unit). As restantes colunas continuam legíveis como antes (mesma RLS). As RPC só devolvem
--     o contacto a quem pode executar/editar a ocorrência na empresa executora.
--  2. bmg_ocorrencia_fotos (tabela nova) + 3 políticas novas em storage.objects no bucket EXISTENTE 'bmg-fotos', com um
--     prefixo próprio: oc/{ocorrencia}/{uuid}.{jpg|jpeg|png|webp}. As políticas bmg_fotos_* (edifício) não reconhecem este
--     formato (exigem {uuid}/{uuid}/{uuid}.ext), por isso não dão acesso; a RESTRICTIVE bmg_fotos_fechado_anon continua a
--     fechar o bucket a anon. RLS da tabela = a das outras tabelas da ocorrência (eventos/material/estimativas).
--       ler (URL assinado) — quem vê a ocorrência (bmg.ocorrencias.ver na executora ou ver_grupo_edificio) ou a pode executar
--                            (necessário para o upload: o INSERT do storage devolve a linha);
--       carregar           — bmg.ocorrencias.executar OU editar na executora (o técnico fotografa);
--       apagar ficheiro    — editar na executora; executar só para ficheiros já sem registo (órfãos / depois da RPC).
--     RPC novas: bmg_registar_foto_ocorrencia(jsonb), bmg_apagar_foto_ocorrencia(uuid).
--     Linha do tempo: evento 'editada' («Fotografia acrescentada/removida», dados.campos = ['fotos']) — o CHECK dos tipos de
--     evento não muda.
--  3. Funções alteradas (CREATE OR REPLACE a partir da definição VIVA, assinaturas IGUAIS — sem DROP, sem overloads):
--       bmg_criar_ocorrencia(jsonb)        — lê as chaves novas (todas opcionais);
--       bmg_editar_ocorrencia(uuid, jsonb) — lê as chaves novas (só as presentes mudam); evento 'editada' inalterado
--                                            (dados.campos = chaves enviadas, logo já inclui as novas; valores não são gravados);
--       bmg_oc_json(uuid, uuid[], uuid[], uuid[]) — devolve os campos novos + fotos_n (lista, detalhe e ficha do edifício);
--       bmg_ler_ocorrencia(uuid)           — devolve também fotos[], fotos_bucket e fotos_prefixo.
--     Função auxiliar nova (interna): bmg_oc_validar_detalhe(jsonb, timestamptz).
--     Guarda: cada função substituída tem de ter o md5 da definição lida a 17/12 (se outra sessão a mudou, aborta).
-- Reversão:
--   DROP FUNCTION bmg_registar_foto_ocorrencia(jsonb), bmg_apagar_foto_ocorrencia(uuid), bmg_oc_fotos_pode_ler(text),
--     bmg_oc_fotos_pode_escrever(text), bmg_oc_fotos_pode_apagar(text) (depois das 3 políticas bmg_oc_fotos_storage_*);
--   repor bmg_criar_ocorrencia / bmg_editar_ocorrencia / bmg_oc_json / bmg_ler_ocorrencia com as definições vivas de 17/12
--   (iguais ao corpo destas sem as linhas marcadas «-- 166300»); DROP FUNCTION bmg_oc_validar_detalhe(jsonb, timestamptz);
--   DROP TABLE bmg_ocorrencia_fotos (remover antes os ficheiros oc/… do bucket); GRANT SELECT ON bmg_ocorrencias TO authenticated;
--   ALTER TABLE bmg_ocorrencias DROP COLUMN … (as 10).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  v_h text;
BEGIN
  IF to_regclass('public.bmg_fotos') IS NULL OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-fotos' AND NOT public) THEN
    RAISE EXCEPTION 'G1: falta 20270165020000 (bucket privado bmg-fotos).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bmg_fotos_fechado_anon') THEN
    RAISE EXCEPTION 'G1: falta a política RESTRICTIVE bmg_fotos_fechado_anon (o bucket ficaria aberto a anon).';
  END IF;
  IF to_regclass('public.bmg_fatura_extras') IS NULL THEN RAISE EXCEPTION 'G1: falta 20270162010000.'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_ocorrencias'
              AND column_name IN ('reportado_por_nome', 'reportado_por_fracao', 'reportado_por_contacto', 'detetada_em', 'categoria',
                                  'afeta_residentes', 'risco_seguranca', 'edificio_parado', 'acesso', 'acesso_notas')) THEN
    RAISE EXCEPTION 'G2: já existem colunas desta migração em bmg_ocorrencias.';
  END IF;
  IF to_regclass('public.bmg_ocorrencia_fotos') IS NOT NULL THEN RAISE EXCEPTION 'G2: bmg_ocorrencia_fotos já existe.'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_oc\_fotos\_%') THEN
    RAISE EXCEPTION 'G2: já há políticas bmg_oc_fotos_* em storage.objects.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_oc_validar_detalhe', 'bmg_oc_fotos_pode_ler', 'bmg_oc_fotos_pode_escrever',
                'bmg_oc_fotos_pode_apagar', 'bmg_registar_foto_ocorrencia', 'bmg_apagar_foto_ocorrencia')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
  -- As 4 funções substituídas têm de ser exatamente as que foram lidas a 17/12 (pg_get_functiondef).
  SELECT md5(pg_get_functiondef('public.bmg_criar_ocorrencia(jsonb)'::regprocedure)) INTO v_h;
  IF v_h IS DISTINCT FROM '2fa99bc83c1f75352c0b372208a74e66' THEN RAISE EXCEPTION 'G3: bmg_criar_ocorrencia mudou desde 17/12 (%): rever.', v_h; END IF;
  SELECT md5(pg_get_functiondef('public.bmg_editar_ocorrencia(uuid,jsonb)'::regprocedure)) INTO v_h;
  IF v_h IS DISTINCT FROM 'a934a93598c0f1fd135d3455aff22ef0' THEN RAISE EXCEPTION 'G3: bmg_editar_ocorrencia mudou desde 17/12 (%): rever.', v_h; END IF;
  SELECT md5(pg_get_functiondef('public.bmg_oc_json(uuid,uuid[],uuid[],uuid[])'::regprocedure)) INTO v_h;
  IF v_h IS DISTINCT FROM '0aa1409cf82a1498804d7e2c74019ae6' THEN RAISE EXCEPTION 'G3: bmg_oc_json mudou desde 17/12 (%): rever.', v_h; END IF;
  SELECT md5(pg_get_functiondef('public.bmg_ler_ocorrencia(uuid)'::regprocedure)) INTO v_h;
  IF v_h IS DISTINCT FROM '8468a43a59c3956129205792ed4cb647' THEN RAISE EXCEPTION 'G3: bmg_ler_ocorrencia mudou desde 17/12 (%): rever.', v_h; END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Colunas novas em bmg_ocorrencias
-- ==============================================================================
ALTER TABLE public.bmg_ocorrencias
  ADD COLUMN reportado_por_nome     text NULL
    CONSTRAINT bmg_ocorrencias_rep_nome_check CHECK (reportado_por_nome IS NULL OR length(btrim(reportado_por_nome)) BETWEEN 1 AND 120),
  ADD COLUMN reportado_por_fracao   text NULL
    CONSTRAINT bmg_ocorrencias_rep_fracao_check CHECK (reportado_por_fracao IS NULL OR length(btrim(reportado_por_fracao)) BETWEEN 1 AND 40),
  ADD COLUMN reportado_por_contacto text NULL
    CONSTRAINT bmg_ocorrencias_rep_contacto_check CHECK (reportado_por_contacto IS NULL OR length(btrim(reportado_por_contacto)) BETWEEN 1 AND 120),
  ADD COLUMN detetada_em            timestamptz NULL,
  ADD COLUMN categoria              text NULL
    CONSTRAINT bmg_ocorrencias_categoria_check CHECK (categoria IS NULL OR categoria IN
      ('canalizacao', 'eletrica', 'elevador', 'avac', 'serralharia', 'limpeza', 'seguranca', 'outro')),
  ADD COLUMN afeta_residentes       boolean NOT NULL DEFAULT false,
  ADD COLUMN risco_seguranca        boolean NOT NULL DEFAULT false,
  ADD COLUMN edificio_parado        boolean NOT NULL DEFAULT false,
  ADD COLUMN acesso                 text NULL
    CONSTRAINT bmg_ocorrencias_acesso_check CHECK (acesso IS NULL OR acesso IN ('chave_portaria', 'marcar_condomino', 'livre')),
  ADD COLUMN acesso_notas           text NULL
    CONSTRAINT bmg_ocorrencias_acesso_notas_check CHECK (acesso_notas IS NULL OR length(acesso_notas) <= 500),
  -- imutável (só colunas da linha): detetada antes do registo (5 min de tolerância de relógio). «Não no futuro» fica na RPC.
  ADD CONSTRAINT bmg_ocorrencias_detetada_check CHECK (detetada_em IS NULL OR detetada_em <= criada_em + interval '5 minutes');

COMMENT ON COLUMN public.bmg_ocorrencias.reportado_por_nome     IS 'Quem reportou (nome livre: condómino, porteiro…). Desde 20270166300000.';
COMMENT ON COLUMN public.bmg_ocorrencias.reportado_por_fracao   IS 'Fração/condómino de quem reportou (ex.: 3.º Esq.). Desde 20270166300000.';
COMMENT ON COLUMN public.bmg_ocorrencias.reportado_por_contacto IS 'Contacto de quem reportou (dado pessoal: sem SELECT direto para authenticated; só pelas RPC a quem executa/edita). Desde 20270166300000.';
COMMENT ON COLUMN public.bmg_ocorrencias.detetada_em            IS 'Quando o problema foi detetado (pode ser antes do registo; nunca depois). Desde 20270166300000.';
COMMENT ON COLUMN public.bmg_ocorrencias.categoria              IS 'Especialidade: canalizacao, eletrica, elevador, avac, serralharia, limpeza, seguranca, outro. Desde 20270166300000.';
COMMENT ON COLUMN public.bmg_ocorrencias.acesso                 IS 'Acesso ao local: chave_portaria, marcar_condomino, livre (+ acesso_notas). Desde 20270166300000.';

-- Privacidade do contacto: authenticated passa de SELECT na tabela para SELECT por coluna em TODAS as colunas menos
-- reportado_por_contacto. A RLS (bmg_ocorrencias_ler) não muda. Nenhum código cliente lê a tabela diretamente (só RPC).
REVOKE SELECT ON public.bmg_ocorrencias FROM authenticated;
GRANT SELECT (id, organization_id, edificio_id, numero, espaco_id, equipamento_id, titulo, descricao, tipo, prioridade, estado, origem,
              responsavel_pessoa_id, responsavel_nome, criada_em, resolvida_em, sla_horas, fora_contrato, orcamento_extra, demo,
              created_at, updated_at, created_by, updated_by,
              reportado_por_nome, reportado_por_fracao, detetada_em, categoria, afeta_residentes, risco_seguranca, edificio_parado,
              acesso, acesso_notas)
  ON public.bmg_ocorrencias TO authenticated;

-- ==============================================================================
-- 2. Fotografias da ocorrência
-- ==============================================================================
CREATE TABLE public.bmg_ocorrencia_fotos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,                     -- a executora (a da ocorrência)
  edificio_id      uuid NOT NULL,
  ocorrencia_id    uuid NOT NULL,
  caminho          text NOT NULL CHECK (length(caminho) <= 200),
  bytes            bigint NULL CHECK (bytes IS NULL OR bytes BETWEEN 1 AND 26214400),
  mime             text NULL CHECK (mime IS NULL OR mime IN ('image/jpeg', 'image/png', 'image/webp')),
  legenda          text NULL CHECK (legenda IS NULL OR length(legenda) <= 300),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  created_by_nome  text NULL,
  CONSTRAINT bmg_oc_fotos_caminho_uq UNIQUE (caminho),
  CONSTRAINT bmg_oc_fotos_caminho_prefixo CHECK (caminho LIKE 'oc/' || ocorrencia_id::text || '/%'),
  CONSTRAINT bmg_oc_fotos_ocorrencia_fkey FOREIGN KEY (ocorrencia_id, organization_id, edificio_id)
    REFERENCES public.bmg_ocorrencias(id, organization_id, edificio_id) ON DELETE CASCADE
);
CREATE INDEX bmg_oc_fotos_oc_fk_idx ON public.bmg_ocorrencia_fotos (ocorrencia_id, organization_id, edificio_id);
CREATE INDEX bmg_oc_fotos_org_idx ON public.bmg_ocorrencia_fotos (organization_id);
CREATE INDEX bmg_oc_fotos_edificio_idx ON public.bmg_ocorrencia_fotos (edificio_id);
COMMENT ON TABLE public.bmg_ocorrencia_fotos IS
  'BMG: fotografias da ocorrência no bucket privado bmg-fotos (oc/{ocorrencia}/{uuid}.ext). Escrita só por RPC. Desde 20270166300000.';

CREATE TRIGGER trg_bmg_oc_fotos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_ocorrencia_fotos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_ocorrencia_fotos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_ocorrencia_fotos TO authenticated;
GRANT ALL ON public.bmg_ocorrencia_fotos TO service_role;
ALTER TABLE public.bmg_ocorrencia_fotos ENABLE ROW LEVEL SECURITY;
-- igual a bmg_oc_eventos_ler / bmg_oc_material_ler / bmg_estimativas_ler
CREATE POLICY bmg_oc_fotos_ler ON public.bmg_ocorrencia_fotos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_grupo_oc()));

-- Auxiliares das políticas do storage (formato oc/{uuid}/{uuid}.ext confirmado ANTES do cast a uuid).
CREATE FUNCTION public.bmg_oc_fotos_pode_ler(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN coalesce(p_nome ~ '^oc/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false)
              THEN EXISTS (SELECT 1 FROM public.bmg_ocorrencias o
                            WHERE o.id = split_part(p_nome, '/', 2)::uuid
                              AND (o.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'))
                                   OR o.edificio_id IN (SELECT public.bmg_edificios_grupo_oc())
                                   OR o.organization_id IN (SELECT public.bmg_orgs_executar())))
              ELSE false END
$function$;

CREATE FUNCTION public.bmg_oc_fotos_pode_escrever(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN coalesce(p_nome ~ '^oc/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false)
              THEN EXISTS (SELECT 1 FROM public.bmg_ocorrencias o
                            WHERE o.id = split_part(p_nome, '/', 2)::uuid
                              AND o.organization_id IN (SELECT public.bmg_orgs_executar()))   -- executar OU editar, módulo ativo
              ELSE false END
$function$;

-- Apagar o ficheiro: editar na executora; executar só se o ficheiro já não tem registo (órfão ou já apagado pela RPC).
CREATE FUNCTION public.bmg_oc_fotos_pode_apagar(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN coalesce(p_nome ~ '^oc/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false)
              THEN EXISTS (SELECT 1 FROM public.bmg_ocorrencias o
                            WHERE o.id = split_part(p_nome, '/', 2)::uuid
                              AND ((public.org_modulo_ativo(o.organization_id, 'bmg_edificios')
                                    AND public.bmg_pode('bmg.ocorrencias.editar', o.organization_id))
                                   OR (o.organization_id IN (SELECT public.bmg_orgs_executar())
                                       AND NOT EXISTS (SELECT 1 FROM public.bmg_ocorrencia_fotos f WHERE f.caminho = p_nome))))
              ELSE false END
$function$;

CREATE POLICY bmg_oc_fotos_storage_ler ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
USING (bucket_id = 'bmg-fotos' AND public.bmg_oc_fotos_pode_ler(name));
CREATE POLICY bmg_oc_fotos_storage_criar ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'bmg-fotos' AND public.bmg_oc_fotos_pode_escrever(name));
CREATE POLICY bmg_oc_fotos_storage_apagar ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
USING (bucket_id = 'bmg-fotos' AND public.bmg_oc_fotos_pode_apagar(name));

-- ==============================================================================
-- 3. Validação dos campos novos (interna; chamada DENTRO do corpo das RPC para os erros de cast serem traduzidos)
-- ==============================================================================
CREATE FUNCTION public.bmg_oc_validar_detalhe(p jsonb, p_criada timestamptz)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_det timestamptz;
BEGIN
  IF nullif(p ->> 'categoria', '') IS NOT NULL
     AND p ->> 'categoria' NOT IN ('canalizacao', 'eletrica', 'elevador', 'avac', 'serralharia', 'limpeza', 'seguranca', 'outro') THEN
    RAISE EXCEPTION 'BMG005: categoria inválida.' USING ERRCODE = '22023';
  END IF;
  IF nullif(p ->> 'acesso', '') IS NOT NULL AND p ->> 'acesso' NOT IN ('chave_portaria', 'marcar_condomino', 'livre') THEN
    RAISE EXCEPTION 'BMG005: acesso inválido.' USING ERRCODE = '22023';
  END IF;
  IF length(btrim(coalesce(p ->> 'reportado_por_nome', ''))) > 120 THEN
    RAISE EXCEPTION 'BMG005: o nome de quem reportou tem no máximo 120 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF length(btrim(coalesce(p ->> 'reportado_por_fracao', ''))) > 40 THEN
    RAISE EXCEPTION 'BMG005: a fração tem no máximo 40 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF length(btrim(coalesce(p ->> 'reportado_por_contacto', ''))) > 120 THEN
    RAISE EXCEPTION 'BMG005: o contacto tem no máximo 120 caracteres.' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p ->> 'acesso_notas', '')) > 500 THEN
    RAISE EXCEPTION 'BMG005: as notas de acesso têm no máximo 500 caracteres.' USING ERRCODE = '22023';
  END IF;
  v_det := nullif(p ->> 'detetada_em', '')::timestamptz;
  IF v_det IS NOT NULL THEN
    IF v_det > now() + interval '5 minutes' THEN
      RAISE EXCEPTION 'BMG005: detetada_em não pode ser futura.' USING ERRCODE = '22023';
    END IF;
    IF v_det > p_criada + interval '5 minutes' THEN
      RAISE EXCEPTION 'BMG005: detetada_em não pode ser depois do registo da ocorrência.' USING ERRCODE = '22023';
    END IF;
    IF v_det < p_criada - interval '1 year' THEN
      RAISE EXCEPTION 'BMG005: detetada_em não pode ser mais de um ano antes do registo.' USING ERRCODE = '22023';
    END IF;
  END IF;
  -- booleanos: o cast recusa valores inválidos (22P02, traduzido pela RPC)
  PERFORM (p ->> 'afeta_residentes')::boolean, (p ->> 'risco_seguranca')::boolean, (p ->> 'edificio_parado')::boolean;
END;
$function$;

-- ==============================================================================
-- 4. RPC substituídas (base: pg_get_functiondef de 17/12; linhas novas marcadas «-- 166300»)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_criar_ocorrencia(p_dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_ed public.bmg_edificios%ROWTYPE;
  v_org uuid := nullif(p ->> 'organization_id', '')::uuid;
  v_id uuid;
  v_ano integer := extract(year FROM (now() AT TIME ZONE 'Europe/Lisbon'))::integer;
  v_num text;
  v_resp uuid := nullif(p ->> 'responsavel_pessoa_id', '')::uuid;
  v_eq uuid := nullif(p ->> 'equipamento_id', '')::uuid;
  v_esp uuid := nullif(p ->> 'espaco_id', '')::uuid;
  v_criada timestamptz := coalesce(nullif(p ->> 'criada_em', '')::timestamptz, now());
  v_c text;
BEGIN
  SELECT * INTO v_ed FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_org IS NULL THEN RAISE EXCEPTION 'BMG005: organization_id é obrigatório.' USING ERRCODE = '22023'; END IF;
  -- permissão: criar na executora, ou criar na dona do edifício (FM/concierge despacha para as ligadas)
  IF public.bmg_pode('bmg.ocorrencias.criar', v_org) THEN
    PERFORM public.bmg_exigir('bmg.ocorrencias.criar', v_org, 'criar ocorrências');
  ELSE
    PERFORM public.bmg_exigir('bmg.ocorrencias.criar', v_ed.organization_id, 'criar ocorrências');
    IF NOT public.org_modulo_ativo(v_org, 'bmg_edificios') THEN
      RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_ed.id AND l.organization_id = v_org
                    AND (l.ate IS NULL OR l.ate >= current_date)) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  IF nullif(btrim(p ->> 'titulo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: titulo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF v_criada > now() + interval '5 minutes' OR v_criada < now() - interval '1 year' THEN
    RAISE EXCEPTION 'BMG005: criada_em não pode ser futura nem ter mais de um ano.' USING ERRCODE = '22023';
  END IF;
  IF v_resp IS NOT NULL AND NOT public.bmg_pessoa_ativa(v_resp, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF v_esp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = v_esp AND edificio_id = v_ed.id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_eq IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = v_eq AND edificio_id = v_ed.id AND organization_id = v_org) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.bmg_oc_validar_detalhe(p, v_criada);                                                    -- 166300

  v_num := 'OC-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'OC', v_ano)::text, 4, '0');
  INSERT INTO public.bmg_ocorrencias (organization_id, edificio_id, numero, espaco_id, equipamento_id, titulo, descricao, tipo,
                                      prioridade, origem, responsavel_pessoa_id, responsavel_nome, criada_em, sla_horas,
                                      fora_contrato, orcamento_extra, demo, created_by, updated_by,
                                      reportado_por_nome, reportado_por_fracao, reportado_por_contacto, detetada_em,   -- 166300
                                      categoria, afeta_residentes, risco_seguranca, edificio_parado, acesso, acesso_notas)  -- 166300
  VALUES (v_org, v_ed.id, v_num, v_esp, v_eq, btrim(p ->> 'titulo'), nullif(p ->> 'descricao', ''),
          coalesce(nullif(p ->> 'tipo', ''), 'pedido'), coalesce(nullif(p ->> 'prioridade', ''), 'media'),
          coalesce(nullif(p ->> 'origem', ''), 'equipa'), v_resp,
          (SELECT coalesce(nullif(btrim(pp.nome_completo), ''), btrim(pp.primeiro_nome || ' ' || pp.apelido))
             FROM public.pessoas pp WHERE pp.id = v_resp AND pp.organization_id = v_org),
          v_criada, nullif(p ->> 'sla_horas', '')::smallint, coalesce((p ->> 'fora_contrato')::boolean, false),
          coalesce((p ->> 'orcamento_extra')::numeric, 0), v_ed.demo, auth.uid(), auth.uid(),
          nullif(btrim(p ->> 'reportado_por_nome'), ''), nullif(btrim(p ->> 'reportado_por_fracao'), ''),       -- 166300
          nullif(btrim(p ->> 'reportado_por_contacto'), ''), nullif(p ->> 'detetada_em', '')::timestamptz,     -- 166300
          nullif(p ->> 'categoria', ''), coalesce((p ->> 'afeta_residentes')::boolean, false),                 -- 166300
          coalesce((p ->> 'risco_seguranca')::boolean, false), coalesce((p ->> 'edificio_parado')::boolean, false),  -- 166300
          nullif(p ->> 'acesso', ''), nullif(btrim(p ->> 'acesso_notas'), ''))                                 -- 166300
  RETURNING id INTO v_id;
  PERFORM public.bmg_evento(v_id, 'criada', 'Ocorrência registada: ' || btrim(p ->> 'titulo'));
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

CREATE OR REPLACE FUNCTION public.bmg_editar_ocorrencia(p_id uuid, p_dados jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  o public.bmg_ocorrencias%ROWTYPE;
  v_resp uuid;
  v_c text;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.ocorrencias.editar', o.organization_id, 'editar ocorrências');
  IF p ?| ARRAY['edificio_id', 'organization_id', 'criada_em', 'estado'] THEN
    RAISE EXCEPTION 'BMG005: edificio_id, organization_id, criada_em e estado não se alteram aqui.' USING ERRCODE = '22023';
  END IF;
  IF p ? 'titulo' AND nullif(btrim(p ->> 'titulo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: titulo é obrigatório.' USING ERRCODE = '22023'; END IF;
  v_resp := nullif(p ->> 'responsavel_pessoa_id', '')::uuid;
  IF v_resp IS NOT NULL AND NOT public.bmg_pessoa_ativa(v_resp, o.organization_id) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF nullif(p ->> 'espaco_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = (p ->> 'espaco_id')::uuid AND edificio_id = o.edificio_id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF nullif(p ->> 'equipamento_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = (p ->> 'equipamento_id')::uuid
                        AND edificio_id = o.edificio_id AND organization_id = o.organization_id) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.bmg_oc_validar_detalhe(p, o.criada_em);                                                 -- 166300
  UPDATE public.bmg_ocorrencias x SET
    titulo                = CASE WHEN p ? 'titulo'          THEN btrim(p ->> 'titulo') ELSE x.titulo END,
    descricao             = CASE WHEN p ? 'descricao'       THEN nullif(p ->> 'descricao', '') ELSE x.descricao END,
    espaco_id             = CASE WHEN p ? 'espaco_id'       THEN nullif(p ->> 'espaco_id', '')::uuid ELSE x.espaco_id END,
    equipamento_id        = CASE WHEN p ? 'equipamento_id'  THEN nullif(p ->> 'equipamento_id', '')::uuid ELSE x.equipamento_id END,
    tipo                  = CASE WHEN p ? 'tipo'            THEN coalesce(nullif(p ->> 'tipo', ''), 'pedido') ELSE x.tipo END,
    prioridade            = CASE WHEN p ? 'prioridade'      THEN coalesce(nullif(p ->> 'prioridade', ''), 'media') ELSE x.prioridade END,
    origem                = CASE WHEN p ? 'origem'          THEN coalesce(nullif(p ->> 'origem', ''), 'equipa') ELSE x.origem END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN v_resp ELSE x.responsavel_pessoa_id END,
    responsavel_nome      = CASE WHEN p ? 'responsavel_pessoa_id'
                                 THEN (SELECT coalesce(nullif(btrim(pp.nome_completo), ''), btrim(pp.primeiro_nome || ' ' || pp.apelido))
                                         FROM public.pessoas pp WHERE pp.id = v_resp AND pp.organization_id = x.organization_id)
                                 ELSE x.responsavel_nome END,
    sla_horas             = CASE WHEN p ? 'sla_horas'       THEN nullif(p ->> 'sla_horas', '')::smallint ELSE x.sla_horas END,
    fora_contrato         = CASE WHEN p ? 'fora_contrato'   THEN coalesce((p ->> 'fora_contrato')::boolean, false) ELSE x.fora_contrato END,
    orcamento_extra       = CASE WHEN p ? 'orcamento_extra' THEN coalesce((p ->> 'orcamento_extra')::numeric, 0) ELSE x.orcamento_extra END,
    reportado_por_nome     = CASE WHEN p ? 'reportado_por_nome'     THEN nullif(btrim(p ->> 'reportado_por_nome'), '') ELSE x.reportado_por_nome END,         -- 166300
    reportado_por_fracao   = CASE WHEN p ? 'reportado_por_fracao'   THEN nullif(btrim(p ->> 'reportado_por_fracao'), '') ELSE x.reportado_por_fracao END,     -- 166300
    reportado_por_contacto = CASE WHEN p ? 'reportado_por_contacto' THEN nullif(btrim(p ->> 'reportado_por_contacto'), '') ELSE x.reportado_por_contacto END, -- 166300
    detetada_em            = CASE WHEN p ? 'detetada_em'      THEN nullif(p ->> 'detetada_em', '')::timestamptz ELSE x.detetada_em END,                   -- 166300
    categoria              = CASE WHEN p ? 'categoria'        THEN nullif(p ->> 'categoria', '') ELSE x.categoria END,                                    -- 166300
    afeta_residentes       = CASE WHEN p ? 'afeta_residentes' THEN coalesce((p ->> 'afeta_residentes')::boolean, false) ELSE x.afeta_residentes END,      -- 166300
    risco_seguranca        = CASE WHEN p ? 'risco_seguranca'  THEN coalesce((p ->> 'risco_seguranca')::boolean, false) ELSE x.risco_seguranca END,        -- 166300
    edificio_parado        = CASE WHEN p ? 'edificio_parado'  THEN coalesce((p ->> 'edificio_parado')::boolean, false) ELSE x.edificio_parado END,        -- 166300
    acesso                 = CASE WHEN p ? 'acesso'           THEN nullif(p ->> 'acesso', '') ELSE x.acesso END,                                          -- 166300
    acesso_notas           = CASE WHEN p ? 'acesso_notas'     THEN nullif(btrim(p ->> 'acesso_notas'), '') ELSE x.acesso_notas END,                       -- 166300
    updated_by            = auth.uid()
  WHERE x.id = p_id;
  PERFORM public.bmg_evento(p_id, 'editada', 'Ocorrência alterada', jsonb_build_object('campos', (SELECT jsonb_agg(k) FROM jsonb_object_keys(p) k)));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_oc_json(p_id uuid, p_editar uuid[], p_executar uuid[], p_aprovar uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'edificio_id', o.edificio_id, 'edificio_nome', e.nome,
    'organization_id', o.organization_id, 'empresa', public.bmg_nome_curto(o.organization_id),
    'espaco_id', o.espaco_id, 'espaco_nome', s.nome, 'equipamento_id', o.equipamento_id, 'equipamento_nome', q.nome,
    'titulo', o.titulo, 'descricao', o.descricao, 'tipo', o.tipo, 'prioridade', o.prioridade, 'estado', o.estado,
    'origem', o.origem, 'responsavel_pessoa_id', o.responsavel_pessoa_id, 'responsavel_nome', o.responsavel_nome,
    'criada_em', o.criada_em, 'resolvida_em', o.resolvida_em, 'sla_horas', o.sla_horas,
    'sla_limite', CASE WHEN o.sla_horas IS NULL THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END,
    'fora_contrato', o.fora_contrato, 'orcamento_extra', o.orcamento_extra,
    -- F3: extra faturado (data de emissão e número da fatura registada; NULL = por faturar)
    'extra_faturado_em', xf.data_emissao, 'extra_fatura_numero', xf.numero, 'extra_faturado_valor', xf.valor,
    'estimativa', (SELECT jsonb_build_object('id', x.id, 'versao', x.versao, 'valor', x.valor, 'estado', x.estado,
                                             'enviada_em', x.enviada_em, 'decidida_em', x.decidida_em)
                     FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id ORDER BY x.versao DESC LIMIT 1),
    'material_n', (SELECT count(*) FROM public.bmg_ocorrencia_material m WHERE m.ocorrencia_id = o.id),
    'pode_editar', o.organization_id = ANY (p_editar),
    'pode_executar', o.organization_id = ANY (p_executar) OR o.organization_id = ANY (p_editar),
    'pode_aprovar', o.tipo = 'corretiva' AND (o.organization_id = ANY (p_aprovar) OR e.organization_id = ANY (p_aprovar))
                    AND coalesce((SELECT x.estado FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id
                                   ORDER BY x.versao DESC LIMIT 1) = 'enviada', false))
  -- 166300: detalhe da ocorrência (o contacto de quem reportou só a quem executa/edita na executora)
  || jsonb_build_object(
    'reportado_por_nome', o.reportado_por_nome, 'reportado_por_fracao', o.reportado_por_fracao,
    'reportado_por_contacto', CASE WHEN o.organization_id = ANY (p_executar) OR o.organization_id = ANY (p_editar)
                                   THEN o.reportado_por_contacto END,
    'detetada_em', o.detetada_em, 'categoria', o.categoria,
    'afeta_residentes', o.afeta_residentes, 'risco_seguranca', o.risco_seguranca, 'edificio_parado', o.edificio_parado,
    'acesso', o.acesso, 'acesso_notas', o.acesso_notas,
    'fotos_n', (SELECT count(*) FROM public.bmg_ocorrencia_fotos fo WHERE fo.ocorrencia_id = o.id))
  FROM public.bmg_ocorrencias o
  JOIN public.bmg_edificios e ON e.id = o.edificio_id
  LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id
  LEFT JOIN public.bmg_equipamentos q ON q.id = o.equipamento_id
  LEFT JOIN LATERAL (SELECT f.data_emissao, f.numero, fx.valor
                       FROM public.bmg_fatura_extras fx JOIN public.bmg_faturas f ON f.id = fx.fatura_id
                      WHERE fx.ocorrencia_id = o.id AND fx.estado = 'faturado' LIMIT 1) xf ON true
  WHERE o.id = p_id
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_ocorrencia(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_ocorrencias%ROWTYPE;
  v_custos boolean;
  v_editar boolean;                                                                                      -- 166300
  v_executar boolean;                                                                                    -- 166300
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_id;
  IF NOT FOUND OR NOT (public.bmg_pode('bmg.ocorrencias.ver', o.organization_id)
                       OR o.edificio_id IN (SELECT public.bmg_edificios_grupo_oc())) THEN
    RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  v_custos := public.bmg_pode('bmg.custos.ver', o.organization_id);
  v_editar := public.org_modulo_ativo(o.organization_id, 'bmg_edificios') AND public.bmg_pode('bmg.ocorrencias.editar', o.organization_id);  -- 166300
  v_executar := o.organization_id IN (SELECT public.bmg_orgs_executar());                               -- 166300
  RETURN jsonb_build_object(
    'ocorrencia', public.bmg_oc_json(p_id,
                    ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios')),
                    ARRAY(SELECT public.bmg_orgs_executar()),
                    ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.aprovar_estimativa') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'))),
    'estimativas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'versao', x.versao, 'valor', x.valor, 'descricao', x.descricao,
                             'estado', x.estado, 'enviada_em', x.enviada_em, 'decidida_em', x.decidida_em,
                             'decidida_por_nome', x.decidida_por_nome, 'nota_decisao', x.nota_decisao, 'created_at', x.created_at)
                             ORDER BY x.versao DESC), '[]'::jsonb)
                      FROM public.bmg_estimativas x WHERE x.ocorrencia_id = p_id),
    'material', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'product_id', m.product_id, 'produto_nome', pr.name, 'sku', pr.sku,
                          'unidade', coalesce(u.code, pr.unidade), 'warehouse_id', m.warehouse_id, 'armazem_nome', w.name,
                          'quantidade', m.quantidade, 'custo_unit', CASE WHEN v_custos THEN m.custo_unit END,
                          'documento', m.documento, 'stock_movement_id', m.stock_movement_id, 'created_at', m.created_at,
                          'por_nome', (SELECT coalesce(nullif(btrim(au.name), ''), au.email) FROM public.anew_users au WHERE au.auth_user_id = m.created_by LIMIT 1))
                          ORDER BY m.created_at), '[]'::jsonb)
                   FROM public.bmg_ocorrencia_material m
                   JOIN public.products pr ON pr.id = m.product_id
                   LEFT JOIN public.uom u ON u.id = pr.uom_id
                   JOIN public.warehouses w ON w.id = m.warehouse_id
                  WHERE m.ocorrencia_id = p_id),
    'eventos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'tipo', v.tipo, 'texto', v.texto, 'em', v.em, 'por_nome', v.por_nome)
                         ORDER BY v.em DESC), '[]'::jsonb)
                  FROM (SELECT * FROM public.bmg_ocorrencia_eventos WHERE ocorrencia_id = p_id ORDER BY em DESC LIMIT 200) v),
    -- 166300: fotografias (bucket privado: o ecrã pede URL assinado de cada caminho; carrega em fotos_prefixo)
    'fotos_bucket', 'bmg-fotos',
    'fotos_prefixo', 'oc/' || o.id::text || '/',
    'fotos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'caminho', f.caminho, 'bytes', f.bytes, 'mime', f.mime,
                       'legenda', f.legenda, 'criada_em', f.created_at, 'criada_por_nome', f.created_by_nome,
                       'pode_apagar', v_editar OR (v_executar AND f.created_by = auth.uid()))
                       ORDER BY f.created_at), '[]'::jsonb)
                FROM public.bmg_ocorrencia_fotos f WHERE f.ocorrencia_id = p_id)
  );
END;
$function$;

-- ==============================================================================
-- 5. RPC novas das fotografias
-- ==============================================================================
-- Regista um ficheiro já carregado em bmg-fotos. Campos: ocorrencia_id, caminho (oc/{ocorrencia}/{uuid}.ext), legenda.
-- Tamanho e tipo lidos de storage.objects (nunca do pedido). Máx. 30 por ocorrência. Devolve {foto_id}.
CREATE FUNCTION public.bmg_registar_foto_ocorrencia(p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  o public.bmg_ocorrencias%ROWTYPE;
  v_cam text := nullif(btrim(p ->> 'caminho'), '');
  v_bytes bigint; v_mime text; v_id uuid;
  v_c text;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = nullif(p ->> 'ocorrencia_id', '')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir_executar(o.organization_id, 'acrescentar fotografias à ocorrência');
  -- dois IF: o cast a uuid só corre depois de o formato estar confirmado
  IF v_cam IS NULL
     OR NOT coalesce(v_cam ~ '^oc/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false) THEN
    RAISE EXCEPTION 'BMG077: Caminho do ficheiro inválido (esperado oc/{ocorrencia}/{uuid}.jpg|png|webp).' USING ERRCODE = '22023';
  END IF;
  IF split_part(v_cam, '/', 2)::uuid <> o.id THEN
    RAISE EXCEPTION 'BMG077: O ficheiro não pertence a esta ocorrência.' USING ERRCODE = '22023';
  END IF;
  SELECT (so.metadata ->> 'size')::bigint, so.metadata ->> 'mimetype' INTO v_bytes, v_mime
    FROM storage.objects so WHERE so.bucket_id = 'bmg-fotos' AND so.name = v_cam;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG077: O ficheiro ainda não está no armazenamento: carregue-o primeiro.' USING ERRCODE = 'P0002'; END IF;
  IF v_mime IS NOT NULL AND v_mime NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN
    RAISE EXCEPTION 'BMG077: Formato não aceite (JPEG, PNG ou WebP).' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p ->> 'legenda', '')) > 300 THEN RAISE EXCEPTION 'BMG005: legenda até 300 caracteres.' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.bmg_ocorrencia_fotos WHERE ocorrencia_id = o.id) >= 30 THEN
    RAISE EXCEPTION 'BMG005: no máximo 30 fotografias por ocorrência.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.bmg_ocorrencia_fotos (organization_id, edificio_id, ocorrencia_id, caminho, bytes, mime, legenda, demo,
                                           created_by, created_by_nome)
  VALUES (o.organization_id, o.edificio_id, o.id, v_cam, v_bytes, v_mime, nullif(btrim(p ->> 'legenda'), ''), o.demo,
          auth.uid(), public.bmg_nome_utilizador())
  RETURNING id INTO v_id;
  PERFORM public.bmg_evento(o.id, 'editada', 'Fotografia acrescentada', jsonb_build_object('campos', jsonb_build_array('fotos'), 'foto_id', v_id));
  RETURN jsonb_build_object('foto_id', v_id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Apaga o registo: editar na executora, ou executar se foi o próprio a carregar. Devolve {caminho} para o ecrã remover o ficheiro.
CREATE FUNCTION public.bmg_apagar_foto_ocorrencia(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f public.bmg_ocorrencia_fotos%ROWTYPE;
BEGIN
  SELECT * INTO f FROM public.bmg_ocorrencia_fotos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Fotografia não encontrada.' USING ERRCODE = 'P0002'; END IF;
  IF public.bmg_pode('bmg.ocorrencias.editar', f.organization_id) THEN
    PERFORM public.bmg_exigir('bmg.ocorrencias.editar', f.organization_id, 'remover fotografias da ocorrência');
  ELSE
    PERFORM public.bmg_exigir('bmg.ocorrencias.executar', f.organization_id, 'remover fotografias da ocorrência');
    IF f.created_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'BMG002: Sem permissão para remover fotografias carregadas por outra pessoa nesta empresa.' USING ERRCODE = '42501';
    END IF;
  END IF;
  DELETE FROM public.bmg_ocorrencia_fotos WHERE id = f.id;
  PERFORM public.bmg_evento(f.ocorrencia_id, 'editada', 'Fotografia removida', jsonb_build_object('campos', jsonb_build_array('fotos'), 'foto_id', f.id));
  RETURN jsonb_build_object('caminho', f.caminho);
END;
$function$;

-- ==============================================================================
-- 6. Privilégios das funções NOVAS (as substituídas mantêm os seus: CREATE OR REPLACE não mexe no ACL)
-- ==============================================================================
DO $priv$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_oc_validar_detalhe', 'bmg_oc_fotos_pode_ler', 'bmg_oc_fotos_pode_escrever',
              'bmg_oc_fotos_pode_apagar', 'bmg_registar_foto_ocorrencia', 'bmg_apagar_foto_ocorrencia') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    -- RPC e auxiliares das políticas do storage (a política corre como quem pede); a validação é só interna
    IF f.proname <> 'bmg_oc_validar_detalhe' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
  END LOOP;
END;
$priv$;

-- ==============================================================================
-- 7. Verificação
-- ==============================================================================
DO $verif$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_ocorrencias'
       AND column_name IN ('reportado_por_nome', 'reportado_por_fracao', 'reportado_por_contacto', 'detetada_em', 'categoria',
                           'afeta_residentes', 'risco_seguranca', 'edificio_parado', 'acesso', 'acesso_notas')) <> 10 THEN
    RAISE EXCEPTION 'V1: faltam colunas novas em bmg_ocorrencias.';
  END IF;
  IF has_column_privilege('authenticated', 'public.bmg_ocorrencias', 'reportado_por_contacto', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.bmg_ocorrencias', 'titulo', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.bmg_ocorrencias', 'categoria', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.bmg_ocorrencias', 'updated_by', 'SELECT') THEN
    RAISE EXCEPTION 'V2: privilégios por coluna de bmg_ocorrencias errados.';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bmg_ocorrencia_fotos'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bmg_ocorrencias'::regclass) THEN
    RAISE EXCEPTION 'V3: tabela sem RLS.';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_oc\_fotos\_storage\_%') <> 3
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'bmg_fotos_fechado_anon') THEN
    RAISE EXCEPTION 'V4: políticas do storage em falta.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_oc_validar_detalhe(jsonb, timestamptz)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_registar_foto_ocorrencia(jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_apagar_foto_ocorrencia(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_registar_foto_ocorrencia(jsonb)', 'EXECUTE')
     -- as substituídas continuam como estavam
     OR NOT has_function_privilege('authenticated', 'public.bmg_criar_ocorrencia(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_editar_ocorrencia(uuid, jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_ocorrencia(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_oc_json(uuid, uuid[], uuid[], uuid[])', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_criar_ocorrencia(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V5: privilégios das funções errados.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_criar_ocorrencia', 'bmg_editar_ocorrencia', 'bmg_oc_json', 'bmg_ler_ocorrencia',
                'bmg_registar_foto_ocorrencia', 'bmg_apagar_foto_ocorrencia', 'bmg_oc_fotos_pode_ler', 'bmg_oc_fotos_pode_escrever',
                'bmg_oc_fotos_pode_apagar', 'bmg_oc_validar_detalhe')
                AND (NOT p.prosecdef OR p.proconfig IS NULL OR NOT ('search_path=""' = ANY (p.proconfig)))) THEN
    RAISE EXCEPTION 'V6: função sem SECURITY DEFINER / search_path vazio.';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname IN ('bmg_criar_ocorrencia', 'bmg_editar_ocorrencia', 'bmg_oc_json', 'bmg_ler_ocorrencia')) <> 4 THEN
    RAISE EXCEPTION 'V7: overloads inesperados nas funções substituídas.';
  END IF;
END;
$verif$;

COMMIT;
