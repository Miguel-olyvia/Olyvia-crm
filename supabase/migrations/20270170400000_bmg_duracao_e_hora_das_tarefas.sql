-- BMG-Services (23/12): duração e hora das tarefas na Agenda operacional (só a base RH; levar na promoção).
--  1) duracao_min e hora_prevista em limpezas, equipamentos (revisões), inspeções, ocorrências e backlog FM; data_prevista nas ocorrências.
--     Sem duração não há hora. As tarefas que já existem ficam sem duração: não se inventa nenhum valor.
--  2) As funções de gravar aceitam os campos novos; as de ler devolvem-nos. Nada muda para quem não os manda.
--  3) bmg_agenda_blocos: a hora e a duração de cada bloco. A ocorrência com dia marcado aparece nesse dia.
--  4) A carga passa a horas (bmg_carga_semana): horas marcadas ÷ horas semanais no RH (40 h se não houver). Uma tarefa ainda sem
--     duração continua a pesar 5 %, como antes. Os prazos FM e de contratos não são trabalho e deixam de contar.
--  5) bmg_mover_bloco: hora e duração em qualquer tarefa; as ocorrências passam a mudar de dia.
--  6) bmg_ler_bloco: o detalhe de uma tarefa (só a quem a tem ou a quem já a pode ver no seu módulo).
-- Reversão: repor as funções de 20270166900000 e anteriores, DROP das 4 funções novas e das colunas.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE r record;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_limpeza_tarefas' AND column_name = 'duracao_min') THEN
    RAISE EXCEPTION 'G1: a duração já existe.';
  END IF;
  -- as funções a substituir, como estavam vivas a 23/12
  FOR r IN SELECT * FROM (VALUES
    ('public.bmg_guardar_tarefa_limpeza(jsonb)', '49872a2b1e96ccf23358bcf3ccafe1a2'),
    ('public.bmg_guardar_backlog(jsonb)', 'a07af86e90824dbe294240d73b1ffb85'),
    ('public.bmg_guardar_equipamento(jsonb)', '6d20e281d75737f268893f8882dcf03b'),
    ('public.bmg_guardar_inspecao(jsonb)', '7ad5333c2e16d50a72a8a130495cabc5'),
    ('public.bmg_criar_ocorrencia(jsonb)', '77fe564990c5a10b095d2186295724bd'),
    ('public.bmg_editar_ocorrencia(uuid, jsonb)', 'b8bf19d1ed755c5f2996ccd7f98ae8a2'),
    ('public.bmg_oc_json(uuid, uuid[], uuid[], uuid[])', '13477c66a4f3881c5b56d42efb8e4ec8'),
    ('public.bmg_ler_limpeza(uuid, integer)', 'b5dbfbda899e0a2ac29d56493b724761'),
    ('public.bmg_ler_fm(uuid)', '9d8cdaed19a93370058704d505667c6d'),
    ('public.bmg_ler_edificio(uuid)', '0f97a6ae02ecc035ec9ed59b4e04f602'),
    ('public.bmg_ler_servicos(uuid)', '853f04f9175336e4340d81ee95dbd0f7'),
    ('public.bmg_agenda_blocos(date, uuid[], boolean)', '14c9c0581d7052ede54ae729c834a819'),
    ('public.bmg_ler_agenda(uuid, date)', 'b689e83b8f5b61725924fd888bca0b22'),
    ('public.bmg_ler_equipas(uuid)', '6890832682adfb48fc9e59d6744fede5'),
    ('public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time without time zone, time without time zone, boolean)', 'c2a46f8c1c1f63b2d66ed9928514b61d')
  ) AS v(f, h) LOOP
    IF md5(pg_get_functiondef(r.f::regprocedure)) <> r.h THEN
      RAISE EXCEPTION 'G2: % mudou desde 23/12: rever antes de substituir.', r.f;
    END IF;
  END LOOP;
END;
$guardas$;

-- 1) colunas
ALTER TABLE public.bmg_limpeza_tarefas ADD COLUMN duracao_min smallint NULL, ADD COLUMN hora_prevista time NULL,
  ADD CONSTRAINT bmg_limpeza_tarefas_duracao CHECK (duracao_min BETWEEN 5 AND 1435),
  ADD CONSTRAINT bmg_limpeza_tarefas_hora CHECK (hora_prevista IS NULL OR duracao_min IS NOT NULL);
ALTER TABLE public.bmg_equipamentos ADD COLUMN duracao_min smallint NULL, ADD COLUMN hora_prevista time NULL,
  ADD CONSTRAINT bmg_equipamentos_duracao CHECK (duracao_min BETWEEN 5 AND 1435),
  ADD CONSTRAINT bmg_equipamentos_hora CHECK (hora_prevista IS NULL OR duracao_min IS NOT NULL);
ALTER TABLE public.bmg_inspecoes ADD COLUMN duracao_min smallint NULL, ADD COLUMN hora_prevista time NULL,
  ADD CONSTRAINT bmg_inspecoes_duracao CHECK (duracao_min BETWEEN 5 AND 1435),
  ADD CONSTRAINT bmg_inspecoes_hora CHECK (hora_prevista IS NULL OR duracao_min IS NOT NULL);
ALTER TABLE public.bmg_fm_backlog ADD COLUMN duracao_min smallint NULL, ADD COLUMN hora_prevista time NULL,
  ADD CONSTRAINT bmg_fm_backlog_duracao CHECK (duracao_min BETWEEN 5 AND 1435),
  ADD CONSTRAINT bmg_fm_backlog_hora CHECK (hora_prevista IS NULL OR duracao_min IS NOT NULL);
ALTER TABLE public.bmg_ocorrencias ADD COLUMN duracao_min smallint NULL, ADD COLUMN hora_prevista time NULL, ADD COLUMN data_prevista date NULL,
  ADD CONSTRAINT bmg_ocorrencias_duracao CHECK (duracao_min BETWEEN 5 AND 1435),
  ADD CONSTRAINT bmg_ocorrencias_hora CHECK (hora_prevista IS NULL OR duracao_min IS NOT NULL);
COMMENT ON COLUMN public.bmg_equipamentos.duracao_min IS 'Duração prevista de uma revisão, em minutos.';
COMMENT ON COLUMN public.bmg_ocorrencias.data_prevista IS 'O dia marcado para tratar a ocorrência (vazio = aparece no dia em que foi registada).';
-- a hora de um só dia também nas limpezas
ALTER TABLE public.bmg_agenda_ajustes DROP CONSTRAINT bmg_agenda_ajustes_horas_so_turno;

-- a hora é da visita: depois de feita a revisão ou a inspeção, a seguinte começa sem hora
CREATE FUNCTION public.bmg_trg_hora_da_visita() RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$ BEGIN NEW.hora_prevista := NULL; RETURN NEW; END; $function$;
REVOKE ALL ON FUNCTION public.bmg_trg_hora_da_visita() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_bmg_equipamentos_20_hora BEFORE UPDATE OF ultima_revisao ON public.bmg_equipamentos FOR EACH ROW
  WHEN (NEW.ultima_revisao IS DISTINCT FROM OLD.ultima_revisao AND NEW.hora_prevista IS NOT DISTINCT FROM OLD.hora_prevista)
  EXECUTE FUNCTION public.bmg_trg_hora_da_visita();
CREATE TRIGGER trg_bmg_inspecoes_20_hora BEFORE UPDATE OF ultima ON public.bmg_inspecoes FOR EACH ROW
  WHEN (NEW.ultima IS DISTINCT FROM OLD.ultima AND NEW.hora_prevista IS NOT DISTINCT FROM OLD.hora_prevista)
  EXECUTE FUNCTION public.bmg_trg_hora_da_visita();

-- 2) gravar e ler: as funções vivas a 23/12, com a duração e a hora

CREATE OR REPLACE FUNCTION public.bmg_guardar_tarefa_limpeza(p_dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_t public.bmg_limpeza_tarefas%ROWTYPE;
  v_e public.bmg_edificios%ROWTYPE;
  v_org uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    IF v_org IS NULL THEN
      SELECT l.organization_id INTO v_org FROM public.bmg_edificio_orgs l
       WHERE l.edificio_id = v_e.id AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date)
       ORDER BY l.desde LIMIT 1;
    END IF;
    IF v_org IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_e.id AND l.organization_id = v_org
                                       AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date)) THEN
      RAISE EXCEPTION 'BMG060: Este edifício não tem uma empresa de limpeza ligada.' USING ERRCODE = '23514';
    END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_org, v_e.organization_id, 'planear a limpeza');
    IF nullif(btrim(p ->> 'tarefa'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: a tarefa é obrigatória.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_limpeza_tarefas (organization_id, edificio_id, tarefa, demo, created_by, updated_by)
    VALUES (v_org, v_e.id, btrim(p ->> 'tarefa'), v_e.demo, auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_t FROM public.bmg_limpeza_tarefas WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa de limpeza não encontrada.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_t.organization_id;
    SELECT * INTO v_e FROM public.bmg_edificios WHERE id = v_t.edificio_id;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_org, v_e.organization_id, 'planear a limpeza');
    IF p ? 'tarefa' AND nullif(btrim(p ->> 'tarefa'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: a tarefa é obrigatória.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p ? 'responsavel_pessoa_id' AND nullif(p ->> 'responsavel_pessoa_id', '') IS NOT NULL
     AND NOT public.bmg_pessoa_ativa((p ->> 'responsavel_pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF p ? 'ultima_em' AND nullif(p ->> 'ultima_em', '') IS NOT NULL AND (p ->> 'ultima_em')::date > public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG005: a última vez não pode ser no futuro.' USING ERRCODE = '22023';
  END IF;

  IF nullif(p ->> 'duracao_min', '') IS NOT NULL AND (p ->> 'duracao_min')::numeric NOT BETWEEN 5 AND 1435 THEN
    RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_limpeza_tarefas t SET
    duracao_min           = CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE t.duracao_min END,
    hora_prevista         = CASE WHEN (CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE t.duracao_min END) IS NULL THEN NULL
                                 WHEN p ? 'hora_prevista' THEN nullif(p ->> 'hora_prevista', '')::time ELSE t.hora_prevista END,
    tarefa                = CASE WHEN p ? 'tarefa'                THEN btrim(p ->> 'tarefa') ELSE t.tarefa END,
    espaco_id             = CASE WHEN p ? 'espaco_id'             THEN nullif(p ->> 'espaco_id', '')::uuid ELSE t.espaco_id END,
    frequencia_dias       = CASE WHEN p ? 'frequencia_dias'       THEN coalesce((p ->> 'frequencia_dias')::smallint, 7) ELSE t.frequencia_dias END,
    ultima_em             = CASE WHEN p ? 'ultima_em'             THEN nullif(p ->> 'ultima_em', '')::date ELSE t.ultima_em END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN nullif(p ->> 'responsavel_pessoa_id', '')::uuid ELSE t.responsavel_pessoa_id END,
    notas                 = CASE WHEN p ? 'notas'                 THEN nullif(p ->> 'notas', '') ELSE t.notas END,
    ativa                 = CASE WHEN p ? 'ativa'                 THEN coalesce((p ->> 'ativa')::boolean, true) ELSE t.ativa END,
    updated_by            = auth.uid()
  WHERE t.id = v_id;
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

CREATE OR REPLACE FUNCTION public.bmg_guardar_backlog(p_dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
  IF nullif(p ->> 'duracao_min', '') IS NOT NULL AND (p ->> 'duracao_min')::numeric NOT BETWEEN 5 AND 1435 THEN
    RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_fm_backlog b SET
    duracao_min           = CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE b.duracao_min END,
    hora_prevista         = CASE WHEN (CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE b.duracao_min END) IS NULL THEN NULL
                                 WHEN p ? 'hora_prevista' THEN nullif(p ->> 'hora_prevista', '')::time ELSE b.hora_prevista END,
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

CREATE OR REPLACE FUNCTION public.bmg_guardar_equipamento(p_dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_q public.bmg_equipamentos%ROWTYPE;
  v_org uuid; v_ed uuid;
  v_c text;
BEGIN
  IF v_id IS NULL THEN
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    v_ed  := nullif(p ->> 'edificio_id', '')::uuid;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar equipamentos');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificios WHERE id = v_ed AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = v_ed AND organization_id = v_org
                      AND (ate IS NULL OR ate >= current_date)) THEN
      RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
    END IF;
    IF nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_equipamentos (organization_id, edificio_id, nome, demo, created_by, updated_by)
    VALUES (v_org, v_ed, btrim(p ->> 'nome'), (SELECT demo FROM public.bmg_edificios WHERE id = v_ed), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_q FROM public.bmg_equipamentos WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_q.organization_id; v_ed := v_q.edificio_id;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar equipamentos');
    IF p ? 'nome' AND nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF p ? 'custo_visita' AND NOT public.bmg_pode('bmg.custos.ver', v_org) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para alterar custos nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF nullif(p ->> 'tecnico_pessoa_id', '') IS NOT NULL AND NOT public.bmg_pessoa_ativa((p ->> 'tecnico_pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF nullif(p ->> 'espaco_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = (p ->> 'espaco_id')::uuid AND edificio_id = v_ed) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF nullif(p ->> 'duracao_min', '') IS NOT NULL AND (p ->> 'duracao_min')::numeric NOT BETWEEN 5 AND 1435 THEN
    RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_equipamentos q SET
    duracao_min       = CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE q.duracao_min END,
    hora_prevista     = CASE WHEN (CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE q.duracao_min END) IS NULL THEN NULL
                                 WHEN p ? 'hora_prevista' THEN nullif(p ->> 'hora_prevista', '')::time ELSE q.hora_prevista END,
    nome              = CASE WHEN p ? 'nome'              THEN btrim(p ->> 'nome') ELSE q.nome END,
    espaco_id         = CASE WHEN p ? 'espaco_id'         THEN nullif(p ->> 'espaco_id', '')::uuid ELSE q.espaco_id END,
    tipo              = CASE WHEN p ? 'tipo'              THEN coalesce(p ->> 'tipo', 'outro') ELSE q.tipo END,
    marca             = CASE WHEN p ? 'marca'             THEN nullif(btrim(p ->> 'marca'), '') ELSE q.marca END,
    ultima_revisao    = CASE WHEN p ? 'ultima_revisao'    THEN nullif(p ->> 'ultima_revisao', '')::date ELSE q.ultima_revisao END,
    proxima_revisao   = CASE WHEN p ? 'proxima_revisao'   THEN nullif(p ->> 'proxima_revisao', '')::date ELSE q.proxima_revisao END,
    estado            = CASE WHEN p ? 'estado'            THEN coalesce(p ->> 'estado', 'operacional') ELSE q.estado END,
    tecnico_pessoa_id = CASE WHEN p ? 'tecnico_pessoa_id' THEN nullif(p ->> 'tecnico_pessoa_id', '')::uuid ELSE q.tecnico_pessoa_id END,
    visitas_ano       = CASE WHEN p ? 'visitas_ano'       THEN (p ->> 'visitas_ano')::smallint ELSE q.visitas_ano END,
    subcontratado     = CASE WHEN p ? 'subcontratado'     THEN coalesce((p ->> 'subcontratado')::boolean, false) ELSE q.subcontratado END,
    custo_visita      = CASE WHEN p ? 'custo_visita'      THEN (p ->> 'custo_visita')::numeric ELSE q.custo_visita END,
    notas             = CASE WHEN p ? 'notas'             THEN nullif(p ->> 'notas', '') ELSE q.notas END,
    updated_by        = auth.uid()
  WHERE q.id = v_id;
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

CREATE OR REPLACE FUNCTION public.bmg_guardar_inspecao(p_dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_i public.bmg_inspecoes%ROWTYPE;
  v_org uuid; v_ed uuid;
  v_c text;
BEGIN
  IF v_id IS NULL THEN
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    v_ed  := nullif(p ->> 'edificio_id', '')::uuid;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar inspeções');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificios WHERE id = v_ed AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = v_ed AND organization_id = v_org
                      AND (ate IS NULL OR ate >= current_date)) THEN
      RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
    END IF;
    IF nullif(btrim(p ->> 'tipo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: tipo é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_inspecoes (organization_id, edificio_id, tipo, demo, created_by, updated_by)
    VALUES (v_org, v_ed, btrim(p ->> 'tipo'), (SELECT demo FROM public.bmg_edificios WHERE id = v_ed), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_i FROM public.bmg_inspecoes WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Inspeção não encontrada.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_i.organization_id; v_ed := v_i.edificio_id;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar inspeções');
    IF p ? 'tipo' AND nullif(btrim(p ->> 'tipo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: tipo é obrigatório.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF nullif(p ->> 'tecnico_pessoa_id', '') IS NOT NULL AND NOT public.bmg_pessoa_ativa((p ->> 'tecnico_pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF nullif(p ->> 'equipamento_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = (p ->> 'equipamento_id')::uuid AND edificio_id = v_ed) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF nullif(p ->> 'duracao_min', '') IS NOT NULL AND (p ->> 'duracao_min')::numeric NOT BETWEEN 5 AND 1435 THEN
    RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_inspecoes i SET
    duracao_min        = CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE i.duracao_min END,
    hora_prevista      = CASE WHEN (CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE i.duracao_min END) IS NULL THEN NULL
                                 WHEN p ? 'hora_prevista' THEN nullif(p ->> 'hora_prevista', '')::time ELSE i.hora_prevista END,
    tipo               = CASE WHEN p ? 'tipo'               THEN btrim(p ->> 'tipo') ELSE i.tipo END,
    equipamento_id     = CASE WHEN p ? 'equipamento_id'     THEN nullif(p ->> 'equipamento_id', '')::uuid ELSE i.equipamento_id END,
    entidade_inspetora = CASE WHEN p ? 'entidade_inspetora' THEN nullif(btrim(p ->> 'entidade_inspetora'), '') ELSE i.entidade_inspetora END,
    ultima             = CASE WHEN p ? 'ultima'             THEN nullif(p ->> 'ultima', '')::date ELSE i.ultima END,
    validade           = CASE WHEN p ? 'validade'           THEN nullif(p ->> 'validade', '')::date ELSE i.validade END,
    tecnico_pessoa_id  = CASE WHEN p ? 'tecnico_pessoa_id'  THEN nullif(p ->> 'tecnico_pessoa_id', '')::uuid ELSE i.tecnico_pessoa_id END,
    notas              = CASE WHEN p ? 'notas'              THEN nullif(p ->> 'notas', '') ELSE i.notas END,
    updated_by         = auth.uid()
  WHERE i.id = v_id;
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

CREATE OR REPLACE FUNCTION public.bmg_criar_ocorrencia(p_dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_ed public.bmg_edificios%ROWTYPE;
  v_org uuid := nullif(p ->> 'organization_id', '')::uuid;
  v_id uuid;
  v_ano integer := extract(year FROM (now() AT TIME ZONE 'Europe/Lisbon'))::integer;
  v_num text;
  v_resp uuid := nullif(p ->> 'responsavel_pessoa_id', '')::uuid;
  v_eq uuid := nullif(p ->> 'equipamento_id', '')::uuid;
  v_esp uuid := nullif(p ->> 'espaco_id', '')::uuid;
  v_criada timestamptz := coalesce(nullif(p ->> 'criada_em', '')::timestamptz, now());
  v_c text;
BEGIN
  SELECT * INTO v_ed FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_org IS NULL THEN RAISE EXCEPTION 'BMG005: organization_id é obrigatório.' USING ERRCODE = '22023'; END IF;
  -- permissão: criar na executora, ou criar na dona do edifício (FM/concierge despacha para as ligadas)
  IF public.bmg_pode('bmg.ocorrencias.criar', v_org) THEN
    PERFORM public.bmg_exigir('bmg.ocorrencias.criar', v_org, 'criar ocorrências');
  ELSE
    PERFORM public.bmg_exigir('bmg.ocorrencias.criar', v_ed.organization_id, 'criar ocorrências');
    IF NOT public.org_modulo_ativo(v_org, 'bmg_edificios') THEN
      RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_ed.id AND l.organization_id = v_org
                    AND (l.ate IS NULL OR l.ate >= current_date)) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  IF nullif(btrim(p ->> 'titulo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: titulo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF v_criada > now() + interval '5 minutes' OR v_criada < now() - interval '1 year' THEN
    RAISE EXCEPTION 'BMG005: criada_em não pode ser futura nem ter mais de um ano.' USING ERRCODE = '22023';
  END IF;
  IF v_resp IS NOT NULL AND NOT public.bmg_pessoa_ativa(v_resp, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF v_esp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = v_esp AND edificio_id = v_ed.id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_eq IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = v_eq AND edificio_id = v_ed.id AND organization_id = v_org) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF nullif(p ->> 'duracao_min', '') IS NOT NULL AND (p ->> 'duracao_min')::numeric NOT BETWEEN 5 AND 1435 THEN
    RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.bmg_oc_validar_detalhe(p, v_criada);                                                    -- 166300

  v_num := 'OC-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'OC', v_ano)::text, 4, '0');
  INSERT INTO public.bmg_ocorrencias (organization_id, edificio_id, numero, espaco_id, equipamento_id, titulo, descricao, tipo,
                                      prioridade, origem, responsavel_pessoa_id, responsavel_nome, criada_em, sla_horas,
                                      fora_contrato, orcamento_extra, demo, created_by, updated_by,
                                      reportado_por_nome, reportado_por_fracao, reportado_por_contacto, detetada_em,   -- 166300
                                      categoria, afeta_residentes, risco_seguranca, edificio_parado, acesso, acesso_notas,
                                      duracao_min, data_prevista, hora_prevista)  -- 166300
  VALUES (v_org, v_ed.id, v_num, v_esp, v_eq, btrim(p ->> 'titulo'), nullif(p ->> 'descricao', ''),
          coalesce(nullif(p ->> 'tipo', ''), 'pedido'), coalesce(nullif(p ->> 'prioridade', ''), 'media'),
          coalesce(nullif(p ->> 'origem', ''), 'equipa'), v_resp,
          (SELECT coalesce(nullif(btrim(pp.nome_completo), ''), btrim(pp.primeiro_nome || ' ' || pp.apelido))
             FROM public.pessoas pp WHERE pp.id = v_resp AND pp.organization_id = v_org),
          v_criada, nullif(p ->> 'sla_horas', '')::smallint, coalesce((p ->> 'fora_contrato')::boolean, false),
          coalesce((p ->> 'orcamento_extra')::numeric, 0), v_ed.demo, auth.uid(), auth.uid(),
          nullif(btrim(p ->> 'reportado_por_nome'), ''), nullif(btrim(p ->> 'reportado_por_fracao'), ''),       -- 166300
          nullif(btrim(p ->> 'reportado_por_contacto'), ''), nullif(p ->> 'detetada_em', '')::timestamptz,     -- 166300
          nullif(p ->> 'categoria', ''), coalesce((p ->> 'afeta_residentes')::boolean, false),                 -- 166300
          coalesce((p ->> 'risco_seguranca')::boolean, false), coalesce((p ->> 'edificio_parado')::boolean, false),  -- 166300
          nullif(p ->> 'acesso', ''), nullif(btrim(p ->> 'acesso_notas'), ''),
          nullif(p ->> 'duracao_min', '')::smallint, nullif(p ->> 'data_prevista', '')::date,
          CASE WHEN nullif(p ->> 'duracao_min', '') IS NOT NULL THEN nullif(p ->> 'hora_prevista', '')::time END)                                 -- 166300
  RETURNING id INTO v_id;
  PERFORM public.bmg_evento(v_id, 'criada', 'Ocorrência registada: ' || btrim(p ->> 'titulo'));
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

CREATE OR REPLACE FUNCTION public.bmg_editar_ocorrencia(p_id uuid, p_dados jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  o public.bmg_ocorrencias%ROWTYPE;
  v_resp uuid;
  v_c text;
BEGIN
  SELECT * INTO o FROM public.bmg_ocorrencias WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ocorrência não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.ocorrencias.editar', o.organization_id, 'editar ocorrências');
  IF p ?| ARRAY['edificio_id', 'organization_id', 'criada_em', 'estado'] THEN
    RAISE EXCEPTION 'BMG005: edificio_id, organization_id, criada_em e estado não se alteram aqui.' USING ERRCODE = '22023';
  END IF;
  IF p ? 'titulo' AND nullif(btrim(p ->> 'titulo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: titulo é obrigatório.' USING ERRCODE = '22023'; END IF;
  v_resp := nullif(p ->> 'responsavel_pessoa_id', '')::uuid;
  IF v_resp IS NOT NULL AND NOT public.bmg_pessoa_ativa(v_resp, o.organization_id) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF nullif(p ->> 'espaco_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = (p ->> 'espaco_id')::uuid AND edificio_id = o.edificio_id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF nullif(p ->> 'equipamento_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = (p ->> 'equipamento_id')::uuid
                        AND edificio_id = o.edificio_id AND organization_id = o.organization_id) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM public.bmg_oc_validar_detalhe(p, o.criada_em);                                                 -- 166300
  IF nullif(p ->> 'duracao_min', '') IS NOT NULL AND (p ->> 'duracao_min')::numeric NOT BETWEEN 5 AND 1435 THEN
    RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_ocorrencias x SET
    duracao_min           = CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE x.duracao_min END,
    hora_prevista         = CASE WHEN (CASE WHEN p ? 'duracao_min' THEN nullif(p ->> 'duracao_min', '')::smallint ELSE x.duracao_min END) IS NULL THEN NULL
                                 WHEN p ? 'hora_prevista' THEN nullif(p ->> 'hora_prevista', '')::time ELSE x.hora_prevista END,
    data_prevista         = CASE WHEN p ? 'data_prevista'   THEN nullif(p ->> 'data_prevista', '')::date ELSE x.data_prevista END,
    titulo                = CASE WHEN p ? 'titulo'          THEN btrim(p ->> 'titulo') ELSE x.titulo END,
    descricao             = CASE WHEN p ? 'descricao'       THEN nullif(p ->> 'descricao', '') ELSE x.descricao END,
    espaco_id             = CASE WHEN p ? 'espaco_id'       THEN nullif(p ->> 'espaco_id', '')::uuid ELSE x.espaco_id END,
    equipamento_id        = CASE WHEN p ? 'equipamento_id'  THEN nullif(p ->> 'equipamento_id', '')::uuid ELSE x.equipamento_id END,
    tipo                  = CASE WHEN p ? 'tipo'            THEN coalesce(nullif(p ->> 'tipo', ''), 'pedido') ELSE x.tipo END,
    prioridade            = CASE WHEN p ? 'prioridade'      THEN coalesce(nullif(p ->> 'prioridade', ''), 'media') ELSE x.prioridade END,
    origem                = CASE WHEN p ? 'origem'          THEN coalesce(nullif(p ->> 'origem', ''), 'equipa') ELSE x.origem END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN v_resp ELSE x.responsavel_pessoa_id END,
    responsavel_nome      = CASE WHEN p ? 'responsavel_pessoa_id'
                                 THEN (SELECT coalesce(nullif(btrim(pp.nome_completo), ''), btrim(pp.primeiro_nome || ' ' || pp.apelido))
                                         FROM public.pessoas pp WHERE pp.id = v_resp AND pp.organization_id = x.organization_id)
                                 ELSE x.responsavel_nome END,
    sla_horas             = CASE WHEN p ? 'sla_horas'       THEN nullif(p ->> 'sla_horas', '')::smallint ELSE x.sla_horas END,
    fora_contrato         = CASE WHEN p ? 'fora_contrato'   THEN coalesce((p ->> 'fora_contrato')::boolean, false) ELSE x.fora_contrato END,
    orcamento_extra       = CASE WHEN p ? 'orcamento_extra' THEN coalesce((p ->> 'orcamento_extra')::numeric, 0) ELSE x.orcamento_extra END,
    reportado_por_nome     = CASE WHEN p ? 'reportado_por_nome'     THEN nullif(btrim(p ->> 'reportado_por_nome'), '') ELSE x.reportado_por_nome END,         -- 166300
    reportado_por_fracao   = CASE WHEN p ? 'reportado_por_fracao'   THEN nullif(btrim(p ->> 'reportado_por_fracao'), '') ELSE x.reportado_por_fracao END,     -- 166300
    reportado_por_contacto = CASE WHEN p ? 'reportado_por_contacto' THEN nullif(btrim(p ->> 'reportado_por_contacto'), '') ELSE x.reportado_por_contacto END, -- 166300
    detetada_em            = CASE WHEN p ? 'detetada_em'      THEN nullif(p ->> 'detetada_em', '')::timestamptz ELSE x.detetada_em END,                   -- 166300
    categoria              = CASE WHEN p ? 'categoria'        THEN nullif(p ->> 'categoria', '') ELSE x.categoria END,                                    -- 166300
    afeta_residentes       = CASE WHEN p ? 'afeta_residentes' THEN coalesce((p ->> 'afeta_residentes')::boolean, false) ELSE x.afeta_residentes END,      -- 166300
    risco_seguranca        = CASE WHEN p ? 'risco_seguranca'  THEN coalesce((p ->> 'risco_seguranca')::boolean, false) ELSE x.risco_seguranca END,        -- 166300
    edificio_parado        = CASE WHEN p ? 'edificio_parado'  THEN coalesce((p ->> 'edificio_parado')::boolean, false) ELSE x.edificio_parado END,        -- 166300
    acesso                 = CASE WHEN p ? 'acesso'           THEN nullif(p ->> 'acesso', '') ELSE x.acesso END,                                          -- 166300
    acesso_notas           = CASE WHEN p ? 'acesso_notas'     THEN nullif(btrim(p ->> 'acesso_notas'), '') ELSE x.acesso_notas END,                       -- 166300
    updated_by            = auth.uid()
  WHERE x.id = p_id;
  PERFORM public.bmg_evento(p_id, 'editada', 'Ocorrência alterada', jsonb_build_object('campos', (SELECT jsonb_agg(k) FROM jsonb_object_keys(p) k)));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_oc_json(p_id uuid, p_editar uuid[], p_executar uuid[], p_aprovar uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'edificio_id', o.edificio_id, 'edificio_nome', e.nome,
    'organization_id', o.organization_id, 'empresa', public.bmg_nome_curto(o.organization_id),
    'espaco_id', o.espaco_id, 'espaco_nome', s.nome, 'equipamento_id', o.equipamento_id, 'equipamento_nome', q.nome,
    'titulo', o.titulo, 'descricao', o.descricao, 'tipo', o.tipo, 'prioridade', o.prioridade, 'estado', o.estado,
    'origem', o.origem, 'responsavel_pessoa_id', o.responsavel_pessoa_id, 'responsavel_nome', o.responsavel_nome,
    'criada_em', o.criada_em, 'resolvida_em', o.resolvida_em, 'sla_horas', o.sla_horas,
    'sla_limite', CASE WHEN o.sla_horas IS NULL THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END,
    'fora_contrato', o.fora_contrato, 'orcamento_extra', o.orcamento_extra,
    -- F3: extra faturado (data de emissão e número da fatura registada; NULL = por faturar)
    'extra_faturado_em', xf.data_emissao, 'extra_fatura_numero', xf.numero, 'extra_faturado_valor', xf.valor,
    'estimativa', (SELECT jsonb_build_object('id', x.id, 'versao', x.versao, 'valor', x.valor, 'estado', x.estado,
                                             'enviada_em', x.enviada_em, 'decidida_em', x.decidida_em)
                     FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id ORDER BY x.versao DESC LIMIT 1),
    'material_n', (SELECT count(*) FROM public.bmg_ocorrencia_material m WHERE m.ocorrencia_id = o.id),
    'pode_editar', o.organization_id = ANY (p_editar),
    'pode_executar', o.organization_id = ANY (p_executar) OR o.organization_id = ANY (p_editar),
    'pode_aprovar', o.tipo = 'corretiva' AND (o.organization_id = ANY (p_aprovar) OR e.organization_id = ANY (p_aprovar))
                    AND coalesce((SELECT x.estado FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id
                                   ORDER BY x.versao DESC LIMIT 1) = 'enviada', false))
  -- 166300: detalhe da ocorrência (o contacto de quem reportou só a quem executa/edita na executora)
  || jsonb_build_object(
    'reportado_por_nome', o.reportado_por_nome, 'reportado_por_fracao', o.reportado_por_fracao,
    'reportado_por_contacto', CASE WHEN o.organization_id = ANY (p_executar) OR o.organization_id = ANY (p_editar)
                                   THEN o.reportado_por_contacto END,
    'duracao_min', o.duracao_min, 'data_prevista', o.data_prevista, 'hora_prevista', to_char(o.hora_prevista, 'HH24:MI'),
    'detetada_em', o.detetada_em, 'categoria', o.categoria,
    'afeta_residentes', o.afeta_residentes, 'risco_seguranca', o.risco_seguranca, 'edificio_parado', o.edificio_parado,
    'acesso', o.acesso, 'acesso_notas', o.acesso_notas,
    'fotos_n', (SELECT count(*) FROM public.bmg_ocorrencia_fotos fo WHERE fo.ocorrencia_id = o.id),
    'validacao', o.validacao, 'validado_por_nome', o.validado_por_nome, 'validado_em', o.validado_em, 'motivo_correcao', o.motivo_correcao)
  FROM public.bmg_ocorrencias o
  JOIN public.bmg_edificios e ON e.id = o.edificio_id
  LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id
  LEFT JOIN public.bmg_equipamentos q ON q.id = o.equipamento_id
  LEFT JOIN LATERAL (SELECT f.data_emissao, f.numero, fx.valor
                       FROM public.bmg_fatura_extras fx JOIN public.bmg_faturas f ON f.id = fx.fatura_id
                      WHERE fx.ocorrencia_id = o.id AND fx.estado = 'faturado' LIMIT 1) xf ON true
  WHERE o.id = p_id
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_limpeza(p_edificio uuid, p_dias integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_hoje date := public.bmg_hoje();
  v_dias integer := least(greatest(coalesce(p_dias, 14), 1), 60);
  v_dono_ver boolean;
  v_ver uuid[];
  v_lig uuid[];
  v_editar uuid[]; v_registar uuid[];
  v_t jsonb; v_faixa jsonb; v_reg jsonb; v_res jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND OR p_edificio NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_dono_ver := public.bmg_pode('bmg.limpeza.ver', e.organization_id);
  v_ver := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'));
  v_lig := ARRAY(SELECT l.organization_id FROM public.bmg_edificio_orgs l
                  WHERE l.edificio_id = p_edificio AND l.papel = 'limpeza' AND (l.ate IS NULL OR l.ate >= current_date));
  v_editar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], x, e.organization_id));
  v_registar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], x, e.organization_id));

  WITH t AS (
    SELECT lt.*, CASE WHEN lt.ultima_em IS NULL THEN v_hoje ELSE lt.ultima_em + lt.frequencia_dias END AS prox
      FROM public.bmg_limpeza_tarefas lt
     WHERE lt.edificio_id = p_edificio AND lt.ativa AND (v_dono_ver OR lt.organization_id = ANY (v_ver))
  )
  SELECT
    coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'organization_id', t.organization_id, 'empresa', public.bmg_nome_curto(t.organization_id),
      'tarefa', t.tarefa, 'espaco_id', t.espaco_id, 'espaco_nome', s.nome, 'frequencia_dias', t.frequencia_dias,
      'duracao_min', t.duracao_min, 'hora_prevista', to_char(t.hora_prevista, 'HH24:MI'),
      'ultima_em', t.ultima_em, 'proxima_em', t.prox, 'dias_ate', t.prox - v_hoje,
      'estado', CASE WHEN t.prox < v_hoje THEN 'atraso' WHEN t.prox = v_hoje THEN 'hoje' ELSE 'em_dia' END,
      'dias_atraso', greatest(v_hoje - t.prox, 0),
      'responsavel_pessoa_id', t.responsavel_pessoa_id, 'responsavel_nome', public.bmg_pessoa_nome(t.responsavel_pessoa_id),
      'notas', t.notas, 'feita_hoje', t.ultima_em = v_hoje,
      'registo_hoje_id', (SELECT r.id FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = t.id AND r.feita_em = v_hoje AND r.anulado_em IS NULL),
      'pode_editar', t.organization_id = ANY (v_editar), 'pode_registar', t.organization_id = ANY (v_registar), 'ultimo_registo', public.bmg_val_ultimo_registo('limpeza', t.id))
      ORDER BY t.prox, t.tarefa, t.id), '[]'::jsonb),
    jsonb_build_object('total', count(*), 'atraso', count(*) FILTER (WHERE t.prox < v_hoje),
                       'hoje', count(*) FILTER (WHERE t.prox = v_hoje), 'em_dia', count(*) FILTER (WHERE t.prox > v_hoje),
                       'feitas_hoje', count(*) FILTER (WHERE t.ultima_em = v_hoje)),
    (SELECT jsonb_agg(jsonb_build_object('dia', d::date, 'hoje', d::date = v_hoje,
                                         'n', (SELECT count(*) FROM t t2 WHERE t2.prox = d::date)) ORDER BY d)
       FROM generate_series(v_hoje, v_hoje + v_dias - 1, interval '1 day') d)
    INTO v_t, v_res, v_faixa
    FROM t LEFT JOIN public.bmg_espacos s ON s.id = t.espaco_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tarefa_id', r.tarefa_id, 'tarefa', lt.tarefa, 'feita_em', r.feita_em,
                     'pessoa_nome', public.bmg_pessoa_nome(r.pessoa_id), 'registado_por_nome', r.registado_por_nome,
                     'registado_em', r.registado_em, 'nota', r.nota, 'anulado', r.anulado_em IS NOT NULL, 'anulado_motivo', r.anulado_motivo, 'validacao', r.validacao, 'motivo_correcao', r.motivo_correcao, 'validado_por_nome', r.validado_por_nome, 'validado_em', r.validado_em, 'fotos_n', jsonb_array_length(r.fotos),
                     'pode_anular', r.anulado_em IS NULL AND (r.organization_id = ANY (v_editar)
                                    OR (r.organization_id = ANY (v_registar) AND r.registado_por = auth.uid() AND r.registado_em >= now() - interval '24 hours')))
                     ORDER BY r.feita_em DESC, r.registado_em DESC), '[]'::jsonb)
    INTO v_reg
    FROM (SELECT * FROM public.bmg_limpeza_registos r0
           WHERE r0.edificio_id = p_edificio AND (v_dono_ver OR r0.organization_id = ANY (v_ver))
           ORDER BY r0.feita_em DESC, r0.registado_em DESC LIMIT 30) r
    JOIN public.bmg_limpeza_tarefas lt ON lt.id = r.tarefa_id;

  RETURN jsonb_build_object(
    'edificio_id', p_edificio, 'hoje', v_hoje,
    'ver', v_dono_ver OR v_ver && v_lig,
    'resumo', coalesce(v_res, jsonb_build_object('total', 0, 'atraso', 0, 'hoje', 0, 'em_dia', 0, 'feitas_hoje', 0)),
    'faixa', jsonb_build_object('atraso', coalesce((v_res ->> 'atraso')::int, 0), 'dias', coalesce(v_faixa, '[]'::jsonb)),
    'tarefas', coalesce(v_t, '[]'::jsonb),
    'registos_recentes', v_reg,
    'empresas_limpeza', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', x, 'nome_curto', public.bmg_nome_curto(x))), '[]'::jsonb) FROM unnest(v_lig) x),
    'permissoes', jsonb_build_object('editar', cardinality(v_editar) > 0, 'registar', cardinality(v_registar) > 0,
                                     'orgs_editar', to_jsonb(v_editar), 'orgs_registar', to_jsonb(v_registar)));
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_fm(p_edificio uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
           'duracao_min', b.duracao_min, 'hora_prevista', to_char(b.hora_prevista, 'HH24:MI'),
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

CREATE OR REPLACE FUNCTION public.bmg_ler_edificio(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_ver_man uuid[]; v_dono_ver boolean; v_custos uuid[]; v_ver_oc uuid[]; v_grupo boolean;
  v_editar uuid[]; v_executar uuid[]; v_aprovar uuid[]; v_criar uuid[]; v_man_ed uuid[];
  v_ligadas uuid[];
  v_oc jsonb; v_oc_total integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_id AND deleted_at IS NULL;
  IF NOT FOUND OR p_id NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_ligadas  := ARRAY(SELECT l.organization_id FROM public.bmg_edificio_orgs l WHERE l.edificio_id = p_id AND (l.ate IS NULL OR l.ate >= current_date));
  v_ver_man  := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'));
  v_dono_ver := public.bmg_pode('bmg.edificios.ver', e.organization_id);
  v_custos   := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.custos.ver'));
  v_ver_oc   := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_grupo    := p_id IN (SELECT public.bmg_edificios_grupo_oc());
  v_editar   := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_executar := ARRAY(SELECT public.bmg_orgs_executar());
  v_aprovar  := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.aprovar_estimativa') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_man_ed   := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') x
                       WHERE x = ANY (v_ligadas) AND public.org_modulo_ativo(x, 'bmg_edificios'));
  v_criar    := CASE WHEN public.bmg_pode('bmg.ocorrencias.criar', e.organization_id) THEN v_ligadas
                     ELSE ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.criar') x WHERE x = ANY (v_ligadas)) END;
  v_criar    := ARRAY(SELECT x FROM unnest(v_criar) x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));

  SELECT count(*) INTO v_oc_total FROM public.bmg_ocorrencias o
   WHERE o.edificio_id = p_id AND (o.organization_id = ANY (v_ver_oc) OR v_grupo);
  SELECT coalesce(jsonb_agg(public.bmg_oc_json(t.id, v_editar, v_executar, v_aprovar) ORDER BY t.o1, t.o2, t.criada DESC, t.id), '[]'::jsonb) INTO v_oc
    FROM (SELECT o.id, array_position(ARRAY['aberta', 'em_curso', 'resolvida'], o.estado) AS o1,
                 array_position(ARRAY['alta', 'media', 'baixa'], o.prioridade) AS o2, o.criada_em AS criada
            FROM public.bmg_ocorrencias o
           WHERE o.edificio_id = p_id AND (o.organization_id = ANY (v_ver_oc) OR v_grupo)
           ORDER BY 2, 3, 4 DESC, 1 LIMIT 200) t;

  RETURN jsonb_build_object(
    'edificio', jsonb_build_object(
      'id', e.id, 'organization_id', e.organization_id, 'dono_nome_curto', public.bmg_nome_curto(e.organization_id),
      'nome', e.nome, 'morada', e.morada, 'zona', e.zona, 'lat', e.lat, 'lng', e.lng, 'tipo', e.tipo, 'nivel', e.nivel,
      'modelo', e.modelo, 'estado', e.estado, 'concierge', e.concierge, 'admin_nome', e.admin_nome, 'contacto_nome', e.contacto_nome,
      'telefone', e.telefone, 'gestor_pessoa_id', e.gestor_pessoa_id,
      'gestor_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                        FROM public.pessoas p WHERE p.id = e.gestor_pessoa_id),
      'notas', e.notas, 'foto_url', e.foto_url,
      'servicos', (SELECT to_jsonb(coalesce(array_agg(s ORDER BY s), ARRAY[]::text[])) FROM (
                     SELECT l.papel AS s FROM public.bmg_edificio_orgs l
                      WHERE l.edificio_id = e.id AND l.papel IN ('limpeza', 'manutencao', 'concierge') AND (l.ate IS NULL OR l.ate >= current_date)
                     UNION SELECT 'concierge' WHERE e.concierge) z),
      'maquete', jsonb_build_object('pisos', e.pisos, 'caves', e.caves, 'fracoes_por_piso', e.fracoes_por_piso, 'estilo', e.estilo,
                                    'cobertura', e.cobertura, 'cor', e.cor, 'largura', e.largura, 'profundidade', e.profundidade,
                                    'altura_piso', e.altura_piso, 'ano', e.ano, 'fachadas', e.fachadas),
      'created_at', e.created_at, 'updated_at', e.updated_at),
    'empresas', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', l.organization_id, 'nome_curto', public.bmg_nome_curto(l.organization_id),
                         'papel', l.papel, 'desde', l.desde, 'ate', l.ate, 'ativa', (l.ate IS NULL OR l.ate >= current_date))
                         ORDER BY (l.papel <> 'gestor'), l.papel), '[]'::jsonb)
                   FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id),
    'espacos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'tipo', s.tipo, 'nivel', s.nivel, 'notas', s.notas)
                         ORDER BY CASE s.tipo WHEN 'maquinas' THEN -1000 WHEN 'cobertura' THEN -999 WHEN 'elevador' THEN -998 ELSE -s.nivel END, s.nome), '[]'::jsonb)
                  FROM public.bmg_espacos s WHERE s.edificio_id = e.id),
    'equipamentos', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'id', q.id, 'organization_id', q.organization_id, 'empresa', public.bmg_nome_curto(q.organization_id),
                         'espaco_id', q.espaco_id, 'espaco_nome', s.nome, 'nome', q.nome, 'tipo', q.tipo, 'marca', q.marca,
                         'ultima_revisao', q.ultima_revisao, 'proxima_revisao', q.proxima_revisao, 'estado', q.estado,
                         'tecnico_pessoa_id', q.tecnico_pessoa_id,
                         'tecnico_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                                            FROM public.pessoas p WHERE p.id = q.tecnico_pessoa_id),
                         'duracao_min', q.duracao_min, 'hora_prevista', to_char(q.hora_prevista, 'HH24:MI'),
                         'visitas_ano', q.visitas_ano, 'subcontratado', q.subcontratado,
                         'custo_visita', CASE WHEN q.organization_id = ANY (v_custos) THEN q.custo_visita END,
                         'notas', q.notas, 'pode_editar', q.organization_id = ANY (v_man_ed), 'ultimo_registo', public.bmg_val_ultimo_registo('equipamento', q.id)) ORDER BY q.nome), '[]'::jsonb)
                       FROM public.bmg_equipamentos q LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id
                      WHERE q.edificio_id = e.id AND (q.organization_id = ANY (v_ver_man) OR v_dono_ver)),
    'inspecoes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'id', i.id, 'organization_id', i.organization_id, 'empresa', public.bmg_nome_curto(i.organization_id),
                         'tipo', i.tipo, 'equipamento_id', i.equipamento_id, 'equipamento_nome', q.nome,
                         'entidade_inspetora', i.entidade_inspetora, 'ultima', i.ultima, 'validade', i.validade,
                         'duracao_min', i.duracao_min, 'hora_prevista', to_char(i.hora_prevista, 'HH24:MI'),
                         'tecnico_pessoa_id', i.tecnico_pessoa_id,
                         'tecnico_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                                            FROM public.pessoas p WHERE p.id = i.tecnico_pessoa_id),
                         'notas', i.notas, 'pode_editar', i.organization_id = ANY (v_man_ed), 'ultimo_registo', public.bmg_val_ultimo_registo('inspecao', i.id)) ORDER BY i.validade NULLS LAST, i.tipo), '[]'::jsonb)
                    FROM public.bmg_inspecoes i LEFT JOIN public.bmg_equipamentos q ON q.id = i.equipamento_id
                   WHERE i.edificio_id = e.id AND (i.organization_id = ANY (v_ver_man) OR v_dono_ver)),
    'ocorrencias', v_oc,
    'ocorrencias_total', v_oc_total,
    'permissoes', jsonb_build_object(
      'editar_edificio', public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'gerir_empresas',  public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'editar_espacos',  public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'criar_ocorrencia', cardinality(v_criar) > 0, 'orgs_criar_ocorrencia', to_jsonb(v_criar),
      'orgs_executar_ocorrencia', to_jsonb(ARRAY(SELECT x FROM unnest(v_executar) x WHERE x = ANY (v_ligadas))),
      'editar_manutencao', cardinality(v_man_ed) > 0, 'orgs_editar_manutencao', to_jsonb(v_man_ed),
      'aprovar_estimativa', e.organization_id = ANY (v_aprovar) OR v_aprovar && v_ligadas,
      'ver_custos', v_custos && v_ligadas)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_servicos(p_org uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_hj date := public.bmg_hoje();
  v_orgs uuid[];
  -- leitura (as políticas SELECT de cada tabela)
  v_r_limp uuid[]; v_r_limp_ed uuid[]; v_r_conc uuid[]; v_r_conc_ed uuid[]; v_r_man uuid[]; v_r_ed_ed uuid[];
  v_r_fm uuid[]; v_r_oc uuid[]; v_r_oc_ed uuid[];
  -- escrita (as regras das funções de gravar)
  v_e_conc uuid[]; v_e_limp uuid[]; v_e_man uuid[]; v_e_fm uuid[]; v_e_oc uuid[];
  v_s jsonb; v_a jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para ver as equipas desta empresa.' USING ERRCODE = '42501';
  END IF;

  v_r_limp    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'));
  v_r_limp_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver'));
  v_r_conc    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'));
  v_r_conc_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));
  v_r_man     := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'));
  v_r_ed_ed   := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'));
  v_r_fm      := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.fm.ver'));
  v_r_oc      := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_r_oc_ed   := ARRAY(SELECT public.bmg_edificios_grupo_oc());

  v_e_conc := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.concierge.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_limp := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.limpeza.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_man  := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_fm   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.fm.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_oc   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));

  WITH u AS (
    -- limpeza: tarefas ativas; próxima como em bmg_agenda_blocos (em atraso → hoje)
    SELECT 'limpeza'::text AS tipo, lt.id AS ref_id, lt.edificio_id, lt.organization_id, lt.tarefa AS titulo,
           concat_ws(' · ', es.nome, 'cada ' || lt.frequencia_dias || CASE WHEN lt.frequencia_dias = 1 THEN ' dia' ELSE ' dias' END) AS detalhe,
           lt.responsavel_pessoa_id AS pessoa_id, lt.frequencia_dias::int AS frequencia_dias, NULL::int AS dia_semana,
           NULL::text AS hora_inicio, NULL::text AS hora_fim,
           greatest(coalesce(lt.ultima_em + lt.frequencia_dias, v_hj), v_hj) AS proxima, lt.duracao_min::int AS duracao_min,
           coalesce(lt.ultima_em + lt.frequencia_dias, v_hj) < v_hj AS atraso,
           (lt.organization_id = ANY (v_e_limp)
             OR (ed.organization_id = ANY (v_e_limp) AND public.org_modulo_ativo(lt.organization_id, 'bmg_edificios'))) AS pode
      FROM public.bmg_limpeza_tarefas lt
      JOIN public.bmg_edificios ed ON ed.id = lt.edificio_id
      LEFT JOIN public.bmg_espacos es ON es.id = lt.espaco_id
     WHERE lt.ativa AND lt.organization_id = ANY (v_orgs)
       AND (lt.organization_id = ANY (v_r_limp) OR lt.edificio_id = ANY (v_r_limp_ed))
    UNION ALL
    -- turnos da portaria em vigor ou futuros; próxima = o próximo dia da semana dentro da validade
    SELECT 'turno', t.id, t.edificio_id, t.organization_id, 'Portaria',
           (ARRAY['2.ª', '3.ª', '4.ª', '5.ª', '6.ª', 'Sábado', 'Domingo'])[t.dia_semana] || ' '
             || to_char(t.hora_inicio, 'HH24:MI') || '–' || to_char(t.hora_fim, 'HH24:MI'),
           t.pessoa_id, NULL, t.dia_semana::int, to_char(t.hora_inicio, 'HH24:MI'), to_char(t.hora_fim, 'HH24:MI'),
           x.d, (upper(public.bmg_turno_min(t.hora_inicio, t.hora_fim)) - lower(public.bmg_turno_min(t.hora_inicio, t.hora_fim)))::int, false,
           (t.organization_id = ANY (v_e_conc)
             OR (ed.organization_id = ANY (v_e_conc) AND public.org_modulo_ativo(t.organization_id, 'bmg_edificios')))
      FROM public.bmg_concierge_turnos t
      JOIN public.bmg_edificios ed ON ed.id = t.edificio_id
      CROSS JOIN LATERAL (SELECT greatest(v_hj, coalesce(t.valido_de, v_hj)) AS de) f
      CROSS JOIN LATERAL (SELECT f.de + ((t.dia_semana - extract(isodow FROM f.de)::int + 7) % 7) AS d) x
     WHERE t.organization_id = ANY (v_orgs)
       AND (t.organization_id = ANY (v_r_conc) OR t.edificio_id = ANY (v_r_conc_ed))
       AND (t.valido_ate IS NULL OR t.valido_ate >= x.d)
    UNION ALL
    -- revisões: equipamentos que não estão fora de serviço
    SELECT 'revisao', q.id, q.edificio_id, q.organization_id, q.nome,
           nullif(concat_ws(' · ', replace(q.tipo, '_', ' '), es.nome), ''),
           q.tecnico_pessoa_id, NULL, NULL, NULL, NULL,
           q.proxima_revisao, q.duracao_min::int, coalesce(q.proxima_revisao < v_hj, false),
           q.organization_id = ANY (v_e_man)
      FROM public.bmg_equipamentos q
      LEFT JOIN public.bmg_espacos es ON es.id = q.espaco_id
     WHERE q.estado <> 'fora_servico' AND q.organization_id = ANY (v_orgs)
       AND (q.organization_id = ANY (v_r_man) OR q.edificio_id = ANY (v_r_ed_ed))
    UNION ALL
    -- inspeções
    SELECT 'inspecao', i.id, i.edificio_id, i.organization_id, replace(i.tipo, '_', ' '), i.entidade_inspetora,
           i.tecnico_pessoa_id, NULL, NULL, NULL, NULL,
           i.validade, i.duracao_min::int, coalesce(i.validade < v_hj, false),
           i.organization_id = ANY (v_e_man)
      FROM public.bmg_inspecoes i
     WHERE i.organization_id = ANY (v_orgs)
       AND (i.organization_id = ANY (v_r_man) OR i.edificio_id = ANY (v_r_ed_ed))
    UNION ALL
    -- backlog FM por concluir
    SELECT 'backlog', b.id, b.edificio_id, b.organization_id, b.intervencao,
           concat_ws(' · ', 'prioridade ' || b.prioridade, es.nome),
           b.responsavel_pessoa_id, NULL, NULL, NULL, NULL,
           b.data_prevista, b.duracao_min::int, coalesce(b.data_prevista < v_hj, false),
           b.organization_id = ANY (v_e_fm)
      FROM public.bmg_fm_backlog b
      LEFT JOIN public.bmg_espacos es ON es.id = b.espaco_id
     WHERE b.estado <> 'concluida' AND b.organization_id = ANY (v_orgs) AND b.organization_id = ANY (v_r_fm)
    UNION ALL
    -- ocorrências por resolver
    SELECT 'ocorrencia', o.id, o.edificio_id, o.organization_id, o.numero || ' · ' || o.titulo,
           concat_ws(' · ', 'prioridade ' || o.prioridade, replace(o.estado, '_', ' ')),
           o.responsavel_pessoa_id, NULL, NULL, NULL, NULL,
           (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date, o.duracao_min::int,
           o.sla_horas IS NOT NULL AND o.criada_em + make_interval(hours => o.sla_horas) < now(),
           o.organization_id = ANY (v_e_oc)
      FROM public.bmg_ocorrencias o
     WHERE o.estado <> 'resolvida' AND o.organization_id = ANY (v_orgs)
       AND (o.organization_id = ANY (v_r_oc) OR o.edificio_id = ANY (v_r_oc_ed))
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'tipo', u.tipo, 'ref_id', u.ref_id, 'edificio_id', u.edificio_id, 'edificio_nome', e.nome,
           'organization_id', u.organization_id, 'empresa_nome', public.bmg_nome_curto(u.organization_id),
           'titulo', u.titulo, 'detalhe', u.detalhe,
           'pessoa_id', u.pessoa_id, 'pessoa_nome', CASE WHEN u.pessoa_id IS NOT NULL THEN public.bmg_pessoa_nome(u.pessoa_id) END,
           'frequencia_dias', u.frequencia_dias, 'dia_semana', u.dia_semana, 'hora_inicio', u.hora_inicio, 'hora_fim', u.hora_fim,
           'proxima', u.proxima, 'duracao_min', u.duracao_min,
             'marcada_para', (SELECT oc.data_prevista FROM public.bmg_ocorrencias oc WHERE u.tipo = 'ocorrencia' AND oc.id = u.ref_id), 'atraso', u.atraso,
           'pode_atribuir', coalesce(u.pode, false),
           'pode_desatribuir', coalesce(u.pode, false) AND u.pessoa_id IS NOT NULL)
           ORDER BY public.bmg_nome_curto(u.organization_id), e.nome, u.tipo, u.proxima NULLS LAST, u.titulo, u.ref_id), '[]'::jsonb)
    INTO v_s
    FROM u LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id;

  -- afetas e substitutas ativas (a mesma leitura de bmg_equipa_atribuicoes, dentro do âmbito)
  SELECT coalesce(jsonb_agg(jsonb_build_object('edificio_id', a.edificio_id, 'organization_id', a.organization_id,
                    'pessoa_id', a.pessoa_id, 'funcao', a.funcao)
                    ORDER BY a.edificio_id, a.organization_id, a.funcao), '[]'::jsonb)
    INTO v_a
    FROM public.bmg_equipa_atribuicoes a
   WHERE a.ate IS NULL AND a.funcao IN ('afeta', 'substituta') AND a.organization_id = ANY (v_orgs);

  RETURN jsonb_build_object('servicos', v_s, 'afetacoes', v_a);
END;
$function$;

-- 3) os blocos da agenda

DROP FUNCTION public.bmg_agenda_blocos(date, uuid[], boolean);
CREATE FUNCTION public.bmg_agenda_blocos(p_ini date, p_pessoas uuid[], p_vagos boolean DEFAULT false)
 RETURNS TABLE(pessoa_id uuid, dia date, tipo text, ref_id uuid, edificio_id uuid, titulo text, detalhe text, atraso boolean, ordem text, hora_inicio text, hora_fim text, dia_original date, serie boolean, ajustado boolean, organization_id uuid, dona_id uuid, duracao_min integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH s AS (SELECT p_ini AS ini, p_ini + 6 AS fim, public.bmg_hoje() AS hj,
                    public.bmg_hoje() BETWEEN p_ini AND p_ini + 6 AS tem_hoje),
  -- ajustes de um dia que tocam a semana (pelo dia do plano ou pelo dia para onde foram)
  aj AS (SELECT a.id, a.tipo, a.ref_id, a.dia_original, a.novo_dia, a.nova_pessoa_id, a.nova_hora_inicio, a.nova_hora_fim, a.cancelado, a.vagar
           FROM s, public.bmg_agenda_ajustes a
          WHERE a.dia_original BETWEEN s.ini AND s.fim OR a.novo_dia BETWEEN s.ini AND s.fim),
  -- turnos da portaria: os das pessoas pedidas e os que um ajuste passa para uma delas;
  -- com p_vagos também os vagos (plano sem pessoa) e os que um ajuste deixa vagos num dia
  tc AS (SELECT t.id, t.organization_id, t.edificio_id, t.pessoa_id, t.dia_semana, t.hora_inicio, t.hora_fim, t.valido_de, t.valido_ate
           FROM public.bmg_concierge_turnos t
          WHERE t.pessoa_id = ANY (p_pessoas)
             OR t.id IN (SELECT aj.ref_id FROM aj WHERE aj.tipo = 'turno' AND aj.nova_pessoa_id = ANY (p_pessoas))
             OR (p_vagos AND (t.pessoa_id IS NULL OR t.id IN (SELECT aj.ref_id FROM aj WHERE aj.tipo = 'turno' AND aj.vagar)))),
  ti AS (SELECT tc.id, tc.organization_id, tc.edificio_id, tc.pessoa_id, tc.hora_inicio, tc.hora_fim, d::date AS dia_orig
           FROM s, tc
           CROSS JOIN LATERAL generate_series(s.ini, s.fim, interval '1 day') d
          WHERE extract(isodow FROM d) = tc.dia_semana
            AND (tc.valido_de IS NULL OR tc.valido_de <= d::date) AND (tc.valido_ate IS NULL OR tc.valido_ate >= d::date)
         UNION ALL
         -- dia do plano fora da semana, mas o ajuste trá-lo para dentro
         SELECT tc.id, tc.organization_id, tc.edificio_id, tc.pessoa_id, tc.hora_inicio, tc.hora_fim, aj.dia_original
           FROM s, tc JOIN aj ON aj.tipo = 'turno' AND aj.ref_id = tc.id
          WHERE aj.dia_original NOT BETWEEN s.ini AND s.fim AND extract(isodow FROM aj.dia_original) = tc.dia_semana
            AND (tc.valido_de IS NULL OR tc.valido_de <= aj.dia_original) AND (tc.valido_ate IS NULL OR tc.valido_ate >= aj.dia_original)),
  te AS (SELECT ti.id, ti.organization_id, ti.edificio_id, ti.dia_orig,
                CASE WHEN coalesce(aj.vagar, false) THEN NULL ELSE coalesce(aj.nova_pessoa_id, ti.pessoa_id) END AS pessoa_ef,
                coalesce(aj.novo_dia, ti.dia_orig) AS dia_ef,
                coalesce(aj.nova_hora_inicio, ti.hora_inicio) AS hi, coalesce(aj.nova_hora_fim, ti.hora_fim) AS hf,
                aj.id IS NOT NULL AS ajustado, coalesce(aj.cancelado, false) AS cancelado
           FROM ti LEFT JOIN aj ON aj.tipo = 'turno' AND aj.ref_id = ti.id AND aj.dia_original = ti.dia_orig),
  -- limpeza: em atraso → hoje; depois base + k × frequência
  lc AS (SELECT lt.id, lt.organization_id, lt.edificio_id, lt.tarefa, lt.frequencia_dias, lt.responsavel_pessoa_id, lt.duracao_min, lt.hora_prevista,
                (coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) < s.hj) AS atr,
                CASE WHEN coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) < s.hj THEN s.hj
                     ELSE coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) END AS base, s.ini, s.fim
           FROM s, public.bmg_limpeza_tarefas lt
          WHERE lt.ativa AND (lt.responsavel_pessoa_id = ANY (p_pessoas)
                OR lt.id IN (SELECT aj.ref_id FROM aj WHERE aj.tipo = 'limpeza' AND aj.nova_pessoa_id = ANY (p_pessoas)))),
  li AS (SELECT lc.id, lc.organization_id, lc.edificio_id, lc.tarefa, lc.responsavel_pessoa_id, lc.duracao_min, lc.hora_prevista, lc.atr, lc.base,
                lc.base + k * lc.frequencia_dias AS dia_orig
           FROM lc CROSS JOIN LATERAL generate_series(0, greatest(-1, (lc.fim - lc.base) / lc.frequencia_dias)) k
          WHERE lc.base + k * lc.frequencia_dias BETWEEN lc.ini AND lc.fim
         UNION ALL
         SELECT lc.id, lc.organization_id, lc.edificio_id, lc.tarefa, lc.responsavel_pessoa_id, lc.duracao_min, lc.hora_prevista, lc.atr, lc.base, aj.dia_original
           FROM lc JOIN aj ON aj.tipo = 'limpeza' AND aj.ref_id = lc.id
          WHERE aj.dia_original NOT BETWEEN lc.ini AND lc.fim AND aj.dia_original >= lc.base
            AND (aj.dia_original - lc.base) % lc.frequencia_dias = 0),
  le AS (SELECT li.*, coalesce(aj.nova_pessoa_id, li.responsavel_pessoa_id) AS pessoa_ef, coalesce(aj.novo_dia, li.dia_orig) AS dia_ef,
                coalesce(aj.nova_hora_inicio, li.hora_prevista) AS hi,
                coalesce(aj.nova_hora_fim, li.hora_prevista + make_interval(mins => li.duracao_min)) AS hf,
                aj.id IS NOT NULL AS ajustado, coalesce(aj.cancelado, false) AS cancelado
           FROM li LEFT JOIN aj ON aj.tipo = 'limpeza' AND aj.ref_id = li.id AND aj.dia_original = li.dia_orig)
  SELECT u.pessoa_id, u.dia, u.tipo, u.ref_id, u.edificio_id, u.titulo, u.detalhe, u.atraso, u.ordem, u.hora_inicio, u.hora_fim,
         u.dia_original, u.serie, u.ajustado, u.organization_id, e.organization_id,
         CASE WHEN u.hora_inicio IS NOT NULL AND u.hora_fim IS NOT NULL
              THEN (upper(public.bmg_turno_min(u.hora_inicio::time, u.hora_fim::time)) - lower(public.bmg_turno_min(u.hora_inicio::time, u.hora_fim::time)))::int
              ELSE u.dur::int END
    FROM (
  -- turnos da portaria
  SELECT te.pessoa_ef AS pessoa_id, te.dia_ef AS dia, 'turno'::text AS tipo, te.id AS ref_id, te.edificio_id,
         to_char(te.hi, 'HH24:MI') || '–' || to_char(te.hf, 'HH24:MI') || ' · Portaria' AS titulo, NULL::text AS detalhe, false AS atraso,
         '00' || to_char(te.hi, 'HH24MI') AS ordem, to_char(te.hi, 'HH24:MI') AS hora_inicio, to_char(te.hf, 'HH24:MI') AS hora_fim,
         te.dia_orig AS dia_original, true AS serie, te.ajustado, te.organization_id, NULL::smallint AS dur
    FROM s, te
   WHERE NOT te.cancelado AND (te.pessoa_ef = ANY (p_pessoas) OR (p_vagos AND te.pessoa_ef IS NULL)) AND te.dia_ef BETWEEN s.ini AND s.fim
  UNION ALL
  -- limpeza
  SELECT le.pessoa_ef, le.dia_ef, 'limpeza', le.id, le.edificio_id, le.tarefa,
         CASE WHEN le.dia_orig = le.base AND le.atr THEN 'em atraso' END, le.dia_orig = le.base AND le.atr, coalesce('00' || to_char(le.hi, 'HH24MI'), '07'),
         to_char(le.hi, 'HH24:MI'), to_char(le.hf, 'HH24:MI'), le.dia_orig, true, le.ajustado, le.organization_id, le.duracao_min
    FROM s, le
   WHERE NOT le.cancelado AND le.pessoa_ef = ANY (p_pessoas) AND le.dia_ef BETWEEN s.ini AND s.fim
  UNION ALL
  -- revisões de equipamentos (técnico)
  SELECT q.tecnico_pessoa_id, x.d, 'revisao', q.id, q.edificio_id, 'Revisão · ' || q.nome, NULL, q.proxima_revisao < s.hj, coalesce('00' || to_char(q.hora_prevista, 'HH24MI'), '09'),
         to_char(q.hora_prevista, 'HH24:MI'), to_char(q.hora_prevista + make_interval(mins => q.duracao_min), 'HH24:MI'), x.d, false, false, q.organization_id, q.duracao_min
    FROM s, public.bmg_equipamentos q
    CROSS JOIN LATERAL (SELECT CASE WHEN q.proxima_revisao < s.hj AND s.tem_hoje THEN s.hj ELSE q.proxima_revisao END AS d) x
   WHERE q.tecnico_pessoa_id = ANY (p_pessoas) AND q.proxima_revisao IS NOT NULL AND q.estado <> 'fora_servico'
     AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- inspeções (técnico)
  SELECT i.tecnico_pessoa_id, x.d, 'inspecao', i.id, i.edificio_id, 'Inspeção · ' || replace(i.tipo, '_', ' '), i.entidade_inspetora,
         i.validade < s.hj, coalesce('00' || to_char(i.hora_prevista, 'HH24MI'), '10'), to_char(i.hora_prevista, 'HH24:MI'), to_char(i.hora_prevista + make_interval(mins => i.duracao_min), 'HH24:MI'), x.d, false, false, i.organization_id, i.duracao_min
    FROM s, public.bmg_inspecoes i
    CROSS JOIN LATERAL (SELECT CASE WHEN i.validade < s.hj AND s.tem_hoje THEN s.hj ELSE i.validade END AS d) x
   WHERE i.tecnico_pessoa_id = ANY (p_pessoas) AND i.validade IS NOT NULL
     AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- ocorrências abertas (responsável), no dia marcado ou, sem ele, no dia em que foram criadas; anteriores à semana → hoje
  SELECT o.responsavel_pessoa_id, x.d, 'ocorrencia', o.id, o.edificio_id, o.numero || ' · ' || o.titulo, 'ocorrência',
         (o.sla_horas IS NOT NULL AND o.criada_em + make_interval(hours => o.sla_horas) < now()) OR coalesce(o.data_prevista < s.hj, false), coalesce('00' || to_char(o.hora_prevista, 'HH24MI'), '08'),
         to_char(o.hora_prevista, 'HH24:MI'), to_char(o.hora_prevista + make_interval(mins => o.duracao_min), 'HH24:MI'), x.d, false, false, o.organization_id, o.duracao_min
    FROM s, public.bmg_ocorrencias o
    CROSS JOIN LATERAL (SELECT CASE WHEN o.data_prevista IS NOT NULL THEN CASE WHEN o.data_prevista < s.hj AND s.tem_hoje THEN s.hj ELSE o.data_prevista END
                                    WHEN (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date < s.ini AND s.tem_hoje THEN s.hj
                                    ELSE (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date END AS d) x
   WHERE o.responsavel_pessoa_id = ANY (p_pessoas) AND o.estado <> 'resolvida' AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- backlog FM (responsável ou, sem ele, o gestor do edifício)
  SELECT coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id), x.d, 'backlog', b.id, b.edificio_id, b.intervencao, 'backlog FM',
         b.data_prevista < s.hj, coalesce('00' || to_char(b.hora_prevista, 'HH24MI'), '05'), to_char(b.hora_prevista, 'HH24:MI'), to_char(b.hora_prevista + make_interval(mins => b.duracao_min), 'HH24:MI'), x.d, false, false, b.organization_id, b.duracao_min
    FROM s, public.bmg_fm_backlog b JOIN public.bmg_edificios e ON e.id = b.edificio_id
    CROSS JOIN LATERAL (SELECT CASE WHEN b.data_prevista < s.hj AND s.tem_hoje THEN s.hj ELSE b.data_prevista END AS d) x
   WHERE coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id) = ANY (p_pessoas) AND b.estado <> 'concluida' AND b.data_prevista IS NOT NULL
     AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- prazos FM sem decisão (gestor do edifício), no termo
  SELECT e.gestor_pessoa_id, z.termo, 'prazo_fm', z.id, z.edificio_id, 'Termo · ' || z.descricao, z.entidade, z.termo < s.hj, '04',
         NULL, NULL, z.termo, false, false, z.organization_id, NULL::smallint
    FROM s, public.bmg_fm_prazos z JOIN public.bmg_edificios e ON e.id = z.edificio_id
   WHERE e.gestor_pessoa_id = ANY (p_pessoas) AND z.decisao IS NULL AND z.termo BETWEEN s.ini AND s.fim
  UNION ALL
  -- prazo de denúncia dos contratos em vigor (gestor do edifício)
  SELECT e.gestor_pessoa_id, c.denuncia_ate, 'contrato', c.id, c.edificio_id,
         'Prazo de denúncia · ' || coalesce(public.bmg_nome_curto(c.organization_id), ''), c.numero, c.denuncia_ate < s.hj, '04',
         NULL, NULL, c.denuncia_ate, false, false, c.organization_id, NULL::smallint
    FROM s, public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id
   WHERE e.gestor_pessoa_id = ANY (p_pessoas) AND c.estado = 'ativo' AND c.denuncia_ate BETWEEN s.ini AND s.fim
    ) u
    LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id
$function$;
REVOKE ALL ON FUNCTION public.bmg_agenda_blocos(date, uuid[], boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_agenda_blocos(date, uuid[], boolean) TO service_role;

-- 4) a carga em horas

-- Os minutos de trabalho do horário no RH em cada dia da semana (segunda a domingo). NULL = sem horário registado.
CREATE FUNCTION public.bmg_horario_minutos(p_pessoa uuid, p_org uuid, p_ini date) RETURNS integer[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH h AS (SELECT CASE WHEN z.dia_semana = 0 THEN 7 ELSE z.dia_semana END AS ds, z.hora_inicio, z.hora_fim, z.nao_trabalha, z.valido_de, z.valido_ate
               FROM public.pessoas_horario_planeado z
              WHERE z.pessoa_id = p_pessoa AND z.organization_id = p_org AND z.deleted_at IS NULL AND z.data IS NULL AND z.dia_semana IS NOT NULL
                AND (z.valido_de IS NULL OR z.valido_de <= p_ini + 6) AND (z.valido_ate IS NULL OR z.valido_ate >= p_ini))
  SELECT CASE WHEN EXISTS (SELECT 1 FROM h) THEN ARRAY(
    SELECT coalesce((SELECT sum(upper(r.m) - lower(r.m))::int FROM h CROSS JOIN LATERAL (SELECT public.bmg_turno_min(h.hora_inicio, h.hora_fim) AS m) r
                      WHERE h.ds = k + 1 AND h.nao_trabalha IS NOT TRUE AND h.hora_inicio IS NOT NULL AND h.hora_fim IS NOT NULL
                        AND (h.valido_de IS NULL OR h.valido_de <= p_ini + k) AND (h.valido_ate IS NULL OR h.valido_ate >= p_ini + k)), 0)
      FROM generate_series(0, 6) k ORDER BY k) END
$function$;
REVOKE ALL ON FUNCTION public.bmg_horario_minutos(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_horario_minutos(uuid, uuid, date) TO service_role;

-- A carga da semana. Uma tarefa com hora dentro do turno da própria pessoa não conta duas vezes.
CREATE FUNCTION public.bmg_carga_semana(p_ini date, p_pessoas uuid[])
RETURNS TABLE (pessoa_id uuid, blocos integer, minutos integer, sem_duracao integer, minutos_semana integer, carga_pct integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH b AS (SELECT x.*, x.tipo NOT IN ('prazo_fm', 'contrato') AS trabalho,
                    CASE WHEN x.hora_inicio IS NOT NULL AND x.hora_fim IS NOT NULL THEN public.bmg_turno_min(x.hora_inicio::time, x.hora_fim::time) END AS r
               FROM public.bmg_agenda_blocos(p_ini, p_pessoas) x WHERE x.pessoa_id = ANY (p_pessoas)),
  d AS (SELECT b.pessoa_id, b.dia, count(*) AS n,
               coalesce(sum(b.duracao_min) FILTER (WHERE b.trabalho AND b.tipo <> 'turno'), 0) AS tarefas,
               count(*) FILTER (WHERE b.trabalho AND b.duracao_min IS NULL) AS sem,
               coalesce(range_agg(b.r) FILTER (WHERE b.tipo = 'turno'), '{}'::int4multirange)
                 - coalesce(range_agg(b.r) FILTER (WHERE b.trabalho AND b.tipo <> 'turno' AND b.r IS NOT NULL), '{}'::int4multirange) AS turno
          FROM b GROUP BY b.pessoa_id, b.dia),
  s AS (SELECT d.pessoa_id, sum(d.n)::int AS n, sum(d.sem)::int AS sem,
               sum(d.tarefas + (SELECT coalesce(sum(upper(u) - lower(u)), 0) FROM unnest(d.turno) u))::int AS mi
          FROM d GROUP BY d.pessoa_id),
  c AS (SELECT p.id, coalesce(
                 (SELECT round(v.horas_semanais_equivalentes * 60)::int FROM public.pessoas_vinculos_horas v
                   WHERE v.pessoa_id = p.id AND v.deleted_at IS NULL AND v.horas_semanais_equivalentes > 0
                     AND (v.valido_de IS NULL OR v.valido_de <= p_ini + 6) AND (v.valido_ate IS NULL OR v.valido_ate >= p_ini)
                   ORDER BY v.valido_de DESC NULLS LAST LIMIT 1),
                 (SELECT nullif(sum(m), 0)::int FROM unnest(public.bmg_horario_minutos(p.id, p.organization_id, p_ini)) m)) AS cap
          FROM public.pessoas p WHERE p.id = ANY (p_pessoas))
  SELECT c.id, coalesce(s.n, 0), coalesce(s.mi, 0), coalesce(s.sem, 0), c.cap,
         least(100, round(coalesce(s.mi, 0) * 100.0 / coalesce(c.cap, 2400) + coalesce(s.sem, 0) * 5))::int
    FROM c LEFT JOIN s ON s.pessoa_id = c.id
$function$;
REVOKE ALL ON FUNCTION public.bmg_carga_semana(date, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_carga_semana(date, uuid[]) TO service_role;

-- A zona e a prioridade de um bloco (para o cartão).
CREATE FUNCTION public.bmg_bloco_resumo(p_tipo text, p_ref uuid) RETURNS TABLE (espaco text, prioridade text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT s.nome, NULL::text FROM public.bmg_limpeza_tarefas t LEFT JOIN public.bmg_espacos s ON s.id = t.espaco_id WHERE p_tipo = 'limpeza' AND t.id = p_ref
  UNION ALL
  SELECT s.nome, NULL FROM public.bmg_equipamentos q LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id WHERE p_tipo = 'revisao' AND q.id = p_ref
  UNION ALL
  SELECT s.nome, NULL FROM public.bmg_inspecoes i LEFT JOIN public.bmg_equipamentos q ON q.id = i.equipamento_id
    LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id WHERE p_tipo = 'inspecao' AND i.id = p_ref
  UNION ALL
  SELECT s.nome, o.prioridade FROM public.bmg_ocorrencias o LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id WHERE p_tipo = 'ocorrencia' AND o.id = p_ref
  UNION ALL
  SELECT s.nome, b.prioridade FROM public.bmg_fm_backlog b LEFT JOIN public.bmg_espacos s ON s.id = b.espaco_id WHERE p_tipo = 'backlog' AND b.id = p_ref
$function$;
REVOKE ALL ON FUNCTION public.bmg_bloco_resumo(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_bloco_resumo(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.bmg_ler_agenda(p_org uuid DEFAULT NULL::uuid, p_inicio date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ini date := coalesce(p_inicio, public.bmg_hoje());
  v_orgs uuid[]; v_pessoas uuid[]; v_proprias uuid[]; v_so_proprio boolean := false;
  v_p jsonb; v_b jsonb;
  v_e_conc uuid[]; v_e_limp uuid[]; v_e_man uuid[]; v_e_fm uuid[]; v_e_oc uuid[];
  v_r_conc uuid[]; v_r_conc_ed uuid[]; v_vagos int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_ini := v_ini - (extract(isodow FROM v_ini)::int - 1);
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  v_proprias := ARRAY(SELECT pc.pessoa_id FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                       WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL
                         AND (p_org IS NULL OR pc.organization_id = p_org)
                         AND public.org_modulo_ativo(pc.organization_id, 'bmg_edificios')
                         AND (public.bmg_pode('bmg.edificios.ver', pc.organization_id) OR public.bmg_pode('bmg.tecnico.area', pc.organization_id)));
  IF cardinality(v_orgs) = 0 THEN
    IF cardinality(v_proprias) = 0 THEN
      RAISE EXCEPTION 'BMG002: Sem permissão para ver a agenda desta empresa.' USING ERRCODE = '42501';
    END IF;
    v_so_proprio := true;
    v_pessoas := v_proprias;
  ELSE
    v_pessoas := ARRAY(SELECT p.id FROM public.pessoas p
                        WHERE p.organization_id = ANY (v_orgs) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                          AND (p.data_saida IS NULL OR p.data_saida >= v_ini)) || v_proprias;
  END IF;

  -- empresas (com o módulo ativo) onde a sessão pode gravar cada tipo de bloco
  v_e_conc := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.concierge.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_limp := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.limpeza.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_man  := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_fm   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.fm.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_oc   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  -- turnos vagos: a mesma leitura da tabela dos turnos (bmg_concierge_turnos_ler); nunca em so_proprio
  v_r_conc    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'));
  v_r_conc_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));

  SELECT coalesce(jsonb_agg(jsonb_build_object('dia', b.dia, 'pessoa_id', b.pessoa_id, 'tipo', b.tipo, 'ref_id', b.ref_id,
                    'edificio_id', b.edificio_id, 'edificio_nome', e.nome, 'titulo', b.titulo, 'detalhe', b.detalhe,
                    'atraso', b.atraso, 'ordem', b.ordem, 'duracao_min', b.duracao_min, 'espaco', d.espaco, 'prioridade', d.prioridade,
                    'hora_inicio', b.hora_inicio, 'hora_fim', b.hora_fim, 'dia_original', b.dia_original, 'serie', b.serie,
                    'ajustado', b.ajustado, 'pode_dia', z.pode, 'pode_pessoa', z.pode, 'validacao', public.bmg_val_bloco(b.tipo, b.ref_id))
                    ORDER BY b.dia, b.pessoa_id, b.ordem, b.titulo), '[]'::jsonb)
    INTO v_b
    FROM public.bmg_agenda_blocos(v_ini, v_pessoas, NOT v_so_proprio) b LEFT JOIN public.bmg_edificios e ON e.id = b.edificio_id
    LEFT JOIN LATERAL public.bmg_bloco_resumo(b.tipo, b.ref_id) d ON true
    CROSS JOIN LATERAL (SELECT coalesce(CASE b.tipo
             WHEN 'turno'      THEN b.organization_id = ANY (v_e_conc)
                                    OR (b.dona_id = ANY (v_e_conc) AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios'))
             WHEN 'limpeza'    THEN b.organization_id = ANY (v_e_limp)
                                    OR (b.dona_id = ANY (v_e_limp) AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios'))
             WHEN 'revisao'    THEN b.organization_id = ANY (v_e_man)
             WHEN 'inspecao'   THEN b.organization_id = ANY (v_e_man)
             WHEN 'backlog'    THEN b.organization_id = ANY (v_e_fm)
             WHEN 'ocorrencia' THEN b.organization_id = ANY (v_e_oc)
             ELSE false END, false) AS pode) z
   WHERE b.pessoa_id IS NOT NULL
      OR (b.pessoa_id IS NULL AND b.tipo = 'turno' AND NOT v_so_proprio
          AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios')
          AND (p_org IS NULL OR b.organization_id = p_org OR b.dona_id = p_org)
          AND (b.organization_id = ANY (v_r_conc) OR b.edificio_id = ANY (v_r_conc_ed)));
  v_vagos := (SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE x -> 'pessoa_id' = 'null'::jsonb);

  SELECT coalesce(jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome,
                    'cargo', p.cargo, 'organization_id', p.organization_id, 'empresa', public.bmg_nome_curto(p.organization_id),
                    'n_blocos', coalesce(c.blocos, 0), 'carga_pct', coalesce(c.carga_pct, 0), 'minutos', coalesce(c.minutos, 0),
                    'sem_duracao', coalesce(c.sem_duracao, 0), 'minutos_semana', c.minutos_semana,
                    'minutos_dia', to_jsonb(public.bmg_horario_minutos(p.id, p.organization_id, v_ini)))
                    ORDER BY public.bmg_nome_curto(p.organization_id), public.bmg_pessoa_nome(p.id)), '[]'::jsonb)
    INTO v_p
    FROM public.pessoas p LEFT JOIN public.bmg_carga_semana(v_ini, v_pessoas) c ON c.pessoa_id = p.id WHERE p.id = ANY (v_pessoas);

  RETURN jsonb_build_object('inicio', v_ini, 'fim', v_ini + 6, 'hoje', public.bmg_hoje(),
                            'dias', (SELECT jsonb_agg(d::date ORDER BY d) FROM generate_series(v_ini, v_ini + 6, interval '1 day') d),
                            'so_proprio', v_so_proprio, 'pessoas', v_p, 'blocos', v_b, 'vagos_n', v_vagos);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_equipas(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_ini date := public.bmg_hoje() - (extract(isodow FROM public.bmg_hoje())::int - 1);
  v_pessoas uuid[]; v_blocos jsonb; v_r jsonb;
BEGIN
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.equipas.ver'], p_org, NULL, 'ver as equipas');
  v_pessoas := ARRAY(SELECT p.id FROM public.pessoas p
                      WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                        AND (p.data_saida IS NULL OR p.data_saida >= v_hoje));
  SELECT coalesce(jsonb_object_agg(x.pessoa_id, to_jsonb(x)), '{}'::jsonb) INTO v_blocos FROM public.bmg_carga_semana(v_ini, v_pessoas) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome, 'cargo', p.cargo,
           'telefone', p.telefone_trabalho, 'email', p.email_trabalho,
           'horario', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                'dia_semana', CASE WHEN h.dia_semana = 0 THEN 7 ELSE h.dia_semana END,
                                'hora_inicio', to_char(h.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(h.hora_fim, 'HH24:MI'),
                                'nao_trabalha', h.nao_trabalha)
                              ORDER BY CASE WHEN h.dia_semana = 0 THEN 7 ELSE h.dia_semana END, h.ordem, h.hora_inicio), '[]'::jsonb)
                         FROM public.pessoas_horario_planeado h
                        WHERE h.pessoa_id = p.id AND h.organization_id = p_org AND h.deleted_at IS NULL AND h.data IS NULL
                          AND h.dia_semana IS NOT NULL AND (h.valido_de IS NULL OR h.valido_de <= v_hoje)
                          AND (h.valido_ate IS NULL OR h.valido_ate >= v_hoje)),
           'horas_semanais', (SELECT v.horas_semanais_equivalentes FROM public.pessoas_vinculos_horas v
                               WHERE v.pessoa_id = p.id AND v.deleted_at IS NULL AND (v.valido_de IS NULL OR v.valido_de <= v_hoje)
                                 AND (v.valido_ate IS NULL OR v.valido_ate >= v_hoje)
                               ORDER BY v.valido_de DESC NULLS LAST LIMIT 1),
           'oficios', (SELECT coalesce(jsonb_agg(s.nome ORDER BY s.nome), '[]'::jsonb)
                         FROM public.pessoas_oficios po JOIN public.ops_skill s ON s.id = po.skill_id WHERE po.pessoa_id = p.id),
           'edificios', (SELECT coalesce(jsonb_agg(jsonb_build_object('edificio_id', z.edificio_id, 'nome', e.nome, 'funcoes', z.funcoes,
                                   'atribuicoes', z.atribs) ORDER BY e.nome), '[]'::jsonb)
                           FROM (SELECT y.edificio_id, jsonb_agg(DISTINCT y.funcao) AS funcoes,
                                        coalesce(jsonb_agg(jsonb_build_object('id', y.atrib_id, 'funcao', y.funcao, 'formado_em', y.formado_em,
                                                   'desde', y.desde)) FILTER (WHERE y.atrib_id IS NOT NULL), '[]'::jsonb) AS atribs
                                   FROM (SELECT a.edificio_id, a.funcao, a.id AS atrib_id, a.formado_em, a.desde
                                           FROM public.bmg_equipa_atribuicoes a
                                          WHERE a.pessoa_id = p.id AND (a.ate IS NULL OR a.ate >= v_hoje)
                                         UNION ALL SELECT lt.edificio_id, 'limpeza', NULL, NULL, NULL FROM public.bmg_limpeza_tarefas lt
                                          WHERE lt.responsavel_pessoa_id = p.id AND lt.ativa
                                         UNION ALL SELECT q.edificio_id, 'tecnico', NULL, NULL, NULL FROM public.bmg_equipamentos q
                                          WHERE q.tecnico_pessoa_id = p.id
                                         UNION ALL SELECT t.edificio_id, 'concierge', NULL, NULL, NULL FROM public.bmg_concierge_turnos t
                                          WHERE t.pessoa_id = p.id AND (t.valido_ate IS NULL OR t.valido_ate >= v_hoje)
                                         UNION ALL SELECT e2.id, 'gestor', NULL, NULL, NULL FROM public.bmg_edificios e2
                                          WHERE e2.gestor_pessoa_id = p.id AND e2.deleted_at IS NULL) y
                                  GROUP BY y.edificio_id) z
                           JOIN public.bmg_edificios e ON e.id = z.edificio_id AND e.deleted_at IS NULL),
           'blocos_semana', coalesce((v_blocos -> p.id::text ->> 'blocos')::int, 0),
           'carga_pct', coalesce((v_blocos -> p.id::text ->> 'carga_pct')::int, 0),
           'minutos_marcados', coalesce((v_blocos -> p.id::text ->> 'minutos')::int, 0),
           'sem_duracao', coalesce((v_blocos -> p.id::text ->> 'sem_duracao')::int, 0),
           'minutos_semana', (v_blocos -> p.id::text ->> 'minutos_semana')::int,
           'certificacao', (SELECT jsonb_build_object('id', c.id, 'programa', c.programa, 'inicio', c.inicio, 'dias', v_hoje - c.inicio,
                                     'testes', c.testes, 'roleplays', to_jsonb(c.roleplays), 'execucoes', c.execucoes,
                                     'meta_execucoes', c.meta_execucoes, 'recertificacao', c.recertificacao, 'notas', c.notas,
                                     'fase', public.bmg_cert_fase(c.inicio, c.testes, c.roleplays, c.execucoes, c.meta_execucoes))
                              FROM public.bmg_certificacoes c WHERE c.pessoa_id = p.id AND c.programa = 'comercial'))
           ORDER BY public.bmg_pessoa_nome(p.id)), '[]'::jsonb)
    INTO v_r
    FROM public.pessoas p WHERE p.id = ANY (v_pessoas);

  RETURN jsonb_build_object('organization_id', p_org, 'empresa', public.bmg_nome_curto(p_org), 'hoje', v_hoje, 'semana_inicio', v_ini,
                            'pessoas', v_r,
                            'permissoes', jsonb_build_object('editar', public.bmg_f4_pode(ARRAY['bmg.equipas.editar'], p_org, NULL)));
END;
$function$;

-- 5) mover: dia, pessoa, hora e duração (a assinatura muda; os pedidos antigos continuam a servir)

DROP FUNCTION public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time, boolean);
CREATE FUNCTION public.bmg_mover_bloco(p_tipo text, p_ref uuid, p_dia date, p_novo_dia date, p_nova_pessoa uuid, p_ambito text DEFAULT 'serie'::text, p_hora_inicio time without time zone DEFAULT NULL::time without time zone, p_hora_fim time without time zone DEFAULT NULL::time without time zone, p_vagar boolean DEFAULT false, p_duracao integer DEFAULT NULL, p_sem_hora boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  v_amb text := lower(btrim(coalesce(p_ambito, 'serie')));
  v_vagar boolean := coalesce(p_vagar, false);
  v_hj date := public.bmg_hoje();
  v_t public.bmg_concierge_turnos%ROWTYPE;
  v_l public.bmg_limpeza_tarefas%ROWTYPE;
  v_a public.bmg_agenda_ajustes%ROWTYPE;
  v_org uuid; v_ed uuid; v_pessoa_plano uuid;
  v_dia date; v_pessoa uuid; v_hi time; v_hf time; v_base date; v_nova_ultima date;
  v_p jsonb; v_acao text;
  v_sem_hora boolean := coalesce(p_sem_hora, false);
  v_dur int := nullif(p_duracao, 0); v_plano_hi time; v_plano_hf time; v_criada date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo IN ('prazo_fm', 'contrato') THEN
    RAISE EXCEPTION 'BMG130: Os prazos FM e os prazos de denúncia dos contratos são fixos — não se movem na Agenda.' USING ERRCODE = '23514';
  END IF;
  IF v_tipo NOT IN ('turno', 'limpeza', 'revisao', 'inspecao', 'backlog', 'ocorrencia') THEN
    RAISE EXCEPTION 'BMG005: tipo de bloco desconhecido (%).', coalesce(p_tipo, 'vazio') USING ERRCODE = '22023';
  END IF;
  IF p_ref IS NULL OR p_dia IS NULL THEN
    RAISE EXCEPTION 'BMG005: o bloco e o dia são obrigatórios.' USING ERRCODE = '22023';
  END IF;
  IF v_amb NOT IN ('dia', 'serie') THEN
    RAISE EXCEPTION 'BMG005: o âmbito tem de ser «dia» (só este dia) ou «serie» (toda a série).' USING ERRCODE = '22023';
  END IF;
  IF v_tipo = 'turno' AND (p_duracao IS NOT NULL OR v_sem_hora) THEN
    RAISE EXCEPTION 'BMG005: num turno mudam-se as horas de início e de fim.' USING ERRCODE = '22023';
  END IF;
  IF v_tipo <> 'turno' AND p_hora_fim IS NOT NULL AND p_hora_inicio IS NULL THEN
    RAISE EXCEPTION 'BMG005: indique também a hora de início.' USING ERRCODE = '22023';
  END IF;
  IF v_sem_hora AND p_hora_inicio IS NOT NULL THEN
    RAISE EXCEPTION 'BMG005: marcar e tirar a hora ao mesmo tempo não é possível.' USING ERRCODE = '22023';
  END IF;
  -- 0 = tirar a duração (e a hora, que não existe sem ela)
  IF p_duracao <> 0 AND p_duracao NOT BETWEEN 5 AND 1435 THEN
    RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
  END IF;
  IF v_tipo <> 'turno' AND p_hora_fim IS NOT NULL THEN
    -- início e fim numa tarefa: a duração é a diferença
    v_dur := upper(public.bmg_turno_min(p_hora_inicio, p_hora_fim)) - lower(public.bmg_turno_min(p_hora_inicio, p_hora_fim));
    IF v_dur NOT BETWEEN 5 AND 1435 THEN
      RAISE EXCEPTION 'BMG005: a duração prevista tem de estar entre 5 minutos e 23h55.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_vagar AND v_tipo <> 'turno' THEN
    RAISE EXCEPTION 'BMG005: só os turnos da portaria ficam vagos.' USING ERRCODE = '22023';
  END IF;
  IF v_vagar AND p_nova_pessoa IS NOT NULL THEN
    RAISE EXCEPTION 'BMG005: vagar o turno e escolher uma pessoa ao mesmo tempo não é possível.' USING ERRCODE = '22023';
  END IF;

  -- ---------------------------------------------------------------- turno / limpeza: carregar o plano, permissões, o dia
  IF v_tipo = 'turno' THEN
    SELECT * INTO v_t FROM public.bmg_concierge_turnos WHERE id = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Turno não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_concierge_exigir_linha(v_t.organization_id, v_t.edificio_id, ARRAY['bmg.concierge.editar'], 'gerir os turnos da portaria');
    IF extract(isodow FROM p_dia) <> v_t.dia_semana OR (v_t.valido_de IS NOT NULL AND v_t.valido_de > p_dia)
       OR (v_t.valido_ate IS NOT NULL AND v_t.valido_ate < p_dia) THEN
      RAISE EXCEPTION 'BMG131: Este turno não acontece a %.', to_char(p_dia, 'DD/MM/YYYY') USING ERRCODE = '23514';
    END IF;
    v_org := v_t.organization_id; v_ed := v_t.edificio_id; v_pessoa_plano := v_t.pessoa_id;
  ELSIF v_tipo = 'limpeza' THEN
    SELECT * INTO v_l FROM public.bmg_limpeza_tarefas WHERE id = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa de limpeza não encontrada.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_l.organization_id,
                                 (SELECT organization_id FROM public.bmg_edificios WHERE id = v_l.edificio_id), 'planear a limpeza');
    v_base := CASE WHEN coalesce(v_l.ultima_em + v_l.frequencia_dias, v_hj) < v_hj THEN v_hj
                   ELSE coalesce(v_l.ultima_em + v_l.frequencia_dias, v_hj) END;
    IF NOT v_l.ativa OR p_dia < v_base OR (p_dia - v_base) % v_l.frequencia_dias <> 0 THEN
      RAISE EXCEPTION 'BMG131: Esta limpeza não está planeada para %.', to_char(p_dia, 'DD/MM/YYYY') USING ERRCODE = '23514';
    END IF;
    v_org := v_l.organization_id; v_ed := v_l.edificio_id; v_pessoa_plano := v_l.responsavel_pessoa_id;
  END IF;

  IF p_novo_dia IS NULL AND p_nova_pessoa IS NULL AND p_hora_inicio IS NULL AND p_hora_fim IS NULL AND NOT v_vagar
     AND p_duracao IS NULL AND NOT v_sem_hora THEN
    RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref,
                              'ambito', CASE WHEN v_tipo IN ('turno', 'limpeza') THEN v_amb ELSE 'registo' END, 'acao', 'sem_alteracoes');
  END IF;

  -- ---------------------------------------------------------------- a duração de uma limpeza vale sempre para toda a série
  IF v_tipo = 'limpeza' AND p_duracao IS NOT NULL THEN
    PERFORM public.bmg_guardar_tarefa_limpeza(jsonb_build_object('id', p_ref, 'duracao_min', nullif(p_duracao, 0)));
    v_l.duracao_min := nullif(p_duracao, 0);
    IF p_duracao = 0 THEN v_l.hora_prevista := NULL; END IF;
    IF p_novo_dia IS NULL AND p_nova_pessoa IS NULL AND p_hora_inicio IS NULL AND NOT v_sem_hora THEN
      RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref, 'ambito', 'serie', 'acao', 'serie');
    END IF;
  END IF;
  IF p_hora_inicio IS NOT NULL AND v_dur IS NULL AND v_tipo <> 'turno' THEN
    v_dur := CASE v_tipo WHEN 'limpeza'    THEN v_l.duracao_min
                         WHEN 'revisao'    THEN (SELECT duracao_min FROM public.bmg_equipamentos WHERE id = p_ref)
                         WHEN 'inspecao'   THEN (SELECT duracao_min FROM public.bmg_inspecoes WHERE id = p_ref)
                         WHEN 'backlog'    THEN (SELECT duracao_min FROM public.bmg_fm_backlog WHERE id = p_ref)
                         WHEN 'ocorrencia' THEN (SELECT duracao_min FROM public.bmg_ocorrencias WHERE id = p_ref) END;
    IF v_dur IS NULL THEN
      RAISE EXCEPTION 'BMG134: Diga primeiro quanto tempo demora: sem duração não se marca a hora.' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- ---------------------------------------------------------------- só este dia (ajuste)
  IF v_tipo IN ('turno', 'limpeza') AND v_amb = 'dia' THEN
    SELECT * INTO v_a FROM public.bmg_agenda_ajustes WHERE tipo = v_tipo AND ref_id = p_ref AND dia_original = p_dia FOR UPDATE;
    v_dia    := coalesce(p_novo_dia, v_a.novo_dia, p_dia);
    v_pessoa := CASE WHEN v_vagar THEN NULL
                     WHEN p_nova_pessoa IS NOT NULL THEN p_nova_pessoa
                     WHEN coalesce(v_a.vagar, false) THEN NULL
                     ELSE coalesce(v_a.nova_pessoa_id, v_pessoa_plano) END;
    IF p_nova_pessoa IS NOT NULL AND NOT public.bmg_pessoa_ativa(p_nova_pessoa, v_org) THEN
      IF v_tipo = 'turno' THEN
        RAISE EXCEPTION 'BMG014: O porteiro/rececionista tem de ser uma pessoa ativa da empresa de Concierge.' USING ERRCODE = '23514';
      END IF;
      RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
    END IF;
    IF v_tipo = 'turno' THEN
      v_hi := coalesce(p_hora_inicio, v_a.nova_hora_inicio, v_t.hora_inicio);
      v_hf := coalesce(p_hora_fim, v_a.nova_hora_fim, v_t.hora_fim);
      IF v_hi = v_hf THEN RAISE EXCEPTION 'BMG005: o fim do turno tem de ser diferente do início.' USING ERRCODE = '22023'; END IF;
      -- a mesma pessoa não pode ter dois turnos sobrepostos nesse dia (planos + ajustes; este dia deste turno fica de fora)
      IF v_pessoa IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.bmg_agenda_blocos(v_dia - (extract(isodow FROM v_dia)::int - 1), ARRAY[v_pessoa]) b
            WHERE b.tipo = 'turno' AND b.dia = v_dia AND b.pessoa_id = v_pessoa
              AND NOT (b.ref_id = p_ref AND b.dia_original = p_dia)
              AND public.bmg_turno_min(b.hora_inicio::time, b.hora_fim::time) && public.bmg_turno_min(v_hi, v_hf)) THEN
        RAISE EXCEPTION 'BMG064: Esta pessoa já tem um turno que se sobrepõe a este nesse dia.' USING ERRCODE = '23514';
      END IF;
    END IF;

    IF v_tipo = 'turno' THEN
      v_plano_hi := v_t.hora_inicio; v_plano_hf := v_t.hora_fim;
    ELSE
      v_plano_hi := v_l.hora_prevista; v_plano_hf := v_l.hora_prevista + make_interval(mins => v_l.duracao_min);
      IF v_sem_hora THEN
        IF v_plano_hi IS NOT NULL THEN
          RAISE EXCEPTION 'BMG135: Esta limpeza tem hora marcada no plano. Para a tirar, escolha «Toda a série».' USING ERRCODE = '23514';
        END IF;
        v_hi := NULL; v_hf := NULL;
      ELSIF p_hora_inicio IS NOT NULL THEN
        v_hi := p_hora_inicio; v_hf := p_hora_inicio + make_interval(mins => v_dur);
      ELSE
        v_hi := coalesce(v_a.nova_hora_inicio, v_plano_hi); v_hf := coalesce(v_a.nova_hora_fim, v_plano_hf);
      END IF;
    END IF;
    IF v_dia = p_dia AND v_pessoa IS NOT DISTINCT FROM v_pessoa_plano
       AND v_hi IS NOT DISTINCT FROM v_plano_hi AND v_hf IS NOT DISTINCT FROM v_plano_hf THEN
      -- voltou ao plano: a exceção deixa de ser precisa
      DELETE FROM public.bmg_agenda_ajustes WHERE tipo = v_tipo AND ref_id = p_ref AND dia_original = p_dia;
      v_acao := 'ajuste_removido';
    ELSE
      INSERT INTO public.bmg_agenda_ajustes AS a (organization_id, edificio_id, tipo, ref_id, dia_original, novo_dia, nova_pessoa_id,
                                                  nova_hora_inicio, nova_hora_fim, cancelado, vagar, created_by, updated_by)
      VALUES (v_org, v_ed, v_tipo, p_ref, p_dia,
              CASE WHEN v_dia <> p_dia THEN v_dia END,
              CASE WHEN v_pessoa IS DISTINCT FROM v_pessoa_plano THEN v_pessoa END,
              CASE WHEN v_hi IS DISTINCT FROM v_plano_hi OR v_hf IS DISTINCT FROM v_plano_hf THEN v_hi END,
              CASE WHEN v_hi IS DISTINCT FROM v_plano_hi OR v_hf IS DISTINCT FROM v_plano_hf THEN v_hf END,
              false, v_pessoa IS NULL AND v_pessoa_plano IS NOT NULL, auth.uid(), auth.uid())
      ON CONFLICT (tipo, ref_id, dia_original) DO UPDATE SET
        organization_id  = EXCLUDED.organization_id,
        edificio_id      = EXCLUDED.edificio_id,
        novo_dia         = EXCLUDED.novo_dia,
        nova_pessoa_id   = EXCLUDED.nova_pessoa_id,
        nova_hora_inicio = EXCLUDED.nova_hora_inicio,
        nova_hora_fim    = EXCLUDED.nova_hora_fim,
        cancelado        = false,
        vagar            = EXCLUDED.vagar,
        updated_by       = auth.uid();
      v_acao := 'ajuste';
    END IF;

  -- ---------------------------------------------------------------- toda a série (altera o plano pela função de gravar)
  ELSIF v_tipo = 'turno' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('dia_semana', extract(isodow FROM p_novo_dia)::int); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('pessoa_id', p_nova_pessoa); END IF;
    IF v_vagar THEN v_p := v_p || jsonb_build_object('pessoa_id', NULL::uuid); END IF;
    IF p_hora_inicio IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_inicio', to_char(p_hora_inicio, 'HH24:MI:SS')); END IF;
    IF p_hora_fim IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_fim', to_char(p_hora_fim, 'HH24:MI:SS')); END IF;
    PERFORM public.bmg_guardar_turno(v_p);
    -- a exceção deste dia (se havia) dava lugar ao que foi largado: passa a valer o plano
    DELETE FROM public.bmg_agenda_ajustes WHERE tipo = 'turno' AND ref_id = p_ref AND dia_original = p_dia;
    v_acao := 'serie';

  ELSIF v_tipo = 'limpeza' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('responsavel_pessoa_id', p_nova_pessoa); END IF;
    IF p_novo_dia IS NOT NULL AND p_novo_dia <> p_dia THEN
      -- desloca a série: a próxima passa de base para base + (novo − dia) ⇒ última vez = essa − frequência
      v_nova_ultima := v_base + (p_novo_dia - p_dia) - v_l.frequencia_dias;
      IF v_nova_ultima > v_hj THEN
        RAISE EXCEPTION 'BMG132: Mover toda a série para % punha a última limpeza no futuro (%). Use «Só este dia».',
          to_char(p_novo_dia, 'DD/MM/YYYY'), to_char(v_nova_ultima, 'DD/MM/YYYY') USING ERRCODE = '23514';
      END IF;
      v_p := v_p || jsonb_build_object('ultima_em', v_nova_ultima);
    END IF;
    IF p_hora_inicio IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_prevista', p_hora_inicio, 'duracao_min', v_dur); END IF;
    IF v_sem_hora THEN v_p := v_p || jsonb_build_object('hora_prevista', NULL::time); END IF;
    PERFORM public.bmg_guardar_tarefa_limpeza(v_p);
    DELETE FROM public.bmg_agenda_ajustes WHERE tipo = 'limpeza' AND ref_id = p_ref AND dia_original = p_dia;
    v_acao := 'serie';

  -- ---------------------------------------------------------------- registos (data e/ou pessoa)
  ELSIF v_tipo = 'revisao' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('proxima_revisao', p_novo_dia); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('tecnico_pessoa_id', p_nova_pessoa); END IF;
    IF v_dur IS NOT NULL OR p_duracao = 0 THEN v_p := v_p || jsonb_build_object('duracao_min', v_dur); END IF;
    IF p_hora_inicio IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_prevista', p_hora_inicio); END IF;
    IF v_sem_hora THEN v_p := v_p || jsonb_build_object('hora_prevista', NULL::time); END IF;
    PERFORM public.bmg_guardar_equipamento(v_p);
    v_acao := 'registo';
  ELSIF v_tipo = 'inspecao' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('validade', p_novo_dia); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('tecnico_pessoa_id', p_nova_pessoa); END IF;
    IF v_dur IS NOT NULL OR p_duracao = 0 THEN v_p := v_p || jsonb_build_object('duracao_min', v_dur); END IF;
    IF p_hora_inicio IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_prevista', p_hora_inicio); END IF;
    IF v_sem_hora THEN v_p := v_p || jsonb_build_object('hora_prevista', NULL::time); END IF;
    PERFORM public.bmg_guardar_inspecao(v_p);
    v_acao := 'registo';
  ELSIF v_tipo = 'backlog' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('data_prevista', p_novo_dia); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('responsavel_pessoa_id', p_nova_pessoa); END IF;
    IF v_dur IS NOT NULL OR p_duracao = 0 THEN v_p := v_p || jsonb_build_object('duracao_min', v_dur); END IF;
    IF p_hora_inicio IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_prevista', p_hora_inicio); END IF;
    IF v_sem_hora THEN v_p := v_p || jsonb_build_object('hora_prevista', NULL::time); END IF;
    PERFORM public.bmg_guardar_backlog(v_p);
    v_acao := 'registo';
  ELSIF v_tipo = 'ocorrencia' THEN
    v_p := '{}'::jsonb;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('responsavel_pessoa_id', p_nova_pessoa); END IF;
    IF p_novo_dia IS NOT NULL AND p_novo_dia <> p_dia THEN
      -- voltar ao dia em que foi registada = deixar de ter dia marcado
      v_criada := (SELECT (criada_em AT TIME ZONE 'Europe/Lisbon')::date FROM public.bmg_ocorrencias WHERE id = p_ref);
      IF p_novo_dia < v_hj AND p_novo_dia IS DISTINCT FROM v_criada THEN
        RAISE EXCEPTION 'BMG136: Não se marca uma ocorrência para um dia que já passou.' USING ERRCODE = '23514';
      END IF;
      v_p := v_p || jsonb_build_object('data_prevista', CASE WHEN p_novo_dia < v_hj THEN NULL ELSE p_novo_dia END);
    END IF;
    IF v_dur IS NOT NULL OR p_duracao = 0 THEN v_p := v_p || jsonb_build_object('duracao_min', v_dur); END IF;
    IF p_hora_inicio IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_prevista', p_hora_inicio); END IF;
    IF v_sem_hora THEN v_p := v_p || jsonb_build_object('hora_prevista', NULL::time); END IF;
    IF v_p = '{}'::jsonb THEN
      RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref, 'ambito', 'registo', 'acao', 'sem_alteracoes');
    END IF;
    PERFORM public.bmg_editar_ocorrencia(p_ref, v_p);
    v_acao := 'registo';
  END IF;

  RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref,
                            'ambito', CASE WHEN v_tipo IN ('turno', 'limpeza') THEN v_amb ELSE 'registo' END, 'acao', v_acao);
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time, boolean, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time, boolean, integer, boolean) TO authenticated, service_role;

-- 6) o detalhe de uma tarefa
CREATE FUNCTION public.bmg_ler_bloco(p_tipo text, p_ref uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_minhas uuid[];
  v_org uuid; v_ed uuid; v_pessoa uuid; v_r jsonb; v_ver boolean := false; v_minha boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_minhas := ARRAY(SELECT public.bmg_pessoas_da_sessao());

  IF p_tipo = 'limpeza' THEN
    SELECT t.organization_id, t.edificio_id, t.responsavel_pessoa_id,
           jsonb_build_object('notas', t.notas, 'frequencia_dias', t.frequencia_dias, 'espaco', s.nome, 'ultima_em', t.ultima_em)
           || coalesce((SELECT jsonb_build_object('ultima_em', r.feita_em, 'ultima_por', public.bmg_pessoa_nome(r.pessoa_id), 'ultima_nota', r.nota)
                          FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = t.id AND r.anulado_em IS NULL
                         ORDER BY r.feita_em DESC, r.registado_em DESC LIMIT 1), '{}'::jsonb)
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_limpeza_tarefas t LEFT JOIN public.bmg_espacos s ON s.id = t.espaco_id WHERE t.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver'));
  ELSIF p_tipo = 'revisao' THEN
    SELECT q.organization_id, q.edificio_id, q.tecnico_pessoa_id,
           jsonb_build_object('notas', q.notas, 'espaco', s.nome, 'equipamento', q.nome, 'equipamento_tipo', q.tipo, 'marca', q.marca,
                              'equipamento_estado', q.estado, 'validade', q.proxima_revisao, 'visitas_ano', q.visitas_ano,
                              'subcontratado', q.subcontratado, 'ultima_em', q.ultima_revisao)
           || coalesce((SELECT jsonb_build_object('ultima_em', r.dia, 'ultima_por', public.bmg_pessoa_nome(r.pessoa_id), 'ultima_nota', r.nota)
                          FROM public.bmg_manutencao_registos r WHERE r.tipo = 'revisao' AND r.equipamento_id = q.id AND r.anulado_em IS NULL
                         ORDER BY r.dia DESC, r.registado_em DESC LIMIT 1), '{}'::jsonb)
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_equipamentos q LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id WHERE q.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'));
  ELSIF p_tipo = 'inspecao' THEN
    SELECT i.organization_id, i.edificio_id, i.tecnico_pessoa_id,
           jsonb_build_object('notas', i.notas, 'espaco', s.nome, 'equipamento', q.nome, 'equipamento_tipo', q.tipo, 'marca', q.marca,
                              'equipamento_estado', q.estado, 'validade', i.validade, 'entidade', i.entidade_inspetora, 'ultima_em', i.ultima)
           || coalesce((SELECT jsonb_build_object('ultima_em', r.dia, 'ultima_por', public.bmg_pessoa_nome(r.pessoa_id), 'ultima_nota', r.nota)
                          FROM public.bmg_manutencao_registos r WHERE r.tipo = 'inspecao' AND r.inspecao_id = i.id AND r.anulado_em IS NULL
                         ORDER BY r.dia DESC, r.registado_em DESC LIMIT 1), '{}'::jsonb)
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_inspecoes i LEFT JOIN public.bmg_equipamentos q ON q.id = i.equipamento_id
      LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id WHERE i.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'));
  ELSIF p_tipo = 'ocorrencia' THEN
    -- quem reportou e o contacto ficam na ficha da ocorrência
    SELECT o.organization_id, o.edificio_id, o.responsavel_pessoa_id,
           jsonb_build_object('notas', o.descricao, 'espaco', s.nome, 'equipamento', q.nome, 'marca', q.marca, 'prioridade', o.prioridade,
                              'estado', o.estado, 'origem', o.origem, 'categoria', o.categoria, 'criada_em', o.criada_em,
                              'sla_limite', CASE WHEN o.sla_horas IS NOT NULL THEN o.criada_em + make_interval(hours => o.sla_horas) END,
                              'acesso_notas', o.acesso_notas,
                              'fotos', (SELECT coalesce(jsonb_agg(f.caminho ORDER BY f.created_at, f.id), '[]'::jsonb)
                                          FROM public.bmg_ocorrencia_fotos f WHERE f.ocorrencia_id = o.id))
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_ocorrencias o LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id
      LEFT JOIN public.bmg_equipamentos q ON q.id = o.equipamento_id WHERE o.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver')) OR v_ed IN (SELECT public.bmg_edificios_grupo_oc());
  ELSIF p_tipo = 'backlog' THEN
    SELECT b.organization_id, b.edificio_id, coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id),
           jsonb_build_object('notas', b.notas, 'espaco', s.nome, 'prioridade', b.prioridade, 'estado', b.estado, 'horizonte', b.horizonte)
           -- a estimativa só a quem já vê o FM
           || CASE WHEN b.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.fm.ver')) THEN jsonb_build_object('estimativa', b.estimativa) ELSE '{}'::jsonb END
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_fm_backlog b JOIN public.bmg_edificios e ON e.id = b.edificio_id
      LEFT JOIN public.bmg_espacos s ON s.id = b.espaco_id WHERE b.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.fm.ver'));
  ELSIF p_tipo = 'turno' THEN
    SELECT t.organization_id, t.edificio_id, t.pessoa_id, jsonb_build_object('notas', t.notas)
      INTO v_org, v_ed, v_pessoa, v_r FROM public.bmg_concierge_turnos t WHERE t.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));
  ELSE
    RAISE EXCEPTION 'BMG005: tipo de bloco desconhecido (%).', coalesce(p_tipo, 'vazio') USING ERRCODE = '22023';
  END IF;

  -- é minha (também quando me foi passada só por um dia)
  v_minha := coalesce(v_pessoa = ANY (v_minhas), false)
    OR EXISTS (SELECT 1 FROM public.bmg_agenda_ajustes a WHERE a.tipo = p_tipo AND a.ref_id = p_ref AND a.nova_pessoa_id = ANY (v_minhas)
                  AND coalesce(a.novo_dia, a.dia_original) >= public.bmg_hoje() - 7);
  IF v_org IS NULL OR NOT public.org_modulo_ativo(v_org, 'bmg_edificios') OR NOT (coalesce(v_ver, false) OR v_minha) THEN
    RAISE EXCEPTION 'BMG004: Tarefa não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_r || (SELECT jsonb_build_object('edificio', e.nome, 'morada', e.morada) FROM public.bmg_edificios e WHERE e.id = v_ed);
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_ler_bloco(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_ler_bloco(text, uuid) TO authenticated, service_role;

COMMIT;
