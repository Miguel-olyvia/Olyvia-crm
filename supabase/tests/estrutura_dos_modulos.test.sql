-- ============================================================
-- Testes: 20270133500000_estrutura_dos_modulos.sql (base RH, uetjghdkwbywbftedtth)
-- ============================================================
-- Corre DEPOIS de aplicar a migration. Tudo dentro de BEGIN … ROLLBACK. Qualquer falha rebenta com 'FALHOU: …'.
-- Correr: powershell -File C:/Olyvia/vault/auditoria-permissoes/rhq.ps1 -SqlFile supabase/tests/estrutura_dos_modulos.test.sql
--
-- Cobre:
--   1. Os dados de hoje (02/12): nike = 1 linha (Armazéns e instalações, 800 € de renda, alugado desde 01/2026) e Mudelar = sem linhas.
--   2. As linhas de exemplo de cat_estrutura (3 400 €) já não estão vivas em nenhuma das duas organizações.
--   3. Os custos congelados das propostas já feitas (quote_line_custos e o custo/preço das linhas) não mudaram (impressões de 02/12, antes).
--   4. Grants: anon e authenticated sem EXECUTE na função nova; as leituras continuam com EXECUTE.
--   5. Dados sintéticos na nike: cada origem bate com a conta feita à mão e o total = soma por origem:
--      A1 comprado 1200 € / 12 meses, 4.º mês, manutenção 120 €/ano  -> 100 + 10      = 110,00 (Mobiliário)
--      A2 comprado 1000 € / 3 meses, último mês (fica o resto)         -> 1000 - 666,66 = 333,34 (Eletrónica)
--      A3 comprado 600 € / 2 meses, vida acabada                       -> 0
--      A4 alugado 70 €, contrato acabou no mês passado                 -> 0
--      A5 alugado 50 €, subtipo «Seguro» do tipo outro                 -> 50 (Seguros da empresa)
--      V1 viatura em uso: renda 300 + (700 + 500) / 12 (a de há 13 meses fica fora) = 400 (Viaturas)
--      L1 anual 120 € x 5 lugares = 50; L2 mensal conta da empresa 30; L3 em USD fora; L4 por uso fora -> 80
--      T1 15,50 ativa + T2 4,50 suspensa; T3 cancelada fora -> 20
--      + a renda de 800 que já existe = 1 793,34 €
--   6. cat_ler_catalogo (quem tem services.view) e cg_ler_base devolvem as mesmas linhas da função, com a origem.
-- ============================================================

BEGIN;

DO $t1$
DECLARE
  c_nike constant uuid := 'b6ffce4f-f630-4933-833a-008649757a33';
  c_mud  constant uuid := '3242e925-da26-459a-8258-be04d904e355';
  v_n integer; v_s numeric;
BEGIN
  -- 1
  SELECT count(*), coalesce(sum(mensal), 0) INTO v_n, v_s FROM public.cat_estrutura_dos_modulos(c_nike);
  IF v_n <> 1 OR v_s <> 800 THEN RAISE EXCEPTION 'FALHOU 1: nike devia ter 1 linha de 800 € (tem % linhas, % €)', v_n, v_s; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cat_estrutura_dos_modulos(c_nike) e WHERE e.id = 'ativos:instalacoes' AND e.origem = 'ativos' AND e.ativo) THEN
    RAISE EXCEPTION 'FALHOU 1: falta a linha ativos:instalacoes da nike';
  END IF;
  SELECT count(*) INTO v_n FROM public.cat_estrutura_dos_modulos(c_mud);
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHOU 1: Mudelar devia estar vazia (tem % linhas)', v_n; END IF;
  -- 2
  SELECT count(*) INTO v_n FROM public.cat_estrutura e WHERE e.organization_id IN (c_nike, c_mud) AND e.apagado_em IS NULL;
  IF v_n <> 0 THEN RAISE EXCEPTION 'FALHOU 2: ainda ha % linhas vivas em cat_estrutura', v_n; END IF;
  -- 3 (impressões tiradas a 02/12 ANTES da migration; só mudam se alguém mexer nas propostas entretanto)
  IF (SELECT md5(string_agg(c::text, ',' ORDER BY c.quote_line_id)) FROM public.quote_line_custos c WHERE c.organization_id = c_mud) <> '1ddef50ff1fed3a0d8433253dbcfdb95'
     OR (SELECT md5(string_agg(c::text, ',' ORDER BY c.quote_line_id)) FROM public.quote_line_custos c WHERE c.organization_id = c_nike) <> 'f3b51e0456f5f8fa85cd57f193b5a6bd' THEN
    RAISE EXCEPTION 'FALHOU 3: quote_line_custos mudou';
  END IF;
  IF (SELECT md5(string_agg(coalesce(l.custo_un_exato, l.cost_price, 0)::text || '/' || coalesce(l.preco_un_exato, 0)::text, ',' ORDER BY l.id))
        FROM public.quote_lines l JOIN public.quotes q ON q.id = l.quote_id WHERE q.organization_id = c_mud) <> '201088016ac34dc706b3054a047ea6ff'
     OR (SELECT md5(string_agg(coalesce(l.custo_un_exato, l.cost_price, 0)::text || '/' || coalesce(l.preco_un_exato, 0)::text, ',' ORDER BY l.id))
        FROM public.quote_lines l JOIN public.quotes q ON q.id = l.quote_id WHERE q.organization_id = c_nike) <> '9b2a317f74b74bcf18e7e9dcc1ed2719' THEN
    RAISE EXCEPTION 'FALHOU 3: o custo/preço das linhas das propostas mudou';
  END IF;
  -- 4
  IF has_function_privilege('authenticated', 'public.cat_estrutura_dos_modulos(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cat_estrutura_dos_modulos(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FALHOU 4: a funcao nova tem EXECUTE para anon/authenticated';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.cat_ler_catalogo(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.cg_ler_base(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FALHOU 4: as leituras perderam o EXECUTE';
  END IF;
END
$t1$;

-- 5. dados sintéticos
DO $t5$
DECLARE
  o constant uuid := 'b6ffce4f-f630-4933-833a-008649757a33';
  h date := public.ativos_hoje();
  m0 date := date_trunc('month', public.ativos_hoje())::date;
  v_sub uuid := gen_random_uuid();
  v_veic uuid := gen_random_uuid();
  r record;
  v_esperado jsonb := '{"ativos:instalacoes":800,"ativos:mobiliario":110,"ativos:eletronica":333.34,"ativos:seguros":50,"frota:viaturas":400,"licencas:software":80,"linhas:comunicacoes":20}';
  v_n integer; v_total numeric; v_por_origem numeric;
BEGIN
  INSERT INTO public.ativo (organization_id, codigo, grupo, tipo, nome, forma_aquisicao, valor_compra, valor_residual, vida_meses, data_compra, manutencao_ano, estado, situacao)
  VALUES (o, 'ZZT-A1', 'estrutura', 'mobiliario', 'ZZ-T A1', 'comprado', 1200, 0, 12, (m0 - interval '3 months')::date + 10, 120, 'ativo', 'em_uso'),
         (o, 'ZZT-A2', 'estrutura', 'eletronica', 'ZZ-T A2', 'comprado', 1000, 0, 3, (m0 - interval '2 months')::date, 0, 'ativo', 'em_uso'),
         (o, 'ZZT-A3', 'estrutura', 'eletronica', 'ZZ-T A3', 'comprado', 600, 0, 2, (m0 - interval '5 months')::date, 0, 'ativo', 'em_uso');
  INSERT INTO public.ativo (organization_id, codigo, grupo, tipo, nome, forma_aquisicao, valor_residual, manutencao_ano, renda_mensal, inicio_aluguer, fim_aluguer, estado, situacao)
  VALUES (o, 'ZZT-A4', 'estrutura', 'mobiliario', 'ZZ-T A4', 'alugado', 0, 0, 70, (m0 - interval '6 months')::date, m0 - 1, 'ativo', 'em_uso');
  INSERT INTO public.ativo_subtipo (id, organization_id, grupo, tipo, chave, rotulo_pt, rotulo_en, ordem, ativo)
  VALUES (v_sub, o, 'estrutura', 'outro', 'seguro', 'Seguro', 'Insurance', 9, true);
  INSERT INTO public.ativo (organization_id, codigo, grupo, tipo, subtipo_id, nome, forma_aquisicao, valor_residual, manutencao_ano, renda_mensal, inicio_aluguer, estado, situacao)
  VALUES (o, 'ZZT-A5', 'estrutura', 'outro', v_sub, 'ZZ-T A5', 'alugado', 0, 0, 50, (m0 - interval '1 months')::date, 'ativo', 'em_uso');
  INSERT INTO public.fleet_vehicles (id, organization_id, plate, make, model, fuel_type, ownership, monthly_rent, status)
  VALUES (v_veic, o, 'ZZ-99-ZZ', 'T', 'T', 'diesel', 'renting', 300, 'active');
  INSERT INTO public.fleet_expenses (organization_id, vehicle_id, spent_on, category, amount, source)
  VALUES (o, v_veic, h - 10, 'fuel', 700, 'manual'), (o, v_veic, h - 200, 'other', 500, 'manual'), (o, v_veic, h - 400, 'other', 999, 'manual');
  INSERT INTO public.licenca (organization_id, produto, modelo, lugares_contratados, custo_unitario, periodicidade, moeda, estado, renovacao_automatica)
  VALUES (o, 'ZZ L1', 'por_utilizador', 5, 120, 'anual', 'EUR', 'ativa', false),
         (o, 'ZZ L2', 'conta_empresa', NULL, 30, 'mensal', 'EUR', 'ativa', false),
         (o, 'ZZ L3', 'conta_empresa', NULL, 99, 'mensal', 'USD', 'ativa', false),
         (o, 'ZZ L4', 'por_uso', NULL, 10, 'por_uso', 'EUR', 'ativa', false);
  INSERT INTO public.linha_comunicacao (organization_id, numero, tipo, mensalidade, moeda, estado, cancelada_em, dados_ilimitados)
  VALUES (o, '+351910000001', 'voz', 15.5, 'EUR', 'ativa', NULL, false),
         (o, '+351910000002', 'dados', 4.5, 'EUR', 'suspensa', NULL, false),
         (o, '+351910000003', 'voz', 99, 'EUR', 'cancelada', h, false);

  SELECT count(*), sum(mensal) INTO v_n, v_total FROM public.cat_estrutura_dos_modulos(o);
  IF v_n <> 7 THEN RAISE EXCEPTION 'FALHOU 5: esperava 7 linhas, ha %', v_n; END IF;
  FOR r IN SELECT * FROM public.cat_estrutura_dos_modulos(o) LOOP
    IF (v_esperado ->> r.id)::numeric IS DISTINCT FROM r.mensal THEN
      RAISE EXCEPTION 'FALHOU 5: % deu % (esperado %)', r.id, r.mensal, v_esperado ->> r.id;
    END IF;
  END LOOP;
  SELECT sum(s) INTO v_por_origem FROM (SELECT origem, sum(mensal) s FROM public.cat_estrutura_dos_modulos(o) GROUP BY origem) x;
  IF v_total <> 1793.34 OR v_por_origem <> v_total THEN
    RAISE EXCEPTION 'FALHOU 5: total % / por origem % (esperado 1793.34)', v_total, v_por_origem;
  END IF;

  PERFORM set_config('teste.total', v_total::text, true);
END
$t5$;

-- 6. cat_ler_catalogo (um utilizador com services.view, sem o corte do técnico) e cg_ler_base (um utilizador que o painel deixa entrar),
--    com a sessão dele (claims com o auth_user_id). Sem nenhum desses utilizadores na nike, o resultado diz qual não se testou.
DO $t6$
DECLARE
  o constant uuid := 'b6ffce4f-f630-4933-833a-008649757a33';
  v_total numeric := current_setting('teste.total')::numeric;
  u record; v_j jsonb; v_cat boolean := false; v_cg boolean := false; v_base jsonb;
BEGIN
  FOR u IN SELECT DISTINCT x.auth_user_id FROM public.anew_memberships am JOIN public.anew_users x ON x.id = am.user_id
            WHERE am.organization_id = o AND am.status = 'active' AND x.auth_user_id IS NOT NULL LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', u.auth_user_id, 'role', 'authenticated')::text, true);
    IF NOT v_cat AND public.fn_cat_pode(o, 'services.view') AND NOT public.fn_neg_so_execucao(o, 'services.view') THEN
      v_j := public.cat_ler_catalogo(o) -> 'estrutura';
      IF jsonb_array_length(v_j) <> 7 OR (SELECT sum((e ->> 'mensal')::numeric) FROM jsonb_array_elements(v_j) e) <> v_total
         OR (SELECT count(*) FROM jsonb_array_elements(v_j) e WHERE e ? 'origem' AND e ? 'ordem' AND e ? 'ativo' AND e ? 'categoria' AND e ? 'id' AND e ? 'nome') <> 7 THEN
        RAISE EXCEPTION 'FALHOU 6: cat_ler_catalogo.estrutura nao bate com a funcao: %', v_j;
      END IF;
      IF jsonb_array_length(public.cat_ler_catalogo_servicos(o) -> 'estrutura') <> 7 THEN
        RAISE EXCEPTION 'FALHOU 6: cat_ler_catalogo_servicos.estrutura nao bate com a funcao';
      END IF;
      v_cat := true;
    END IF;
    IF NOT v_cg THEN
      BEGIN
        v_base := public.cg_ler_base(o);
      EXCEPTION WHEN OTHERS THEN
        v_base := NULL;
      END;
      IF v_base IS NOT NULL THEN
        IF (SELECT sum((e ->> 'mensal')::numeric) FROM jsonb_array_elements(v_base -> 'sA' -> 'estrutura') e) <> v_total
           OR (SELECT count(*) FROM jsonb_array_elements(v_base -> 'sA' -> 'estrutura') e WHERE e ? 'origem') <> 7
           OR (SELECT sum((e ->> 'mensal')::numeric) FROM jsonb_array_elements(v_base -> 'q3' -> 'estrutura') e) <> v_total THEN
          RAISE EXCEPTION 'FALHOU 6: cg_ler_base estrutura nao bate com a funcao';
        END IF;
        v_cg := true;
      END IF;
    END IF;
    EXIT WHEN v_cat AND v_cg;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('teste.cat', v_cat::text, true);
  PERFORM set_config('teste.cg', v_cg::text, true);
END
$t6$;

SELECT 'OK' AS resultado, current_setting('teste.cat', true) AS catalogo_testado, current_setting('teste.cg', true) AS cg_testado;

ROLLBACK;
