-- ==============================================================================
-- 20270185100000 — BMG Beta: enviar um contrato novo depois de assinado («BMG 53B», 29/12/2026)
-- ==============================================================================
-- Um contrato já assinado pode ter um erro. O envio já aceitava esse estado; a janela com as condições («BMG 53») é que não.
-- Passa a aceitar. O contrato assinado não se apaga nem se anula: fica nos documentos da pessoa, e o novo pede assinatura nova.
-- Precisa do «BMG 53». Pode correr-se outra vez sem problema. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth).
-- Desfazer: correr a mesma função só com ('aprovada', 'a_aguardar_assinaturas').
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $g$ BEGIN
  IF to_regprocedure('public.hr_contrato_convite(uuid, boolean)') IS NULL THEN RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 53» (contrato de trabalho).'; END IF;
END $g$;

CREATE OR REPLACE FUNCTION public.hr_contrato_convite(p_convite_id uuid, p_trancar boolean)
 RETURNS public.pessoas_convites_admissao LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_c public.pessoas_convites_admissao%ROWTYPE; v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501'; END IF;
  IF p_trancar THEN SELECT * INTO v_c FROM public.pessoas_convites_admissao WHERE id = p_convite_id FOR UPDATE;
  ELSE SELECT * INTO v_c FROM public.pessoas_convites_admissao WHERE id = p_convite_id; END IF;
  IF v_c.id IS NULL OR NOT coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.documentos.emitir', v_c.organization_id), false) THEN
    RAISE EXCEPTION 'nao_encontrado' USING ERRCODE = 'HRA31';
  END IF;
  -- os mesmos estados que rpc_hr_admissao_enviar_contrato aceita
  IF v_c.estado NOT IN ('aprovada', 'a_aguardar_assinaturas', 'assinaturas_concluidas') THEN RAISE EXCEPTION 'estado_invalido' USING ERRCODE = 'HRA38'; END IF;
  RETURN v_c;
END $f$;
REVOKE ALL ON FUNCTION public.hr_contrato_convite(uuid, boolean) FROM PUBLIC, anon, authenticated;
COMMIT;

SELECT 'Pronto: já se pode enviar um contrato novo depois de assinado.' AS resultado;
