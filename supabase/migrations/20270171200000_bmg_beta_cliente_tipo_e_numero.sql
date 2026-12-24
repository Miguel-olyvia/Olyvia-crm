-- ==============================================================================
-- 20270171200000 — BMG Beta: tipo e número do cliente (24/12/2026)
-- ==============================================================================
-- codigo: o número do cliente na própria BMG Services (o das pastas da BMGest). O número em cada empresa de baixo está em bmg_beta_cliente_empresas.
-- tipo: condomínio, empresa, particular ou instituição. Os dois podem ficar vazios.
-- Não altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_clientes') IS NULL THEN RAISE EXCEPTION 'G1: falta a estrutura da BMG Beta.'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_beta_clientes' AND column_name IN ('codigo', 'tipo')) THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END;
$guardas$;

ALTER TABLE public.bmg_beta_clientes
  ADD COLUMN codigo text NULL CONSTRAINT bmg_beta_clientes_codigo_check CHECK (codigo IS NULL OR length(btrim(codigo)) BETWEEN 1 AND 40),
  ADD COLUMN tipo   text NULL CONSTRAINT bmg_beta_clientes_tipo_check CHECK (tipo IS NULL OR tipo IN ('condominio', 'empresa', 'particular', 'instituicao'));

NOTIFY pgrst, 'reload schema';
COMMIT;
