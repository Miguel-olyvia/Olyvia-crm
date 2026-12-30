-- ==============================================================================
-- BMG Services: a referência de cada proposta (30/12/2026)
-- ==============================================================================
--  1. bmg_beta_propostas_numeros: o ano e o número de cada negócio. Dão-se uma só vez e recomeçam em cada ano.
--  2. bmg_beta_propostas.referencia: «BMG 2027/001»; a segunda versão da mesma proposta é «BMG 2027/001-2».
--  3. bmg_beta_proposta_referencia(negócio): a referência que a próxima proposta vai ter, para o PDF sair já com ela antes de se enviar.
--  4. O cliente também a vê (bmg_beta_percurso_interno).
-- Pode correr mais do que uma vez. Precisa do SQL «BMG 61C».
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_trg_proposta_numero()') IS NULL OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_percurso_interno(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr o SQL «BMG 61C».';
  END IF;
END;
$guardas$;

CREATE TABLE IF NOT EXISTS public.bmg_beta_propostas_numeros (
  negocio_id      uuid PRIMARY KEY REFERENCES public.bmg_beta_negocios (id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  ano             integer NOT NULL,
  numero          integer NOT NULL CHECK (numero > 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_propostas_numeros_key UNIQUE (organization_id, ano, numero)
);
ALTER TABLE public.bmg_beta_propostas_numeros ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_propostas_numeros FROM anon, authenticated, PUBLIC;
GRANT ALL ON public.bmg_beta_propostas_numeros TO service_role;

ALTER TABLE public.bmg_beta_propostas ADD COLUMN IF NOT EXISTS referencia text;

CREATE OR REPLACE FUNCTION public.bmg_beta_referencia_texto(p_ano integer, p_numero integer, p_versao integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT 'BMG ' || p_ano || '/' || lpad(p_numero::text, greatest(3, length(p_numero::text)), '0') || CASE WHEN p_versao > 1 THEN '-' || p_versao ELSE '' END
$function$;

/* O número do negócio: o que já tem, ou o seguinte deste ano. */
CREATE OR REPLACE FUNCTION public.bmg_beta_proposta_reservar(p_negocio uuid, p_org uuid)
RETURNS public.bmg_beta_propostas_numeros LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE r public.bmg_beta_propostas_numeros%ROWTYPE; v_ano integer := extract(year FROM now() AT TIME ZONE 'Europe/Lisbon');
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_proposta_numero:' || p_org::text));
  SELECT * INTO r FROM public.bmg_beta_propostas_numeros WHERE negocio_id = p_negocio;
  IF FOUND THEN RETURN r; END IF;
  INSERT INTO public.bmg_beta_propostas_numeros (negocio_id, organization_id, ano, numero)
  SELECT p_negocio, p_org, v_ano, coalesce(max(n.numero), 0) + 1 FROM public.bmg_beta_propostas_numeros n WHERE n.organization_id = p_org AND n.ano = v_ano
  RETURNING * INTO r;
  RETURN r;
END;
$function$;

-- as que já existem ficam com o número que tinham
INSERT INTO public.bmg_beta_propostas_numeros (negocio_id, organization_id, ano, numero)
SELECT p.negocio_id, p.organization_id, extract(year FROM min(p.created_at) AT TIME ZONE 'Europe/Lisbon')::integer, min(p.numero)
  FROM public.bmg_beta_propostas p WHERE p.numero IS NOT NULL GROUP BY 1, 2
ON CONFLICT (negocio_id) DO NOTHING;
UPDATE public.bmg_beta_propostas p SET referencia = public.bmg_beta_referencia_texto(n.ano, n.numero, coalesce(p.versao, 1))
  FROM public.bmg_beta_propostas_numeros n WHERE n.negocio_id = p.negocio_id AND p.referencia IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bmg_beta_propostas_referencia_key ON public.bmg_beta_propostas (organization_id, referencia);

CREATE OR REPLACE FUNCTION public.bmg_beta_trg_proposta_numero()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE r public.bmg_beta_propostas_numeros%ROWTYPE;
BEGIN
  r := public.bmg_beta_proposta_reservar(NEW.negocio_id, NEW.organization_id);
  SELECT coalesce(max(p.versao), 0) + 1 INTO NEW.versao FROM public.bmg_beta_propostas p WHERE p.negocio_id = NEW.negocio_id;
  NEW.numero := r.numero; NEW.referencia := public.bmg_beta_referencia_texto(r.ano, r.numero, NEW.versao);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_proposta_referencia(p_negocio uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_org uuid; r public.bmg_beta_propostas_numeros%ROWTYPE;
BEGIN
  SELECT n.organization_id INTO v_org FROM public.bmg_beta_negocios n WHERE n.id = p_negocio AND n.deleted_at IS NULL;
  IF v_org IS NULL OR public.bmg_beta_pode_editar(v_org) IS NOT TRUE THEN RAISE EXCEPTION 'BMS104: só a BMG Services faz propostas.' USING ERRCODE = '42501'; END IF;
  r := public.bmg_beta_proposta_reservar(p_negocio, v_org);
  RETURN public.bmg_beta_referencia_texto(r.ano, r.numero, (SELECT coalesce(max(p.versao), 0) + 1 FROM public.bmg_beta_propostas p WHERE p.negocio_id = p_negocio)::integer);
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_proposta_reservar(uuid, uuid), public.bmg_beta_trg_proposta_numero(), public.bmg_beta_referencia_texto(integer, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_proposta_referencia(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_proposta_referencia(uuid) TO authenticated, service_role;

-- o cliente vê a referência na página dele
DO $cliente$
DECLARE d text := pg_get_functiondef('public.bmg_beta_percurso_interno(uuid)'::regprocedure); a text := 'jsonb_build_object(''documento'', p.documento,';
BEGIN
  IF position('p.referencia' IN d) > 0 THEN RETURN; END IF;
  IF length(d) - length(replace(d, a, '')) <> length(a) THEN RAISE EXCEPTION 'T1: a página do cliente não está como se esperava.'; END IF;
  EXECUTE replace(d, a, 'jsonb_build_object(''referencia'', p.referencia, ''documento'', p.documento,');
END;
$cliente$;

DO $fim$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bmg_beta_propostas WHERE referencia IS NULL) THEN RAISE EXCEPTION 'F1: há propostas sem referência.'; END IF;
  IF has_function_privilege('anon', 'public.bmg_beta_proposta_referencia(uuid)', 'EXECUTE') OR has_table_privilege('authenticated', 'public.bmg_beta_propostas_numeros', 'SELECT') THEN RAISE EXCEPTION 'F2: permissões a mais.'; END IF;
END;
$fim$;
COMMIT;
SELECT count(*) AS propostas, min(referencia) AS primeira, max(referencia) AS ultima FROM public.bmg_beta_propostas;
