-- ==============================================================================
-- 20270171500000 — BMG Beta: o que faz cada fornecedor e quem se chama primeiro (28/12/2026)
-- ==============================================================================
-- descricao: o que faz, numa frase. areas: as especialidades (avac, incendio…). primeira_escolha: as áreas em que é o primeiro a chamar.
-- empresas: que empresas do grupo trabalham com ele. movimentos: quantos documentos houve em cada ano, {"2026": 12}. Nunca valores.
-- Pode correr mais do que uma vez. O portal do fornecedor devolve colunas pelo nome, por isso não mostra nenhuma destas.
-- Não altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_fornecedores') IS NULL THEN RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 14».'; END IF;
END;
$guardas$;

ALTER TABLE public.bmg_beta_fornecedores
  ADD COLUMN IF NOT EXISTS descricao           text   NULL,
  ADD COLUMN IF NOT EXISTS areas               text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS primeira_escolha    text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS empresas            text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS ultimo_movimento_em date   NULL,
  ADD COLUMN IF NOT EXISTS movimentos          jsonb  NOT NULL DEFAULT '{}';

ALTER TABLE public.bmg_beta_fornecedores DROP CONSTRAINT IF EXISTS bmg_beta_fornecedores_areas_check;
ALTER TABLE public.bmg_beta_fornecedores ADD CONSTRAINT bmg_beta_fornecedores_areas_check CHECK (
  (descricao IS NULL OR length(descricao) <= 500)
  AND cardinality(areas) <= 12 AND primeira_escolha <@ areas AND cardinality(primeira_escolha) <= 12
  AND empresas <@ ARRAY['BMGest', 'BM24', 'BMClean', 'BMConcierge']::text[] AND cardinality(empresas) <= 4
  AND jsonb_typeof(movimentos) = 'object');
COMMENT ON COLUMN public.bmg_beta_fornecedores.primeira_escolha IS 'As áreas em que é o primeiro a chamar. Só para a BMG Services: não sai para o portal do fornecedor.';
COMMENT ON COLUMN public.bmg_beta_fornecedores.movimentos IS 'Documentos por ano (faturas, recibos, notas de crédito), sem valores.';

NOTIFY pgrst, 'reload schema';
COMMIT;
