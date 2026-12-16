-- ==============================================================================
-- REVERTER-f2g.sql — desfaz 20270163610000 e 20270163600000 (F2g: indicadores de controlo e nível único)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal. Depois, apagar as 2 linhas de schema_migrations
-- (está no fim, dentro da mesma transação).
-- Correr ANTES APAGAR-demo-f2g.sql se também for para repor as fichas [DEMO] (precisa da sincronização para repor o nível).
-- O que faz:
--  · repõe BYTE A BYTE as 6 funções como estavam vivas a 16/12/2026 antes da F2g (bmg_op_calcular, bmg_fechar_lead,
--    bmg_op_calc_publico, bmg_metodo_versao_json, bmg_criar_versao_metodo, bmg_validar_metodo) e confirma os md5;
--  · apaga os gatilhos de sincronização do nível e as funções novas (bmg_op_trg_nivel_*, bmg_op_ctl_indicador);
--  · apaga os 13 parâmetros ctl* (das versões e do catálogo) e a coluna valor_omissao;
--  · devolve às leads alinhadas o nível que tinham (só se ainda estiver no valor do alinhamento); os preços não mudam,
--    porque o cálculo antigo volta a ler o nível da ficha. O histórico fica (não se apaga histórico).
-- Guardas: as funções têm de estar como a F2g as deixou (md5); senão aborta (alguém as mudou depois: rever à mão).
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF md5(pg_get_functiondef('public.bmg_op_calcular(uuid, uuid)'::regprocedure)) <> 'ae5095af06060ff1e8991f3a9d68e29b'
     OR md5(pg_get_functiondef('public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure)) <> '132a5fc5191e729ebbeecc168a5027a7'
     OR md5(pg_get_functiondef('public.bmg_op_calc_publico(jsonb, boolean)'::regprocedure)) <> 'ea8d2a30eea14f39d91ba5232c4a3b45'
     OR md5(pg_get_functiondef('public.bmg_metodo_versao_json(uuid)'::regprocedure)) <> 'f0925984866557faa1d81aa7b8d21af4'
     OR md5(pg_get_functiondef('public.bmg_criar_versao_metodo(uuid, uuid, text)'::regprocedure)) <> '59df0b0113b138f5be7792945fd983e1'
     OR md5(pg_get_functiondef('public.bmg_validar_metodo(uuid, text)'::regprocedure)) <> '244eee0fcf0af5e6f81873ea4c45191d' THEN
    RAISE EXCEPTION 'R1: as funções não estão como a F2g as deixou: rever à mão.';
  END IF;
END;
$guardas$;

DROP TRIGGER trg_bmg_op_respostas_40_nivel_lead ON public.bmg_op_respostas;
DROP TRIGGER trg_bmg_oportunidades_40_nivel_ficha ON public.bmg_oportunidades;
DROP FUNCTION public.bmg_op_trg_nivel_da_ficha();
DROP FUNCTION public.bmg_op_trg_nivel_para_ficha();

-- níveis das leads antes do alinhamento (16/12/2026): todas estavam em Standard
UPDATE public.bmg_oportunidades o SET nivel = 'Standard'
 WHERE o.numero IN ('LD-2026-0001', 'LD-2026-0007', 'LD-2026-0009', 'LD-2026-0010', 'LD-2026-0011', 'LD-2026-0013', 'LD-2026-0014')
   AND o.demo AND o.nivel = 'Premium';

COMMENT ON COLUMN public.bmg_levantamentos.nivel IS NULL;
COMMENT ON COLUMN public.bmg_oportunidades.nivel IS NULL;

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

CREATE OR REPLACE FUNCTION public.bmg_fechar_lead(p_id uuid, p_resultado text, p_dados jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
  v_aceite public.bmg_op_publicacoes%ROWTYPE;
  v_nivel text;
  v_prev jsonb;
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
    -- F2d: o pacote do ganho = o indicado, senão o aceite pelo cliente no portal, senão o congelado
    SELECT * INTO v_aceite FROM public.bmg_op_publicacoes pb WHERE pb.proposta_id = v_pr.id AND pb.estado = 'aceite'
     ORDER BY pb.decidida_em DESC LIMIT 1;
    v_nivel := coalesce(nullif(p ->> 'pacote', ''), v_aceite.pacote_aceite, v_orc.pacote_escolhido);
    IF v_nivel NOT IN ('Good', 'Better', 'Best') THEN
      RAISE EXCEPTION 'BMG005: pacote inválido (Good, Better ou Best).' USING ERRCODE = '22023';
    END IF;
    v_esc := (SELECT pk FROM jsonb_array_elements(v_orc.calculo -> 'pacotes') pk WHERE pk ->> 'nivel' = v_nivel);
    IF v_nivel = v_orc.pacote_escolhido THEN
      IF NOT coalesce((v_orc.calculo ->> 'controlo_verde')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
          'texto', 'O pacote escolhido tem de estar verde.');
      END IF;
    ELSIF NOT coalesce((v_esc ->> 'verde')::boolean, false) OR coalesce((v_esc ->> 'preco_mensal')::numeric, 0) <= 0 THEN
      b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
        'texto', 'O pacote ' || v_nivel || ' não está verde no orçamento congelado: só se ganha com um pacote verde.');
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

  v_ss := ARRAY(SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s);
  v_prev := CASE WHEN v_nivel = v_orc.pacote_escolhido THEN v_orc.calculo -> 'contratos_previstos'
                 ELSE public.bmg_op_contratos_pacote(v_orc.calculo, v_nivel, o.organization_id) END;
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
  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(v_prev, '[]'::jsonb)) LOOP
    v_ct := public.bmg_contrato_criar(jsonb_build_object(
              'edificio_id', v_ed, 'organization_id', x ->> 'organization_id', 'servico_codigo', x ->> 'servico_codigo',
              'valor_mensal_inicial', (x ->> 'valor_mensal')::numeric, 'inicio', v_inicio, 'duracao_meses', 12,
              'renovacao_automatica', true, 'aviso_denuncia_dias', 60, 'estado', 'ativo',
              'sla_urgente_h', (x ->> 'sla_urgente_h')::integer, 'sla_normal_h', (x ->> 'sla_normal_h')::integer,
              'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.5,
              'notas', 'Pacote ' || v_nivel || ' da proposta da lead ' || o.numero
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
  PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead ganha (pacote ' || v_nivel
    || CASE WHEN v_aceite.id IS NULL THEN ''
            WHEN v_aceite.pacote_aceite = v_nivel THEN ', aceite pelo cliente no portal a ' || to_char(v_aceite.decidida_em AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY')
            ELSE '; no portal o cliente aceitou o ' || v_aceite.pacote_aceite END
    || '): edifício, ' || jsonb_array_length(v_cts) || ' contratos'
    || CASE WHEN v_eq > 0 THEN ', ' || v_eq || ' equipamentos' ELSE '' END
    || ', reunião de arranque a ' || to_char(public.bmg_hoje() + 7, 'DD/MM/YYYY') || ' e avaliação aos 3 meses criados');
  RETURN jsonb_build_object('ok', true, 'resultado', 'ganha', 'bloqueios', '[]'::jsonb, 'edificio_id', v_ed,
                            'contratos', v_cts, 'equipamentos', v_eq, 'pacote', v_nivel,
                            'pacote_aceite_portal', v_aceite.pacote_aceite,
                            'arranque_em', public.bmg_hoje() + 7, 'avaliacao_em', public.bmg_hoje() + 90);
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
                                                                'valor', p.valor)
                                             ORDER BY d.grupo_ordem, d.ordem), '[]'::jsonb)
                     FROM public.bmg_metodo_param_def d
                     LEFT JOIN public.bmg_metodo_parametros p ON p.versao_id = v.id AND p.chave = d.chave),
    'em_falta', (SELECT count(*) FROM public.bmg_metodo_param_def d
                  WHERE NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave = d.chave)),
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

DROP FUNCTION public.bmg_op_ctl_indicador(text, text, numeric, text, numeric, numeric, boolean, integer);
DELETE FROM public.bmg_metodo_parametros WHERE chave LIKE 'ctl%';
DELETE FROM public.bmg_metodo_param_def WHERE chave LIKE 'ctl%';
ALTER TABLE public.bmg_metodo_param_def DROP CONSTRAINT bmg_metodo_param_def_omissao;
ALTER TABLE public.bmg_metodo_param_def DROP COLUMN valor_omissao;

DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270163600000', '20270163610000');

DO $verificar$
BEGIN
  IF md5(pg_get_functiondef('public.bmg_op_calcular(uuid, uuid)'::regprocedure)) <> '187d7bca60c252967a0940730ffaf576'
     OR md5(pg_get_functiondef('public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure)) <> '1564ca8c729e2b4353e4269488f50978'
     OR md5(pg_get_functiondef('public.bmg_op_calc_publico(jsonb, boolean)'::regprocedure)) <> '7448e6809b60fa3a5d66ec0b3976707c'
     OR md5(pg_get_functiondef('public.bmg_metodo_versao_json(uuid)'::regprocedure)) <> '613f2d0437f5ba10bcf001e4094e6b55'
     OR md5(pg_get_functiondef('public.bmg_criar_versao_metodo(uuid, uuid, text)'::regprocedure)) <> '3f3dd0960a10cccaa5a10d36b7ac92bb'
     OR md5(pg_get_functiondef('public.bmg_validar_metodo(uuid, text)'::regprocedure)) <> '1b32533a16733a3563d902040c45f922' THEN
    RAISE EXCEPTION 'V1: as funções repostas não ficaram byte a byte iguais.';
  END IF;
  IF (SELECT count(*) FROM public.bmg_metodo_param_def) <> 21 THEN RAISE EXCEPTION 'V2: catálogo sem os 21 parâmetros.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades o, LATERAL public.bmg_op_calcular(o.id) c WHERE c ? 'controlo') THEN
    RAISE EXCEPTION 'V3: o cálculo ainda devolve «controlo».';
  END IF;
END;
$verificar$;

COMMIT;
