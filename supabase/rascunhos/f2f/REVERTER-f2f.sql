-- ==============================================================================
-- REVERTER-f2f.sql — desfaz 20270163500000 (sistemas de manutenção). Só base RH (uetjghdkwbywbftedtth), via rhq.ps1.
-- ==============================================================================
-- Repõe BYTE A BYTE as 11 funções alteradas (pg_get_functiondef de 16/12/2026, antes da F2f), apaga as 18 funções novas,
-- as colunas rotulo/grupo/meta de bmg_op_linhas e a chave «sugerir» das linhas do rascunho, e retira a versão de
-- schema_migrations. RECUSA se alguém já usou o que a F2f trouxe (respostas «verificar» ou «outros sistemas» nas leads,
-- ou uma versão VALIDADA com regras de sugestão ou com linhas criadas pela Direção depois da F2f): decidir antes o que fazer
-- a esses dados. No fim confirma que as funções ficaram iguais às de antes (md5 do prosrc).
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bmg_op_respostas WHERE valor = '"verificar"'::jsonb) THEN
    RAISE EXCEPTION 'R1: há respostas «a verificar»: trocar por sim/não antes de reverter.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_linhas l JOIN public.bmg_quest_seccoes s ON s.id = l.seccao_id WHERE s.modo = 'linhas') THEN
    RAISE EXCEPTION 'R2: há «outros sistemas» nas leads: apagá-los (bmg_quest_linha_remover) antes de reverter.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_quest_linhas l JOIN public.bmg_quest_versoes v ON v.id = l.versao_id
              WHERE v.estado <> 'rascunho' AND l.meta ? 'sugerir') THEN
    RAISE EXCEPTION 'R3: há versões validadas com regras de sugestão (ficam, são imutáveis): reverter deixaria a chave sem uso.';
  END IF;
END;
$guardas$;

-- public.bmg_quest_normalizar(public.bmg_quest_perguntas, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_quest_normalizar(p_q bmg_quest_perguntas, p_valor jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  t text := jsonb_typeof(p_valor);
  s text;
  n numeric;
  d date;
  o jsonb;
  a jsonb := '[]'::jsonb;
  e jsonb;
  v_cam text; v_leg text;
BEGIN
  IF p_valor IS NULL OR t = 'null' THEN RETURN NULL; END IF;
  IF t IN ('string', 'number', 'boolean') THEN s := btrim(p_valor #>> '{}'); END IF;
  IF p_q.tipo NOT IN ('escolha_multipla', 'foto') AND t IN ('object', 'array') THEN
    RAISE EXCEPTION 'BMG005: %: valor inválido.', p_q.rotulo USING ERRCODE = '22023';
  END IF;
  IF t = 'string' AND s = '' AND p_q.tipo <> 'foto' THEN RETURN NULL; END IF;

  CASE p_q.tipo
  WHEN 'sim_nao' THEN
    IF t = 'boolean' THEN RETURN p_valor; END IF;
    IF lower(s) IN ('sim', 's', 'true', 't', 'yes', 'y', 'on', '1') THEN RETURN 'true'::jsonb; END IF;
    IF lower(s) IN ('nao', 'não', 'n', 'false', 'f', 'no', 'off', '0') THEN RETURN 'false'::jsonb; END IF;
    RAISE EXCEPTION 'BMG005: %: responda sim ou não.', p_q.rotulo USING ERRCODE = '22023';
  WHEN 'numero' THEN
    IF t = 'boolean' THEN RAISE EXCEPTION 'BMG005: %: tem de ser um número.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    IF t = 'string' AND s ~ '^-?[0-9]*,[0-9]+$' THEN s := replace(s, ',', '.'); END IF;   -- vírgula decimal
    BEGIN
      n := s::numeric;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG005: %: tem de ser um número.', p_q.rotulo USING ERRCODE = '22023';
    END;
    IF p_q.decimais IS NOT NULL THEN n := round(n, p_q.decimais); END IF;
    IF (p_q.minimo IS NOT NULL AND n < p_q.minimo) OR (p_q.maximo IS NOT NULL AND n > p_q.maximo) THEN
      RAISE EXCEPTION 'BMG005: %: tem de estar entre % e %.', p_q.rotulo, coalesce(p_q.minimo::text, '—'), coalesce(p_q.maximo::text, '—')
        USING ERRCODE = '22023';
    END IF;
    RETURN to_jsonb(n);
  WHEN 'texto', 'texto_longo' THEN
    IF length(s) > coalesce(p_q.maximo, 4000) THEN
      RAISE EXCEPTION 'BMG005: %: no máximo % carateres.', p_q.rotulo, coalesce(p_q.maximo, 4000)::integer USING ERRCODE = '22023';
    END IF;
    RETURN to_jsonb(s);
  WHEN 'data' THEN
    BEGIN
      d := s::date;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG005: %: data inválida (AAAA-MM-DD).', p_q.rotulo USING ERRCODE = '22023';
    END;
    RETURN to_jsonb(to_char(d, 'YYYY-MM-DD'));
  WHEN 'escolha_unica' THEN
    SELECT x INTO o FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) x
     WHERE lower(x -> 'valor' #>> '{}') = lower(s) LIMIT 1;
    IF o IS NULL AND s ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
      SELECT x INTO o FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) x
       WHERE jsonb_typeof(x -> 'valor') = 'number' AND (x ->> 'valor')::numeric = round(s::numeric) LIMIT 1;
    END IF;
    IF o IS NULL THEN RAISE EXCEPTION 'BMG005: %: opção inválida.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    RETURN o -> 'valor';
  WHEN 'escolha_multipla' THEN
    IF t <> 'array' THEN RAISE EXCEPTION 'BMG005: %: tem de ser uma lista de opções.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    FOR e IN SELECT * FROM jsonb_array_elements(p_valor) LOOP
      SELECT x INTO o FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) x
       WHERE lower(x -> 'valor' #>> '{}') = lower(e #>> '{}') LIMIT 1;
      IF o IS NULL THEN RAISE EXCEPTION 'BMG005: %: opção inválida.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    END LOOP;
    -- pela ordem das opções, sem repetidos
    SELECT coalesce(jsonb_agg(x -> 'valor' ORDER BY k), '[]'::jsonb) INTO a
      FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) WITH ORDINALITY AS t2(x, k)
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(p_valor) y WHERE lower(y #>> '{}') = lower(x -> 'valor' #>> '{}'));
    RETURN CASE WHEN jsonb_array_length(a) = 0 THEN NULL ELSE a END;
  WHEN 'foto' THEN
    IF t <> 'object' THEN RAISE EXCEPTION 'BMG005: %: {caminho, legenda}.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    v_leg := nullif(btrim(p_valor ->> 'legenda'), '');
    v_cam := nullif(btrim(p_valor ->> 'caminho'), '');
    IF v_leg IS NULL THEN RAISE EXCEPTION 'BMG005: cada fotografia precisa de legenda.' USING ERRCODE = '22023'; END IF;
    IF length(v_leg) > coalesce(p_q.maximo, 300) OR coalesce(length(v_cam), 0) > 500 THEN
      RAISE EXCEPTION 'BMG005: %: legenda ou caminho demasiado longos.', p_q.rotulo USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('caminho', v_cam, 'legenda', v_leg);
  ELSE
    RAISE EXCEPTION 'BMG005: tipo de pergunta desconhecido.' USING ERRCODE = '22023';
  END CASE;
END;
$function$;

-- public.bmg_quest_gravar(public.bmg_oportunidades, public.bmg_quest_perguntas, text, uuid, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_quest_gravar(p_op bmg_oportunidades, p_q bmg_quest_perguntas, p_linha_chave text, p_linha_id uuid, p_valor jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_modo text;
  v jsonb;
  v_lc text := coalesce(p_linha_chave, '');
BEGIN
  IF p_q.versao_id IS DISTINCT FROM public.bmg_quest_versao_lead(p_op.id)
     OR NOT EXISTS (SELECT 1 FROM public.bmg_op_questionario WHERE oportunidade_id = p_op.id AND versao_id = p_q.versao_id) THEN
    RAISE EXCEPTION 'BMG105: A pergunta não é da versão do questionário desta lead.' USING ERRCODE = '22023';
  END IF;
  SELECT modo INTO v_modo FROM public.bmg_quest_seccoes WHERE id = p_q.seccao_id;
  IF v_modo = 'simples' AND (v_lc <> '' OR p_linha_id IS NOT NULL)
     OR v_modo = 'linhas' AND (p_linha_id IS NOT NULL
                               OR NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = p_q.seccao_id AND chave = v_lc))
     OR v_modo = 'repetivel' AND (v_lc <> '' OR p_linha_id IS NULL
                                  OR NOT EXISTS (SELECT 1 FROM public.bmg_op_linhas WHERE id = p_linha_id AND oportunidade_id = p_op.id
                                                                                       AND seccao_id = p_q.seccao_id)) THEN
    RAISE EXCEPTION 'BMG105: Linha inválida para a pergunta «%».', p_q.rotulo USING ERRCODE = '22023';
  END IF;
  v := public.bmg_quest_normalizar(p_q, p_valor);
  IF v IS NULL THEN
    DELETE FROM public.bmg_op_respostas
     WHERE oportunidade_id = p_op.id AND pergunta_id = p_q.id AND linha_chave = v_lc AND linha_id IS NOT DISTINCT FROM p_linha_id;
    RETURN NULL;
  END IF;
  INSERT INTO public.bmg_op_respostas AS r (oportunidade_id, organization_id, versao_id, pergunta_id, linha_chave, linha_id, valor,
                                            so_custos, por, demo)
  VALUES (p_op.id, p_op.organization_id, p_q.versao_id, p_q.id, v_lc, p_linha_id, v, p_q.so_custos, auth.uid(), p_op.demo)
  ON CONFLICT ON CONSTRAINT bmg_op_respostas_uq DO UPDATE
     SET valor = EXCLUDED.valor, respondida_em = now(), por = EXCLUDED.por
   WHERE r.valor IS DISTINCT FROM EXCLUDED.valor;
  RETURN v;
END;
$function$;

-- public.bmg_quest_responder(uuid, uuid, jsonb, text)
CREATE OR REPLACE FUNCTION public.bmg_quest_responder(p_id uuid, p_pergunta uuid, p_valor jsonb, p_linha text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  q public.bmg_quest_perguntas%ROWTYPE;
  s public.bmg_quest_seccoes%ROWTYPE;
  v_versao uuid;
  v_lc text := '';
  v_li uuid;
  v jsonb;
  v_antes text;
  v_depois text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'responder ao questionário da lead');
  v_versao := public.bmg_quest_fixar(o);
  SELECT * INTO q FROM public.bmg_quest_perguntas WHERE id = p_pergunta AND versao_id = v_versao;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMG105: A pergunta não é da versão do questionário desta lead.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM public.bmg_quest_seccoes WHERE id = q.seccao_id;
  PERFORM public.bmg_op_exigir_aberta(o, s.questionario = 'levantamento');
  IF q.so_custos AND NOT (public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id)) THEN
    RAISE EXCEPTION 'BMG106: Esta resposta é um custo: só quem vê custos a preenche.' USING ERRCODE = '42501';
  END IF;
  IF s.modo = 'linhas' THEN
    v_lc := coalesce(p_linha, '');
  ELSIF s.modo = 'repetivel' THEN
    BEGIN
      v_li := p_linha::uuid;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG105: Linha inválida para a pergunta «%».', q.rotulo USING ERRCODE = '22023';
    END;
  ELSIF nullif(p_linha, '') IS NOT NULL THEN
    RAISE EXCEPTION 'BMG105: Esta pergunta não tem linhas.' USING ERRCODE = '22023';
  END IF;
  v_antes := public.bmg_quest_estado(o.id, s.questionario);
  v := public.bmg_quest_gravar(o, q, v_lc, v_li, p_valor);
  v_depois := public.bmg_quest_estado(o.id, s.questionario);
  IF v_depois IS DISTINCT FROM v_antes THEN
    PERFORM public.bmg_op_hist(o.id, CASE s.questionario WHEN 'levantamento' THEN 'levantamento' WHEN 'diagnostico' THEN 'editada' ELSE 'checklist' END,
      CASE s.questionario WHEN 'icp' THEN 'Filtro ICP: ' WHEN 'sql' THEN 'Critérios SQL: ' WHEN 'levantamento' THEN 'Ficha de levantamento: '
                          ELSE 'Diagnóstico: ' END
      || CASE v_depois WHEN 'ok' THEN 'completo' WHEN 'falha' THEN 'com resposta «não»' ELSE 'por completar' END);
  END IF;
  RETURN jsonb_build_object('pergunta_id', q.id, 'linha', nullif(coalesce(v_li::text, v_lc), ''), 'valor', v,
                            'estados', public.bmg_quest_estados_json(o.id));
END;
$function$;

-- public.bmg_quest_linhas_lead(uuid, text)
CREATE OR REPLACE FUNCTION public.bmg_quest_linhas_lead(p_op uuid, p_grupo text)
 RETURNS TABLE(linha_id uuid, linha_chave text, ordem integer, rotulo text, grupo text, meta jsonb, valores jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_sec uuid := public.bmg_quest_seccao_grupo(public.bmg_quest_versao_lead(p_op), p_grupo);
  v_modo text;
BEGIN
  IF v_sec IS NULL THEN RETURN; END IF;
  SELECT modo INTO v_modo FROM public.bmg_quest_seccoes WHERE id = v_sec;
  IF v_modo = 'linhas' THEN
    RETURN QUERY
      SELECT NULL::uuid, ql.chave, ql.ordem::integer, ql.rotulo, ql.grupo, ql.meta,
             coalesce((SELECT jsonb_object_agg(q.variavel, r.valor) FROM public.bmg_quest_perguntas q
                         JOIN public.bmg_op_respostas r ON r.pergunta_id = q.id AND r.oportunidade_id = p_op
                                                       AND r.linha_chave = ql.chave AND r.linha_id IS NULL
                        WHERE q.seccao_id = v_sec AND q.variavel IS NOT NULL), '{}'::jsonb)
        FROM public.bmg_quest_linhas ql WHERE ql.seccao_id = v_sec ORDER BY ql.ordem;
  ELSE
    RETURN QUERY
      SELECT l.id, NULL::text, l.ordem::integer, NULL::text, NULL::text, '{}'::jsonb,
             coalesce((SELECT jsonb_object_agg(q.variavel, r.valor) FROM public.bmg_quest_perguntas q
                         JOIN public.bmg_op_respostas r ON r.pergunta_id = q.id AND r.oportunidade_id = p_op AND r.linha_id = l.id
                        WHERE q.seccao_id = v_sec AND q.variavel IS NOT NULL), '{}'::jsonb)
        FROM public.bmg_op_linhas l WHERE l.oportunidade_id = p_op AND l.seccao_id = v_sec ORDER BY l.ordem;
  END IF;
END;
$function$;

-- public.bmg_quest_ficha(uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_ficha(p_op uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_versao uuid := public.bmg_quest_versao_lead(p_op);
  v_serv text[];
  it jsonb := '[]'::jsonb;
  s record;
  q record;
  l record;
  r record;
  v_ok boolean;
  v_n integer;
  v_k integer;
BEGIN
  SELECT o.servicos INTO v_serv FROM public.bmg_oportunidades o WHERE o.id = p_op;
  FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v_versao AND questionario = 'levantamento' ORDER BY ordem LOOP
    IF NOT public.bmg_quest_cond(p_op, v_versao, s.visivel_se, v_serv, NULL, '', NULL) THEN CONTINUE; END IF;
    IF s.modo = 'simples' THEN
      FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha' ORDER BY ordem LOOP
        IF NOT public.bmg_quest_visivel(p_op, q.id, '', NULL, v_serv) THEN CONTINUE; END IF;
        it := it || jsonb_build_object('item', coalesce(q.rotulo_item, q.rotulo),
                                       'ok', public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, public.bmg_quest_valor(p_op, q.id, '', NULL)),
                                       'separador', s.separador);
      END LOOP;
    ELSIF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha') THEN
      CONTINUE;
    ELSIF s.modo = 'repetivel' THEN
      v_ok := EXISTS (SELECT 1 FROM public.bmg_op_linhas x WHERE x.oportunidade_id = p_op AND x.seccao_id = s.id);
      IF v_ok THEN
        <<linhas>>
        FOR r IN SELECT x.id FROM public.bmg_op_linhas x WHERE x.oportunidade_id = p_op AND x.seccao_id = s.id ORDER BY x.ordem LOOP
          FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha' ORDER BY ordem LOOP
            IF public.bmg_quest_visivel(p_op, q.id, '', r.id, v_serv)
               AND NOT public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, public.bmg_quest_valor(p_op, q.id, '', r.id)) THEN
              v_ok := false;
              EXIT linhas;
            END IF;
          END LOOP;
        END LOOP;
      END IF;
      it := it || jsonb_build_object('item', coalesce(s.rotulo_item, s.titulo), 'ok', v_ok, 'separador', s.separador);
    ELSE   -- linhas fixas: um item por linha
      FOR l IN SELECT * FROM public.bmg_quest_linhas WHERE seccao_id = s.id ORDER BY ordem LOOP
        v_ok := true;
        FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha' ORDER BY ordem LOOP
          IF public.bmg_quest_visivel(p_op, q.id, l.chave, NULL, v_serv)
             AND NOT public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, public.bmg_quest_valor(p_op, q.id, l.chave, NULL)) THEN
            v_ok := false;
            EXIT;
          END IF;
        END LOOP;
        it := it || jsonb_build_object('item', coalesce(s.rotulo_item, '') || l.rotulo, 'ok', v_ok, 'separador', s.separador);
      END LOOP;
    END IF;
  END LOOP;
  v_n := jsonb_array_length(it);
  SELECT count(*) INTO v_k FROM jsonb_array_elements(it) x WHERE (x ->> 'ok')::boolean;
  RETURN jsonb_build_object('itens', it, 'pct', CASE WHEN v_n = 0 THEN 0 ELSE round(v_k * 100.0 / v_n)::integer END,
                            'em_falta', (SELECT coalesce(jsonb_agg(x -> 'item'), '[]'::jsonb) FROM jsonb_array_elements(it) x
                                          WHERE NOT (x ->> 'ok')::boolean));
END;
$function$;

-- public.bmg_quest_ler_lead(uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_ler_lead(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_versao uuid;
  v_ve boolean;
  v_ed boolean;
  v_apres boolean;
  v_serv text[];
  qq jsonb;
  s record;
  q record;
  l record;
  v_secs jsonb;
  v_def jsonb;
  e jsonb;
  v_pergs jsonb;
  v_lins jsonb;
  v_resp jsonb;
  v_val jsonb;
  v_vis boolean;
  v_qs jsonb := '[]'::jsonb;
  v_est jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_versao := public.bmg_quest_versao_lead(o.id);
  v_ve := public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id);
  v_ed := public.bmg_pode('bmg.comercial.editar', o.organization_id);
  v_apres := EXISTS (SELECT 1 FROM public.bmg_op_propostas p WHERE p.oportunidade_id = o.id AND p.estado = 'apresentada');
  v_serv := o.servicos;
  v_est := public.bmg_quest_estados_json(o.id);

  FOR qq IN SELECT * FROM jsonb_array_elements(public.bmg_quest_questionarios()) LOOP
    v_secs := '[]'::jsonb;
    FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v_versao AND questionario = qq ->> 'chave' ORDER BY ordem LOOP
      -- a definição das perguntas (colunas, nas secções de linhas); nas simples junta-se a resposta a cada uma
      v_def := public.bmg_quest_seccao_json(s.id) -> 'perguntas';
      v_pergs := '[]'::jsonb;
      v_lins := '[]'::jsonb;
      IF s.modo = 'simples' THEN
        FOR e IN SELECT x FROM jsonb_array_elements(v_def) x LOOP
          SELECT * INTO q FROM public.bmg_quest_perguntas WHERE id = (e ->> 'id')::uuid;
          v_val := public.bmg_quest_valor(o.id, q.id, '', NULL);
          v_vis := public.bmg_quest_visivel(o.id, q.id, '', NULL, v_serv);
          v_pergs := v_pergs || jsonb_build_array(e || jsonb_build_object(
                       'visivel', v_vis,
                       'resposta', CASE WHEN q.so_custos AND NOT v_ve THEN NULL ELSE v_val END,
                       'oculta', q.so_custos AND NOT v_ve AND v_val IS NOT NULL,
                       'ok', public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, v_val)));
        END LOOP;
      ELSE
        v_pergs := v_def;
        FOR l IN SELECT x.id AS linha_id, x.ordem, NULL::text AS chave, NULL::text AS rotulo, NULL::text AS grupo, NULL::jsonb AS meta
                   FROM public.bmg_op_linhas x WHERE s.modo = 'repetivel' AND x.oportunidade_id = o.id AND x.seccao_id = s.id
                 UNION ALL
                 SELECT NULL::uuid, y.ordem, y.chave, y.rotulo, y.grupo, y.meta
                   FROM public.bmg_quest_linhas y WHERE s.modo = 'linhas' AND y.seccao_id = s.id
                 ORDER BY 2 LOOP
          v_resp := '{}'::jsonb;
          FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id ORDER BY ordem LOOP
            v_val := public.bmg_quest_valor(o.id, q.id, coalesce(l.chave, ''), l.linha_id);
            v_resp := v_resp || jsonb_build_object(q.chave, jsonb_build_object(
              'valor', CASE WHEN q.so_custos AND NOT v_ve THEN NULL ELSE v_val END,
              'oculta', q.so_custos AND NOT v_ve AND v_val IS NOT NULL,
              'visivel', public.bmg_quest_visivel(o.id, q.id, coalesce(l.chave, ''), l.linha_id, v_serv),
              'ok', public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, v_val)));
          END LOOP;
          v_lins := v_lins || jsonb_build_object('id', l.linha_id, 'chave', l.chave, 'rotulo', l.rotulo, 'grupo', l.grupo,
                                                 'meta', l.meta, 'ordem', l.ordem, 'respostas', v_resp);
        END LOOP;
      END IF;
      v_secs := v_secs || jsonb_build_object(
        'id', s.id, 'chave', s.chave, 'titulo', s.titulo, 'ajuda', s.ajuda, 'ordem', s.ordem, 'modo', s.modo, 'separador', s.separador,
        'rotulo_item', s.rotulo_item, 'visivel_se', s.visivel_se,
        'visivel', public.bmg_quest_cond(o.id, v_versao, s.visivel_se, v_serv, NULL, '', NULL),
        'perguntas', v_pergs, 'linhas', v_lins);
    END LOOP;
    v_qs := v_qs || jsonb_build_array(qq || jsonb_build_object(
      'estado', CASE qq ->> 'chave' WHEN 'levantamento' THEN CASE WHEN (v_est -> 'ficha' ->> 'pct')::integer = 100 THEN 'ok' ELSE 'por' END
                                    ELSE v_est ->> (qq ->> 'chave') END,
      'pode_responder', v_ed AND o.resultado IS NULL AND NOT (qq ->> 'chave' = 'levantamento' AND v_apres),
      'seccoes', v_secs));
  END LOOP;

  RETURN jsonb_build_object(
    'lead_id', o.id,
    'versao', (SELECT jsonb_build_object('id', v.id, 'versao', v.versao, 'estado', v.estado, 'validado_em', v.validado_em,
                                         'fixada', q2.oportunidade_id IS NOT NULL, 'fixada_em', q2.fixada_em)
                 FROM public.bmg_quest_versoes v LEFT JOIN public.bmg_op_questionario q2 ON q2.oportunidade_id = o.id
                WHERE v.id = v_versao),
    'versao_em_vigor', public.bmg_quest_em_vigor(o.organization_id),
    'desatualizada', v_versao IS DISTINCT FROM public.bmg_quest_em_vigor(o.organization_id),
    'servicos', to_jsonb(ARRAY['S1'] || o.servicos),
    'estados', v_est,
    'questionarios', v_qs,
    'permissoes', jsonb_build_object('pode_editar', v_ed, 've_custos', v_ve, 'fechada', o.resultado IS NOT NULL,
                                     'proposta_apresentada', v_apres));
END;
$function$;

-- public.bmg_quest_guardar_linha(uuid, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_quest_guardar_linha(p_versao uuid, p_dados jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_sec uuid := nullif(p ->> 'seccao_id', '')::uuid;
  v_c text;
BEGIN
  v := public.bmg_quest_rascunho(p_versao, 'alterar o questionário das leads');
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF p ? 'meta' AND jsonb_typeof(p -> 'meta') <> 'object' THEN RAISE EXCEPTION 'BMG005: meta tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    IF v_sec IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_quest_seccoes WHERE id = v_sec AND versao_id = v.id AND modo = 'linhas') THEN
      RAISE EXCEPTION 'BMG004: Secção de linhas não encontrada neste rascunho.' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.bmg_quest_linhas (versao_id, organization_id, seccao_id, chave, rotulo, grupo, ordem, meta, demo)
    VALUES (v.id, v.organization_id, v_sec, lower(btrim(p ->> 'chave')), btrim(p ->> 'rotulo'), nullif(btrim(p ->> 'grupo'), ''),
            coalesce(nullif(p ->> 'ordem', '')::smallint, (SELECT coalesce(max(ordem), 0) + 1 FROM public.bmg_quest_linhas WHERE seccao_id = v_sec)),
            coalesce(p -> 'meta', '{}'::jsonb), v.demo)
    RETURNING id INTO v_id;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE id = v_id AND versao_id = v.id) THEN
      RAISE EXCEPTION 'BMG004: Linha não encontrada neste rascunho.' USING ERRCODE = 'P0002';
    END IF;
    UPDATE public.bmg_quest_linhas x SET
      chave  = CASE WHEN p ? 'chave' THEN lower(btrim(p ->> 'chave')) ELSE x.chave END,
      rotulo = CASE WHEN p ? 'rotulo' THEN btrim(p ->> 'rotulo') ELSE x.rotulo END,
      grupo  = CASE WHEN p ? 'grupo' THEN nullif(btrim(p ->> 'grupo'), '') ELSE x.grupo END,
      ordem  = CASE WHEN p ? 'ordem' THEN (p ->> 'ordem')::smallint ELSE x.ordem END,
      meta   = CASE WHEN p ? 'meta' THEN p -> 'meta' ELSE x.meta END
    WHERE x.id = v_id;
  END IF;
  RETURN public.bmg_quest_seccao_json((SELECT seccao_id FROM public.bmg_quest_linhas WHERE id = v_id));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- public.bmg_quest_apagar(uuid, text, uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_apagar(p_versao uuid, p_tipo text, p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  v_n integer;
BEGIN
  v := public.bmg_quest_rascunho(p_versao, 'alterar o questionário das leads');
  CASE p_tipo
    WHEN 'seccao'   THEN DELETE FROM public.bmg_quest_seccoes   WHERE id = p_id AND versao_id = v.id;
    WHEN 'pergunta' THEN DELETE FROM public.bmg_quest_perguntas WHERE id = p_id AND versao_id = v.id;
    WHEN 'linha'    THEN DELETE FROM public.bmg_quest_linhas    WHERE id = p_id AND versao_id = v.id;
    ELSE RAISE EXCEPTION 'BMG005: p_tipo inválido (seccao, pergunta ou linha).' USING ERRCODE = '22023';
  END CASE;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE EXCEPTION 'BMG004: Não encontrado neste rascunho.' USING ERRCODE = 'P0002'; END IF;
END;
$function$;

-- public.bmg_quest_validacao(uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_validacao(p_versao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  pr jsonb := '[]'::jsonb;
  qq jsonb;
  r record;
  q record;
  x record;
  ref record;
  c jsonb;
  v_ch text;
  v_n integer;
  k_eq constant text[] := ARRAY['elevador', 'bomba_agua', 'portao_garagem', 'quadro_eletrico', 'avac', 'extintores', 'grupo_gerador',
                                'videoporteiro', 'outro'];
  k_esp constant text[] := ARRAY['cave', 'rc', 'piso', 'cobertura', 'maquinas', 'elevador', 'outro'];
BEGIN
  -- 1. cada questionário tem pelo menos uma pergunta que conta para o seu gate
  FOR qq IN SELECT * FROM jsonb_array_elements(public.bmg_quest_questionarios()) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
                    WHERE p.versao_id = p_versao AND s.questionario = qq ->> 'chave' AND p.papel_gate = qq ->> 'papel_gate') THEN
      pr := pr || jsonb_build_object('codigo', 'sem_gate', 'texto',
        '«' || (qq ->> 'titulo') || '» precisa de pelo menos uma pergunta que conte para o gate.');
    END IF;
  END LOOP;
  -- 2. secções
  FOR r IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = p_versao ORDER BY questionario, ordem LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas WHERE seccao_id = r.id) THEN
      pr := pr || jsonb_build_object('codigo', 'seccao_vazia', 'texto', 'A secção «' || r.titulo || '» não tem perguntas.');
    END IF;
    IF r.modo = 'linhas' AND NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = r.id) THEN
      pr := pr || jsonb_build_object('codigo', 'seccao_sem_linhas', 'texto', 'A secção «' || r.titulo || '» é de linhas mas não tem linhas.');
    END IF;
    c := r.visivel_se;
    IF c IS NOT NULL AND c <> '{}'::jsonb THEN
      IF c ? 'servico' THEN
        IF NOT (c ->> 'servico' = ANY (ARRAY['S1', 'S2', 'S3', 'S4'])) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto', 'Secção «' || r.titulo || '»: serviço inválido na condição.');
        END IF;
      ELSE
        SELECT p.*, s.modo AS smodo INTO ref FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
         WHERE p.versao_id = p_versao AND p.chave = c ->> 'pergunta';
        IF NOT FOUND OR ref.smodo <> 'simples' OR ref.seccao_id = r.id
           OR NOT (coalesce(c ->> 'op', 'igual') = ANY (ARRAY['igual', 'diferente', 'preenchida', 'vazia', 'contem'])) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto',
            'Secção «' || r.titulo || '»: a condição tem de ser um serviço ou uma pergunta simples de outra secção.');
        END IF;
      END IF;
    END IF;
  END LOOP;
  -- 3. perguntas
  FOR q IN SELECT p.*, s.questionario, s.modo AS smodo, s.visivel_se AS svis, s.titulo AS stitulo
             FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
            WHERE p.versao_id = p_versao ORDER BY s.questionario, s.ordem, p.ordem LOOP
    IF q.papel_gate IS NOT NULL AND q.papel_gate <> (CASE q.questionario WHEN 'levantamento' THEN 'ficha' ELSE q.questionario END) THEN
      pr := pr || jsonb_build_object('codigo', 'papel', 'texto', '«' || q.rotulo || '»: o papel no gate não é deste questionário.');
    END IF;
    IF q.papel_gate IN ('icp', 'sql') AND q.tipo <> 'sim_nao' THEN
      pr := pr || jsonb_build_object('codigo', 'tipo_gate', 'texto', '«' || q.rotulo || '»: no ICP e no SQL, só perguntas sim/não contam para o gate.');
    END IF;
    IF q.tipo IN ('escolha_unica', 'escolha_multipla')
       AND (q.opcoes IS NULL OR jsonb_array_length(q.opcoes) < 2
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(q.opcoes) o
                        WHERE jsonb_typeof(o) <> 'object' OR NOT (o ? 'valor') OR jsonb_typeof(o -> 'valor') NOT IN ('string', 'number')
                           OR nullif(btrim(o ->> 'rotulo'), '') IS NULL)
            OR (SELECT count(DISTINCT lower(o -> 'valor' #>> '{}')) FROM jsonb_array_elements(q.opcoes) o) <> jsonb_array_length(q.opcoes)) THEN
      pr := pr || jsonb_build_object('codigo', 'opcoes', 'texto',
        '«' || q.rotulo || '»: precisa de pelo menos 2 opções {valor, rotulo}, sem valores repetidos.');
    END IF;
    IF q.tipo NOT IN ('numero', 'texto', 'texto_longo', 'foto') AND (q.minimo IS NOT NULL OR q.maximo IS NOT NULL) THEN
      pr := pr || jsonb_build_object('codigo', 'limites', 'texto', '«' || q.rotulo || '»: mínimo/máximo só em números e textos.');
    END IF;
    -- condição
    c := q.visivel_se;
    IF c IS NOT NULL AND c <> '{}'::jsonb THEN
      IF c ? 'servico' THEN
        IF NOT (c ->> 'servico' = ANY (ARRAY['S1', 'S2', 'S3', 'S4'])) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto', '«' || q.rotulo || '»: serviço inválido na condição.');
        END IF;
      ELSE
        SELECT p.*, s.modo AS smodo INTO ref FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
         WHERE p.versao_id = p_versao AND p.chave = c ->> 'pergunta';
        IF NOT FOUND OR ref.id = q.id
           OR NOT (coalesce(c ->> 'op', 'igual') = ANY (ARRAY['igual', 'diferente', 'preenchida', 'vazia', 'contem']))
           OR (coalesce(c ->> 'op', 'igual') IN ('igual', 'diferente', 'contem') AND NOT (c ? 'valor'))
           OR (ref.smodo <> 'simples' AND ref.seccao_id <> q.seccao_id) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto',
            '«' || q.rotulo || '»: a condição tem de apontar para outra pergunta simples (ou da mesma linha), com op e valor válidos.');
        END IF;
      END IF;
      -- ciclos (segue a cadeia de condições)
      v_ch := q.chave; v_n := 0;
      LOOP
        SELECT p.visivel_se ->> 'pergunta' INTO v_ch FROM public.bmg_quest_perguntas p WHERE p.versao_id = p_versao AND p.chave = v_ch;
        v_n := v_n + 1;
        EXIT WHEN v_ch IS NULL OR v_n > 8;
        IF v_ch = q.chave THEN
          pr := pr || jsonb_build_object('codigo', 'ciclo', 'texto', '«' || q.rotulo || '»: as condições formam um ciclo.');
          EXIT;
        END IF;
      END LOOP;
      IF v_n > 8 THEN pr := pr || jsonb_build_object('codigo', 'ciclo', 'texto', '«' || q.rotulo || '»: cadeia de condições longa demais.'); END IF;
    END IF;
    -- variável
    IF q.variavel IS NOT NULL THEN
      SELECT * INTO x FROM public.bmg_quest_variaveis WHERE chave = q.variavel;
      IF x.questionario <> q.questionario OR x.modo <> q.smodo OR NOT (q.tipo = ANY (x.tipos)) THEN
        pr := pr || jsonb_build_object('codigo', 'variavel', 'texto', '«' || q.rotulo || '»: a variável ' || q.variavel
          || ' pede ' || x.modo || ' (' || array_to_string(x.tipos, ' ou ') || ') no questionário ' || x.questionario || '.');
      END IF;
      IF x.calculo AND ((x.servico IS NULL AND q.svis IS NOT NULL AND q.svis <> '{}'::jsonb)
                        OR (x.servico IS NOT NULL AND q.svis IS DISTINCT FROM jsonb_build_object('servico', x.servico))) THEN
        pr := pr || jsonb_build_object('codigo', 'variavel_servico', 'texto', 'A secção «' || q.stitulo || '» entra no orçamento: tem de '
          || CASE WHEN x.servico IS NULL THEN 'aparecer sempre.' ELSE 'aparecer só com o serviço ' || x.servico || '.' END);
      END IF;
      IF x.opcoes_permitidas IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(q.opcoes, '[]'::jsonb)) o
                                                      WHERE NOT (x.opcoes_permitidas @> jsonb_build_array(o -> 'valor'))) THEN
        pr := pr || jsonb_build_object('codigo', 'variavel_opcoes', 'texto', '«' || q.rotulo || '»: as opções só podem ser '
          || (SELECT string_agg(e #>> '{}', ', ') FROM jsonb_array_elements(x.opcoes_permitidas) e) || ' (o cálculo lê estes valores).');
      END IF;
    END IF;
  END LOOP;
  -- 4. variáveis do cálculo: todas presentes; as do mesmo grupo na mesma secção
  FOR x IN SELECT * FROM public.bmg_quest_variaveis WHERE calculo ORDER BY ordem LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas WHERE versao_id = p_versao AND variavel = x.chave) THEN
      pr := pr || jsonb_build_object('codigo', 'variavel_em_falta', 'texto', 'Falta a pergunta do cálculo «' || x.descricao || '» (' || x.chave || ').');
    END IF;
  END LOOP;
  FOR r IN SELECT vv.grupo FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_variaveis vv ON vv.chave = p.variavel
            WHERE p.versao_id = p_versao AND vv.grupo IS NOT NULL GROUP BY vv.grupo HAVING count(DISTINCT p.seccao_id) > 1 LOOP
    pr := pr || jsonb_build_object('codigo', 'variavel_grupo', 'texto', 'As perguntas de «' || r.grupo || '» têm de ficar na mesma secção.');
  END LOOP;
  -- 5. linhas dos sistemas: o equipamento e o espaço que a lead ganha cria
  FOR r IN SELECT l.* FROM public.bmg_quest_linhas l
            WHERE l.seccao_id = public.bmg_quest_seccao_grupo(p_versao, 'sistemas')
              AND (NOT (coalesce(l.meta ->> 'equipamento_tipo', '') = ANY (k_eq))
                   OR (l.meta ->> 'espaco_tipo' IS NOT NULL AND NOT (l.meta ->> 'espaco_tipo' = ANY (k_esp)))) LOOP
    pr := pr || jsonb_build_object('codigo', 'linha_meta', 'texto', 'Sistema «' || r.rotulo || '»: tipo de equipamento ('
      || array_to_string(k_eq, ', ') || ') ou espaço (' || array_to_string(k_esp, ', ') || ') inválido.');
  END LOOP;
  RETURN pr;
END;
$function$;

-- public.bmg_guardar_levantamento(uuid, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_guardar_levantamento(p_id uuid, p_ficha jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  f jsonb := coalesce(p_ficha, '{}'::jsonb);
  e jsonb;
  m record;
  g record;
  v_k integer;
  v_c text;
  v_versao uuid;
  v_sec uuid;
  v_lin uuid;
  q public.bmg_quest_perguntas%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'preencher a ficha de levantamento');
  PERFORM public.bmg_op_exigir_aberta(o, true);
  IF jsonb_typeof(f) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_ficha tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  v_versao := public.bmg_quest_fixar(o);

  -- campos simples: parte.chave → variável
  FOR m IN SELECT * FROM (VALUES
      ('oper', 'utilizadores', 'oper.utilizadores'), ('oper', 'dias', 'oper.dias'), ('oper', 'wc', 'oper.wc'), ('oper', 'cestos', 'oper.cestos'),
      ('oper', 'contentores', 'oper.contentores'), ('oper', 'garagem_m2', 'oper.garagem_m2'), ('oper', 'alcatifa_m2', 'oper.alcatifa_m2'),
      ('oper', 'distancia_km', 'oper.distancia_km'), (NULL, 'fm_reporting', 'fm_reporting'),
      ('conc', 'postos', 'conc.postos'), ('conc', 'horas_dia', 'conc.horas_dia'), ('conc', 'dias_semana', 'conc.dias_semana'),
      ('conc', 'seguranca_noturna', 'conc.seguranca_noturna'),
      ('trans', 'nivel', 'trans.nivel'), ('trans', 'janelas', 'trans.janelas'), ('trans', 'fronteira', 'trans.fronteira')) AS x(parte, chave, variavel) LOOP
    e := CASE WHEN m.parte IS NULL THEN f ELSE coalesce(f -> m.parte, '{}'::jsonb) END;
    IF jsonb_typeof(e) <> 'object' OR NOT (e ? m.chave) THEN CONTINUE; END IF;
    SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = m.variavel;
    IF NOT FOUND THEN CONTINUE; END IF;
    PERFORM public.bmg_quest_gravar(o, q, '', NULL, e -> m.chave);
  END LOOP;

  -- listas repetíveis: cada lista enviada substitui as linhas da lead
  FOR g IN SELECT * FROM (VALUES
      ('zonas', 'zonas', ARRAY['zona', 'area_m2', 'cenario', 'vezes_semana']),
      ('fm_tarefas', 'fm_tarefas', ARRAY['tarefa', 'vezes_ano', 'horas']),
      ('fotos', 'fotos', NULL::text[])) AS x(lista, grupo, campos) LOOP
    IF NOT (f ? g.lista) THEN CONTINUE; END IF;
    IF jsonb_typeof(f -> g.lista) <> 'array' THEN
      RAISE EXCEPTION 'BMG005: % tem de ser uma lista.', g.lista USING ERRCODE = '22023';
    END IF;
    v_sec := public.bmg_quest_seccao_grupo(v_versao, g.grupo);
    IF v_sec IS NULL THEN CONTINUE; END IF;
    DELETE FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = v_sec;
    v_k := 0;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> g.lista) LOOP
      v_k := v_k + 1;
      IF g.lista = 'fotos' AND nullif(btrim(e ->> 'legenda'), '') IS NULL THEN
        RAISE EXCEPTION 'BMG005: cada fotografia precisa de legenda.' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.bmg_op_linhas (oportunidade_id, organization_id, seccao_id, ordem, por, demo)
      VALUES (o.id, o.organization_id, v_sec, v_k, auth.uid(), o.demo)
      RETURNING id INTO v_lin;
      IF g.lista = 'fotos' THEN
        SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = 'fotos.foto';
        IF FOUND THEN
          PERFORM public.bmg_quest_gravar(o, q, '', v_lin, jsonb_build_object('caminho', e -> 'caminho', 'legenda', e -> 'legenda'));
        END IF;
      ELSE
        FOR m IN SELECT unnest(g.campos) AS chave LOOP
          IF jsonb_typeof(e) <> 'object' OR NOT (e ? m.chave) THEN CONTINUE; END IF;
          SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = g.grupo || '.' || m.chave;
          IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, '', v_lin, e -> m.chave); END IF;
        END LOOP;
      END IF;
    END LOOP;
  END LOOP;

  -- sistemas (linhas fixas): a lista enviada substitui as respostas; sem «existe» = por responder
  IF f ? 'sistemas' THEN
    IF jsonb_typeof(f -> 'sistemas') <> 'array' THEN RAISE EXCEPTION 'BMG005: sistemas tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    v_sec := public.bmg_quest_seccao_grupo(v_versao, 'sistemas');
    IF v_sec IS NOT NULL THEN
      DELETE FROM public.bmg_op_respostas r USING public.bmg_quest_perguntas qq
       WHERE r.oportunidade_id = o.id AND r.pergunta_id = qq.id AND qq.seccao_id = v_sec;
      FOR e IN SELECT * FROM jsonb_array_elements(f -> 'sistemas') LOOP
        IF nullif(e ->> 'existe', '') IS NULL THEN CONTINUE; END IF;   -- por responder = sem linha
        IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = v_sec AND chave = e ->> 'sistema') THEN
          RAISE EXCEPTION 'BMG005: sistema desconhecido: %.', e ->> 'sistema' USING ERRCODE = '22023';
        END IF;
        FOR m IN SELECT unnest(ARRAY['existe', 'unidades', 'executa', 'visitas_ano', 'horas_visita', 'euro_visita']) AS chave LOOP
          IF NOT (e ? m.chave) THEN CONTINUE; END IF;
          SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = 'sistemas.' || m.chave;
          IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, e ->> 'sistema', NULL, e -> m.chave); END IF;
        END LOOP;
      END LOOP;
    END IF;
  END IF;
  PERFORM public.bmg_op_hist(o.id, 'levantamento', 'Ficha de levantamento atualizada');
  RETURN public.bmg_op_ficha_itens(o.id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- public.bmg_op_bloqueios(uuid, integer)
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
    -- F2e (20270163420000): o diagnóstico são problemas; continua a ser aviso (duro = false, mais abaixo).
    b := b || jsonb_build_object('codigo', 'diagnostico', 'titulo', 'Diagnóstico', 'separador', 'diagnostico',
      'texto', CASE WHEN NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas x WHERE x.oportunidade_id = p_op)
                    THEN 'Registe pelo menos um problema, com o serviço que o resolve, a solução e o resultado: alimentam o diapositivo 04 da proposta.'
                    ELSE 'Complete pelo menos um problema com o serviço que o resolve, a solução e o resultado: alimentam o diapositivo 04 da proposta.' END);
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

DROP FUNCTION public.bmg_quest_sistemas_sugestoes(uuid);
DROP FUNCTION public.bmg_quest_sistemas_catalogo(uuid, uuid);
DROP FUNCTION public.bmg_quest_sistema_adicionar(uuid, jsonb);
DROP FUNCTION public.bmg_quest_sistema_editar(uuid, uuid, jsonb);
DROP FUNCTION public.bmg_quest_linha_meta(uuid, jsonb);
DROP FUNCTION public.bmg_quest_sugerir_avaliar(uuid, jsonb);
DROP FUNCTION public.bmg_quest_sugerir_problemas(uuid, jsonb);
DROP FUNCTION public.bmg_quest_sugerir_regra(jsonb, text);
DROP FUNCTION public.bmg_quest_sugerir_campos();
DROP FUNCTION public.bmg_quest_sugerir_fabrica();
DROP FUNCTION public.bmg_quest_chave_livre(uuid, text);
DROP FUNCTION public.bmg_quest_espaco_tipos();
DROP FUNCTION public.bmg_quest_equip_tipos();
DROP FUNCTION public.bmg_quest_ficha_avisos(uuid);
DROP FUNCTION public.bmg_quest_por_verificar_texto(jsonb);
DROP FUNCTION public.bmg_quest_por_verificar(uuid);
DROP FUNCTION public.bmg_quest_valor_calculo(text, jsonb);
DROP FUNCTION public.bmg_quest_aceita_verificar(text);

-- a chave «sugerir» só existe nas linhas do rascunho (as validadas foram recusadas em R3)
UPDATE public.bmg_quest_linhas l SET meta = l.meta - 'sugerir'
  FROM public.bmg_quest_versoes v WHERE v.id = l.versao_id AND v.estado = 'rascunho' AND l.meta ? 'sugerir';
ALTER TABLE public.bmg_op_linhas DROP COLUMN rotulo, DROP COLUMN grupo, DROP COLUMN meta;
DELETE FROM supabase_migrations.schema_migrations WHERE version = '20270163500000';

DO $verificar$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_quest_normalizar(public.bmg_quest_perguntas, jsonb)', '70f567396af5492911395fd2fb9cb718'),
      ('public.bmg_quest_gravar(public.bmg_oportunidades, public.bmg_quest_perguntas, text, uuid, jsonb)', '6d7e2e49815d3118fd5d6db3ddf22381'),
      ('public.bmg_quest_responder(uuid, uuid, jsonb, text)', '8da0274882415987304ed45390d21eea'),
      ('public.bmg_quest_linhas_lead(uuid, text)', 'b53d53a3213115ad078c33753c11d936'),
      ('public.bmg_quest_ficha(uuid)', 'a6a90910fd5de97b032db7a04d1f1d22'),
      ('public.bmg_quest_ler_lead(uuid)', '1853a7d480319ac0e409d0018619b7f3'),
      ('public.bmg_quest_guardar_linha(uuid, jsonb)', 'd8695cac3b71520359eb49a834b331b5'),
      ('public.bmg_quest_apagar(uuid, text, uuid)', 'e9c5c5db81f00b1b672c839fc92ac2a3'),
      ('public.bmg_quest_validacao(uuid)', '76e1f8813ed48dbed11f4501508d2a18'),
      ('public.bmg_guardar_levantamento(uuid, jsonb)', '950a67fc64fdeb119dad7dd47ef230e4'),
      ('public.bmg_op_bloqueios(uuid, integer)', '84490dd549c0ccd51ce6c7f8cf6628e5')
    ) AS x(f, md5) LOOP
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(r.f)) <> r.md5 THEN
      RAISE EXCEPTION 'V1: % não ficou igual à de antes da F2f.', r.f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_quest_sistemas_sugestoes', 'bmg_quest_aceita_verificar')) THEN
    RAISE EXCEPTION 'V2: ficaram funções da F2f.';
  END IF;
END;
$verificar$;

COMMIT;
