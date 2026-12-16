-- ==============================================================================
-- 20270163410000 — BMG-Services, F2e (2/3): diagnóstico estruturado — leituras derivadas e RPC
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Desenho: vault/olyvia-edificios/f2e-diagnostico.md. Depende de 20270163400000.
--
-- Só funções NOVAS (bmg_diag_*). Nenhuma função existente muda aqui (isso é a 3/3, 20270163420000).
--  · Internas (sem EXECUTE para clientes): estado, listas, regras de sugestão, composição dos pacotes, cobertura, textos do
--    diapositivo 04 (compat) e respostas antigas (legado).
--  · Lead (bmg.comercial.ver para ler, bmg.comercial.editar para escrever; lead fechada = BMG054):
--      bmg_diag_ler, bmg_diag_sugestoes, bmg_diag_cobertura, bmg_diag_adicionar, bmg_diag_editar, bmg_diag_apagar,
--      bmg_diag_ordenar, bmg_diag_marcar_proposta.
--  · Biblioteca (bmg.metodo.ver/editar/validar; quem só tem bmg.comercial.ver lê a versão em vigor):
--      bmg_diag_bib_ler, bmg_diag_bib_criar_rascunho, bmg_diag_bib_guardar_item, bmg_diag_bib_apagar_item,
--      bmg_diag_bib_ordenar, bmg_diag_bib_validar, bmg_diag_bib_apagar_rascunho.
-- O diagnóstico NÃO entra no preço: nenhuma destas funções lê ou escreve o orçamento; a cobertura só lê a composição dos
-- pacotes (a mesma regra de bmg_op_calcular, sem preços).
-- Erros novos: BMG110 … BMG118 (ver o desenho).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_op_problemas') IS NULL OR to_regclass('public.bmg_diag_bib_itens') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270163400000.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%'
                AND p.proname NOT IN ('bmg_diag_bib_trg_imutavel', 'bmg_diag_trg_max_proposta')) THEN
    RAISE EXCEPTION 'G2: já há funções bmg_diag_* desta migração (nunca CREATE OR REPLACE aqui).';
  END IF;
  IF to_regprocedure('public.bmg_op_obter(uuid, text, text, boolean)') IS NULL
     OR to_regprocedure('public.bmg_op_exigir_aberta(public.bmg_oportunidades, boolean)') IS NULL
     OR to_regprocedure('public.bmg_quest_valor(uuid, uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.bmg_quest_visivel(uuid, uuid, text, uuid, text[], integer)') IS NULL
     OR to_regprocedure('public.bmg_quest_linhas_lead(uuid, text)') IS NULL
     OR to_regprocedure('public.bmg_quest_seccao_grupo(uuid, text)') IS NULL
     OR to_regprocedure('public.bmg_quest_var(uuid, text)') IS NULL
     OR to_regprocedure('public.bmg_quest_exigir_org(uuid, text, text)') IS NULL
     OR to_regprocedure('public.bmg_metodo_em_vigor(uuid)') IS NULL
     OR to_regprocedure('public.bmg_op_proposta_atual(uuid)') IS NULL
     OR to_regprocedure('public.bmg_traduzir_erro(text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam funções da F2/F2b.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Internas: estado e listas
-- ==============================================================================
-- Completo = título + serviço que o resolve + solução + resultado.
CREATE FUNCTION public.bmg_diag_falta(p_titulo text, p_servico text, p_solucao text, p_resultado text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT array_remove(ARRAY[CASE WHEN nullif(btrim(p_titulo), '') IS NULL THEN 'título' END,
                            CASE WHEN p_servico IS NULL THEN 'serviço' END,
                            CASE WHEN nullif(btrim(p_solucao), '') IS NULL THEN 'solução' END,
                            CASE WHEN nullif(btrim(p_resultado), '') IS NULL THEN 'resultado' END], NULL)
$function$;

-- {n, completos, na_proposta, max_proposta, pct, ok, em_falta[]}: o «o que falta» do diagnóstico e a percentagem do separador.
CREATE FUNCTION public.bmg_diag_estado(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH p AS (
    SELECT x.titulo, x.ordem, x.criado_em, x.na_proposta, public.bmg_diag_falta(x.titulo, x.servico, x.solucao, x.resultado) AS falta
      FROM public.bmg_op_problemas x WHERE x.oportunidade_id = p_op)
  SELECT jsonb_build_object(
    'n', (SELECT count(*) FROM p),
    'completos', (SELECT count(*) FROM p WHERE cardinality(falta) = 0),
    'na_proposta', (SELECT count(*) FROM p WHERE na_proposta),
    'max_proposta', 4,
    'pct', CASE WHEN (SELECT count(*) FROM p) = 0 THEN 0
                ELSE round(100.0 * (SELECT count(*) FROM p WHERE cardinality(falta) = 0) / (SELECT count(*) FROM p))::integer END,
    'ok', EXISTS (SELECT 1 FROM p WHERE cardinality(falta) = 0),
    'em_falta', CASE WHEN NOT EXISTS (SELECT 1 FROM p)
                     THEN jsonb_build_array('Registe pelo menos um problema, com o serviço que o resolve, a solução e o resultado.')
                     ELSE coalesce((SELECT jsonb_agg('«' || left(btrim(titulo), 80) || '»: falta ' || public.bmg_quest_lista(falta)
                                                     ORDER BY ordem, criado_em)
                                      FROM p WHERE cardinality(falta) > 0), '[]'::jsonb) END)
$function$;

-- Um problema, com o rótulo da zona e a fotografia ligadas (lidas do levantamento da lead).
CREATE FUNCTION public.bmg_diag_problema_json(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  x public.bmg_op_problemas%ROWTYPE;
  v_esp text;
  v_foto jsonb;
BEGIN
  SELECT * INTO x FROM public.bmg_op_problemas WHERE id = p_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF x.espaco_linha_id IS NOT NULL THEN
    SELECT z.valores ->> 'zonas.zona' INTO v_esp FROM public.bmg_quest_linhas_lead(x.oportunidade_id, 'zonas') z WHERE z.linha_id = x.espaco_linha_id;
  END IF;
  IF x.prova_foto_linha_id IS NOT NULL THEN
    SELECT jsonb_build_object('id', f.linha_id, 'caminho', f.valores -> 'fotos.foto' -> 'caminho', 'legenda', f.valores -> 'fotos.foto' -> 'legenda')
      INTO v_foto FROM public.bmg_quest_linhas_lead(x.oportunidade_id, 'fotos') f WHERE f.linha_id = x.prova_foto_linha_id;
  END IF;
  RETURN jsonb_build_object(
    'id', x.id, 'ordem', x.ordem, 'titulo', x.titulo, 'area', x.area, 'gravidade', x.gravidade,
    'espaco_texto', x.espaco_texto, 'espaco_linha_id', x.espaco_linha_id, 'espaco_rotulo', coalesce(v_esp, x.espaco_texto),
    'prova_citacao', x.prova_citacao, 'prova_foto_linha_id', x.prova_foto_linha_id, 'prova_foto', v_foto,
    'servico', x.servico, 'solucao', x.solucao, 'resultado', x.resultado,
    'na_proposta', x.na_proposta, 'origem', x.origem, 'origem_item_id', x.origem_item_id, 'origem_codigo', x.origem_codigo,
    'completo', cardinality(public.bmg_diag_falta(x.titulo, x.servico, x.solucao, x.resultado)) = 0,
    'falta', to_jsonb(public.bmg_diag_falta(x.titulo, x.servico, x.solucao, x.resultado)),
    'criado_em', x.criado_em, 'atualizado_em', x.atualizado_em);
END;
$function$;

CREATE FUNCTION public.bmg_diag_lista(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_agg(public.bmg_diag_problema_json(x.id) ORDER BY x.ordem, x.criado_em, x.id), '[]'::jsonb)
    FROM public.bmg_op_problemas x WHERE x.oportunidade_id = p_op
$function$;

-- O diapositivo 04: os problemas «vai para a proposta», pela ordem. Mantém o formato antigo {problemas, solucao, resultado}
-- (uma linha por problema, como o gerador da proposta já lê) e junta itens[] estruturados.
-- Uma solução/resultado em falta num dos problemas fica «A preencher» para as linhas não desalinharem; se faltar em todos, null.
CREATE FUNCTION public.bmg_diag_compat(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH p AS (
    SELECT x.*, row_number() OVER (ORDER BY x.ordem, x.criado_em, x.id) AS k
      FROM public.bmg_op_problemas x WHERE x.oportunidade_id = p_op AND x.na_proposta)
  SELECT jsonb_build_object(
    'problemas', (SELECT string_agg(btrim(titulo), E'\n' ORDER BY k) FROM p),
    'solucao', CASE WHEN EXISTS (SELECT 1 FROM p WHERE nullif(btrim(solucao), '') IS NOT NULL)
                    THEN (SELECT string_agg(coalesce(nullif(btrim(solucao), ''), 'A preencher'), E'\n' ORDER BY k) FROM p) END,
    'resultado', CASE WHEN EXISTS (SELECT 1 FROM p WHERE nullif(btrim(resultado), '') IS NOT NULL)
                      THEN (SELECT string_agg(coalesce(nullif(btrim(resultado), ''), 'A preencher'), E'\n' ORDER BY k) FROM p) END,
    'itens', coalesce((SELECT jsonb_agg(jsonb_build_object('ordem', k, 'titulo', btrim(titulo), 'servico', servico,
                                                           'solucao', nullif(btrim(solucao), ''), 'resultado', nullif(btrim(resultado), ''))
                                        ORDER BY k) FROM p), '[]'::jsonb))
$function$;

-- As 3 respostas antigas (texto livre), só para leitura. null se a lead não as tiver.
CREATE FUNCTION public.bmg_diag_legado(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN num_nonnulls(a, b, c) = 0 THEN NULL
              ELSE jsonb_build_object('problemas', a #>> '{}', 'solucao', b #>> '{}', 'resultado', c #>> '{}') END
    FROM (SELECT public.bmg_quest_var(p_op, 'diag.problemas') AS a, public.bmg_quest_var(p_op, 'diag.solucao') AS b,
                 public.bmg_quest_var(p_op, 'diag.resultado') AS c) t
$function$;

-- Regista no histórico quando o diagnóstico passa a completo / por completar (como o questionário fazia).
CREATE FUNCTION public.bmg_diag_hist_estado(p_op uuid, p_antes boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_depois boolean := (public.bmg_diag_estado(p_op) ->> 'ok')::boolean;
BEGIN
  IF v_depois IS DISTINCT FROM p_antes THEN
    PERFORM public.bmg_op_hist(p_op, 'editada', 'Diagnóstico: ' || CASE WHEN v_depois THEN 'completo' ELSE 'por completar' END);
  END IF;
END;
$function$;

-- ==============================================================================
-- 2. Internas: biblioteca e regras de sugestão
-- ==============================================================================
CREATE FUNCTION public.bmg_diag_bib_em_vigor(p_org uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT v.id FROM public.bmg_diag_bib_versoes v WHERE v.organization_id = p_org AND v.estado = 'validada'
$function$;

-- Uma condição sobre uma resposta da lead. Devolve o rótulo do que bateu (o motivo da sugestão) ou NULL se não bate.
-- {"variavel": "sistemas.existe" | "pergunta": "chave", "linha": "elevadores" (secções de linhas; omisso = qualquer linha),
--  "op": "igual|diferente|preenchida|vazia|contem|maior|menor", "valor": …}. Nas secções repetíveis basta uma linha.
-- Só contam respostas VISÍVEIS para a lead (como no gate: p.ex. a Manutenção só com o S2 pedido).
CREATE FUNCTION public.bmg_diag_cond(p_op uuid, p_versao uuid, p_cond jsonb)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  q record;
  l record;
  v jsonb;
  v_op text := coalesce(p_cond ->> 'op', 'igual');
  w jsonb := p_cond -> 'valor';
  ok boolean;
  v_serv text[] := (SELECT o.servicos FROM public.bmg_oportunidades o WHERE o.id = p_op);
BEGIN
  SELECT p.id, p.rotulo, s.modo, s.id AS sid INTO q
    FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
   WHERE p.versao_id = p_versao
     AND ((p_cond ? 'variavel' AND p.variavel = p_cond ->> 'variavel') OR (NOT p_cond ? 'variavel' AND p.chave = p_cond ->> 'pergunta'))
   LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  FOR l IN SELECT ''::text AS chave, NULL::uuid AS lid, NULL::text AS rotulo, 0 AS ordem WHERE q.modo = 'simples'
           UNION ALL
           SELECT y.chave, NULL::uuid, y.rotulo, y.ordem FROM public.bmg_quest_linhas y
            WHERE q.modo = 'linhas' AND y.seccao_id = q.sid AND (p_cond ->> 'linha' IS NULL OR y.chave = p_cond ->> 'linha')
           UNION ALL
           SELECT '', x.id, NULL, x.ordem FROM public.bmg_op_linhas x
            WHERE q.modo = 'repetivel' AND x.seccao_id = q.sid AND x.oportunidade_id = p_op
           ORDER BY 4 LOOP
    CONTINUE WHEN NOT public.bmg_quest_visivel(p_op, q.id, l.chave, l.lid, v_serv);
    v := public.bmg_quest_valor(p_op, q.id, l.chave, l.lid);
    ok := CASE v_op
      WHEN 'igual'      THEN v IS NOT NULL AND (v = w OR lower(v #>> '{}') = lower(w #>> '{}'))
      WHEN 'diferente'  THEN v IS NULL OR NOT (v = w OR lower(v #>> '{}') = lower(w #>> '{}'))
      WHEN 'preenchida' THEN v IS NOT NULL AND coalesce(btrim(v #>> '{}'), 'x') <> ''
      WHEN 'vazia'      THEN v IS NULL OR btrim(v #>> '{}') = ''
      WHEN 'contem'     THEN v IS NOT NULL AND jsonb_typeof(v) = 'array' AND v @> jsonb_build_array(w)
      WHEN 'maior'      THEN v IS NOT NULL AND jsonb_typeof(v) = 'number' AND jsonb_typeof(w) = 'number' AND (v #>> '{}')::numeric > (w #>> '{}')::numeric
      WHEN 'menor'      THEN v IS NOT NULL AND jsonb_typeof(v) = 'number' AND jsonb_typeof(w) = 'number' AND (v #>> '{}')::numeric < (w #>> '{}')::numeric
      ELSE false END;
    IF ok THEN
      RETURN coalesce(l.rotulo || ': ', '') || q.rotulo
             || CASE WHEN v_op IN ('igual', 'contem') THEN ' = ' || CASE w WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'não' ELSE w #>> '{}' END
                     WHEN v_op = 'maior' THEN ' > ' || (w #>> '{}') WHEN v_op = 'menor' THEN ' < ' || (w #>> '{}')
                     WHEN v_op = 'diferente' THEN ' ≠ ' || CASE w WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'não' ELSE w #>> '{}' END
                     WHEN v_op = 'vazia' THEN ' por preencher' ELSE ' preenchida' END;
    END IF;
  END LOOP;
  RETURN NULL;
END;
$function$;

-- As regras de um problema típico aplicadas a uma lead: {aplica, motivos[]}. Todas as partes presentes têm de bater;
-- sem regras, aplica-se a todas as leads. nichos: o nicho da lead (sem distinguir maiúsculas); servicos: a lead pediu algum
-- (o S1 conta sempre); perguntas: todas (omissão) ou alguma («perguntas_modo»), lidas da versão do questionário da lead.
CREATE FUNCTION public.bmg_diag_regras_aplica(p_op uuid, p_regras jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_versao uuid;
  v_serv text[];
  m text[] := '{}';
  v_hit text[];
  c jsonb;
  v_mot text;
  v_n integer := 0;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  IF NOT FOUND THEN RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb); END IF;
  p_regras := coalesce(p_regras, '{}'::jsonb);
  IF jsonb_typeof(p_regras -> 'nichos') = 'array' AND jsonb_array_length(p_regras -> 'nichos') > 0 THEN
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_regras -> 'nichos') x WHERE lower(btrim(x)) = lower(btrim(coalesce(o.nicho, '')))) THEN
      RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb);
    END IF;
    m := m || ('Nicho: ' || o.nicho);
  END IF;
  IF jsonb_typeof(p_regras -> 'servicos') = 'array' AND jsonb_array_length(p_regras -> 'servicos') > 0 THEN
    v_serv := ARRAY['S1'] || o.servicos;
    v_hit := ARRAY(SELECT x FROM jsonb_array_elements_text(p_regras -> 'servicos') x WHERE x = ANY (v_serv) ORDER BY x);
    IF cardinality(v_hit) = 0 THEN RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb); END IF;
    m := m || ('Serviço pedido: ' || array_to_string(v_hit, ', '));
  END IF;
  IF jsonb_typeof(p_regras -> 'perguntas') = 'array' AND jsonb_array_length(p_regras -> 'perguntas') > 0 THEN
    v_versao := public.bmg_quest_versao_lead(p_op);
    FOR c IN SELECT x FROM jsonb_array_elements(p_regras -> 'perguntas') x LOOP
      v_mot := public.bmg_diag_cond(p_op, v_versao, c);
      IF v_mot IS NOT NULL THEN
        v_n := v_n + 1;
        m := m || v_mot;
      ELSIF coalesce(p_regras ->> 'perguntas_modo', 'todas') = 'todas' THEN
        RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb);
      END IF;
    END LOOP;
    IF v_n = 0 THEN RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb); END IF;
  END IF;
  RETURN jsonb_build_object('aplica', true, 'motivos', to_jsonb(m));
END;
$function$;

-- Problemas de forma nas regras (para gravar e para validar). As perguntas têm de existir no questionário em vigor.
CREATE FUNCTION public.bmg_diag_regras_problemas(p_org uuid, p_regras jsonb)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pr text[] := '{}';
  k text;
  c jsonb;
  v_q uuid := public.bmg_quest_em_vigor(p_org);
  q record;
BEGIN
  IF p_regras IS NULL OR jsonb_typeof(p_regras) <> 'object' THEN RETURN ARRAY['as regras têm de ser um objeto']; END IF;
  FOR k IN SELECT jsonb_object_keys(p_regras) LOOP
    IF k NOT IN ('nichos', 'servicos', 'perguntas', 'perguntas_modo') THEN pr := pr || ('chave desconhecida nas regras: ' || k); END IF;
  END LOOP;
  IF p_regras ? 'nichos' AND (jsonb_typeof(p_regras -> 'nichos') <> 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_regras -> 'nichos') x WHERE jsonb_typeof(x) <> 'string' OR btrim(x #>> '{}') = '')) THEN
    pr := pr || 'nichos tem de ser uma lista de textos'::text;
  END IF;
  IF p_regras ? 'servicos' AND (jsonb_typeof(p_regras -> 'servicos') <> 'array'
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_regras -> 'servicos') x WHERE NOT (x #>> '{}' = ANY (ARRAY['S1', 'S2', 'S3', 'S4'])))) THEN
    pr := pr || 'servicos só aceita S1, S2, S3 e S4'::text;
  END IF;
  IF p_regras ? 'perguntas_modo' AND NOT (p_regras ->> 'perguntas_modo' = ANY (ARRAY['todas', 'alguma'])) THEN
    pr := pr || 'perguntas_modo tem de ser «todas» ou «alguma»'::text;
  END IF;
  IF p_regras ? 'perguntas' THEN
    IF jsonb_typeof(p_regras -> 'perguntas') <> 'array' THEN
      pr := pr || 'perguntas tem de ser uma lista'::text;
    ELSE
      FOR c IN SELECT x FROM jsonb_array_elements(p_regras -> 'perguntas') x LOOP
        IF jsonb_typeof(c) <> 'object' OR NOT (c ? 'variavel' OR c ? 'pergunta') THEN
          pr := pr || 'cada condição precisa de «variavel» ou «pergunta»'::text; CONTINUE;
        END IF;
        IF NOT (coalesce(c ->> 'op', 'igual') = ANY (ARRAY['igual', 'diferente', 'preenchida', 'vazia', 'contem', 'maior', 'menor'])) THEN
          pr := pr || ('operador inválido: ' || (c ->> 'op'));
        END IF;
        IF coalesce(c ->> 'op', 'igual') IN ('igual', 'diferente', 'contem', 'maior', 'menor') AND NOT c ? 'valor' THEN
          pr := pr || ('falta o valor na condição sobre ' || coalesce(c ->> 'variavel', c ->> 'pergunta'));
        END IF;
        IF coalesce(c ->> 'op', 'igual') IN ('maior', 'menor') AND jsonb_typeof(c -> 'valor') <> 'number' THEN
          pr := pr || ('«maior»/«menor» pedem um número (' || coalesce(c ->> 'variavel', c ->> 'pergunta') || ')');
        END IF;
        SELECT p.id, s.modo, s.id AS sid INTO q FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
         WHERE p.versao_id = v_q
           AND ((c ? 'variavel' AND p.variavel = c ->> 'variavel') OR (NOT c ? 'variavel' AND p.chave = c ->> 'pergunta'))
         LIMIT 1;
        IF NOT FOUND THEN
          pr := pr || ('a pergunta ' || coalesce(c ->> 'variavel', c ->> 'pergunta') || ' não existe no questionário em vigor');
        ELSIF c ? 'linha' AND (q.modo <> 'linhas' OR NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas y WHERE y.seccao_id = q.sid AND y.chave = c ->> 'linha')) THEN
          pr := pr || ('a linha ' || (c ->> 'linha') || ' não existe em ' || coalesce(c ->> 'variavel', c ->> 'pergunta'));
        END IF;
      END LOOP;
    END IF;
  END IF;
  RETURN pr;
END;
$function$;

-- ==============================================================================
-- 3. Internas: sugestões, pacotes e cobertura
-- ==============================================================================
-- Problemas típicos da biblioteca EM VIGOR que se aplicam à lead e cujo código a lead ainda não tem.
CREATE FUNCTION public.bmg_diag_sugestoes_json(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'codigo', t.codigo, 'titulo', t.titulo, 'area', t.area, 'gravidade', t.gravidade,
                                               'servico', t.servico, 'solucao', t.solucao, 'resultado', t.resultado,
                                               'motivos', t.a -> 'motivos')
                            ORDER BY array_position(ARRAY['alta', 'media', 'baixa'], t.gravidade), t.ordem, t.codigo), '[]'::jsonb)
    FROM (SELECT i.*, public.bmg_diag_regras_aplica(p_op, i.regras) AS a
            FROM public.bmg_diag_bib_itens i
           WHERE i.versao_id = public.bmg_diag_bib_em_vigor((SELECT o.organization_id FROM public.bmg_oportunidades o WHERE o.id = p_op))
             AND NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas x WHERE x.oportunidade_id = p_op AND x.origem_codigo = i.codigo)) t
   WHERE (t.a ->> 'aplica')::boolean
$function$;

-- Composição Good/Better/Best da lead, SEM preços: a do orçamento congelado na R2, se houver; senão a mesma regra de
-- bmg_op_calcular (ajuste da lead → composição «escolhida» do Método em vigor → automática: 1.º / 2 primeiros / todos os
-- serviços pedidos, pela ordem Limpeza, Manutenção, Concierge). O S1 entra sempre.
CREATE FUNCTION public.bmg_diag_pacotes(p_op uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  v_versao uuid;
  d public.bmg_pacote_def%ROWTYPE;
  ints text[];
  ss text[];
  n text;
  v_ajuste jsonb;
  r jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  v_pr := public.bmg_op_proposta_atual(p_op);
  IF v_pr.orcamento_id IS NOT NULL THEN
    SELECT * INTO v_orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id;
    IF jsonb_typeof(v_orc.calculo -> 'pacotes') = 'array' AND jsonb_array_length(v_orc.calculo -> 'pacotes') > 0 THEN
      RETURN jsonb_build_object('fonte', 'congelado', 'escolhido', v_orc.pacote_escolhido,
        'pacotes', (SELECT jsonb_agg(jsonb_build_object('nivel', x ->> 'nivel', 'nome', coalesce(x ->> 'nome', x ->> 'nivel'), 'servicos', x -> 'servicos')
                                     ORDER BY k)
                      FROM jsonb_array_elements(v_orc.calculo -> 'pacotes') WITH ORDINALITY AS t(x, k)));
    END IF;
  END IF;
  v_versao := public.bmg_metodo_em_vigor(o.organization_id);
  ints := ARRAY(SELECT x FROM unnest(ARRAY['S3', 'S2', 'S4']) WITH ORDINALITY AS t(x, ord) WHERE x = ANY (o.servicos) ORDER BY ord);
  FOREACH n IN ARRAY ARRAY['Good', 'Better', 'Best'] LOOP
    v_ajuste := o.pacotes_ajuste -> n;
    SELECT * INTO d FROM public.bmg_pacote_def WHERE versao_id = v_versao AND nivel = n;
    IF v_ajuste IS NOT NULL AND jsonb_typeof(v_ajuste) = 'array' THEN
      ss := ARRAY(SELECT x FROM unnest(ARRAY['S3', 'S2', 'S4']) WITH ORDINALITY AS t(x, ord) WHERE v_ajuste ? x ORDER BY ord);
    ELSIF d.modo = 'escolhida' THEN
      ss := ARRAY(SELECT x FROM unnest(ints) WITH ORDINALITY AS t(x, ord) WHERE x = ANY (d.servicos) ORDER BY ord);
    ELSE
      ss := ints[1:CASE n WHEN 'Good' THEN 1 WHEN 'Better' THEN 2 ELSE 99 END];
    END IF;
    r := r || jsonb_build_object('nivel', n, 'nome', coalesce(d.nome, n), 'servicos', to_jsonb(ARRAY['S1'] || coalesce(ss, '{}'::text[])));
  END LOOP;
  RETURN jsonb_build_object('fonte', CASE WHEN v_versao IS NULL THEN 'sem_metodo' ELSE 'metodo' END, 'escolhido', o.pacote_escolhido,
                            'pacotes', r);
END;
$function$;

-- Cobertura: por pacote, os serviços sem nenhum problema que os justifique e os problemas cujo serviço não está no pacote.
-- Só informa a escolha do pacote: não mexe no preço.
CREATE FUNCTION public.bmg_diag_cobertura_json(p_op uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  k_nome constant jsonb := '{"S1": "Facility Management", "S2": "Manutenção", "S3": "Limpeza", "S4": "Concierge"}';
  pk jsonb := public.bmg_diag_pacotes(p_op);
  x jsonb;
  v_sem jsonb;
  v_fora jsonb;
  r jsonb := '[]'::jsonb;
  v_av text[] := '{}';
BEGIN
  FOR x IN SELECT e FROM jsonb_array_elements(pk -> 'pacotes') e LOOP
    v_sem := (SELECT coalesce(jsonb_agg(jsonb_build_object('codigo', s, 'nome', k_nome ->> s) ORDER BY s), '[]'::jsonb)
                FROM jsonb_array_elements_text(x -> 'servicos') s
               WHERE NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas p WHERE p.oportunidade_id = p_op AND p.servico = s));
    v_fora := (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'titulo', p.titulo, 'servico', p.servico, 'servico_nome', k_nome ->> p.servico)
                                         ORDER BY p.ordem, p.criado_em), '[]'::jsonb)
                 FROM public.bmg_op_problemas p
                WHERE p.oportunidade_id = p_op AND p.servico IS NOT NULL AND NOT ((x -> 'servicos') ? p.servico));
    r := r || jsonb_build_object('nivel', x ->> 'nivel', 'nome', x ->> 'nome', 'servicos', x -> 'servicos',
                                 'escolhido', x ->> 'nivel' = pk ->> 'escolhido',
                                 'sem_problema', v_sem, 'fora_do_pacote', v_fora,
                                 'coberto', jsonb_array_length(v_sem) = 0 AND jsonb_array_length(v_fora) = 0);
    IF x ->> 'nivel' = pk ->> 'escolhido' THEN
      v_av := v_av || ARRAY(SELECT 'O pacote ' || (x ->> 'nome') || ' inclui ' || (e ->> 'nome') || ' (' || (e ->> 'codigo') || ') sem nenhum problema do diagnóstico que o justifique.'
                              FROM jsonb_array_elements(v_sem) e)
                   || ARRAY(SELECT '«' || left(e ->> 'titulo', 80) || '» resolve-se com ' || (e ->> 'servico_nome') || ' (' || (e ->> 'servico')
                                   || '), que não está no pacote ' || (x ->> 'nome') || '.'
                              FROM jsonb_array_elements(v_fora) e);
    END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'fonte', pk ->> 'fonte', 'escolhido', pk ->> 'escolhido', 'pacotes', r,
    'sem_servico', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'titulo', p.titulo) ORDER BY p.ordem, p.criado_em), '[]'::jsonb)
                      FROM public.bmg_op_problemas p WHERE p.oportunidade_id = p_op AND p.servico IS NULL),
    'avisos', to_jsonb(v_av));
END;
$function$;

-- ==============================================================================
-- 4. Internas: escrita de um problema
-- ==============================================================================
-- Aplica as chaves de p a um problema (sem gravar). Chaves: titulo, area, gravidade, espaco_texto, espaco_linha_id,
-- prova_citacao, prova_foto_linha_id, servico, solucao, resultado, na_proposta. Textos: aparados; "" = apagar.
CREATE FUNCTION public.bmg_diag_aplicar(p_op public.bmg_oportunidades, x public.bmg_op_problemas, p jsonb)
RETURNS public.bmg_op_problemas LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  k text;
  v_versao uuid := public.bmg_quest_versao_lead(p_op.id);
  v_id uuid;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('titulo', 'area', 'gravidade', 'espaco_texto', 'espaco_linha_id', 'prova_citacao', 'prova_foto_linha_id', 'servico',
                 'solucao', 'resultado', 'na_proposta') THEN
      RAISE EXCEPTION 'BMG005: % não se altera aqui.', k USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF p ? 'titulo' THEN
    x.titulo := nullif(btrim(p ->> 'titulo'), '');
    IF x.titulo IS NULL THEN RAISE EXCEPTION 'BMG005: o título do problema é obrigatório.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF p ? 'area' THEN
    x.area := lower(btrim(p ->> 'area'));
    IF x.area IS NULL OR NOT (x.area = ANY (ARRAY['limpeza', 'manutencao', 'gestao_fm', 'portaria', 'custos', 'outra'])) THEN
      RAISE EXCEPTION 'BMG005: área inválida (limpeza, manutencao, gestao_fm, portaria, custos ou outra).' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p ? 'gravidade' THEN
    x.gravidade := lower(btrim(p ->> 'gravidade'));
    IF x.gravidade IS NULL OR NOT (x.gravidade = ANY (ARRAY['alta', 'media', 'baixa'])) THEN
      RAISE EXCEPTION 'BMG005: gravidade inválida (alta, media ou baixa).' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p ? 'servico' THEN
    x.servico := upper(nullif(btrim(p ->> 'servico'), ''));
    IF x.servico IS NOT NULL AND NOT (x.servico = ANY (ARRAY['S1', 'S2', 'S3', 'S4'])) THEN
      RAISE EXCEPTION 'BMG005: serviço inválido (S1, S2, S3, S4 ou vazio).' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p ? 'espaco_texto'  THEN x.espaco_texto  := nullif(btrim(p ->> 'espaco_texto'), ''); END IF;
  IF p ? 'prova_citacao' THEN x.prova_citacao := nullif(btrim(p ->> 'prova_citacao'), ''); END IF;
  IF p ? 'solucao'       THEN x.solucao       := nullif(btrim(p ->> 'solucao'), ''); END IF;
  IF p ? 'resultado'     THEN x.resultado     := nullif(btrim(p ->> 'resultado'), ''); END IF;
  IF p ? 'na_proposta' THEN
    IF jsonb_typeof(p -> 'na_proposta') <> 'boolean' THEN RAISE EXCEPTION 'BMG005: na_proposta tem de ser verdadeiro ou falso.' USING ERRCODE = '22023'; END IF;
    x.na_proposta := (p ->> 'na_proposta')::boolean;
  END IF;
  -- ligações ao levantamento: uma zona e uma fotografia DESTA lead
  IF p ? 'espaco_linha_id' THEN
    BEGIN
      v_id := nullif(p ->> 'espaco_linha_id', '')::uuid;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG118: espaço inválido.' USING ERRCODE = '22023';
    END;
    IF v_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_op_linhas l WHERE l.id = v_id AND l.oportunidade_id = p_op.id
                                          AND l.seccao_id = public.bmg_quest_seccao_grupo(v_versao, 'zonas')) THEN
      RAISE EXCEPTION 'BMG118: O espaço tem de ser uma zona do levantamento desta lead.' USING ERRCODE = '22023';
    END IF;
    x.espaco_linha_id := v_id;
  END IF;
  IF p ? 'prova_foto_linha_id' THEN
    BEGIN
      v_id := nullif(p ->> 'prova_foto_linha_id', '')::uuid;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG118: fotografia inválida.' USING ERRCODE = '22023';
    END;
    IF v_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_op_linhas l WHERE l.id = v_id AND l.oportunidade_id = p_op.id
                                          AND l.seccao_id = public.bmg_quest_seccao_grupo(v_versao, 'fotos')) THEN
      RAISE EXCEPTION 'BMG118: A prova tem de ser uma fotografia do levantamento desta lead.' USING ERRCODE = '22023';
    END IF;
    x.prova_foto_linha_id := v_id;
  END IF;
  RETURN x;
END;
$function$;

-- O problema, com a lead bloqueada (FOR UPDATE) e as permissões de escrita verificadas.
CREATE FUNCTION public.bmg_diag_obter_problema(p_problema uuid)
RETURNS public.bmg_op_problemas LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_op uuid;
  o public.bmg_oportunidades%ROWTYPE;
  x public.bmg_op_problemas%ROWTYPE;
BEGIN
  SELECT oportunidade_id INTO v_op FROM public.bmg_op_problemas WHERE id = p_problema;
  IF v_op IS NULL THEN RAISE EXCEPTION 'BMG004: Problema não encontrado.' USING ERRCODE = 'P0002'; END IF;
  o := public.bmg_op_obter(v_op, 'bmg.comercial.editar', 'editar o diagnóstico da lead');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  SELECT * INTO x FROM public.bmg_op_problemas WHERE id = p_problema FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Problema não encontrado.' USING ERRCODE = 'P0002'; END IF;
  RETURN x;
END;
$function$;

-- ==============================================================================
-- 5. RPC da lead
-- ==============================================================================
-- Tudo o que o separador Diagnóstico precisa numa chamada.
CREATE FUNCTION public.bmg_diag_ler(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_bib uuid;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_bib := public.bmg_diag_bib_em_vigor(o.organization_id);
  RETURN jsonb_build_object(
    'lead_id', o.id,
    'problemas', public.bmg_diag_lista(o.id),
    'estado', public.bmg_diag_estado(o.id),
    'sugestoes', public.bmg_diag_sugestoes_json(o.id),
    'cobertura', public.bmg_diag_cobertura_json(o.id),
    'legado', public.bmg_diag_legado(o.id),
    'biblioteca', (SELECT jsonb_build_object('id', v.id, 'versao', v.versao, 'validado_em', v.validado_em) FROM public.bmg_diag_bib_versoes v WHERE v.id = v_bib),
    'espacos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.linha_id, 'rotulo', coalesce(z.valores ->> 'zonas.zona', 'Zona ' || z.ordem)) ORDER BY z.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_linhas_lead(o.id, 'zonas') z),
    'fotos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.linha_id, 'caminho', f.valores -> 'fotos.foto' -> 'caminho',
                                                           'legenda', f.valores -> 'fotos.foto' -> 'legenda') ORDER BY f.ordem), '[]'::jsonb)
                FROM public.bmg_quest_linhas_lead(o.id, 'fotos') f),
    'permissoes', jsonb_build_object('pode_editar', public.bmg_pode('bmg.comercial.editar', o.organization_id) AND o.resultado IS NULL,
                                     'fechada', o.resultado IS NOT NULL));
END;
$function$;

CREATE FUNCTION public.bmg_diag_sugestoes(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  RETURN public.bmg_diag_sugestoes_json(o.id);
END;
$function$;

CREATE FUNCTION public.bmg_diag_cobertura(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  RETURN public.bmg_diag_cobertura_json(o.id);
END;
$function$;

-- Acrescenta um problema: manual (p_dados.titulo obrigatório) ou a partir de uma sugestão da biblioteca em vigor
-- (p_sugestao = id do problema típico; copia título, área, gravidade, serviço, solução e resultado; p_dados sobrepõe-se).
-- Devolve {problema, estado}.
CREATE FUNCTION public.bmg_diag_adicionar(p_id uuid, p_dados jsonb DEFAULT '{}'::jsonb, p_sugestao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  x public.bmg_op_problemas%ROWTYPE;
  i public.bmg_diag_bib_itens%ROWTYPE;
  v_antes boolean;
  v_c text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'editar o diagnóstico da lead');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  v_antes := (public.bmg_diag_estado(o.id) ->> 'ok')::boolean;
  x.id := gen_random_uuid();
  x.oportunidade_id := o.id; x.organization_id := o.organization_id; x.demo := o.demo;
  x.area := 'outra'; x.gravidade := 'media'; x.na_proposta := false; x.origem := 'manual';
  IF p_sugestao IS NOT NULL THEN
    SELECT * INTO i FROM public.bmg_diag_bib_itens WHERE id = p_sugestao AND organization_id = o.organization_id
       AND versao_id = public.bmg_diag_bib_em_vigor(o.organization_id);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'BMG116: Esse problema típico não existe na biblioteca em vigor.' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM public.bmg_op_problemas WHERE oportunidade_id = o.id AND origem_codigo = i.codigo) THEN
      RAISE EXCEPTION 'BMG117: Esse problema da biblioteca já está no diagnóstico desta lead.' USING ERRCODE = '23505';
    END IF;
    x.titulo := i.titulo; x.area := i.area; x.gravidade := i.gravidade; x.servico := i.servico;
    x.solucao := i.solucao; x.resultado := i.resultado;
    x.origem := 'sugestao'; x.origem_item_id := i.id; x.origem_codigo := i.codigo;
  END IF;
  x := public.bmg_diag_aplicar(o, x, coalesce(p_dados, '{}'::jsonb));
  IF x.titulo IS NULL THEN RAISE EXCEPTION 'BMG005: o título do problema é obrigatório.' USING ERRCODE = '22023'; END IF;
  x.ordem := (SELECT coalesce(max(ordem), 0) + 1 FROM public.bmg_op_problemas WHERE oportunidade_id = o.id);
  x.criado_em := now(); x.atualizado_em := now(); x.criado_por := auth.uid(); x.atualizado_por := auth.uid();
  INSERT INTO public.bmg_op_problemas SELECT x.*;
  PERFORM public.bmg_op_hist(o.id, 'editada', 'Diagnóstico: problema acrescentado'
                                              || CASE WHEN x.origem = 'sugestao' THEN ' da biblioteca' ELSE '' END || ': «' || left(x.titulo, 120) || '»');
  PERFORM public.bmg_diag_hist_estado(o.id, v_antes);
  RETURN jsonb_build_object('problema', public.bmg_diag_problema_json(x.id), 'estado', public.bmg_diag_estado(o.id));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Autosave: altera só as chaves enviadas (uma de cada vez, ou várias). Devolve {problema, estado}.
CREATE FUNCTION public.bmg_diag_editar(p_problema uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  x public.bmg_op_problemas%ROWTYPE;
  v_antes boolean;
  v_c text;
BEGIN
  x := public.bmg_diag_obter_problema(p_problema);
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = x.oportunidade_id;
  v_antes := (public.bmg_diag_estado(o.id) ->> 'ok')::boolean;
  x := public.bmg_diag_aplicar(o, x, p_dados);
  UPDATE public.bmg_op_problemas
     SET titulo = x.titulo, area = x.area, gravidade = x.gravidade, espaco_texto = x.espaco_texto, espaco_linha_id = x.espaco_linha_id,
         prova_citacao = x.prova_citacao, prova_foto_linha_id = x.prova_foto_linha_id, servico = x.servico, solucao = x.solucao,
         resultado = x.resultado, na_proposta = x.na_proposta, atualizado_em = now(), atualizado_por = auth.uid()
   WHERE id = x.id;
  PERFORM public.bmg_diag_hist_estado(o.id, v_antes);
  RETURN jsonb_build_object('problema', public.bmg_diag_problema_json(x.id), 'estado', public.bmg_diag_estado(o.id));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_diag_marcar_proposta(p_problema uuid, p_na_proposta boolean DEFAULT true)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bmg_diag_editar(p_problema, jsonb_build_object('na_proposta', coalesce(p_na_proposta, false)))
$function$;

-- Devolve {estado}.
CREATE FUNCTION public.bmg_diag_apagar(p_problema uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  x public.bmg_op_problemas%ROWTYPE;
  v_antes boolean;
BEGIN
  x := public.bmg_diag_obter_problema(p_problema);
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = x.oportunidade_id;
  v_antes := (public.bmg_diag_estado(o.id) ->> 'ok')::boolean;
  DELETE FROM public.bmg_op_problemas WHERE id = x.id;
  PERFORM public.bmg_op_hist(o.id, 'editada', 'Diagnóstico: problema retirado: «' || left(x.titulo, 120) || '»');
  PERFORM public.bmg_diag_hist_estado(o.id, v_antes);
  RETURN jsonb_build_object('estado', public.bmg_diag_estado(o.id));
END;
$function$;

-- p_ids: TODOS os problemas da lead, pela ordem nova. Devolve {problemas, estado}.
CREATE FUNCTION public.bmg_diag_ordenar(p_id uuid, p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'editar o diagnóstico da lead');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  IF p_ids IS NULL OR cardinality(p_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_ids) x)
     OR cardinality(p_ids) <> (SELECT count(*) FROM public.bmg_op_problemas WHERE oportunidade_id = o.id)
     OR EXISTS (SELECT 1 FROM unnest(p_ids) x WHERE NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas p WHERE p.id = x AND p.oportunidade_id = o.id)) THEN
    RAISE EXCEPTION 'BMG005: p_ids tem de ter todos os problemas desta lead, sem repetidos.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_op_problemas p SET ordem = t.k, atualizado_em = now(), atualizado_por = auth.uid()
    FROM unnest(p_ids) WITH ORDINALITY AS t(id, k) WHERE p.id = t.id AND p.ordem IS DISTINCT FROM t.k;
  RETURN jsonb_build_object('problemas', public.bmg_diag_lista(o.id), 'estado', public.bmg_diag_estado(o.id));
END;
$function$;

-- ==============================================================================
-- 6. Biblioteca (Parâmetros, Direção)
-- ==============================================================================
CREATE FUNCTION public.bmg_diag_bib_item_json(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object('id', i.id, 'codigo', i.codigo, 'titulo', i.titulo, 'area', i.area, 'gravidade', i.gravidade, 'servico', i.servico,
                            'solucao', i.solucao, 'resultado', i.resultado, 'regras', i.regras, 'ordem', i.ordem,
                            'leads', (SELECT count(*) FROM public.bmg_op_problemas p WHERE p.organization_id = i.organization_id AND p.origem_codigo = i.codigo))
    FROM public.bmg_diag_bib_itens i WHERE i.id = p_id
$function$;

-- Problemas que impedem a validação: [{codigo, texto}].
CREATE FUNCTION public.bmg_diag_bib_validacao(p_versao uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_diag_bib_versoes%ROWTYPE;
  i record;
  e text;
  pr jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v FROM public.bmg_diag_bib_versoes WHERE id = p_versao;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_diag_bib_itens WHERE versao_id = p_versao) THEN
    pr := pr || jsonb_build_object('codigo', 'vazia', 'texto', 'A biblioteca não tem nenhum problema típico.');
  END IF;
  FOR i IN SELECT * FROM public.bmg_diag_bib_itens WHERE versao_id = p_versao ORDER BY ordem, codigo LOOP
    IF i.servico IS NULL OR nullif(btrim(i.solucao), '') IS NULL OR nullif(btrim(i.resultado), '') IS NULL THEN
      pr := pr || jsonb_build_object('codigo', 'incompleto', 'item', i.codigo,
        'texto', '«' || i.titulo || '»: precisa do serviço que o resolve, da solução e do resultado sugeridos.');
    END IF;
    FOREACH e IN ARRAY public.bmg_diag_regras_problemas(v.organization_id, i.regras) LOOP
      pr := pr || jsonb_build_object('codigo', 'regras', 'item', i.codigo, 'texto', '«' || i.titulo || '»: ' || e || '.');
    END LOOP;
  END LOOP;
  RETURN pr;
END;
$function$;

CREATE FUNCTION public.bmg_diag_bib_versao_json(p_versao uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object('id', v.id, 'versao', v.versao, 'estado', v.estado, 'nota', v.nota, 'validado_por_nome', v.validado_por_nome,
                            'validado_em', v.validado_em, 'substituida_em', v.substituida_em, 'demo', v.demo,
                            'itens', (SELECT coalesce(jsonb_agg(public.bmg_diag_bib_item_json(i.id) ORDER BY i.ordem, i.codigo), '[]'::jsonb)
                                        FROM public.bmg_diag_bib_itens i WHERE i.versao_id = v.id),
                            'problemas', CASE WHEN v.estado = 'rascunho' THEN public.bmg_diag_bib_validacao(v.id) ELSE '[]'::jsonb END)
    FROM public.bmg_diag_bib_versoes v WHERE v.id = p_versao
$function$;

CREATE FUNCTION public.bmg_diag_bib_rascunho(p_versao uuid, p_acao text)
RETURNS public.bmg_diag_bib_versoes LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_diag_bib_versoes%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.bmg_diag_bib_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão da biblioteca de problemas não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_quest_exigir_org(v.organization_id, 'bmg.metodo.editar', p_acao);
  IF v.estado <> 'rascunho' THEN
    RAISE EXCEPTION 'BMG112: Uma versão validada da biblioteca de problemas não se altera: crie uma versão nova.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_diag_bib_versoes SET updated_by = auth.uid() WHERE id = v.id;
  RETURN v;
END;
$function$;

-- {em_vigor, rascunho, versoes[], versao, opcoes, pode_editar, pode_validar}. Quem só tem bmg.comercial.ver vê a versão em vigor.
CREATE FUNCTION public.bmg_diag_bib_ler(p_org uuid, p_versao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_met boolean := public.bmg_pode('bmg.metodo.ver', p_org);
  v_id uuid;
  v_est text;
BEGIN
  PERFORM public.bmg_quest_exigir_org(p_org, CASE WHEN v_met THEN 'bmg.metodo.ver' ELSE 'bmg.comercial.ver' END,
                                      'ver a biblioteca de problemas do diagnóstico');
  v_id := coalesce(p_versao, public.bmg_diag_bib_em_vigor(p_org));
  IF p_versao IS NOT NULL THEN
    SELECT estado INTO v_est FROM public.bmg_diag_bib_versoes WHERE id = p_versao AND organization_id = p_org;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão da biblioteca de problemas não encontrada.' USING ERRCODE = 'P0002'; END IF;
    IF v_est <> 'validada' AND NOT v_met THEN
      RAISE EXCEPTION 'BMG002: Sem permissão para ver versões da biblioteca que não estão em vigor.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'em_vigor', public.bmg_diag_bib_em_vigor(p_org),
    'rascunho', CASE WHEN v_met THEN (SELECT id FROM public.bmg_diag_bib_versoes WHERE organization_id = p_org AND estado = 'rascunho') END,
    'versoes', CASE WHEN v_met THEN
                 (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'versao', v.versao, 'estado', v.estado, 'nota', v.nota,
                                                               'validado_por_nome', v.validado_por_nome, 'validado_em', v.validado_em,
                                                               'substituida_em', v.substituida_em, 'demo', v.demo,
                                                               'itens', (SELECT count(*) FROM public.bmg_diag_bib_itens i WHERE i.versao_id = v.id))
                                            ORDER BY v.versao DESC), '[]'::jsonb)
                    FROM public.bmg_diag_bib_versoes v WHERE v.organization_id = p_org)
               ELSE '[]'::jsonb END,
    'versao', CASE WHEN v_id IS NULL THEN NULL ELSE public.bmg_diag_bib_versao_json(v_id) END,
    'opcoes', jsonb_build_object(
      'areas', '[{"valor": "limpeza", "rotulo": "Limpeza"}, {"valor": "manutencao", "rotulo": "Manutenção"},
                 {"valor": "gestao_fm", "rotulo": "Gestão / FM"}, {"valor": "portaria", "rotulo": "Portaria"},
                 {"valor": "custos", "rotulo": "Custos"}, {"valor": "outra", "rotulo": "Outra"}]'::jsonb,
      'gravidades', '[{"valor": "alta", "rotulo": "Alta"}, {"valor": "media", "rotulo": "Média"}, {"valor": "baixa", "rotulo": "Baixa"}]'::jsonb,
      'servicos', '[{"valor": "S1", "rotulo": "Facility Management"}, {"valor": "S2", "rotulo": "Manutenção"},
                    {"valor": "S3", "rotulo": "Limpeza"}, {"valor": "S4", "rotulo": "Concierge"}]'::jsonb,
      'operadores', '["igual", "diferente", "preenchida", "vazia", "contem", "maior", "menor"]'::jsonb),
    'pode_editar', public.bmg_pode('bmg.metodo.editar', p_org),
    'pode_validar', public.bmg_pode('bmg.metodo.validar', p_org));
END;
$function$;

-- Cria o rascunho (copia a versão validada, ou p_copiar_de). → uuid.
CREATE FUNCTION public.bmg_diag_bib_criar_rascunho(p_org uuid, p_copiar_de uuid DEFAULT NULL, p_nota text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_origem uuid;
  v_id uuid;
  v_n integer;
BEGIN
  PERFORM public.bmg_quest_exigir_org(p_org, 'bmg.metodo.editar', 'preparar uma versão da biblioteca de problemas');
  IF EXISTS (SELECT 1 FROM public.bmg_diag_bib_versoes WHERE organization_id = p_org AND estado = 'rascunho') THEN
    RAISE EXCEPTION 'BMG114: Já há uma versão da biblioteca em rascunho: altere-a ou apague-a antes de criar outra.' USING ERRCODE = '23505';
  END IF;
  IF p_copiar_de IS NOT NULL THEN
    SELECT id INTO v_origem FROM public.bmg_diag_bib_versoes WHERE id = p_copiar_de AND organization_id = p_org;
    IF v_origem IS NULL THEN RAISE EXCEPTION 'BMG004: Versão da biblioteca de problemas não encontrada.' USING ERRCODE = 'P0002'; END IF;
  ELSE
    v_origem := public.bmg_diag_bib_em_vigor(p_org);
  END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;
  SELECT coalesce(max(versao), 0) + 1 INTO v_n FROM public.bmg_diag_bib_versoes WHERE organization_id = p_org;
  INSERT INTO public.bmg_diag_bib_versoes (organization_id, versao, estado, nota, created_by, updated_by)
  VALUES (p_org, v_n, 'rascunho', nullif(btrim(p_nota), ''), auth.uid(), auth.uid())
  RETURNING id INTO v_id;
  IF v_origem IS NOT NULL THEN
    INSERT INTO public.bmg_diag_bib_itens (versao_id, organization_id, codigo, titulo, area, gravidade, servico, solucao, resultado, regras, ordem)
    SELECT v_id, p_org, i.codigo, i.titulo, i.area, i.gravidade, i.servico, i.solucao, i.resultado, i.regras, i.ordem
      FROM public.bmg_diag_bib_itens i WHERE i.versao_id = v_origem;
  END IF;
  RETURN v_id;
END;
$function$;

-- Sem id: cria (titulo e area obrigatórios; codigo opcional, gerado do título; fica fixo). Com id: altera só as chaves enviadas.
-- Chaves: codigo (só ao criar), titulo, area, gravidade, servico, solucao, resultado, regras, ordem. → o item.
CREATE FUNCTION public.bmg_diag_bib_guardar_item(p_versao uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_diag_bib_versoes%ROWTYPE;
  p jsonb := p_dados;
  i public.bmg_diag_bib_itens%ROWTYPE;
  k text;
  v_base text;
  v_n integer := 1;
  v_pr text[];
  v_c text;
BEGIN
  v := public.bmg_diag_bib_rascunho(p_versao, 'alterar a biblioteca de problemas');
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('id', 'codigo', 'titulo', 'area', 'gravidade', 'servico', 'solucao', 'resultado', 'regras', 'ordem') THEN
      RAISE EXCEPTION 'BMG005: % não se altera aqui.', k USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF p ? 'id' THEN
    SELECT * INTO i FROM public.bmg_diag_bib_itens WHERE id = (p ->> 'id')::uuid AND versao_id = v.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Problema típico não encontrado neste rascunho.' USING ERRCODE = 'P0002'; END IF;
    IF p ? 'codigo' AND p ->> 'codigo' IS DISTINCT FROM i.codigo THEN
      RAISE EXCEPTION 'BMG005: o código de um problema típico não muda (é a ligação às leads).' USING ERRCODE = '22023';
    END IF;
  ELSE
    IF nullif(btrim(p ->> 'titulo'), '') IS NULL OR nullif(btrim(p ->> 'area'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: título e área são obrigatórios.' USING ERRCODE = '22023';
    END IF;
    i.id := gen_random_uuid(); i.versao_id := v.id; i.organization_id := v.organization_id; i.demo := v.demo;
    i.gravidade := 'media'; i.regras := '{}'::jsonb;
    i.ordem := (SELECT coalesce(max(ordem), 0) + 1 FROM public.bmg_diag_bib_itens WHERE versao_id = v.id);
    IF nullif(btrim(p ->> 'codigo'), '') IS NOT NULL THEN
      i.codigo := lower(btrim(p ->> 'codigo'));
    ELSE
      v_base := left(btrim(regexp_replace(lower(translate(btrim(p ->> 'titulo'), 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
                                                         'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '[^a-z0-9]+', '_', 'g'), '_'), 40);
      v_base := 'p_' || coalesce(nullif(v_base, ''), 'problema');
      i.codigo := v_base;
      WHILE EXISTS (SELECT 1 FROM public.bmg_diag_bib_itens WHERE versao_id = v.id AND codigo = i.codigo)
            OR EXISTS (SELECT 1 FROM public.bmg_diag_bib_itens x JOIN public.bmg_diag_bib_versoes y ON y.id = x.versao_id
                        WHERE y.organization_id = v.organization_id AND x.codigo = i.codigo AND x.titulo IS DISTINCT FROM btrim(p ->> 'titulo')) LOOP
        v_n := v_n + 1;
        i.codigo := v_base || '_' || v_n;
      END LOOP;
    END IF;
  END IF;
  IF p ? 'titulo'    THEN i.titulo := nullif(btrim(p ->> 'titulo'), '');
                          IF i.titulo IS NULL THEN RAISE EXCEPTION 'BMG005: o título é obrigatório.' USING ERRCODE = '22023'; END IF; END IF;
  IF p ? 'area'      THEN i.area := lower(btrim(p ->> 'area')); END IF;
  IF p ? 'gravidade' THEN i.gravidade := lower(btrim(p ->> 'gravidade')); END IF;
  IF p ? 'servico'   THEN i.servico := upper(nullif(btrim(p ->> 'servico'), '')); END IF;
  IF p ? 'solucao'   THEN i.solucao := nullif(btrim(p ->> 'solucao'), ''); END IF;
  IF p ? 'resultado' THEN i.resultado := nullif(btrim(p ->> 'resultado'), ''); END IF;
  IF p ? 'ordem'     THEN i.ordem := (p ->> 'ordem')::smallint; END IF;
  IF p ? 'regras' THEN
    i.regras := coalesce(nullif(p -> 'regras', 'null'::jsonb), '{}'::jsonb);
    v_pr := public.bmg_diag_regras_problemas(v.organization_id, i.regras);
    IF cardinality(v_pr) > 0 THEN
      RAISE EXCEPTION 'BMG005: regras inválidas: %.', array_to_string(v_pr, '; ') USING ERRCODE = '22023';
    END IF;
  END IF;
  INSERT INTO public.bmg_diag_bib_itens (id, versao_id, organization_id, codigo, titulo, area, gravidade, servico, solucao, resultado, regras, ordem, demo)
  VALUES (i.id, i.versao_id, i.organization_id, i.codigo, i.titulo, i.area, i.gravidade, i.servico, i.solucao, i.resultado, i.regras, i.ordem, i.demo)
  ON CONFLICT (id) DO UPDATE SET titulo = EXCLUDED.titulo, area = EXCLUDED.area, gravidade = EXCLUDED.gravidade, servico = EXCLUDED.servico,
                                 solucao = EXCLUDED.solucao, resultado = EXCLUDED.resultado, regras = EXCLUDED.regras, ordem = EXCLUDED.ordem;
  RETURN public.bmg_diag_bib_item_json(i.id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_diag_bib_apagar_item(p_versao uuid, p_item uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_diag_bib_versoes%ROWTYPE;
BEGIN
  v := public.bmg_diag_bib_rascunho(p_versao, 'alterar a biblioteca de problemas');
  DELETE FROM public.bmg_diag_bib_itens WHERE id = p_item AND versao_id = v.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Problema típico não encontrado neste rascunho.' USING ERRCODE = 'P0002'; END IF;
END;
$function$;

-- p_ids: todos os problemas típicos do rascunho, pela ordem nova.
CREATE FUNCTION public.bmg_diag_bib_ordenar(p_versao uuid, p_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_diag_bib_versoes%ROWTYPE;
BEGIN
  v := public.bmg_diag_bib_rascunho(p_versao, 'alterar a biblioteca de problemas');
  IF p_ids IS NULL OR cardinality(p_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_ids) x)
     OR cardinality(p_ids) <> (SELECT count(*) FROM public.bmg_diag_bib_itens WHERE versao_id = v.id)
     OR EXISTS (SELECT 1 FROM unnest(p_ids) x WHERE NOT EXISTS (SELECT 1 FROM public.bmg_diag_bib_itens i WHERE i.id = x AND i.versao_id = v.id)) THEN
    RAISE EXCEPTION 'BMG005: p_ids tem de ter todos os problemas típicos deste rascunho, sem repetidos.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_diag_bib_itens i SET ordem = t.k FROM unnest(p_ids) WITH ORDINALITY AS t(id, k) WHERE i.id = t.id;
END;
$function$;

-- Só a Direção (bmg.metodo.validar). A versão validada anterior passa a substituída. → a versão.
CREATE FUNCTION public.bmg_diag_bib_validar(p_versao uuid, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_diag_bib_versoes%ROWTYPE;
  pr jsonb;
BEGIN
  SELECT * INTO v FROM public.bmg_diag_bib_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão da biblioteca de problemas não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_quest_exigir_org(v.organization_id, 'bmg.metodo.validar', 'validar a biblioteca de problemas (Direção)');
  IF v.estado <> 'rascunho' THEN RAISE EXCEPTION 'BMG112: Esta versão da biblioteca já foi validada.' USING ERRCODE = '23514'; END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;
  pr := public.bmg_diag_bib_validacao(v.id);
  IF jsonb_array_length(pr) > 0 THEN
    RAISE EXCEPTION 'BMG115: Não dá para validar: %',
      (SELECT string_agg(x ->> 'texto', ' · ') FROM (SELECT x FROM jsonb_array_elements(pr) x LIMIT 5) t)
      || CASE WHEN jsonb_array_length(pr) > 5 THEN ' (e mais ' || (jsonb_array_length(pr) - 5) || ')' ELSE '' END
      USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_diag_bib_versoes SET estado = 'substituida', substituida_em = now(), updated_by = auth.uid()
   WHERE organization_id = v.organization_id AND estado = 'validada';
  UPDATE public.bmg_diag_bib_versoes
     SET estado = 'validada', validado_em = now(), validado_por = auth.uid(),
         validado_por_nome = coalesce(public.bmg_nome_utilizador(), 'Direção'),
         nota = coalesce(nullif(btrim(p_nota), ''), nota), updated_by = auth.uid()
   WHERE id = v.id;
  RETURN public.bmg_diag_bib_versao_json(v.id);
END;
$function$;

CREATE FUNCTION public.bmg_diag_bib_apagar_rascunho(p_versao uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_diag_bib_versoes%ROWTYPE;
BEGIN
  v := public.bmg_diag_bib_rascunho(p_versao, 'apagar uma versão da biblioteca de problemas');
  DELETE FROM public.bmg_diag_bib_versoes WHERE id = v.id;
END;
$function$;

-- ==============================================================================
-- 7. Privilégios: internas sem EXECUTE para clientes; RPC para authenticated
-- ==============================================================================
DO $priv$
DECLARE
  f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%' LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO service_role';
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
      'public.bmg_diag_ler(uuid)', 'public.bmg_diag_sugestoes(uuid)', 'public.bmg_diag_cobertura(uuid)',
      'public.bmg_diag_adicionar(uuid, jsonb, uuid)', 'public.bmg_diag_editar(uuid, jsonb)', 'public.bmg_diag_marcar_proposta(uuid, boolean)',
      'public.bmg_diag_apagar(uuid)', 'public.bmg_diag_ordenar(uuid, uuid[])',
      'public.bmg_diag_bib_ler(uuid, uuid)', 'public.bmg_diag_bib_criar_rascunho(uuid, uuid, text)',
      'public.bmg_diag_bib_guardar_item(uuid, jsonb)', 'public.bmg_diag_bib_apagar_item(uuid, uuid)',
      'public.bmg_diag_bib_ordenar(uuid, uuid[])', 'public.bmg_diag_bib_validar(uuid, text)', 'public.bmg_diag_bib_apagar_rascunho(uuid)'] LOOP
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO authenticated';
  END LOOP;
END;
$priv$;

DO $verificar$
BEGIN
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')) <> 15 THEN
    RAISE EXCEPTION 'V1: esperava 15 RPC bmg_diag_* para authenticated.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%' AND has_function_privilege('anon', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'V1: anon não pode executar bmg_diag_*.';
  END IF;
END;
$verificar$;

COMMIT;
