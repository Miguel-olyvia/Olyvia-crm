-- ==============================================================================
-- DEMO-f2g.sql — dados [DEMO] realistas no orçamento das leads de edifícios (F2g, decisão A)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal. NÃO é migração.
-- Depende de 20270163600000/610000 (o nível da ficha sincroniza com o da lead).
-- Só toca em leads demo = true com «[DEMO]» no nome e SEM proposta apresentada: o que está congelado (orçamento, conteúdo do
-- portal, contratos) fica como está. Hoje (16/12/2026) isso são as 3 leads com o orçamento ao vivo e dados da DEMO-f2:
--   LD-2026-0007 Embaixada Lapa (Diagnóstico) · LD-2026-0008 Residência Arroios (Orçamento) · LD-2026-0014 Stand Prior Velho
--   (Reativável). As 0001–0006 têm dados dos testers (ficam) e as 0003, 0009–0013 têm proposta apresentada (congeladas).
-- Idempotente: pode correr outra vez (ex.: depois de um reset DEMO-f2 → f2b → f2d → f2e); reescreve a ficha das 3 leads.
-- Escreve como o dono (pg_temp.f2g_ficha usa bmg_quest_gravar), com o administrador de sistema mais antigo como autor.
-- Mantém os gates: margens, pacote escolhido e autorizações não mudam; os pacotes que estavam verdes continuam verdes.
-- Desfazer: APAGAR-demo-f2g.sql (repõe as fichas de 16/12/2026).
-- Valores: f2g-orcamento-controlo.md (vault) — áreas, frequências e sistemas de um edifício real dessa dimensão em Lisboa.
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

DO $demo$
DECLARE
  v_bmgest uuid;
  v_actor uuid;
  v_res jsonb := '[]'::jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_bmg_op_respostas_40_nivel_lead') THEN
    RAISE EXCEPTION 'D0: falta a migração 20270163600000 (nível único).';
  END IF;
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_organizations o JOIN public.org_perfil p ON p.organization_id = o.id
   WHERE o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL AND p.tipo_negocio = 'gestao_fm';
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles ro ON ro.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND ro.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);

    v_res := v_res || to_jsonb(pg_temp.f2g_ficha('LD-2026-0007', $j${"_nota": "[DEMO] Ficha revista com valores realistas (F2g): 1 160 m² de chancelaria, 1 posto de receção em horário de expediente", "oper": {"utilizadores": 70, "dias": 5, "wc": 8, "cestos": 45, "contentores": 4, "garagem_m2": 0, "alcatifa_m2": 280, "distancia_km": 4}, "conc": {"postos": 1, "horas_dia": 9, "dias_semana": 5, "seguranca_noturna": false}, "trans": {"nivel": "Premium"}, "zonas": [{"zona": "Gabinetes e salas de trabalho", "area_m2": 620, "cenario": 2, "vezes_semana": 5}, {"zona": "Salas de reunião e receção protocolar", "area_m2": 140, "cenario": 2, "vezes_semana": 5}, {"zona": "Átrio, escadas e corredores", "area_m2": 220, "cenario": 1, "vezes_semana": 5}, {"zona": "WC e copa", "area_m2": 60, "cenario": 2, "vezes_semana": 5}, {"zona": "Arquivo e arrecadações", "area_m2": 120, "cenario": 1, "vezes_semana": 1}], "fm_tarefas": [{"tarefa": "Vistorias ao edifício", "vezes_ano": 12, "horas": 2}, {"tarefa": "Reuniões com o cliente", "vezes_ano": 4, "horas": 2}, {"tarefa": "Relatórios mensais", "vezes_ano": 12, "horas": 2}, {"tarefa": "Gestão de fornecedores", "vezes_ano": 12, "horas": 1}, {"tarefa": "Auditorias de serviço", "vezes_ano": 2, "horas": 4}], "sistemas": [{"sistema": "extintores", "existe": true, "unidades": 24, "executa": "subcontrato", "visitas_ano": 1, "euro_visita": 4.5, "horas_visita": null}, {"sistema": "ria", "existe": true, "unidades": 6, "executa": "subcontrato", "visitas_ano": 1, "euro_visita": 12, "horas_visita": null}, {"sistema": "sadi", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 220, "horas_visita": null}, {"sistema": "chillers", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 380, "horas_visita": null}, {"sistema": "uta", "existe": true, "unidades": 2, "executa": "bm24", "visitas_ano": 4, "horas_visita": 1.5, "euro_visita": null}, {"sistema": "vrv", "existe": true, "unidades": 12, "executa": "bm24", "visitas_ano": 2, "horas_visita": 0.5, "euro_visita": null}, {"sistema": "elevadores", "existe": true, "unidades": 2, "executa": "subcontrato", "visitas_ano": 12, "euro_visita": 95, "horas_visita": null}, {"sistema": "portoes", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 2, "horas_visita": 1, "euro_visita": null}, {"sistema": "controlo", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 2, "horas_visita": 1.5, "euro_visita": null}, {"sistema": "quadros", "existe": true, "unidades": 5, "executa": "bm24", "visitas_ano": 1, "horas_visita": 1, "euro_visita": null}, {"sistema": "pt", "existe": false}, {"sistema": "gerador", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 190, "horas_visita": null}, {"sistema": "ups", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 1, "euro_visita": 240, "horas_visita": null}, {"sistema": "hidro", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 4, "horas_visita": 1, "euro_visita": null}, {"sistema": "esgoto", "existe": false}, {"sistema": "legionela", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 4, "euro_visita": 110, "horas_visita": null}, {"sistema": "gas", "existe": false}, {"sistema": "caldeiras", "existe": false}]}$j$::jsonb));
    v_res := v_res || to_jsonb(pg_temp.f2g_ficha('LD-2026-0008', $j${"_nota": "[DEMO] Ficha revista com valores realistas (F2g): 180 quartos com limpeza semanal, receção 12 h/dia todos os dias", "oper": {"utilizadores": 190, "dias": 7, "wc": 10, "cestos": 60, "contentores": 10, "garagem_m2": 0, "alcatifa_m2": 0, "distancia_km": 6}, "conc": {"postos": 1, "horas_dia": 12, "dias_semana": 7, "seguranca_noturna": false}, "trans": {"nivel": "Standard"}, "zonas": [{"zona": "Quartos (180) · limpeza semanal", "area_m2": 2520, "cenario": 2, "vezes_semana": 1}, {"zona": "Cozinhas e salas comuns", "area_m2": 650, "cenario": 2, "vezes_semana": 7}, {"zona": "Receção e corredores", "area_m2": 900, "cenario": 1, "vezes_semana": 5}, {"zona": "WC comuns e lavandaria", "area_m2": 120, "cenario": 2, "vezes_semana": 7}], "fm_tarefas": [{"tarefa": "Vistorias ao edifício", "vezes_ano": 12, "horas": 3}, {"tarefa": "Reuniões com o cliente", "vezes_ano": 12, "horas": 1.5}, {"tarefa": "Relatórios mensais", "vezes_ano": 12, "horas": 3}, {"tarefa": "Gestão de fornecedores", "vezes_ano": 12, "horas": 2}, {"tarefa": "Auditorias de serviço", "vezes_ano": 4, "horas": 4}], "sistemas": [{"sistema": "extintores", "existe": true, "unidades": 36, "executa": "subcontrato", "visitas_ano": 1, "euro_visita": 4.5, "horas_visita": null}, {"sistema": "ria", "existe": true, "unidades": 8, "executa": "subcontrato", "visitas_ano": 1, "euro_visita": 12, "horas_visita": null}, {"sistema": "sadi", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 260, "horas_visita": null}, {"sistema": "chillers", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 380, "horas_visita": null}, {"sistema": "uta", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 4, "horas_visita": 1.5, "euro_visita": null}, {"sistema": "vrv", "existe": true, "unidades": 6, "executa": "bm24", "visitas_ano": 2, "horas_visita": 0.5, "euro_visita": null}, {"sistema": "elevadores", "existe": true, "unidades": 3, "executa": "subcontrato", "visitas_ano": 12, "euro_visita": 95, "horas_visita": null}, {"sistema": "portoes", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 2, "horas_visita": 1, "euro_visita": null}, {"sistema": "controlo", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 2, "horas_visita": 1.5, "euro_visita": null}, {"sistema": "quadros", "existe": true, "unidades": 8, "executa": "bm24", "visitas_ano": 1, "horas_visita": 1, "euro_visita": null}, {"sistema": "pt", "existe": false}, {"sistema": "gerador", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 190, "horas_visita": null}, {"sistema": "ups", "existe": false}, {"sistema": "hidro", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 4, "horas_visita": 1, "euro_visita": null}, {"sistema": "esgoto", "existe": false}, {"sistema": "legionela", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 4, "euro_visita": 110, "horas_visita": null}, {"sistema": "gas", "existe": false}, {"sistema": "caldeiras", "existe": false}]}$j$::jsonb));
    v_res := v_res || to_jsonb(pg_temp.f2g_ficha('LD-2026-0014', $j${"_nota": "[DEMO] Ficha revista com valores realistas (F2g): stand de 2 410 m², nível Standard", "oper": {"utilizadores": 35, "dias": 6, "wc": 6, "cestos": 25, "contentores": 4, "garagem_m2": 0, "alcatifa_m2": 0, "distancia_km": 9}, "trans": {"nivel": "Standard"}, "zonas": [{"zona": "Showroom", "area_m2": 600, "cenario": 1, "vezes_semana": 5}, {"zona": "Escritórios", "area_m2": 250, "cenario": 2, "vezes_semana": 5}, {"zona": "Balneários e WC", "area_m2": 60, "cenario": 2, "vezes_semana": 5}, {"zona": "Oficina e armazém (pó)", "area_m2": 1500, "cenario": 1, "vezes_semana": 1}], "fm_tarefas": [{"tarefa": "Vistorias ao edifício", "vezes_ano": 12, "horas": 2}, {"tarefa": "Reuniões com o cliente", "vezes_ano": 4, "horas": 2}, {"tarefa": "Relatórios mensais", "vezes_ano": 12, "horas": 2}, {"tarefa": "Gestão de fornecedores", "vezes_ano": 12, "horas": 1}, {"tarefa": "Auditorias de serviço", "vezes_ano": 2, "horas": 4}], "sistemas": [{"sistema": "extintores", "existe": true, "unidades": 18, "executa": "subcontrato", "visitas_ano": 1, "euro_visita": 4.5, "horas_visita": null}, {"sistema": "ria", "existe": true, "unidades": 4, "executa": "subcontrato", "visitas_ano": 1, "euro_visita": 12, "horas_visita": null}, {"sistema": "sadi", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 180, "horas_visita": null}, {"sistema": "chillers", "existe": false}, {"sistema": "uta", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 4, "horas_visita": 1.5, "euro_visita": null}, {"sistema": "vrv", "existe": true, "unidades": 6, "executa": "bm24", "visitas_ano": 2, "horas_visita": 0.5, "euro_visita": null}, {"sistema": "elevadores", "existe": false}, {"sistema": "portoes", "existe": true, "unidades": 2, "executa": "bm24", "visitas_ano": 4, "horas_visita": 1, "euro_visita": null}, {"sistema": "controlo", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 2, "horas_visita": 1, "euro_visita": null}, {"sistema": "quadros", "existe": true, "unidades": 4, "executa": "bm24", "visitas_ano": 1, "horas_visita": 1, "euro_visita": null}, {"sistema": "pt", "existe": false}, {"sistema": "gerador", "existe": false}, {"sistema": "ups", "existe": false}, {"sistema": "hidro", "existe": true, "unidades": 1, "executa": "bm24", "visitas_ano": 4, "horas_visita": 1, "euro_visita": null}, {"sistema": "esgoto", "existe": false}, {"sistema": "legionela", "existe": true, "unidades": 1, "executa": "subcontrato", "visitas_ano": 2, "euro_visita": 110, "horas_visita": null}, {"sistema": "gas", "existe": false}, {"sistema": "caldeiras", "existe": false}]}$j$::jsonb));

  PERFORM set_config('request.jwt.claims', '', true);
  RAISE NOTICE 'DEMO-f2g: %', v_res;
END;
$demo$;

SELECT o.numero, o.nivel, o.etapa, o.pacote_escolhido,
       (SELECT string_agg((p ->> 'nivel') || ' ' || (p ->> 'preco_mensal') || ' ' || (p ->> 'cor'), ' · ')
          FROM jsonb_array_elements(public.bmg_op_calcular(o.id) -> 'pacotes') p) AS pacotes
  FROM public.bmg_oportunidades o WHERE o.numero IN ('LD-2026-0007', 'LD-2026-0008', 'LD-2026-0014') ORDER BY o.numero;

COMMIT;
