-- ==============================================================================
-- APAGAR-demo-f2e.sql — remove os dados de DEMONSTRAÇÃO da F2e BMG (DEMO-f2e.sql). Não mexe no esquema.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1.
-- ORDEM entre fases: APAGAR-demo-f2e → APAGAR-demo-f2d → APAGAR-demo-f5 → … (antes de apagar as leads [DEMO] da F2).
-- Apaga: os problemas anotados em bmg_demo_registos ('problema_diag_doise') e as anotações.
-- Fica: os problemas migrados do diagnóstico antigo (origem 'migracao'; saem com as leads ou com o REVERTER-f2e), a
-- biblioteca v1 (é a semente da migração, não demonstração) e as linhas de histórico das leads demo («Diagnóstico: problema
-- acrescentado…»), que saem com as leads.
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DELETE FROM public.bmg_op_problemas p USING public.bmg_demo_registos d
 WHERE d.tabela = 'problema_diag_doise' AND d.registo_id = p.id AND p.demo;
DELETE FROM public.bmg_demo_registos WHERE tabela = 'problema_diag_doise';

-- a ordem dos que ficam volta a ser 1..n
UPDATE public.bmg_op_problemas p SET ordem = x.n
  FROM (SELECT id, row_number() OVER (PARTITION BY oportunidade_id ORDER BY ordem, criado_em, id) AS n FROM public.bmg_op_problemas) x
 WHERE x.id = p.id AND p.ordem <> x.n;

SELECT (SELECT count(*) FROM public.bmg_op_problemas WHERE origem <> 'migracao' AND demo) AS problemas_demo_restantes,
       (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'problema_diag_doise') AS anotacoes;

COMMIT;
