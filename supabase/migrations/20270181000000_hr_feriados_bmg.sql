-- ==============================================================================
-- 20270181000000 — RH: feriados nas quatro empresas e regras salariais da BMClean e da BMConcierge (29/12/2026)
-- ==============================================================================
-- Sem feriados carregados, a folha conta-os como faltas e as férias gastam esses dias. A BMG Services só tinha os 10 de data fixa, vindos dos dados
-- de teste: passam a contar como verdadeiros e ficam quando esses dados saírem.
-- Entram os 13 feriados obrigatórios (artigo 234.º do Código do Trabalho): 10 de data fixa, todos os anos, e Sexta-feira Santa, Páscoa e Corpo de
-- Deus de 2026 a 2035. O Carnaval e os feriados municipais não entram: dependem de cada empresa.
-- A BMClean e a BMConcierge não tinham regras salariais: sem elas não há refeição, horas extra nem noturnas. Entram as do manual do RH, desde
-- 01/12/2026, só onde ainda não há nenhuma. O que o manual não diz para cada empresa fica por preencher. A BMG Services não muda.
-- Não apaga nada e pode correr duas vezes. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE bmg48 ON COMMIT DROP AS
SELECT o.id, o.name AS nome,
       (SELECT u.id FROM public.anew_users u
         WHERE u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.assiduidade.gerir', o.id)
         ORDER BY (lower(u.name) LIKE 'rúben%' OR lower(u.name) LIKE 'ruben%') DESC, u.created_at, u.id LIMIT 1) AS autor
  FROM public.anew_organizations o
 WHERE o.name IN ('BMG Services Beta', 'BMClean Beta', 'BM24 Beta', 'BMConcierge Beta') AND o.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true';

DO $guardas$
BEGIN
  IF (SELECT count(*) FROM bmg48) <> 4 OR (SELECT count(DISTINCT nome) FROM bmg48) <> 4 THEN
    RAISE EXCEPTION 'G1: esperava as quatro empresas da BMG e encontrei: %. Nada foi alterado.', (SELECT coalesce(string_agg(nome, ', ' ORDER BY nome), 'nenhuma') FROM bmg48);
  END IF;
  IF EXISTS (SELECT 1 FROM bmg48 WHERE autor IS NULL) THEN RAISE EXCEPTION 'G2: há uma empresa sem ninguém a gerir a assiduidade. Nada foi alterado.'; END IF;
  IF to_regprocedure('public.bmg_pascoa(integer)') IS NULL OR public.bmg_pascoa(2027) <> DATE '2027-03-28' THEN
    RAISE EXCEPTION 'G3: falta a conta da Páscoa nesta base. Nada foi alterado.';
  END IF;
END;
$guardas$;

CREATE TEMP TABLE bmg48_dias ON COMMIT DROP AS
SELECT f.dia, f.nome, true AS todos_os_anos FROM (VALUES
  (DATE '2026-01-01', 'Ano Novo'), ('2026-04-25', 'Dia da Liberdade'), ('2026-05-01', 'Dia do Trabalhador'), ('2026-06-10', 'Dia de Portugal'),
  ('2026-08-15', 'Assunção de Nossa Senhora'), ('2026-10-05', 'Implantação da República'), ('2026-11-01', 'Todos os Santos'),
  ('2026-12-01', 'Restauração da Independência'), ('2026-12-08', 'Imaculada Conceição'), ('2026-12-25', 'Natal')) f(dia, nome)
UNION ALL
SELECT public.bmg_pascoa(a) + m.dias, m.nome, false
  FROM generate_series(2026, 2035) a CROSS JOIN (VALUES (-2, 'Sexta-feira Santa'), (0, 'Páscoa'), (60, 'Corpo de Deus')) m(dias, nome);

INSERT INTO public.schedule_holidays (organization_id, country_code, name, holiday_date, is_recurring, is_custom, created_by)
SELECT e.id, 'PT', d.nome, d.dia, d.todos_os_anos, false, e.autor
  FROM bmg48 e CROSS JOIN bmg48_dias d
 WHERE NOT EXISTS (SELECT 1 FROM public.schedule_holidays h
                    WHERE h.organization_id = e.id
                      AND CASE WHEN d.todos_os_anos THEN h.is_recurring AND to_char(h.holiday_date, 'MM-DD') = to_char(d.dia, 'MM-DD')
                               ELSE h.holiday_date = d.dia END);

DO $regras$
DECLARE v record; v_fechado date;
BEGIN
  FOR v IN SELECT e.id, e.autor, m.regra FROM bmg48 e JOIN (VALUES
      ('BMClean Beta', '{"subsidio_limite_min":300,"subsidio_valor_hora":0,"subsidio_valor_dia":6.15,"he_pct_dia_util":50,"he_pct_dia_util_seguintes":75,"he_pct_feriado":100,"he_pct_descanso":100,"he_limite_anual_min":6000,"noturnas":[{"hora_inicio":"21:00","hora_fim":"06:00","percentagem":25}]}'::jsonb),
      ('BMConcierge Beta', '{"subsidio_limite_min":300,"subsidio_valor_hora":0,"subsidio_valor_dia":6.15,"he_pct_dia_util":50,"he_pct_dia_util_seguintes":75,"he_pct_feriado":100,"he_pct_descanso":100,"iht_pct":25,"noturnas":[{"hora_inicio":"21:00","hora_fim":"06:00","percentagem":25}]}'::jsonb)
    ) m(nome, regra) ON m.nome = e.nome
    WHERE NOT EXISTS (SELECT 1 FROM public.hr_regras_salariais x WHERE x.organization_id = e.id)
  LOOP
    SELECT max(pp.data_fim) INTO v_fechado FROM public.hr_periodos_processamento pp WHERE pp.organization_id = v.id AND pp.estado = 'fechado';
    PERFORM public.hr_regras_salariais_guardar_core(v.id, greatest(DATE '2026-12-01', v_fechado + 1), v.regra, v.autor);
  END LOOP;
END;
$regras$;

-- Os que vieram com os dados de teste ficam quando esses dados saírem.
DO $teste$
BEGIN
  IF to_regclass('copias.bmg_rh_teste') IS NOT NULL THEN
    UPDATE copias.bmg_rh_teste SET real = true WHERE tabela = 'schedule_holidays' AND NOT real;
  END IF;
END;
$teste$;

DO $verificar$
DECLARE v_falta text;
BEGIN
  SELECT string_agg(e.nome || ' (' || d.nome || ' ' || d.dia || ')', ', ') INTO v_falta FROM bmg48 e CROSS JOIN bmg48_dias d
   WHERE NOT (d.dia = ANY (public.hr_horas_extra_feriados(e.id, d.dia, d.dia)));
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'V1: faltam feriados: %. Nada foi alterado.', left(v_falta, 400); END IF;
  SELECT string_agg(e.nome, ', ') INTO v_falta FROM bmg48 e
   WHERE NOT EXISTS (SELECT 1 FROM public.hr_regras_salariais x WHERE x.organization_id = e.id AND x.substituida_em IS NULL AND x.valido_ate IS NULL);
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'V2: sem regras salariais em vigor: %. Nada foi alterado.', v_falta; END IF;
END;
$verificar$;

SELECT e.nome AS empresa, cardinality(public.hr_horas_extra_feriados(e.id, DATE '2026-12-01', DATE '2026-12-31')) AS dezembro_2026,
       cardinality(public.hr_horas_extra_feriados(e.id, DATE '2027-01-01', DATE '2027-12-31')) AS ano_2027,
       x.subsidio_valor_dia AS refeicao_por_dia, x.he_pct_dia_util || ' / ' || coalesce(x.he_pct_dia_util_seguintes::text, '-') AS extra_1a_e_seguintes
  FROM bmg48 e LEFT JOIN public.hr_regras_salariais x ON x.organization_id = e.id AND x.substituida_em IS NULL AND x.valido_ate IS NULL ORDER BY e.nome;

COMMIT;
