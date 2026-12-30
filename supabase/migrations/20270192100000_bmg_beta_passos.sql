-- ==============================================================================
-- BMG Services: os passos de cada serviço, com avisos, material e fotos (30/12/2026)
-- ==============================================================================
-- O técnico vê na tarefa o que tem de fazer, por ordem, e marca cada passo. Quem gere escreve-os uma vez, na rotina.
--  1. bmg_beta_passos: cada gravação é uma versão nova, que nunca muda nem se apaga. A rotina aponta para a versão em vigor (passos_id).
--  2. Uma tarefa por começar mostra os passos em vigor. No check-in fica com a versão desse momento (bmg_beta_tarefas.passos_id):
--     mudar os passos depois não mexe no que está a ser feito nem no que já se fez.
--  3. bmg_beta_tarefas.passos_feitos: { "id do passo": { "em": hora, "por": conta } }. Só se marca com a tarefa em curso.
--  4. bmg_beta_ativos.fotos: fotografias do equipamento ou do espaço. Os ficheiros ficam no bucket privado bmg-beta, em
--     {empresa}/edificios/{edifício}/levantamento/, com as permissões que já existem (a mãe escreve; quem lá trabalha vê).
-- Um passo: { "id", "texto", "aviso"?, "material"?, "fotos"?: [{ "caminho", "legenda"? }] }. Nunca guardar códigos nem palavras-passe.
-- Pode correr mais do que uma vez. Não apaga nem muda dados.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_rotinas') IS NULL OR to_regclass('public.bmg_beta_tarefas') IS NULL OR to_regclass('public.bmg_beta_ativos') IS NULL
     OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_membro(uuid)') IS NULL
     OR to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NULL OR to_regprocedure('public.bmg_beta_parceiro_do_codigo(text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a estrutura da BMG (rotinas, tarefas e técnicos de fora).';
  END IF;
END;
$guardas$;

-- ---------- 1. O que é uma foto e o que é um passo ----------
CREATE OR REPLACE FUNCTION public.bmg_beta_fotos_validas(p jsonb, p_org uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN jsonb_typeof(p) IS DISTINCT FROM 'array' THEN false
    ELSE jsonb_array_length(p) <= 12 AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p) f
       WHERE jsonb_typeof(f) <> 'object' OR position('..' IN coalesce(f ->> 'caminho', '')) > 0 OR length(coalesce(f ->> 'legenda', '')) > 200
          OR coalesce(f ->> 'caminho', '') !~ ('^' || p_org::text || '/edificios/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/levantamento/[^/]{1,120}$')) END
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_passos_validos(p jsonb, p_org uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN jsonb_typeof(p) IS DISTINCT FROM 'array' THEN false
    ELSE jsonb_array_length(p) BETWEEN 1 AND 60 AND octet_length(p::text) <= 100000
     AND (SELECT count(DISTINCT x ->> 'id') = count(*) FROM jsonb_array_elements(p) x)
     AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p) x
       WHERE jsonb_typeof(x) <> 'object' OR coalesce(x ->> 'id', '') !~ '^[A-Za-z0-9_-]{1,40}$'
          OR length(btrim(coalesce(x ->> 'texto', ''))) NOT BETWEEN 1 AND 800
          OR length(coalesce(x ->> 'aviso', '')) > 400 OR length(coalesce(x ->> 'material', '')) > 300
          OR NOT public.bmg_beta_fotos_validas(coalesce(x -> 'fotos', '[]'::jsonb), p_org)) END
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_fotos_validas(jsonb, uuid), public.bmg_beta_passos_validos(jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_fotos_validas(jsonb, uuid), public.bmg_beta_passos_validos(jsonb, uuid) TO authenticated, service_role;

-- ---------- 2. As versões ----------
CREATE TABLE IF NOT EXISTS public.bmg_beta_passos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  rotina_id        uuid NOT NULL,
  passos           jsonb NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  CONSTRAINT bmg_beta_passos_forma CHECK (public.bmg_beta_passos_validos(passos, organization_id)),
  CONSTRAINT bmg_beta_passos_id_rotina_key UNIQUE (id, rotina_id),
  CONSTRAINT bmg_beta_passos_rotina_fkey FOREIGN KEY (rotina_id, organization_id) REFERENCES public.bmg_beta_rotinas (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS bmg_beta_passos_rotina_idx ON public.bmg_beta_passos (rotina_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bmg_beta_passos_org_idx ON public.bmg_beta_passos (organization_id);
COMMENT ON TABLE public.bmg_beta_passos IS 'BMG: as versões dos passos de cada rotina. Uma versão nunca muda. Nunca guardar códigos nem palavras-passe.';

ALTER TABLE public.bmg_beta_rotinas ADD COLUMN IF NOT EXISTS passos_id uuid NULL;
ALTER TABLE public.bmg_beta_tarefas ADD COLUMN IF NOT EXISTS passos_id uuid NULL;
ALTER TABLE public.bmg_beta_tarefas ADD COLUMN IF NOT EXISTS passos_feitos jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.bmg_beta_ativos  ADD COLUMN IF NOT EXISTS fotos jsonb NOT NULL DEFAULT '[]'::jsonb;
DO $ligacoes$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bmg_beta_rotinas_passos_fkey') THEN
    -- a rotina só aponta para uma versão sua
    ALTER TABLE public.bmg_beta_rotinas ADD CONSTRAINT bmg_beta_rotinas_passos_fkey FOREIGN KEY (passos_id, id) REFERENCES public.bmg_beta_passos (id, rotina_id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bmg_beta_tarefas_passos_fkey') THEN
    ALTER TABLE public.bmg_beta_tarefas ADD CONSTRAINT bmg_beta_tarefas_passos_fkey FOREIGN KEY (passos_id) REFERENCES public.bmg_beta_passos (id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bmg_beta_tarefas_passos_feitos') THEN
    ALTER TABLE public.bmg_beta_tarefas ADD CONSTRAINT bmg_beta_tarefas_passos_feitos CHECK (jsonb_typeof(passos_feitos) = 'object');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bmg_beta_ativos_fotos') THEN
    ALTER TABLE public.bmg_beta_ativos ADD CONSTRAINT bmg_beta_ativos_fotos CHECK (public.bmg_beta_fotos_validas(fotos, organization_id));
  END IF;
END;
$ligacoes$;
CREATE INDEX IF NOT EXISTS bmg_beta_tarefas_passos_idx ON public.bmg_beta_tarefas (passos_id) WHERE passos_id IS NOT NULL;
COMMENT ON COLUMN public.bmg_beta_rotinas.passos_id IS 'A versão dos passos em vigor. Vazio: a rotina não tem passos.';
COMMENT ON COLUMN public.bmg_beta_tarefas.passos_id IS 'A versão dos passos com que a tarefa começou. Não muda mais.';
COMMENT ON COLUMN public.bmg_beta_tarefas.passos_feitos IS 'Os passos marcados: { id do passo: { em, por } }.';
COMMENT ON COLUMN public.bmg_beta_ativos.fotos IS 'Fotografias: [{ caminho, legenda }], no bucket bmg-beta.';

ALTER TABLE public.bmg_beta_passos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_passos FROM anon, PUBLIC, authenticated;
-- só se escreve por bmg_beta_rotina_passos: uma versão gravada não se muda
GRANT SELECT ON public.bmg_beta_passos TO authenticated;
GRANT ALL ON public.bmg_beta_passos TO service_role;
DROP POLICY IF EXISTS bmg_beta_passos_ler ON public.bmg_beta_passos;
-- a mãe; e quem vê a rotina ou uma tarefa que os usa (as regras de leitura dessas tabelas é que decidem)
CREATE POLICY bmg_beta_passos_ler ON public.bmg_beta_passos FOR SELECT TO authenticated
  USING ((public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'))
         OR EXISTS (SELECT 1 FROM public.bmg_beta_rotinas r WHERE r.id = bmg_beta_passos.rotina_id AND r.passos_id = bmg_beta_passos.id)
         OR EXISTS (SELECT 1 FROM public.bmg_beta_tarefas t WHERE t.passos_id = bmg_beta_passos.id));

-- ---------- 3. A tarefa fica com a versão do momento em que começa ----------
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_tarefas_passos()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF (TG_OP = 'INSERT' AND (NEW.passos_id IS NOT NULL OR NEW.passos_feitos <> '{}'::jsonb))
       OR (TG_OP = 'UPDATE' AND (NEW.passos_id IS DISTINCT FROM OLD.passos_id OR NEW.passos_feitos IS DISTINCT FROM OLD.passos_feitos)) THEN
      RAISE EXCEPTION 'BMS105: os passos só se marcam nos botões da tarefa.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.estado = 'em_curso' AND OLD.estado IS DISTINCT FROM 'em_curso' THEN
    NEW.passos_id := (SELECT r.passos_id FROM public.bmg_beta_rotinas r WHERE r.id = NEW.rotina_id);
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_tarefas_passos() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bmg_beta_tarefas_passos ON public.bmg_beta_tarefas;
CREATE TRIGGER bmg_beta_tarefas_passos BEFORE INSERT OR UPDATE ON public.bmg_beta_tarefas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_tarefas_passos();

-- ---------- 4. Ler os passos de uma tarefa ----------
-- Por começar: os que estão em vigor. Depois: os da versão com que começou. Corre com as regras de leitura de quem chama.
CREATE OR REPLACE FUNCTION public.bmg_beta_tarefa_passos(p_tarefa uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT jsonb_build_object('passos', coalesce(p.passos, '[]'::jsonb), 'feitos', t.passos_feitos)
    FROM public.bmg_beta_tarefas t
    LEFT JOIN public.bmg_beta_rotinas r ON r.id = t.rotina_id
    LEFT JOIN public.bmg_beta_passos p ON p.id = CASE WHEN t.estado IN ('por_atribuir', 'atribuida') THEN r.passos_id ELSE t.passos_id END
   WHERE t.id = p_tarefa AND t.deleted_at IS NULL
$function$;

-- ---------- 5. Marcar um passo ----------
CREATE OR REPLACE FUNCTION public.bmg_beta_passo_interno(p_tarefa uuid, p_passo text, p_feito boolean, p_por uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t public.bmg_beta_tarefas;
  v jsonb;
BEGIN
  SELECT * INTO t FROM public.bmg_beta_tarefas WHERE id = p_tarefa AND deleted_at IS NULL FOR UPDATE;
  IF t.estado <> 'em_curso' THEN
    RAISE EXCEPTION 'BMS105: os passos marcam-se com a tarefa em curso.';
  END IF;
  IF p_passo IS NULL OR p_feito IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_passos p, jsonb_array_elements(p.passos) x WHERE p.id = t.passos_id AND x ->> 'id' = p_passo) THEN
    RAISE EXCEPTION 'BMS105: esse passo não é desta tarefa.';
  END IF;
  -- tocar duas vezes não muda a hora em que se fez
  v := CASE WHEN NOT p_feito THEN t.passos_feitos - p_passo
            WHEN t.passos_feitos ? p_passo THEN t.passos_feitos
            ELSE t.passos_feitos || jsonb_build_object(p_passo, jsonb_build_object('em', now(), 'por', p_por)) END;
  UPDATE public.bmg_beta_tarefas SET passos_feitos = v WHERE id = t.id AND passos_feitos IS DISTINCT FROM v;
  RETURN v;
END;
$function$;

-- Quem marca: o próprio técnico, ou quem gere na BMG Services (a mesma regra do check-out).
CREATE OR REPLACE FUNCTION public.bmg_beta_tarefa_passo(p_tarefa uuid, p_passo text, p_feito boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t record;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT x.organization_id, x.tecnico_pessoa_id, x.empresa_responsavel_id INTO t FROM public.bmg_beta_tarefas x WHERE x.id = p_tarefa AND x.deleted_at IS NULL;
  IF NOT FOUND
     OR NOT ((EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                       WHERE pc.pessoa_id = t.tecnico_pessoa_id AND pc.estado = 'activa'
                         AND u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL)
              AND public.bmg_beta_membro(t.empresa_responsavel_id))
             OR public.bmg_beta_pode_editar(t.organization_id)) THEN
    RAISE EXCEPTION 'BMS104: esta tarefa não é sua.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_passo_interno(p_tarefa, p_passo, p_feito, (SELECT auth.uid()));
END;
$function$;

-- O técnico de fora, que entra com a ligação dele: lê e, com p_passo, marca. As fotos não vão: não tem acesso aos ficheiros.
CREATE OR REPLACE FUNCTION public.bmg_beta_parceiro_passos(p_codigo text, p_tarefa uuid, p_passo text DEFAULT NULL, p_feito boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l record;
  v_pessoa uuid;
BEGIN
  SELECT * INTO l FROM public.bmg_beta_parceiro_do_codigo(p_codigo);
  SELECT x.pessoa_id INTO v_pessoa FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = l.tecnico_id;
  IF l.id IS NULL OR v_pessoa IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas t WHERE t.id = p_tarefa AND t.organization_id = l.organization_id AND t.tecnico_pessoa_id = v_pessoa
                       AND t.deleted_at IS NULL AND t.estado IN ('atribuida', 'em_curso', 'concluida')) THEN
    RAISE EXCEPTION 'BMS701: este serviço não é seu, ou a ligação já não está ativa.' USING ERRCODE = '42501';
  END IF;
  IF p_passo IS NOT NULL THEN
    PERFORM public.bmg_beta_passo_interno(p_tarefa, p_passo, p_feito, NULL);
  END IF;
  RETURN (SELECT jsonb_build_object('feitos', q.d -> 'feitos',
                   'passos', coalesce((SELECT jsonb_agg(x - 'fotos' ORDER BY n) FROM jsonb_array_elements(q.d -> 'passos') WITH ORDINALITY y(x, n)), '[]'::jsonb))
            FROM (SELECT public.bmg_beta_tarefa_passos(p_tarefa) AS d) q);
END;
$function$;

-- ---------- 6. Escrever os passos ----------
-- Vale para uma rotina, ou para as iguais feitas por várias pessoas («1 de 2», «2 de 2»). p_base: a versão que se estava a ver na primeira.
-- Uma lista vazia tira os passos. Sem diferenças não se cria outra versão.
CREATE OR REPLACE FUNCTION public.bmg_beta_rotina_passos(p_rotinas uuid[], p_passos jsonb, p_base uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r record;
  v_id uuid;
  v_n integer := 0;
  v_vazio boolean := p_passos IS NULL OR p_passos = '[]'::jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  FOR r IN SELECT x.id, x.organization_id, x.passos_id, p.passos FROM public.bmg_beta_rotinas x LEFT JOIN public.bmg_beta_passos p ON p.id = x.passos_id
            WHERE x.id = ANY (p_rotinas) AND x.deleted_at IS NULL ORDER BY x.id FOR UPDATE OF x
  LOOP
    IF NOT public.bmg_beta_pode_editar(r.organization_id) THEN
      RAISE EXCEPTION 'BMS104: só a BMG Services muda os passos.' USING ERRCODE = '42501';
    END IF;
    IF r.id = p_rotinas[1] AND r.passos_id IS DISTINCT FROM p_base THEN
      RAISE EXCEPTION 'BMS031: outra pessoa mudou estes passos entretanto. Feche e volte a abrir.' USING ERRCODE = '40001';
    END IF;
    IF NOT v_vazio AND NOT public.bmg_beta_passos_validos(p_passos, r.organization_id) THEN
      RAISE EXCEPTION 'BMS032: há um passo por escrever ou demasiado longo.' USING ERRCODE = '23514';
    END IF;
    v_n := v_n + 1;
    IF v_vazio THEN
      UPDATE public.bmg_beta_rotinas SET passos_id = NULL WHERE id = r.id AND passos_id IS NOT NULL;
    ELSIF r.passos IS DISTINCT FROM p_passos THEN
      INSERT INTO public.bmg_beta_passos (organization_id, rotina_id, passos) VALUES (r.organization_id, r.id, p_passos) RETURNING id INTO v_id;
      UPDATE public.bmg_beta_rotinas SET passos_id = v_id WHERE id = r.id;
    END IF;
  END LOOP;
  IF v_n = 0 OR v_n <> cardinality(p_rotinas) THEN
    RAISE EXCEPTION 'BMS104: essa rotina já não existe.' USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_passo_interno(uuid, text, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_tarefa_passos(uuid), public.bmg_beta_tarefa_passo(uuid, text, boolean), public.bmg_beta_rotina_passos(uuid[], jsonb, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_parceiro_passos(text, uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bmg_beta_tarefa_passos(uuid), public.bmg_beta_tarefa_passo(uuid, text, boolean), public.bmg_beta_rotina_passos(uuid[], jsonb, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_parceiro_passos(text, uuid, text, boolean) TO anon, authenticated, service_role;

-- ---------- 7. Verificação ----------
DO $verificar$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bmg_beta_passos'::regclass)
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bmg_beta_passos') <> 1 THEN
    RAISE EXCEPTION 'V1: a tabela bmg_beta_passos não ficou com as regras de acesso certas.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_beta_passos', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_passos', 'INSERT')
     OR has_table_privilege('authenticated', 'public.bmg_beta_passos', 'UPDATE') OR has_table_privilege('authenticated', 'public.bmg_beta_passos', 'DELETE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_passo_interno(uuid, text, boolean, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_tarefa_passo(uuid, text, boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: as permissões dos passos ficaram mais abertas do que deviam.';
  END IF;
END;
$verificar$;
NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'Passos e fotos prontos' AS resultado, (SELECT count(*) FROM public.bmg_beta_passos) AS versoes, (SELECT count(*) FROM public.bmg_beta_rotinas WHERE passos_id IS NOT NULL) AS rotinas_com_passos;
