-- ==============================================================================
-- 20270163610000 — BMG F2g (2/2): indicadores de controlo do orçamento (só aviso) e intervalos no Método BMG
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Pedido do utilizador (16/12/2026, decisão C). Depende de 20270163600000 (nível único).
--
-- O que muda:
--  · bmg_metodo_param_def ganha a coluna valor_omissao (NULL nos 21 parâmetros de sempre) e 13 parâmetros novos no grupo
--    «Intervalos de controlo» (chaves ctl*), com valores de referência por omissão (ver vault/olyvia-edificios/f2g-*.md).
--  · Versões validadas são imutáveis: a v1 validada NÃO ganha linhas. Onde a versão não tem um parâmetro com valor por
--    omissão, o cálculo usa o valor por omissão e diz «intervalos_por_omissao: true». Uma versão nova (bmg_criar_versao_metodo)
--    nasce já com esses valores, editáveis pela Direção; ao validar (bmg_validar_metodo) os que faltarem entram com o valor
--    por omissão, e o mínimo de cada intervalo não pode passar o máximo (BMG053). Os rascunhos que já existem recebem-nos
--    agora (são editáveis). bmg_metodo_versao_json devolve omissao/valor_efetivo/por_omissao e «em_falta» ignora-os.
--  · bmg_op_calcular devolve «controlo» = {horas_eti, intervalos_por_omissao, servicos:[{codigo, nome, pacote, area_m2,
--    horas_posto_mes, seguranca_noturna_mes, indicadores:[{chave, rotulo, valor, unidade, min, max, estado, custo}]}]}:
--      S3 Limpeza: horas_mes, eti, preco_m2, custo_m2 (custo)   S4 Concierge: horas_mes, eti, eur_h_faturado
--      S1 FM: eur_mes_1000m2.   estado = dentro | abaixo | acima | sem_dados.
--    O preço de cada serviço é o do pacote escolhido (ou do 1.º pacote que o tenha) repartido pelo custo, como nos contratos.
--    Os indicadores NÃO mudam preços, cores nem gates (verificado no fim: tudo o resto do cálculo fica igual, lead a lead).
--  · bmg_op_calc_publico: quem não vê custos (bmg.custos.ver / bmg.metodo.ver) recebe os indicadores sem os de custo.
--  · Orçamentos já congelados não têm «controlo» e ficam como estão.
-- Guardas: as 5 funções substituídas têm de estar EXATAMENTE como depois de 20270163600000 (md5 de pg_get_functiondef).
-- Reversão: supabase/rascunhos/f2g/REVERTER-f2g.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF md5(pg_get_functiondef('public.bmg_op_calcular(uuid, uuid)'::regprocedure)) <> '7c534d0ed6ea444146818f88067966c4' THEN
    RAISE EXCEPTION 'G1: bmg_op_calcular não está como depois de 20270163600000.';
  END IF;
  IF md5(pg_get_functiondef('public.bmg_op_calc_publico(jsonb, boolean)'::regprocedure)) <> '7448e6809b60fa3a5d66ec0b3976707c'
     OR md5(pg_get_functiondef('public.bmg_metodo_versao_json(uuid)'::regprocedure)) <> '613f2d0437f5ba10bcf001e4094e6b55'
     OR md5(pg_get_functiondef('public.bmg_criar_versao_metodo(uuid, uuid, text)'::regprocedure)) <> '3f3dd0960a10cccaa5a10d36b7ac92bb'
     OR md5(pg_get_functiondef('public.bmg_validar_metodo(uuid, text)'::regprocedure)) <> '1b32533a16733a3563d902040c45f922' THEN
    RAISE EXCEPTION 'G1: uma das funções do Método/cálculo mudou desde 16/12/2026: rever esta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_metodo_param_def'
                                                          AND column_name = 'valor_omissao')
     OR EXISTS (SELECT 1 FROM public.bmg_metodo_param_def WHERE chave LIKE 'ctl%')
     OR to_regprocedure('public.bmg_op_ctl_indicador(text, text, numeric, text, numeric, numeric, boolean, integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: a migração já foi aplicada.';
  END IF;
  IF (SELECT count(*) FROM public.bmg_metodo_param_def) <> 21 THEN
    RAISE EXCEPTION 'G2: o catálogo do Método já não tem os 21 parâmetros de 16/12/2026.';
  END IF;
END;
$guardas$;

-- fotografia do cálculo antes (tudo menos «controlo» tem de ficar igual) e das versões validadas (imutáveis)
CREATE TEMP TABLE t_f2g2_antes ON COMMIT DROP AS
  SELECT o.id, public.bmg_op_calcular(o.id) AS calc FROM public.bmg_oportunidades o;
CREATE TEMP TABLE t_f2g2_validadas ON COMMIT DROP AS
  SELECT p.versao_id, md5(string_agg(p.chave || '=' || p.valor, ',' ORDER BY p.chave)) AS h
    FROM public.bmg_metodo_parametros p JOIN public.bmg_metodo_versoes v ON v.id = p.versao_id
   WHERE v.estado <> 'rascunho' GROUP BY p.versao_id;

-- ==============================================================================
-- 1. Catálogo: valor por omissão e os intervalos de controlo
-- ==============================================================================
ALTER TABLE public.bmg_metodo_param_def ADD COLUMN valor_omissao numeric NULL;
ALTER TABLE public.bmg_metodo_param_def ADD CONSTRAINT bmg_metodo_param_def_omissao
  CHECK (valor_omissao IS NULL OR valor_omissao BETWEEN minimo AND maximo);
COMMENT ON COLUMN public.bmg_metodo_param_def.valor_omissao IS
  'F2g: valor usado quando a versão não tem o parâmetro (as versões validadas antes de o parâmetro existir). NULL = obrigatório.';

INSERT INTO public.bmg_metodo_param_def (chave, grupo, grupo_ordem, ordem, rotulo, unidade, minimo, maximo, valor_omissao) VALUES
  ('ctlHorasEti',     'Intervalos de controlo', 8,  1, 'Horas por ETI (um trabalhador a tempo inteiro)', 'h/mês', 100, 220,    160),
  ('ctlS3EtiMin',     'Intervalos de controlo', 8,  2, 'Limpeza · ETI mínimo',                          'ETI',     0, 100,    0.25),
  ('ctlS3EtiMax',     'Intervalos de controlo', 8,  3, 'Limpeza · ETI máximo',                          'ETI',     0, 100,    8),
  ('ctlS3PrecoM2Min', 'Intervalos de controlo', 8,  4, 'Limpeza · preço mínimo por m² e mês',           '€/m²',    0, 100,    1.00),
  ('ctlS3PrecoM2Max', 'Intervalos de controlo', 8,  5, 'Limpeza · preço máximo por m² e mês',           '€/m²',    0, 100,    3.50),
  ('ctlS3CustoM2Min', 'Intervalos de controlo', 8,  6, 'Limpeza · custo mínimo por m² e mês',           '€/m²',    0, 100,    0.60),
  ('ctlS3CustoM2Max', 'Intervalos de controlo', 8,  7, 'Limpeza · custo máximo por m² e mês',           '€/m²',    0, 100,    2.30),
  ('ctlS4EtiMin',     'Intervalos de controlo', 8,  8, 'Concierge · ETI mínimo',                        'ETI',     0, 100,    1),
  ('ctlS4EtiMax',     'Intervalos de controlo', 8,  9, 'Concierge · ETI máximo',                        'ETI',     0, 100,    6),
  ('ctlS4EurHMin',    'Intervalos de controlo', 8, 10, 'Concierge · mínimo faturado por hora de posto', '€/h',     0, 500,    14),
  ('ctlS4EurHMax',    'Intervalos de controlo', 8, 11, 'Concierge · máximo faturado por hora de posto', '€/h',     0, 500,    21),
  ('ctlS1Eur1000Min', 'Intervalos de controlo', 8, 12, 'FM · mínimo por mês por 1 000 m²',              '€/mês',   0, 100000, 100),
  ('ctlS1Eur1000Max', 'Intervalos de controlo', 8, 13, 'FM · máximo por mês por 1 000 m²',              '€/mês',   0, 100000, 600);

-- os rascunhos que já existem (editáveis) recebem os valores por omissão; as versões validadas/substituídas não se tocam
INSERT INTO public.bmg_metodo_parametros (versao_id, organization_id, chave, valor, demo)
SELECT v.id, v.organization_id, d.chave, d.valor_omissao, v.demo
  FROM public.bmg_metodo_versoes v CROSS JOIN public.bmg_metodo_param_def d
 WHERE v.estado = 'rascunho' AND d.valor_omissao IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave = d.chave);

-- ==============================================================================
-- 2. Indicador (auxiliar interna)
-- ==============================================================================
CREATE FUNCTION public.bmg_op_ctl_indicador(p_chave text, p_rotulo text, p_valor numeric, p_unidade text, p_min numeric,
                                            p_max numeric, p_custo boolean, p_casas integer)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'chave', p_chave, 'rotulo', p_rotulo, 'valor', round(p_valor, p_casas), 'unidade', p_unidade,
    'min', round(p_min, p_casas), 'max', round(p_max, p_casas),
    'estado', CASE WHEN p_valor IS NULL OR p_min IS NULL OR p_max IS NULL THEN 'sem_dados'
                   WHEN p_valor < p_min THEN 'abaixo' WHEN p_valor > p_max THEN 'acima' ELSE 'dentro' END,
    'custo', p_custo)
$function$;
COMMENT ON FUNCTION public.bmg_op_ctl_indicador(text, text, numeric, text, numeric, numeric, boolean, integer) IS
  'BMG F2g: um indicador de controlo do orçamento {chave, rotulo, valor, unidade, min, max, estado, custo}. Só aviso.';
REVOKE ALL ON FUNCTION public.bmg_op_ctl_indicador(text, text, numeric, text, numeric, numeric, boolean, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_op_ctl_indicador(text, text, numeric, text, numeric, numeric, boolean, integer) TO service_role;

-- ==============================================================================
-- 3. Funções substituídas
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_op_calcular(p_op uuid, p_versao uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
  -- F2g (20270163610000): indicadores de controlo (só aviso: não mudam o preço nem os gates)
  v_area numeric := 0;
  k jsonb;                    -- intervalos de controlo (valor da versão; senão o valor por omissão do catálogo)
  v_omissao boolean;
  v_heti numeric;
  ctl jsonb := '[]'::jsonb;
  v_ind jsonb;
  v_pk jsonb;
  v_ptot numeric; v_pval numeric; v_pprop numeric;
  v_hmes numeric; v_hposto numeric;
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
  IF (SELECT count(*) FROM public.bmg_metodo_param_def x WHERE NOT (c ? x.chave) AND x.valor_omissao IS NULL) > 0 THEN
    RETURN jsonb_build_object('disponivel', false, 'motivo', 'metodo_incompleto',
                              'metodo', jsonb_build_object('versao_id', vv.id, 'versao', vv.versao, 'estado', vv.estado));
  END IF;

  -- F2g (20270163600000): um só nível de serviço = o da lead (a resposta «Nível do edifício» da ficha sincroniza com ele)
  v_nivel := o.nivel;
  v_up := CASE v_nivel WHEN 'Luxury' THEN (c ->> 'upLuxury')::numeric / 100 WHEN 'Premium' THEN (c ->> 'upPremium')::numeric / 100 ELSE 0 END;

  -- S3 Limpeza: Σ área ÷ rácio do cenário × vezes por semana
  SELECT coalesce(sum(coalesce((z.valores ->> 'zonas.area_m2')::numeric, 0)
                      / coalesce(nullif(CASE coalesce((z.valores ->> 'zonas.cenario')::numeric, 1) WHEN 2 THEN (c ->> 'racio2')::numeric
                                                                                                    WHEN 3 THEN (c ->> 'racio3')::numeric
                                                                                                    ELSE (c ->> 'racio1')::numeric END, 0), 250)
                      * coalesce((z.valores ->> 'zonas.vezes_semana')::numeric, 0)), 0),
         coalesce(sum(coalesce((z.valores ->> 'zonas.area_m2')::numeric, 0)), 0)
    INTO h_sem, v_area FROM public.bmg_quest_linhas_lead(p_op, 'zonas') z;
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

  -- F2g (20270163610000): indicadores de controlo por serviço. Preço de cada serviço = o do pacote escolhido (ou, se o
  -- serviço não estiver nele, o do 1.º pacote que o tenha) repartido pelo custo, como nos contratos previstos.
  SELECT jsonb_object_agg(pd.chave, coalesce((c ->> pd.chave)::numeric, pd.valor_omissao)), bool_or(NOT (c ? pd.chave))
    INTO k, v_omissao
    FROM public.bmg_metodo_param_def pd WHERE pd.chave LIKE 'ctl%';
  v_heti := nullif((k ->> 'ctlHorasEti')::numeric, 0);
  FOREACH e IN ARRAY ARRAY['S1', 'S3', 'S4'] LOOP
    CONTINUE WHEN e <> 'S1' AND NOT (e = ANY (o.servicos));
    v_pk := NULL; v_pval := NULL; v_pprop := NULL;
    SELECT x INTO v_pk FROM jsonb_array_elements(pacotes) WITH ORDINALITY AS t(x, ord)
     WHERE x -> 'servicos' ? e AND (x ->> 'preco_mensal')::numeric > 0
     ORDER BY (x ->> 'nivel' = o.pacote_escolhido) DESC, ord LIMIT 1;
    IF v_pk IS NOT NULL THEN
      SELECT coalesce(sum((sp ->> s)::numeric + (ss_s ->> s)::numeric), 0) INTO v_ptot FROM jsonb_array_elements_text(v_pk -> 'servicos') s;
      IF v_ptot > 0 THEN
        v_pval := (v_pk ->> 'preco_mensal')::numeric * ((sp ->> e)::numeric + (ss_s ->> e)::numeric) / v_ptot;
        v_pprop := (v_pk ->> 'preco_mensal')::numeric * (sp ->> e)::numeric / v_ptot;
      END IF;
    END IF;
    IF e = 'S3' THEN
      v_hmes := h_sem * (c ->> 'semanasMes')::numeric;
      v_ind := jsonb_build_array(
        public.bmg_op_ctl_indicador('horas_mes', 'Horas por mês', v_hmes, 'h/mês',
                                    (k ->> 'ctlS3EtiMin')::numeric * v_heti, (k ->> 'ctlS3EtiMax')::numeric * v_heti, false, 1),
        public.bmg_op_ctl_indicador('eti', 'ETI', v_hmes / v_heti, 'ETI', (k ->> 'ctlS3EtiMin')::numeric, (k ->> 'ctlS3EtiMax')::numeric, false, 2),
        public.bmg_op_ctl_indicador('preco_m2', 'Preço por m² e mês', v_pval / nullif(v_area, 0), '€/m²',
                                    (k ->> 'ctlS3PrecoM2Min')::numeric, (k ->> 'ctlS3PrecoM2Max')::numeric, false, 2),
        public.bmg_op_ctl_indicador('custo_m2', 'Custo por m² e mês', limp_p / nullif(v_area, 0), '€/m²',
                                    (k ->> 'ctlS3CustoM2Min')::numeric, (k ->> 'ctlS3CustoM2Max')::numeric, true, 2));
    ELSIF e = 'S4' THEN
      v_hposto := hc / (1 + (c ->> 'coberturaFolgas')::numeric / 100);
      v_ind := jsonb_build_array(
        public.bmg_op_ctl_indicador('horas_mes', 'Horas por mês (com folgas e férias)', hc, 'h/mês',
                                    (k ->> 'ctlS4EtiMin')::numeric * v_heti, (k ->> 'ctlS4EtiMax')::numeric * v_heti, false, 1),
        public.bmg_op_ctl_indicador('eti', 'ETI', hc / v_heti, 'ETI', (k ->> 'ctlS4EtiMin')::numeric, (k ->> 'ctlS4EtiMax')::numeric, false, 2),
        public.bmg_op_ctl_indicador('eur_h_faturado', '€ faturado por hora de posto', v_pprop / nullif(v_hposto, 0), '€/h',
                                    (k ->> 'ctlS4EurHMin')::numeric, (k ->> 'ctlS4EurHMax')::numeric, false, 2));
    ELSE
      v_ind := jsonb_build_array(
        public.bmg_op_ctl_indicador('eur_mes_1000m2', '€ por mês por 1 000 m²', v_pval / nullif(v_area, 0) * 1000, '€/mês',
                                    (k ->> 'ctlS1Eur1000Min')::numeric, (k ->> 'ctlS1Eur1000Max')::numeric, false, 2));
    END IF;
    ctl := ctl || jsonb_build_object(
      'codigo', e, 'nome', k_nome ->> e, 'pacote', v_pk ->> 'nivel',
      'area_m2', CASE WHEN e IN ('S1', 'S3') THEN round(v_area, 2) END,
      'horas_posto_mes', CASE WHEN e = 'S4' THEN round(v_hposto, 1) END,
      'seguranca_noturna_mes', CASE WHEN e = 'S4' THEN round(conc_s, 2) END,
      'indicadores', v_ind);
  END LOOP;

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
    'controlo', jsonb_build_object('horas_eti', v_heti, 'intervalos_por_omissao', coalesce(v_omissao, false), 'servicos', ctl),
    'calculado_em', now());
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_op_calc_publico(p_calc jsonb, p_ve_custos boolean)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE WHEN p_ve_custos OR p_calc IS NULL OR NOT coalesce((p_calc ->> 'disponivel')::boolean, false) THEN p_calc
    ELSE (p_calc - 'parametros')
         || jsonb_build_object(
              'servicos', (SELECT coalesce(jsonb_agg(x - 'custo_proprio' - 'subcontratos'), '[]'::jsonb)
                             FROM jsonb_array_elements(p_calc -> 'servicos') x),
              'pacotes', (SELECT coalesce(jsonb_agg(x - 'custo_proprio' - 'subcontratos' - 'margem_efetiva'), '[]'::jsonb)
                            FROM jsonb_array_elements(p_calc -> 'pacotes') x),
              'custos_ocultos', true)
         -- F2g (20270163610000): indicadores de controlo sem os de custo
         || CASE WHEN p_calc ? 'controlo' THEN jsonb_build_object('controlo', jsonb_set(p_calc -> 'controlo', '{servicos}',
              (SELECT coalesce(jsonb_agg(s || jsonb_build_object('indicadores',
                        (SELECT coalesce(jsonb_agg(i ORDER BY oi), '[]'::jsonb)
                           FROM jsonb_array_elements(s -> 'indicadores') WITH ORDINALITY AS ti(i, oi)
                          WHERE NOT coalesce((i ->> 'custo')::boolean, false))) ORDER BY os), '[]'::jsonb)
                 FROM jsonb_array_elements(p_calc #> '{controlo,servicos}') WITH ORDINALITY AS ts(s, os))))
                 ELSE '{}'::jsonb END
    END
$function$;

CREATE OR REPLACE FUNCTION public.bmg_metodo_versao_json(p_versao uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'id', v.id, 'organization_id', v.organization_id, 'versao', v.versao, 'estado', v.estado, 'nota', v.nota,
    'validado_por_nome', v.validado_por_nome, 'validado_em', v.validado_em, 'substituida_em', v.substituida_em,
    'demo', v.demo, 'created_at', v.created_at,
    'parametros', (SELECT coalesce(jsonb_agg(jsonb_build_object('chave', d.chave, 'grupo', d.grupo, 'rotulo', d.rotulo,
                                                                'unidade', d.unidade, 'minimo', d.minimo, 'maximo', d.maximo,
                                                                'valor', p.valor,
                                                                -- F2g: parâmetros com valor por omissão (intervalos de controlo)
                                                                'omissao', d.valor_omissao,
                                                                'valor_efetivo', coalesce(p.valor, d.valor_omissao),
                                                                'por_omissao', p.valor IS NULL AND d.valor_omissao IS NOT NULL)
                                             ORDER BY d.grupo_ordem, d.ordem), '[]'::jsonb)
                     FROM public.bmg_metodo_param_def d
                     LEFT JOIN public.bmg_metodo_parametros p ON p.versao_id = v.id AND p.chave = d.chave),
    'em_falta', (SELECT count(*) FROM public.bmg_metodo_param_def d
                  WHERE d.valor_omissao IS NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave = d.chave)),
    'pacotes', public.bmg_metodo_pacotes(v.id))
  FROM public.bmg_metodo_versoes v WHERE v.id = p_versao
$function$;

CREATE OR REPLACE FUNCTION public.bmg_criar_versao_metodo(p_org uuid, p_copiar_de uuid DEFAULT NULL::uuid, p_nota text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_origem uuid;
  v_id uuid;
  v_n integer;
BEGIN
  PERFORM public.bmg_exigir('bmg.metodo.editar', p_org, 'preparar uma versão do Método BMG');
  IF NOT public.org_modulo_ativo(p_org, 'bmg_metodo')
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org AND op.tipo_negocio = 'gestao_fm') THEN
    RAISE EXCEPTION 'BMG050: O Método BMG é da BMGest (módulo Método BMG).' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE organization_id = p_org AND estado = 'rascunho') THEN
    RAISE EXCEPTION 'BMG051: Já há uma versão em rascunho: altere-a ou apague-a antes de criar outra.' USING ERRCODE = '23505';
  END IF;
  IF p_copiar_de IS NOT NULL THEN
    SELECT id INTO v_origem FROM public.bmg_metodo_versoes WHERE id = p_copiar_de AND organization_id = p_org;
    IF v_origem IS NULL THEN RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002'; END IF;
  ELSE
    SELECT id INTO v_origem FROM public.bmg_metodo_versoes WHERE organization_id = p_org AND estado = 'validada';
  END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;

  SELECT coalesce(max(versao), 0) + 1 INTO v_n FROM public.bmg_metodo_versoes WHERE organization_id = p_org;
  INSERT INTO public.bmg_metodo_versoes (organization_id, versao, estado, nota, created_by, updated_by)
  VALUES (p_org, v_n, 'rascunho', nullif(btrim(p_nota), ''), auth.uid(), auth.uid())
  RETURNING id INTO v_id;

  IF v_origem IS NOT NULL THEN
    INSERT INTO public.bmg_metodo_parametros (versao_id, organization_id, chave, valor)
    SELECT v_id, p_org, p.chave, p.valor FROM public.bmg_metodo_parametros p WHERE p.versao_id = v_origem;
    INSERT INTO public.bmg_pacote_def (versao_id, organization_id, nivel, nome, modo, servicos, descricao)
    SELECT v_id, p_org, d.nivel, d.nome, d.modo, d.servicos, d.descricao FROM public.bmg_pacote_def d WHERE d.versao_id = v_origem;
  END IF;
  -- F2g (20270163610000): parâmetros com valor por omissão (intervalos de controlo) que a origem não tenha
  INSERT INTO public.bmg_metodo_parametros (versao_id, organization_id, chave, valor)
  SELECT v_id, p_org, d.chave, d.valor_omissao FROM public.bmg_metodo_param_def d
   WHERE d.valor_omissao IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v_id AND p.chave = d.chave);
  -- composição por omissão do protótipo (PK_DEF) para os níveis que faltarem
  INSERT INTO public.bmg_pacote_def (versao_id, organization_id, nivel, nome, modo, servicos, descricao)
  SELECT v_id, p_org, x.nivel, x.nivel, 'automatica', x.servicos, x.descricao
    FROM (VALUES ('Good',   ARRAY['S3']::text[],             'Facility Management e o serviço principal pedido.'),
                 ('Better', ARRAY['S3', 'S2']::text[],       'Facility Management e os dois primeiros serviços pedidos.'),
                 ('Best',   ARRAY['S3', 'S2', 'S4']::text[], 'Facility Management e todos os serviços pedidos.')) AS x(nivel, servicos, descricao)
   WHERE NOT EXISTS (SELECT 1 FROM public.bmg_pacote_def d WHERE d.versao_id = v_id AND d.nivel = x.nivel);
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_validar_metodo(p_versao uuid, p_nota text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v public.bmg_metodo_versoes%ROWTYPE;
  v_falta text;
BEGIN
  SELECT * INTO v FROM public.bmg_metodo_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.metodo.validar', v.organization_id, 'validar o Método BMG (Direção)');
  IF v.estado <> 'rascunho' THEN
    RAISE EXCEPTION 'BMG052: Esta versão já foi validada.' USING ERRCODE = '23514';
  END IF;
  -- F2g (20270163610000): os parâmetros com valor por omissão que faltem entram com esse valor (a versão fica completa)
  INSERT INTO public.bmg_metodo_parametros (versao_id, organization_id, chave, valor, demo)
  SELECT v.id, v.organization_id, d.chave, d.valor_omissao, v.demo FROM public.bmg_metodo_param_def d
   WHERE d.valor_omissao IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave = d.chave);
  SELECT string_agg(d.rotulo, ', ' ORDER BY d.grupo_ordem, d.ordem) INTO v_falta FROM public.bmg_metodo_param_def d
   WHERE NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave = d.chave);
  IF v_falta IS NOT NULL THEN
    RAISE EXCEPTION 'BMG053: Faltam parâmetros para validar: %.', v_falta USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.bmg_pacote_def WHERE versao_id = v.id) <> 3 THEN
    RAISE EXCEPTION 'BMG053: Falta a composição dos 3 pacotes.' USING ERRCODE = '23514';
  END IF;
  IF (SELECT valor FROM public.bmg_metodo_parametros WHERE versao_id = v.id AND chave = 'piso')
     > (SELECT valor FROM public.bmg_metodo_parametros WHERE versao_id = v.id AND chave = 'margemAlvo') THEN
    RAISE EXCEPTION 'BMG053: O piso de margem não pode ser maior do que a margem-alvo.' USING ERRCODE = '23514';
  END IF;
  -- F2g: em cada intervalo de controlo, o mínimo não pode passar o máximo
  SELECT string_agg(dmin.rotulo, ', ' ORDER BY dmin.ordem) INTO v_falta
    FROM public.bmg_metodo_param_def dmin
    JOIN public.bmg_metodo_param_def dmax ON dmax.chave = left(dmin.chave, -3) || 'Max'
    JOIN public.bmg_metodo_parametros pmin ON pmin.versao_id = v.id AND pmin.chave = dmin.chave
    JOIN public.bmg_metodo_parametros pmax ON pmax.versao_id = v.id AND pmax.chave = dmax.chave
   WHERE dmin.chave LIKE 'ctl%Min' AND pmin.valor > pmax.valor;
  IF v_falta IS NOT NULL THEN
    RAISE EXCEPTION 'BMG053: Intervalos de controlo com o mínimo acima do máximo: %.', v_falta USING ERRCODE = '23514';
  END IF;

  UPDATE public.bmg_metodo_versoes SET estado = 'substituida', substituida_em = now(), updated_by = auth.uid()
   WHERE organization_id = v.organization_id AND estado = 'validada';
  UPDATE public.bmg_metodo_versoes
     SET estado = 'validada', validado_em = now(), validado_por = auth.uid(),
         validado_por_nome = coalesce(public.bmg_nome_utilizador(), 'Direção'),
         nota = coalesce(nullif(btrim(p_nota), ''), nota), updated_by = auth.uid()
   WHERE id = v.id;
  RETURN public.bmg_metodo_versao_json(v.id);
END;
$function$;

-- ==============================================================================
-- 4. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  r record;
BEGIN
  -- os indicadores são só aviso: tudo o resto do cálculo fica igual, lead a lead
  FOR r IN SELECT o.numero, a.calc AS antes, public.bmg_op_calcular(a.id) AS depois
             FROM t_f2g2_antes a JOIN public.bmg_oportunidades o ON o.id = a.id LOOP
    IF (r.antes - 'calculado_em') IS DISTINCT FROM (r.depois - 'calculado_em' - 'controlo') THEN
      RAISE EXCEPTION 'V1: o cálculo da lead % mudou (fora do «controlo»).', r.numero;
    END IF;
    IF coalesce((r.depois ->> 'disponivel')::boolean, false) <> (r.depois ? 'controlo') THEN
      RAISE EXCEPTION 'V1: lead % sem «controlo» no cálculo.', r.numero;
    END IF;
  END LOOP;
  -- versões validadas/substituídas intocadas
  IF EXISTS (SELECT 1 FROM t_f2g2_validadas t
              WHERE t.h IS DISTINCT FROM (SELECT md5(string_agg(p.chave || '=' || p.valor, ',' ORDER BY p.chave))
                                            FROM public.bmg_metodo_parametros p WHERE p.versao_id = t.versao_id)) THEN
    RAISE EXCEPTION 'V2: uma versão validada do Método mudou.';
  END IF;
  -- os custos não chegam a quem não os vê
  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades o,
                    LATERAL jsonb_array_elements(public.bmg_op_calc_publico(public.bmg_op_calcular(o.id), false) #> '{controlo,servicos}') s,
                    LATERAL jsonb_array_elements(s -> 'indicadores') i
              WHERE (i ->> 'custo')::boolean) THEN
    RAISE EXCEPTION 'V3: indicadores de custo visíveis sem bmg.custos.ver.';
  END IF;
  IF (SELECT count(*) FROM public.bmg_metodo_param_def) <> 34 THEN RAISE EXCEPTION 'V4: catálogo sem os 34 parâmetros.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_metodo_versoes v WHERE v.estado = 'rascunho'
               AND (SELECT count(*) FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave LIKE 'ctl%') <> 13) THEN
    RAISE EXCEPTION 'V4: um rascunho ficou sem os intervalos de controlo.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_op_ctl_indicador(text, text, numeric, text, numeric, numeric, boolean, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V5: privilégios a mais.';
  END IF;
END;
$verificar$;

COMMIT;
