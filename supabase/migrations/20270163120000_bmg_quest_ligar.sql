-- ==============================================================================
-- 20270163120000 — BMG-Services, Fase 2b (3/3): as leads passam a ler as perguntas da configuração (sem perda)
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Depende de 20270163100000/110000. Desenho: vault/olyvia-edificios/f2b-perguntas-configuraveis.md.
--
-- Numa só transação:
--  1. Fotografa, com as funções ANTIGAS, para todas as leads: «o que falta» (bmg_op_ficha_itens), ICP/SQL
--     (bmg_op_checklist_estado), os gates para cada etapa 0–10 (bmg_op_bloqueios), o orçamento (bmg_op_calcular) e o cartão
--     (bmg_op_card_json).
--  2. Prende cada lead à versão 1 e converte as respostas: bmg_op_checklist → ICP/SQL; bmg_levantamentos (campos) e
--     bmg_lev_zonas/_fm_tarefas/_sistemas/_fotos → respostas e linhas (os ids das linhas mantêm-se); diag_* → diagnóstico.
--  3. CREATE OR REPLACE de 9 funções da F2 (definição viva verificada por md5 do prosrc antes de substituir; corpo de base =
--     pg_get_functiondef de 16/12/2026, igual ao ficheiro 20270163010000):
--       bmg_op_checklist_estado, bmg_op_ficha_itens  → passam a ser o motor configurável (bmg_quest_estado / bmg_quest_ficha);
--       bmg_op_calcular, bmg_fechar_lead             → leem as variáveis (bmg_quest_var / bmg_quest_linhas_lead);
--       bmg_op_bloqueios                             → textos do ICP/SQL/diagnóstico a partir das perguntas da versão;
--       bmg_responder_checklist, bmg_guardar_levantamento, bmg_guardar_lead (diag_*) → mesmas assinaturas, mesmos retornos,
--                                                       agora gravam em bmg_op_respostas (o ecrã atual continua a funcionar);
--       bmg_ler_lead                                 → mesmo formato, lido das respostas.
--     Assinaturas, retornos e privilégios iguais (CREATE OR REPLACE mantém o proacl).
--  4. Volta a calcular tudo com as funções NOVAS e aborta se UMA lead der um resultado diferente.
-- As tabelas antigas (bmg_op_checklist, bmg_levantamentos, bmg_lev_zonas/_fm_tarefas/_sistemas/_fotos, bmg_checklist_def,
-- bmg_lev_sistema_def) e as colunas diag_* FICAM (só leitura histórica; deixam de ser escritas). Nada é apagado.
-- Reversão: supabase/rascunhos/f2b/REVERTER-f2b.sql (repõe as 9 funções e devolve as respostas às tabelas antigas).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  r record;
BEGIN
  IF to_regprocedure('public.bmg_quest_ficha(uuid)') IS NULL OR to_regprocedure('public.bmg_quest_responder(uuid, uuid, jsonb, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam 20270163100000/110000.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_respostas) OR EXISTS (SELECT 1 FROM public.bmg_op_questionario)
     OR EXISTS (SELECT 1 FROM public.bmg_op_linhas) THEN
    RAISE EXCEPTION 'G2: já há respostas no modelo novo (esta migração só corre uma vez).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades o WHERE public.bmg_quest_em_vigor(o.organization_id) IS NULL) THEN
    RAISE EXCEPTION 'G3: há leads numa empresa sem questionário validado.';
  END IF;
  -- a definição viva tem de ser a que serviu de base (diff contra pg_get_functiondef de 16/12/2026)
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_fechar_lead(uuid, text, jsonb)',          'c619fe2c5a65a4ae6e15a573fb02acdb'),
      ('public.bmg_guardar_lead(jsonb)',                      '4c5460df6104ebd174458dbf72093072'),
      ('public.bmg_guardar_levantamento(uuid, jsonb)',        'ab59c34a1f87a817847e0cb86dd5b314'),
      ('public.bmg_ler_lead(uuid)',                           '9487058337510d792b807d19e6f1c120'),
      ('public.bmg_op_bloqueios(uuid, integer)',              '9ff78ca460f497a504183e3ebc291375'),
      ('public.bmg_op_calcular(uuid, uuid)',                  '74dd2dbdeef924c8bb0dbeb6bd460a1b'),
      ('public.bmg_op_checklist_estado(uuid, text)',          '1fed9cadc2ae87996648d65fa85af86f'),
      ('public.bmg_op_ficha_itens(uuid)',                     '1884d0bb4acb681b63bcccc2203b4aa4'),
      ('public.bmg_responder_checklist(uuid, text, jsonb)',   '330e6216af4b03194811d60640c2c363')) AS x(f, md5) LOOP
    IF to_regprocedure(r.f) IS NULL OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(r.f)) <> r.md5 THEN
      RAISE EXCEPTION 'G4: % mudou desde 16/12 (ou não existe): refazer o diff antes de substituir.', r.f;
    END IF;
  END LOOP;
END;
$guardas$;

-- ==============================================================================
-- 1. Fotografia ANTES (funções antigas)
-- ==============================================================================
CREATE TEMP TABLE t_f2b_antes (oportunidade_id uuid PRIMARY KEY, r jsonb) ON COMMIT DROP;
CREATE TEMP TABLE t_f2b_depois (oportunidade_id uuid PRIMARY KEY, r jsonb) ON COMMIT DROP;
INSERT INTO t_f2b_antes
SELECT o.id, jsonb_build_object(
  'ficha', public.bmg_op_ficha_itens(o.id),
  'icp', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql', public.bmg_op_checklist_estado(o.id, 'sql'),
  'bloqueios', (SELECT jsonb_agg(public.bmg_op_bloqueios(o.id, k) ORDER BY k) FROM generate_series(0, 10) k),
  'calculo', public.bmg_op_calcular(o.id),
  'cartao', public.bmg_op_card_json(o.id))
  FROM public.bmg_oportunidades o;

-- ==============================================================================
-- 2. Converter as respostas (versão 1 de cada empresa)
-- ==============================================================================
INSERT INTO public.bmg_op_questionario (oportunidade_id, organization_id, versao_id, fixada_em, demo)
SELECT o.id, o.organization_id, v.id, o.created_at, o.demo
  FROM public.bmg_oportunidades o JOIN public.bmg_quest_versoes v ON v.organization_id = o.organization_id AND v.versao = 1;

-- ICP e SQL
INSERT INTO public.bmg_op_respostas (oportunidade_id, organization_id, versao_id, pergunta_id, valor, so_custos, respondida_em, por, demo)
SELECT c.oportunidade_id, c.organization_id, fq.versao_id, q.id, to_jsonb(c.resposta = 'sim'), q.so_custos, c.respondida_em, c.por, c.demo
  FROM public.bmg_op_checklist c
  JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = c.oportunidade_id
  JOIN public.bmg_quest_seccoes s ON s.versao_id = fq.versao_id AND s.questionario = c.tipo
  JOIN public.bmg_quest_perguntas q ON q.seccao_id = s.id AND q.chave = c.chave;

-- campos da ficha (bmg_levantamentos)
INSERT INTO public.bmg_op_respostas (oportunidade_id, organization_id, versao_id, pergunta_id, valor, so_custos, respondida_em, por, demo)
SELECT l.oportunidade_id, l.organization_id, fq.versao_id, q.id, x.valor, q.so_custos, l.updated_at, l.updated_by, l.demo
  FROM public.bmg_levantamentos l
  JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = l.oportunidade_id
  CROSS JOIN LATERAL (VALUES
    ('oper.utilizadores', to_jsonb(l.utilizadores)), ('oper.dias', to_jsonb(l.dias_operacao)), ('oper.wc', to_jsonb(l.wc)),
    ('oper.cestos', to_jsonb(l.cestos)), ('oper.contentores', to_jsonb(l.contentores)), ('oper.garagem_m2', to_jsonb(l.garagem_m2)),
    ('oper.alcatifa_m2', to_jsonb(l.alcatifa_m2)), ('oper.distancia_km', to_jsonb(l.distancia_km)),
    ('fm_reporting', to_jsonb(l.fm_reporting)),
    ('conc.postos', to_jsonb(l.conc_postos)), ('conc.horas_dia', to_jsonb(l.conc_horas_dia)),
    ('conc.dias_semana', to_jsonb(l.conc_dias_semana)), ('conc.seguranca_noturna', to_jsonb(l.conc_seguranca_noturna)),
    ('trans.nivel', to_jsonb(l.nivel)), ('trans.janelas', to_jsonb(l.janelas)), ('trans.fronteira', to_jsonb(l.fronteira))) AS x(variavel, valor)
  JOIN public.bmg_quest_perguntas q ON q.versao_id = fq.versao_id AND q.variavel = x.variavel
 WHERE x.valor IS NOT NULL;

-- diagnóstico (colunas diag_* da lead)
INSERT INTO public.bmg_op_respostas (oportunidade_id, organization_id, versao_id, pergunta_id, valor, so_custos, respondida_em, por, demo)
SELECT o.id, o.organization_id, fq.versao_id, q.id, x.valor, q.so_custos, o.updated_at, o.updated_by, o.demo
  FROM public.bmg_oportunidades o
  JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = o.id
  CROSS JOIN LATERAL (VALUES ('diag.problemas', to_jsonb(o.diag_problemas)), ('diag.solucao', to_jsonb(o.diag_solucao)),
                             ('diag.resultado', to_jsonb(o.diag_resultado))) AS x(variavel, valor)
  JOIN public.bmg_quest_perguntas q ON q.versao_id = fq.versao_id AND q.variavel = x.variavel
 WHERE x.valor IS NOT NULL;

-- linhas repetíveis (os ids das linhas antigas mantêm-se) e as respostas delas
INSERT INTO public.bmg_op_linhas (id, oportunidade_id, organization_id, seccao_id, ordem, demo)
SELECT z.id, z.oportunidade_id, z.organization_id, public.bmg_quest_seccao_grupo(fq.versao_id, 'zonas'), z.ordem, z.demo
  FROM public.bmg_lev_zonas z JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = z.oportunidade_id
UNION ALL
SELECT t.id, t.oportunidade_id, t.organization_id, public.bmg_quest_seccao_grupo(fq.versao_id, 'fm_tarefas'), t.ordem, t.demo
  FROM public.bmg_lev_fm_tarefas t JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = t.oportunidade_id
UNION ALL
SELECT f.id, f.oportunidade_id, f.organization_id, public.bmg_quest_seccao_grupo(fq.versao_id, 'fotos'), f.ordem, f.demo
  FROM public.bmg_lev_fotos f JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = f.oportunidade_id;

INSERT INTO public.bmg_op_respostas (oportunidade_id, organization_id, versao_id, pergunta_id, linha_id, valor, so_custos, respondida_em, por, demo)
SELECT ln.oportunidade_id, ln.organization_id, fq.versao_id, q.id, ln.id, x.valor, q.so_custos,
       coalesce(lv.updated_at, now()), lv.updated_by, ln.demo
  FROM public.bmg_op_linhas ln
  JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = ln.oportunidade_id
  LEFT JOIN public.bmg_levantamentos lv ON lv.oportunidade_id = ln.oportunidade_id
  LEFT JOIN public.bmg_lev_zonas z ON z.id = ln.id
  LEFT JOIN public.bmg_lev_fm_tarefas t ON t.id = ln.id
  LEFT JOIN public.bmg_lev_fotos f ON f.id = ln.id
  CROSS JOIN LATERAL (VALUES
    ('zonas.zona', to_jsonb(z.zona)), ('zonas.area_m2', to_jsonb(z.area_m2)), ('zonas.cenario', to_jsonb(z.cenario::integer)),
    ('zonas.vezes_semana', to_jsonb(z.vezes_semana)),
    ('fm_tarefas.tarefa', to_jsonb(t.tarefa)), ('fm_tarefas.vezes_ano', to_jsonb(t.vezes_ano)), ('fm_tarefas.horas', to_jsonb(t.horas)),
    ('fotos.foto', CASE WHEN f.id IS NOT NULL THEN jsonb_build_object('caminho', f.caminho, 'legenda', f.legenda) END)) AS x(variavel, valor)
  JOIN public.bmg_quest_perguntas q ON q.versao_id = fq.versao_id AND q.variavel = x.variavel AND q.seccao_id = ln.seccao_id
 WHERE x.valor IS NOT NULL;

-- sistemas (linhas fixas: a chave do sistema)
INSERT INTO public.bmg_op_respostas (oportunidade_id, organization_id, versao_id, pergunta_id, linha_chave, valor, so_custos, respondida_em, por, demo)
SELECT s.oportunidade_id, s.organization_id, fq.versao_id, q.id, s.sistema, x.valor, q.so_custos,
       coalesce(lv.updated_at, now()), lv.updated_by, s.demo
  FROM public.bmg_lev_sistemas s
  JOIN public.bmg_op_questionario fq ON fq.oportunidade_id = s.oportunidade_id
  LEFT JOIN public.bmg_levantamentos lv ON lv.oportunidade_id = s.oportunidade_id
  CROSS JOIN LATERAL (VALUES
    ('sistemas.existe', to_jsonb(s.existe = 'sim')), ('sistemas.unidades', to_jsonb(s.unidades)), ('sistemas.executa', to_jsonb(s.executa)),
    ('sistemas.visitas_ano', to_jsonb(s.visitas_ano)), ('sistemas.horas_visita', to_jsonb(s.horas_visita)),
    ('sistemas.euro_visita', to_jsonb(s.euro_visita))) AS x(variavel, valor)
  JOIN public.bmg_quest_perguntas q ON q.versao_id = fq.versao_id AND q.variavel = x.variavel
 WHERE x.valor IS NOT NULL;

-- contagens: tudo o que existia passou
DO $contar$
DECLARE
  v_esp bigint;
  v_got bigint;
BEGIN
  IF (SELECT count(*) FROM public.bmg_op_questionario) <> (SELECT count(*) FROM public.bmg_oportunidades) THEN
    RAISE EXCEPTION 'M1: há leads sem versão do questionário.';
  END IF;
  SELECT (SELECT count(*) FROM public.bmg_op_checklist)
       + (SELECT coalesce(sum(num_nonnulls(utilizadores, dias_operacao, wc, cestos, contentores, garagem_m2, alcatifa_m2, distancia_km,
                                           fm_reporting, conc_postos, conc_horas_dia, conc_dias_semana, conc_seguranca_noturna, nivel,
                                           janelas, fronteira)), 0) FROM public.bmg_levantamentos)
       + (SELECT coalesce(sum(num_nonnulls(diag_problemas, diag_solucao, diag_resultado)), 0) FROM public.bmg_oportunidades)
       + (SELECT coalesce(sum(num_nonnulls(zona, area_m2, cenario, vezes_semana)), 0) FROM public.bmg_lev_zonas)
       + (SELECT coalesce(sum(num_nonnulls(tarefa, vezes_ano, horas)), 0) FROM public.bmg_lev_fm_tarefas)
       + (SELECT count(*) FROM public.bmg_lev_fotos)
       + (SELECT coalesce(sum(num_nonnulls(existe, unidades, executa, visitas_ano, horas_visita, euro_visita)), 0) FROM public.bmg_lev_sistemas)
    INTO v_esp;
  SELECT count(*) INTO v_got FROM public.bmg_op_respostas;
  IF v_got <> v_esp THEN RAISE EXCEPTION 'M2: % respostas convertidas, esperadas %.', v_got, v_esp; END IF;
  IF (SELECT count(*) FROM public.bmg_op_linhas)
     <> (SELECT count(*) FROM public.bmg_lev_zonas) + (SELECT count(*) FROM public.bmg_lev_fm_tarefas) + (SELECT count(*) FROM public.bmg_lev_fotos)
     OR EXISTS (SELECT 1 FROM public.bmg_op_linhas WHERE seccao_id IS NULL) THEN
    RAISE EXCEPTION 'M3: linhas repetíveis mal convertidas.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_respostas r JOIN public.bmg_quest_perguntas q ON q.id = r.pergunta_id
              WHERE r.so_custos <> q.so_custos OR r.demo IS DISTINCT FROM (SELECT o.demo FROM public.bmg_oportunidades o WHERE o.id = r.oportunidade_id)) THEN
    RAISE EXCEPTION 'M4: so_custos/demo mal copiados.';
  END IF;
END;
$contar$;

-- ==============================================================================
-- 3. As 9 funções passam a ler a configuração
-- ==============================================================================
-- 'ok' (todas «sim»), 'falha' (alguma «não») ou 'por' — agora pelas perguntas da versão da lead que contam para o gate.
CREATE OR REPLACE FUNCTION public.bmg_op_checklist_estado(p_op uuid, p_tipo text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bmg_quest_estado(p_op, p_tipo)
$function$;

-- Itens da ficha de levantamento e % completa: {itens:[{item, ok, separador}], pct, em_falta:[item]} — pela configuração.
CREATE OR REPLACE FUNCTION public.bmg_op_ficha_itens(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bmg_quest_ficha(p_op)
$function$;

-- Método BMG: o cálculo do protótipo (calcular + contratosPrevistos). FONTE DE VERDADE do orçamento.
-- F2b: as entradas vêm das variáveis do questionário (trans.nivel, zonas.*, sistemas.*, fm_tarefas.*, conc.*); fórmulas iguais.
CREATE OR REPLACE FUNCTION public.bmg_op_calcular(p_op uuid, p_versao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  vv public.bmg_metodo_versoes%ROWTYPE;
  c jsonb;
  v_versao uuid;
  v_nivel text;
  v_up numeric;
  h_sem numeric; limp_p numeric;
  mp numeric := 0; ms numeric := 0; hv numeric := 0;
  hfm numeric; fm_p numeric;
  hc numeric; conc_p numeric; conc_s numeric := 0;
  sp jsonb; ss_s jsonb;      -- custo próprio e subcontratos por serviço
  ints text[];
  v_ajuste jsonb;
  d public.bmg_pacote_def%ROWTYPE;
  n text;
  ss text[];
  v_p numeric; v_s numeric; v_m numeric; v_base numeric; v_desc numeric; v_preco numeric; v_ef numeric; v_cor text;
  v_aut public.bmg_op_autorizacoes%ROWTYPE;
  v_autorizado boolean; v_verde boolean;
  pacotes jsonb := '[]'::jsonb;
  v_esc jsonb;
  v_tot numeric; v_soma numeric; v_val numeric;
  previstos jsonb := '[]'::jsonb;
  e text;
  r record;
  k_sla constant jsonb := '{"S1": [8, 48], "S2": [4, 48], "S3": [24, 72], "S4": [2, 24]}'::jsonb;
  k_nome constant jsonb := '{"S1": "Facility Management", "S2": "Manutenção", "S3": "Limpeza", "S4": "Concierge"}'::jsonb;
  servicos_out jsonb := '[]'::jsonb;
  v_org_s uuid;
  v_postos numeric; v_horas_dia numeric; v_dias_sem numeric;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  IF NOT FOUND THEN RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_lead'); END IF;
  IF o.visita_em IS NULL OR o.visita_em > public.bmg_hoje() THEN
    RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_visita', 'visita_em', o.visita_em);
  END IF;
  v_versao := coalesce(p_versao, public.bmg_metodo_em_vigor(o.organization_id));
  IF v_versao IS NULL THEN RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_metodo'); END IF;
  SELECT * INTO vv FROM public.bmg_metodo_versoes WHERE id = v_versao AND organization_id = o.organization_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_metodo'); END IF;
  c := public.bmg_metodo_valores(v_versao);
  IF (SELECT count(*) FROM public.bmg_metodo_param_def x WHERE NOT (c ? x.chave)) > 0 THEN
    RETURN jsonb_build_object('disponivel', false, 'motivo', 'metodo_incompleto',
                              'metodo', jsonb_build_object('versao_id', vv.id, 'versao', vv.versao, 'estado', vv.estado));
  END IF;

  v_nivel := coalesce(public.bmg_quest_var(p_op, 'trans.nivel') #>> '{}', o.nivel);
  v_up := CASE v_nivel WHEN 'Luxury' THEN (c ->> 'upLuxury')::numeric / 100 WHEN 'Premium' THEN (c ->> 'upPremium')::numeric / 100 ELSE 0 END;

  -- S3 Limpeza: Σ área ÷ rácio do cenário × vezes por semana
  SELECT coalesce(sum(coalesce((z.valores ->> 'zonas.area_m2')::numeric, 0)
                      / coalesce(nullif(CASE coalesce((z.valores ->> 'zonas.cenario')::numeric, 1) WHEN 2 THEN (c ->> 'racio2')::numeric
                                                                                                    WHEN 3 THEN (c ->> 'racio3')::numeric
                                                                                                    ELSE (c ->> 'racio1')::numeric END, 0), 250)
                      * coalesce((z.valores ->> 'zonas.vezes_semana')::numeric, 0)), 0)
    INTO h_sem FROM public.bmg_quest_linhas_lead(p_op, 'zonas') z;
  limp_p := h_sem * (c ->> 'semanasMes')::numeric * (c ->> 'eurHoraLimpeza')::numeric * (1 + v_up)
            * (1 + (c ->> 'supervisao')::numeric / 100);

  -- S2 Manutenção: BM24 (horas × €/h técnico) ou subcontrato (€ por visita)
  FOR r IN SELECT s.valores ->> 'sistemas.executa' AS executa, (s.valores ->> 'sistemas.unidades')::numeric AS unidades,
                  (s.valores ->> 'sistemas.visitas_ano')::numeric AS visitas_ano, (s.valores ->> 'sistemas.horas_visita')::numeric AS horas_visita,
                  (s.valores ->> 'sistemas.euro_visita')::numeric AS euro_visita
             FROM public.bmg_quest_linhas_lead(p_op, 'sistemas') s WHERE (s.valores ->> 'sistemas.existe')::boolean IS TRUE LOOP
    IF r.executa = 'subcontrato' THEN
      ms := ms + coalesce(r.unidades, 0) * coalesce(r.visitas_ano, 0) * coalesce(r.euro_visita, 0) / 12;
    ELSE
      mp := mp + coalesce(r.unidades, 0) * coalesce(r.visitas_ano, 0) * coalesce(r.horas_visita, 0)
                 * (c ->> 'taxaTecnico')::numeric * (1 + v_up) / 12;
      hv := hv + coalesce(r.unidades, 0) * coalesce(r.visitas_ano, 0) * coalesce(r.horas_visita, 0);
    END IF;
  END LOOP;

  -- S1 FM: Σ vezes por ano × horas × €/h gestor ÷ 12
  SELECT coalesce(sum(coalesce((t.valores ->> 'fm_tarefas.vezes_ano')::numeric, 0) * coalesce((t.valores ->> 'fm_tarefas.horas')::numeric, 0)), 0)
    INTO hfm FROM public.bmg_quest_linhas_lead(p_op, 'fm_tarefas') t;
  fm_p := hfm * (c ->> 'taxaGestor')::numeric * (1 + v_up) / 12;

  -- S4 Concierge: postos × h/dia × dias × semanas × (1 + folgas) × €/h; segurança noturna subcontratada
  v_postos := (public.bmg_quest_var(p_op, 'conc.postos') #>> '{}')::numeric;
  v_horas_dia := (public.bmg_quest_var(p_op, 'conc.horas_dia') #>> '{}')::numeric;
  v_dias_sem := (public.bmg_quest_var(p_op, 'conc.dias_semana') #>> '{}')::numeric;
  hc := coalesce(v_postos, 0) * coalesce(v_horas_dia, 0) * coalesce(v_dias_sem, 0)
        * (c ->> 'semanasMes')::numeric * (1 + (c ->> 'coberturaFolgas')::numeric / 100);
  conc_p := hc * (c ->> 'taxaConcierge')::numeric * (1 + v_up);
  IF (public.bmg_quest_var(p_op, 'conc.seguranca_noturna') #>> '{}')::boolean IS TRUE THEN conc_s := (c ->> 'segNoturnaMes')::numeric; END IF;

  sp := jsonb_build_object('S1', fm_p, 'S2', mp, 'S3', limp_p, 'S4', conc_p);
  ss_s := jsonb_build_object('S1', 0, 'S2', ms, 'S3', 0, 'S4', conc_s);

  FOREACH e IN ARRAY ARRAY['S1', 'S3', 'S2', 'S4'] LOOP
    IF e = 'S1' OR e = ANY (o.servicos) THEN
      servicos_out := servicos_out || jsonb_build_object(
        'codigo', e, 'nome', k_nome ->> e,
        'base', CASE e WHEN 'S1' THEN round(hfm)::text || ' h/ano de gestão'
                       WHEN 'S3' THEN replace(round(h_sem, 1)::text, '.', ',') || ' h/semana'
                       WHEN 'S2' THEN round(hv)::text || ' h/ano BM24'
                       ELSE round(hc)::text || ' h/mês com cobertura' END,
        'custo_proprio', round((sp ->> e)::numeric, 2), 'subcontratos', round((ss_s ->> e)::numeric, 2));
    END IF;
  END LOOP;

  -- serviços pedidos pela lead, pela ordem do protótipo (PK_SERV = Limpeza, Manutenção, Concierge)
  ints := ARRAY(SELECT x FROM unnest(ARRAY['S3', 'S2', 'S4']) WITH ORDINALITY AS t(x, ord) WHERE x = ANY (o.servicos) ORDER BY ord);

  FOREACH n IN ARRAY ARRAY['Good', 'Better', 'Best'] LOOP
    v_ajuste := o.pacotes_ajuste -> n;
    SELECT * INTO d FROM public.bmg_pacote_def WHERE versao_id = v_versao AND nivel = n;
    IF v_ajuste IS NOT NULL AND jsonb_typeof(v_ajuste) = 'array' THEN
      ss := ARRAY(SELECT x FROM unnest(ARRAY['S3', 'S2', 'S4']) WITH ORDINALITY AS t(x, ord)
                   WHERE v_ajuste ? x ORDER BY ord);
    ELSIF d.modo = 'escolhida' THEN
      ss := ARRAY(SELECT x FROM unnest(ints) WITH ORDINALITY AS t(x, ord) WHERE x = ANY (d.servicos) ORDER BY ord);
    ELSE
      ss := ints[1:CASE n WHEN 'Good' THEN 1 WHEN 'Better' THEN 2 ELSE 99 END];
    END IF;
    ss := ARRAY['S1'] || coalesce(ss, '{}'::text[]);

    SELECT coalesce(sum((sp ->> x)::numeric), 0), coalesce(sum((ss_s ->> x)::numeric), 0) INTO v_p, v_s FROM unnest(ss) x;
    v_m := least(greatest(CASE n WHEN 'Good' THEN o.margem_good WHEN 'Better' THEN o.margem_better ELSE o.margem_best END, 0), 80) / 100;
    v_base := (CASE WHEN v_m < 1 THEN v_p / (1 - v_m) ELSE v_p END) + v_s / (1 - (c ->> 'margemSub')::numeric / 100);
    v_desc := CASE WHEN cardinality(ss) >= 3 THEN (c ->> 'desc3')::numeric / 100
                   WHEN cardinality(ss) = 2 THEN (c ->> 'desc2')::numeric / 100 ELSE 0 END;
    v_preco := v_base * (1 - v_desc);
    v_ef := CASE WHEN v_preco > 0 THEN (v_preco - v_p - v_s) / v_preco ELSE 0 END;
    v_cor := CASE WHEN v_preco <= 0 THEN 'neutro'
                  WHEN v_ef >= (c ->> 'margemAlvo')::numeric / 100 THEN 'verde'
                  WHEN v_ef >= (c ->> 'piso')::numeric / 100 THEN 'amarelo'
                  ELSE 'vermelho' END;
    SELECT * INTO v_aut FROM public.bmg_op_autorizacoes a
     WHERE a.oportunidade_id = p_op AND a.nivel = n
       AND a.margem_pct = CASE n WHEN 'Good' THEN o.margem_good WHEN 'Better' THEN o.margem_better ELSE o.margem_best END;
    v_autorizado := v_cor <> 'verde' AND v_aut.oportunidade_id IS NOT NULL AND v_preco > 0;
    v_verde := v_preco > 0 AND (v_cor = 'verde' OR v_autorizado);

    pacotes := pacotes || jsonb_build_object(
      'nivel', n, 'nome', coalesce(d.nome, n), 'descricao', d.descricao, 'modo', coalesce(d.modo, 'automatica'),
      'ajustado', v_ajuste IS NOT NULL AND jsonb_typeof(v_ajuste) = 'array',
      'servicos', to_jsonb(ss),
      'custo_proprio', round(v_p, 2), 'subcontratos', round(v_s, 2),
      'margem_pct', CASE n WHEN 'Good' THEN o.margem_good WHEN 'Better' THEN o.margem_better ELSE o.margem_best END,
      'desconto_pct', round(v_desc * 100, 2),
      'preco_mensal', round(v_preco, 2), 'preco_anual', round(v_preco * 12, 2),
      'margem_efetiva', round(v_ef, 4), 'cor', v_cor,
      'autorizado', v_autorizado,
      'autorizacao', CASE WHEN v_aut.oportunidade_id IS NULL THEN NULL
                          ELSE jsonb_build_object('por_nome', v_aut.autorizado_por_nome, 'em', v_aut.autorizado_em,
                                                  'margem_pct', v_aut.margem_pct) END,
      'precisa_autorizacao', v_preco > 0 AND v_cor IN ('amarelo', 'vermelho'),
      'abaixo_piso', v_cor = 'vermelho',
      'verde', v_verde);
  END LOOP;

  -- contratos previstos: o preço do pacote escolhido repartido pelo peso de cada serviço (o resto dos cêntimos vai para o FM)
  SELECT x INTO v_esc FROM jsonb_array_elements(pacotes) x WHERE x ->> 'nivel' = o.pacote_escolhido;
  SELECT coalesce(sum((sp ->> s)::numeric + (ss_s ->> s)::numeric), 0) INTO v_tot
    FROM jsonb_array_elements_text(v_esc -> 'servicos') s;
  IF v_tot > 0 AND (v_esc ->> 'preco_mensal')::numeric > 0 THEN
    v_soma := 0;
    FOR e IN SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s LOOP
      v_val := round((v_esc ->> 'preco_mensal')::numeric * ((sp ->> e)::numeric + (ss_s ->> e)::numeric) / v_tot, 2);
      v_soma := v_soma + v_val;
      v_org_s := public.bmg_op_org_servico(o.organization_id, e);
      previstos := previstos || jsonb_build_object(
        'servico_codigo', e, 'servico_nome', k_nome ->> e, 'organization_id', v_org_s, 'empresa', public.bmg_nome_curto(v_org_s),
        'valor_mensal', v_val, 'sla_urgente_h', (k_sla -> e ->> 0)::integer, 'sla_normal_h', (k_sla -> e ->> 1)::integer);
    END LOOP;
    -- acerto dos cêntimos no S1
    previstos := (SELECT jsonb_agg(CASE WHEN x ->> 'servico_codigo' = 'S1'
                                        THEN jsonb_set(x, '{valor_mensal}', to_jsonb((x ->> 'valor_mensal')::numeric
                                                                                     + (v_esc ->> 'preco_mensal')::numeric - v_soma))
                                        ELSE x END ORDER BY ord)
                    FROM jsonb_array_elements(previstos) WITH ORDINALITY AS t(x, ord));
  END IF;

  RETURN jsonb_build_object(
    'disponivel', true, 'motivo', NULL,
    'metodo', jsonb_build_object('versao_id', vv.id, 'versao', vv.versao, 'estado', vv.estado, 'validada', vv.estado = 'validada',
                                 'demo', vv.demo),
    'aviso_valores_exemplo', vv.estado <> 'validada',
    'nivel', v_nivel, 'uplift_pct', round(v_up * 100, 2),
    'parametros', jsonb_build_object('margemAlvo', c -> 'margemAlvo', 'piso', c -> 'piso', 'margemSub', c -> 'margemSub',
                                     'racio1', c -> 'racio1', 'racio2', c -> 'racio2', 'racio3', c -> 'racio3',
                                     'eurHoraLimpeza', c -> 'eurHoraLimpeza', 'supervisao', c -> 'supervisao',
                                     'semanasMes', c -> 'semanasMes', 'coberturaFolgas', c -> 'coberturaFolgas'),
    'servicos', servicos_out,
    'pacotes', pacotes,
    'escolhido', o.pacote_escolhido,
    'preco_escolhido', v_esc -> 'preco_mensal',
    'controlo_verde', coalesce((v_esc ->> 'verde')::boolean, false),
    'contratos_previstos', previstos,
    'calculado_em', now());
END;
$function$;

-- Gates para a lead CHEGAR à etapa de índice p_alvo (bloqueiosPara do protótipo): [{codigo, titulo, texto, separador}].
-- F2b: ICP, SQL e diagnóstico pelas perguntas da versão da lead (o número e os textos saem da configuração).
CREATE OR REPLACE FUNCTION public.bmg_op_bloqueios(p_op uuid, p_alvo integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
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
  RETURN b;
END;
$function$;

-- Criar (sem id: organization_id, nome e contacto_nome obrigatórios) ou alterar (com id: só as chaves presentes).
-- Não aceita etapa/classificacao/resultado (só pelas RPC da jornada). A visita só se marca com os 5 critérios SQL.
-- F2b: diag_problemas/diag_solucao/diag_resultado gravam-se no questionário (diagnóstico) e já não nas colunas da lead.
CREATE OR REPLACE FUNCTION public.bmg_guardar_lead(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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
     AND public.bmg_op_checklist_estado(v_id, 'sql') <> 'ok' THEN
    RAISE EXCEPTION 'BMG058: A visita de levantamento só se agenda com os cinco critérios SQL a «sim».' USING ERRCODE = '23514';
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

-- Respostas do filtro ICP ('icp') ou dos critérios SQL ('sql'): p_respostas = {chave: 'sim' | 'nao' | null}.
-- F2b: grava no questionário da lead (as chaves são as das perguntas da versão).
CREATE OR REPLACE FUNCTION public.bmg_responder_checklist(p_id uuid, p_tipo text, p_respostas jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  r record;
  v_versao uuid;
  q public.bmg_quest_perguntas%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'qualificar leads');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  IF p_tipo IS NULL OR p_tipo NOT IN ('icp', 'sql') THEN RAISE EXCEPTION 'BMG005: p_tipo inválido (icp ou sql).' USING ERRCODE = '22023'; END IF;
  IF p_respostas IS NULL OR jsonb_typeof(p_respostas) <> 'object' THEN
    RAISE EXCEPTION 'BMG005: p_respostas tem de ser um objeto {chave: sim|nao|null}.' USING ERRCODE = '22023';
  END IF;
  v_versao := public.bmg_quest_fixar(o);
  FOR r IN SELECT * FROM jsonb_each(p_respostas) LOOP
    SELECT p.* INTO q FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
     WHERE p.versao_id = v_versao AND s.questionario = p_tipo AND s.modo = 'simples' AND p.chave = r.key;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'BMG005: pergunta desconhecida: %.', r.key USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(r.value) = 'null' OR r.value #>> '{}' = '' THEN
      PERFORM public.bmg_quest_gravar(o, q, '', NULL, NULL);
    ELSIF r.value #>> '{}' IN ('sim', 'nao') THEN
      PERFORM public.bmg_quest_gravar(o, q, '', NULL, to_jsonb(r.value #>> '{}' = 'sim'));
    ELSE
      RAISE EXCEPTION 'BMG005: resposta inválida (sim, nao ou null).' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  PERFORM public.bmg_op_hist(o.id, 'checklist', CASE p_tipo WHEN 'icp' THEN 'Filtro ICP' ELSE 'Critérios SQL' END || ' atualizado');
  RETURN jsonb_build_object('icp', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql', public.bmg_op_checklist_estado(o.id, 'sql'));
END;
$function$;

-- Ficha de levantamento. Cada parte presente em p_ficha substitui a anterior: oper{…}, fm_reporting, conc{…}, trans{…},
-- zonas[…], fm_tarefas[…], sistemas[…], fotos[…] (ver f2-desenho-bd.md). Devolve {itens, pct, em_falta}.
-- F2b: grava no questionário da lead, pelas variáveis (bmg_quest_variaveis); uma parte cuja pergunta saiu da versão é ignorada.
CREATE OR REPLACE FUNCTION public.bmg_guardar_levantamento(p_id uuid, p_ficha jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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

-- Fecho. p_resultado: 'ganha' | 'perdida' | 'reativavel'. p_dados: {data, motivo, fase, concorrente}.
-- Ganha com gates por cumprir não muda nada e devolve {ok:false, bloqueios}. Ganha cumprida: {ok, edificio_id, contratos, equipamentos}.
-- F2b: o nível e os sistemas do levantamento vêm do questionário (trans.nivel, sistemas.* e a meta das linhas).
CREATE OR REPLACE FUNCTION public.bmg_fechar_lead(p_id uuid, p_resultado text, p_dados jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_data date := coalesce(nullif(p ->> 'data', '')::date, public.bmg_hoje());
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_motivo text; v_fase text; v_conc text;
  v_ed uuid;
  v_esc jsonb;
  v_ss text[];
  v_org uuid;
  v_inicio date := public.bmg_hoje() + 15;
  v_ct uuid;
  v_cts jsonb := '[]'::jsonb;
  v_eq integer := 0;
  v_lev_nivel text;
  r record;
  x jsonb;
  v_esp uuid;
  v_vis integer;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'fechar leads');
  IF p_resultado IS NULL OR p_resultado NOT IN ('ganha', 'perdida', 'reativavel') THEN
    RAISE EXCEPTION 'BMG005: p_resultado inválido (ganha, perdida ou reativavel).' USING ERRCODE = '22023';
  END IF;
  IF o.resultado IN ('ganha', 'perdida') THEN
    RAISE EXCEPTION 'BMG054: A lead já está fechada (%).', o.resultado USING ERRCODE = '23514';
  END IF;
  IF o.resultado = 'reativavel' AND p_resultado = 'reativavel' THEN
    RAISE EXCEPTION 'BMG054: A lead já está reativável.' USING ERRCODE = '23514';
  END IF;
  IF v_data > public.bmg_hoje() THEN RAISE EXCEPTION 'BMG005: a data do fecho não pode ser futura.' USING ERRCODE = '22023'; END IF;

  -- ---------------------------------------------------------------- perdida
  IF p_resultado = 'perdida' THEN
    v_motivo := nullif(btrim(p ->> 'motivo'), '');
    v_fase := coalesce(nullif(p ->> 'fase', ''), o.etapa);
    v_conc := nullif(btrim(p ->> 'concorrente'), '');
    IF v_motivo IS NULL OR lower(regexp_replace(v_motivo, '[^[:alpha:]]', '', 'g')) IN ('preco', 'preço', 'price', 'caro') THEN
      RAISE EXCEPTION 'BMG063: Indique o motivo real da perda (não basta «preço»).' USING ERRCODE = '22023';
    END IF;
    IF v_conc IS NULL THEN RAISE EXCEPTION 'BMG063: Indique o concorrente.' USING ERRCODE = '22023'; END IF;
    IF public.bmg_op_idx(v_fase) IS NULL THEN RAISE EXCEPTION 'BMG005: fase inválida.' USING ERRCODE = '22023'; END IF;
    UPDATE public.bmg_oportunidades SET resultado = 'perdida', classificacao = 'perdida', fechada_em = v_data,
           fecho_motivo = left(v_motivo, 2000), fecho_fase = v_fase, fecho_concorrente = left(v_conc, 200),
           motivo_classificacao = left(v_motivo, 2000), updated_by = auth.uid()
     WHERE id = o.id;
    PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead perdida em «' || v_fase || '»: ' || v_motivo || ' (concorrente: ' || v_conc || ')');
    RETURN jsonb_build_object('ok', true, 'resultado', 'perdida', 'bloqueios', '[]'::jsonb);
  END IF;

  -- ---------------------------------------------------------------- reativável
  IF p_resultado = 'reativavel' THEN
    UPDATE public.bmg_oportunidades SET resultado = 'reativavel', classificacao = 'reativavel', fechada_em = v_data,
           fecho_motivo = nullif(left(btrim(p ->> 'motivo'), 2000), ''),
           motivo_classificacao = coalesce(nullif(left(btrim(p ->> 'motivo'), 2000), ''), motivo_classificacao),
           updated_by = auth.uid()
     WHERE id = o.id;
    INSERT INTO public.bmg_op_reativacoes AS r (oportunidade_id, organization_id, meses, data, demo)
    SELECT o.id, o.organization_id, m, (v_data + make_interval(months => m))::date, o.demo FROM unnest(ARRAY[3, 6, 12]) m
    ON CONFLICT (oportunidade_id, meses) DO UPDATE SET data = EXCLUDED.data, feita_em = NULL, resultado = NULL;
    PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead reativável: reativações aos 3, 6 e 12 meses criadas');
    RETURN jsonb_build_object('ok', true, 'resultado', 'reativavel', 'bloqueios', '[]'::jsonb,
      'reativacoes', (SELECT jsonb_agg(jsonb_build_object('id', id, 'meses', meses, 'data', data) ORDER BY meses)
                        FROM public.bmg_op_reativacoes WHERE oportunidade_id = o.id));
  END IF;

  -- ---------------------------------------------------------------- ganha
  IF o.resultado IS NOT NULL THEN
    RAISE EXCEPTION 'BMG054: Reabra a lead antes de a marcar como ganha.' USING ERRCODE = '23514';
  END IF;
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF o.etapa <> 'fecho' THEN
    b := b || jsonb_build_object('codigo', 'etapa', 'titulo', 'Etapa Fecho', 'separador', 'fecho',
      'texto', 'A jornada avança passo a passo: leve a lead até «Fecho» antes de a marcar como ganha.');
  END IF;
  IF v_pr.estado IS DISTINCT FROM 'apresentada' THEN
    b := b || jsonb_build_object('codigo', 'apresentada', 'titulo', 'Proposta por apresentar', 'separador', 'proposta',
      'texto', 'Só se ganha uma lead com a proposta apresentada na R2.');
  ELSE
    SELECT * INTO v_orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id;
    IF NOT coalesce((v_orc.calculo ->> 'controlo_verde')::boolean, false) THEN
      b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
        'texto', 'O pacote escolhido tem de estar verde.');
    END IF;
  END IF;
  IF nullif(btrim(o.localizacao), '') IS NULL THEN
    b := b || jsonb_build_object('codigo', 'morada', 'titulo', 'Localização', 'separador', 'resumo',
      'texto', 'Preencha a localização (morada): é a morada do edifício que vai ser criado.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.organization_id = o.organization_id AND e.deleted_at IS NULL
              AND lower(btrim(e.nome)) = lower(btrim(o.nome))) THEN
    b := b || jsonb_build_object('codigo', 'nome', 'titulo', 'Nome do edifício', 'separador', 'resumo',
      'texto', 'Já existe um edifício «' || o.nome || '» na carteira: mude o nome da lead antes de a ganhar.');
  END IF;
  IF jsonb_array_length(b) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'resultado', NULL, 'bloqueios', b);
  END IF;

  v_esc := (SELECT pk FROM jsonb_array_elements(v_orc.calculo -> 'pacotes') pk WHERE pk ->> 'nivel' = v_orc.pacote_escolhido);
  v_ss := ARRAY(SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s);
  v_lev_nivel := public.bmg_quest_var(o.id, 'trans.nivel') #>> '{}';

  -- 1. edifício (dono = a BMGest da lead), «em arranque»
  INSERT INTO public.bmg_edificios (organization_id, nome, morada, zona, lat, lng, tipo, nivel, modelo, estado, concierge,
                                    admin_nome, contacto_nome, telefone, gestor_pessoa_id, notas, pisos, caves, fracoes_por_piso,
                                    estilo, cobertura, demo, created_by, updated_by)
  VALUES (o.organization_id, btrim(o.nome), btrim(o.localizacao), o.zona, o.lat, o.lng, o.nicho, coalesce(v_lev_nivel, o.nivel),
          o.modelo, 'em_arranque', 'S4' = ANY (v_ss), o.nome,
          btrim(o.contacto_nome || coalesce(' · ' || nullif(btrim(o.contacto_funcao), ''), '')), o.telefone,
          o.responsavel_pessoa_id, 'Criado a partir da lead ganha ' || o.numero || '.',
          o.pisos, o.caves, o.fracoes_por_piso, o.estilo, CASE WHEN o.estilo = 'azulejo' THEN 'telhado' ELSE 'plana' END,
          o.demo, auth.uid(), auth.uid())
  RETURNING id INTO v_ed;
  INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
  VALUES (v_ed, o.organization_id, o.organization_id, 'gestor', auth.uid(), o.demo);
  -- 2. empresas que prestam S2/S3/S4 (BM24, BMClean, BMConcierge), ligadas com o papel = tipo de negócio da empresa
  FOREACH x IN ARRAY ARRAY[jsonb_build_object('c', 'S2'), jsonb_build_object('c', 'S3'), jsonb_build_object('c', 'S4')] LOOP
    IF (x ->> 'c') = ANY (v_ss) THEN
      v_org := public.bmg_op_org_servico(o.organization_id, x ->> 'c');
      IF v_org IS NULL OR NOT public.org_modulo_ativo(v_org, 'bmg_edificios') THEN
        RAISE EXCEPTION 'BMG064: Não há empresa ativa para o serviço % (BM24/BMClean/BMConcierge).', x ->> 'c' USING ERRCODE = '23514';
      END IF;
      IF v_org <> o.organization_id THEN
        INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
        VALUES (v_ed, o.organization_id, v_org,
                (SELECT op.tipo_negocio FROM public.org_perfil op WHERE op.organization_id = v_org), auth.uid(), o.demo)
        ON CONFLICT (edificio_id, organization_id) DO NOTHING;
      END IF;
    END IF;
  END LOOP;
  -- 3. espaços base
  PERFORM public.bmg_garantir_espacos(v_ed);
  -- 4. equipamentos do levantamento (com S2 no pacote): um por sistema que existe
  IF 'S2' = ANY (v_ss) THEN
    v_org := public.bmg_op_org_servico(o.organization_id, 'S2');
    FOR r IN SELECT l.linha_chave AS sistema, l.rotulo, l.meta ->> 'equipamento_tipo' AS equipamento_tipo,
                    l.meta ->> 'espaco_tipo' AS espaco_tipo,
                    (l.valores ->> 'sistemas.unidades')::numeric::integer AS unidades,
                    (l.valores ->> 'sistemas.visitas_ano')::numeric::integer AS visitas_ano,
                    l.valores ->> 'sistemas.executa' AS executa,
                    (l.valores ->> 'sistemas.euro_visita')::numeric AS euro_visita
               FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') l
              WHERE (l.valores ->> 'sistemas.existe')::boolean IS TRUE ORDER BY l.ordem LOOP
      v_vis := greatest(1, coalesce(r.visitas_ano, 1));
      SELECT id INTO v_esp FROM public.bmg_espacos WHERE edificio_id = v_ed AND tipo = r.espaco_tipo ORDER BY nivel DESC LIMIT 1;
      INSERT INTO public.bmg_equipamentos (organization_id, edificio_id, espaco_id, nome, tipo, proxima_revisao, estado, visitas_ano,
                                           subcontratado, custo_visita, notas, demo, created_by, updated_by)
      VALUES (v_org, v_ed, CASE WHEN r.espaco_tipo IS NULL THEN NULL ELSE v_esp END,
              left(r.rotulo || CASE WHEN coalesce(r.unidades, 0) > 1 THEN ' (' || r.unidades || ')' ELSE '' END, 150),
              r.equipamento_tipo, v_inicio + round(365.0 / v_vis)::integer, 'operacional', least(v_vis, 365),
              r.executa = 'subcontrato', CASE WHEN r.executa = 'subcontrato' THEN r.euro_visita END,
              'Do levantamento (' || o.numero || ') · executa ' || CASE WHEN r.executa = 'subcontrato' THEN 'subcontrato' ELSE 'BM24' END
                || ' · ' || v_vis || ' visitas por ano', o.demo, auth.uid(), auth.uid());
      v_eq := v_eq + 1;
      v_esp := NULL;
    END LOOP;
  END IF;
  -- 5. um contrato por serviço do pacote, pelo gancho da F3 (ativo, início a +15 dias, 12 meses, renovação automática)
  FOR x IN SELECT * FROM jsonb_array_elements(v_orc.calculo -> 'contratos_previstos') LOOP
    v_ct := public.bmg_contrato_criar(jsonb_build_object(
              'edificio_id', v_ed, 'organization_id', x ->> 'organization_id', 'servico_codigo', x ->> 'servico_codigo',
              'valor_mensal_inicial', (x ->> 'valor_mensal')::numeric, 'inicio', v_inicio, 'duracao_meses', 12,
              'renovacao_automatica', true, 'aviso_denuncia_dias', 60, 'estado', 'ativo',
              'sla_urgente_h', (x ->> 'sla_urgente_h')::integer, 'sla_normal_h', (x ->> 'sla_normal_h')::integer,
              'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.5,
              'notas', 'Pacote ' || v_orc.pacote_escolhido || ' da proposta da lead ' || o.numero
                       || CASE WHEN o.demo THEN ' [DEMO]' ELSE '' END || '.'),
            'lead_ganha', o.id);
    v_cts := v_cts || jsonb_build_object('id', v_ct, 'servico_codigo', x ->> 'servico_codigo', 'valor_mensal', x -> 'valor_mensal',
                                         'numero', (SELECT numero FROM public.bmg_contratos WHERE id = v_ct));
  END LOOP;
  -- 6. a lead
  UPDATE public.bmg_oportunidades SET resultado = 'ganha', fechada_em = v_data, edificio_id = v_ed,
         arranque_em = public.bmg_hoje() + 7, avaliacao_em = public.bmg_hoje() + 90,
         fecho_motivo = nullif(left(btrim(p ->> 'motivo'), 2000), ''), updated_by = auth.uid()
   WHERE id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead ganha: edifício, ' || jsonb_array_length(v_cts) || ' contratos'
    || CASE WHEN v_eq > 0 THEN ', ' || v_eq || ' equipamentos' ELSE '' END
    || ', reunião de arranque a ' || to_char(public.bmg_hoje() + 7, 'DD/MM/YYYY') || ' e avaliação aos 3 meses criados');
  RETURN jsonb_build_object('ok', true, 'resultado', 'ganha', 'bloqueios', '[]'::jsonb, 'edificio_id', v_ed,
                            'contratos', v_cts, 'equipamentos', v_eq,
                            'arranque_em', public.bmg_hoje() + 7, 'avaliacao_em', public.bmg_hoje() + 90);
END;
$function$;

-- Ficha completa da lead (os 7 separadores). Os custos só vão a quem tem bmg.custos.ver ou bmg.metodo.ver.
-- F2b: qualificação, levantamento e diagnóstico lidos do questionário da lead, no MESMO formato. O questionário completo
-- (perguntas configuradas, visibilidade, linhas) está em bmg_quest_ler_lead.
CREATE OR REPLACE FUNCTION public.bmg_ler_lead(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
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
      'pode_agendar_visita', public.bmg_op_checklist_estado(o.id, 'sql') = 'ok'),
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
-- 4. Fotografia DEPOIS (funções novas) e comparação
-- ==============================================================================
INSERT INTO t_f2b_depois
SELECT o.id, jsonb_build_object(
  'ficha', public.bmg_op_ficha_itens(o.id),
  'icp', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql', public.bmg_op_checklist_estado(o.id, 'sql'),
  'bloqueios', (SELECT jsonb_agg(public.bmg_op_bloqueios(o.id, k) ORDER BY k) FROM generate_series(0, 10) k),
  'calculo', public.bmg_op_calcular(o.id),
  'cartao', public.bmg_op_card_json(o.id))
  FROM public.bmg_oportunidades o;

DO $comparar$
DECLARE
  r record;
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM t_f2b_antes;
  IF v_n <> (SELECT count(*) FROM t_f2b_depois) THEN RAISE EXCEPTION 'C1: contagens diferentes.'; END IF;
  FOR r IN SELECT a.oportunidade_id, k.key
             FROM t_f2b_antes a JOIN t_f2b_depois d USING (oportunidade_id)
             CROSS JOIN LATERAL jsonb_each(a.r) k
            WHERE (d.r -> k.key) IS DISTINCT FROM k.value LOOP
    RAISE EXCEPTION 'C2: a lead % dá um resultado diferente em «%» antes e depois. Nada foi aplicado.', r.oportunidade_id, r.key;
  END LOOP;
  RAISE NOTICE 'F2b: % leads com resultados iguais antes e depois (ficha, ICP/SQL, 11 gates, orçamento, cartão).', v_n;
END;
$comparar$;

-- ==============================================================================
-- 5. Tabelas antigas: só leitura histórica (deixam de ser escritas)
-- ==============================================================================
COMMENT ON TABLE public.bmg_op_checklist IS
  'BMG Fase 2 — LEGADO desde 20270163120000: já não é escrita. As respostas ICP/SQL estão em bmg_op_respostas (bmg_quest_*).';
COMMENT ON TABLE public.bmg_levantamentos IS
  'BMG Fase 2 — LEGADO desde 20270163120000: já não é escrita. A ficha de levantamento está em bmg_op_respostas/bmg_op_linhas.';
COMMENT ON TABLE public.bmg_lev_zonas IS 'BMG Fase 2 — LEGADO desde 20270163120000: já não é escrita (bmg_op_linhas/bmg_op_respostas).';
COMMENT ON TABLE public.bmg_lev_fm_tarefas IS 'BMG Fase 2 — LEGADO desde 20270163120000: já não é escrita (bmg_op_linhas/bmg_op_respostas).';
COMMENT ON TABLE public.bmg_lev_sistemas IS 'BMG Fase 2 — LEGADO desde 20270163120000: já não é escrita (bmg_op_respostas, linhas fixas).';
COMMENT ON TABLE public.bmg_lev_fotos IS 'BMG Fase 2 — LEGADO desde 20270163120000: já não é escrita (bmg_op_linhas/bmg_op_respostas).';
COMMENT ON TABLE public.bmg_checklist_def IS
  'BMG Fase 2 — LEGADO desde 20270163120000: as perguntas ICP/SQL são configuráveis (bmg_quest_perguntas). Fica como semente da versão 1.';
COMMENT ON TABLE public.bmg_lev_sistema_def IS
  'BMG Fase 2 — LEGADO desde 20270163120000: os sistemas são linhas configuráveis (bmg_quest_linhas). Fica como semente da versão 1.';
COMMENT ON COLUMN public.bmg_oportunidades.diag_problemas IS 'LEGADO desde 20270163120000: o diagnóstico está em bmg_op_respostas (diag.problemas).';
COMMENT ON COLUMN public.bmg_oportunidades.diag_solucao IS 'LEGADO desde 20270163120000: o diagnóstico está em bmg_op_respostas (diag.solucao).';
COMMENT ON COLUMN public.bmg_oportunidades.diag_resultado IS 'LEGADO desde 20270163120000: o diagnóstico está em bmg_op_respostas (diag.resultado).';

-- ==============================================================================
-- 6. Verificação final (privilégios das funções substituídas iguais)
-- ==============================================================================
DO $verificar$
BEGIN
  IF has_function_privilege('authenticated', 'public.bmg_op_calcular(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_op_bloqueios(uuid, integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_op_ficha_itens(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_op_checklist_estado(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_lead(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_guardar_levantamento(uuid, jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_responder_checklist(uuid, text, jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_guardar_lead(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_fechar_lead(uuid, text, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_lead(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: privilégios das funções substituídas mudaram.';
  END IF;
END;
$verificar$;

COMMIT;
