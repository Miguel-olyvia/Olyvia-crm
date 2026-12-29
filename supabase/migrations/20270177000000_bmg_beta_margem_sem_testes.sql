-- A margem por cliente da BMG deixa de fora as pessoas de teste do RH (número interno TESTE-...).
-- Já vai dentro do «BMG 44 dados de teste do RH»; correr outra vez não faz mal.
DO $b$
DECLARE v_def text; v_novo text; k constant text := $k$WHERE p.organization_id = ANY (v_empresas) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'$k$;
BEGIN
  v_def := pg_get_functiondef('public.bmg_beta_custo_pessoas(uuid)'::regprocedure);
  IF position('TESTE-' IN v_def) = 0 THEN
    IF (length(v_def) - length(replace(v_def, k, ''))) / length(k) <> 1 THEN RAISE EXCEPTION 'M1: a função da margem mudou e não sei onde deixar de fora as pessoas de teste. Nada foi alterado.'; END IF;
    v_novo := replace(v_def, k, k || $k$ AND coalesce(p.numero_interno, '') NOT LIKE 'TESTE-%'$k$);
    EXECUTE v_novo;
  END IF;
END $b$;
