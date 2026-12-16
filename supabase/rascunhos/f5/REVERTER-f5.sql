-- ==============================================================================
-- REVERTER-f5.sql — desfaz a Fase 5 BMG (20270165000000…020000) na base RH — SÓ COM APROVAÇÃO EXPRESSA
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal.
-- APAGA OS DADOS da Fase 5 (acessos e pedidos do portal, registos do portal, relatórios e envios congelados, fotografias e
-- paragens). Correr antes APAGAR-demo-f5.sql se a demonstração foi carregada.
-- O bucket bmg-fotos tem de estar VAZIO (esvaziar no painel do Storage ou pela Storage API; o Supabase recusa apagar ficheiros
-- por SQL). Se não estiver, o script para em R1 sem mudar nada.
-- As ocorrências criadas a partir do portal FICAM (origem 'portal'): são ocorrências reais do edifício. As fachadas guardadas
-- em bmg_edificios.fachadas pelas fotografias são limpas (a maquete volta às texturas geradas).
-- Nenhuma função anterior à F5 foi alterada pela F5, por isso não há nada a repor.
-- No fim: retira as 3 linhas de supabase_migrations.schema_migrations; os ficheiros supabase/migrations/20270165* saem à mão, no git.
-- A Edge Function bmg-portal (se publicada) deve ser apagada: supabase functions delete bmg-portal --project-ref uetjghdkwbywbftedtth
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $r$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'bmg-fotos') THEN
    RAISE EXCEPTION 'R1: o bucket bmg-fotos ainda tem ficheiros: esvaziar pelo painel do Storage antes de reverter.';
  END IF;
END $r$;

-- 3. Fotografias
DROP POLICY IF EXISTS bmg_fotos_ler ON storage.objects;
DROP POLICY IF EXISTS bmg_fotos_criar ON storage.objects;
DROP POLICY IF EXISTS bmg_fotos_apagar ON storage.objects;
DROP POLICY IF EXISTS bmg_fotos_fechado_anon ON storage.objects;
SET LOCAL storage.allow_delete_query = 'true';
DELETE FROM storage.buckets WHERE id = 'bmg-fotos';
UPDATE public.bmg_edificios SET fachadas = '{}'::jsonb
 WHERE fachadas <> '{}'::jsonb AND id IN (SELECT edificio_id FROM public.bmg_fotos WHERE tipo = 'fachada');
DROP TABLE IF EXISTS public.bmg_paragens;
DROP TABLE IF EXISTS public.bmg_fotos;

-- 2. Portal
SELECT cron.unschedule('bmg-portal-retencao-diaria') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-portal-retencao-diaria');
DROP TABLE IF EXISTS public.bmg_portal_registos;
DROP TABLE IF EXISTS public.bmg_portal_pedidos;
DROP TABLE IF EXISTS public.bmg_portal_edificios;
DROP TABLE IF EXISTS public.bmg_portal_utilizadores;

-- 1. Relatório
DROP TABLE IF EXISTS public.bmg_relatorio_envios;
DROP TABLE IF EXISTS public.bmg_relatorio_itens;
DROP TABLE IF EXISTS public.bmg_relatorios;

-- Funções (todas novas da F5)
DO $f$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_trg_relatorio_envio_imutavel', 'bmg_servico_cliente', 'bmg_relatorio_oc', 'bmg_relatorio_calcular',
              'bmg_relatorio_documento', 'bmg_ler_relatorio', 'bmg_ler_relatorios', 'bmg_guardar_relatorio', 'bmg_guardar_item_relatorio',
              'bmg_apagar_item_relatorio', 'bmg_enviar_relatorio', 'bmg_reabrir_relatorio',
              'bmg_portal_sessao', 'bmg_portal_ve_edificio', 'bmg_portal_exigir_edificio', 'bmg_portal_registar', 'bmg_portal_empresa_servico',
              'bmg_portal_criar_ocorrencia', 'bmg_portal_faturas_json', 'bmg_ler_portal_acessos', 'bmg_guardar_portal_utilizador',
              'bmg_suspender_portal_utilizador', 'bmg_revogar_portal_utilizador', 'bmg_portal_preparar_convite', 'bmg_portal_ligar_conta',
              'bmg_portal_tratar_pedido', 'bmg_portal_eu', 'bmg_portal_aceitar_privacidade', 'bmg_portal_ler', 'bmg_portal_pedir',
              'bmg_portal_ler_relatorio', 'bmg_portal_otp_alvo', 'bmg_portal_decidir_estimativa', 'bmg_portal_rgpd_limpar',
              'bmg_fotos_caminho_ok', 'bmg_fotos_pode_escrever', 'bmg_fachada_sync', 'bmg_ler_fotos', 'bmg_garantir_paragens',
              'bmg_guardar_paragem', 'bmg_apagar_paragem', 'bmg_registar_foto', 'bmg_guardar_foto', 'bmg_apagar_foto') LOOP
    EXECUTE format('DROP FUNCTION %s', f.sig);
  END LOOP;
END $f$;

DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270165000000', '20270165010000', '20270165020000');

DO $v$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
              AND (p.proname LIKE 'bmg\_portal\_%' OR p.proname LIKE 'bmg\_fotos\_%' OR p.proname LIKE 'bmg\_%relatorio%'))
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'bmg\_fotos\_%')
     OR EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-fotos') THEN
    RAISE EXCEPTION 'V1: ficaram objetos da Fase 5.';
  END IF;
END $v$;

COMMIT;
