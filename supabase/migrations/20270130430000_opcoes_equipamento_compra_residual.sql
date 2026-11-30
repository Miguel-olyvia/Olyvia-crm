-- 20270130430000: rpc_ativos_opcoes devolve também a COMPRA e o RESIDUAL de cada equipamento do catálogo (30/11, o dono: «quando estamos a
-- escolher um equipamento deve ir buscar o valor e a vida útil que vem do catálogo»).
--
-- Só base de RH. Aditiva: a função e as chaves de sempre ficam como estão; só se acrescentam duas chaves a cada objeto de «equipamentos»
-- ('compra' e 'residual', de cat_equipamentos). O ecrã novo (src/components/ativos/AtivoSheet.tsx, lido em lib/tipos.ts) preenche o valor
-- de compra e a vida útil ao escolher o equipamento de um ativo de serviço; o ecrã antigo ignora as chaves novas, por isso a ordem
-- migration/código não parte nada. O residual só se lê (o formulário não o preenche).
--
-- A função muda por substituição exata de dois trechos na definição que está na base (pg_get_functiondef): se um trecho não estiver lá
-- (uma versão diferente da esperada), pára tudo e nada muda. CREATE OR REPLACE mantém os direitos (GRANT) e a assinatura.

BEGIN;

DO $mig$
DECLARE
  v_oid  oid;
  v_def  text;
  v_novo text;
  v_n1   integer;
  v_n2   integer;
BEGIN
  SELECT p.oid INTO v_oid
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'rpc_ativos_opcoes';
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'AOC01: public.rpc_ativos_opcoes nao existe';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'rpc_ativos_opcoes') <> 1 THEN
    RAISE EXCEPTION 'AOC02: rpc_ativos_opcoes tem mais do que uma assinatura';
  END IF;

  v_def := pg_get_functiondef(v_oid);
  IF position('y.compra' IN v_def) > 0 THEN
    RAISE NOTICE 'AOC03: a funcao ja devolve a compra, nada a fazer';
    RETURN;
  END IF;

  v_n1 := (length(v_def) - length(replace(v_def, '''ativo'', y.ativo)', ''))) / length('''ativo'', y.ativo)');
  v_n2 := (length(v_def) - length(replace(v_def, 'e.uso_ano_horas, e.ativo', ''))) / length('e.uso_ano_horas, e.ativo');
  IF v_n1 <> 1 OR v_n2 <> 1 THEN
    RAISE EXCEPTION 'AOC04: os trechos esperados nao estao (uma so vez) na definicao real da funcao (n1 = %, n2 = %)', v_n1, v_n2;
  END IF;

  v_novo := replace(v_def, '''ativo'', y.ativo)', '''ativo'', y.ativo, ''compra'', y.compra, ''residual'', y.residual)');
  v_novo := replace(v_novo, 'e.uso_ano_horas, e.ativo', 'e.uso_ano_horas, e.ativo, e.compra, e.residual');
  EXECUTE v_novo;
END
$mig$;

-- ------------------------------------------------------------------------------------------------ conferir
DO $conf$
DECLARE
  v_def text;
  v_sec boolean;
  v_cfg text[];
BEGIN
  SELECT pg_get_functiondef(p.oid), p.prosecdef, p.proconfig INTO v_def, v_sec, v_cfg
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'rpc_ativos_opcoes';
  IF position('y.compra' IN v_def) = 0 OR position('e.compra' IN v_def) = 0 OR position('y.residual' IN v_def) = 0 THEN
    RAISE EXCEPTION 'AOC05: a funcao nao devolve a compra e o residual';
  END IF;
  IF position('ativos_exigir' IN v_def) = 0 OR position('uso_ano_horas' IN v_def) = 0 OR position('vida_horas' IN v_def) = 0 THEN
    RAISE EXCEPTION 'AOC06: a funcao perdeu a guarda de permissao ou uma chave de sempre';
  END IF;
  IF NOT v_sec OR v_cfg IS NULL OR NOT ('search_path=""' = ANY (v_cfg)) THEN
    RAISE EXCEPTION 'AOC07: a funcao perdeu SECURITY DEFINER ou o search_path vazio';
  END IF;
  IF has_function_privilege('anon', 'public.rpc_ativos_opcoes(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'AOC08: o papel anon nao pode executar rpc_ativos_opcoes';
  END IF;
END
$conf$;

COMMIT;
