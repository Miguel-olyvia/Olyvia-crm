-- ============================================================
-- 20270138200000 · desempenho: as horas produtivas fazem a conta de cada técnico uma vez (11/12/2026)
--
-- cat_horas_produtivas (20270134200000) soma, por técnico, as horas de cada dia de trabalho dos próximos 12 meses (passo porp).
-- O PostgreSQL juntava esse passo na consulta final e refazia-o para cada técnico: medido no testarh (Mudelar, 18 técnicos),
-- 188 calendários e 43 092 consultas às horas dos contratos, quando bastavam 18 e cerca de 4 000. 250 ms por chamada.
-- Corre ao abrir os Negócios (cat_ler_catalogo_servicos) e no Controlo de Gestão (cg_ler_base).
--
-- O que muda: só «AS MATERIALIZED» no passo porp, para que se calcule uma vez. A conta é a mesma.
-- Medido antes de aplicar: 258 e 245 ms -> 40 e 40 ms; o resultado é igual nas 6 organizações.
--
-- Reversão (só como migration nova): voltar a pôr a definição de antes (está em copias.funcoes_2026_12_10).
-- ============================================================
SET lock_timeout = '5s';

DO $m$
DECLARE d0 text;
BEGIN
  d0 := pg_get_functiondef('public.cat_horas_produtivas(uuid)'::regprocedure);
  IF position('porp AS MATERIALIZED (' IN d0) > 0 THEN
    RAISE EXCEPTION '20270138200000 já foi aplicada.';
  END IF;
  IF position('  porp AS (' IN d0) = 0 THEN
    RAISE EXCEPTION 'cat_horas_produtivas não é a de 20270134200000: rever antes de aplicar 20270138200000.';
  END IF;

  -- 0. cópia da definição de antes, e a de antes como pg_temp para conferir
  INSERT INTO copias.funcoes_2026_12_10 (funcao, definicao, copiada_em)
  VALUES ('public.cat_horas_produtivas(uuid) (antes de 20270138200000)', d0, now())
  ON CONFLICT (funcao) DO NOTHING;
  EXECUTE replace(d0, 'CREATE OR REPLACE FUNCTION public.cat_horas_produtivas(', 'CREATE OR REPLACE FUNCTION pg_temp.hp_antes(');

  -- 1. a mesma função, com o passo por técnico calculado uma vez
  EXECUTE replace(d0, '  porp AS (', '  porp AS MATERIALIZED (');
END $m$;

-- 2. conferir: em cada organização, o mesmo resultado que a de antes
DO $c$
DECLARE o record; v_n int := 0;
BEGIN
  FOR o IN SELECT id FROM public.anew_organizations LOOP
    IF public.cat_horas_produtivas(o.id) IS DISTINCT FROM pg_temp.hp_antes(o.id) THEN
      RAISE EXCEPTION 'CONFERIR: cat_horas_produtivas diferente na organização %', o.id;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RAISE NOTICE 'cat_horas_produtivas: % organizações iguais à de antes', v_n;
END $c$;
