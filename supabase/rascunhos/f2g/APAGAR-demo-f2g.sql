-- ==============================================================================
-- APAGAR-demo-f2g.sql — desfaz DEMO-f2g.sql: repõe as fichas das leads [DEMO] 0007, 0008 e 0014 como estavam a 16/12/2026
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal. Mesmas regras de DEMO-f2g.sql (só [DEMO], nada
-- congelado). Os valores abaixo são a fotografia das 3 fichas antes da F2g (os da DEMO-f2). Com a 20270163600000 aplicada,
-- repor «Nível do edifício» Premium na 0014 repõe também o nível da lead (sincronização).
-- Correr ANTES de REVERTER-f2g.sql, se for para desfazer tudo.
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Auxiliar (só desta sessão): grava a ficha de uma lead [DEMO] como bmg_guardar_levantamento, sem as verificações de
-- permissão/lead aberta (corre como dono). Recusa leads reais e leads com a proposta apresentada (o que está congelado fica).
CREATE FUNCTION pg_temp.f2g_ficha(p_numero text, p_ficha jsonb) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  f jsonb := p_ficha;
  e jsonb; m record; g record; q public.bmg_quest_perguntas%ROWTYPE;
  v_versao uuid; v_sec uuid; v_lin uuid; v_k integer;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE numero = p_numero AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN p_numero || ': não existe (ignorada)'; END IF;
  IF NOT o.demo OR o.nome NOT LIKE '[DEMO]%' THEN RAISE EXCEPTION 'D1: % não é [DEMO].', p_numero; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_propostas p WHERE p.oportunidade_id = o.id AND p.estado = 'apresentada') THEN
    RETURN p_numero || ': proposta apresentada (congelada) — não mexo';
  END IF;
  v_versao := public.bmg_quest_versao_lead(o.id);
  IF NOT EXISTS (SELECT 1 FROM public.bmg_op_questionario WHERE oportunidade_id = o.id AND versao_id = v_versao) THEN
    RETURN p_numero || ': sem respostas (ignorada)';
  END IF;
  -- campos simples
  FOR m IN SELECT * FROM (VALUES
      ('oper', 'utilizadores'), ('oper', 'dias'), ('oper', 'wc'), ('oper', 'cestos'), ('oper', 'contentores'),
      ('oper', 'garagem_m2'), ('oper', 'alcatifa_m2'), ('oper', 'distancia_km'),
      ('conc', 'postos'), ('conc', 'horas_dia'), ('conc', 'dias_semana'), ('conc', 'seguranca_noturna'), ('trans', 'nivel')) AS x(parte, chave) LOOP
    IF NOT (coalesce(f -> m.parte, '{}'::jsonb) ? m.chave) THEN CONTINUE; END IF;
    SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = m.parte || '.' || m.chave;
    IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, '', NULL, f -> m.parte -> m.chave); END IF;
  END LOOP;
  -- zonas e tarefas FM: a lista substitui as linhas
  FOR g IN SELECT * FROM (VALUES ('zonas', ARRAY['zona', 'area_m2', 'cenario', 'vezes_semana']),
                                 ('fm_tarefas', ARRAY['tarefa', 'vezes_ano', 'horas'])) AS x(grupo, campos) LOOP
    IF NOT (f ? g.grupo) THEN CONTINUE; END IF;
    v_sec := public.bmg_quest_seccao_grupo(v_versao, g.grupo);
    DELETE FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = v_sec;
    v_k := 0;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> g.grupo) LOOP
      v_k := v_k + 1;
      INSERT INTO public.bmg_op_linhas (oportunidade_id, organization_id, seccao_id, ordem, por, demo)
      VALUES (o.id, o.organization_id, v_sec, v_k, auth.uid(), true) RETURNING id INTO v_lin;
      FOR m IN SELECT unnest(g.campos) AS chave LOOP
        IF NOT (e ? m.chave) THEN CONTINUE; END IF;
        SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = g.grupo || '.' || m.chave;
        IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, '', v_lin, e -> m.chave); END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  -- sistemas (linhas fixas): a lista substitui as respostas (os «outros sistemas» da lead ficam)
  IF f ? 'sistemas' THEN
    v_sec := public.bmg_quest_seccao_grupo(v_versao, 'sistemas');
    DELETE FROM public.bmg_op_respostas r USING public.bmg_quest_perguntas qq
     WHERE r.oportunidade_id = o.id AND r.pergunta_id = qq.id AND qq.seccao_id = v_sec AND r.linha_id IS NULL;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> 'sistemas') LOOP
      CONTINUE WHEN e -> 'existe' IS NULL OR jsonb_typeof(e -> 'existe') = 'null';
      FOR m IN SELECT unnest(ARRAY['existe', 'unidades', 'executa', 'visitas_ano', 'horas_visita', 'euro_visita']) AS chave LOOP
        IF NOT (e ? m.chave) THEN CONTINUE; END IF;
        SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = 'sistemas.' || m.chave;
        IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, e ->> 'sistema', NULL, e -> m.chave); END IF;
      END LOOP;
    END LOOP;
  END IF;
  UPDATE public.bmg_op_respostas SET demo = true WHERE oportunidade_id = o.id AND NOT demo;
  PERFORM public.bmg_op_hist(o.id, 'levantamento', coalesce(f ->> '_nota', '[DEMO] Ficha de levantamento revista (F2g)'));
  RETURN p_numero || ': ok';
END;
$f$;

DO $apagar$
DECLARE
  v_res jsonb := '[]'::jsonb;
BEGIN
    v_res := v_res || to_jsonb(pg_temp.f2g_ficha('LD-2026-0007', $j${"_nota": "[DEMO] Ficha reposta como estava antes da F2g (APAGAR-demo-f2g)", "oper": {"wc": 18, "dias": 5, "cestos": 140, "garagem_m2": 1600, "alcatifa_m2": 900, "contentores": 12, "distancia_km": 6, "utilizadores": 320}, "trans": {"nivel": "Premium"}, "zonas": [{"zona": "Open space", "area_m2": 2400, "cenario": 2, "vezes_semana": 5}, {"zona": "Salas de reunião", "area_m2": 420, "cenario": 2, "vezes_semana": 5}, {"zona": "Receção e átrio", "area_m2": 260, "cenario": 1, "vezes_semana": 5}, {"zona": "WC e copas", "area_m2": 190, "cenario": 1, "vezes_semana": 5}], "fm_tarefas": [{"horas": 3, "tarefa": "Vistorias ao edifício", "vezes_ano": 24}, {"horas": 2, "tarefa": "Reuniões com o cliente", "vezes_ano": 12}, {"horas": 4, "tarefa": "Relatórios mensais", "vezes_ano": 12}, {"horas": 3, "tarefa": "Gestão de fornecedores", "vezes_ano": 12}, {"horas": 6, "tarefa": "Auditorias de serviço", "vezes_ano": 4}], "sistemas": [{"existe": true, "executa": "bm24", "sistema": "extintores", "unidades": 40, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "ria", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "sadi", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "chillers", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "uta", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "vrv", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "elevadores", "unidades": 4, "euro_visita": 180, "visitas_ano": 12, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "portoes", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "controlo", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "quadros", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "pt", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "gerador", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "ups", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "hidro", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "esgoto", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "legionela", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "gas", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "caldeiras", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}], "conc": {"postos": 2, "horas_dia": 12, "dias_semana": 5, "seguranca_noturna": true}}$j$::jsonb));
    v_res := v_res || to_jsonb(pg_temp.f2g_ficha('LD-2026-0008', $j${"_nota": "[DEMO] Ficha reposta como estava antes da F2g (APAGAR-demo-f2g)", "oper": {"wc": 18, "dias": 5, "cestos": 140, "garagem_m2": 1600, "alcatifa_m2": 0, "contentores": 12, "distancia_km": 6, "utilizadores": 190}, "trans": {"nivel": "Standard"}, "zonas": [{"zona": "Quartos (180)", "area_m2": 3600, "cenario": 2, "vezes_semana": 1}, {"zona": "Zonas comuns e cozinhas", "area_m2": 850, "cenario": 2, "vezes_semana": 7}, {"zona": "Receção e corredores", "area_m2": 1200, "cenario": 1, "vezes_semana": 5}], "fm_tarefas": [{"horas": 3, "tarefa": "Vistorias ao edifício", "vezes_ano": 24}, {"horas": 2, "tarefa": "Reuniões com o cliente", "vezes_ano": 12}, {"horas": 4, "tarefa": "Relatórios mensais", "vezes_ano": 12}, {"horas": 3, "tarefa": "Gestão de fornecedores", "vezes_ano": 12}, {"horas": 6, "tarefa": "Auditorias de serviço", "vezes_ano": 4}], "sistemas": [{"existe": true, "executa": "bm24", "sistema": "extintores", "unidades": 40, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "ria", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "sadi", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "chillers", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "uta", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "vrv", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "elevadores", "unidades": 4, "euro_visita": 180, "visitas_ano": 12, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "portoes", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "controlo", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "quadros", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "pt", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "gerador", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "ups", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "hidro", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "esgoto", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "legionela", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "gas", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "caldeiras", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}], "conc": {"postos": 1, "horas_dia": 24, "dias_semana": 7, "seguranca_noturna": false}}$j$::jsonb));
    v_res := v_res || to_jsonb(pg_temp.f2g_ficha('LD-2026-0014', $j${"_nota": "[DEMO] Ficha reposta como estava antes da F2g (APAGAR-demo-f2g)", "oper": {"wc": 18, "dias": 5, "cestos": 140, "garagem_m2": 1600, "alcatifa_m2": 900, "contentores": 12, "distancia_km": 6, "utilizadores": 320}, "trans": {"nivel": "Premium"}, "zonas": [{"zona": "Escritórios", "area_m2": 900, "cenario": 2, "vezes_semana": 5}, {"zona": "Balneários e WC", "area_m2": 180, "cenario": 1, "vezes_semana": 5}, {"zona": "Cais e armazém (pó)", "area_m2": 4200, "cenario": 1, "vezes_semana": 2}], "fm_tarefas": [{"horas": 3, "tarefa": "Vistorias ao edifício", "vezes_ano": 24}, {"horas": 2, "tarefa": "Reuniões com o cliente", "vezes_ano": 12}, {"horas": 4, "tarefa": "Relatórios mensais", "vezes_ano": 12}, {"horas": 3, "tarefa": "Gestão de fornecedores", "vezes_ano": 12}, {"horas": 6, "tarefa": "Auditorias de serviço", "vezes_ano": 4}], "sistemas": [{"existe": true, "executa": "bm24", "sistema": "extintores", "unidades": 40, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "ria", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "sadi", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "chillers", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "uta", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "vrv", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "elevadores", "unidades": 4, "euro_visita": 180, "visitas_ano": 12, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "portoes", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "controlo", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "quadros", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "pt", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "gerador", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "ups", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "bm24", "sistema": "hidro", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "esgoto", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": true, "executa": "subcontrato", "sistema": "legionela", "unidades": 1, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "gas", "unidades": 2, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}, {"existe": false, "executa": "bm24", "sistema": "caldeiras", "unidades": 3, "euro_visita": 180, "visitas_ano": 4, "horas_visita": 2}]}$j$::jsonb));
  RAISE NOTICE 'APAGAR-demo-f2g: %', v_res;
END;
$apagar$;

COMMIT;
