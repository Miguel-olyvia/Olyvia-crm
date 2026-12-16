-- 20270166200000 — BMLar Beta: as tabelas bms_* passam a bmg_beta_* (16/12/2026)
--
-- Regra do Rafael: na base, todas as tabelas do Grupo BMG começam por «bmg_». Os nomes simples (bmg_edificios, bmg_oportunidades…)
-- já são do trabalho dele no Grupo BMLar; as da estrutura Beta ficam em «bmg_beta_» para não chocarem nem se confundirem.
-- Só muda nomes: os dados, a RLS e as permissões ficam iguais.
--   tabelas    bms_clientes, bms_edificios, bms_ativos, bms_negocios  →  bmg_beta_clientes, bmg_beta_edificios, …
--   funções    bms_membro, bms_pode_editar, bms_parte_codigo, bms_trg_codigo_ativo, bms_trg_validar_ativo  →  bmg_beta_…
--   gatilhos, regras (policies), índices e restrições bms_*  →  bmg_beta_*
-- As funções que citam outras pelo nome no corpo (texto) são recriadas a partir da sua própria definição, com os nomes novos.

DO $guardas$
BEGIN
  IF to_regclass('public.bms_clientes') IS NULL THEN
    RAISE EXCEPTION 'G1: não há tabelas bms_* para mudar de nome (a 20270166100000 já correu?).';
  END IF;
  IF to_regclass('public.bmg_beta_clientes') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: as tabelas bmg_beta_* já existem.';
  END IF;
END
$guardas$;

-- 1. Tabelas
ALTER TABLE public.bms_clientes  RENAME TO bmg_beta_clientes;
ALTER TABLE public.bms_edificios RENAME TO bmg_beta_edificios;
ALTER TABLE public.bms_ativos    RENAME TO bmg_beta_ativos;
ALTER TABLE public.bms_negocios  RENAME TO bmg_beta_negocios;

-- 2. Funções (o nome), e depois o corpo das que citam nomes bms_
ALTER FUNCTION public.bms_membro(uuid)              RENAME TO bmg_beta_membro;
ALTER FUNCTION public.bms_pode_editar(uuid)         RENAME TO bmg_beta_pode_editar;
ALTER FUNCTION public.bms_parte_codigo(text, integer) RENAME TO bmg_beta_parte_codigo;
ALTER FUNCTION public.bms_trg_codigo_ativo()        RENAME TO bmg_beta_trg_codigo_ativo;
ALTER FUNCTION public.bms_trg_validar_ativo()       RENAME TO bmg_beta_trg_validar_ativo;

DO $corpos$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_beta\_%'
       AND pg_get_functiondef(p.oid) LIKE '%public.bms\_%'
  LOOP
    -- CREATE OR REPLACE mantém o dono, os GRANT e os gatilhos que usam a função
    EXECUTE replace(pg_get_functiondef(f.oid), 'public.bms_', 'public.bmg_beta_');
  END LOOP;
END
$corpos$;

-- 3. Gatilhos, regras, índices e restrições: só os nomes
DO $nomes$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT t.tgname AS nome, c.relname AS tabela FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
     WHERE NOT t.tgisinternal AND c.relname LIKE 'bmg\_beta\_%' AND t.tgname LIKE 'bms\_%'
  LOOP
    EXECUTE format('ALTER TRIGGER %I ON public.%I RENAME TO %I', r.nome, r.tabela, 'bmg_beta_' || substr(r.nome, 5));
  END LOOP;

  FOR r IN
    SELECT p.polname AS nome, c.relname AS tabela FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
     WHERE c.relname LIKE 'bmg\_beta\_%' AND p.polname LIKE 'bms\_%'
  LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I RENAME TO %I', r.nome, r.tabela, 'bmg_beta_' || substr(r.nome, 5));
  END LOOP;

  FOR r IN
    SELECT co.conname AS nome, c.relname AS tabela FROM pg_constraint co JOIN pg_class c ON c.oid = co.conrelid
     WHERE c.relname LIKE 'bmg\_beta\_%' AND co.conname LIKE 'bms\_%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I RENAME CONSTRAINT %I TO %I', r.tabela, r.nome, 'bmg_beta_' || substr(r.nome, 5));
  END LOOP;

  -- índices que sobram (os das restrições já mudaram com elas)
  FOR r IN
    SELECT i.relname AS nome FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class c ON c.oid = x.indrelid
     WHERE c.relname LIKE 'bmg\_beta\_%' AND i.relname LIKE 'bms\_%'
  LOOP
    EXECUTE format('ALTER INDEX public.%I RENAME TO %I', r.nome, 'bmg_beta_' || substr(r.nome, 5));
  END LOOP;
END
$nomes$;

-- 4. Verificações
DO $verificar$
DECLARE
  v_resto integer;
BEGIN
  SELECT count(*) INTO v_resto FROM (
    SELECT relname AS n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = 'public' AND relname LIKE 'bms\_%'
    UNION ALL SELECT proname FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace WHERE s.nspname = 'public' AND proname LIKE 'bms\_%'
    UNION ALL SELECT polname FROM pg_policy WHERE polname LIKE 'bms\_%'
    UNION ALL SELECT tgname FROM pg_trigger WHERE tgname LIKE 'bms\_%'
    UNION ALL SELECT proname FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
               WHERE s.nspname = 'public' AND proname LIKE 'bmg\_beta\_%' AND pg_get_functiondef(p.oid) LIKE '%public.bms\_%'
  ) x;
  IF v_resto > 0 THEN
    RAISE EXCEPTION 'V1: ficaram % nomes bms_ por mudar.', v_resto;
  END IF;
  RAISE NOTICE 'V1 ok: tudo em bmg_beta_*. Linhas: % clientes, % edifícios, % ativos, % negócios.',
    (SELECT count(*) FROM public.bmg_beta_clientes), (SELECT count(*) FROM public.bmg_beta_edificios),
    (SELECT count(*) FROM public.bmg_beta_ativos), (SELECT count(*) FROM public.bmg_beta_negocios);
END
$verificar$;
