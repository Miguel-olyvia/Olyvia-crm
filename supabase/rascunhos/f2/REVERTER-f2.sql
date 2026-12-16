-- ==============================================================================
-- REVERTER-f2.sql — reversão das 2 migrações da Fase 2 (20270163000000 e 20270163010000), pela ordem inversa
-- ==============================================================================
-- DESENHO — NÃO APLICAR sem aprovação do utilizador. SÓ base RH (uetjghdkwbywbftedtth), via rhq.ps1.
-- ATENÇÃO: apaga as leads de edifícios e as versões do Método BMG. Exportar antes se houver dados reais.
--   Os edifícios e contratos criados por leads ganhas FICAM (são da carteira); só perdem a ligação à lead
--   (bmg_contratos.oportunidade_id volta a não ter FK e é posto a NULL). Para apagar a demonstração antes: APAGAR-demo-f2.sql.
-- Secções independentes, sempre de baixo para cima: 2 → 1. Nenhum objeto que não seja da F2 é apagado; a F2 não reescreveu
-- nenhuma função existente, por isso não há definições a repor.
-- No fim, retirar os registos de supabase_migrations.schema_migrations (último bloco).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------
-- 2. 20270163010000 — leads de edifícios
-- ------------------------------------------------------------------------------
DO $rev2$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND (p.proname LIKE 'bmg\_op\_%' OR p.proname IN (
              'bmg_guardar_lead', 'bmg_responder_checklist', 'bmg_nao_qualificar', 'bmg_avancar_lead', 'bmg_recuar_lead',
              'bmg_guardar_levantamento', 'bmg_guardar_orcamento_lead', 'bmg_autorizar_margem', 'bmg_guardar_proposta',
              'bmg_apresentar_proposta', 'bmg_marcar_followup', 'bmg_fechar_lead', 'bmg_reabrir_lead', 'bmg_marcar_reativacao',
              'bmg_apagar_lead', 'bmg_ler_leads', 'bmg_ler_lead', 'bmg_ler_orcamento')) LOOP
    EXECUTE format('DROP FUNCTION %s', r.f);
  END LOOP;
END;
$rev2$;
ALTER TABLE public.bmg_contratos DROP CONSTRAINT IF EXISTS bmg_contratos_oportunidade_fkey;
UPDATE public.bmg_contratos SET oportunidade_id = NULL WHERE oportunidade_id IS NOT NULL;
DROP TABLE public.bmg_op_followups, public.bmg_op_propostas, public.bmg_op_orcamentos, public.bmg_op_autorizacoes,
           public.bmg_op_reativacoes, public.bmg_op_historico, public.bmg_lev_fotos, public.bmg_lev_sistemas,
           public.bmg_lev_fm_tarefas, public.bmg_lev_zonas, public.bmg_levantamentos, public.bmg_op_checklist,
           public.bmg_oportunidades, public.bmg_lev_sistema_def, public.bmg_checklist_def;
DELETE FROM public.bmg_contadores WHERE serie = 'LD';

-- ------------------------------------------------------------------------------
-- 1. 20270163000000 — Método BMG
-- ------------------------------------------------------------------------------
DO $rev1$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_metodo_em_vigor', 'bmg_metodo_valores', 'bmg_metodo_pacotes',
              'bmg_metodo_versao_json', 'bmg_criar_versao_metodo', 'bmg_guardar_parametros', 'bmg_guardar_pacotes_def',
              'bmg_validar_metodo', 'bmg_apagar_versao_metodo', 'bmg_ler_metodo') LOOP
    EXECUTE format('DROP FUNCTION %s', r.f);
  END LOOP;
END;
$rev1$;
DROP TABLE public.bmg_pacote_def, public.bmg_metodo_parametros, public.bmg_metodo_versoes, public.bmg_metodo_param_def;

-- ------------------------------------------------------------------------------
-- registos
-- ------------------------------------------------------------------------------
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270163000000', '20270163010000');

DO $verificar$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
              AND c.relname IN ('bmg_oportunidades', 'bmg_metodo_versoes', 'bmg_op_propostas', 'bmg_metodo_param_def'))
     OR EXISTS (SELECT 1 FROM pg_proc WHERE proname IN ('bmg_ler_leads', 'bmg_ler_metodo', 'bmg_op_calcular')) THEN
    RAISE EXCEPTION 'V1: a reversão da F2 ficou incompleta.';
  END IF;
END;
$verificar$;

COMMIT;
