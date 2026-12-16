-- ==============================================================================
-- APAGAR-demo-f2d.sql — remove os dados de DEMONSTRAÇÃO da F2d BMG (DEMO-f2d.sql). Não mexe no esquema.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1.
-- ORDEM entre fases: APAGAR-demo-f2d → APAGAR-demo-f5 → APAGAR-demo-f4 → APAGAR-demo-f3 → APAGAR-demo-f2 → APAGAR-demo-fase1.
-- Apaga: as publicações [DEMO] (de qualquer lead demo), os textos ajustados das leads demo, os códigos SMS das publicações
-- demo, os registos do portal e os acessos que só existem como prospect de leads demo (os acessos da F5, com edifícios,
-- ficam para APAGAR-demo-f5) e as anotações *_doisd de bmg_demo_registos.
-- Fica: o conteúdo congelado das propostas demo (pertence à proposta; sai com APAGAR-demo-f2, em cascata) e as linhas de
-- histórico das leads demo («publicada no portal», «aceite/recusada pelo cliente»), que saem com as leads.
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $apagar$
DECLARE
  v_pubs uuid[]; v_us uuid[];
BEGIN
  v_pubs := ARRAY(SELECT id FROM public.bmg_op_publicacoes WHERE demo);
  -- acessos só de prospect ligados a publicações demo (sem edifícios)
  v_us := ARRAY(SELECT DISTINCT pb.utilizador_id FROM public.bmg_op_publicacoes pb
                 WHERE pb.demo AND NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = pb.utilizador_id));
  DELETE FROM public.sms_otp_codes WHERE reference_type = 'bmg_proposta' AND reference_id = ANY (v_pubs);
  DELETE FROM public.bmg_portal_registos WHERE ref_id = ANY (v_pubs) OR utilizador_id = ANY (v_us);
  DELETE FROM public.bmg_op_publicacoes WHERE id = ANY (v_pubs);
  DELETE FROM public.bmg_portal_utilizadores u WHERE u.id = ANY (v_us)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_op_publicacoes pb WHERE pb.utilizador_id = u.id);
  DELETE FROM public.bmg_op_proposta_textos WHERE demo;
  DELETE FROM public.bmg_demo_registos WHERE tabela LIKE '%\_doisd';

  IF EXISTS (SELECT 1 FROM public.bmg_op_publicacoes WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_op_proposta_textos WHERE demo) THEN
    RAISE EXCEPTION 'A1: ficaram dados de demonstração da F2d.';
  END IF;
END;
$apagar$;

SELECT jsonb_build_object(
  'publicacoes_demo', (SELECT count(*) FROM public.bmg_op_publicacoes WHERE demo),
  'textos_demo', (SELECT count(*) FROM public.bmg_op_proposta_textos WHERE demo),
  'acessos_prospect_sem_publicacao', (SELECT count(*) FROM public.bmg_portal_utilizadores u
     WHERE u.demo AND NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = u.id))) AS apagar_f2d;

COMMIT;
