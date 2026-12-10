-- ============================================================
-- 20270137100000 documentos_da_obra
-- ============================================================
-- 10/12/2026 (Rúben: «vamos às fotografias e anexos. Temos de exportar tudo e colocar na área das obras, numa tab que diz documentos,
-- permitir upload de fotos etc.»).
--
-- O Estúdio da obra › Documentos passa a ter «Fotografias e ficheiros da obra»: a equipa junta fotografias e ficheiros (PDF, Word, Excel)
-- à obra; as do Infraspeak entram pelo mesmo sítio. É o caminho dos anexos que já existe (DocumentosParaCliente, ContractsDocumentsView):
-- o ficheiro vai para «documents-quarantine», a função validate-upload confirma o tipo pelos bytes e passa-o para «documents», e a linha em
-- public.documents liga-o ao negócio, com visible_to_client = false (não vai ao portal do cliente).
--
-- O que muda (nada se apaga):
--   1. documents_entity_type_check aceita 'negocio' (além de quote, proposal, contract e product).
--   2. documents_validate_entity ganha um ramo 'negocio': a organização vem de public.negocios (negócio não apagado). A função é alterada
--      A PARTIR DA DEFINIÇÃO VIVA (pg_get_functiondef), com um só ramo acrescentado antes do ELSE; os outros ramos e as mensagens ficam
--      byte a byte iguais. Se o texto do ELSE não for encontrado, pára sem mudar nada.
--   3. Índice (entity_type, entity_id) para ler os ficheiros de um negócio.
-- Não mexe nas políticas de public.documents nem do Storage (membros da organização, como os outros anexos), nem em
-- portal_user_can_see_doc (para 'negocio' devolve false: o cliente não vê estes ficheiros).
--
-- Tipos usados pela app (document_type): 'obra_foto' e 'obra_ficheiro'. Os do Infraspeak levam notes a começar por «Infraspeak».
--
-- Reversão (só como migration nova, e só sem linhas 'negocio'): repor o CHECK sem 'negocio' e tirar o ramo da função.
-- ============================================================
SET lock_timeout = '5s';

DO $guarda$
DECLARE v_def text;
BEGIN
  IF to_regclass('public.documents') IS NULL OR to_regclass('public.negocios') IS NULL THEN
    RAISE EXCEPTION 'Guarda: faltam as tabelas documents ou negocios.';
  END IF;
  IF to_regprocedure('public.documents_validate_entity()') IS NULL THEN
    RAISE EXCEPTION 'Guarda: falta a função documents_validate_entity().';
  END IF;
  SELECT pg_get_constraintdef(oid) INTO v_def FROM pg_constraint
   WHERE conrelid = 'public.documents'::regclass AND conname = 'documents_entity_type_check';
  IF v_def IS NULL OR v_def NOT LIKE '%''product''%' THEN
    RAISE EXCEPTION 'Guarda: documents_entity_type_check não é a esperada (%).', v_def;
  END IF;
END
$guarda$;

-- 1. O CHECK -----------------------------------------------------------------------------------------------------------------------------
DO $check$
BEGIN
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.documents'::regclass AND conname = 'documents_entity_type_check')
     NOT LIKE '%''negocio''%' THEN
    ALTER TABLE public.documents DROP CONSTRAINT documents_entity_type_check;
    ALTER TABLE public.documents ADD CONSTRAINT documents_entity_type_check
      CHECK (entity_type = ANY (ARRAY['quote'::text, 'proposal'::text, 'contract'::text, 'product'::text, 'negocio'::text]));
  END IF;
END
$check$;

-- 2. O ramo 'negocio' na validação (a partir da definição viva) -------------------------------------------------------------------------
DO $funcao$
DECLARE v_def text; v_nova text;
BEGIN
  v_def := pg_get_functiondef('public.documents_validate_entity()'::regprocedure);
  IF v_def LIKE '%entity_type = ''negocio''%' THEN
    RETURN; -- já aplicado
  END IF;
  v_nova := regexp_replace(v_def,
    '(\n\s*)ELSE(\s+)RAISE EXCEPTION ''documents: entity_type inválido',
    E'\\1ELSIF NEW.entity_type = ''negocio'' THEN\\1  -- 20270137100000: fotografias e ficheiros da obra (Estúdio da obra › Documentos)\\1  SELECT organization_id INTO v_org FROM public.negocios WHERE id = NEW.entity_id AND deleted_at IS NULL;\\1ELSE\\2RAISE EXCEPTION ''documents: entity_type inválido');
  IF v_nova = v_def THEN
    RAISE EXCEPTION 'Guarda: não encontrei o ELSE de entity_type inválido em documents_validate_entity; nada mudou.';
  END IF;
  EXECUTE v_nova;
END
$funcao$;

-- 3. O índice -----------------------------------------------------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_documents_entity ON public.documents (entity_type, entity_id);

-- Verificação
DO $verifica$
BEGIN
  IF pg_get_functiondef('public.documents_validate_entity()'::regprocedure) NOT LIKE '%entity_type = ''negocio''%' THEN
    RAISE EXCEPTION 'Verificação: o ramo negocio não ficou na função.';
  END IF;
END
$verifica$;
