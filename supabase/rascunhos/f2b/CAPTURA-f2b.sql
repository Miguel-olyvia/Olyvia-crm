-- ==============================================================================
-- CAPTURA-f2b.sql — fotografia do que as RPC das leads devolvem, para provar que a F2b não muda resultados.
-- SÓ LEITURA: corre em BEGIN … ROLLBACK (as simulações de escrita também são desfeitas).
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. Corre-se ANTES da F2b, dentro do ENSAIO-f2b (depois das 3 migrações, na
-- mesma transação) e DEPOIS de aplicada. Compara-se o JSON (ids e horas mascarados) com compara-f2b.py.
-- Quem: o administrador de sistema mais antigo da BMGest (o autor da DEMO-f2), personificado.
-- Para cada lead: bmg_ler_lead, bmg_ler_orcamento e, como dono (internas), bmg_op_ficha_itens, bmg_op_checklist_estado (icp/sql), bmg_op_bloqueios
-- para as etapas 0–10, bmg_op_calcular e bmg_op_card_json; e bmg_ler_leads da empresa.
-- Simulações (cada uma num sub-bloco desfeito no fim): apresentar a proposta (congelamento na R2), fechar como ganha
-- (edifício, contratos e equipamentos do levantamento), e as escritas pelas RPC antigas: ficha de levantamento completa,
-- diagnóstico, ICP e SQL — cada uma seguida da leitura da lead e de «avançar».
-- ==============================================================================
BEGIN;

CREATE TEMP TABLE t_cap (chave text PRIMARY KEY, r jsonb) ON COMMIT DROP;
GRANT ALL ON t_cap TO authenticated;

DO $cap$
DECLARE
  v_org uuid;
  v_actor uuid;
  o record;
  j jsonb;
  v_det text;
  v_id uuid;
  n integer;
  -- uma ficha completa (todas as partes), no formato das RPC antigas
  k_ficha constant jsonb := '{
    "oper": {"utilizadores": 210, "dias": 5, "wc": 14, "cestos": 60, "contentores": 6, "garagem_m2": 850.5, "alcatifa_m2": 120, "distancia_km": 12.345},
    "fm_reporting": "  Relatório mensal e reunião trimestral  ",
    "conc": {"postos": 2, "horas_dia": 12.25, "dias_semana": 7, "seguranca_noturna": "true"},
    "trans": {"nivel": "Premium", "janelas": "Das 7h às 9h", "fronteira": "Cobertura e fachadas do senhorio"},
    "zonas": [{"zona": "Receção", "area_m2": 180.255, "cenario": 2, "vezes_semana": 5},
              {"zona": "Escritórios", "area_m2": 1200, "cenario": "1", "vezes_semana": 3.04},
              {"zona": "Obra", "area_m2": 90, "cenario": 3, "vezes_semana": 1}],
    "fm_tarefas": [{"tarefa": "Vistorias ao edifício", "vezes_ano": 12, "horas": 3},
                   {"tarefa": "Relatórios mensais", "vezes_ano": 12, "horas": 2.5}],
    "sistemas": [{"sistema": "elevadores", "existe": "sim", "unidades": 3, "executa": "subcontrato", "visitas_ano": 12, "horas_visita": 2, "euro_visita": 95.5},
                 {"sistema": "extintores", "existe": "sim", "unidades": 30, "executa": "bm24", "visitas_ano": 1, "horas_visita": 0.25, "euro_visita": null},
                 {"sistema": "uta", "existe": "sim", "unidades": 2, "executa": "BM24", "visitas_ano": 4, "horas_visita": 3},
                 {"sistema": "gas", "existe": "nao"},
                 {"sistema": "pt", "existe": ""}],
    "fotos": [{"caminho": "x/1.jpg", "legenda": "Fachada"}, {"caminho": null, "legenda": " Garagem "}]}';
BEGIN
  SELECT o2.id INTO STRICT v_org FROM public.anew_organizations o2 JOIN public.org_perfil p ON p.organization_id = o2.id
   WHERE o2.name ILIKE 'BMGest,%' AND o2.deleted_at IS NULL AND p.tipo_negocio = 'gestao_fm';
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles ro ON ro.id = m.role_id
   WHERE m.organization_id = v_org AND m.status = 'active' AND ro.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  INSERT INTO t_cap VALUES ('ler_leads', public.bmg_ler_leads(v_org, '{}'::jsonb));
  FOR o IN SELECT id, numero FROM public.bmg_oportunidades ORDER BY numero LOOP
    INSERT INTO t_cap VALUES (o.numero, jsonb_build_object(
      'ler_lead', public.bmg_ler_lead(o.id),
      'ler_orcamento', public.bmg_ler_orcamento(o.id)));
  END LOOP;
  -- funções internas (sem EXECUTE para authenticated): como o dono
  EXECUTE 'RESET ROLE';
  FOR o IN SELECT id, numero FROM public.bmg_oportunidades ORDER BY numero LOOP
    UPDATE t_cap SET r = r || jsonb_build_object(
      'ficha', public.bmg_op_ficha_itens(o.id),
      'icp', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql', public.bmg_op_checklist_estado(o.id, 'sql'),
      'bloqueios', (SELECT jsonb_agg(public.bmg_op_bloqueios(o.id, k) ORDER BY k) FROM generate_series(0, 10) k),
      'calculo', public.bmg_op_calcular(o.id),
      'cartao', public.bmg_op_card_json(o.id)) WHERE chave = o.numero;
  END LOOP;
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- ------------------------------------------------------------------ simulações (cada uma desfeita)
  -- S1 congelamento na R2: apresentar a proposta da Entrecampos
  SELECT id INTO v_id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Escritórios Entrecampos';
  BEGIN
    j := jsonb_build_object('apresentar', public.bmg_apresentar_proposta(v_id));
    j := j || jsonb_build_object('ler_lead', public.bmg_ler_lead(v_id), 'ler_orcamento', public.bmg_ler_orcamento(v_id));
    EXECUTE 'RESET ROLE';
    j := j || jsonb_build_object('congelado', (SELECT jsonb_agg(c.calculo) FROM public.bmg_op_orcamentos c WHERE c.oportunidade_id = v_id));
    RAISE EXCEPTION 'SIM' USING DETAIL = j::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    INSERT INTO t_cap VALUES ('S1_apresentar', CASE WHEN SQLERRM = 'SIM' THEN v_det::jsonb ELSE to_jsonb('ERRO ' || SQLERRM) END);
  END;

  -- S2 lead ganha com Manutenção: Torre Picoas (avançar até Fecho e fechar)
  SELECT id INTO v_id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Torre Picoas Corporate';
  BEGIN
    j := '{"avancar": []}'::jsonb;
    n := 0;
    WHILE (SELECT etapa FROM public.bmg_oportunidades WHERE id = v_id) <> 'fecho' AND n < 5 LOOP
      j := jsonb_set(j, '{avancar}', (j -> 'avancar') || jsonb_build_array(public.bmg_avancar_lead(v_id)));
      n := n + 1;
    END LOOP;
    j := j || jsonb_build_object('fechar', public.bmg_fechar_lead(v_id, 'ganha', '{"motivo": "captura"}'::jsonb),
                                 'ler_lead', public.bmg_ler_lead(v_id));
    EXECUTE 'RESET ROLE';
    j := j || jsonb_build_object(
      'equipamentos', (SELECT jsonb_agg(jsonb_build_object('nome', e.nome, 'tipo', e.tipo, 'espaco', s.tipo, 'proxima_revisao', e.proxima_revisao,
                                                           'visitas_ano', e.visitas_ano, 'subcontratado', e.subcontratado,
                                                           'custo_visita', e.custo_visita, 'notas', e.notas) ORDER BY e.nome)
                         FROM public.bmg_equipamentos e LEFT JOIN public.bmg_espacos s ON s.id = e.espaco_id
                        WHERE e.edificio_id = (SELECT edificio_id FROM public.bmg_oportunidades WHERE id = v_id)),
      'edificio', (SELECT jsonb_build_object('nivel', e.nivel, 'concierge', e.concierge, 'nome', e.nome)
                     FROM public.bmg_edificios e WHERE e.id = (SELECT edificio_id FROM public.bmg_oportunidades WHERE id = v_id)));
    RAISE EXCEPTION 'SIM' USING DETAIL = j::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    INSERT INTO t_cap VALUES ('S2_ganha', CASE WHEN SQLERRM = 'SIM' THEN v_det::jsonb ELSE to_jsonb('ERRO ' || SQLERRM) END);
  END;

  -- S3 ficha completa pela RPC antiga na lead em visita (Parque Empresarial Oeiras: S2+S3+S4)
  SELECT id INTO v_id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Parque Empresarial Oeiras';
  BEGIN
    j := jsonb_build_object('guardar', public.bmg_guardar_levantamento(v_id, k_ficha));
    j := j || jsonb_build_object('ler_lead', public.bmg_ler_lead(v_id));
    -- apagar partes: zonas vazias, um campo a null, reescrever sistemas
    j := j || jsonb_build_object('guardar2', public.bmg_guardar_levantamento(v_id,
      '{"zonas": [], "oper": {"wc": null}, "trans": {"janelas": "  "}, "sistemas": [{"sistema": "elevadores", "existe": "nao"}]}'::jsonb));
    j := j || jsonb_build_object('ler_lead2', public.bmg_ler_lead(v_id) -> 'levantamento');
    RAISE EXCEPTION 'SIM' USING DETAIL = j::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    INSERT INTO t_cap VALUES ('S3_levantamento', CASE WHEN SQLERRM = 'SIM' THEN v_det::jsonb ELSE to_jsonb('ERRO ' || SQLERRM) END);
  END;

  -- S3b a mesma ficha na Hotel Baixa (visita já feita): cálculo e avançar para Diagnóstico
  SELECT id INTO v_id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Hotel Baixa 21';
  BEGIN
    j := jsonb_build_object('guardar', public.bmg_guardar_levantamento(v_id, k_ficha));
    j := j || jsonb_build_object('avancar', public.bmg_avancar_lead(v_id), 'ler_lead', public.bmg_ler_lead(v_id));
    RAISE EXCEPTION 'SIM' USING DETAIL = j::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    INSERT INTO t_cap VALUES ('S3b_levantamento', CASE WHEN SQLERRM = 'SIM' THEN v_det::jsonb ELSE to_jsonb('ERRO ' || SQLERRM) END);
  END;

  -- S4 diagnóstico pela RPC antiga (Embaixada Lapa): incompleto → avançar bloqueia; completo → avança
  SELECT id INTO v_id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Embaixada Lapa';
  BEGIN
    PERFORM public.bmg_guardar_lead(jsonb_build_object('id', v_id, 'diag_problemas', '  Limpeza irregular  ', 'diag_solucao', '', 'diag_resultado', null));
    j := jsonb_build_object('avancar1', public.bmg_avancar_lead(v_id), 'diag1', public.bmg_ler_lead(v_id) -> 'diagnostico');
    PERFORM public.bmg_guardar_lead(jsonb_build_object('id', v_id, 'diag_solucao', 'Plano FM', 'diag_resultado', 'Menos queixas'));
    j := j || jsonb_build_object('avancar2', public.bmg_avancar_lead(v_id), 'ler_lead', public.bmg_ler_lead(v_id));
    RAISE EXCEPTION 'SIM' USING DETAIL = j::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    INSERT INTO t_cap VALUES ('S4_diagnostico', CASE WHEN SQLERRM = 'SIM' THEN v_det::jsonb ELSE to_jsonb('ERRO ' || SQLERRM) END);
  END;

  -- S5 ICP e SQL pela RPC antiga (Clínica Saldanha, em Entrada)
  SELECT id INTO v_id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Clínica Saldanha 12';
  BEGIN
    j := jsonb_build_object('icp1', public.bmg_responder_checklist(v_id, 'icp', '{"nicho": "sim", "dimensao": "sim", "necessidade": "nao"}'::jsonb));
    j := j || jsonb_build_object('avancar1', public.bmg_avancar_lead(v_id));
    j := j || jsonb_build_object('icp2', public.bmg_responder_checklist(v_id, 'icp',
      '{"necessidade": "sim", "localizacao": "sim", "contacto": "sim"}'::jsonb));
    j := j || jsonb_build_object('avancar2', public.bmg_avancar_lead(v_id));
    j := j || jsonb_build_object('sql1', public.bmg_responder_checklist(v_id, 'sql', '{"decisao": "sim", "urgencia": "nao", "decisor": ""}'::jsonb));
    j := j || jsonb_build_object('ler_lead', public.bmg_ler_lead(v_id));
    RAISE EXCEPTION 'SIM' USING DETAIL = j::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    INSERT INTO t_cap VALUES ('S5_icp_sql', CASE WHEN SQLERRM = 'SIM' THEN v_det::jsonb ELSE to_jsonb('ERRO ' || SQLERRM) END);
  END;

  -- S6 orçamento: mudar o nível e os serviços da lead em Orçamento (Arroios) e recalcular
  SELECT id INTO v_id FROM public.bmg_oportunidades WHERE nome = '[DEMO] Residência de Estudantes Arroios';
  BEGIN
    j := jsonb_build_object('guardar', public.bmg_guardar_levantamento(v_id, '{"trans": {"nivel": "Luxury"}, "conc": {"seguranca_noturna": false}}'::jsonb));
    j := j || jsonb_build_object('ler_orcamento', public.bmg_ler_orcamento(v_id), 'ler_lead', public.bmg_ler_lead(v_id));
    RAISE EXCEPTION 'SIM' USING DETAIL = j::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    INSERT INTO t_cap VALUES ('S6_orcamento', CASE WHEN SQLERRM = 'SIM' THEN v_det::jsonb ELSE to_jsonb('ERRO ' || SQLERRM) END);
  END;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END;
$cap$;

SELECT encode(convert_to((SELECT jsonb_object_agg(chave, r) FROM t_cap)::text, 'UTF8'), 'base64') AS captura;

ROLLBACK;
