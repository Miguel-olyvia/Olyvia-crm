-- Teste · comissões comerciais, cálculo (migrações 20270138800000 + 20270138810000). Corre dentro de uma transação e desfaz tudo.
-- Ramo RH (uetjghdkwbywbftedtth), organização Mudelar. Falha com exceção se alguma verificação não bater.
-- Fixture: um negócio real válido de um comercial com 2 pagamentos validados; os gatilhos de negocios ficam parados
-- (session_replication_role = replica) enquanto se mudam datas/valores; tudo se desfaz no fim (ROLLBACK).
-- Utilizador do painel: 08bb24a2-… (super_admin na Mudelar; não é system_admin, por isso as permissões vêm do papel).
BEGIN;

CREATE TEMP TABLE _d(negocio_id uuid, pessoa_id uuid, venda numeric, tci numeric, p1 uuid, p2 uuid, v1 numeric) ON COMMIT DROP;
CREATE TEMP TABLE _r(k text, v jsonb) ON COMMIT DROP;

-- ---------------------------------------------------------------- 1. funções puras
DO $$
DECLARE
  esc jsonb := '[{"de":0,"ate":20,"taxa":2},{"de":20,"ate":30,"taxa":5},{"de":30,"ate":null,"taxa":8}]';
  a jsonb;
BEGIN
  -- única, base margem: limites [de, ate)
  a := public.cg_comissao_aplicar(esc, 'unica', 'margem', 1000, 200);      -- 20,00 % → 2.º escalão (5 %)
  IF (a ->> 'valor')::numeric <> 10 OR (a -> 'escalao' ->> 'i')::int <> 1 THEN RAISE EXCEPTION 'única 20%%: %', a; END IF;
  a := public.cg_comissao_aplicar(esc, 'unica', 'margem', 1000, 199.9);    -- 19,99 % → 1.º escalão (2 %)
  IF (a ->> 'valor')::numeric <> 4 OR (a -> 'escalao' ->> 'i')::int <> 0 THEN RAISE EXCEPTION 'única 19,99%%: %', a; END IF;
  a := public.cg_comissao_aplicar(esc, 'unica', 'margem', 1000, 300);      -- 30 % → último (8 %, aberto)
  IF (a ->> 'valor')::numeric <> 24 OR (a -> 'escalao' ->> 'i')::int <> 2 THEN RAISE EXCEPTION 'única 30%%: %', a; END IF;
  -- única, base venda
  a := public.cg_comissao_aplicar(esc, 'unica', 'venda', 1000, 250);       -- 25 % → 5 % de 1000
  IF (a ->> 'valor')::numeric <> 50 THEN RAISE EXCEPTION 'única base venda: %', a; END IF;
  -- abaixo do 1.º escalão e acima do último fechado
  a := public.cg_comissao_aplicar('[{"de":10,"ate":50,"taxa":5}]', 'unica', 'margem', 1000, 50);
  IF (a ->> 'valor')::numeric <> 0 OR a ->> 'motivo' <> 'abaixo_1o_escalao' THEN RAISE EXCEPTION 'abaixo: %', a; END IF;
  a := public.cg_comissao_aplicar('[{"de":10,"ate":50,"taxa":5}]', 'unica', 'margem', 1000, 600);
  IF (a ->> 'valor')::numeric <> 0 OR a ->> 'motivo' <> 'acima_ultimo_escalao' THEN RAISE EXCEPTION 'acima: %', a; END IF;
  -- progressivo: 25 pontos a 2 % + 5 pontos a 10 % sobre 10 000 € = 50 + 50
  a := public.cg_comissao_aplicar('[{"de":0,"ate":25,"taxa":2},{"de":25,"ate":null,"taxa":10}]', 'progressivo', 'margem', 10000, 3000);
  IF (a ->> 'valor')::numeric <> 100 OR jsonb_array_length(a -> 'partes') <> 2 THEN RAISE EXCEPTION 'progressivo 30%%: %', a; END IF;
  -- progressivo no limite exato (25 %): só a 1.ª parte
  a := public.cg_comissao_aplicar('[{"de":0,"ate":25,"taxa":2},{"de":25,"ate":null,"taxa":10}]', 'progressivo', 'margem', 10000, 2500);
  IF (a ->> 'valor')::numeric <> 50 OR jsonb_array_length(a -> 'partes') <> 1 OR (a -> 'escalao' ->> 'i')::int <> 1 THEN RAISE EXCEPTION 'progressivo 25%%: %', a; END IF;
  -- margem negativa → 0 (mesmo com escalão negativo e taxa > 0, em qualquer modo/base)
  a := public.cg_comissao_aplicar('[{"de":-100,"ate":null,"taxa":5}]', 'unica', 'venda', 1000, -10);
  IF (a ->> 'valor')::numeric <> 0 OR a ->> 'motivo' <> 'margem_negativa' THEN RAISE EXCEPTION 'margem negativa única: %', a; END IF;
  a := public.cg_comissao_aplicar('[{"de":-100,"ate":null,"taxa":5}]', 'progressivo', 'margem', 1000, -10);
  IF (a ->> 'valor')::numeric <> 0 THEN RAISE EXCEPTION 'margem negativa progressivo: %', a; END IF;
  -- sem venda
  a := public.cg_comissao_aplicar(esc, 'unica', 'margem', 0, 0);
  IF a ->> 'motivo' <> 'sem_venda' OR (a ->> 'valor')::numeric <> 0 THEN RAISE EXCEPTION 'sem venda: %', a; END IF;

  -- F(t)
  IF public.cg_comissao_fracao('fecho', true, '2026-03-10', NULL, NULL, 100, '2026-03-09', 0, 0) <> 0 THEN RAISE EXCEPTION 'F antes do fecho'; END IF;
  IF public.cg_comissao_fracao('fecho', true, '2026-03-10', NULL, NULL, 100, '2026-03-31', 0, 0) <> 1 THEN RAISE EXCEPTION 'F fecho'; END IF;
  IF public.cg_comissao_fracao('pagamento', true, '2026-03-10', NULL, NULL, 200, '2026-04-30', 50, 0) <> 0.25 THEN RAISE EXCEPTION 'F pagamento'; END IF;
  IF public.cg_comissao_fracao('pagamento', true, '2026-03-10', NULL, NULL, 200, '2026-04-30', 500, 0) <> 1 THEN RAISE EXCEPTION 'F pagamento limitado a 1'; END IF;
  IF public.cg_comissao_fracao('fim_obra', true, '2026-03-10', NULL, '2026-05-02', 200, '2026-04-30', 0, 0) <> 0
     OR public.cg_comissao_fracao('fim_obra', true, '2026-03-10', NULL, '2026-05-02', 200, '2026-05-31', 0, 0) <> 1 THEN RAISE EXCEPTION 'F fim de obra'; END IF;
  IF public.cg_comissao_fracao('pagamento', true, '2026-03-10', '2026-05-01', NULL, 200, '2026-05-31', 200, 50) <> 0 THEN RAISE EXCEPTION 'F com estorno'; END IF;
  IF public.cg_comissao_fracao('pagamento', false, '2026-03-10', '2026-05-01', NULL, 200, '2026-05-31', 200, 50) <> 0.25 THEN RAISE EXCEPTION 'F sem estorno congela'; END IF;

  -- regra dos ≥ 3
  IF public.cg_comissoes_total_visivel(ARRAY[10, 20]::numeric[], false) IS NOT NULL THEN RAISE EXCEPTION '≥3: 2 pessoas sem ret mostrou total'; END IF;
  IF public.cg_comissoes_total_visivel(ARRAY[10, 20, 0]::numeric[], false) IS NOT NULL THEN RAISE EXCEPTION '≥3: zeros contaram'; END IF;
  IF public.cg_comissoes_total_visivel(ARRAY[10, 20, 30]::numeric[], false) <> 60 THEN RAISE EXCEPTION '≥3: 3 pessoas sem total'; END IF;
  IF public.cg_comissoes_total_visivel(ARRAY[10]::numeric[], true) <> 10 THEN RAISE EXCEPTION '≥3: com ret'; END IF;
END $$;

-- ---------------------------------------------------------------- 2. fixture (negócio real com 2 pagamentos)
INSERT INTO _d (negocio_id, pessoa_id, venda, tci)
SELECT x.negocio_id, x.pessoa_id, x.venda, x.total_com_iva
  FROM public.cg_comissoes_negocios('3242e925-da26-459a-8258-be04d904e355') x
 WHERE x.valido AND x.perfil_comercial AND x.pessoa_id IS NOT NULL AND x.total_com_iva > 0 AND x.venda > 0 AND x.data_anulacao IS NULL
   AND (SELECT count(*) FROM public.cg_comissoes_pagamentos('3242e925-da26-459a-8258-be04d904e355') p WHERE p.negocio_id = x.negocio_id) = 2
 ORDER BY x.numero LIMIT 1;
UPDATE _d SET p1 = z.ids[1], p2 = z.ids[2], v1 = round(_d.tci * 0.37, 2)
  FROM (SELECT array_agg(pg.id ORDER BY pg.id) ids FROM public.pagamentos pg JOIN public.faturas f ON f.id = pg.fatura_id
         WHERE f.negocio_id = (SELECT negocio_id FROM _d) AND f.estado IS DISTINCT FROM 'anulada' AND pg.validado_em IS NOT NULL AND pg.recusado_motivo IS NULL) z;

SET LOCAL session_replication_role = replica;
UPDATE public.negocios n SET estado = 'ganho', ganho_em = '2026-03-10 12:00+00', anulado_em = NULL, perdido_em = NULL, fase_perda = NULL, motivo_perda = NULL
  FROM _d WHERE n.id = _d.negocio_id;
UPDATE public.pagamentos pg SET validado_em = '2026-04-15 10:00+00', valor = _d.v1 FROM _d WHERE pg.id = _d.p1;
UPDATE public.pagamentos pg SET validado_em = '2026-05-20 10:00+00', valor = _d.tci - _d.v1 FROM _d WHERE pg.id = _d.p2;
SET LOCAL session_replication_role = origin;

-- versões: v1 (jan/2026, 10 % da venda, por pagamento, com estorno); v2 (mai/2026, 20 %)
INSERT INTO public.cg_comissao_regras (id, organization_id, em_vigor_desde, base, margem, modo, vencimento, estorno, escaloes)
VALUES ('11111111-1111-1111-1111-111111111111', '3242e925-da26-459a-8258-be04d904e355', '2026-01-01', 'venda', 'proposta', 'unica', 'pagamento', true, '[{"de":-100,"ate":null,"taxa":10}]'),
       ('22222222-2222-2222-2222-222222222222', '3242e925-da26-459a-8258-be04d904e355', '2026-05-01', 'venda', 'proposta', 'unica', 'pagamento', true, '[{"de":-100,"ate":null,"taxa":20}]');

DO $$
DECLARE
  o uuid := '3242e925-da26-459a-8258-be04d904e355';
  d record;
  t numeric;
  s numeric;
  r record;
  n integer;
BEGIN
  SELECT * INTO d FROM _d;
  IF d.negocio_id IS NULL OR d.p2 IS NULL THEN RAISE EXCEPTION 'fixture: sem negócio com 2 pagamentos'; END IF;
  t := round(d.venda * 0.10, 2);

  -- pagamento parcial em 2 meses: abril = T × p1/tci, maio = o resto; soma = T ao cêntimo; regra = v1 (fecho em março)
  SELECT * INTO r FROM public.cg_comissoes_do_mes(o, '2026-04-01') x WHERE x.negocio_id = d.negocio_id;
  IF r.valor IS DISTINCT FROM round(t * (d.v1 / d.tci), 2) OR r.evento <> 'pagamento' OR r.regra_id <> '11111111-1111-1111-1111-111111111111' THEN
    RAISE EXCEPTION 'abril: % (esperado %)', row_to_json(r), round(t * (d.v1 / d.tci), 2);
  END IF;
  SELECT * INTO r FROM public.cg_comissoes_do_mes(o, '2026-05-01') x WHERE x.negocio_id = d.negocio_id;
  IF r.regra_id <> '11111111-1111-1111-1111-111111111111' THEN RAISE EXCEPTION 'versão pela data de fecho: %', r.regra_id; END IF;
  SELECT coalesce(sum(x.valor), 0), count(*) INTO s, n FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01') x WHERE x.negocio_id = d.negocio_id;
  IF s <> t OR n <> 2 THEN RAISE EXCEPTION 'soma dos meses % (% linhas) <> T %', s, n, t; END IF;
  -- março (fecho, ainda sem pagamento): nada
  IF EXISTS (SELECT 1 FROM public.cg_comissoes_do_mes(o, '2026-03-01') x WHERE x.negocio_id = d.negocio_id) THEN RAISE EXCEPTION 'março devia estar vazio'; END IF;

  -- fecho em maio → v2 (20 %), tudo em maio
  SET LOCAL session_replication_role = replica;
  UPDATE public.negocios SET ganho_em = '2026-05-05 12:00+00' WHERE id = d.negocio_id;
  SET LOCAL session_replication_role = origin;
  SELECT coalesce(sum(x.valor), 0), count(*) INTO s, n FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01') x WHERE x.negocio_id = d.negocio_id;
  IF s <> round(d.venda * 0.20, 2) OR n <> 1 THEN RAISE EXCEPTION 'fecho em maio: soma % linhas % (esperado %)', s, n, round(d.venda * 0.20, 2); END IF;
  SET LOCAL session_replication_role = replica;
  UPDATE public.negocios SET ganho_em = '2026-03-10 12:00+00' WHERE id = d.negocio_id;
  SET LOCAL session_replication_role = origin;

  -- exceção da pessoa em v1: 3 %
  INSERT INTO public.cg_comissao_excecoes (regra_id, pessoa_id, escaloes) VALUES ('11111111-1111-1111-1111-111111111111', d.pessoa_id, '[{"de":-100,"ate":null,"taxa":3}]');
  SELECT coalesce(sum(x.valor), 0) INTO s FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01') x WHERE x.negocio_id = d.negocio_id;
  IF s <> round(d.venda * 0.03, 2) THEN RAISE EXCEPTION 'exceção: soma % (esperado %)', s, round(d.venda * 0.03, 2); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cg_comissoes_do_mes(o, '2026-04-01') x WHERE x.negocio_id = d.negocio_id AND x.excecao) THEN RAISE EXCEPTION 'exceção não marcada'; END IF;
  DELETE FROM public.cg_comissao_excecoes WHERE regra_id = '11111111-1111-1111-1111-111111111111';

  -- anulação em junho COM estorno: junho = −T, evento estorno, soma 0
  SET LOCAL session_replication_role = replica;
  UPDATE public.negocios SET anulado_em = '2026-06-10 12:00+00' WHERE id = d.negocio_id;
  SET LOCAL session_replication_role = origin;
  SELECT * INTO r FROM public.cg_comissoes_do_mes(o, '2026-06-01') x WHERE x.negocio_id = d.negocio_id;
  IF r.valor IS DISTINCT FROM -t OR r.evento <> 'estorno' THEN RAISE EXCEPTION 'estorno junho: %', row_to_json(r); END IF;
  SELECT coalesce(sum(x.valor), 0) INTO s FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01') x WHERE x.negocio_id = d.negocio_id;
  IF s <> 0 THEN RAISE EXCEPTION 'com estorno a soma devia ser 0: %', s; END IF;

  -- anulação a 1/maio SEM estorno: congela em p1/tci; maio e junho nada; soma = T × p1/tci
  UPDATE public.cg_comissao_regras SET estorno = false WHERE id = '11111111-1111-1111-1111-111111111111';
  SET LOCAL session_replication_role = replica;
  UPDATE public.negocios SET anulado_em = '2026-05-01 12:00+00' WHERE id = d.negocio_id;
  SET LOCAL session_replication_role = origin;
  SELECT coalesce(sum(x.valor), 0), count(*) INTO s, n FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01') x WHERE x.negocio_id = d.negocio_id;
  IF s <> round(t * (d.v1 / d.tci), 2) OR n <> 1 THEN RAISE EXCEPTION 'sem estorno: soma % linhas % (esperado %)', s, n, round(t * (d.v1 / d.tci), 2); END IF;
  UPDATE public.cg_comissao_regras SET estorno = true WHERE id = '11111111-1111-1111-1111-111111111111';
  SET LOCAL session_replication_role = replica;
  UPDATE public.negocios SET anulado_em = NULL WHERE id = d.negocio_id;
  SET LOCAL session_replication_role = origin;

  -- vencimento no fecho: tudo em março
  UPDATE public.cg_comissao_regras SET vencimento = 'fecho' WHERE id = '11111111-1111-1111-1111-111111111111';
  SELECT * INTO r FROM public.cg_comissoes_do_mes(o, '2026-03-01') x WHERE x.negocio_id = d.negocio_id;
  IF r.valor IS DISTINCT FROM t OR r.evento <> 'fecho' THEN RAISE EXCEPTION 'vencimento no fecho: %', row_to_json(r); END IF;
  UPDATE public.cg_comissao_regras SET vencimento = 'pagamento' WHERE id = '11111111-1111-1111-1111-111111111111';

  -- simulador (p_regra): a regra simulada vale para todos, sem versões
  SELECT coalesce(sum(x.valor), 0) INTO s FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01',
    '{"base":"venda","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[{"de":-100,"ate":null,"taxa":1}]}') x
   WHERE x.negocio_id = d.negocio_id;
  IF s <> round(d.venda * 0.01, 2) THEN RAISE EXCEPTION 'simulador: %', s; END IF;

  -- margem real sem custo real (obra não concluída): nada vence, sem pendente
  INSERT INTO public.cg_comissao_regras (organization_id, em_vigor_desde, base, margem, modo, vencimento, estorno, escaloes)
  VALUES (o, '2026-02-01', 'margem', 'real', 'unica', 'fim_obra', true, '[{"de":-100,"ate":null,"taxa":10}]');
  IF EXISTS (SELECT 1 FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01') x WHERE x.negocio_id = d.negocio_id AND (x.valor <> 0 OR x.pendente IS NOT NULL)) THEN
    RAISE EXCEPTION 'margem real sem obra concluída devia ficar sem linhas';
  END IF;
  DELETE FROM public.cg_comissao_regras WHERE organization_id = o AND em_vigor_desde = '2026-02-01';

  -- 20270138820000: conta desativada em Utilizadores → não é perfil_comercial, mas continua com a comissão do que fechou
  IF EXISTS (SELECT 1 FROM public.cg_comissoes_negocios(o) x JOIN public.anew_users u ON u.id = x.assigned_to
              WHERE x.perfil_comercial AND (u.deleted_at IS NOT NULL OR u.status = 'inactive')) THEN
    RAISE EXCEPTION 'conta inativa com perfil_comercial';
  END IF;
  SELECT count(*) INTO n FROM public.cg_comissoes_negocios(o) x
   WHERE x.comercial_inativo AND x.valido AND x.pessoa_id IS NOT NULL AND x.venda > 0 AND x.data_fecho BETWEEN '2026-02-01' AND '2026-09-30'
     AND NOT EXISTS (SELECT 1 FROM public.cg_comissoes_periodo(o, '2026-02-01', '2026-09-01',
                       '{"base":"venda","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[{"de":-100,"ate":null,"taxa":1}]}') p
                      WHERE p.negocio_id = x.negocio_id AND p.valor > 0);
  IF n > 0 THEN RAISE EXCEPTION 'comercial inativo: % negócio(s) fechados sem comissão', n; END IF;
  RAISE NOTICE 'calculo ok (negócio de teste com T = %)', t;
END $$;

-- ---------------------------------------------------------------- 3. RPCs (como o utilizador do painel)
SELECT set_config('request.jwt.claims', json_build_object('sub', '08bb24a2-e11f-4f79-b4f7-c5125332da4a', 'role', 'authenticated')::text, true);
GRANT ALL ON _r TO authenticated;
SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT 'ler', public.cg_ler_comissoes('3242e925-da26-459a-8258-be04d904e355', '2026-04');
INSERT INTO _r SELECT 'rh', public.cg_comissoes_rh('3242e925-da26-459a-8258-be04d904e355', '2026-04');
INSERT INTO _r SELECT 'sim', public.cg_comissoes_simular('3242e925-da26-459a-8258-be04d904e355',
  '{"base":"margem","margem":"proposta","modo":"progressivo","vencimento":"fecho","escaloes":[{"de":0,"ate":25,"taxa":2},{"de":25,"ate":null,"taxa":10}]}',
  '{"venda":10000,"margem_pct":30}');
INSERT INTO _r SELECT 'sim_erro', public.cg_comissoes_simular('3242e925-da26-459a-8258-be04d904e355',
  '{"base":"venda","margem":"proposta","modo":"progressivo","vencimento":"fecho","escaloes":[{"de":0,"ate":null,"taxa":2}]}', NULL);
RESET ROLE;

-- sem a retribuição (tira-se hr.pessoas.retribuicao.view ao papel super_admin só nesta transação)
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
DELETE FROM public.anew_role_permissions rp USING public.anew_roles r
 WHERE rp.role_id = r.id AND r.code = 'super_admin' AND r.organization_id IS NULL AND rp.permission_code = 'hr.pessoas.retribuicao.view';
SELECT set_config('request.jwt.claims', json_build_object('sub', '08bb24a2-e11f-4f79-b4f7-c5125332da4a', 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;
INSERT INTO _r SELECT 'ler_sem_ret', public.cg_ler_comissoes('3242e925-da26-459a-8258-be04d904e355', '2026-04');
RESET ROLE;

DO $$
DECLARE
  l jsonb := (SELECT v FROM _r WHERE k = 'ler');
  ls jsonb := (SELECT v FROM _r WHERE k = 'ler_sem_ret');
  rh jsonb := (SELECT v FROM _r WHERE k = 'rh');
  sm jsonb := (SELECT v FROM _r WHERE k = 'sim');
  se jsonb := (SELECT v FROM _r WHERE k = 'sim_erro');
  d record;
  c jsonb;
  n_pess integer;
  v_err text;
BEGIN
  SELECT * INTO d FROM _d;
  -- com retribuição: o comercial do negócio de teste tem a linha de abril e a comissão calculada
  IF NOT (l ->> 'ver_valores')::boolean THEN RAISE EXCEPTION 'ler: ver_valores devia ser true'; END IF;
  IF l -> 'regra' ->> 'id' <> '22222222-2222-2222-2222-222222222222' AND l -> 'regra' ->> 'id' <> '11111111-1111-1111-1111-111111111111' THEN
    RAISE EXCEPTION 'ler: regra em vigor %', l -> 'regra';
  END IF;
  SELECT x INTO c FROM jsonb_array_elements(l -> 'comerciais') x WHERE x ->> 'pessoa_id' = d.pessoa_id::text;
  IF c IS NULL OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(c -> 'linhas') y WHERE y ->> 'negocio_id' = d.negocio_id::text) THEN
    RAISE EXCEPTION 'ler: falta a linha do negócio de teste: %', c;
  END IF;
  IF c -> 'comissao' ->> 'estado' NOT IN ('por_confirmar', 'sem_comissao') OR c -> 'viatura' IS NULL OR jsonb_typeof(c -> 'viatura') <> 'array' THEN
    RAISE EXCEPTION 'ler: comissão/viatura %', c;
  END IF;
  IF (l -> 'totais' ->> 'comissao')::numeric IS DISTINCT FROM
     (SELECT sum((x -> 'comissao' ->> 'calculada')::numeric) FROM jsonb_array_elements(l -> 'comerciais') x) THEN
    RAISE EXCEPTION 'ler: total <> soma dos comerciais';
  END IF;
  -- conta desativada: só aparece marcada como inativa (nunca como comercial atual)
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(l -> 'comerciais') x JOIN public.anew_users u ON u.id = (x ->> 'anew_user_id')::uuid
              WHERE (u.deleted_at IS NOT NULL OR u.status = 'inactive') AND (NOT (x ->> 'inativo')::boolean OR (x ->> 'perfil_comercial')::boolean)) THEN
    RAISE EXCEPTION 'ler: conta inativa sem a marca inativo';
  END IF;
  -- sem retribuição: nada de valores por pessoa; total só com ≥ 3 pessoas com comissão
  IF (ls ->> 'ver_valores')::boolean THEN RAISE EXCEPTION 'ler sem ret: ver_valores devia ser false'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(ls -> 'comerciais') x
              WHERE jsonb_typeof(x -> 'comissao') <> 'null' OR jsonb_typeof(x -> 'linhas') <> 'null' OR jsonb_typeof(x -> 'viatura') <> 'null') THEN
    RAISE EXCEPTION 'ler sem ret: valores por pessoa visíveis';
  END IF;
  SELECT count(*) INTO n_pess FROM jsonb_array_elements(l -> 'comerciais') x WHERE (x -> 'comissao' ->> 'calculada')::numeric <> 0;
  IF (n_pess >= 3) <> (jsonb_typeof(ls -> 'totais' -> 'comissao') = 'number') THEN
    RAISE EXCEPTION 'ler sem ret: regra dos 3 (% pessoas, total %)', n_pess, ls -> 'totais' -> 'comissao';
  END IF;
  IF (ls -> 'totais' ->> 'margem_gerada') IS DISTINCT FROM (l -> 'totais' ->> 'margem_gerada') THEN RAISE EXCEPTION 'margem gerada difere sem ret'; END IF;
  -- RH: a mesma pessoa com o mesmo calculado; sem código na versão → codigo null, confirmada null
  IF (SELECT (x ->> 'calculada')::numeric FROM jsonb_array_elements(rh -> 'pessoas') x WHERE x ->> 'pessoa_id' = d.pessoa_id::text)
     IS DISTINCT FROM (c -> 'comissao' ->> 'calculada')::numeric THEN
    RAISE EXCEPTION 'rh: calculada diferente do painel';
  END IF;
  IF jsonb_typeof(rh -> 'codigo') <> 'null' THEN RAISE EXCEPTION 'rh: código devia ser null'; END IF;
  -- simulador
  IF sm ->> 'erro' IS NOT NULL OR (sm -> 'exemplo' ->> 'valor')::numeric <> 100 OR jsonb_array_length(sm -> 'meses') <> 6 THEN
    RAISE EXCEPTION 'simular: %', sm - 'meses';
  END IF;
  IF se ->> 'erro' <> 'progressivo_so_margem' THEN RAISE EXCEPTION 'simular erro: %', se; END IF;
  -- mês inválido
  BEGIN
    PERFORM public.cg_ler_comissoes('3242e925-da26-459a-8258-be04d904e355', '2026-13');
    RAISE EXCEPTION 'mes_invalido não recusado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  -- RH sem a retribuição → 42501
  BEGIN
    PERFORM public.cg_comissoes_rh('3242e925-da26-459a-8258-be04d904e355', '2026-04');
    RAISE EXCEPTION 'rh sem permissão não recusado';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'rpcs ok';
END $$;

ROLLBACK;
SELECT 'ok' AS resultado;
