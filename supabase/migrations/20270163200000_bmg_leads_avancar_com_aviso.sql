-- ==============================================================================
-- 20270163200000 — BMG-Services, F2c: as leads avançam de etapa com o que falta como AVISO (decisão do utilizador, 16/12/2026)
-- ==============================================================================
-- «Tenho de conseguir avançar sem ter de preencher a 100 %. Se quiser posso preencher, mas se quiser avançar, avanço.»
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Depende de 20270163010000 e 20270163120000. Desenho: vault/olyvia-edificios/f2-desenho-bd.md (secção «Avançar com avisos»).
--
--  1. bmg_op_bloqueios: cada condição ganha a chave `duro` (boolean). Os textos, códigos e a ordem não mudam (provado abaixo).
--       aviso (duro=false): icp, sql, classificacao, ficha, diagnostico, e visita só quando o alvo é o Diagnóstico;
--       duro  (duro=true) : visita a partir do Orçamento, orcamento, metodo, controlo, r2, apresentada.
--  2. bmg_avancar_lead(uuid) → bmg_avancar_lead(uuid, boolean DEFAULT false). DROP da antiga + CREATE da nova (sem overload).
--       sem p_mesmo_assim: recusa com qualquer condição por cumprir e devolve a lista + pode_avancar_mesmo_assim;
--       com p_mesmo_assim: avança se só houver avisos e regista no histórico «avançou com N condições por cumprir: …»
--       (bmg_op_hist guarda o utilizador e a data); recusa se houver uma condição dura.
--       Continuam: um passo de cada vez, BMG057 em Fecho, bmg.comercial.editar, lead fechada recusa.
--  3. bmg_guardar_lead (BMG058) e bmg_ler_lead (pode_agendar_visita): a visita agenda-se com os critérios SQL a «sim» OU com a
--     lead já em «SQL» ou depois (senão, uma lead avançada mesmo assim nunca chegava ao orçamento).
-- Base = pg_get_functiondef vivo de 16/12/2026 (md5 do prosrc verificado antes de substituir).
-- Não muda: bmg_fechar_lead (ganha só no Fecho, proposta apresentada, CONTROLO verde, morada, nome do edifício),
-- bmg_apresentar_proposta (congelamento na R2), bmg_op_calcular (orçamento só depois da visita), bmg_op_exigir_aberta.
-- Reversão: supabase/rascunhos/f2c/REVERTER-f2c.sql. Verificação: supabase/rascunhos/f2c/POS-f2c.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  r record;
BEGIN
  IF to_regprocedure('public.bmg_avancar_lead(uuid, boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'G1: bmg_avancar_lead(uuid, boolean) já existe (esta migração só corre uma vez).';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_avancar_lead(uuid)', '1e77b01e1fac4be178f9e9f5ff31ec03'),
      ('public.bmg_op_bloqueios(uuid, integer)', 'd950eed0a020f8f17c6b9c0bdf63ab61'),
      ('public.bmg_guardar_lead(jsonb)', '3a79faa7e51a1353f3769d5137c532f7'),
      ('public.bmg_ler_lead(uuid)', '57db80eccdb4f4bc0027638296997e16')) AS x(f, md5) LOOP
    IF to_regprocedure(r.f) IS NULL OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(r.f)) <> r.md5 THEN
      RAISE EXCEPTION 'G2: % mudou desde 16/12 (ou não existe): refazer o diff antes de substituir.', r.f;
    END IF;
  END LOOP;
END;
$guardas$;

-- ==============================================================================
-- 0. Fotografia dos gates (etapas 0–10) de todas as leads, com a função antiga
-- ==============================================================================
CREATE TEMP TABLE t_f2c_antes ON COMMIT DROP AS
SELECT o.id AS oportunidade_id, k AS alvo, public.bmg_op_bloqueios(o.id, k) AS b
  FROM public.bmg_oportunidades o CROSS JOIN generate_series(0, 10) k;

-- ==============================================================================
-- 1. bmg_op_bloqueios — + chave `duro`
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_op_bloqueios(p_op uuid, p_alvo integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_icp text; v_sql text;
  v_ficha jsonb;
  v_calc jsonb;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_falta text;
  v_n integer;
  v_diag text[];
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  v_icp := public.bmg_op_checklist_estado(p_op, 'icp');
  v_sql := public.bmg_op_checklist_estado(p_op, 'sql');
  IF p_alvo >= 1 AND v_icp <> 'ok' THEN
    SELECT count(*) INTO v_n FROM public.bmg_quest_gate(p_op, 'icp');
    b := b || jsonb_build_object('codigo', 'icp', 'titulo', 'Filtro ICP', 'separador', 'qualificacao',
      'texto', CASE WHEN v_n = 1 THEN 'A pergunta do filtro ICP tem de ser «sim»'
                    ELSE 'As ' || public.bmg_quest_extenso(v_n, true) || ' perguntas do filtro ICP têm de ser «sim»' END
               || ' para a lead passar a MQL.'
               || CASE WHEN v_icp = 'falha' THEN ' Há respostas «não»: classifique como Não qualificada, com motivo, e dê sempre resposta à lead.' ELSE '' END);
  END IF;
  IF p_alvo >= 3 AND v_sql <> 'ok' THEN
    SELECT string_agg(lower(g.rotulo), '; ' ORDER BY g.k) FILTER (WHERE NOT g.ok), count(*) INTO v_falta, v_n
      FROM public.bmg_quest_gate(p_op, 'sql') WITH ORDINALITY AS g(pergunta_id, chave, rotulo, valor, ok, k);
    b := b || jsonb_build_object('codigo', 'sql', 'titulo', 'Critérios SQL na R1', 'separador', 'qualificacao',
      'texto', 'Faltam critérios SQL (' || coalesce(v_falta, '') || '). Sem '
               || CASE WHEN v_n = 1 THEN 'ele' ELSE 'os ' || public.bmg_quest_extenso(v_n, false) END || ', a lead fica MQL em nutrição.');
  END IF;
  IF p_alvo >= 4 AND coalesce(o.classificacao, '') <> 'sql' THEN
    b := b || jsonb_build_object('codigo', 'classificacao', 'titulo', 'Visita de levantamento', 'separador', 'qualificacao',
      'texto', 'A visita de levantamento só se agenda com a lead classificada como SQL.');
  END IF;
  IF p_alvo >= 5 THEN
    IF o.visita_em IS NULL OR o.visita_em > public.bmg_hoje() THEN
      b := b || jsonb_build_object('codigo', 'visita', 'titulo', 'Visita de levantamento por fazer', 'separador', 'qualificacao',
        'texto', CASE WHEN o.visita_em IS NULL THEN 'Agende e faça a visita de levantamento: a ficha preenche-se na visita.'
                      ELSE 'A visita está marcada para ' || to_char(o.visita_em, 'DD/MM/YYYY') || ': só depois se passa ao diagnóstico.' END);
    END IF;
    v_ficha := public.bmg_op_ficha_itens(p_op);
    IF (v_ficha ->> 'pct')::integer < 100 THEN
      b := b || jsonb_build_object('codigo', 'ficha', 'titulo', 'Ficha de levantamento', 'separador', 'levantamento',
        'texto', 'A ficha está a ' || (v_ficha ->> 'pct') || ' %. Se faltar um elemento, é preferível voltar do que estimar.');
    END IF;
  END IF;
  IF p_alvo >= 6 AND public.bmg_quest_estado(p_op, 'diagnostico') <> 'ok' THEN
    v_diag := ARRAY(SELECT lower(g.rotulo) FROM public.bmg_quest_gate(p_op, 'diagnostico') WITH ORDINALITY AS g(pergunta_id, chave, rotulo, valor, ok, k)
                     ORDER BY g.k);
    b := b || jsonb_build_object('codigo', 'diagnostico', 'titulo', 'Diagnóstico', 'separador', 'diagnostico',
      'texto', 'Preencha ' || public.bmg_quest_lista(v_diag) || ': alimentam o diapositivo 04 da proposta.');
  END IF;
  IF p_alvo >= 7 THEN
    v_calc := public.bmg_op_calcular(p_op);
    IF NOT coalesce((v_calc ->> 'disponivel')::boolean, false) THEN
      b := b || jsonb_build_object('codigo', 'orcamento', 'titulo', 'Orçamento por calcular', 'separador', 'orcamento',
        'texto', CASE v_calc ->> 'motivo' WHEN 'sem_visita' THEN 'O orçamento só se calcula depois da visita de levantamento.'
                                          WHEN 'sem_metodo' THEN 'Ainda não há parâmetros do Método BMG.'
                                          ELSE 'Os parâmetros do Método BMG estão incompletos.' END);
    ELSE
      IF NOT coalesce((v_calc -> 'metodo' ->> 'validada')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'metodo', 'titulo', 'Método BMG por validar', 'separador', 'orcamento',
          'texto', 'Os parâmetros do Método BMG ainda são valores de exemplo: a Direção tem de validar uma versão antes de a proposta sair.');
      END IF;
      IF NOT coalesce((v_calc ->> 'controlo_verde')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
          'texto', 'O pacote escolhido (' || o.pacote_escolhido || ') não está verde. Suba a margem ou registe a autorização da Direção.');
      END IF;
    END IF;
  END IF;
  IF p_alvo >= 8 THEN
    v_pr := public.bmg_op_proposta_atual(p_op);
    IF v_pr.r2_em IS NULL THEN
      b := b || jsonb_build_object('codigo', 'r2', 'titulo', 'R2 por agendar', 'separador', 'proposta',
        'texto', 'Agende a R2 antes de a proposta sair. A proposta apresenta-se na R2, nunca por email.');
    END IF;
    IF p_alvo >= 9 AND (v_pr.estado IS DISTINCT FROM 'apresentada') THEN
      b := b || jsonb_build_object('codigo', 'apresentada', 'titulo', 'Proposta por apresentar', 'separador', 'proposta',
        'texto', 'Registe a apresentação da proposta na R2 para começar o follow-up.');
    END IF;
  END IF;
  -- F2c (20270163200000): cada condição diz se é DURA (nunca se passa) ou só AVISO (passa-se com p_mesmo_assim).
  -- Aviso = preenchimento: ICP, SQL, classificação, ficha, diagnóstico e a visita só para entrar no Diagnóstico.
  -- Duro = a visita a partir do Orçamento (o orçamento precisa dela), orçamento calculado, Método validado, folha CONTROLO
  -- verde (aprovações da Direção), R2 agendada e proposta apresentada (congelamento na R2).
  RETURN coalesce((SELECT jsonb_agg(e.x || jsonb_build_object('duro',
                     NOT (e.x ->> 'codigo' IN ('icp', 'sql', 'classificacao', 'ficha', 'diagnostico')
                          OR (e.x ->> 'codigo' = 'visita' AND p_alvo <= 5))) ORDER BY e.k)
                     FROM jsonb_array_elements(b) WITH ORDINALITY AS e(x, k)), '[]'::jsonb);
END;
$function$;

-- ==============================================================================
-- 2. bmg_avancar_lead(uuid, boolean DEFAULT false) — sem overload
-- ==============================================================================
DROP FUNCTION public.bmg_avancar_lead(uuid);

CREATE FUNCTION public.bmg_avancar_lead(p_id uuid, p_mesmo_assim boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_idx integer;
  v_alvo text;
  b jsonb;
  v_n integer;
  v_duros integer;
  v_lista text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'avançar leads');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  v_idx := public.bmg_op_idx(o.etapa);
  IF v_idx >= 10 THEN
    RAISE EXCEPTION 'BMG057: A lead já está em Fecho: feche-a como Ganha, Perdida ou Reativável.' USING ERRCODE = '23514';
  END IF;
  v_alvo := (public.bmg_op_etapas())[v_idx + 2];
  b := public.bmg_op_bloqueios(o.id, v_idx + 1);
  v_n := jsonb_array_length(b);
  SELECT count(*) INTO v_duros FROM jsonb_array_elements(b) x WHERE coalesce((x ->> 'duro')::boolean, true);
  -- sem p_mesmo_assim, qualquer condição por cumprir recusa e devolve a lista (o ecrã pede confirmação);
  -- com p_mesmo_assim, só as condições duras recusam
  IF v_n > 0 AND (NOT coalesce(p_mesmo_assim, false) OR v_duros > 0) THEN
    RETURN jsonb_build_object('ok', false, 'etapa', o.etapa, 'alvo', v_alvo, 'bloqueios', b,
                              'pode_avancar_mesmo_assim', v_duros = 0);
  END IF;
  UPDATE public.bmg_oportunidades
     SET etapa = v_alvo, etapa_desde = now(),
         classificacao = CASE WHEN v_idx + 1 >= 3 THEN 'sql'
                              WHEN v_idx + 1 >= 1 AND classificacao IS DISTINCT FROM 'sql' THEN 'mql' ELSE classificacao END,
         updated_by = auth.uid()
   WHERE id = o.id;
  IF v_n = 0 THEN
    PERFORM public.bmg_op_hist(o.id, 'etapa', 'Lead em «' || v_alvo || '»', o.etapa, v_alvo);
  ELSE
    SELECT string_agg((x ->> 'titulo') || ' (' || (x ->> 'texto') || ')', '; ' ORDER BY k) INTO v_lista
      FROM jsonb_array_elements(b) WITH ORDINALITY AS e(x, k);
    PERFORM public.bmg_op_hist(o.id, 'etapa', 'Lead em «' || v_alvo || '»: avançou com ' || v_n
      || CASE WHEN v_n = 1 THEN ' condição por cumprir: ' ELSE ' condições por cumprir: ' END || v_lista, o.etapa, v_alvo);
  END IF;
  RETURN jsonb_build_object('ok', true, 'etapa', v_alvo, 'alvo', v_alvo, 'bloqueios', '[]'::jsonb, 'avisos', b,
                            'pode_avancar_mesmo_assim', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_avancar_lead(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_avancar_lead(uuid, boolean) TO authenticated, service_role;
COMMENT ON FUNCTION public.bmg_avancar_lead(uuid, boolean) IS
  'BMG F2c: avança a lead UM passo. Sem p_mesmo_assim recusa com qualquer condição por cumprir (devolve bloqueios[] com duro e '
  'pode_avancar_mesmo_assim). Com p_mesmo_assim avança se só houver avisos (duro=false) e regista-os no histórico.';

-- ==============================================================================
-- 3. bmg_guardar_lead (BMG058) e bmg_ler_lead (pode_agendar_visita)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_guardar_lead(p_dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_org uuid;
  o public.bmg_oportunidades%ROWTYPE;
  v_ano integer := extract(year FROM public.bmg_hoje())::integer;
  v_serv text[];
  v_c text;
  k text;
  v_livres constant text[] := ARRAY['notas', 'proxima_acao', 'responsavel_pessoa_id'];
  v_orc constant text[] := ARRAY['servicos', 'nivel'];
  v_q public.bmg_quest_perguntas%ROWTYPE;
  v_versao uuid;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOREACH k IN ARRAY ARRAY['etapa', 'classificacao', 'resultado', 'numero', 'organization_id_novo', 'edificio_id', 'fechada_em', 'demo'] LOOP
    IF p ? k AND NOT (k = 'organization_id_novo') THEN
      RAISE EXCEPTION 'BMG005: % não se altera aqui (só pelas ações da jornada).', k USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF v_id IS NULL THEN
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    PERFORM public.bmg_exigir('bmg.comercial.editar', v_org, 'criar leads');
    IF NOT public.org_modulo_ativo(v_org, 'bmg_comercial')
       OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = v_org AND op.tipo_negocio = 'gestao_fm') THEN
      RAISE EXCEPTION 'BMG003: As leads de edifícios são da BMGest (módulo Comercial).' USING ERRCODE = '42501';
    END IF;
    IF nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome (empresa ou edifício) é obrigatório.' USING ERRCODE = '22023'; END IF;
    IF nullif(btrim(p ->> 'contacto_nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: contacto_nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, proxima_acao, created_by, updated_by)
    VALUES (v_org, 'LD-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'LD', v_ano)::text, 4, '0'),
            btrim(p ->> 'nome'), btrim(p ->> 'contacto_nome'), public.bmg_hoje() + 1, auth.uid(), auth.uid())
    RETURNING * INTO o;
    v_id := o.id;
    PERFORM public.bmg_op_hist(v_id, 'criada', 'Lead criada. Responda-lhe sempre, mesmo que não avance.', NULL, 'entrada');
  ELSE
    o := public.bmg_op_obter(v_id, 'bmg.comercial.editar', 'alterar leads');
    IF o.resultado IS NOT NULL THEN
      FOR k IN SELECT jsonb_object_keys(p) LOOP
        IF k <> 'id' AND NOT (k = ANY (v_livres)) THEN
          RAISE EXCEPTION 'BMG054: A lead está fechada (%): só se alteram notas, próxima ação e responsável.', o.resultado USING ERRCODE = '23514';
        END IF;
      END LOOP;
    END IF;
    IF (p ? 'servicos' OR p ? 'nivel') THEN PERFORM public.bmg_op_exigir_aberta(o, true); END IF;
    IF p ? 'nome' AND nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    IF p ? 'contacto_nome' AND nullif(btrim(p ->> 'contacto_nome'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: contacto_nome é obrigatório.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p ? 'responsavel_pessoa_id' AND nullif(p ->> 'responsavel_pessoa_id', '') IS NOT NULL
     AND NOT public.bmg_pessoa_ativa((p ->> 'responsavel_pessoa_id')::uuid, o.organization_id) THEN
    RAISE EXCEPTION 'BMG014: O comercial responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF p ? 'servicos' THEN
    IF jsonb_typeof(p -> 'servicos') <> 'array' THEN RAISE EXCEPTION 'BMG005: servicos tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    v_serv := ARRAY(SELECT DISTINCT x FROM jsonb_array_elements_text(p -> 'servicos') x WHERE x <> 'S1' ORDER BY x);
    IF NOT (v_serv <@ ARRAY['S2', 'S3', 'S4']::text[]) THEN
      RAISE EXCEPTION 'BMG005: serviços: só S2, S3 e S4 (o S1 Facility Management está sempre incluído).' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p ? 'visita_em' AND nullif(p ->> 'visita_em', '') IS NOT NULL
     AND (p ->> 'visita_em')::date IS DISTINCT FROM o.visita_em
     AND public.bmg_op_checklist_estado(v_id, 'sql') <> 'ok'
     AND public.bmg_op_idx(o.etapa) < 3 THEN
    RAISE EXCEPTION 'BMG058: A visita de levantamento só se agenda com os cinco critérios SQL a «sim» (ou com a lead já em «SQL» ou depois).' USING ERRCODE = '23514';
  END IF;
  IF p ? 'visita_em' AND nullif(p ->> 'visita_em', '') IS NULL AND o.visita_em IS NOT NULL THEN
    PERFORM public.bmg_op_exigir_aberta(o, true);
  END IF;

  UPDATE public.bmg_oportunidades x SET
    nome              = CASE WHEN p ? 'nome'              THEN btrim(p ->> 'nome') ELSE x.nome END,
    contacto_nome     = CASE WHEN p ? 'contacto_nome'     THEN btrim(p ->> 'contacto_nome') ELSE x.contacto_nome END,
    contacto_funcao   = CASE WHEN p ? 'contacto_funcao'   THEN nullif(btrim(p ->> 'contacto_funcao'), '') ELSE x.contacto_funcao END,
    telefone          = CASE WHEN p ? 'telefone'          THEN nullif(btrim(p ->> 'telefone'), '') ELSE x.telefone END,
    email             = CASE WHEN p ? 'email'             THEN nullif(btrim(p ->> 'email'), '') ELSE x.email END,
    origem            = CASE WHEN p ? 'origem'            THEN nullif(btrim(p ->> 'origem'), '') ELSE x.origem END,
    direcao           = CASE WHEN p ? 'direcao'           THEN coalesce(lower(nullif(p ->> 'direcao', '')), 'inbound') ELSE x.direcao END,
    decisor_cargo     = CASE WHEN p ? 'decisor_cargo'     THEN nullif(btrim(p ->> 'decisor_cargo'), '') ELSE x.decisor_cargo END,
    nicho             = CASE WHEN p ? 'nicho'             THEN nullif(btrim(p ->> 'nicho'), '') ELSE x.nicho END,
    modelo            = CASE WHEN p ? 'modelo'            THEN coalesce(nullif(p ->> 'modelo', ''), 'corporate') ELSE x.modelo END,
    localizacao       = CASE WHEN p ? 'localizacao'       THEN nullif(btrim(p ->> 'localizacao'), '') ELSE x.localizacao END,
    zona              = CASE WHEN p ? 'zona'              THEN nullif(btrim(p ->> 'zona'), '') ELSE x.zona END,
    lat               = CASE WHEN p ? 'lat'               THEN nullif(p ->> 'lat', '')::numeric ELSE x.lat END,
    lng               = CASE WHEN p ? 'lng'               THEN nullif(p ->> 'lng', '')::numeric ELSE x.lng END,
    pisos             = CASE WHEN p ? 'pisos'             THEN coalesce(nullif(p ->> 'pisos', '')::smallint, 0) ELSE x.pisos END,
    caves             = CASE WHEN p ? 'caves'             THEN coalesce(nullif(p ->> 'caves', '')::smallint, 0) ELSE x.caves END,
    fracoes_por_piso  = CASE WHEN p ? 'fracoes_por_piso'  THEN coalesce(nullif(p ->> 'fracoes_por_piso', '')::smallint, 2) ELSE x.fracoes_por_piso END,
    estilo            = CASE WHEN p ? 'estilo'            THEN coalesce(nullif(p ->> 'estilo', ''), 'moderno') ELSE x.estilo END,
    nivel             = CASE WHEN p ? 'nivel'             THEN coalesce(nullif(p ->> 'nivel', ''), 'Standard') ELSE x.nivel END,
    servicos          = CASE WHEN p ? 'servicos'          THEN v_serv ELSE x.servicos END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN nullif(p ->> 'responsavel_pessoa_id', '')::uuid ELSE x.responsavel_pessoa_id END,
    proxima_acao      = CASE WHEN p ? 'proxima_acao'      THEN nullif(p ->> 'proxima_acao', '')::date ELSE x.proxima_acao END,
    r1_em             = CASE WHEN p ? 'r1_em'             THEN nullif(p ->> 'r1_em', '')::date ELSE x.r1_em END,
    visita_em         = CASE WHEN p ? 'visita_em'         THEN nullif(p ->> 'visita_em', '')::date ELSE x.visita_em END,
    motivo_classificacao = CASE WHEN p ? 'motivo_classificacao' THEN nullif(btrim(p ->> 'motivo_classificacao'), '') ELSE x.motivo_classificacao END,
    notas             = CASE WHEN p ? 'notas'             THEN nullif(p ->> 'notas', '') ELSE x.notas END,
    updated_by        = auth.uid()
  WHERE x.id = v_id;
  -- F2b: o diagnóstico vai para o questionário (versão da lead)
  IF p ?| ARRAY['diag_problemas', 'diag_solucao', 'diag_resultado'] THEN v_versao := public.bmg_quest_fixar(o); END IF;
  FOREACH k IN ARRAY ARRAY['diag_problemas', 'diag_solucao', 'diag_resultado'] LOOP
    IF p ? k THEN
      SELECT * INTO v_q FROM public.bmg_quest_perguntas
       WHERE versao_id = v_versao AND variavel = replace(k, 'diag_', 'diag.');
      IF NOT FOUND THEN
        RAISE EXCEPTION 'BMG005: % já não existe no questionário desta lead.', k USING ERRCODE = '22023';
      END IF;
      PERFORM public.bmg_quest_gravar(o, v_q, '', NULL, p -> k);
    END IF;
  END LOOP;
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_lead(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  v_idx integer;
  v_ve boolean;
  v_calc jsonb;
  v_dn integer;
  v_versao uuid;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_idx := public.bmg_op_idx(o.etapa);
  v_ve := public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id);
  v_versao := public.bmg_quest_versao_lead(o.id);
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.orcamento_id IS NOT NULL THEN SELECT * INTO v_orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id; END IF;
  v_calc := CASE WHEN v_orc.id IS NOT NULL THEN v_orc.calculo ELSE public.bmg_op_calcular(o.id) END;
  IF v_pr.estado = 'apresentada' THEN v_dn := public.bmg_hoje() - v_pr.apresentada_em; END IF;

  RETURN jsonb_build_object(
    'lead', jsonb_build_object(
      'id', o.id, 'numero', o.numero, 'organization_id', o.organization_id, 'nome', o.nome,
      'contacto_nome', o.contacto_nome, 'contacto_funcao', o.contacto_funcao, 'telefone', o.telefone, 'email', o.email,
      'origem', o.origem, 'direcao', o.direcao, 'decisor_cargo', o.decisor_cargo, 'nicho', o.nicho, 'modelo', o.modelo,
      'localizacao', o.localizacao, 'zona', o.zona, 'lat', o.lat, 'lng', o.lng, 'pisos', o.pisos, 'caves', o.caves,
      'fracoes_por_piso', o.fracoes_por_piso, 'estilo', o.estilo, 'nivel', o.nivel, 'servicos', to_jsonb(o.servicos),
      'etapa', o.etapa, 'etapa_idx', v_idx, 'etapa_desde', o.etapa_desde, 'coluna', coalesce(o.resultado, o.etapa),
      'classificacao', o.classificacao, 'motivo_classificacao', o.motivo_classificacao, 'resultado', o.resultado,
      'responsavel_pessoa_id', o.responsavel_pessoa_id,
      'responsavel_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), p.primeiro_nome) FROM public.pessoas p WHERE p.id = o.responsavel_pessoa_id),
      'proxima_acao', o.proxima_acao, 'r1_em', o.r1_em, 'visita_em', o.visita_em, 'notas', o.notas, 'demo', o.demo,
      'created_at', o.created_at, 'updated_at', o.updated_at),
    'qualificacao', jsonb_build_object(
      'icp', (SELECT jsonb_agg(jsonb_build_object('chave', q.chave, 'texto', q.rotulo,
                                                  'resposta', CASE WHEN q.tipo = 'sim_nao' THEN CASE r.valor WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END
                                                                   ELSE r.valor #>> '{}' END) ORDER BY s.ordem, q.ordem)
                FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
                LEFT JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
               WHERE q.versao_id = v_versao AND s.questionario = 'icp'),
      'sql', (SELECT jsonb_agg(jsonb_build_object('chave', q.chave, 'texto', q.rotulo,
                                                  'resposta', CASE WHEN q.tipo = 'sim_nao' THEN CASE r.valor WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END
                                                                   ELSE r.valor #>> '{}' END) ORDER BY s.ordem, q.ordem)
                FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
                LEFT JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
               WHERE q.versao_id = v_versao AND s.questionario = 'sql'),
      'icp_estado', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql_estado', public.bmg_op_checklist_estado(o.id, 'sql'),
      'pode_agendar_visita', public.bmg_op_checklist_estado(o.id, 'sql') = 'ok' OR v_idx >= 3),
    'levantamento', jsonb_build_object(
      'oper', jsonb_build_object('utilizadores', public.bmg_quest_var(o.id, 'oper.utilizadores'), 'dias', public.bmg_quest_var(o.id, 'oper.dias'),
                                 'wc', public.bmg_quest_var(o.id, 'oper.wc'), 'cestos', public.bmg_quest_var(o.id, 'oper.cestos'),
                                 'contentores', public.bmg_quest_var(o.id, 'oper.contentores'),
                                 'garagem_m2', public.bmg_quest_var(o.id, 'oper.garagem_m2'),
                                 'alcatifa_m2', public.bmg_quest_var(o.id, 'oper.alcatifa_m2'),
                                 'distancia_km', public.bmg_quest_var(o.id, 'oper.distancia_km')),
      'fm_reporting', public.bmg_quest_var(o.id, 'fm_reporting'),
      'conc', jsonb_build_object('postos', public.bmg_quest_var(o.id, 'conc.postos'), 'horas_dia', public.bmg_quest_var(o.id, 'conc.horas_dia'),
                                 'dias_semana', public.bmg_quest_var(o.id, 'conc.dias_semana'),
                                 'seguranca_noturna', public.bmg_quest_var(o.id, 'conc.seguranca_noturna')),
      'trans', jsonb_build_object('nivel', public.bmg_quest_var(o.id, 'trans.nivel'), 'janelas', public.bmg_quest_var(o.id, 'trans.janelas'),
                                  'fronteira', public.bmg_quest_var(o.id, 'trans.fronteira')),
      'zonas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.linha_id, 'zona', z.valores -> 'zonas.zona', 'area_m2', z.valores -> 'zonas.area_m2',
                                                             'cenario', z.valores -> 'zonas.cenario', 'vezes_semana', z.valores -> 'zonas.vezes_semana')
                                          ORDER BY z.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_linhas_lead(o.id, 'zonas') z),
      'fm_tarefas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.linha_id, 'tarefa', t.valores -> 'fm_tarefas.tarefa',
                                                                  'vezes_ano', t.valores -> 'fm_tarefas.vezes_ano', 'horas', t.valores -> 'fm_tarefas.horas')
                                               ORDER BY t.ordem), '[]'::jsonb)
                       FROM public.bmg_quest_linhas_lead(o.id, 'fm_tarefas') t),
      'sistemas', (SELECT jsonb_agg(jsonb_build_object('sistema', s.linha_chave, 'area', s.grupo, 'rotulo', s.rotulo,
                                                       'existe', CASE s.valores -> 'sistemas.existe' WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END,
                                                       'unidades', s.valores -> 'sistemas.unidades', 'executa', s.valores -> 'sistemas.executa',
                                                       'visitas_ano', s.valores -> 'sistemas.visitas_ano',
                                                       'horas_visita', s.valores -> 'sistemas.horas_visita',
                                                       'euro_visita', CASE WHEN v_ve THEN s.valores -> 'sistemas.euro_visita' END)
                                    ORDER BY s.ordem)
                     FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') s),
      'fotos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', ph.linha_id, 'caminho', ph.valores -> 'fotos.foto' -> 'caminho',
                                                             'legenda', ph.valores -> 'fotos.foto' -> 'legenda') ORDER BY ph.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_linhas_lead(o.id, 'fotos') ph),
      'completude', public.bmg_op_ficha_itens(o.id)),
    'diagnostico', jsonb_build_object('problemas', public.bmg_quest_var(o.id, 'diag.problemas'),
      'solucao', public.bmg_quest_var(o.id, 'diag.solucao'), 'resultado', public.bmg_quest_var(o.id, 'diag.resultado'),
      'ok', public.bmg_quest_estado(o.id, 'diagnostico') = 'ok'),
    'orcamento', jsonb_build_object(
      'margens', jsonb_build_object('Good', o.margem_good, 'Better', o.margem_better, 'Best', o.margem_best),
      'pacote_escolhido', o.pacote_escolhido, 'pacotes_ajuste', o.pacotes_ajuste,
      'congelado', v_orc.id IS NOT NULL, 'congelado_em', v_orc.criado_em,
      'calculo', public.bmg_op_calc_publico(v_calc, v_ve)),
    'proposta', CASE WHEN v_pr.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_pr.id, 'versao', v_pr.versao, 'estado', v_pr.estado, 'slides', to_jsonb(v_pr.slides),
      'slides_prontos', (SELECT count(*) FROM unnest(v_pr.slides) s WHERE s),
      'r2_em', v_pr.r2_em, 'apresentada_em', v_pr.apresentada_em, 'valida_ate', v_pr.valida_ate,
      'd_mais', v_dn, 'alerta_d30', v_dn IS NOT NULL AND v_dn >= 30 AND o.resultado IS NULL,
      'preco_mensal', v_orc.preco_mensal, 'pacote', v_orc.pacote_escolhido,
      'followups', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', fu.id, 'dia', fu.dia, 'canal', fu.canal, 'previsto', fu.previsto,
                                                                 'feito_em', fu.feito_em, 'notas', fu.notas,
                                                                 'atrasado', fu.feito_em IS NULL AND fu.previsto < public.bmg_hoje())
                                              ORDER BY fu.dia), '[]'::jsonb)
                      FROM public.bmg_op_followups fu WHERE fu.proposta_id = v_pr.id),
      'versoes_anteriores', (SELECT count(*) FROM public.bmg_op_propostas WHERE oportunidade_id = o.id AND estado = 'substituida')) END,
    'fecho', jsonb_build_object(
      'resultado', o.resultado, 'fechada_em', o.fechada_em, 'motivo', o.fecho_motivo, 'fase', o.fecho_fase,
      'concorrente', o.fecho_concorrente, 'edificio_id', o.edificio_id,
      'edificio_nome', (SELECT e.nome FROM public.bmg_edificios e WHERE e.id = o.edificio_id),
      'arranque_em', o.arranque_em, 'avaliacao_em', o.avaliacao_em,
      'contratos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'numero', k.numero, 'servico_codigo', k.servico_codigo,
                                                                 'servico_nome', k.servico_nome, 'empresa', public.bmg_nome_curto(k.organization_id),
                                                                 'valor_mensal_inicial', k.valor_mensal_inicial, 'estado', k.estado,
                                                                 'inicio', k.inicio, 'renovacao', k.renovacao)
                                              ORDER BY k.servico_codigo), '[]'::jsonb)
                      FROM public.bmg_contratos k WHERE k.oportunidade_id = o.id)),
    'reativacoes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'meses', r.meses, 'data', r.data, 'feita_em', r.feita_em,
                                                                 'resultado', r.resultado) ORDER BY r.meses), '[]'::jsonb)
                      FROM public.bmg_op_reativacoes r WHERE r.oportunidade_id = o.id),
    'bloqueios_avancar', CASE WHEN o.resultado IS NULL AND v_idx < 10 THEN public.bmg_op_bloqueios(o.id, v_idx + 1) ELSE '[]'::jsonb END,
    'proxima_etapa', CASE WHEN o.resultado IS NULL AND v_idx < 10 THEN (public.bmg_op_etapas())[v_idx + 2] END,
    'historico', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', h.tipo, 'texto', h.texto, 'etapa_de', h.etapa_de,
                                                               'etapa_para', h.etapa_para, 'em', h.em, 'por_nome', h.por_nome)
                                            ORDER BY h.em DESC), '[]'::jsonb)
                    FROM (SELECT * FROM public.bmg_op_historico WHERE oportunidade_id = o.id ORDER BY em DESC LIMIT 100) h),
    'permissoes', jsonb_build_object(
      'pode_editar', public.bmg_pode('bmg.comercial.editar', o.organization_id),
      'pode_autorizar', public.bmg_pode('bmg.comercial.autorizar_margem', o.organization_id),
      've_custos', v_ve,
      'orcamento_bloqueado', o.resultado IS NOT NULL OR coalesce(v_pr.estado = 'apresentada', false)));
END;
$function$;

-- ==============================================================================
-- 4. Prova: os gates são os mesmos (só ganharam `duro`) e os privilégios estão certos
-- ==============================================================================
DO $verificar$
DECLARE
  r record;
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM t_f2c_antes;
  FOR r IN SELECT a.oportunidade_id, a.alvo
             FROM t_f2c_antes a
            WHERE a.b IS DISTINCT FROM coalesce((SELECT jsonb_agg(e.x - 'duro' ORDER BY e.k)
                                                   FROM jsonb_array_elements(public.bmg_op_bloqueios(a.oportunidade_id, a.alvo))
                                                        WITH ORDINALITY AS e(x, k)), '[]'::jsonb) LOOP
    RAISE EXCEPTION 'C1: a lead % dá gates diferentes para a etapa %. Nada foi aplicado.', r.oportunidade_id, r.alvo;
  END LOOP;
  IF EXISTS (SELECT 1 FROM t_f2c_antes a CROSS JOIN LATERAL jsonb_array_elements(public.bmg_op_bloqueios(a.oportunidade_id, a.alvo)) x
              WHERE jsonb_typeof(x -> 'duro') <> 'boolean') THEN
    RAISE EXCEPTION 'C2: há condições sem `duro`.';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'bmg_avancar_lead') <> 1 THEN
    RAISE EXCEPTION 'V1: bmg_avancar_lead tem de ter uma só assinatura.';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.bmg_avancar_lead(uuid, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_avancar_lead(uuid, boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_op_bloqueios(uuid, integer)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_guardar_lead(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_lead(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_lead(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_guardar_lead(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: privilégios errados.';
  END IF;
  RAISE NOTICE 'F2c: % gates (leads × etapas) iguais antes e depois.', v_n;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';

COMMIT;
