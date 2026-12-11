-- ============================================================
-- 20270137800000 · desempenho: o €/h de todos os ofícios de uma vez (11/12/2026)
--
-- Medido no testarh (Mudelar, como o Rúben): cat_ler_catalogo_servicos 3,2 s, dos quais 3,0 s em
-- fn_cat_custo_hora_oficio_det, chamada uma vez por ofício (22). Cada chamada percorre as pessoas e calcula de novo
-- os ofícios efetivos e o €/h de cada uma (15 + 13 ms por pessoa). cat_ler_catalogo, cg_ler_base e cg_ler_oficios
-- (Controlo de Gestão, 4 a 5 s) fazem o mesmo.
--
-- 1. fn_cat_custo_hora_oficios_det(org): uma linha por ofício da organização, com o MESMO resultado de
--    fn_cat_custo_hora_oficio_det(org, ofício) (mesmas regras, mesma ordem dos nomes), mas cada pessoa e cada cargo
--    calculam-se uma vez. A função antiga fica como está (a regra continua a ser a dela).
-- 2. As quatro leituras passam a juntar-se a esta (troca de texto conferida: se o texto não estiver lá, não muda nada
--    e o script para). Cópia das definições antigas em copias.funcoes_2026_12_10.
-- 3. Conferir: para todos os ofícios de todas as organizações, a nova e a antiga dão o mesmo.
--
-- Reversão: repor as definições guardadas em copias.funcoes_2026_12_10 (funcao like '%20270137800000%') e
-- DROP FUNCTION public.fn_cat_custo_hora_oficios_det(uuid).
-- ============================================================
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.fn_cat_custo_hora_oficios_det(p_org uuid)
RETURNS TABLE(skill_id uuid, custo_hora numeric, fonte text, n integer, nomes text[], cargos text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  WITH sk AS (
    SELECT s.id, public.fn_cat_custo_hora_salario(p_org, s.salario_referencia) AS ref
    FROM ops_skill s WHERE s.organization_id = p_org
  ),
  pes AS (
    SELECT p.id, p.nome_completo AS nome, p.cargo_id
    FROM pessoas p
    WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= current_date)
  ),
  -- o pré-filtro de fn_cat_custo_hora_oficio_det, por ofício e pessoa
  cand AS (
    SELECT sk.id AS skill, pes.id AS pessoa, pes.nome
    FROM sk JOIN pes ON
      EXISTS (SELECT 1 FROM pessoas_oficios po WHERE po.pessoa_id = pes.id AND po.skill_id = sk.id)
      OR EXISTS (SELECT 1 FROM hr_cargos_oficios co WHERE co.skill_id = sk.id AND co.cargo_id IN (pes.cargo_id, public.hr_pessoa_cargo_em(pes.id, current_date)))
  ),
  -- a regra: os ofícios efetivos de cada pessoa, uma vez por pessoa
  ef AS (
    SELECT DISTINCT e.pessoa, x.skill_id
    FROM (SELECT DISTINCT c.pessoa FROM cand c) e
    CROSS JOIN LATERAL public.fn_rh_oficios_efetivos(p_org, e.pessoa) x
  ),
  tec0 AS (
    SELECT c.skill, c.pessoa, c.nome FROM cand c
    WHERE EXISTS (SELECT 1 FROM ef WHERE ef.pessoa = c.pessoa AND ef.skill_id = c.skill)
  ),
  -- o €/h de cada pessoa, uma vez por pessoa
  chp AS (
    SELECT t.pessoa, public.fn_rh_custo_hora_pessoa(p_org, t.pessoa) AS ch
    FROM (SELECT DISTINCT t0.pessoa FROM tec0 t0) t
  ),
  rhs AS (
    SELECT t.skill, round(avg(h.ch), 2) AS med, count(h.ch)::int AS n,
      coalesce(array_agg(t.nome ORDER BY t.nome) FILTER (WHERE h.ch IS NOT NULL), '{}') AS com,
      coalesce(array_agg(t.nome ORDER BY t.nome) FILTER (WHERE h.ch IS NULL), '{}') AS sem
    FROM tec0 t JOIN chp h ON h.pessoa = t.pessoa
    GROUP BY t.skill
  ),
  -- os cargos técnicos ativos e o €/h do salário de cada um, uma vez por cargo
  cg0 AS (
    SELECT c.id, c.nome, public.fn_rh_custo_hora_cargo_em(p_org, c.id, current_date) AS ch
    FROM hr_cargos c
    WHERE c.organization_id = p_org AND c.tecnico_obra AND c.activo AND c.deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM hr_cargos_oficios co JOIN sk ON sk.id = co.skill_id WHERE co.cargo_id = c.id)
  ),
  cgs AS (
    SELECT co.skill_id AS skill, round(avg(g.ch), 2) AS med, count(g.ch)::int AS n,
      coalesce(array_agg(g.nome ORDER BY g.nome), '{}') AS todos,
      coalesce(array_agg(g.nome ORDER BY g.nome) FILTER (WHERE g.ch IS NOT NULL), '{}') AS com
    FROM cg0 g JOIN hr_cargos_oficios co ON co.cargo_id = g.id
    GROUP BY co.skill_id
  )
  SELECT sk.id,
    CASE WHEN coalesce(r.n, 0) > 0 THEN r.med WHEN coalesce(c.n, 0) > 0 THEN c.med ELSE sk.ref END,
    CASE WHEN coalesce(r.n, 0) > 0 THEN 'rh' WHEN coalesce(c.n, 0) > 0 THEN 'cargo' WHEN sk.ref IS NOT NULL THEN 'referencia' ELSE 'sem' END,
    CASE WHEN coalesce(r.n, 0) > 0 THEN r.n WHEN coalesce(c.n, 0) > 0 THEN c.n ELSE 0 END,
    CASE WHEN coalesce(r.n, 0) > 0 THEN r.com ELSE coalesce(r.sem, '{}') END,
    CASE WHEN coalesce(r.n, 0) = 0 AND coalesce(c.n, 0) > 0 THEN c.com ELSE coalesce(c.todos, '{}') END
  FROM sk
  LEFT JOIN rhs r ON r.skill = sk.id
  LEFT JOIN cgs c ON c.skill = sk.id
$f$;
COMMENT ON FUNCTION public.fn_cat_custo_hora_oficios_det(uuid) IS
  'O €/h de todos os ofícios da organização: o mesmo que fn_cat_custo_hora_oficio_det(org, ofício) para cada um, com cada pessoa e cargo calculados uma vez. 20270137800000.';

-- as mesmas permissões que a função de um ofício
REVOKE ALL ON FUNCTION public.fn_cat_custo_hora_oficios_det(uuid) FROM PUBLIC, anon, authenticated;
DO $g$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_function_privilege(r, 'public.fn_cat_custo_hora_oficio_det(uuid,uuid)', 'EXECUTE') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_cat_custo_hora_oficios_det(uuid) TO %I', r);
    END IF;
  END LOOP;
END $g$;

-- ---------------------------------------------------------------- conferir a nova contra a antiga, antes de trocar
DO $c$ DECLARE v_total int; v_dif int; BEGIN
  SELECT count(*), count(*) FILTER (WHERE (o.custo_hora, o.fonte, o.n, o.nomes, o.cargos) IS DISTINCT FROM (nw.custo_hora, nw.fonte, nw.n, nw.nomes, nw.cargos))
  INTO v_total, v_dif
  FROM ops_skill s
  CROSS JOIN LATERAL public.fn_cat_custo_hora_oficio_det(s.organization_id, s.id) o
  LEFT JOIN LATERAL (SELECT x.* FROM public.fn_cat_custo_hora_oficios_det(s.organization_id) x WHERE x.skill_id = s.id) nw ON true;
  IF v_dif > 0 THEN RAISE EXCEPTION 'CONFERIR: % de % ofícios dão outro €/h na função nova', v_dif, v_total; END IF;
  RAISE NOTICE 'fn_cat_custo_hora_oficios_det: % ofícios iguais à função antiga', v_total;
END $c$;

-- ---------------------------------------------------------------- as quatro leituras passam a usar a nova
DO $t$
DECLARE
  f record; d text; nova text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
    ('public.cat_ler_catalogo(uuid)', 'CROSS JOIN LATERAL public.fn_cat_custo_hora_oficio_det(p_org, s.id) d', 'LEFT JOIN public.fn_cat_custo_hora_oficios_det(p_org) d ON d.skill_id = s.id'),
    ('public.cat_ler_catalogo_servicos(uuid)', 'CROSS JOIN LATERAL public.fn_cat_custo_hora_oficio_det(p_org, s.id) d', 'LEFT JOIN public.fn_cat_custo_hora_oficios_det(p_org) d ON d.skill_id = s.id'),
    ('public.cg_ler_base(uuid,boolean)', 'cross join lateral public.fn_cat_custo_hora_oficio_det(o.id,s.id) d', 'left join public.fn_cat_custo_hora_oficios_det(p_org) d on d.skill_id = s.id'),
    ('public.cg_ler_oficios(uuid)', 'cross join lateral public.fn_cat_custo_hora_oficio_det(o.id,s.id) d', 'left join public.fn_cat_custo_hora_oficios_det(p_org) d on d.skill_id = s.id')
  ) AS v(fn, de, para)
  LOOP
    d := pg_get_functiondef(f.fn::regprocedure);
    IF position(f.de IN d) = 0 THEN
      RAISE EXCEPTION 'A definição de % mudou (não tem «%»): rever antes de aplicar 20270137800000.', f.fn, f.de;
    END IF;
    INSERT INTO copias.funcoes_2026_12_10 (funcao, definicao, copiada_em) VALUES (f.fn || ' (antes de 20270137800000)', d, now());
    nova := replace(d, f.de, f.para);
    EXECUTE nova;
  END LOOP;
END $t$;
