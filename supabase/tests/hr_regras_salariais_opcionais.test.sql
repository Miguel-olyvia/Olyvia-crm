-- ============================================================
-- Testes: 20270137900000_hr_regras_salariais_opcionais.sql (base RH)
-- ============================================================
-- Correr DEPOIS de aplicar a 20270137900000 (antes falha no passo 0).
-- Qualquer falha rebenta com 'FALHOU: …'. Tudo dentro de BEGIN … ROLLBACK e só
-- escrito na nike (b6ffce4f-f630-4933-833a-008649757a33), numa data 60 dias à
-- frente (depois da versão mais recente e dentro da janela de 5 anos).
--
-- Sessões emprestadas (role authenticated, auth.uid() pelas claims), membros
-- activos da nike, não system admin:
--   gestor  com hr.vencimento.codigos.gerir
--   sem     sem hr.vencimento.codigos.gerir
--
-- Correr a partir do worktree rh-pessoas (supabase/.temp/project-ref = uetjghdkwbywbftedtth):
--   supabase db query --linked -f supabase/tests/hr_regras_salariais_opcionais.test.sql
--
-- Cobre:
--   a. Gravar só iht_pct = 25 (resto null ou em falta) → aceite; a linha fica com NULLs
--   f. Horas extra com o limite anual NULL → 6000 e origem 'omissao'
--   b. Valor fora de intervalo continua recusado (23514); casas decimais a mais e
--      minutos não inteiros continuam recusados (22023)
--   c. Tipo inválido (texto, booleano) continua recusado (22023); chave desconhecida
--      continua recusada; noturnas em falta continua 23502
--   d. Sem permissão continua 42501
--   e. Regra completa como hoje continua a funcionar (mesma data = corrigir)
--   f2. Com limite na regra → origem 'regra' e o valor da regra
--   g. Colunas nullable e EXECUTE das funções igual ao de antes
-- ============================================================

BEGIN;

-- ─── 0. A migration está aplicada? ───────────────────────────────────────────
DO $t$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = 'public.hr_regras_salariais'::regclass
                AND a.attname = 'iht_pct' AND a.attnotnull) THEN
    RAISE EXCEPTION 'FALHOU: hr_regras_salariais.iht_pct ainda é NOT NULL (aplicar 20270137900000_hr_regras_salariais_opcionais.sql).';
  END IF;
END $t$;

-- ─── Fixtures (como postgres) ────────────────────────────────────────────────
DO $fx$
DECLARE
  c_org constant uuid := 'b6ffce4f-f630-4933-833a-008649757a33';
  v_gestor uuid; v_sem uuid; v_data date; v_ult date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM anew_organizations WHERE id = c_org) THEN RAISE EXCEPTION 'FALHOU: a nike não existe nesta base'; END IF;

  SELECT u.auth_user_id INTO v_gestor
    FROM anew_memberships m JOIN anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE m.organization_id = c_org AND m.status = 'active' AND m.end_date IS NULL AND NOT coalesce(m.role_is_client, false)
     AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.vencimento.codigos.gerir', c_org)
     AND NOT public.is_system_admin_user(u.auth_user_id)
   ORDER BY m.created_at, u.id LIMIT 1;
  IF v_gestor IS NULL THEN RAISE EXCEPTION 'FALHOU: sem membro activo da nike (não system admin) com hr.vencimento.codigos.gerir'; END IF;

  SELECT u.auth_user_id INTO v_sem
    FROM anew_memberships m JOIN anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE m.organization_id = c_org AND m.status = 'active' AND m.end_date IS NULL AND NOT coalesce(m.role_is_client, false)
     AND NOT public.has_anew_permission_in_org(u.auth_user_id, 'hr.vencimento.codigos.gerir', c_org)
     AND NOT public.is_system_admin_user(u.auth_user_id)
   ORDER BY m.created_at, u.id LIMIT 1;
  IF v_sem IS NULL THEN RAISE EXCEPTION 'FALHOU: sem membro activo da nike sem hr.vencimento.codigos.gerir'; END IF;

  SELECT max(r.valido_de) INTO v_ult FROM hr_regras_salariais r WHERE r.organization_id = c_org AND r.substituida_em IS NULL;
  v_data := greatest((now() AT TIME ZONE 'Europe/Lisbon')::date, coalesce(v_ult, DATE '2000-01-01')) + 60;

  PERFORM set_config('teste.org', c_org::text, true);
  PERFORM set_config('teste.data', v_data::text, true);
  PERFORM set_config('teste.claims', json_build_object('sub', v_gestor, 'role', 'authenticated')::text, true);
  PERFORM set_config('teste.claims_sem', json_build_object('sub', v_sem, 'role', 'authenticated')::text, true);
END $fx$;

-- ─── a. Só iht_pct = 25 ──────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
DO $t$
DECLARE v_id uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', current_setting('teste.claims'), true);
  -- metade das chaves vem a null, a outra metade nem vem
  v_id := public.rpc_hr_regras_salariais_guardar(
    current_setting('teste.org')::uuid, current_setting('teste.data')::date,
    '{"iht_pct": 25, "subsidio_limite_min": null, "subsidio_valor_hora": null, "subsidio_valor_dia": null,
      "he_pct_dia_util": null, "he_limite_anual_min": null, "noturnas": []}'::jsonb);
  IF v_id IS NULL THEN RAISE EXCEPTION 'FALHOU: (a) gravar só iht_pct não devolveu id'; END IF;
  PERFORM set_config('teste.id_a', v_id::text, true);
END $t$;
RESET ROLE;

DO $t$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM hr_regras_salariais WHERE id = current_setting('teste.id_a')::uuid;
  IF r.id IS NULL THEN RAISE EXCEPTION 'FALHOU: (a) a linha gravada não existe'; END IF;
  IF r.iht_pct IS DISTINCT FROM 25 THEN RAISE EXCEPTION 'FALHOU: (a) iht_pct = % (esperado 25)', r.iht_pct; END IF;
  IF num_nonnulls(r.subsidio_limite_min, r.subsidio_valor_hora, r.subsidio_valor_dia, r.he_pct_dia_util, r.he_pct_feriado,
                  r.he_pct_descanso, r.he_limite_anual_min, r.km_valor, r.ajudas_custo_dia) <> 0 THEN
    RAISE EXCEPTION 'FALHOU: (a) há valores não nulos além de iht_pct: %', row_to_json(r);
  END IF;
  IF r.valido_de <> current_setting('teste.data')::date OR r.substituida_em IS NOT NULL THEN
    RAISE EXCEPTION 'FALHOU: (a) data/estado errados: %', row_to_json(r);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM hr_regras_salariais_eventos e WHERE e.regra_id = r.id AND e.accao = 'criar'
                    AND (e.depois ->> 'iht_pct')::numeric = 25 AND e.depois -> 'km_valor' = 'null'::jsonb) THEN
    RAISE EXCEPTION 'FALHOU: (a) sem evento criar com os NULLs';
  END IF;
  IF (hr_regras_salariais_em(r.organization_id, r.valido_de) ->> 'id')::uuid IS DISTINCT FROM r.id THEN
    RAISE EXCEPTION 'FALHOU: (a) hr_regras_salariais_em não devolve a versão nova';
  END IF;
END $t$;

-- ─── f. Horas extra com limite NULL → 6000, omissao ─────────────────────────
DO $t$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM hr_horas_extra_pessoa_ctx(current_setting('teste.org')::uuid, gen_random_uuid(), current_setting('teste.data')::date);
  IF r.limite_min IS DISTINCT FROM 6000 OR r.limite_origem IS DISTINCT FROM 'omissao' THEN
    RAISE EXCEPTION 'FALHOU: (f) limite NULL deu % / % (esperado 6000 / omissao)', r.limite_min, r.limite_origem;
  END IF;
END $t$;

-- ─── b, c, d. Recusas ───────────────────────────────────────────────────────
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_org uuid := current_setting('teste.org')::uuid;
  v_dt  date := current_setting('teste.data')::date;
  c     record;
BEGIN
  PERFORM set_config('request.jwt.claims', current_setting('teste.claims'), true);
  FOR c IN SELECT * FROM (VALUES
    -- b. intervalos e casas decimais
    ('b iht 51',            '{"iht_pct": 51, "noturnas": []}',               '23514', 'regras_salariais_fora_de_intervalo'),
    ('b km negativo',       '{"km_valor": -0.01, "noturnas": []}',           '23514', 'regras_salariais_fora_de_intervalo'),
    ('b limite 0',          '{"he_limite_anual_min": 0, "noturnas": []}',    '23514', 'regras_salariais_fora_de_intervalo'),
    ('b subsidio 1441',     '{"subsidio_limite_min": 1441, "noturnas": []}', '23514', 'regras_salariais_fora_de_intervalo'),
    ('b tres casas',        '{"km_valor": 0.401, "noturnas": []}',           '22023', 'regras_salariais_valor_invalido'),
    ('b minutos decimais',  '{"he_limite_anual_min": 10.5, "noturnas": []}', '22023', 'regras_salariais_valor_invalido'),
    -- c. tipos, chaves, noturnas
    ('c texto',             '{"iht_pct": "25", "noturnas": []}',             '22023', 'regras_salariais_valor_invalido'),
    ('c booleano',          '{"km_valor": true, "noturnas": []}',            '22023', 'regras_salariais_valor_invalido'),
    ('c objecto',           '{"ajudas_custo_dia": {}, "noturnas": []}',      '22023', 'regras_salariais_valor_invalido'),
    ('c chave desconhecida','{"iht": 25, "noturnas": []}',                   '22023', 'regras_salariais_valor_invalido'),
    ('c noturnas em falta', '{"iht_pct": 25}',                               '23502', 'regras_salariais_dados_em_falta'),
    ('c noturnas null',     '{"iht_pct": 25, "noturnas": null}',             '23502', 'regras_salariais_dados_em_falta'),
    ('c noturnas objecto',  '{"iht_pct": 25, "noturnas": {}}',               '22023', 'regras_salariais_valor_invalido'),
    ('c regra lista',       '[]',                                            '22023', 'regras_salariais_valor_invalido')
  ) AS t(caso, regra, estado, prefixo)
  LOOP
    BEGIN
      PERFORM public.rpc_hr_regras_salariais_guardar(v_org, v_dt, c.regra::jsonb);
      RAISE EXCEPTION 'FALHOU: (%) foi aceite: %', c.caso, c.regra;
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM LIKE 'FALHOU:%' THEN RAISE; END IF;
      IF SQLSTATE <> c.estado OR SQLERRM NOT LIKE c.prefixo || '%' THEN
        RAISE EXCEPTION 'FALHOU: (%) esperado % %, veio % %', c.caso, c.estado, c.prefixo, SQLSTATE, SQLERRM;
      END IF;
    END;
  END LOOP;

  -- d. sem permissão
  PERFORM set_config('request.jwt.claims', current_setting('teste.claims_sem'), true);
  BEGIN
    PERFORM public.rpc_hr_regras_salariais_guardar(v_org, v_dt, '{"iht_pct": 25, "noturnas": []}'::jsonb);
    RAISE EXCEPTION 'FALHOU: (d) sem hr.vencimento.codigos.gerir foi aceite';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'FALHOU:%' THEN RAISE; END IF;
    IF SQLSTATE <> '42501' OR SQLERRM NOT LIKE 'regras_salariais_sem_permissao%' THEN
      RAISE EXCEPTION 'FALHOU: (d) esperado 42501 regras_salariais_sem_permissao, veio % %', SQLSTATE, SQLERRM;
    END IF;
  END;
  -- o core continua sem EXECUTE para authenticated
  BEGIN
    PERFORM public.hr_regras_salariais_guardar_core(v_org, v_dt, '{"noturnas": []}'::jsonb, NULL);
    RAISE EXCEPTION 'FALHOU: (d) authenticated executou hr_regras_salariais_guardar_core';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $t$;
RESET ROLE;

-- ─── e. Regra completa como hoje (mesma data = corrigir) ────────────────────
SET LOCAL ROLE authenticated;
DO $t$
DECLARE v_id uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', current_setting('teste.claims'), true);
  v_id := public.rpc_hr_regras_salariais_guardar(
    current_setting('teste.org')::uuid, current_setting('teste.data')::date,
    '{"subsidio_limite_min": 300, "subsidio_valor_hora": 1.5, "subsidio_valor_dia": 10.2,
      "he_pct_dia_util": 25, "he_pct_feriado": 100, "he_pct_descanso": 50, "he_limite_anual_min": 9000,
      "iht_pct": 20, "km_valor": 0.4, "ajudas_custo_dia": 62.75,
      "noturnas": [{"hora_inicio": "22:00", "hora_fim": "07:00", "percentagem": 25}]}'::jsonb);
  PERFORM set_config('teste.id_e', v_id::text, true);
END $t$;
RESET ROLE;

DO $t$
DECLARE r record; v_ant record;
BEGIN
  SELECT * INTO r FROM hr_regras_salariais WHERE id = current_setting('teste.id_e')::uuid;
  IF r.id IS NULL
     OR ROW(r.subsidio_limite_min, r.subsidio_valor_hora, r.subsidio_valor_dia, r.he_pct_dia_util, r.he_pct_feriado,
            r.he_pct_descanso, r.he_limite_anual_min, r.iht_pct, r.km_valor, r.ajudas_custo_dia)
        IS DISTINCT FROM ROW(300, 1.5, 10.2, 25, 100, 50, 9000, 20, 0.4, 62.75) THEN
    RAISE EXCEPTION 'FALHOU: (e) regra completa gravada errada: %', row_to_json(r);
  END IF;
  IF (SELECT count(*) FROM hr_regras_salariais_noturnas n WHERE n.regra_id = r.id) <> 1 THEN
    RAISE EXCEPTION 'FALHOU: (e) faixa noturna não gravada';
  END IF;
  SELECT * INTO v_ant FROM hr_regras_salariais WHERE id = current_setting('teste.id_a')::uuid;
  IF v_ant.substituida_em IS NULL THEN RAISE EXCEPTION 'FALHOU: (e) a versão de (a) não ficou substituída'; END IF;
  IF NOT EXISTS (SELECT 1 FROM hr_regras_salariais_eventos e WHERE e.regra_id = r.id AND e.accao = 'corrigir'
                    AND (e.antes ->> 'iht_pct')::numeric = 25 AND e.antes -> 'km_valor' = 'null'::jsonb) THEN
    RAISE EXCEPTION 'FALHOU: (e) sem evento corrigir com o antes (NULLs) de (a)';
  END IF;
END $t$;

-- ─── f2. Com limite na regra → regra ─────────────────────────────────────────
DO $t$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM hr_horas_extra_pessoa_ctx(current_setting('teste.org')::uuid, gen_random_uuid(), current_setting('teste.data')::date);
  IF r.limite_min IS DISTINCT FROM 9000 OR r.limite_origem IS DISTINCT FROM 'regra' THEN
    RAISE EXCEPTION 'FALHOU: (f2) limite da regra deu % / % (esperado 9000 / regra)', r.limite_min, r.limite_origem;
  END IF;
END $t$;

-- ─── g. Estrutura e acessos ─────────────────────────────────────────────────
DO $t$
DECLARE v_presas text;
BEGIN
  SELECT string_agg(a.attname, ', ') INTO v_presas
    FROM pg_attribute a
   WHERE a.attrelid = 'public.hr_regras_salariais'::regclass
     AND a.attname IN ('subsidio_limite_min', 'subsidio_valor_hora', 'subsidio_valor_dia', 'he_pct_dia_util', 'he_pct_feriado',
                       'he_pct_descanso', 'he_limite_anual_min', 'iht_pct', 'km_valor', 'ajudas_custo_dia')
     AND a.attnotnull;
  IF v_presas IS NOT NULL THEN RAISE EXCEPTION 'FALHOU: (g) colunas ainda NOT NULL: %', v_presas; END IF;
  IF NOT has_function_privilege('authenticated', 'public.rpc_hr_regras_salariais_guardar(uuid,date,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.rpc_hr_regras_salariais_guardar(uuid,date,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.hr_horas_extra_pessoa_ctx(uuid,uuid,date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.hr_horas_extra_pessoa_ctx(uuid,uuid,date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FALHOU: (g) EXECUTE das funções mudou';
  END IF;
END $t$;

SELECT 'OK: (a) só iht_pct com NULLs, (f) limite NULL = 6000/omissao, (b) intervalos e casas decimais, (c) tipos, chave desconhecida e noturnas, (d) sem permissão 42501 e core fechado, (e) regra completa e corrigir, (f2) limite da regra, (g) colunas e EXECUTE.' AS resultado;

ROLLBACK;
