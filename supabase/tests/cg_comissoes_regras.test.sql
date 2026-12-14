-- Teste · comissões comerciais, regras (migração 20270138800000). Corre dentro de uma transação e desfaz tudo.
-- Ramo RH (uetjghdkwbywbftedtth), organização Mudelar. Falha com exceção se alguma verificação não bater.
-- Utilizador: 08bb24a2-… (super_admin na Mudelar; não é system_admin, por isso a permissão nova vem do papel e pode
-- ser retirada só nesta transação para provar o 42501).
BEGIN;

CREATE TEMP TABLE _r(k text, v jsonb) ON COMMIT DROP;

-- ---------------------------------------------------------------- 1. validação dos escalões e da regra (funções puras)
DO $$
DECLARE
  ok jsonb := '[{"de":0,"ate":20,"taxa":2},{"de":20,"ate":null,"taxa":5.5}]';
  vinte_e_um jsonb;
  c record;
BEGIN
  IF public.cg_comissao_escaloes_erro(ok) IS NOT NULL THEN RAISE EXCEPTION 'escalões válidos recusados'; END IF;
  IF public.cg_comissao_escaloes_erro('[{"de":-100,"ate":0,"taxa":0},{"de":0,"ate":100,"taxa":100}]') IS NOT NULL THEN RAISE EXCEPTION 'limites -100/100 recusados'; END IF;
  SELECT jsonb_agg(jsonb_build_object('de', g, 'ate', g + 1, 'taxa', 1)) INTO vinte_e_um FROM generate_series(0, 20) g;
  FOR c IN SELECT * FROM (VALUES
      (NULL::jsonb, 'vazio'),
      ('[]', 'vazio'),
      ('{"de":0}', 'formato:0'),
      (vinte_e_um, 'demasiados'),
      ('[{"de":0,"taxa":2,"extra":1}]', 'formato:0'),
      ('[{"de":"0","taxa":2}]', 'formato:0'),
      ('[{"de":0,"ate":10,"taxa":2},{"de":10,"ate":20,"taxa":2.555}]', 'formato:1'),
      ('[{"de":0.001,"taxa":2}]', 'formato:0'),
      ('[{"de":10,"ate":10,"taxa":2}]', 'intervalo:0'),
      ('[{"de":-101,"ate":10,"taxa":2}]', 'intervalo:0'),
      ('[{"de":0,"ate":101,"taxa":2}]', 'intervalo:0'),
      ('[{"de":0,"ate":10,"taxa":2},{"de":12,"ate":null,"taxa":3}]', 'buraco:1'),
      ('[{"de":0,"ate":10,"taxa":2},{"de":8,"ate":null,"taxa":3}]', 'sobreposicao:1'),
      ('[{"de":20,"ate":30,"taxa":2},{"de":0,"ate":20,"taxa":3}]', 'sobreposicao:1'),
      ('[{"de":0,"ate":null,"taxa":2},{"de":10,"ate":null,"taxa":3}]', 'aberto_no_meio:0'),
      ('[{"de":0,"ate":10,"taxa":-1}]', 'taxa:0'),
      ('[{"de":0,"ate":10,"taxa":2},{"de":10,"ate":null,"taxa":100.5}]', 'taxa:1')) t(e, esperado) LOOP
    IF public.cg_comissao_escaloes_erro(c.e) IS DISTINCT FROM c.esperado THEN
      RAISE EXCEPTION 'escalões %: devolveu % (esperado %)', c.e, public.cg_comissao_escaloes_erro(c.e), c.esperado;
    END IF;
  END LOOP;

  FOR c IN SELECT * FROM (VALUES
      ('{"base":"margem","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[{"de":0,"ate":null,"taxa":5}]}'::jsonb, NULL::text),
      ('[]', 'formato'),
      ('{"base":"lucro","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[{"de":0,"taxa":5}]}', 'base'),
      ('{"base":"margem","margem":"x","modo":"unica","vencimento":"fecho","escaloes":[{"de":0,"taxa":5}]}', 'margem'),
      ('{"base":"margem","margem":"proposta","modo":"x","vencimento":"fecho","escaloes":[{"de":0,"taxa":5}]}', 'modo'),
      ('{"base":"margem","margem":"proposta","modo":"unica","vencimento":"x","escaloes":[{"de":0,"taxa":5}]}', 'vencimento'),
      ('{"base":"margem","margem":"proposta","modo":"unica","vencimento":"fecho","estorno":"sim","escaloes":[{"de":0,"taxa":5}]}', 'estorno'),
      ('{"base":"venda","margem":"proposta","modo":"progressivo","vencimento":"fecho","escaloes":[{"de":0,"taxa":5}]}', 'progressivo_so_margem'),
      ('{"base":"margem","margem":"real","modo":"unica","vencimento":"pagamento","escaloes":[{"de":0,"taxa":5}]}', 'real_so_fim_obra'),
      ('{"base":"margem","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[]}', 'escaloes:vazio'),
      ('{"base":"margem","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[{"de":0,"taxa":5}],"excecoes":[{"pessoa_id":"x","escaloes":[{"de":0,"taxa":5}]}]}', 'excecao:0:pessoa'),
      ('{"base":"margem","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[{"de":0,"taxa":5}],"excecoes":[{"pessoa_id":"8c8b0f43-6bd6-4a8a-9d43-1a1ad4f0f001","escaloes":[{"de":0,"taxa":500}]}]}', 'excecao:0:taxa:0'),
      ('{"base":"margem","margem":"proposta","modo":"unica","vencimento":"fecho","escaloes":[{"de":0,"taxa":5}],"excecoes":[{"pessoa_id":"8c8b0f43-6bd6-4a8a-9d43-1a1ad4f0f001","escaloes":[{"de":0,"taxa":5}]},{"pessoa_id":"8C8B0F43-6BD6-4A8A-9D43-1A1AD4F0F001","escaloes":[{"de":0,"taxa":6}]}]}', 'excecao_duplicada:1')) t(r, esperado) LOOP
    IF public.cg_comissao_regra_erro(c.r) IS DISTINCT FROM c.esperado THEN
      RAISE EXCEPTION 'regra %: devolveu % (esperado %)', c.r, public.cg_comissao_regra_erro(c.r), c.esperado;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------- 2. as tabelas recusam escalões inválidos e combinações proibidas
DO $$
BEGIN
  BEGIN
    INSERT INTO public.cg_comissao_regras (organization_id, em_vigor_desde, base, margem, modo, vencimento, escaloes)
    VALUES ('3242e925-da26-459a-8258-be04d904e355', '2099-01-01', 'margem', 'proposta', 'unica', 'fecho', '[{"de":0,"ate":10,"taxa":2},{"de":12,"taxa":3}]');
    RAISE EXCEPTION 'tabela aceitou escalões com buraco';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.cg_comissao_regras (organization_id, em_vigor_desde, base, margem, modo, vencimento, escaloes)
    VALUES ('3242e925-da26-459a-8258-be04d904e355', '2099-01-15', 'margem', 'proposta', 'unica', 'fecho', '[{"de":0,"taxa":3}]');
    RAISE EXCEPTION 'tabela aceitou dia <> 1';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.cg_comissao_regras (organization_id, em_vigor_desde, base, margem, modo, vencimento, escaloes)
    VALUES ('3242e925-da26-459a-8258-be04d904e355', '2099-01-01', 'venda', 'proposta', 'progressivo', 'fecho', '[{"de":0,"taxa":3}]');
    RAISE EXCEPTION 'tabela aceitou progressivo sobre a venda';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN
    INSERT INTO public.cg_comissao_regras (organization_id, em_vigor_desde, base, margem, modo, vencimento, escaloes)
    VALUES ('3242e925-da26-459a-8258-be04d904e355', '2099-01-01', 'margem', 'real', 'unica', 'pagamento', '[{"de":0,"taxa":3}]');
    RAISE EXCEPTION 'tabela aceitou margem real sem fim de obra';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF has_table_privilege('authenticated', 'public.cg_comissao_regras', 'SELECT') OR has_table_privilege('anon', 'public.cg_comissao_excecoes', 'SELECT') THEN
    RAISE EXCEPTION 'tabelas legíveis por authenticated/anon';
  END IF;
END $$;

-- ---------------------------------------------------------------- 3. RPCs como o utilizador do painel
-- versão antiga (já em vigor) posta à mão: nunca pode mudar pela RPC
INSERT INTO public.cg_comissao_regras (id, organization_id, em_vigor_desde, base, margem, modo, vencimento, estorno, escaloes, nota)
VALUES ('33333333-3333-3333-3333-333333333333', '3242e925-da26-459a-8258-be04d904e355', '2026-01-01', 'margem', 'proposta', 'unica', 'pagamento', true,
        '[{"de":0,"ate":null,"taxa":5}]', 'antiga');
SELECT set_config('request.jwt.claims', json_build_object('sub', '08bb24a2-e11f-4f79-b4f7-c5125332da4a', 'role', 'authenticated')::text, true);

DO $$
DECLARE
  o uuid := '3242e925-da26-459a-8258-be04d904e355';
  mes text := to_char(date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon'), 'YYYY-MM');
  mes_ant text := to_char(date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon') - interval '1 month', 'YYYY-MM');
  base jsonb;
  v_id uuid;
  v_id2 uuid;
  v_pessoa uuid;
  v_outra uuid;
  v_codigo_outra uuid;
  v_codigo uuid;
  l jsonb;
  c record;
BEGIN
  base := jsonb_build_object('em_vigor_desde', mes || '-01', 'base', 'margem', 'margem', 'proposta', 'modo', 'progressivo', 'vencimento', 'pagamento',
                             'estorno', true, 'escaloes', '[{"de":0,"ate":25,"taxa":2},{"de":25,"ate":null,"taxa":10}]'::jsonb, 'nota', 'teste');
  SELECT p.id INTO v_pessoa FROM public.pessoas p WHERE p.organization_id = o AND p.deleted_at IS NULL ORDER BY p.id LIMIT 1;
  SELECT p.id INTO v_outra FROM public.pessoas p WHERE p.organization_id <> o AND p.deleted_at IS NULL ORDER BY p.id LIMIT 1;
  SELECT hc.id INTO v_codigo FROM public.hr_codigos_processamento hc WHERE hc.organization_id = o ORDER BY hc.id LIMIT 1;
  SELECT hc.id INTO v_codigo_outra FROM public.hr_codigos_processamento hc WHERE hc.organization_id <> o ORDER BY hc.id LIMIT 1;

  -- grava a versão do mês corrente, com exceção e código
  v_id := public.cg_comissao_regras_gravar(o, base || jsonb_build_object('codigo_processamento_id', v_codigo,
            'excecoes', jsonb_build_array(jsonb_build_object('pessoa_id', v_pessoa, 'escaloes', '[{"de":0,"ate":null,"taxa":4}]'::jsonb))));
  IF NOT EXISTS (SELECT 1 FROM public.cg_comissao_regras r WHERE r.id = v_id AND r.modo = 'progressivo' AND r.criado_por = '08bb24a2-e11f-4f79-b4f7-c5125332da4a') THEN
    RAISE EXCEPTION 'gravar: versão não ficou gravada';
  END IF;
  IF (SELECT count(*) FROM public.cg_comissao_excecoes x WHERE x.regra_id = v_id) <> 1 THEN RAISE EXCEPTION 'gravar: exceção não gravada'; END IF;

  -- erros de validação (22023 com o código na mensagem)
  FOR c IN SELECT * FROM (VALUES
      (jsonb_build_object('em_vigor_desde', mes_ant || '-01'), 'retroativa'),
      (jsonb_build_object('em_vigor_desde', '2026-01-01'), 'retroativa'),
      (jsonb_build_object('em_vigor_desde', mes || '-15'), 'em_vigor_desde'),
      (jsonb_build_object('em_vigor_desde', 'amanhã'), 'em_vigor_desde'),
      (jsonb_build_object('escaloes', '[{"de":0,"ate":10,"taxa":2},{"de":11,"taxa":3}]'::jsonb), 'escaloes:buraco:1'),
      (jsonb_build_object('nota', repeat('x', 401)), 'nota'),
      (jsonb_build_object('codigo_processamento_id', coalesce(v_codigo_outra, gen_random_uuid())), 'codigo_outra_org'),
      (jsonb_build_object('excecoes', jsonb_build_array(jsonb_build_object('pessoa_id', coalesce(v_outra, gen_random_uuid()), 'escaloes', '[{"de":0,"taxa":3}]'::jsonb))), 'pessoa_outra_org'),
      (jsonb_build_object('excecoes', jsonb_build_array(jsonb_build_object('pessoa_id', v_pessoa, 'escaloes', '[{"de":0,"taxa":3}]'::jsonb),
                                                        jsonb_build_object('pessoa_id', v_pessoa, 'escaloes', '[{"de":0,"taxa":4}]'::jsonb))), 'excecao_duplicada:1'),
      (jsonb_build_object('excecoes', jsonb_build_array(jsonb_build_object('pessoa_id', v_pessoa, 'escaloes', '[{"de":0,"ate":5,"taxa":3},{"de":4,"taxa":3}]'::jsonb))), 'excecao:0:sobreposicao:1')
    ) t(muda, codigo) LOOP
    BEGIN
      PERFORM public.cg_comissao_regras_gravar(o, base || c.muda);
      RAISE EXCEPTION 'gravar aceitou (esperado %)', c.codigo;
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> c.codigo THEN RAISE EXCEPTION 'gravar: erro % (esperado %)', SQLERRM, c.codigo; END IF;
    END;
  END LOOP;

  -- a versão antiga ficou igual
  IF NOT EXISTS (SELECT 1 FROM public.cg_comissao_regras r WHERE r.id = '33333333-3333-3333-3333-333333333333' AND r.nota = 'antiga'
                    AND r.escaloes = '[{"de":0,"ate":null,"taxa":5}]'::jsonb AND r.modo = 'unica') THEN
    RAISE EXCEPTION 'a versão antiga mudou';
  END IF;

  -- substituir a versão da mesma data (sem confirmadas): id novo, a anterior e as exceções dela desaparecem
  v_id2 := public.cg_comissao_regras_gravar(o, base || '{"modo":"unica","base":"venda"}'::jsonb);
  IF v_id2 = v_id OR EXISTS (SELECT 1 FROM public.cg_comissao_regras WHERE id = v_id) OR EXISTS (SELECT 1 FROM public.cg_comissao_excecoes WHERE regra_id = v_id) THEN
    RAISE EXCEPTION 'substituir: a versão anterior ficou';
  END IF;
  IF (SELECT count(*) FROM public.cg_comissao_regras r WHERE r.organization_id = o AND r.em_vigor_desde = (mes || '-01')::date) <> 1 THEN
    RAISE EXCEPTION 'substituir: ficou mais do que uma versão na data';
  END IF;

  -- versão futura (mês seguinte) aceite
  PERFORM public.cg_comissao_regras_gravar(o, base || jsonb_build_object('em_vigor_desde', to_char(date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon') + interval '1 month', 'YYYY-MM')));

  -- leitura
  l := public.cg_comissao_regras_ler(o);
  IF NOT (l ->> 'pode_gerir')::boolean OR (l ->> 'em_vigor_id')::uuid <> v_id2 OR jsonb_array_length(l -> 'versoes') <> 3 THEN
    RAISE EXCEPTION 'ler: % / % / %', l -> 'pode_gerir', l -> 'em_vigor_id', jsonb_array_length(l -> 'versoes');
  END IF;
  IF (l -> 'versoes' -> 0 ->> 'em_vigor_desde')::date <= (l -> 'versoes' -> 1 ->> 'em_vigor_desde')::date THEN RAISE EXCEPTION 'ler: versões fora de ordem'; END IF;
  IF jsonb_typeof(l -> 'codigos') <> 'array' OR jsonb_typeof(l -> 'pessoas') <> 'array' OR jsonb_typeof(l -> 'versoes' -> 0 -> 'excecoes') <> 'array' THEN
    RAISE EXCEPTION 'ler: forma errada';
  END IF;
  INSERT INTO _r VALUES ('v_id2', to_jsonb(v_id2));
END $$;

-- ---------------------------------------------------------------- 4. confirmadas bloqueiam a substituição
-- (a) lançamento manual com o código da versão num período ≥ data (fixture RH desfeita no fim)
SET LOCAL session_replication_role = replica;
DO $$
DECLARE
  o uuid := '3242e925-da26-459a-8258-be04d904e355';
  m date := date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_cod uuid;
  v_per uuid;
  v_pessoa uuid;
BEGIN
  SELECT c.id INTO v_cod FROM public.hr_codigos_processamento c WHERE c.organization_id = o ORDER BY c.id LIMIT 1;
  SELECT p.id INTO v_pessoa FROM public.pessoas p WHERE p.organization_id = o AND p.deleted_at IS NULL ORDER BY p.id LIMIT 1;
  UPDATE public.cg_comissao_regras SET codigo_processamento_id = v_cod WHERE id = (SELECT (v #>> '{}')::uuid FROM _r WHERE k = 'v_id2');
  SELECT pp.id INTO v_per FROM public.hr_periodos_processamento pp WHERE pp.organization_id = o AND pp.ano = extract(year FROM m) AND pp.mes = extract(month FROM m) LIMIT 1;
  IF v_per IS NULL THEN
    INSERT INTO public.hr_periodos_processamento (organization_id, ano, mes, estado, data_inicio, data_fim, transicao)
    VALUES (o, extract(year FROM m), extract(month FROM m), 'aberto', m, (m + interval '1 month' - interval '1 day')::date, false)
    RETURNING id INTO v_per;
  END IF;
  INSERT INTO public.hr_processamento_lancamentos (periodo_id, pessoa_id, organization_id, descricao, valor, codigo_processamento_id, tipo)
  VALUES (v_per, v_pessoa, o, 'teste comissão', 123.45, v_cod, 'manual');
END $$;
SET LOCAL session_replication_role = origin;

DO $$
DECLARE
  o uuid := '3242e925-da26-459a-8258-be04d904e355';
  mes text := to_char(date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon'), 'YYYY-MM');
  base jsonb := jsonb_build_object('em_vigor_desde', mes || '-01', 'base', 'margem', 'margem', 'proposta', 'modo', 'unica', 'vencimento', 'fecho',
                                   'escaloes', '[{"de":0,"ate":null,"taxa":2}]'::jsonb);
BEGIN
  BEGIN
    PERFORM public.cg_comissao_regras_gravar(o, base);
    RAISE EXCEPTION 'substituiu com lançamento confirmado';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'versao_com_confirmadas' THEN RAISE EXCEPTION 'confirmadas (a): %', SQLERRM; END IF;
  END;
  -- (b) tabela da fatia S6 (se existir): simulada aqui com uma tabela criada e desfeita nesta transação
  DELETE FROM public.hr_processamento_lancamentos WHERE descricao = 'teste comissão' AND organization_id = o;
  IF to_regclass('public.cg_comissao_confirmacoes') IS NULL THEN
    CREATE TABLE public.cg_comissao_confirmacoes (organization_id uuid, mes date);
    INSERT INTO public.cg_comissao_confirmacoes VALUES (o, (mes || '-01')::date);
    BEGIN
      PERFORM public.cg_comissao_regras_gravar(o, base);
      RAISE EXCEPTION 'substituiu com confirmação S6';
    EXCEPTION WHEN invalid_parameter_value THEN
      IF SQLERRM <> 'versao_com_confirmadas' THEN RAISE EXCEPTION 'confirmadas (b): %', SQLERRM; END IF;
    END;
    DROP TABLE public.cg_comissao_confirmacoes;
  END IF;
  -- sem confirmadas volta a deixar
  PERFORM public.cg_comissao_regras_gravar(o, base);
END $$;

-- ---------------------------------------------------------------- 5. 42501
DO $$
DECLARE
  o uuid := '3242e925-da26-459a-8258-be04d904e355';
  base jsonb := jsonb_build_object('em_vigor_desde', to_char(date_trunc('month', now() AT TIME ZONE 'Europe/Lisbon') + interval '2 month', 'YYYY-MM-DD'),
                                   'base', 'margem', 'margem', 'proposta', 'modo', 'unica', 'vencimento', 'fecho', 'escaloes', '[{"de":0,"taxa":2}]'::jsonb);
  v_com uuid;
BEGIN
  -- sem a permissão nova (tirada ao papel super_admin só nesta transação): o painel abre, gravar não
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  DELETE FROM public.anew_role_permissions rp USING public.anew_roles r
   WHERE rp.role_id = r.id AND r.code = 'super_admin' AND r.organization_id IS NULL AND rp.permission_code = 'controlo_gestao.comissoes.gerir';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', '08bb24a2-e11f-4f79-b4f7-c5125332da4a', 'role', 'authenticated')::text, true);
  IF (public.cg_comissao_regras_ler(o) ->> 'pode_gerir')::boolean THEN RAISE EXCEPTION 'pode_gerir devia ser false'; END IF;
  BEGIN
    PERFORM public.cg_comissao_regras_gravar(o, base);
    RAISE EXCEPTION 'gravou sem a permissão';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- um comercial (sem acesso ao painel): 42501 já na guarda cg_contexto
  SELECT u.auth_user_id INTO v_com FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id JOIN public.anew_users u ON u.id = m.user_id
   WHERE m.organization_id = o AND m.status = 'active' AND r.code = 'comercial' AND u.auth_user_id IS NOT NULL AND u.deleted_at IS NULL
     AND NOT public.is_system_admin(u.auth_user_id) LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_com, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.cg_comissao_regras_ler(o);
    RAISE EXCEPTION 'comercial leu as regras';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- sem sessão
  PERFORM set_config('request.jwt.claims', '{}', true);
  BEGIN
    PERFORM public.cg_comissao_regras_gravar(o, base);
    RAISE EXCEPTION 'gravou sem sessão';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_function_privilege('anon', 'public.cg_comissao_regras_gravar(uuid, jsonb)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.cg_comissao_regras_gravar(uuid, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'grants errados';
  END IF;
  RAISE NOTICE 'regras ok';
END $$;

ROLLBACK;
SELECT 'ok' AS resultado;
