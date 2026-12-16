-- ==============================================================================
-- POS-f3.sql — verificação da Fase 3 BMG depois de aplicada (e da DEMO-f3.sql). SÓ LEITURA: corre em BEGIN … ROLLBACK.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. Como TESTE-bmg-fase1.sql, associa DENTRO da transação (desfeito no ROLLBACK)
-- contas de teste só da nike aos papéis BMG: financeiro_bmg (BMGest), gestor_fm (BMGest), responsavel_bm24 (BM24),
-- tecnico_de_concierge e responsavel_bmconcierge (BMConcierge) e responsavel_bmclean (BMClean, para comparar).
-- 16/12: a BMConcierge é empresa (20270162500000/510000) e a demonstração de concierge passou para ela
-- (MOVER-demo-bmconcierge.sql): a BMGest fica com 3 contratos (S1), a BMConcierge com 2 (S4) e 3 ocorrências.
-- Devolve UMA linha: objetos (tabelas, RLS, funções, cron, versões registadas) e o resultado de cada verificação (ok/falhou).
-- ==============================================================================
BEGIN;

CREATE TEMP TABLE t_pos (ord serial, teste text, ok boolean, detalhe text) ON COMMIT DROP;

DO $pos$
DECLARE
  k_fin constant uuid := '460560eb-0b48-4d25-b5ed-97c61f68a963';   -- só nike → financeiro_bmg (BMGest) nesta transação
  k_fm  constant uuid := 'c49d5947-f11d-4115-94c2-7008714b2f63';   -- só nike → gestor_fm (BMGest)
  k_r24 constant uuid := '37069e32-c4ce-47f1-f42f-9e2a89eb92a3';   -- só nike → responsavel_bm24 (BM24)
  k_tcc constant uuid := '1789ba16-df73-4bd8-8556-41ef56f74320';   -- só nike → tecnico_de_concierge (BMConcierge)
  k_rcc constant uuid := '1a57d648-ce51-49f7-bed9-b36bd868e659';   -- só nike → responsavel_bmconcierge (BMConcierge)
  k_rcl constant uuid := '007a341a-4bce-9626-1efa-4593c7804ea7';   -- só nike → responsavel_bmclean (BMClean)
  v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_conc uuid; v_rep uuid; v_tor uuid; v_mud uuid; v_oc_conc uuid;
  r6 jsonb; r7 jsonb; v_n3 bigint; v_n4 bigint; v_wh_conc text; v_wh_cl text; v_err2 text; v_err3 text;
  r1 jsonb; r2 jsonb; r3 jsonb; r4 jsonb; r5 jsonb; v_n bigint; v_n2 bigint; v_err text; v_av uuid; v_admin uuid;
BEGIN
  SELECT id INTO STRICT v_bmgest  FROM public.anew_organizations WHERE name ILIKE 'BMGest,%'  AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bm24    FROM public.anew_organizations WHERE name ILIKE 'BM24,%'    AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bmclean FROM public.anew_organizations WHERE name ILIKE 'BMClean,%' AND deleted_at IS NULL;
  SELECT organization_id INTO STRICT v_conc FROM public.org_perfil WHERE tipo_negocio = 'concierge';
  SELECT id INTO STRICT v_mud FROM public.anew_organizations WHERE name = 'Mudelar';
  SELECT id INTO STRICT v_tor FROM public.bmg_edificios WHERE demo AND nome = 'Torre Oriente D. João II';
  SELECT id INTO STRICT v_oc_conc FROM public.bmg_ocorrencias WHERE demo AND organization_id = v_conc AND edificio_id = v_tor;
  SELECT id INTO STRICT v_rep FROM public.bmg_edificios WHERE demo AND nome = 'Edifício República 50';
  SELECT a.id INTO STRICT v_av FROM public.bmg_avencas a WHERE a.demo AND a.organization_id = v_bm24 AND a.edificio_id = v_rep
     AND a.estado = 'por_faturar' ORDER BY a.mes LIMIT 1;
  SELECT u.auth_user_id INTO STRICT v_admin FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles r ON r.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND r.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;

  IF EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id JOIN public.anew_organizations o ON o.id = m.organization_id
              WHERE u.auth_user_id IN (k_fin, k_fm, k_r24, k_tcc, k_rcc, k_rcl) AND o.name <> 'nike') THEN
    RAISE EXCEPTION 'As contas de teste já não são só da nike: escolher outras.';
  END IF;
  INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status)
  SELECT u.id, x.org, r.id, 'active'
    FROM (VALUES (k_fin, v_bmgest, 'financeiro_bmg'), (k_fm, v_bmgest, 'gestor_fm'), (k_r24, v_bm24, 'responsavel_bm24'),
                 (k_tcc, v_conc, 'tecnico_de_concierge'), (k_rcc, v_conc, 'responsavel_bmconcierge'), (k_rcl, v_bmclean, 'responsavel_bmclean')) AS x(uid, org, code)
    JOIN public.anew_users u ON u.auth_user_id = x.uid
    JOIN public.anew_roles r ON r.organization_id = x.org AND r.code = x.code AND r.deleted_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P00 6 associações de teste (só nesta transação)', v_n = 6, v_n::text);

  -- ---------------------------------------------------------------- Financeiro BMG (BMGest)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', k_fin, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r1 := public.bmg_ler_contratos(v_bmgest, '{}'::jsonb);
  r2 := public.bmg_ler_contratos(v_bmgest, '{"estado":"todos"}'::jsonb);
  r3 := public.bmg_ler_faturacao(v_bmgest, DATE '2026-12-01');
  r4 := public.bmg_ler_faturas(v_bmgest, '{}'::jsonb);
  SELECT count(*) INTO v_n FROM public.bmg_contratos;
  EXECUTE 'RESET ROLE';
  -- ocorrências: como o administrador de sistema (o financeiro não tem bmg.ocorrencias.ver)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r5 := public.bmg_ler_ocorrencias(v_bmgest, '{"estado":"todas"}'::jsonb, 200, 0);
  EXECUTE 'RESET ROLE';
  INSERT INTO t_pos (teste, ok, detalhe) VALUES
    ('P01 financeiro: contratos vigentes = 12 das 4 empresas, pode criar', (r1 ->> 'total')::int = 12 AND (r1 ->> 'pode_criar')::boolean
       AND (SELECT count(DISTINCT i ->> 'organization_id') FROM jsonb_array_elements(r1 -> 'itens') i) = 4,
       (r1 ->> 'total') || ' pode_criar=' || (r1 ->> 'pode_criar') || ' empresas='
       || (SELECT count(DISTINCT i ->> 'organization_id') FROM jsonb_array_elements(r1 -> 'itens') i)),
    ('P02 financeiro: todos = 13; KPI ativos 10, renovações 60 d 4, denunciados 1, propostas 1',
       (r2 ->> 'total')::int = 13 AND (r2 #>> '{kpis,ativos}')::int = 10 AND (r2 #>> '{kpis,renovacoes_60d}')::int = 4
       AND (r2 #>> '{kpis,denunciados}')::int = 1 AND (r2 #>> '{kpis,propostas}')::int = 1, (r2 -> 'kpis')::text),
    ('P03 financeiro: lista «Renovações a tratar» com 4', jsonb_array_length(r2 -> 'renovacoes') = 4, jsonb_array_length(r2 -> 'renovacoes')::text),
    ('P04 financeiro: faturação de dezembro = 10 avenças, pode editar', jsonb_array_length(r3 -> 'avencas') = 10 AND (r3 ->> 'pode_editar')::boolean,
       jsonb_array_length(r3 -> 'avencas') || ' kpis=' || (r3 -> 'kpis')::text || ' limite=' || coalesce(r3 ->> 'limite_faturacao', 'null')),
    ('P05 financeiro: extras — 1 por faturar (980 €) e o faturado com o n.º da fatura',
       (r3 #>> '{kpis,extras_por_faturar}')::int = 1
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(r3 -> 'extras') e WHERE e ->> 'fatura_numero' = 'FT DEMO-24/2026/203'),
       (r3 #>> '{kpis,extras_por_faturar}') || ' / ' || (r3 #>> '{kpis,extras_por_faturar_valor}')),
    ('P06 financeiro: 8 faturas registadas', (r4 ->> 'total')::int = 8, r4 ->> 'total'),
    ('P07 financeiro: estados de cobrança 5 pago, 1 parcial, 1 em atraso, 1 por vencer',
       (SELECT string_agg(s || '=' || n, ' ' ORDER BY s) FROM (SELECT i ->> 'estado_cobranca' s, count(*) n FROM jsonb_array_elements(r4 -> 'itens') i GROUP BY 1) z)
       = 'em_atraso=1 pago=5 parcial=1 por_vencer=1',
       (SELECT string_agg(s || '=' || n, ' ' ORDER BY s) FROM (SELECT i ->> 'estado_cobranca' s, count(*) n FROM jsonb_array_elements(r4 -> 'itens') i GROUP BY 1) z)),
    ('P08 ocorrências: OC-2026-0003 da BM24 mostra o extra faturado (FT DEMO-24/2026/203)',
       EXISTS (SELECT 1 FROM jsonb_array_elements(r5 -> 'itens') i WHERE i ->> 'extra_fatura_numero' = 'FT DEMO-24/2026/203'
                 AND (i ->> 'extra_faturado_valor')::numeric = 1450),
       'kpis=' || (r5 -> 'kpis')::text),
    ('P09 ocorrências: KPI extras por faturar já não conta o faturado (= 1)', (r5 #>> '{kpis,extras_por_faturar}')::int = 1, r5 #>> '{kpis,extras_por_faturar}'),
    ('P10 financeiro: RLS vê os 13 contratos', v_n = 13, v_n::text);

  -- ---------------------------------------------------------------- Gestor FM (BMGest): só contratos da BMGest com valores; prazos de todos sem valores
  PERFORM set_config('request.jwt.claims', json_build_object('sub', k_fm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r1 := public.bmg_ler_contratos(v_bmgest, '{"estado":"todos"}'::jsonb);
  r2 := public.bmg_ler_prazos_contratos(v_bmgest, NULL, NULL);
  r3 := public.bmg_ler_faturacao(v_bmgest, DATE '2026-12-01');
  SELECT count(*) INTO v_n FROM public.bmg_contratos;
  SELECT count(*) INTO v_n2 FROM public.bmg_faturas;
  v_err := NULL;
  BEGIN
    PERFORM public.bmg_gerar_avencas(v_bmgest, DATE '2026-12-01');
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  INSERT INTO t_pos (teste, ok, detalhe) VALUES
    ('P11 gestor FM: contratos = só os 3 da BMGest (S1), sem criar',
       (r1 ->> 'total')::int = 3 AND NOT (r1 ->> 'pode_criar')::boolean
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'itens') i WHERE (i ->> 'organization_id')::uuid <> v_bmgest),
       (r1 ->> 'total') || ' pode_criar=' || (r1 ->> 'pode_criar')),
    ('P12 gestor FM: prazos dos 11 em vigor das 4 empresas, sem valores',
       jsonb_array_length(r2) = 11 AND (SELECT count(DISTINCT i ->> 'empresa') FROM jsonb_array_elements(r2) i) = 4 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r2) i WHERE i ? 'valor_mensal' OR i ? 'valor_mensal_inicial'),
       jsonb_array_length(r2)::text || ' empresas=' || (SELECT string_agg(DISTINCT i ->> 'empresa', ',') FROM jsonb_array_elements(r2) i)),
    ('P13 gestor FM: faturação vazia', jsonb_array_length(r3 -> 'avencas') = 0 AND NOT (r3 ->> 'pode_editar')::boolean, (r3 -> 'kpis')::text),
    ('P14 gestor FM: RLS 3 contratos, 0 faturas', v_n = 3 AND v_n2 = 0, v_n || ' / ' || v_n2),
    ('P15 gestor FM: gerar avenças recusado', v_err LIKE 'BMG002%', coalesce(v_err, 'passou!'));

  -- ---------------------------------------------------------------- Responsável BM24: só leitura dos contratos da BM24; não regista faturas
  PERFORM set_config('request.jwt.claims', json_build_object('sub', k_r24, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r1 := public.bmg_ler_contratos(v_bm24, '{"estado":"todos"}'::jsonb);
  r3 := public.bmg_ler_faturacao(v_bm24, DATE '2026-12-01');
  v_err := NULL;
  BEGIN
    PERFORM public.bmg_registar_fatura(jsonb_build_object('edificio_id', v_rep, 'organization_id', v_bm24, 'numero', 'X-TESTE',
              'data_emissao', '2026-12-16', 'avencas', jsonb_build_array(v_av)));
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  INSERT INTO t_pos (teste, ok, detalhe) VALUES
    ('P16 responsável BM24: 4 contratos da BM24, todos sem editar',
       (r1 ->> 'total')::int = 4 AND NOT (r1 ->> 'pode_criar')::boolean
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'itens') i WHERE (i ->> 'pode_editar')::boolean OR (i ->> 'organization_id')::uuid <> v_bm24),
       (r1 ->> 'total') || ' pode_criar=' || (r1 ->> 'pode_criar')),
    ('P17 responsável BM24: faturação vazia', jsonb_array_length(r3 -> 'avencas') = 0, (r3 -> 'kpis')::text),
    ('P18 responsável BM24: registar fatura recusado (BMG002)', v_err LIKE 'BMG002%', coalesce(v_err, 'passou!'));


  -- ---------------------------------------------------------------- BMConcierge (16/12): igual à BMClean
  -- Responsável BMConcierge: contratos da empresa só de leitura; não cria contratos nem regista faturas
  PERFORM set_config('request.jwt.claims', json_build_object('sub', k_rcc, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r1 := public.bmg_ler_contratos(v_conc, '{"estado":"todos"}'::jsonb);
  r2 := public.bmg_ler_ocorrencias(v_conc, '{"estado":"todas"}'::jsonb, 200, 0);
  r3 := public.bmg_ler_carteira(v_conc, 200, 0);
  r4 := public.bmg_armazens_ocorrencia(v_oc_conc);
  SELECT count(*) INTO v_n FROM public.bmg_contratos;
  SELECT count(*) INTO v_n2 FROM public.bmg_avencas;
  SELECT count(*) INTO v_n3 FROM public.bmg_ocorrencias;
  SELECT count(*) FILTER (WHERE organization_id <> v_conc) INTO v_n4 FROM public.bmg_ocorrencias;
  SELECT coalesce(string_agg(DISTINCT organization_id::text, ','), '-') INTO v_wh_conc FROM public.warehouses;
  v_err := NULL;
  BEGIN
    PERFORM public.bmg_guardar_contrato(jsonb_build_object('edificio_id', v_tor, 'organization_id', v_conc, 'servico_codigo', 'S4',
              'valor_mensal_inicial', 1, 'estado', 'proposta'));
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  v_err2 := NULL;
  BEGIN
    PERFORM public.bmg_ligar_empresa(v_tor, v_bmclean, 'concierge');
  EXCEPTION WHEN OTHERS THEN v_err2 := SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  -- Responsável BMClean (comparação: o que a BMClean vê dos armazéns)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', k_rcl, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT coalesce(string_agg(DISTINCT organization_id::text, ','), '-') INTO v_wh_cl FROM public.warehouses;
  EXECUTE 'RESET ROLE';
  INSERT INTO t_pos (teste, ok, detalhe) VALUES
    ('P20 responsável BMConcierge: 2 contratos da BMConcierge (S4), todos sem editar, sem criar',
       (r1 ->> 'total')::int = 2 AND NOT (r1 ->> 'pode_criar')::boolean
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'itens') i
                        WHERE (i ->> 'pode_editar')::boolean OR (i ->> 'organization_id')::uuid <> v_conc),
       (r1 ->> 'total') || ' pode_criar=' || (r1 ->> 'pode_criar')),
    ('P21 responsável BMConcierge: RLS 2 contratos, 0 avenças (sem faturação)', v_n = 2 AND v_n2 = 0, v_n || ' / ' || v_n2),
    ('P22 responsável BMConcierge: criar contrato recusado (BMG002)', v_err LIKE 'BMG002%', coalesce(v_err, 'passou!')),
    ('P23 responsável BMConcierge: 3 ocorrências da BMConcierge (RPC e RLS), nenhuma de outra empresa',
       (r2 ->> 'total')::int = 3 AND v_n3 = 3 AND v_n4 = 0
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r2 -> 'itens') i WHERE (i ->> 'organization_id')::uuid <> v_conc),
       (r2 ->> 'total') || ' / RLS ' || v_n3 || ' / de outras ' || v_n4),
    ('P24 responsável BMConcierge: carteira = os 3 edifícios com portaria, serviço concierge',
       (r3 ->> 'total')::int = 3
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r3 -> 'itens') i WHERE NOT (i -> 'servicos') ? 'concierge'),
       (SELECT string_agg(i ->> 'nome', ', ' ORDER BY i ->> 'nome') FROM jsonb_array_elements(r3 -> 'itens') i)),
    ('P25 sem armazém central: armazéns da ocorrência vazios e o Inventário mostra o mesmo âmbito que à BMClean',
       r4 = '[]'::jsonb AND v_wh_conc NOT LIKE '%' || v_bmgest || '%' AND v_wh_cl NOT LIKE '%' || v_bmgest || '%'
       AND NOT EXISTS (SELECT 1 FROM unnest(string_to_array(v_wh_conc, ',')) x WHERE x <> '-' AND x::uuid NOT IN (v_conc))
       AND NOT EXISTS (SELECT 1 FROM unnest(string_to_array(v_wh_cl, ',')) x WHERE x <> '-' AND x::uuid NOT IN (v_bmclean)),
       'ocorrência=' || r4::text || ' BMConcierge vê=' || coalesce((SELECT string_agg(public.bmg_nome_curto(x::uuid), ',') FROM unnest(string_to_array(v_wh_conc, ',')) x WHERE x <> '-'), '-')
       || ' BMClean vê=' || coalesce((SELECT string_agg(public.bmg_nome_curto(x::uuid), ',') FROM unnest(string_to_array(v_wh_cl, ',')) x WHERE x <> '-'), '-')),
    ('P26 ligar a BMClean como concierge recusado (sem permissão na dona)', v_err2 IS NOT NULL, coalesce(v_err2, 'passou!'));

  -- Técnico de concierge: vê as ocorrências da BMConcierge nos edifícios onde presta serviço; não cria
  PERFORM set_config('request.jwt.claims', json_build_object('sub', k_tcc, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r1 := public.bmg_ler_ocorrencias(v_conc, '{"estado":"todas"}'::jsonb, 200, 0);
  r2 := public.bmg_ler_edificio(v_tor);
  r3 := public.bmg_ler_contratos(v_conc, '{"estado":"todos"}'::jsonb);
  SELECT count(*) INTO v_n FROM public.bmg_ocorrencias;
  SELECT count(*) INTO v_n2 FROM public.bmg_contratos;
  v_err := NULL;
  BEGIN
    PERFORM public.bmg_criar_ocorrencia(jsonb_build_object('edificio_id', v_tor, 'organization_id', v_conc, 'titulo', 'X-TESTE',
              'prioridade', 'baixa'));
  EXCEPTION WHEN OTHERS THEN v_err := SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  INSERT INTO t_pos (teste, ok, detalhe) VALUES
    ('P27 técnico de concierge: 3 ocorrências da BMConcierge (RPC e RLS)', (r1 ->> 'total')::int = 3 AND v_n = 3,
       (r1 ->> 'total') || ' / RLS ' || v_n),
    ('P28 técnico de concierge: ficha da Torre Oriente abre, serviço concierge, só as ocorrências da BMConcierge',
       r2 ? 'edificio' AND (r2 #> '{edificio,servicos}') ? 'concierge'
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(r2 -> 'ocorrencias', '[]'::jsonb)) i WHERE (i ->> 'organization_id')::uuid <> v_conc),
       'servicos=' || coalesce((r2 #> '{edificio,servicos}')::text, 'null') || ' ocorrencias_total=' || coalesce(r2 ->> 'ocorrencias_total', 'null')),
    ('P29 técnico de concierge: sem contratos (como o técnico de limpeza)', (r3 ->> 'total')::int = 0 AND v_n2 = 0, (r3 ->> 'total') || ' / ' || v_n2),
    ('P30 técnico de concierge: criar ocorrência recusado (BMG002)', v_err LIKE 'BMG002%', coalesce(v_err, 'passou!'));

  -- BMGest continua a ver tudo: administrador de sistema e gestor FM
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r1 := public.bmg_ler_carteira(v_bmgest, 200, 0);
  r2 := public.bmg_ler_ocorrencias(v_bmgest, '{"estado":"todas"}'::jsonb, 200, 0);
  r3 := public.bmg_ler_contratos(v_bmgest, '{"estado":"todos"}'::jsonb);
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', k_fm, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r6 := public.bmg_ler_ocorrencias(v_bmgest, '{"estado":"todas"}'::jsonb, 200, 0);
  SELECT count(*) FILTER (WHERE organization_id = v_conc) INTO v_n FROM public.bmg_ocorrencias;
  r7 := public.bmg_ler_edificio(v_tor);
  EXECUTE 'RESET ROLE';
  INSERT INTO t_pos (teste, ok, detalhe) VALUES
    ('P31 administrador: carteira 5 edifícios, 19 ocorrências, 13 contratos (das 4 empresas)',
       (r1 ->> 'total')::int = 5 AND (r2 ->> 'total')::int = 19 AND (r3 ->> 'total')::int = 13,
       (r1 ->> 'total') || ' / ' || (r2 ->> 'total') || ' / ' || (r3 ->> 'total')),
    ('P32 gestor FM: continua a ver as 19 ocorrências dos seus edifícios, 3 delas da BMConcierge (RLS)',
       (r6 ->> 'total')::int = 19 AND v_n = 3, (r6 ->> 'total') || ' / BMConcierge ' || v_n),
    ('P33 gestor FM: a ficha da Torre Oriente lista a BMConcierge como empresa ligada (concierge)',
       EXISTS (SELECT 1 FROM jsonb_array_elements(r7 -> 'empresas') x WHERE (x ->> 'org_id')::uuid = v_conc AND x ->> 'papel' = 'concierge'),
       (SELECT string_agg(x ->> 'nome_curto' || ':' || (x ->> 'papel'), ', ') FROM jsonb_array_elements(r7 -> 'empresas') x)),
    ('P34 regras: S4 só na BMConcierge', public.bmg_servico_da_empresa('S4', v_conc) AND NOT public.bmg_servico_da_empresa('S4', v_bmgest), '');

  -- ---------------------------------------------------------------- Mudelar: conta só da Mudelar não vê nada
  PERFORM set_config('request.jwt.claims', json_build_object('sub', '38519017-6ac9-4712-a80a-300a70e9d4e8', 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  r1 := public.bmg_ler_contratos(v_mud, '{"estado":"todos"}'::jsonb);
  SELECT count(*) INTO v_n FROM public.bmg_contratos;
  SELECT count(*) INTO v_n2 FROM public.bmg_avencas;
  r2 := public.bmg_ler_contratos(v_conc, '{"estado":"todos"}'::jsonb);
  SELECT count(*) INTO v_n3 FROM public.bmg_ocorrencias WHERE organization_id = v_conc;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES
    ('P19 Mudelar/comercial: 0 contratos (RPC e RLS), 0 avenças', (r1 ->> 'total')::int = 0 AND v_n = 0 AND v_n2 = 0, (r1 ->> 'total') || '/' || v_n || '/' || v_n2),
    ('P35 Mudelar/comercial: nada da BMConcierge (contratos RPC, ocorrências RLS)', (r2 ->> 'total')::int = 0 AND v_n3 = 0,
       (r2 ->> 'total') || '/' || v_n3);
END;
$pos$;

SELECT jsonb_build_object(
  'tabelas_f3', (SELECT jsonb_object_agg(c.relname, c.relrowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relname IN ('bmg_contratos', 'bmg_contrato_atualizacoes', 'bmg_contrato_eventos',
                                                               'bmg_faturas', 'bmg_avencas', 'bmg_fatura_extras', 'bmg_cobrancas')),
  'politicas_f3', (SELECT count(*) FROM pg_policies WHERE tablename IN ('bmg_contratos', 'bmg_contrato_atualizacoes', 'bmg_contrato_eventos',
                                                                        'bmg_faturas', 'bmg_avencas', 'bmg_fatura_extras', 'bmg_cobrancas')),
  'funcoes_f3', (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN (
                  'bmg_hoje', 'bmg_contrato_valor_em', 'bmg_contrato_estado_vista', 'bmg_servico_da_empresa', 'bmg_contrato_evento',
                  'bmg_contrato_json', 'bmg_contrato_criar', 'bmg_contrato_anular_avencas_depois', 'bmg_rotina_contratos',
                  'bmg_guardar_contrato', 'bmg_ativar_contrato', 'bmg_renovar_contrato', 'bmg_denunciar_contrato',
                  'bmg_retirar_denuncia', 'bmg_terminar_contrato', 'bmg_atualizar_contrato', 'bmg_anular_atualizacao',
                  'bmg_ler_contratos', 'bmg_ler_contrato', 'bmg_ler_prazos_contratos', 'bmg_sla_contrato',
                  'bmg_pascoa', 'bmg_e_feriado', 'bmg_dia_util', 'bmg_fatura_cobrado', 'bmg_fatura_estado_cobranca',
                  'bmg_fatura_json', 'bmg_trg_ocorrencia_extra_faturado', 'bmg_gerar_avencas', 'bmg_anular_avenca',
                  'bmg_registar_fatura', 'bmg_anular_fatura', 'bmg_registar_cobranca', 'bmg_anular_cobranca',
                  'bmg_ler_faturacao', 'bmg_ler_faturas', 'bmg_ler_fatura')),
  'cron', (SELECT jsonb_build_object('schedule', schedule, 'command', command, 'active', active) FROM cron.job WHERE jobname = 'bmg-contratos-rotina-diaria'),
  'versoes', (SELECT jsonb_agg(version || ' ' || name ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version LIKE '20270162%'),
  'bmconcierge', (SELECT jsonb_build_object('id', o.id, 'nome', o.name, 'mae', public.bmg_nome_curto(h.parent_org_id), 'tipo', p.tipo_negocio,
                                            'modulos_ativos', (SELECT count(*) FROM public.org_modulos m WHERE m.organization_id = o.id AND m.ativo),
                                            'papeis', (SELECT jsonb_agg(r.code ORDER BY r.code) FROM public.anew_roles r WHERE r.organization_id = o.id))
                    FROM public.org_perfil p JOIN public.anew_organizations o ON o.id = p.organization_id
                    LEFT JOIN public.anew_hierarchy h ON h.child_org_id = o.id WHERE p.tipo_negocio = 'concierge'),
  'testes_falhados', (SELECT count(*) FROM t_pos WHERE NOT ok OR ok IS NULL),
  'testes', (SELECT jsonb_agg(jsonb_build_object('t', teste, 'ok', ok, 'd', detalhe) ORDER BY ord) FROM t_pos)) AS pos_f3;

ROLLBACK;
