-- ==============================================================================
-- BMLar Beta: a planta construída à mão de cada edifício, para o modo «Construir» do 3D (18/12/2026)
-- ==============================================================================
-- No 3D do edifício passa a haver «Construir»: a equipa da BMG Services faz o edifício à mão (salas, paredes, portas, janelas,
-- objetos de um catálogo de modelos genéricos, andares e caves). O que se constrói guarda-se aqui, uma linha por edifício.
--
--  1. Tabela bmg_beta_plantas: o edifício, a empresa, `dados` (o JSON da planta: { v: 1, pisos: [...] }) e `versao`.
--  2. Gatilho bmg_beta_plantas_versao: a versão sobe 1 a cada gravação e o edifício e a empresa não mudam. O ecrã grava com
--     «WHERE versao = a que leu»: se outra pessoa gravou entretanto, a segunda é avisada em vez de apagar o trabalho da primeira.
--  3. RLS, igual aos levantamentos: a mãe lê e escreve (quem pode editar); uma subempresa só lê a dos edifícios que pode ver.
--
-- A posição dos equipamentos continua em bmg_beta_ativos (pos_x, pos_z), como já era.
-- Não muda políticas de outras tabelas, RPC, módulos nem permissões.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_edificios') IS NULL OR to_regclass('public.bmg_beta_levantamentos') IS NULL
     OR to_regprocedure('public.bmg_beta_edificios_visiveis()') IS NULL
     OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL
     OR to_regprocedure('public.bmg_beta_membro(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a estrutura da operação Beta (20270166100000 e 20270168000000).';
  END IF;
  IF to_regclass('public.bmg_beta_plantas') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: a tabela bmg_beta_plantas já existe (esta migração já correu).';
  END IF;
END;
$guardas$;

-- ---------- 1. Tabela ----------
CREATE TABLE public.bmg_beta_plantas (
  edificio_id      uuid PRIMARY KEY,
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  -- a planta: { "v": 1, "pisos": [ { "nivel": 0, "salas": [...], "paredes": [...], "aberturas": [...], "objetos": [...] } ] }
  dados            jsonb NOT NULL,
  versao           integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  updated_by       uuid NULL,
  CONSTRAINT bmg_beta_plantas_dados CHECK (
    jsonb_typeof(dados) = 'object' AND coalesce(jsonb_typeof(dados -> 'pisos'), '') = 'array' AND octet_length(dados::text) <= 2000000),
  CONSTRAINT bmg_beta_plantas_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_plantas_org_idx ON public.bmg_beta_plantas (organization_id);

COMMENT ON TABLE public.bmg_beta_plantas IS
  'BMLar Beta: a planta construída à mão de cada edifício (modo «Construir» do 3D). Uma linha por edifício.';
COMMENT ON COLUMN public.bmg_beta_plantas.versao IS
  'Sobe 1 a cada gravação (gatilho). O ecrã grava com a versão que leu, para duas pessoas não se apagarem uma à outra.';

-- ---------- 2. Gatilhos ----------
CREATE TRIGGER bmg_beta_plantas_updated_at BEFORE UPDATE ON public.bmg_beta_plantas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- SECURITY INVOKER: só mexe na própria linha. Vale para todos (ecrã e editor SQL): a versão sobe sempre.
CREATE FUNCTION public.bmg_beta_trg_plantas_versao()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.versao := 1;
    NEW.created_at := now();
    NEW.created_by := auth.uid();
    NEW.updated_by := NULL;
    RETURN NEW;
  END IF;
  IF NEW.edificio_id IS DISTINCT FROM OLD.edificio_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'BMS030: a planta não muda de edifício nem de empresa.' USING ERRCODE = '23514';
  END IF;
  NEW.versao := OLD.versao + 1;
  NEW.created_at := OLD.created_at;
  NEW.created_by := OLD.created_by;
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_plantas_versao() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_plantas_versao BEFORE INSERT OR UPDATE ON public.bmg_beta_plantas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_plantas_versao();

-- ---------- 3. RLS e permissões ----------
ALTER TABLE public.bmg_beta_plantas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_plantas FROM anon, PUBLIC, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_plantas TO authenticated;
GRANT ALL ON public.bmg_beta_plantas TO service_role;

-- A mãe (com o módulo) lê; a subempresa lê a dos edifícios que pode ver (ativos lá, ou tarefas ou rotinas entregues).
CREATE POLICY bmg_beta_plantas_ler ON public.bmg_beta_plantas FOR SELECT TO authenticated
  USING ((public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR edificio_id IN (SELECT public.bmg_beta_edificios_visiveis()));
-- Só a mãe escreve (quem pode editar). Não há DELETE: para recomeçar, grava-se uma planta vazia.
CREATE POLICY bmg_beta_plantas_criar ON public.bmg_beta_plantas FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_plantas_editar ON public.bmg_beta_plantas FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ---------- 4. Verificação ----------
DO $verificar$
DECLARE
  v_pol integer; v_trg integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relname = 'bmg_beta_plantas' AND c.relkind = 'r' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'V1: a tabela bmg_beta_plantas não ficou criada com RLS.';
  END IF;
  SELECT count(*) INTO v_pol FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bmg_beta_plantas';
  SELECT count(*) INTO v_trg FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
   WHERE NOT t.tgisinternal AND c.relname = 'bmg_beta_plantas';
  IF v_pol <> 3 OR v_trg <> 2 THEN
    RAISE EXCEPTION 'V2: esperava 3 políticas e 2 gatilhos em bmg_beta_plantas, há % e %.', v_pol, v_trg;
  END IF;
  IF has_table_privilege('anon', 'public.bmg_beta_plantas', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_beta_plantas', 'DELETE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_trg_plantas_versao()', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: as permissões de bmg_beta_plantas ficaram mais abertas do que deviam.';
  END IF;
  RAISE NOTICE 'V ok: bmg_beta_plantas com RLS, 3 políticas e 2 gatilhos.';
END;
$verificar$;

COMMIT;
