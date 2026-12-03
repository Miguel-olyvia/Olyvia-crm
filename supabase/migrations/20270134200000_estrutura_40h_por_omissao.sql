-- 20270134200000: técnico de obra sem horas no contrato, ou sem contrato, conta 40 h por semana (03/12).
--
-- Decisão do Rafael (03/12): «mete a todos 40 h semanais nos técnicos». Até aqui (20270134100000) o técnico sem horas semanais no
-- contrato ficava fora da conta e, sem nenhum, a taxa caía para cat_parametros.horas_mes (672 h). Agora:
--   - com horas no contrato (pessoas_vinculos / pessoas_vinculos_horas): as do contrato, como antes;
--   - contrato sem horas: 40 h/semana, nos dias e com a regra de feriados do contrato;
--   - sem contrato: 40 h/semana, a janela inteira, segunda a sexta, sem trabalhar feriados, férias da lei.
--   O detalhe diz de onde vieram as horas (horas_origem = contrato | omissao_40h) e o que falta no RH.
-- Só muda public.cat_horas_produtivas (partiu da definição VIVA de 03/12); EXECUTE igual (só service_role).
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal. Levar na promoção junto com a 20270134100000.

CREATE OR REPLACE FUNCTION public.cat_horas_produtivas(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  d0 date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  d1 date;
  v_fer date[];
  v_tec jsonb;
  v_soma numeric;
  v_n int;
  v_par numeric;
  v_mes numeric;
BEGIN
  IF p_org IS NULL THEN RETURN NULL; END IF;
  d1 := (d0 + interval '12 months' - interval '1 day')::date;   -- janela móvel: os próximos 12 meses

  -- Feriados da janela: os 13 obrigatórios (Código do Trabalho, art. 234.º; Páscoa pelo cálculo gregoriano) e os do calendário da
  -- empresa (schedule_holidays: os da organização e os de PT, a mesma regra de ops_obra_dias_uteis_lista).
  WITH anos AS (SELECT generate_series(extract(year FROM d0)::int, extract(year FROM d1)::int) AS y),
  s1 AS (SELECT y, y % 19 AS a, y / 100 AS b, y % 100 AS c FROM anos),
  s2 AS (SELECT s1.*, b / 4 AS d, b % 4 AS e, (b + 8) / 25 AS f FROM s1),
  s3 AS (SELECT s2.*, (b - f + 1) / 3 AS g FROM s2),
  s4 AS (SELECT s3.*, (19 * a + b - d - g + 15) % 30 AS h, c / 4 AS i, c % 4 AS k FROM s3),
  s5 AS (SELECT s4.*, (32 + 2 * e + 2 * i - h - k) % 7 AS l FROM s4),
  s6 AS (SELECT s5.*, (a + 11 * h + 22 * l) / 451 AS m FROM s5),
  pascoa AS (SELECT y, make_date(y, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1) AS p FROM s6),
  nac AS (
    SELECT unnest(ARRAY[make_date(y, 1, 1), p - 2, p, make_date(y, 4, 25), make_date(y, 5, 1), p + 60, make_date(y, 6, 10),
                        make_date(y, 8, 15), make_date(y, 10, 5), make_date(y, 11, 1), make_date(y, 12, 1), make_date(y, 12, 8),
                        make_date(y, 12, 25)]) AS dia
      FROM pascoa)
  SELECT coalesce(array_agg(g.dia ORDER BY g.dia), ARRAY[]::date[]) INTO v_fer
    FROM (SELECT gs::date AS dia FROM generate_series(d0, d1, interval '1 day') gs) g
   WHERE g.dia IN (SELECT nac.dia FROM nac)
      OR EXISTS (SELECT 1 FROM public.schedule_holidays sh
                  WHERE (sh.organization_id = p_org OR (sh.organization_id IS NULL AND upper(sh.country_code) = 'PT'))
                    AND ((coalesce(sh.is_recurring, false) = false AND sh.holiday_date = g.dia)
                         OR (coalesce(sh.is_recurring, false) = true AND to_char(sh.holiday_date, 'MM-DD') = to_char(g.dia, 'MM-DD'))));

  -- Os técnicos de obra: a regra do RH (fn_rh_pessoa_tecnica) — pessoa viva, sem saída, com cargo vigente marcado tecnico_obra.
  WITH tec AS (
    SELECT p.id, p.nome_completo AS nome, c.nome AS cargo, p.data_saida
      FROM public.pessoas p
      JOIN public.hr_cargos c ON c.id = public.fn_rh_pessoa_cargo_vigente(p.id, d0) AND c.organization_id = p.organization_id
     WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= d0)
       AND c.tecnico_obra AND c.deleted_at IS NULL
  ),
  -- o contrato que toca a janela (o ativo primeiro, depois o mais recente). 03/12: técnico sem contrato conta na mesma, a janela inteira,
  -- de segunda a sexta, sem trabalhar feriados, com 40 h por semana (decisão do Rafael: «mete a todos 40 h semanais nos técnicos»)
  vin AS (
    SELECT t.id, v.vid, coalesce(v.data_inicio, d0) AS data_inicio, v.data_fim, coalesce(v.politica_feriados, 'nao_laboral') AS politica_feriados,
           v.hs, coalesce(v.dsem, ARRAY['seg','ter','qua','qui','sex']) AS dsem
      FROM tec t
      LEFT JOIN LATERAL (
        SELECT v.id AS vid, v.data_inicio, v.data_fim, v.politica_feriados, v.horas_semanais_equivalentes AS hs,
               CASE WHEN v.dias_uteis IS NULL OR cardinality(v.dias_uteis) = 0 THEN ARRAY['seg','ter','qua','qui','sex'] ELSE v.dias_uteis END AS dsem
          FROM public.pessoas_vinculos v
         WHERE v.pessoa_id = t.id AND v.organization_id = p_org AND v.deleted_at IS NULL
           AND v.data_inicio <= d1 AND (v.data_fim IS NULL OR v.data_fim >= d0)
         ORDER BY (v.estado = 'activo') DESC NULLS LAST, v.data_inicio DESC LIMIT 1) v ON true
  ),
  -- cada dia de trabalho da pessoa na janela, com as horas desse dia (as horas do contrato em vigor nesse dia ÷ dias de trabalho da semana)
  dias AS (
    SELECT vi.id, g.dia,
           coalesce((SELECT h.horas_semanais_equivalentes FROM public.pessoas_vinculos_horas h
                      WHERE h.vinculo_id = vi.vid AND h.deleted_at IS NULL
                        AND (h.valido_de IS NULL OR h.valido_de <= g.dia) AND (h.valido_ate IS NULL OR h.valido_ate >= g.dia)
                      ORDER BY h.valido_de DESC NULLS LAST LIMIT 1), vi.hs, 40) / cardinality(vi.dsem) AS h_dia
      FROM vin vi
      JOIN tec t ON t.id = vi.id
     CROSS JOIN LATERAL (SELECT gs::date AS dia
                           FROM generate_series(greatest(d0, vi.data_inicio), least(d1, coalesce(vi.data_fim, d1), coalesce(t.data_saida, d1)),
                                                interval '1 day') gs) g
     WHERE (ARRAY['seg','ter','qua','qui','sex','sab','dom'])[extract(isodow FROM g.dia)::int] = ANY (vi.dsem)
       AND (vi.politica_feriados = 'trabalho_habitual' OR NOT (g.dia = ANY (v_fer)))
  ),
  porp AS (
    SELECT d.id, count(*) AS n_dias, sum(d.h_dia) AS h_tot FROM dias d GROUP BY d.id
  ),
  -- férias: o direito registado no RH (tipo FERIAS), na parte que cai na janela; sem registo, os 22 dias úteis da lei
  -- (art. 238.º), na proporção da janela que a pessoa trabalha.
  -- (a parte da janela coberta por um direito registado usa o direito; a parte sem registo — por ex. o ano seguinte — usa a lei)
  fer0 AS (
    SELECT vi.id, greatest(d0, vi.data_inicio) AS ini, least(d1, coalesce(vi.data_fim, d1), coalesce(t.data_saida, d1)) AS fim
      FROM vin vi JOIN tec t ON t.id = vi.id
  ),
  fer1 AS (
    SELECT f.id, f.ini, f.fim,
           sum(dr.dias_direito * (least(dr.periodo_fim, f.fim) - greatest(dr.periodo_inicio, f.ini) + 1)::numeric
               / nullif(dr.periodo_fim - dr.periodo_inicio + 1, 0)) AS dias_rh,
           -- (least/greatest ignoram NULL: sem direito, a linha vazia do LEFT JOIN não pode contar como coberta)
           sum(CASE WHEN dr.id IS NOT NULL AND dr.dias_direito IS NOT NULL
                    THEN least(dr.periodo_fim, f.fim) - greatest(dr.periodo_inicio, f.ini) + 1 END) AS dias_cobertos
      FROM fer0 f
      LEFT JOIN public.pessoas_ausencias_direitos dr
             ON dr.pessoa_id = f.id AND dr.organization_id = p_org AND dr.periodo_inicio <= f.fim AND dr.periodo_fim >= f.ini
            AND EXISTS (SELECT 1 FROM public.hr_ausencias_tipos ty WHERE ty.id = dr.tipo_id AND ty.codigo = 'FERIAS')
     GROUP BY f.id, f.ini, f.fim
  ),
  fer AS (
    SELECT f.id, f.dias_rh,
           coalesce(f.dias_rh, 0) + 22 * greatest(f.fim - f.ini + 1 - coalesce(f.dias_cobertos, 0), 0)::numeric / (d1 - d0 + 1) AS dias,
           CASE WHEN f.dias_rh IS NULL THEN 'lei'
                WHEN coalesce(f.dias_cobertos, 0) >= f.fim - f.ini + 1 THEN 'rh' ELSE 'rh+lei' END AS origem
      FROM fer1 f
  ),
  linhas AS (
    SELECT t.id, t.nome, t.cargo,
           vi.vid IS NOT NULL AS tem_contrato,
           vi.hs IS NOT NULL AS tem_horas,
           coalesce(vi.hs, 40) AS horas_semana,
           pp.n_dias,
           round(coalesce(f.dias, 0), 1) AS ferias,
           f.origem AS ferias_origem,
           CASE WHEN pp.h_tot > 0 AND pp.n_dias > 0
                THEN round(pp.h_tot - coalesce(f.dias, 0) * pp.h_tot / pp.n_dias, 1) END AS horas
      FROM tec t
      LEFT JOIN vin vi ON vi.id = t.id
      LEFT JOIN porp pp ON pp.id = t.id
      LEFT JOIN fer f ON f.id = t.id
  )
  SELECT jsonb_agg(jsonb_build_object(
           'id', l.id, 'nome', l.nome, 'cargo', l.cargo, 'horas_semana', l.horas_semana, 'horas_origem', CASE WHEN l.tem_horas THEN 'contrato' ELSE 'omissao_40h' END, 'dias_trabalho', l.n_dias,
           'ferias', l.ferias, 'ferias_origem', l.ferias_origem, 'horas', greatest(l.horas, 0),
           'falta', CASE WHEN NOT l.tem_contrato THEN 'sem contrato no RH (conta 40 h)'
                         WHEN NOT l.tem_horas THEN 'sem horas semanais no contrato (conta 40 h)'
                         WHEN coalesce(l.horas, 0) <= 0 THEN 'sem dias de trabalho no período' END)
           ORDER BY l.cargo, l.nome),
         sum(greatest(l.horas, 0)) FILTER (WHERE l.horas > 0),
         count(*) FILTER (WHERE l.horas > 0)
    INTO v_tec, v_soma, v_n
    FROM linhas l;

  SELECT cp.horas_mes INTO v_par FROM public.cat_parametros cp WHERE cp.organization_id = p_org;
  v_mes := round(coalesce(v_soma, 0) / 12, 1);

  RETURN jsonb_build_object(
    'janela_de', d0, 'janela_ate', d1,
    'feriados', to_jsonb(v_fer),
    -- sem nenhum técnico com dados no RH, fica o valor antigo dos parâmetros (para as propostas não ficarem sem estrutura) e diz-se
    'fonte', CASE WHEN v_mes > 0 THEN 'rh' ELSE 'parametros' END,
    'horas_mes', CASE WHEN v_mes > 0 THEN v_mes ELSE v_par END,
    'horas_mes_rh', v_mes,
    'horas_mes_parametros', v_par,
    'horas_ano', round(coalesce(v_soma, 0), 1),
    'tecnicos_contados', coalesce(v_n, 0),
    'tecnicos', coalesce(v_tec, '[]'::jsonb));
END $function$;
