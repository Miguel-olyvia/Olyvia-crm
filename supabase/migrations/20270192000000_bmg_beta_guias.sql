-- ==============================================================================
-- BMG Services: o guia do posto de cada edifício e quem assiste cada equipamento (30/12/2026)
-- ==============================================================================
-- Quem está numa portaria precisa de saber, no telemóvel, a quem ligar agora, o que fazer numa emergência e as regras dos espaços.
--  1. Tabela bmg_beta_guias: uma linha por edifício, com o JSON do guia em `dados` e uma `versao` que sobe a cada gravação.
--     RLS igual à das plantas: a mãe lê e escreve; uma subempresa só lê o guia dos edifícios que pode ver.
--  2. bmg_beta_ativos.fornecedor_id: a empresa de fora que dá assistência ao equipamento (elevadores, central de incêndio…).
-- Pode correr mais do que uma vez. Não apaga nem muda dados.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_plantas') IS NULL OR to_regclass('public.bmg_beta_fornecedores') IS NULL
     OR to_regprocedure('public.bmg_beta_edificios_visiveis()') IS NULL OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL
     OR to_regprocedure('public.bmg_beta_membro(uuid)') IS NULL OR to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a estrutura da BMG (plantas e fornecedores).';
  END IF;
END;
$guardas$;

-- ---------- 1. O guia ----------
CREATE TABLE IF NOT EXISTS public.bmg_beta_guias (
  edificio_id      uuid PRIMARY KEY,
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  -- { "v": 1, "contactos": [...], "escala": {...}, "situacoes": [...], "dia": [...], "espacos": [...] }
  dados            jsonb NOT NULL,
  versao           integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  updated_by       uuid NULL,
  CONSTRAINT bmg_beta_guias_dados CHECK (jsonb_typeof(dados) = 'object' AND coalesce(dados ->> 'v', '') = '1' AND octet_length(dados::text) <= 200000),
  CONSTRAINT bmg_beta_guias_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS bmg_beta_guias_org_idx ON public.bmg_beta_guias (organization_id);
COMMENT ON TABLE public.bmg_beta_guias IS 'BMG: o guia do posto de cada edifício (a quem ligar, emergências, dia do posto e regras dos espaços). Nunca guardar códigos nem dados de residentes.';

CREATE OR REPLACE FUNCTION public.bmg_beta_trg_guias_versao()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.versao := 1; NEW.created_at := now(); NEW.updated_at := now(); NEW.created_by := auth.uid(); NEW.updated_by := NULL;
    RETURN NEW;
  END IF;
  IF NEW.edificio_id IS DISTINCT FROM OLD.edificio_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'BMS031: o guia não muda de edifício nem de empresa.' USING ERRCODE = '23514';
  END IF;
  NEW.versao := OLD.versao + 1; NEW.created_at := OLD.created_at; NEW.created_by := OLD.created_by; NEW.updated_at := now(); NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_guias_versao() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bmg_beta_guias_versao ON public.bmg_beta_guias;
CREATE TRIGGER bmg_beta_guias_versao BEFORE INSERT OR UPDATE ON public.bmg_beta_guias
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_guias_versao();

ALTER TABLE public.bmg_beta_guias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_guias FROM anon, PUBLIC, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_guias TO authenticated;
GRANT ALL ON public.bmg_beta_guias TO service_role;
DROP POLICY IF EXISTS bmg_beta_guias_ler ON public.bmg_beta_guias;
CREATE POLICY bmg_beta_guias_ler ON public.bmg_beta_guias FOR SELECT TO authenticated
  USING ((public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR edificio_id IN (SELECT public.bmg_beta_edificios_visiveis()));
DROP POLICY IF EXISTS bmg_beta_guias_criar ON public.bmg_beta_guias;
CREATE POLICY bmg_beta_guias_criar ON public.bmg_beta_guias FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
DROP POLICY IF EXISTS bmg_beta_guias_editar ON public.bmg_beta_guias;
CREATE POLICY bmg_beta_guias_editar ON public.bmg_beta_guias FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ---------- 2. Quem assiste o equipamento ----------
ALTER TABLE public.bmg_beta_ativos ADD COLUMN IF NOT EXISTS fornecedor_id uuid NULL;
DO $ligacao$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bmg_beta_ativos_fornecedor_fkey') THEN
    ALTER TABLE public.bmg_beta_ativos ADD CONSTRAINT bmg_beta_ativos_fornecedor_fkey FOREIGN KEY (fornecedor_id, organization_id)
      REFERENCES public.bmg_beta_fornecedores (id, organization_id) ON DELETE RESTRICT;
  END IF;
END;
$ligacao$;
CREATE INDEX IF NOT EXISTS bmg_beta_ativos_fornecedor_idx ON public.bmg_beta_ativos (fornecedor_id) WHERE fornecedor_id IS NOT NULL;
COMMENT ON COLUMN public.bmg_beta_ativos.fornecedor_id IS 'A empresa de fora que dá assistência a este equipamento.';

-- ---------- 3. Verificação ----------
DO $verificar$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bmg_beta_guias'::regclass)
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bmg_beta_guias') <> 3 THEN
    RAISE EXCEPTION 'V1: a tabela bmg_beta_guias não ficou com as regras de acesso certas.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_beta_guias', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_guias', 'DELETE') THEN
    RAISE EXCEPTION 'V2: as permissões de bmg_beta_guias ficaram mais abertas do que deviam.';
  END IF;
END;
$verificar$;
NOTIFY pgrst, 'reload schema';
COMMIT;
