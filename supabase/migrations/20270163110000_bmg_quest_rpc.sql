-- ==============================================================================
-- 20270163110000 — BMG-Services, Fase 2b (2/3): perguntas configuráveis — motor (visibilidade, gates, «o que falta») e RPC
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Depende de 20270163100000. Desenho: vault/olyvia-edificios/f2b-perguntas-configuraveis.md.
--
-- O que cria (só funções NOVAS bmg_quest_*; nenhuma função existente é alterada aqui — isso é a 20270163120000):
--  · Internas: bmg_quest_extenso, bmg_quest_lista, bmg_quest_questionarios, bmg_quest_em_vigor, bmg_quest_versao_lead,
--    bmg_quest_fixar, bmg_quest_valor, bmg_quest_var, bmg_quest_cond, bmg_quest_visivel, bmg_quest_ok, bmg_quest_gate,
--    bmg_quest_estado, bmg_quest_ficha, bmg_quest_seccao_grupo, bmg_quest_linhas_lead, bmg_quest_normalizar, bmg_quest_gravar,
--    bmg_quest_exigir_org, bmg_quest_validacao, bmg_quest_seccao_json, bmg_quest_versao_json, bmg_quest_estados_json.
--  · RPC de configuração (Direção): bmg_quest_ler, bmg_quest_criar_rascunho, bmg_quest_guardar_seccao, bmg_quest_guardar_pergunta,
--    bmg_quest_guardar_linha, bmg_quest_apagar, bmg_quest_ordenar, bmg_quest_validar, bmg_quest_apagar_rascunho.
--  · RPC das leads: bmg_quest_ler_lead, bmg_quest_responder, bmg_quest_linha_adicionar, bmg_quest_linha_remover.
-- Permissões (nenhuma nova): configurar = bmg.metodo.ver / .editar / .validar; responder = bmg.comercial.ver / .editar;
-- respostas de custo (€ por visita) = bmg.custos.ver ou bmg.metodo.ver. Empresa: BMGest (gestao_fm) com o módulo Comercial.
-- Erros novos: BMG100–BMG106 (ver o desenho); reutiliza BMG001–BMG005, BMG009, BMG054, BMG055.
-- Reversão: supabase/rascunhos/f2b/REVERTER-f2b.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_quest_perguntas') IS NULL OR to_regclass('public.bmg_op_respostas') IS NULL
     OR to_regprocedure('public.bmg_quest_semear_v1(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270163100000.';
  END IF;
  IF to_regprocedure('public.bmg_op_obter(uuid, text, text, boolean)') IS NULL
     OR to_regprocedure('public.bmg_op_exigir_aberta(public.bmg_oportunidades, boolean)') IS NULL
     OR to_regprocedure('public.bmg_op_hist(uuid, text, text, text, text)') IS NULL
     OR to_regprocedure('public.bmg_nome_utilizador()') IS NULL OR to_regprocedure('public.bmg_pode(text, uuid)') IS NULL
     OR to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam funções da F2/F0.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_quest\_%'
                AND p.proname NOT IN ('bmg_quest_semear_v1', 'bmg_quest_trg_imutavel')) THEN
    RAISE EXCEPTION 'G2: já há funções bmg_quest_* desta migração (nunca CREATE OR REPLACE aqui).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Pequenas auxiliares
-- ==============================================================================
-- Número por extenso (1–10) para os textos dos bloqueios («as cinco perguntas»); acima de 10, em algarismos.
CREATE FUNCTION public.bmg_quest_extenso(p_n integer, p_fem boolean DEFAULT false)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_n BETWEEN 1 AND 10
    THEN (CASE WHEN p_fem THEN ARRAY['uma', 'duas', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez']
               ELSE ARRAY['um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez'] END)[p_n]
    ELSE p_n::text END
$function$;

-- «a, b e c»
CREATE FUNCTION public.bmg_quest_lista(p_itens text[])
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN coalesce(cardinality(p_itens), 0) = 0 THEN ''
              WHEN cardinality(p_itens) = 1 THEN p_itens[1]
              ELSE array_to_string(p_itens[1:cardinality(p_itens) - 1], ', ') || ' e ' || p_itens[cardinality(p_itens)] END
$function$;

-- Os 4 questionários (fixos: cada um é um gate da jornada).
CREATE FUNCTION public.bmg_quest_questionarios()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT '[{"chave": "icp", "titulo": "Filtro ICP", "papel_gate": "icp", "separador": "qualificacao",
            "papel": "Conta para o ICP: todas «sim» → MQL; alguma «não» → Não qualificada"},
           {"chave": "sql", "titulo": "Critérios SQL na R1", "papel_gate": "sql", "separador": "qualificacao",
            "papel": "Conta para os critérios SQL: todas «sim» → SQL (avançar para SQL e agendar a visita)"},
           {"chave": "levantamento", "titulo": "Ficha de levantamento", "papel_gate": "ficha", "separador": "levantamento",
            "papel": "Obrigatória para avançar para Diagnóstico (ficha a 100 %)"},
           {"chave": "diagnostico", "titulo": "Diagnóstico", "papel_gate": "diagnostico", "separador": "diagnostico",
            "papel": "Obrigatória para avançar para Orçamento"}]'::jsonb
$function$;

CREATE FUNCTION public.bmg_quest_em_vigor(p_org uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT v.id FROM public.bmg_quest_versoes v WHERE v.organization_id = p_org AND v.estado = 'validada'
$function$;

-- A versão da lead: a fixada; sem resposta nenhuma, a validada em vigor.
CREATE FUNCTION public.bmg_quest_versao_lead(p_op uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce((SELECT q.versao_id FROM public.bmg_op_questionario q WHERE q.oportunidade_id = p_op),
                  (SELECT public.bmg_quest_em_vigor(o.organization_id) FROM public.bmg_oportunidades o WHERE o.id = p_op))
$function$;

-- Prende a lead à versão validada em vigor (se ainda não estiver presa) e devolve a versão.
CREATE FUNCTION public.bmg_quest_fixar(p_op public.bmg_oportunidades)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  SELECT versao_id INTO v_id FROM public.bmg_op_questionario WHERE oportunidade_id = p_op.id;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  v_id := public.bmg_quest_em_vigor(p_op.organization_id);
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'BMG104: Ainda não há um questionário das leads validado pela Direção.' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_op_questionario (oportunidade_id, organization_id, versao_id, demo)
  VALUES (p_op.id, p_op.organization_id, v_id, p_op.demo)
  ON CONFLICT (oportunidade_id) DO NOTHING;
  RETURN (SELECT versao_id FROM public.bmg_op_questionario WHERE oportunidade_id = p_op.id);
END;
$function$;

CREATE FUNCTION public.bmg_quest_valor(p_op uuid, p_pergunta uuid, p_linha_chave text DEFAULT '', p_linha_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT r.valor FROM public.bmg_op_respostas r
   WHERE r.oportunidade_id = p_op AND r.pergunta_id = p_pergunta AND r.linha_chave = coalesce(p_linha_chave, '')
     AND r.linha_id IS NOT DISTINCT FROM p_linha_id
$function$;

-- Valor de uma variável simples (bmg_quest_variaveis) na versão da lead.
CREATE FUNCTION public.bmg_quest_var(p_op uuid, p_variavel text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT r.valor FROM public.bmg_quest_perguntas q
    JOIN public.bmg_op_respostas r ON r.pergunta_id = q.id AND r.oportunidade_id = p_op AND r.linha_chave = '' AND r.linha_id IS NULL
   WHERE q.versao_id = public.bmg_quest_versao_lead(p_op) AND q.variavel = p_variavel
$function$;

-- Uma pergunta conta como cumprida? (sem resposta = não; ICP/SQL = «sim»; número com exige_positivo = > 0; texto = não vazio)
CREATE FUNCTION public.bmg_quest_ok(p_tipo text, p_papel text, p_positivo boolean, p_valor jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE
    WHEN p_valor IS NULL OR jsonb_typeof(p_valor) = 'null' THEN false
    WHEN p_papel IN ('icp', 'sql') THEN p_valor = 'true'::jsonb
    WHEN p_tipo = 'numero' AND p_positivo THEN (p_valor #>> '{}')::numeric > 0
    WHEN p_tipo IN ('texto', 'texto_longo') THEN nullif(btrim(p_valor #>> '{}'), '') IS NOT NULL
    WHEN p_tipo = 'escolha_multipla' THEN jsonb_typeof(p_valor) = 'array' AND jsonb_array_length(p_valor) > 0
    WHEN p_tipo = 'foto' THEN nullif(btrim(p_valor ->> 'legenda'), '') IS NOT NULL
    ELSE true END
$function$;

-- ==============================================================================
-- 2. Visibilidade (condição simples; transitiva: depender de uma pergunta escondida esconde)
-- ==============================================================================
-- p_cond: {"servico": "S3"} (S1 = sempre) ou {"pergunta": "chave", "op": "igual|diferente|preenchida|vazia|contem", "valor": …}.
-- Numa secção de linhas, a pergunta referida da MESMA secção lê-se na mesma linha.
CREATE FUNCTION public.bmg_quest_cond(p_op uuid, p_versao uuid, p_cond jsonb, p_servicos text[], p_seccao uuid,
                                      p_linha_chave text, p_linha_id uuid, p_prof integer DEFAULT 0)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  q public.bmg_quest_perguntas%ROWTYPE;
  v jsonb;
  v_mesma boolean;
BEGIN
  IF p_cond IS NULL OR p_cond = '{}'::jsonb THEN RETURN true; END IF;
  IF p_prof > 8 THEN RETURN false; END IF;
  IF p_cond ? 'servico' THEN
    RETURN (p_cond ->> 'servico') = 'S1' OR (p_cond ->> 'servico') = ANY (coalesce(p_servicos, '{}'::text[]));
  END IF;
  SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = p_versao AND chave = p_cond ->> 'pergunta';
  IF NOT FOUND THEN RETURN false; END IF;
  v_mesma := q.seccao_id = p_seccao;
  IF NOT public.bmg_quest_visivel(p_op, q.id, CASE WHEN v_mesma THEN p_linha_chave ELSE '' END,
                                  CASE WHEN v_mesma THEN p_linha_id END, p_servicos, p_prof + 1) THEN
    RETURN false;
  END IF;
  v := public.bmg_quest_valor(p_op, q.id, CASE WHEN v_mesma THEN p_linha_chave ELSE '' END, CASE WHEN v_mesma THEN p_linha_id END);
  RETURN CASE coalesce(p_cond ->> 'op', 'igual')
    WHEN 'igual'      THEN v IS NOT NULL AND v = p_cond -> 'valor'
    WHEN 'diferente'  THEN v IS NULL OR v <> p_cond -> 'valor'
    WHEN 'preenchida' THEN v IS NOT NULL
    WHEN 'vazia'      THEN v IS NULL
    WHEN 'contem'     THEN v IS NOT NULL AND jsonb_typeof(v) = 'array' AND v @> jsonb_build_array(p_cond -> 'valor')
    ELSE false END;
END;
$function$;

-- A pergunta está visível (secção e pergunta) para esta lead, nesta linha?
CREATE FUNCTION public.bmg_quest_visivel(p_op uuid, p_pergunta uuid, p_linha_chave text, p_linha_id uuid, p_servicos text[],
                                         p_prof integer DEFAULT 0)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  q public.bmg_quest_perguntas%ROWTYPE;
  v_svis jsonb;
BEGIN
  SELECT * INTO q FROM public.bmg_quest_perguntas WHERE id = p_pergunta;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT visivel_se INTO v_svis FROM public.bmg_quest_seccoes WHERE id = q.seccao_id;
  RETURN public.bmg_quest_cond(p_op, q.versao_id, v_svis, p_servicos, NULL, '', NULL, p_prof)
     AND public.bmg_quest_cond(p_op, q.versao_id, q.visivel_se, p_servicos, q.seccao_id, p_linha_chave, p_linha_id, p_prof);
END;
$function$;

-- ==============================================================================
-- 3. Gates e «o que falta»
-- ==============================================================================
-- Perguntas simples visíveis que contam para o gate de um questionário (icp, sql, diagnostico), pela ordem do ecrã.
CREATE FUNCTION public.bmg_quest_gate(p_op uuid, p_questionario text)
RETURNS TABLE (pergunta_id uuid, chave text, rotulo text, valor jsonb, ok boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_versao uuid := public.bmg_quest_versao_lead(p_op);
  v_serv text[];
  q record;
BEGIN
  SELECT o.servicos INTO v_serv FROM public.bmg_oportunidades o WHERE o.id = p_op;
  FOR q IN SELECT p.* FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
            WHERE p.versao_id = v_versao AND s.questionario = p_questionario AND s.modo = 'simples' AND p.papel_gate IS NOT NULL
            ORDER BY s.ordem, p.ordem LOOP
    IF NOT public.bmg_quest_visivel(p_op, q.id, '', NULL, v_serv) THEN CONTINUE; END IF;
    pergunta_id := q.id; chave := q.chave; rotulo := q.rotulo;
    valor := public.bmg_quest_valor(p_op, q.id, '', NULL);
    ok := public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, valor);
    RETURN NEXT;
  END LOOP;
END;
$function$;

-- Ficha de levantamento (o mesmo formato de bmg_op_ficha_itens): {itens:[{item, ok, separador}], pct, em_falta:[item]}.
CREATE FUNCTION public.bmg_quest_ficha(p_op uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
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

-- Estado de um questionário: icp/sql → 'ok' (todas «sim»), 'falha' (alguma «não») ou 'por'; levantamento/diagnostico → 'ok' ou 'por'.
CREATE FUNCTION public.bmg_quest_estado(p_op uuid, p_questionario text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_n integer; v_ok integer; v_nao integer;
BEGIN
  IF p_questionario = 'levantamento' THEN
    RETURN CASE WHEN (public.bmg_quest_ficha(p_op) ->> 'pct')::integer = 100 THEN 'ok' ELSE 'por' END;
  END IF;
  SELECT count(*), count(*) FILTER (WHERE g.ok), count(*) FILTER (WHERE g.valor = 'false'::jsonb)
    INTO v_n, v_ok, v_nao FROM public.bmg_quest_gate(p_op, p_questionario) g;
  RETURN CASE WHEN p_questionario IN ('icp', 'sql') AND v_nao > 0 THEN 'falha'
              WHEN v_ok = v_n THEN 'ok' ELSE 'por' END;
END;
$function$;

-- ==============================================================================
-- 4. Linhas e variáveis (para o orçamento, a lead ganha e as RPC antigas)
-- ==============================================================================
-- A secção (da versão) que tem as variáveis de um grupo (zonas, fm_tarefas, sistemas, fotos).
CREATE FUNCTION public.bmg_quest_seccao_grupo(p_versao uuid, p_grupo text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT q.seccao_id FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_variaveis x ON x.chave = q.variavel
   WHERE q.versao_id = p_versao AND x.grupo = p_grupo
   ORDER BY x.calculo DESC, x.ordem LIMIT 1
$function$;

-- As linhas de um grupo para uma lead, com {variável: valor}. Linhas fixas (sistemas): todas as da versão; repetíveis: as da lead.
CREATE FUNCTION public.bmg_quest_linhas_lead(p_op uuid, p_grupo text)
RETURNS TABLE (linha_id uuid, linha_chave text, ordem integer, rotulo text, grupo text, meta jsonb, valores jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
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

-- ==============================================================================
-- 5. Gravar uma resposta
-- ==============================================================================
-- Valida e normaliza o valor pelo tipo da pergunta. Devolve NULL para «apagar a resposta». Erros BMG005.
CREATE FUNCTION public.bmg_quest_normalizar(p_q public.bmg_quest_perguntas, p_valor jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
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

-- Grava (ou apaga, com valor nulo/vazio) a resposta da lead a uma pergunta da SUA versão. Sem verificação de permissão
-- (quem chama verifica). Valida a linha: simples = sem linha; linhas = chave de uma linha fixa; repetível = linha da lead.
CREATE FUNCTION public.bmg_quest_gravar(p_op public.bmg_oportunidades, p_q public.bmg_quest_perguntas, p_linha_chave text,
                                        p_linha_id uuid, p_valor jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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

-- ==============================================================================
-- 6. Configuração: validação e json
-- ==============================================================================
-- A empresa tem de ser uma BMGest com o módulo Comercial (as leads). bmg_exigir trata da sessão, do módulo Edifícios e da permissão.
CREATE FUNCTION public.bmg_quest_exigir_org(p_org uuid, p_perm text, p_acao text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  PERFORM public.bmg_exigir(p_perm, p_org, p_acao);
  IF NOT public.org_modulo_ativo(p_org, 'bmg_comercial')
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org AND op.tipo_negocio = 'gestao_fm') THEN
    RAISE EXCEPTION 'BMG100: O questionário das leads é da BMGest (módulo Comercial).' USING ERRCODE = '42501';
  END IF;
END;
$function$;

-- Problemas que impedem validar uma versão: [{codigo, texto}] (vazio = pode validar).
CREATE FUNCTION public.bmg_quest_validacao(p_versao uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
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

CREATE FUNCTION public.bmg_quest_seccao_json(p_seccao uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'id', s.id, 'questionario', s.questionario, 'chave', s.chave, 'titulo', s.titulo, 'ajuda', s.ajuda, 'ordem', s.ordem,
    'modo', s.modo, 'separador', s.separador, 'rotulo_item', s.rotulo_item, 'visivel_se', s.visivel_se,
    'linhas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'chave', l.chave, 'rotulo', l.rotulo, 'grupo', l.grupo,
                                                            'ordem', l.ordem, 'meta', l.meta) ORDER BY l.ordem), '[]'::jsonb)
                 FROM public.bmg_quest_linhas l WHERE l.seccao_id = s.id),
    'perguntas', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'id', p.id, 'chave', p.chave, 'rotulo', p.rotulo, 'rotulo_item', p.rotulo_item, 'ajuda', p.ajuda, 'tipo', p.tipo,
                    'papel_gate', p.papel_gate,
                    'papel_texto', CASE p.papel_gate WHEN 'icp' THEN 'Conta para o ICP (tem de ser «sim»)'
                                                     WHEN 'sql' THEN 'Conta para os critérios SQL (tem de ser «sim»)'
                                                     WHEN 'ficha' THEN 'Obrigatória para avançar para Diagnóstico'
                                                     WHEN 'diagnostico' THEN 'Obrigatória para avançar para Orçamento' END,
                    'exige_positivo', p.exige_positivo, 'unidade', p.unidade, 'minimo', p.minimo, 'maximo', p.maximo,
                    'decimais', p.decimais, 'opcoes', p.opcoes, 'so_custos', p.so_custos, 'variavel', p.variavel,
                    'variavel_calculo', coalesce((SELECT x.calculo FROM public.bmg_quest_variaveis x WHERE x.chave = p.variavel), false),
                    'visivel_se', p.visivel_se, 'ordem', p.ordem) ORDER BY p.ordem), '[]'::jsonb)
                    FROM public.bmg_quest_perguntas p WHERE p.seccao_id = s.id))
  FROM public.bmg_quest_seccoes s WHERE s.id = p_seccao
$function$;

CREATE FUNCTION public.bmg_quest_versao_json(p_versao uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'id', v.id, 'organization_id', v.organization_id, 'versao', v.versao, 'estado', v.estado, 'nota', v.nota,
    'validado_por_nome', v.validado_por_nome, 'validado_em', v.validado_em, 'substituida_em', v.substituida_em,
    'demo', v.demo, 'created_at', v.created_at, 'updated_at', v.updated_at,
    'leads', (SELECT count(*) FROM public.bmg_op_questionario q WHERE q.versao_id = v.id),
    'questionarios', (SELECT jsonb_agg(qq || jsonb_build_object(
                         'seccoes', (SELECT coalesce(jsonb_agg(public.bmg_quest_seccao_json(s.id) ORDER BY s.ordem), '[]'::jsonb)
                                       FROM public.bmg_quest_seccoes s WHERE s.versao_id = v.id AND s.questionario = qq ->> 'chave'))
                                       ORDER BY k)
                        FROM jsonb_array_elements(public.bmg_quest_questionarios()) WITH ORDINALITY AS t(qq, k)),
    'problemas', CASE WHEN v.estado = 'rascunho' THEN public.bmg_quest_validacao(v.id) ELSE '[]'::jsonb END)
  FROM public.bmg_quest_versoes v WHERE v.id = p_versao
$function$;

-- {icp, sql, diagnostico, ficha{itens, pct, em_falta}} da lead.
CREATE FUNCTION public.bmg_quest_estados_json(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object('icp', public.bmg_quest_estado(p_op, 'icp'), 'sql', public.bmg_quest_estado(p_op, 'sql'),
                            'diagnostico', public.bmg_quest_estado(p_op, 'diagnostico'), 'ficha', public.bmg_quest_ficha(p_op))
$function$;

-- ==============================================================================
-- 7. RPC de configuração (Direção)
-- ==============================================================================
-- {em_vigor, rascunho, versoes[], versao{… questionarios[{chave, titulo, papel, seccoes[{… linhas[], perguntas[]}]}], problemas[]},
--  variaveis[], pode_editar, pode_validar}. p_versao NULL = a validada em vigor. Quem só tem bmg.comercial.ver vê a validada.
CREATE FUNCTION public.bmg_quest_ler(p_org uuid, p_versao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_met boolean := public.bmg_pode('bmg.metodo.ver', p_org);
  v_id uuid;
  v_est text;
BEGIN
  PERFORM public.bmg_quest_exigir_org(p_org, CASE WHEN v_met THEN 'bmg.metodo.ver' ELSE 'bmg.comercial.ver' END, 'ver o questionário das leads');
  v_id := coalesce(p_versao, public.bmg_quest_em_vigor(p_org));
  IF p_versao IS NOT NULL THEN
    SELECT estado INTO v_est FROM public.bmg_quest_versoes WHERE id = p_versao AND organization_id = p_org;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do questionário não encontrada.' USING ERRCODE = 'P0002'; END IF;
    IF v_est <> 'validada' AND NOT v_met THEN
      RAISE EXCEPTION 'BMG002: Sem permissão para ver versões do questionário que não estão em vigor.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'em_vigor', public.bmg_quest_em_vigor(p_org),
    'rascunho', (SELECT id FROM public.bmg_quest_versoes WHERE organization_id = p_org AND estado = 'rascunho'),
    'versoes', CASE WHEN v_met THEN
                 (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'versao', v.versao, 'estado', v.estado, 'nota', v.nota,
                                                               'validado_por_nome', v.validado_por_nome, 'validado_em', v.validado_em,
                                                               'substituida_em', v.substituida_em, 'demo', v.demo,
                                                               'leads', (SELECT count(*) FROM public.bmg_op_questionario q WHERE q.versao_id = v.id))
                                            ORDER BY v.versao DESC), '[]'::jsonb)
                    FROM public.bmg_quest_versoes v WHERE v.organization_id = p_org)
               ELSE '[]'::jsonb END,
    'versao', CASE WHEN v_id IS NULL THEN NULL ELSE public.bmg_quest_versao_json(v_id) END,
    'variaveis', CASE WHEN v_met THEN
                   (SELECT jsonb_agg(jsonb_build_object('chave', x.chave, 'questionario', x.questionario, 'modo', x.modo, 'grupo', x.grupo,
                                                        'tipos', to_jsonb(x.tipos), 'servico', x.servico, 'calculo', x.calculo,
                                                        'opcoes_permitidas', x.opcoes_permitidas, 'descricao', x.descricao) ORDER BY x.ordem)
                      FROM public.bmg_quest_variaveis x)
                 ELSE '[]'::jsonb END,
    'pode_editar', public.bmg_pode('bmg.metodo.editar', p_org),
    'pode_validar', public.bmg_pode('bmg.metodo.validar', p_org));
END;
$function$;

-- Novo rascunho copiado de p_copiar_de (ou da versão validada; sem nenhuma, as perguntas de fábrica = a versão 1). Devolve o id.
CREATE FUNCTION public.bmg_quest_criar_rascunho(p_org uuid, p_copiar_de uuid DEFAULT NULL, p_nota text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_origem uuid;
  v_id uuid;
  v_n integer;
  s record;
  v_s uuid;
BEGIN
  PERFORM public.bmg_quest_exigir_org(p_org, 'bmg.metodo.editar', 'preparar uma versão do questionário das leads');
  IF EXISTS (SELECT 1 FROM public.bmg_quest_versoes WHERE organization_id = p_org AND estado = 'rascunho') THEN
    RAISE EXCEPTION 'BMG101: Já há uma versão do questionário em rascunho: altere-a ou apague-a antes de criar outra.' USING ERRCODE = '23505';
  END IF;
  IF p_copiar_de IS NOT NULL THEN
    SELECT id INTO v_origem FROM public.bmg_quest_versoes WHERE id = p_copiar_de AND organization_id = p_org;
    IF v_origem IS NULL THEN RAISE EXCEPTION 'BMG004: Versão do questionário não encontrada.' USING ERRCODE = 'P0002'; END IF;
  ELSE
    v_origem := public.bmg_quest_em_vigor(p_org);
  END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;

  SELECT coalesce(max(versao), 0) + 1 INTO v_n FROM public.bmg_quest_versoes WHERE organization_id = p_org;
  INSERT INTO public.bmg_quest_versoes (organization_id, versao, estado, nota, created_by, updated_by)
  VALUES (p_org, v_n, 'rascunho', nullif(btrim(p_nota), ''), auth.uid(), auth.uid())
  RETURNING id INTO v_id;

  IF v_origem IS NULL THEN
    PERFORM public.bmg_quest_semear_v1(v_id);
    RETURN v_id;
  END IF;
  FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v_origem ORDER BY ordem LOOP
    INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador,
                                          rotulo_item, visivel_se)
    VALUES (v_id, p_org, s.questionario, s.chave, s.titulo, s.ajuda, s.ordem, s.modo, s.separador, s.rotulo_item, s.visivel_se)
    RETURNING id INTO v_s;
    INSERT INTO public.bmg_quest_linhas (versao_id, organization_id, seccao_id, chave, rotulo, grupo, ordem, meta)
    SELECT v_id, p_org, v_s, l.chave, l.rotulo, l.grupo, l.ordem, l.meta FROM public.bmg_quest_linhas l WHERE l.seccao_id = s.id;
    INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, rotulo_item, ajuda, tipo, papel_gate,
                                            exige_positivo, unidade, minimo, maximo, decimais, opcoes, so_custos, variavel, visivel_se, ordem)
    SELECT v_id, p_org, v_s, p.chave, p.rotulo, p.rotulo_item, p.ajuda, p.tipo, p.papel_gate, p.exige_positivo, p.unidade, p.minimo,
           p.maximo, p.decimais, p.opcoes, p.so_custos, p.variavel, p.visivel_se, p.ordem
      FROM public.bmg_quest_perguntas p WHERE p.seccao_id = s.id;
  END LOOP;
  RETURN v_id;
END;
$function$;

-- Rascunho da versão (FOR UPDATE) + bmg.metodo.editar.
CREATE FUNCTION public.bmg_quest_rascunho(p_versao uuid, p_acao text)
RETURNS public.bmg_quest_versoes LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.bmg_quest_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do questionário não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_quest_exigir_org(v.organization_id, 'bmg.metodo.editar', p_acao);
  IF v.estado <> 'rascunho' THEN
    RAISE EXCEPTION 'BMG102: Uma versão validada do questionário não se altera: crie uma versão nova.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_quest_versoes SET updated_by = auth.uid() WHERE id = v.id;
  RETURN v;
END;
$function$;

-- Criar (sem id: questionario, chave, titulo) ou alterar (com id: só as chaves presentes) uma secção do rascunho.
-- p_dados: {id, questionario, chave, titulo, ajuda, ordem, modo, separador, rotulo_item, visivel_se}. Devolve a secção.
CREATE FUNCTION public.bmg_quest_guardar_seccao(p_versao uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  s public.bmg_quest_seccoes%ROWTYPE;
  v_c text;
BEGIN
  v := public.bmg_quest_rascunho(p_versao, 'alterar o questionário das leads');
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF p ? 'visivel_se' AND jsonb_typeof(p -> 'visivel_se') NOT IN ('object', 'null') THEN
    RAISE EXCEPTION 'BMG005: visivel_se tem de ser um objeto ou null.' USING ERRCODE = '22023';
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador,
                                          rotulo_item, visivel_se, demo)
    VALUES (v.id, v.organization_id, p ->> 'questionario', lower(btrim(p ->> 'chave')), btrim(p ->> 'titulo'), nullif(btrim(p ->> 'ajuda'), ''),
            coalesce(nullif(p ->> 'ordem', '')::smallint,
                     (SELECT coalesce(max(ordem), 0) + 1 FROM public.bmg_quest_seccoes WHERE versao_id = v.id AND questionario = p ->> 'questionario')),
            coalesce(nullif(p ->> 'modo', ''), 'simples'), nullif(btrim(p ->> 'separador'), ''), nullif(p ->> 'rotulo_item', ''),
            CASE WHEN jsonb_typeof(p -> 'visivel_se') = 'object' THEN p -> 'visivel_se' END, v.demo)
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO s FROM public.bmg_quest_seccoes WHERE id = v_id AND versao_id = v.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Secção não encontrada neste rascunho.' USING ERRCODE = 'P0002'; END IF;
    IF p ? 'questionario' AND p ->> 'questionario' IS DISTINCT FROM s.questionario THEN
      RAISE EXCEPTION 'BMG005: uma secção não muda de questionário.' USING ERRCODE = '22023';
    END IF;
    IF p ? 'modo' AND p ->> 'modo' IS DISTINCT FROM s.modo AND (EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = s.id)) THEN
      RAISE EXCEPTION 'BMG005: apague primeiro as linhas da secção para lhe mudar o modo.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.bmg_quest_seccoes x SET
      chave       = CASE WHEN p ? 'chave' THEN lower(btrim(p ->> 'chave')) ELSE x.chave END,
      titulo      = CASE WHEN p ? 'titulo' THEN btrim(p ->> 'titulo') ELSE x.titulo END,
      ajuda       = CASE WHEN p ? 'ajuda' THEN nullif(btrim(p ->> 'ajuda'), '') ELSE x.ajuda END,
      ordem       = CASE WHEN p ? 'ordem' THEN (p ->> 'ordem')::smallint ELSE x.ordem END,
      modo        = CASE WHEN p ? 'modo' THEN p ->> 'modo' ELSE x.modo END,
      separador   = CASE WHEN p ? 'separador' THEN nullif(btrim(p ->> 'separador'), '') ELSE x.separador END,
      rotulo_item = CASE WHEN p ? 'rotulo_item' THEN nullif(p ->> 'rotulo_item', '') ELSE x.rotulo_item END,
      visivel_se  = CASE WHEN p ? 'visivel_se' THEN CASE WHEN jsonb_typeof(p -> 'visivel_se') = 'object' THEN p -> 'visivel_se' END ELSE x.visivel_se END
    WHERE x.id = v_id;
  END IF;
  RETURN public.bmg_quest_seccao_json(v_id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Criar (sem id: seccao_id, chave, rotulo, tipo) ou alterar (com id: só as chaves presentes) uma pergunta do rascunho.
-- p_dados: {id, seccao_id, chave, rotulo, rotulo_item, ajuda, tipo, papel_gate, exige_positivo, unidade, minimo, maximo, decimais,
--           opcoes[{valor, rotulo}], so_custos, variavel, visivel_se, ordem}. Devolve a secção da pergunta.
CREATE FUNCTION public.bmg_quest_guardar_pergunta(p_versao uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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
  IF v_sec IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_quest_seccoes WHERE id = v_sec AND versao_id = v.id) THEN
    RAISE EXCEPTION 'BMG004: Secção não encontrada neste rascunho.' USING ERRCODE = 'P0002';
  END IF;
  IF p ? 'opcoes' AND jsonb_typeof(p -> 'opcoes') NOT IN ('array', 'null') THEN
    RAISE EXCEPTION 'BMG005: opcoes tem de ser uma lista [{valor, rotulo}].' USING ERRCODE = '22023';
  END IF;
  IF p ? 'visivel_se' AND jsonb_typeof(p -> 'visivel_se') NOT IN ('object', 'null') THEN
    RAISE EXCEPTION 'BMG005: visivel_se tem de ser um objeto ou null.' USING ERRCODE = '22023';
  END IF;
  IF v_id IS NULL THEN
    IF v_sec IS NULL THEN RAISE EXCEPTION 'BMG005: seccao_id é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, rotulo_item, ajuda, tipo, papel_gate,
                                            exige_positivo, unidade, minimo, maximo, decimais, opcoes, so_custos, variavel, visivel_se,
                                            ordem, demo)
    VALUES (v.id, v.organization_id, v_sec, lower(btrim(p ->> 'chave')), btrim(p ->> 'rotulo'), nullif(btrim(p ->> 'rotulo_item'), ''),
            nullif(btrim(p ->> 'ajuda'), ''), p ->> 'tipo', nullif(p ->> 'papel_gate', ''),
            coalesce((p ->> 'exige_positivo')::boolean, false), nullif(btrim(p ->> 'unidade'), ''),
            nullif(p ->> 'minimo', '')::numeric, nullif(p ->> 'maximo', '')::numeric, nullif(p ->> 'decimais', '')::smallint,
            CASE WHEN jsonb_typeof(p -> 'opcoes') = 'array' THEN p -> 'opcoes' END, coalesce((p ->> 'so_custos')::boolean, false),
            nullif(p ->> 'variavel', ''), CASE WHEN jsonb_typeof(p -> 'visivel_se') = 'object' THEN p -> 'visivel_se' END,
            coalesce(nullif(p ->> 'ordem', '')::smallint, (SELECT coalesce(max(ordem), 0) + 1 FROM public.bmg_quest_perguntas WHERE seccao_id = v_sec)),
            v.demo)
    RETURNING id INTO v_id;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas WHERE id = v_id AND versao_id = v.id) THEN
      RAISE EXCEPTION 'BMG004: Pergunta não encontrada neste rascunho.' USING ERRCODE = 'P0002';
    END IF;
    UPDATE public.bmg_quest_perguntas x SET
      seccao_id      = coalesce(v_sec, x.seccao_id),
      chave          = CASE WHEN p ? 'chave' THEN lower(btrim(p ->> 'chave')) ELSE x.chave END,
      rotulo         = CASE WHEN p ? 'rotulo' THEN btrim(p ->> 'rotulo') ELSE x.rotulo END,
      rotulo_item    = CASE WHEN p ? 'rotulo_item' THEN nullif(btrim(p ->> 'rotulo_item'), '') ELSE x.rotulo_item END,
      ajuda          = CASE WHEN p ? 'ajuda' THEN nullif(btrim(p ->> 'ajuda'), '') ELSE x.ajuda END,
      tipo           = CASE WHEN p ? 'tipo' THEN p ->> 'tipo' ELSE x.tipo END,
      papel_gate     = CASE WHEN p ? 'papel_gate' THEN nullif(p ->> 'papel_gate', '') ELSE x.papel_gate END,
      exige_positivo = CASE WHEN p ? 'exige_positivo' THEN coalesce((p ->> 'exige_positivo')::boolean, false) ELSE x.exige_positivo END,
      unidade        = CASE WHEN p ? 'unidade' THEN nullif(btrim(p ->> 'unidade'), '') ELSE x.unidade END,
      minimo         = CASE WHEN p ? 'minimo' THEN nullif(p ->> 'minimo', '')::numeric ELSE x.minimo END,
      maximo         = CASE WHEN p ? 'maximo' THEN nullif(p ->> 'maximo', '')::numeric ELSE x.maximo END,
      decimais       = CASE WHEN p ? 'decimais' THEN nullif(p ->> 'decimais', '')::smallint ELSE x.decimais END,
      opcoes         = CASE WHEN p ? 'opcoes' THEN CASE WHEN jsonb_typeof(p -> 'opcoes') = 'array' THEN p -> 'opcoes' END ELSE x.opcoes END,
      so_custos      = CASE WHEN p ? 'so_custos' THEN coalesce((p ->> 'so_custos')::boolean, false) ELSE x.so_custos END,
      variavel       = CASE WHEN p ? 'variavel' THEN nullif(p ->> 'variavel', '') ELSE x.variavel END,
      visivel_se     = CASE WHEN p ? 'visivel_se' THEN CASE WHEN jsonb_typeof(p -> 'visivel_se') = 'object' THEN p -> 'visivel_se' END ELSE x.visivel_se END,
      ordem          = CASE WHEN p ? 'ordem' THEN (p ->> 'ordem')::smallint ELSE x.ordem END
    WHERE x.id = v_id;
  END IF;
  RETURN public.bmg_quest_seccao_json((SELECT seccao_id FROM public.bmg_quest_perguntas WHERE id = v_id));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Criar (sem id: seccao_id, chave, rotulo) ou alterar uma linha fixa (secção «linhas»).
-- p_dados: {id, seccao_id, chave, rotulo, grupo, ordem, meta{equipamento_tipo, espaco_tipo}}. Devolve a secção.
CREATE FUNCTION public.bmg_quest_guardar_linha(p_versao uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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

-- Apagar uma secção (com as perguntas e linhas), uma pergunta ou uma linha do rascunho. p_tipo: 'seccao' | 'pergunta' | 'linha'.
CREATE FUNCTION public.bmg_quest_apagar(p_versao uuid, p_tipo text, p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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

-- Reordenar irmãos: p_ids pela ordem nova (secções de um questionário, perguntas de uma secção ou linhas de uma secção).
CREATE FUNCTION public.bmg_quest_ordenar(p_versao uuid, p_tipo text, p_ids uuid[])
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  v_pais integer;
  v_n integer;
BEGIN
  v := public.bmg_quest_rascunho(p_versao, 'alterar o questionário das leads');
  IF p_ids IS NULL OR cardinality(p_ids) = 0 OR cardinality(p_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_ids) x) THEN
    RAISE EXCEPTION 'BMG005: p_ids tem de ser uma lista sem repetidos.' USING ERRCODE = '22023';
  END IF;
  CASE p_tipo
    WHEN 'seccao' THEN
      SELECT count(DISTINCT questionario), count(*) INTO v_pais, v_n FROM public.bmg_quest_seccoes WHERE versao_id = v.id AND id = ANY (p_ids);
    WHEN 'pergunta' THEN
      SELECT count(DISTINCT seccao_id), count(*) INTO v_pais, v_n FROM public.bmg_quest_perguntas WHERE versao_id = v.id AND id = ANY (p_ids);
    WHEN 'linha' THEN
      SELECT count(DISTINCT seccao_id), count(*) INTO v_pais, v_n FROM public.bmg_quest_linhas WHERE versao_id = v.id AND id = ANY (p_ids);
    ELSE RAISE EXCEPTION 'BMG005: p_tipo inválido (seccao, pergunta ou linha).' USING ERRCODE = '22023';
  END CASE;
  IF v_n <> cardinality(p_ids) OR v_pais <> 1 THEN
    RAISE EXCEPTION 'BMG005: os ids têm de ser todos deste rascunho e do mesmo questionário/secção.' USING ERRCODE = '22023';
  END IF;
  IF p_tipo = 'seccao' THEN
    UPDATE public.bmg_quest_seccoes s SET ordem = t.k FROM unnest(p_ids) WITH ORDINALITY AS t(id, k) WHERE s.id = t.id;
  ELSIF p_tipo = 'pergunta' THEN
    UPDATE public.bmg_quest_perguntas s SET ordem = t.k FROM unnest(p_ids) WITH ORDINALITY AS t(id, k) WHERE s.id = t.id;
  ELSE
    UPDATE public.bmg_quest_linhas s SET ordem = t.k FROM unnest(p_ids) WITH ORDINALITY AS t(id, k) WHERE s.id = t.id;
  END IF;
END;
$function$;

-- Validar (Direção, bmg.metodo.validar): sem problemas; a validada anterior passa a substituída. As leads já respondidas
-- ficam na versão delas; as novas (e as que ainda não responderam a nada) passam a usar esta.
CREATE FUNCTION public.bmg_quest_validar(p_versao uuid, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  pr jsonb;
BEGIN
  SELECT * INTO v FROM public.bmg_quest_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do questionário não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_quest_exigir_org(v.organization_id, 'bmg.metodo.validar', 'validar o questionário das leads (Direção)');
  IF v.estado <> 'rascunho' THEN RAISE EXCEPTION 'BMG102: Esta versão já foi validada.' USING ERRCODE = '23514'; END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;
  pr := public.bmg_quest_validacao(v.id);
  IF jsonb_array_length(pr) > 0 THEN
    RAISE EXCEPTION 'BMG103: Não dá para validar: %',
      (SELECT string_agg(x ->> 'texto', ' · ') FROM (SELECT x FROM jsonb_array_elements(pr) x LIMIT 5) t)
      || CASE WHEN jsonb_array_length(pr) > 5 THEN ' (e mais ' || (jsonb_array_length(pr) - 5) || ')' ELSE '' END
      USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_quest_versoes SET estado = 'substituida', substituida_em = now(), updated_by = auth.uid()
   WHERE organization_id = v.organization_id AND estado = 'validada';
  UPDATE public.bmg_quest_versoes
     SET estado = 'validada', validado_em = now(), validado_por = auth.uid(),
         validado_por_nome = coalesce(public.bmg_nome_utilizador(), 'Direção'),
         nota = coalesce(nullif(btrim(p_nota), ''), nota), updated_by = auth.uid()
   WHERE id = v.id;
  RETURN public.bmg_quest_versao_json(v.id);
END;
$function$;

CREATE FUNCTION public.bmg_quest_apagar_rascunho(p_versao uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
BEGIN
  v := public.bmg_quest_rascunho(p_versao, 'apagar uma versão do questionário das leads');
  DELETE FROM public.bmg_quest_versoes WHERE id = v.id;
END;
$function$;

-- ==============================================================================
-- 8. RPC das leads (responder)
-- ==============================================================================
-- O questionário da lead com as respostas, a visibilidade e o que conta para cada gate. As respostas de custo só vão a quem
-- tem bmg.custos.ver ou bmg.metodo.ver (às outras chegam com «oculta»: true).
CREATE FUNCTION public.bmg_quest_ler_lead(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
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

-- Responder a UMA pergunta (autosave). p_linha: secção «linhas» = a chave da linha (p.ex. 'elevadores'); «repetivel» = o id da
-- linha da lead (bmg_quest_linha_adicionar); simples = NULL. p_valor nulo ou "" apaga a resposta.
-- Devolve {pergunta_id, linha, valor (normalizado), estados{icp, sql, diagnostico, ficha{itens, pct, em_falta}}}.
CREATE FUNCTION public.bmg_quest_responder(p_id uuid, p_pergunta uuid, p_valor jsonb, p_linha text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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

-- Nova linha numa secção repetível (zona, tarefa, fotografia…). Devolve {id, ordem}.
CREATE FUNCTION public.bmg_quest_linha_adicionar(p_id uuid, p_seccao uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  s public.bmg_quest_seccoes%ROWTYPE;
  v_versao uuid;
  v_id uuid;
  v_ord smallint;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'responder ao questionário da lead');
  v_versao := public.bmg_quest_fixar(o);
  SELECT * INTO s FROM public.bmg_quest_seccoes WHERE id = p_seccao AND versao_id = v_versao AND modo = 'repetivel';
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG105: A secção não é repetível nesta versão do questionário.' USING ERRCODE = '22023'; END IF;
  PERFORM public.bmg_op_exigir_aberta(o, s.questionario = 'levantamento');
  SELECT coalesce(max(ordem), 0) + 1 INTO v_ord FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = s.id;
  INSERT INTO public.bmg_op_linhas (oportunidade_id, organization_id, seccao_id, ordem, por, demo)
  VALUES (o.id, o.organization_id, s.id, v_ord, auth.uid(), o.demo)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'ordem', v_ord, 'estados', public.bmg_quest_estados_json(o.id));
END;
$function$;

-- Remover uma linha repetível (e as respostas dela). Devolve {estados}.
CREATE FUNCTION public.bmg_quest_linha_remover(p_id uuid, p_linha uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_q text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'responder ao questionário da lead');
  SELECT s.questionario INTO v_q FROM public.bmg_op_linhas l JOIN public.bmg_quest_seccoes s ON s.id = l.seccao_id
   WHERE l.id = p_linha AND l.oportunidade_id = o.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Linha não encontrada nesta lead.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_op_exigir_aberta(o, v_q = 'levantamento');
  DELETE FROM public.bmg_op_linhas WHERE id = p_linha;
  RETURN jsonb_build_object('estados', public.bmg_quest_estados_json(o.id));
END;
$function$;

-- ==============================================================================
-- 9. Privilégios das funções
-- ==============================================================================
DO $privs$
DECLARE
  r record;
  k_rpc constant text[] := ARRAY['bmg_quest_ler', 'bmg_quest_criar_rascunho', 'bmg_quest_guardar_seccao', 'bmg_quest_guardar_pergunta',
    'bmg_quest_guardar_linha', 'bmg_quest_apagar', 'bmg_quest_ordenar', 'bmg_quest_validar', 'bmg_quest_apagar_rascunho',
    'bmg_quest_ler_lead', 'bmg_quest_responder', 'bmg_quest_linha_adicionar', 'bmg_quest_linha_remover'];
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_quest\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname = ANY (k_rpc) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 10. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  v uuid;
BEGIN
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_quest\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')) <> 13 THEN
    RAISE EXCEPTION 'V1: esperado 13 RPC bmg_quest_* para authenticated.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_quest_gravar(public.bmg_oportunidades, public.bmg_quest_perguntas, text, uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_quest_ler_lead(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_quest_fixar(public.bmg_oportunidades)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: privilégios de função a mais.';
  END IF;
  -- a versão 1 semeada não tem problemas de validação
  FOR v IN SELECT id FROM public.bmg_quest_versoes WHERE versao = 1 LOOP
    IF jsonb_array_length(public.bmg_quest_validacao(v)) > 0 THEN
      RAISE EXCEPTION 'V3: a versão 1 tem problemas: %', public.bmg_quest_validacao(v);
    END IF;
  END LOOP;
END;
$verificar$;

COMMIT;
