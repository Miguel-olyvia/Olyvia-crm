-- 10/12/2026 — Fotografias e ficheiros da obra (documents com entity_type 'negocio'): as regras do ecrã passam a valer no servidor.
-- Revisão de segurança de 75561064: as políticas de public.documents só olhavam para a empresa, por isso qualquer membro podia, pela API,
-- juntar, mudar ou apagar ficheiros de qualquer obra; uploaded_by vinha do cliente.
--
-- Regras (só para entity_type = 'negocio'; os outros documentos ficam como estavam):
--   juntar  : negocios.obra.planear, negocios.obra.executar, ou o supervisor desta obra (fn_neg_sou_supervisor).
--             Uma nota a começar por «Infraspeak» (importação) só com negocios.obra.planear.
--   mudar   : negocios.obra.planear.
--   apagar  : negocios.obra.planear, ou quem o juntou (e não é do Infraspeak).
--   autor   : uploaded_by é sempre a conta que grava (num INSERT); num UPDATE fica o que estava.
--   Storage : o objeto em <org>/negocio/... do bucket documents só se apaga com negocios.obra.planear, ou quando já não há linha
--             que o use (a app apaga a linha primeiro), ou quando quem apaga podia apagar essa linha.
-- Tudo RESTRICTIVE: soma-se às políticas permissivas que já existem (empresa visível), não as substitui.

DO $g$
BEGIN
  IF to_regprocedure('public.has_anew_permission_in_org(uuid,text,uuid)') IS NULL THEN RAISE EXCEPTION 'Falta public.has_anew_permission_in_org.'; END IF;
  IF to_regprocedure('public.fn_neg_sou_supervisor(uuid,uuid)') IS NULL THEN RAISE EXCEPTION 'Falta public.fn_neg_sou_supervisor (20270130500000).'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_entity_type_check' AND pg_get_constraintdef(oid) LIKE '%negocio%') THEN
    RAISE EXCEPTION 'Falta a 20270137100000 (entity_type negocio em documents).';
  END IF;
END $g$;

-- quem está a usar (anew_users.id), sem depender das políticas de anew_users
CREATE OR REPLACE FUNCTION public.fn_doc_obra_eu()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT au.id FROM public.anew_users au WHERE auth.uid() IS NOT NULL AND au.auth_user_id = auth.uid() LIMIT 1
$$;

-- o que a conta pode fazer aos ficheiros de uma obra: 'juntar' ou 'gerir'
CREATE OR REPLACE FUNCTION public.fn_doc_obra_pode(p_org uuid, p_negocio uuid, p_acao text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND p_org IS NOT NULL AND CASE p_acao
    WHEN 'gerir'  THEN public.has_anew_permission_in_org(auth.uid(), 'negocios.obra.planear', p_org)
    WHEN 'juntar' THEN public.has_anew_permission_in_org(auth.uid(), 'negocios.obra.planear', p_org)
                    OR public.has_anew_permission_in_org(auth.uid(), 'negocios.obra.executar', p_org)
                    OR public.fn_neg_sou_supervisor(p_org, p_negocio)
    ELSE false END
$$;

-- pode apagar esta linha (a regra da política de DELETE, usada também pelo Storage)
CREATE OR REPLACE FUNCTION public.fn_doc_obra_pode_apagar(p_org uuid, p_negocio uuid, p_autor uuid, p_notes text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.fn_doc_obra_pode(p_org, p_negocio, 'gerir')
      OR (p_autor IS NOT NULL AND p_autor = public.fn_doc_obra_eu() AND coalesce(p_notes, '') NOT ILIKE 'Infraspeak%')
$$;

-- o objeto do Storage (nome completo no bucket documents) pode ser apagado por quem está a usar
CREATE OR REPLACE FUNCTION public.fn_doc_obra_pode_apagar_objeto(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT auth.uid() IS NOT NULL AND split_part(p_nome, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (
    public.has_anew_permission_in_org(auth.uid(), 'negocios.obra.planear',
      CASE WHEN split_part(p_nome, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN split_part(p_nome, '/', 1)::uuid END)
    OR NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.file_url = p_nome AND d.entity_type = 'negocio')
    OR EXISTS (SELECT 1 FROM public.documents d WHERE d.file_url = p_nome AND d.entity_type = 'negocio'
                 AND public.fn_doc_obra_pode_apagar(d.organization_id, d.entity_id, d.uploaded_by, d.notes)))
$$;

REVOKE ALL ON FUNCTION public.fn_doc_obra_eu() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_doc_obra_pode(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_doc_obra_pode_apagar(uuid, uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_doc_obra_pode_apagar_objeto(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_doc_obra_eu() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_doc_obra_pode(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_doc_obra_pode_apagar(uuid, uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_doc_obra_pode_apagar_objeto(text) TO authenticated, service_role;

-- autor: sempre a conta que grava (só com sessão; o service_role e o SQL ficam como mandarem)
CREATE OR REPLACE FUNCTION public.tg_documents_negocio_autor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND (NEW.entity_type = 'negocio' OR (TG_OP = 'UPDATE' AND OLD.entity_type = 'negocio')) THEN
    IF TG_OP = 'INSERT' THEN NEW.uploaded_by := public.fn_doc_obra_eu();
    ELSE NEW.uploaded_by := OLD.uploaded_by; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_documents_negocio_autor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_documents_negocio_autor ON public.documents;
CREATE TRIGGER trg_documents_negocio_autor BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.tg_documents_negocio_autor();

-- políticas (RESTRICTIVE)
DROP POLICY IF EXISTS documents_negocio_juntar ON public.documents;
DROP POLICY IF EXISTS documents_negocio_mudar ON public.documents;
DROP POLICY IF EXISTS documents_negocio_apagar ON public.documents;
CREATE POLICY documents_negocio_juntar ON public.documents AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (entity_type IS DISTINCT FROM 'negocio' OR (
    public.fn_doc_obra_pode(organization_id, entity_id, 'juntar')
    AND (coalesce(notes, '') NOT ILIKE 'Infraspeak%' OR public.fn_doc_obra_pode(organization_id, entity_id, 'gerir'))));
CREATE POLICY documents_negocio_mudar ON public.documents AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (entity_type IS DISTINCT FROM 'negocio' OR public.fn_doc_obra_pode(organization_id, entity_id, 'gerir'))
  WITH CHECK (entity_type IS DISTINCT FROM 'negocio' OR public.fn_doc_obra_pode(organization_id, entity_id, 'gerir'));
CREATE POLICY documents_negocio_apagar ON public.documents AS RESTRICTIVE FOR DELETE TO authenticated
  USING (entity_type IS DISTINCT FROM 'negocio' OR public.fn_doc_obra_pode_apagar(organization_id, entity_id, uploaded_by, notes));

DROP POLICY IF EXISTS documents_negocio_objeto_apagar ON storage.objects;
CREATE POLICY documents_negocio_objeto_apagar ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id IS DISTINCT FROM 'documents' OR split_part(name, '/', 2) IS DISTINCT FROM 'negocio'
         OR public.fn_doc_obra_pode_apagar_objeto(name));

-- conferir
DO $c$
DECLARE v_n int;
BEGIN
  SELECT count(*) INTO v_n FROM pg_policies WHERE schemaname = 'public' AND tablename = 'documents' AND permissive = 'RESTRICTIVE'
    AND policyname IN ('documents_negocio_juntar', 'documents_negocio_mudar', 'documents_negocio_apagar');
  IF v_n <> 3 THEN RAISE EXCEPTION 'Conferir: faltam políticas em documents (%).', v_n; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'documents_negocio_objeto_apagar') THEN
    RAISE EXCEPTION 'Conferir: falta a política do Storage.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_documents_negocio_autor' AND tgrelid = 'public.documents'::regclass) THEN
    RAISE EXCEPTION 'Conferir: falta o gatilho do autor.';
  END IF;
END $c$;
