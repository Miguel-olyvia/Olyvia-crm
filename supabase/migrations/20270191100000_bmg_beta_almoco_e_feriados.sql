-- =====================================================================================================================
-- 20270191100000 — BMG: o porteiro à hora de almoço e nos feriados (30/12/2026)
-- ---------------------------------------------------------------------------------------------------------------------
-- O orçamento já faz as contas sem isto. Aqui é a agenda: uma rotina que não inclui feriados deixa de marcar tarefas nesses dias, e guarda-se
-- quantos minutos o porteiro pára para almoço. As rotinas que já existem ficam como estão (feriados incluídos, sem pausa).
-- Contam os 13 feriados nacionais. O Carnaval e os municipais não entram. Pode correr-se mais de uma vez.
-- =====================================================================================================================
BEGIN;

DO $g$
BEGIN
  IF to_regclass('public.bmg_beta_rotinas') IS NULL OR to_regclass('public.bmg_beta_tarefas') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas da operação da BMG. Nada foi alterado.';
  END IF;
END;
$g$;

ALTER TABLE public.bmg_beta_rotinas
  ADD COLUMN IF NOT EXISTS feriados  boolean  NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pausa_min smallint NOT NULL DEFAULT 0;
ALTER TABLE public.bmg_beta_rotinas DROP CONSTRAINT IF EXISTS bmg_beta_rotinas_pausa;
ALTER TABLE public.bmg_beta_rotinas ADD CONSTRAINT bmg_beta_rotinas_pausa CHECK (pausa_min BETWEEN 0 AND 240);
COMMENT ON COLUMN public.bmg_beta_rotinas.feriados IS 'Falso: nos feriados nacionais não se marca trabalho.';
COMMENT ON COLUMN public.bmg_beta_rotinas.pausa_min IS 'Os minutos de pausa para almoço dentro da duração. Não são horas pagas.';

-- As mesmas contas de src/lib/bms/feriados.ts (Páscoa pelo cálculo gregoriano de Meeus).
CREATE OR REPLACE FUNCTION public.bmg_beta_e_feriado(p_dia date)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
DECLARE
  y integer := extract(year FROM p_dia)::integer;
  a integer := y % 19; b integer := y / 100; c integer := y % 100;
  h integer; l integer; m integer; v_pascoa date;
BEGIN
  IF to_char(p_dia, 'MM-DD') IN ('01-01', '04-25', '05-01', '06-10', '08-15', '10-05', '11-01', '12-01', '12-08', '12-25') THEN
    RETURN true;
  END IF;
  h := (19 * a + b - b / 4 - (8 * b + 13) / 25 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 19 * l) / 433;
  v_pascoa := make_date(y, (h + l - 7 * m + 90) / 25, (h + l - 7 * m + 33 * ((h + l - 7 * m + 90) / 25) + 19) % 32);
  RETURN p_dia IN (v_pascoa - 2, v_pascoa, v_pascoa + 60);
END;
$function$;

-- Antes de qualquer outra regra das tarefas: a que calha num feriado que a rotina não inclui nem chega a nascer, venha de onde vier.
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_tarefa_feriado()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.origem = 'rotina' AND NEW.rotina_id IS NOT NULL
     AND public.bmg_beta_e_feriado((NEW.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date)
     AND EXISTS (SELECT 1 FROM public.bmg_beta_rotinas r WHERE r.id = NEW.rotina_id AND NOT r.feriados) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS bmg_beta_tarefas_0_feriado ON public.bmg_beta_tarefas;
CREATE TRIGGER bmg_beta_tarefas_0_feriado BEFORE INSERT ON public.bmg_beta_tarefas
  FOR EACH ROW WHEN (NEW.rotina_id IS NOT NULL) EXECUTE FUNCTION public.bmg_beta_trg_tarefa_feriado();

REVOKE ALL ON FUNCTION public.bmg_beta_e_feriado(date), public.bmg_beta_trg_tarefa_feriado() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_e_feriado(date) TO service_role;

DO $v$
BEGIN
  IF (SELECT count(*) FROM generate_series(DATE '2027-01-01', DATE '2027-12-31', INTERVAL '1 day') d WHERE public.bmg_beta_e_feriado(d::date)) <> 13
     OR NOT public.bmg_beta_e_feriado(DATE '2027-03-28') OR NOT public.bmg_beta_e_feriado(DATE '2027-05-27') THEN
    RAISE EXCEPTION 'V1: os feriados de 2027 não batem certo. Nada foi alterado.';
  END IF;
END;
$v$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'BMG 61B: almoço e feriados prontos' AS resultado, count(*) AS rotinas_que_ja_havia FROM public.bmg_beta_rotinas WHERE deleted_at IS NULL;
