-- ==============================================================================
-- 20270162020000 — BMG-Services, Fase 3 (3/4): rotina diária dos contratos (renovação automática e fim) (aplicação decidida pelo utilizador a 16/12)
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) a 16/12/2026 pela rhq.ps1, com registo manual (sem db push). Depende de 20270162000000.
-- Sem esta migração, a renovação automática e o fim dos contratos correm sempre que alguém gera as avenças do mês
-- (bmg_gerar_avencas chama bmg_rotina_contratos para os contratos que vai gerar). Com ela, correm também todos os dias às
-- 01:35 UTC, para os prazos do FM, da Agenda e do sino estarem certos mesmo que ninguém abra a Faturação.
-- Usa o pg_cron que já existe na base RH (17 tarefas, ex.: hr-contratos-rotina-diaria 15 1 * * *). Nenhuma tarefa existente
-- é tocada.
-- Reversão: SELECT cron.unschedule('bmg-contratos-rotina-diaria');
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_rotina_contratos(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270162000000.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'G1: falta a extensão pg_cron.';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-contratos-rotina-diaria') THEN
    RAISE EXCEPTION 'G2: a tarefa bmg-contratos-rotina-diaria já existe.';
  END IF;
END;
$guardas$;

SELECT cron.schedule('bmg-contratos-rotina-diaria', '35 1 * * *', $cron$SELECT public.bmg_rotina_contratos(NULL)$cron$);

COMMIT;
