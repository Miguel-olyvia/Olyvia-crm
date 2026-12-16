-- ==============================================================================
-- APAGAR-demo-f5.sql — remove os dados de DEMONSTRAÇÃO da Fase 5 BMG (DEMO-f5.sql). Não mexe no esquema.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1.
-- ORDEM entre fases (cada uma depende dos edifícios/pessoas demo da anterior):
--   APAGAR-demo-f5 → APAGAR-demo-f4 → APAGAR-demo-f3 → APAGAR-demo-f2 → APAGAR-demo-fase1.
-- Apaga: acessos ao portal demo (e os seus edifícios e registos), pedidos demo, relatórios demo (itens e envios, em cascata),
-- paragens e fotografias demo, as 2 ocorrências criadas pela demonstração (a do pedido do portal e a corretiva da São Bento,
-- com estimativa e eventos em cascata), os códigos SMS demo e as anotações *_fase_cinco de bmg_demo_registos.
-- Ficheiros no bucket bmg-fotos: a demonstração não carrega nenhum (só um marcador). Se alguém carregou ficheiros em edifícios
-- demo, a verificação no fim lista-os — apagá-los pela app ou pelo painel do Storage (não por SQL).
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $apagar$
DECLARE
  v_us uuid[]; v_ocs uuid[]; v_n int;
BEGIN
  v_us  := ARRAY(SELECT id FROM public.bmg_portal_utilizadores WHERE demo);
  v_ocs := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'bmg_ocorrencias_fase_cinco');

  IF EXISTS (SELECT 1 FROM public.bmg_ocorrencia_material WHERE ocorrencia_id = ANY (v_ocs))
     OR EXISTS (SELECT 1 FROM public.bmg_fatura_extras WHERE ocorrencia_id = ANY (v_ocs)) THEN
    RAISE EXCEPTION 'A1: uma ocorrência da demonstração F5 já tem material ou faturação: tratar à mão antes de apagar.';
  END IF;

  DELETE FROM public.bmg_portal_registos WHERE utilizador_id = ANY (v_us);
  DELETE FROM public.bmg_portal_pedidos WHERE demo OR utilizador_id = ANY (v_us);
  DELETE FROM public.bmg_portal_utilizadores WHERE id = ANY (v_us);          -- bmg_portal_edificios em cascata
  DELETE FROM public.bmg_relatorios WHERE demo;                               -- itens e envios em cascata
  DELETE FROM public.bmg_paragens WHERE demo;
  DELETE FROM public.bmg_fotos WHERE demo;
  UPDATE public.bmg_edificios SET fachadas = '{}'::jsonb WHERE demo AND fachadas <> '{}'::jsonb
     AND NOT EXISTS (SELECT 1 FROM public.bmg_fotos f WHERE f.edificio_id = bmg_edificios.id AND f.tipo = 'fachada');
  DELETE FROM public.bmg_ocorrencias WHERE id = ANY (v_ocs);                 -- estimativas e eventos em cascata
  DELETE FROM public.sms_otp_codes WHERE id IN (SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'sms_otp_codes_fase_cinco');
  DELETE FROM public.bmg_demo_registos WHERE tabela LIKE '%\_fase\_cinco';
  GET DIAGNOSTICS v_n = ROW_COUNT;

  IF EXISTS (SELECT 1 FROM public.bmg_portal_utilizadores WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_relatorios WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_paragens WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_fotos WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE id = ANY (v_ocs)) THEN
    RAISE EXCEPTION 'A2: ficaram dados de demonstração da Fase 5.';
  END IF;
END;
$apagar$;

SELECT jsonb_build_object(
  'portal_demo', (SELECT count(*) FROM public.bmg_portal_utilizadores WHERE demo),
  'relatorios_demo', (SELECT count(*) FROM public.bmg_relatorios WHERE demo),
  'paragens_demo', (SELECT count(*) FROM public.bmg_paragens WHERE demo),
  'registos_f5', (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela LIKE '%\_fase\_cinco'),
  'ficheiros_em_edificios_demo', (SELECT coalesce(jsonb_agg(o.name), '[]'::jsonb) FROM storage.objects o
     WHERE o.bucket_id = 'bmg-fotos' AND split_part(o.name, '/', 2) IN (SELECT id::text FROM public.bmg_edificios WHERE demo))) AS apagar_demo_f5;

COMMIT;
