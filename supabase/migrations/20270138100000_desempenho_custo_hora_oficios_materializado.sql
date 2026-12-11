-- ============================================================
-- 20270138100000 · desempenho: o custo por hora dos ofícios faz a conta de cada pessoa uma vez (11/12/2026)
--
-- fn_cat_custo_hora_oficios_det (20270137800000) calcula o €/h de cada pessoa e de cada cargo uma vez, nos passos chp e cg0.
-- Mas o PostgreSQL junta esses passos na consulta seguinte e, com o plano que escolhe, volta a calculá-los para cada linha
-- da junção: medido no testarh (Mudelar, como o Rúben), 2 675 chamadas a fn_rh_custo_hora_pessoa por leitura, 0,7 a 0,8 s.
-- A função corre duas vezes ao abrir os Negócios (cat_ler_catalogo_servicos e cg_ler_oficios).
--
-- O que muda: só «AS MATERIALIZED» nos passos chp e cg0, para que se calculem uma vez. A conta é a mesma.
-- Medido antes de aplicar: 22 linhas, 0 diferentes; 793 e 723 ms -> 37 e 35 ms.
--
-- Reversão (só como migration nova): voltar a pôr a definição de antes (está em copias.funcoes_2026_12_10).
-- ============================================================
SET lock_timeout = '5s';

DO $m$
DECLARE d text; d0 text;
BEGIN
  d0 := pg_get_functiondef('public.fn_cat_custo_hora_oficios_det(uuid)'::regprocedure);
  IF position('chp AS MATERIALIZED (' IN d0) > 0 THEN
    RAISE EXCEPTION '20270138100000 já foi aplicada.';
  END IF;
  IF position('chp AS (' IN d0) = 0 OR position('cg0 AS (' IN d0) = 0 THEN
    RAISE EXCEPTION 'fn_cat_custo_hora_oficios_det não é a de 20270137800000: rever antes de aplicar 20270138100000.';
  END IF;

  -- 0. cópia da definição de antes, e a de antes como pg_temp para conferir
  INSERT INTO copias.funcoes_2026_12_10 (funcao, definicao, copiada_em)
  VALUES ('public.fn_cat_custo_hora_oficios_det(uuid) (antes de 20270138100000)', d0, now())
  ON CONFLICT (funcao) DO NOTHING;
  EXECUTE replace(d0, 'CREATE OR REPLACE FUNCTION public.fn_cat_custo_hora_oficios_det(', 'CREATE OR REPLACE FUNCTION pg_temp.fn_det_antes(');

  -- 1. a mesma função, com os dois passos calculados uma vez
  d := replace(replace(d0, 'chp AS (', 'chp AS MATERIALIZED ('), 'cg0 AS (', 'cg0 AS MATERIALIZED (');
  EXECUTE d;
END $m$;

-- 2. conferir: para cada organização com ofícios, o mesmo resultado que a de antes
DO $c$
DECLARE o record; v_dif int; v_n int := 0;
BEGIN
  FOR o IN SELECT DISTINCT s.organization_id AS id FROM ops_skill s LOOP
    SELECT count(*) INTO v_dif FROM (
      (SELECT * FROM public.fn_cat_custo_hora_oficios_det(o.id) EXCEPT ALL SELECT * FROM pg_temp.fn_det_antes(o.id))
      UNION ALL
      (SELECT * FROM pg_temp.fn_det_antes(o.id) EXCEPT ALL SELECT * FROM public.fn_cat_custo_hora_oficios_det(o.id))) x;
    IF v_dif > 0 THEN RAISE EXCEPTION 'CONFERIR: % linhas diferentes (org %)', v_dif, o.id; END IF;
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'fn_cat_custo_hora_oficios_det: % organizações iguais à de antes', v_n;
END $c$;
