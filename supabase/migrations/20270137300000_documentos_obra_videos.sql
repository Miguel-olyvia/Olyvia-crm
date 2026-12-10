-- 20270137300000 documentos_obra_videos
-- 10/12/2026 (Rúben: vídeos do Infraspeak e da obra no separador Documentos, «Sim, as duas»).
-- Os buckets documents e documents-quarantine passam a aceitar vídeo MP4 e QuickTime, até 200 MB por ficheiro.
-- validate-upload confirma o vídeo pelos bytes (caixa «ftyp», sem marcas de imagem/áudio) e copia-o pelo Storage.
-- Os outros tipos continuam limitados a 20 MB pela app (MAX_MB em ficheirosObraDados.ts).
-- O limite global do Storage (Definições do projeto) tem de ser pelo menos 200 MB.

-- cópia do que estava, antes de mudar
CREATE SCHEMA IF NOT EXISTS copias;
CREATE TABLE IF NOT EXISTS copias.storage_buckets_documents_2026_12_10 AS
  SELECT id, file_size_limit, allowed_mime_types, now() AS copiado_em
  FROM storage.buckets WHERE id IN ('documents', 'documents-quarantine');
ALTER TABLE copias.storage_buckets_documents_2026_12_10 ENABLE ROW LEVEL SECURITY;

UPDATE storage.buckets
SET file_size_limit = 209715200,
    allowed_mime_types = (
      SELECT array_agg(DISTINCT m ORDER BY m)
      FROM unnest(coalesce(allowed_mime_types, '{}'::text[]) || ARRAY['video/mp4', 'video/quicktime']) AS m
    )
WHERE id IN ('documents', 'documents-quarantine');

-- verificação
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM storage.buckets
  WHERE id IN ('documents', 'documents-quarantine')
    AND file_size_limit = 209715200
    AND 'video/mp4' = ANY (allowed_mime_types) AND 'video/quicktime' = ANY (allowed_mime_types)
    AND 'application/pdf' = ANY (allowed_mime_types) AND 'image/jpeg' = ANY (allowed_mime_types);
  IF n <> 2 THEN RAISE EXCEPTION 'documentos_obra_videos: esperava 2 buckets atualizados, há %', n; END IF;
END $$;
