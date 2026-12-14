-- 20270138700000: custo do pessoal de escritório lido do RH como o Processamento Salarial (14/12/2026).
--
-- public.cat_custo_pessoal_escritorio(p_org) só lia pessoas_retribuicoes.valor_base: quem não tinha retribuição ficava de fora
-- (22 de 28 não-técnicos na Mudelar, 4 deles com cargo com salário) e a isenção de horário (IHT) não contava.
-- Regra nova (aprovada pelo PM):
--   1. Salário mensal R = a retribuição em vigor hoje (como antes, com as mesmas conversões de periodicidade);
--      sem retribuição, o salário do cargo em vigor hoje: cargo por public.fn_rh_pessoa_cargo_vigente (pessoas_cargos em vigor,
--      senão pessoas.cargo_id — a mesma convenção de fn_rh_custo_hora_pessoa_em_det), salário por public.hr_cargo_salario_em
--      convertido como em fn_rh_custo_hora_cargo_em. Sem o filtro tecnico_obra (aqui só entram não-técnicos).
--   2. IHT: com direito em pessoas_direitos_salariais.iht = true, soma R × iht_pct / 100 por mês, com iht_pct da regra salarial
--      em vigor hoje (public.hr_regras_salariais_em). Sem percentagem definida, não se soma nada (como o Processamento).
--      O IHT paga-se 12 vezes (os subsídios de férias e de Natal assentam só em R) e fica fora da base da TSU e dos seguros
--      (contasDoMes.ts: base da TSU sem IHT; seguro só sobre o salário base).
--   3. Custo do mês = (R × meses × (1 + TSU) + IHT × 12 + max(seguros, 5 % × R × meses)) ÷ 12.
--   Subsídio de alimentação fora (subsidio_valor_dia da regra está vazio na Mudelar; precisaria de uma estimativa de dias).
-- Saída: as mesmas chaves (mensal, pessoas, com_salario, sem_salario) + pelo_cargo (nomes contados pelo cargo) e com_iht (contagem).
-- Nunca sai o salário de cada pessoa.

CREATE OR REPLACE FUNCTION public.cat_custo_pessoal_escritorio(p_org uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Toda a pessoa viva, sem saída, que NÃO é técnico de obra (fn_rh_pessoa_tecnica): financeiro, RH, informática, direção, comerciais,
  -- supervisores… Custo do mês = a conta do Catálogo para o salário (fn_cat_custo_hora_salario) sem dividir por horas, mais o IHT:
  -- (R × meses × (1 + TSU) + IHT × 12 + max(seguros, 5 % de R × meses)) ÷ 12.
  -- R = retribuição em vigor; sem ela, o salário do cargo em vigor (20270138700000). IHT = R × iht_pct da regra em vigor, só com direito.
  WITH d AS (SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date AS d0),
  par AS (SELECT coalesce(max(meses), 14) AS meses, coalesce(max(tsu), 23.75) AS tsu, coalesce(max(seguros_ano), 713) AS seguros
            FROM public.cat_parametros WHERE organization_id = p_org),
  reg AS (SELECT (public.hr_regras_salariais_em(p_org, d.d0) ->> 'iht_pct')::numeric AS iht_pct FROM d),
  esc AS (
    SELECT p.id, p.nome_completo AS nome,
           (SELECT v.horas_semanais_equivalentes FROM public.pessoas_vinculos v
             WHERE v.organization_id = p_org AND v.pessoa_id = p.id AND v.deleted_at IS NULL
               AND v.data_inicio <= d.d0 AND (v.data_fim IS NULL OR v.data_fim >= d.d0)
             ORDER BY (v.estado = 'activo') DESC NULLS LAST, v.data_inicio DESC LIMIT 1) AS horas_semana
      FROM public.pessoas p, d
     WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= d.d0)
       AND NOT public.fn_rh_pessoa_tecnica(p_org, p.id)
  ),
  ret AS (
    SELECT e.id, e.nome,
           (SELECT CASE r.periodicidade
                     WHEN 'mensal' THEN r.valor_base
                     WHEN 'semanal' THEN r.valor_base * 52 / 12
                     WHEN 'hora' THEN r.valor_base * coalesce(nullif(e.horas_semana, 0), 40) * 52 / 12
                     WHEN 'anual' THEN r.valor_base / nullif(par.meses, 0)
                   END
              FROM public.pessoas_retribuicoes r
             WHERE r.organization_id = p_org AND r.pessoa_id = e.id AND r.deleted_at IS NULL
               AND (r.valido_de IS NULL OR r.valido_de <= d.d0) AND (r.valido_ate IS NULL OR r.valido_ate >= d.d0)
             ORDER BY r.valido_de DESC NULLS LAST, r.created_at DESC LIMIT 1) AS pela_ret,
           (SELECT CASE s.periodicidade
                     WHEN 'mensal' THEN s.salario_base
                     WHEN 'semanal' THEN s.salario_base * 52 / 12
                     WHEN 'hora' THEN s.salario_base * coalesce(nullif(c.horas_referencia, 0), nullif(e.horas_semana, 0), 40) * 52 / 12
                     WHEN 'anual' THEN s.salario_base / nullif(par.meses, 0)
                   END
              FROM public.hr_cargos c CROSS JOIN LATERAL public.hr_cargo_salario_em(c.id, d.d0) s
             WHERE c.id = public.fn_rh_pessoa_cargo_vigente(e.id, d.d0) AND c.organization_id = p_org AND c.deleted_at IS NULL
             LIMIT 1) AS pelo_cargo,
           EXISTS (SELECT 1 FROM public.pessoas_direitos_salariais ds
                    WHERE ds.organization_id = p_org AND ds.pessoa_id = e.id AND ds.iht) AS direito_iht
      FROM esc e, d, par
  ),
  sal AS (
    SELECT r.id, r.nome, r.direito_iht,
           CASE WHEN r.pela_ret > 0 THEN r.pela_ret WHEN r.pelo_cargo > 0 THEN r.pelo_cargo END AS mensal,
           (r.pela_ret IS NULL OR r.pela_ret <= 0) AND r.pelo_cargo > 0 AS via_cargo
      FROM ret r
  ),
  cus AS (
    SELECT s.*, CASE WHEN s.direito_iht AND s.mensal > 0 THEN s.mensal * reg.iht_pct / 100 END AS iht,
           CASE WHEN s.mensal > 0
                THEN (s.mensal * par.meses * (1 + par.tsu / 100)
                      + coalesce(CASE WHEN s.direito_iht THEN s.mensal * reg.iht_pct / 100 END, 0) * 12
                      + greatest(par.seguros, s.mensal * par.meses * 0.05)) / 12 END AS custo
      FROM sal s, par, reg
  )
  SELECT jsonb_build_object(
    'mensal', round(coalesce(sum(c.custo), 0), 2),
    'pessoas', count(*),
    'com_salario', count(c.custo),
    'sem_salario', coalesce(jsonb_agg(c.nome ORDER BY c.nome) FILTER (WHERE c.custo IS NULL), '[]'::jsonb),
    'pelo_cargo', coalesce(jsonb_agg(c.nome ORDER BY c.nome) FILTER (WHERE c.custo IS NOT NULL AND c.via_cargo), '[]'::jsonb),
    'com_iht', count(c.iht))
  FROM cus c
$function$;

COMMENT ON FUNCTION public.cat_custo_pessoal_escritorio(uuid) IS
  'Custo mensal do pessoal que não é técnico de obra, ao vivo: (R × meses × (1+TSU) + IHT × 12 + max(seguros, 5 % de R × meses)) ÷ 12; R = retribuição em vigor, senão o salário do cargo em vigor; IHT = R × iht_pct da regra salarial em vigor, só com direito (pessoas_direitos_salariais.iht). Só o total sai para fora; nunca o salário de cada pessoa.';

REVOKE ALL ON FUNCTION public.cat_custo_pessoal_escritorio(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cat_custo_pessoal_escritorio(uuid) TO service_role;
