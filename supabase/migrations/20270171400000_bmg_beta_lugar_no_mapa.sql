-- ==============================================================================
-- 20270171400000 — BMG Beta: o lugar conferido de cada edifício no mapa «Ao vivo» (28/12/2026)
-- ==============================================================================
-- Colunas à parte da latitude e da longitude: por essas mede-se a distância do técnico no check-in, e estes lugares podem ser só da rua.
-- mapa_precisao: porta (na porta ou no próprio edifício), rua (na rua certa) ou zona (sítio exato por confirmar).
-- Se a morada mudar, o lugar deixa de valer e apaga-se sozinho.
-- Não altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_edificios') IS NULL THEN RAISE EXCEPTION 'G1: falta a estrutura da BMG Beta.'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_beta_edificios' AND column_name = 'mapa_latitude') THEN
    RAISE EXCEPTION 'G2: este ficheiro já correu.';
  END IF;
END;
$guardas$;

ALTER TABLE public.bmg_beta_edificios
  ADD COLUMN mapa_latitude  numeric(9, 6) NULL,
  ADD COLUMN mapa_longitude numeric(9, 6) NULL,
  ADD COLUMN mapa_precisao  text NULL,
  ADD COLUMN mapa_concelho  text NULL,
  ADD CONSTRAINT bmg_beta_edificios_mapa_check CHECK (
    (mapa_latitude IS NULL AND mapa_longitude IS NULL AND mapa_precisao IS NULL AND mapa_concelho IS NULL)
    OR (mapa_latitude IS NOT NULL AND mapa_longitude IS NOT NULL AND mapa_precisao IS NOT NULL
        AND mapa_latitude BETWEEN -90 AND 90 AND mapa_longitude BETWEEN -180 AND 180
        AND mapa_precisao IN ('porta', 'rua', 'zona') AND length(coalesce(mapa_concelho, '')) <= 80));

CREATE FUNCTION public.bmg_beta_edificios_largar_lugar() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $f$
BEGIN
  -- quem muda a morada e o lugar ao mesmo tempo sabe o que faz: só se apaga o lugar que ficou da morada antiga
  IF NEW.morada IS DISTINCT FROM OLD.morada AND NEW.mapa_latitude IS NOT DISTINCT FROM OLD.mapa_latitude AND NEW.mapa_longitude IS NOT DISTINCT FROM OLD.mapa_longitude THEN
    NEW.mapa_latitude := NULL; NEW.mapa_longitude := NULL; NEW.mapa_precisao := NULL; NEW.mapa_concelho := NULL;
  END IF;
  RETURN NEW;
END;
$f$;
REVOKE ALL ON FUNCTION public.bmg_beta_edificios_largar_lugar() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_edificios_largar_lugar BEFORE UPDATE OF morada ON public.bmg_beta_edificios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_edificios_largar_lugar();

NOTIFY pgrst, 'reload schema';
COMMIT;
