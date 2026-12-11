-- ============================================================
-- 20270138300000 desempenho: atualizada_em da obra sempre que o estado muda
-- ============================================================
-- 11/12/2026 (Rúben: «mais de 10 s a carregar as Operações, e ao entrar no Hoje mais 5 s. Não pode.»).
--
-- A página dos negócios passa a guardar no browser as obras que leu e, ao abrir outra vez, lê só as que mudaram desde a última leitura
-- (obra_ler_negocios_desde, 20270125500000: atualizada_em >= desde). A releitura de 20 em 20 segundos já fazia o mesmo.
-- Até aqui só obra_guardar_negocio punha atualizada_em = now(). Uma mudança ao estado_emylia por outro caminho (um SQL de correção,
-- uma função do servidor) ou a ligação de uma obra a um negócio (negocio_id) não mexia em atualizada_em, e quem lê «só o que mudou»
-- não a via.
--
-- O que muda: um gatilho BEFORE INSERT OR UPDATE OF estado_emylia, negocio_id, organization_id em ops_obra põe atualizada_em = now()
-- quando um destes muda de facto (IS DISTINCT FROM). Nada mais: as gravações de obra_guardar_negocio já punham now(), o mesmo valor.
-- Corre depois de ops_obra_historico_mover (os gatilhos BEFORE correm por ordem do nome).
--
-- Cópia antes: não havia gatilho nem função com este nome (conferido abaixo).
-- Reversão (só como migration nova): DROP TRIGGER ops_obra_tocar_atualizada ON public.ops_obra;
-- DROP FUNCTION public.fn_ops_obra_tocar_atualizada(); a página continua a funcionar (como antes deste gatilho).
-- ============================================================
SET lock_timeout = '5s';

DO $g$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.ops_obra'::regclass AND tgname = 'ops_obra_tocar_atualizada') THEN
    RAISE EXCEPTION 'ops_obra_tocar_atualizada já existe: rever antes de aplicar 20270138300000.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'ops_obra' AND column_name = 'atualizada_em') THEN
    RAISE EXCEPTION 'ops_obra sem atualizada_em: rever antes de aplicar 20270138300000.';
  END IF;
END $g$;

CREATE OR REPLACE FUNCTION public.fn_ops_obra_tocar_atualizada() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $f$
BEGIN
  -- 20270138300000: quem lê «só as obras mudadas» (obra_ler_negocios_desde) vê qualquer mudança ao estado ou ao negócio da obra
  IF TG_OP = 'INSERT'
     OR NEW.estado_emylia IS DISTINCT FROM OLD.estado_emylia
     OR NEW.negocio_id IS DISTINCT FROM OLD.negocio_id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    NEW.atualizada_em := now();
  END IF;
  RETURN NEW;
END $f$;

COMMENT ON FUNCTION public.fn_ops_obra_tocar_atualizada() IS 'ops_obra: atualizada_em = now() quando o estado_emylia, o negócio ou a organização mudam (para a leitura do que mudou, obra_ler_negocios_desde). 20270138300000.';
REVOKE ALL ON FUNCTION public.fn_ops_obra_tocar_atualizada() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER ops_obra_tocar_atualizada
  BEFORE INSERT OR UPDATE OF estado_emylia, negocio_id, organization_id ON public.ops_obra
  FOR EACH ROW EXECUTE FUNCTION public.fn_ops_obra_tocar_atualizada();

-- ---------------------------------------------------------------- conferir
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.ops_obra'::regclass AND tgname = 'ops_obra_tocar_atualizada' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'CONFERIR: o gatilho ops_obra_tocar_atualizada não ficou ativo';
  END IF;
END $c$;
