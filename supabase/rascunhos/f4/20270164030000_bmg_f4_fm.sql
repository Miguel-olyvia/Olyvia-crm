-- ==============================================================================
-- 20270164030000 — BMG-Services, Fase 4 (4/5): FM (BMGest) — backlog de intervenções e prazos legais / contratos de prestadores
-- ==============================================================================
-- Desenho: vault/olyvia-edificios/f4-desenho-bd.md. Depende de 20270164010000 (auxiliares bmg_f4_*).
-- As linhas são da DONA do edifício (organization_id = a BMGest). Só a BMGest vê o separador FM (como no protótipo).
--
-- O que cria (só objetos NOVOS):
--  · bmg_fm_backlog: intervenção, espaço, prioridade, horizonte (imediato, 30 dias, 90 dias, 12 meses), estado (planeada,
--    aguarda aprovação, aguarda 3 propostas, aprovada, em curso, concluída), estimativa, data prevista, responsável (RH da
--    BMGest; vazio = o Gestor FM do edifício).
--  · bmg_fm_prazos: prazo legal ou contrato de prestador, entidade, termo e decisão (renovar, renegociar, terminar).
--    «Nada caduca nem renova sem decisão»: sem decisão e termo a ≤ 60 dias = alerta (calculado, não gravado).
--    Os prazos dos contratos-avença (Fase 3) e as inspeções (Fase 1) NÃO se duplicam aqui: lêem-se de bmg_ler_prazos_contratos
--    e de bmg_ler_edificio.
--  · RPC: bmg_guardar_backlog, bmg_apagar_backlog, bmg_guardar_prazo, bmg_decidir_prazo, bmg_apagar_prazo, bmg_ler_fm.
-- Quem pode (na dona): ver bmg.fm.ver · escrever bmg.fm.editar.
-- Reversão: supabase/rascunhos/f4/REVERTER-f4.sql (secção 4).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_f4_exigir(text[], uuid, uuid, text)') IS NULL THEN RAISE EXCEPTION 'G1: falta 20270164010000.'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_fm_backlog', 'bmg_fm_prazos')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_guardar_backlog', 'bmg_apagar_backlog', 'bmg_guardar_prazo',
                                                           'bmg_decidir_prazo', 'bmg_apagar_prazo', 'bmg_ler_fm')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

CREATE TABLE public.bmg_fm_backlog (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL,
  edificio_id           uuid NOT NULL,
  espaco_id             uuid NULL,
  intervencao           text NOT NULL CHECK (length(btrim(intervencao)) BETWEEN 1 AND 300),
  prioridade            text NOT NULL DEFAULT 'media' CHECK (prioridade IN ('alta', 'media', 'baixa')),
  horizonte             text NOT NULL DEFAULT '30_dias' CHECK (horizonte IN ('imediato', '30_dias', '90_dias', '12_meses')),
  estado                text NOT NULL DEFAULT 'planeada'
                          CHECK (estado IN ('planeada', 'aguarda_aprovacao', 'aguarda_3_propostas', 'aprovada', 'em_curso', 'concluida')),
  estimativa            numeric(12,2) NULL CHECK (estimativa IS NULL OR estimativa >= 0),
  data_prevista         date NULL,
  responsavel_pessoa_id uuid NULL,
  concluida_em          date NULL,
  notas                 text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo                  boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NULL,
  updated_by            uuid NULL,
  CONSTRAINT bmg_fm_backlog_concluida CHECK ((estado = 'concluida') = (concluida_em IS NOT NULL)),
  CONSTRAINT bmg_fm_backlog_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_fm_backlog_espaco_fkey FOREIGN KEY (espaco_id, edificio_id)
    REFERENCES public.bmg_espacos(id, edificio_id) ON DELETE SET NULL (espaco_id),
  CONSTRAINT bmg_fm_backlog_responsavel_fkey FOREIGN KEY (responsavel_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (responsavel_pessoa_id)
);
CREATE INDEX bmg_fm_backlog_edificio_idx ON public.bmg_fm_backlog (edificio_id, organization_id);
CREATE INDEX bmg_fm_backlog_aberto_idx ON public.bmg_fm_backlog (data_prevista) WHERE estado <> 'concluida';
CREATE INDEX bmg_fm_backlog_org_idx ON public.bmg_fm_backlog (organization_id);
CREATE INDEX bmg_fm_backlog_espaco_idx ON public.bmg_fm_backlog (espaco_id, edificio_id) WHERE espaco_id IS NOT NULL;
CREATE INDEX bmg_fm_backlog_resp_idx ON public.bmg_fm_backlog (responsavel_pessoa_id, organization_id) WHERE responsavel_pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_fm_backlog IS 'BMG Fase 4: backlog de intervenções FM do edifício (organization_id = a dona, BMGest).';

CREATE TABLE public.bmg_fm_prazos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  tipo             text NOT NULL DEFAULT 'prazo_legal' CHECK (tipo IN ('prazo_legal', 'contrato_prestador')),
  descricao        text NOT NULL CHECK (length(btrim(descricao)) BETWEEN 1 AND 300),
  entidade         text NULL CHECK (entidade IS NULL OR length(entidade) <= 200),
  termo            date NOT NULL,
  decisao          text NULL CHECK (decisao IS NULL OR decisao IN ('renovar', 'renegociar', 'terminar')),
  decidida_em      timestamptz NULL,
  decidida_por     uuid NULL,
  decidida_por_nome text NULL,
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  updated_by       uuid NULL,
  CONSTRAINT bmg_fm_prazos_decisao CHECK ((decisao IS NULL) = (decidida_em IS NULL)),
  CONSTRAINT bmg_fm_prazos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_fm_prazos_edificio_idx ON public.bmg_fm_prazos (edificio_id, organization_id);
CREATE INDEX bmg_fm_prazos_termo_idx ON public.bmg_fm_prazos (termo) WHERE decisao IS NULL;
CREATE INDEX bmg_fm_prazos_org_idx ON public.bmg_fm_prazos (organization_id);
COMMENT ON TABLE public.bmg_fm_prazos IS 'BMG Fase 4: prazos legais e contratos de prestadores do edifício. Sem decisão a ≤ 60 dias do termo = alerta.';

CREATE TRIGGER trg_bmg_fm_backlog_updated_at BEFORE UPDATE ON public.bmg_fm_backlog FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_fm_prazos_updated_at BEFORE UPDATE ON public.bmg_fm_prazos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_fm_backlog_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_fm_backlog
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_fm_prazos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_fm_prazos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_fm_backlog, public.bmg_fm_prazos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_fm_backlog, public.bmg_fm_prazos TO authenticated;
GRANT ALL ON public.bmg_fm_backlog, public.bmg_fm_prazos TO service_role;
ALTER TABLE public.bmg_fm_backlog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_fm_prazos  ENABLE ROW LEVEL SECURITY;
CREATE POLICY bmg_fm_backlog_ler ON public.bmg_fm_backlog AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.fm.ver')));
CREATE POLICY bmg_fm_prazos_ler ON public.bmg_fm_prazos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.fm.ver')));

-- ==============================================================================
-- RPC
-- ==============================================================================
-- p_dados: id (editar) | edificio_id (criar); intervencao, espaco_id, prioridade, horizonte, estado, estimativa, data_prevista,
-- responsavel_pessoa_id, notas.
CREATE FUNCTION public.bmg_guardar_backlog(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_b public.bmg_fm_backlog%ROWTYPE;
  v_e public.bmg_edificios%ROWTYPE;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.fm.editar'], v_e.organization_id, NULL, 'gerir o backlog FM');
    IF nullif(btrim(p ->> 'intervencao'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: a intervenção é obrigatória.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_fm_backlog (organization_id, edificio_id, intervencao, demo, created_by, updated_by)
    VALUES (v_e.organization_id, v_e.id, btrim(p ->> 'intervencao'), v_e.demo, auth.uid(), auth.uid())
    RETURNING id INTO v_id;
    SELECT * INTO v_b FROM public.bmg_fm_backlog WHERE id = v_id;
  ELSE
    SELECT * INTO v_b FROM public.bmg_fm_backlog WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Intervenção não encontrada.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.fm.editar'], v_b.organization_id, NULL, 'gerir o backlog FM');
    IF p ? 'intervencao' AND nullif(btrim(p ->> 'intervencao'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: a intervenção é obrigatória.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p ? 'responsavel_pessoa_id' AND nullif(p ->> 'responsavel_pessoa_id', '') IS NOT NULL
     AND NOT public.bmg_pessoa_ativa((p ->> 'responsavel_pessoa_id')::uuid, v_b.organization_id) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_fm_backlog b SET
    intervencao           = CASE WHEN p ? 'intervencao'   THEN btrim(p ->> 'intervencao') ELSE b.intervencao END,
    espaco_id             = CASE WHEN p ? 'espaco_id'     THEN nullif(p ->> 'espaco_id', '')::uuid ELSE b.espaco_id END,
    prioridade            = CASE WHEN p ? 'prioridade'    THEN coalesce(nullif(p ->> 'prioridade', ''), 'media') ELSE b.prioridade END,
    horizonte             = CASE WHEN p ? 'horizonte'     THEN coalesce(nullif(p ->> 'horizonte', ''), '30_dias') ELSE b.horizonte END,
    estado                = CASE WHEN p ? 'estado'        THEN coalesce(nullif(p ->> 'estado', ''), 'planeada') ELSE b.estado END,
    estimativa            = CASE WHEN p ? 'estimativa'    THEN nullif(p ->> 'estimativa', '')::numeric ELSE b.estimativa END,
    data_prevista         = CASE WHEN p ? 'data_prevista' THEN nullif(p ->> 'data_prevista', '')::date ELSE b.data_prevista END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN nullif(p ->> 'responsavel_pessoa_id', '')::uuid ELSE b.responsavel_pessoa_id END,
    notas                 = CASE WHEN p ? 'notas'         THEN nullif(p ->> 'notas', '') ELSE b.notas END,
    concluida_em          = CASE WHEN (CASE WHEN p ? 'estado' THEN coalesce(nullif(p ->> 'estado', ''), 'planeada') ELSE b.estado END) = 'concluida'
                                 THEN coalesce(b.concluida_em, public.bmg_hoje()) END,
    updated_by            = auth.uid()
  WHERE b.id = v_id;
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_apagar_backlog(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT organization_id INTO v_org FROM public.bmg_fm_backlog WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Intervenção não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.fm.editar'], v_org, NULL, 'gerir o backlog FM');
  DELETE FROM public.bmg_fm_backlog WHERE id = p_id;
END;
$function$;

-- p_dados: id (editar) | edificio_id (criar); tipo, descricao, entidade, termo, notas. A decisão vai por bmg_decidir_prazo
-- (ou aqui, com 'decisao'). Mudar o termo de um prazo decidido limpa a decisão (novo ciclo).
CREATE FUNCTION public.bmg_guardar_prazo(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_z public.bmg_fm_prazos%ROWTYPE;
  v_e public.bmg_edificios%ROWTYPE;
  v_dec text;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.fm.editar'], v_e.organization_id, NULL, 'gerir os prazos FM');
    IF nullif(btrim(p ->> 'descricao'), '') IS NULL OR nullif(p ->> 'termo', '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: descrição e termo são obrigatórios.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.bmg_fm_prazos (organization_id, edificio_id, descricao, termo, demo, created_by, updated_by)
    VALUES (v_e.organization_id, v_e.id, btrim(p ->> 'descricao'), (p ->> 'termo')::date, v_e.demo, auth.uid(), auth.uid())
    RETURNING * INTO v_z;
    v_id := v_z.id;
  ELSE
    SELECT * INTO v_z FROM public.bmg_fm_prazos WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Prazo não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.fm.editar'], v_z.organization_id, NULL, 'gerir os prazos FM');
    IF (p ? 'descricao' AND nullif(btrim(p ->> 'descricao'), '') IS NULL) OR (p ? 'termo' AND nullif(p ->> 'termo', '') IS NULL) THEN
      RAISE EXCEPTION 'BMG005: descrição e termo são obrigatórios.' USING ERRCODE = '22023';
    END IF;
  END IF;
  v_dec := CASE WHEN p ? 'decisao' THEN nullif(p ->> 'decisao', '')
                WHEN p ? 'termo' AND (p ->> 'termo')::date IS DISTINCT FROM v_z.termo THEN NULL
                ELSE v_z.decisao END;
  UPDATE public.bmg_fm_prazos z SET
    tipo        = CASE WHEN p ? 'tipo'      THEN coalesce(nullif(p ->> 'tipo', ''), 'prazo_legal') ELSE z.tipo END,
    descricao   = CASE WHEN p ? 'descricao' THEN btrim(p ->> 'descricao') ELSE z.descricao END,
    entidade    = CASE WHEN p ? 'entidade'  THEN nullif(btrim(p ->> 'entidade'), '') ELSE z.entidade END,
    termo       = CASE WHEN p ? 'termo'     THEN (p ->> 'termo')::date ELSE z.termo END,
    notas       = CASE WHEN p ? 'notas'     THEN nullif(p ->> 'notas', '') ELSE z.notas END,
    decisao     = v_dec,
    decidida_em = CASE WHEN v_dec IS NULL THEN NULL WHEN v_dec IS NOT DISTINCT FROM z.decisao THEN z.decidida_em ELSE now() END,
    decidida_por = CASE WHEN v_dec IS NULL THEN NULL WHEN v_dec IS NOT DISTINCT FROM z.decisao THEN z.decidida_por ELSE auth.uid() END,
    decidida_por_nome = CASE WHEN v_dec IS NULL THEN NULL WHEN v_dec IS NOT DISTINCT FROM z.decisao THEN z.decidida_por_nome ELSE public.bmg_nome_utilizador() END,
    updated_by  = auth.uid()
  WHERE z.id = v_id;
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Decisão de um prazo: 'renovar' | 'renegociar' | 'terminar' | NULL (retirar a decisão). Nota opcional junta-se às notas.
CREATE FUNCTION public.bmg_decidir_prazo(p_id uuid, p_decisao text, p_nota text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_z public.bmg_fm_prazos%ROWTYPE;
BEGIN
  SELECT * INTO v_z FROM public.bmg_fm_prazos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Prazo não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.fm.editar'], v_z.organization_id, NULL, 'decidir prazos FM');
  IF p_decisao IS NOT NULL AND p_decisao NOT IN ('renovar', 'renegociar', 'terminar') THEN
    RAISE EXCEPTION 'BMG005: decisão inválida (renovar, renegociar ou terminar).' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_fm_prazos SET
    decisao = p_decisao,
    decidida_em = CASE WHEN p_decisao IS NULL THEN NULL ELSE now() END,
    decidida_por = CASE WHEN p_decisao IS NULL THEN NULL ELSE auth.uid() END,
    decidida_por_nome = CASE WHEN p_decisao IS NULL THEN NULL ELSE public.bmg_nome_utilizador() END,
    notas = CASE WHEN nullif(btrim(p_nota), '') IS NULL THEN notas
                 ELSE left(coalesce(notas || E'\n', '') || to_char(public.bmg_hoje(), 'DD/MM/YYYY') || ': ' || btrim(p_nota), 2000) END,
    updated_by = auth.uid()
  WHERE id = p_id;
END;
$function$;

CREATE FUNCTION public.bmg_apagar_prazo(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT organization_id INTO v_org FROM public.bmg_fm_prazos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Prazo não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.fm.editar'], v_org, NULL, 'gerir os prazos FM');
  DELETE FROM public.bmg_fm_prazos WHERE id = p_id;
END;
$function$;

-- Separador FM da ficha: gestor FM (nome e telefone de trabalho), backlog e prazos.
CREATE FUNCTION public.bmg_ler_fm(p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_hoje date := public.bmg_hoje();
  v_editar boolean;
  v_bl jsonb; v_pz jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND OR p_edificio NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.bmg_pode('bmg.fm.ver', e.organization_id) THEN
    RETURN jsonb_build_object('edificio_id', p_edificio, 'ver', false);
  END IF;
  v_editar := public.bmg_f4_pode(ARRAY['bmg.fm.editar'], e.organization_id, NULL);
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'intervencao', b.intervencao, 'espaco_id', b.espaco_id, 'espaco_nome', s.nome, 'prioridade', b.prioridade,
           'horizonte', b.horizonte, 'estado', b.estado, 'estimativa', b.estimativa, 'data_prevista', b.data_prevista,
           'atrasada', b.estado <> 'concluida' AND b.data_prevista < v_hoje,
           'responsavel_pessoa_id', coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id),
           'responsavel_nome', public.bmg_pessoa_nome(coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id)),
           'concluida_em', b.concluida_em, 'notas', b.notas)
           ORDER BY (b.estado = 'concluida'), array_position(ARRAY['alta', 'media', 'baixa'], b.prioridade),
                    array_position(ARRAY['imediato', '30_dias', '90_dias', '12_meses'], b.horizonte), b.data_prevista NULLS LAST, b.id), '[]'::jsonb)
    INTO v_bl
    FROM public.bmg_fm_backlog b LEFT JOIN public.bmg_espacos s ON s.id = b.espaco_id
   WHERE b.edificio_id = p_edificio;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', z.id, 'tipo', z.tipo, 'descricao', z.descricao, 'entidade', z.entidade, 'termo', z.termo,
           'dias_ate', z.termo - v_hoje, 'decisao', z.decisao, 'decidida_em', z.decidida_em, 'decidida_por_nome', z.decidida_por_nome,
           'notas', z.notas, 'alerta', z.decisao IS NULL AND z.termo - v_hoje <= 60) ORDER BY z.termo, z.id), '[]'::jsonb)
    INTO v_pz
    FROM public.bmg_fm_prazos z WHERE z.edificio_id = p_edificio;
  RETURN jsonb_build_object(
    'edificio_id', p_edificio, 'ver', true, 'hoje', v_hoje,
    'gestor', jsonb_build_object('pessoa_id', e.gestor_pessoa_id, 'nome', public.bmg_pessoa_nome(e.gestor_pessoa_id),
                                 'telefone', (SELECT p.telefone_trabalho FROM public.pessoas p WHERE p.id = e.gestor_pessoa_id)),
    'backlog', v_bl,
    'backlog_por_concluir', (SELECT count(*) FROM jsonb_array_elements(v_bl) x WHERE x ->> 'estado' <> 'concluida'),
    'prazos', v_pz,
    'prazos_sem_decisao_60', (SELECT count(*) FROM jsonb_array_elements(v_pz) x WHERE (x ->> 'alerta')::boolean),
    'permissoes', jsonb_build_object('editar', v_editar));
END;
$function$;

DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_guardar_backlog', 'bmg_apagar_backlog', 'bmg_guardar_prazo',
                                                         'bmg_decidir_prazo', 'bmg_apagar_prazo', 'bmg_ler_fm') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role, authenticated', r.f);
  END LOOP;
END;
$privs$;

COMMIT;
