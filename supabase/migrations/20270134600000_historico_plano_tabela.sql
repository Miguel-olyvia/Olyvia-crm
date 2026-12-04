-- ============================================================
-- 20270134600000 historico_plano_tabela
-- ============================================================
-- 04/12/2026 (Rúben: «percebe o porquê deste erro que acontece muito e sinto que a plataforma está lenta»; depois «Sim, tabela à parte»).
--
-- O erro «canceling statement due to statement timeout» ao abrir /negocios e /tecnicos vem de obra_ler_negocios: lê o estado_emylia de
-- todas as obras da organização (na Mudelar, cerca de 3,9 MB) e passa dos 8 s. Mais de 70% desse peso é o histórico das alterações ao
-- plano (estado_emylia.mudancasPlano, desde 25/11): só a OB-1050 tinha 807 entradas, 1,4 MB, lidas e regravadas inteiras em cada
-- gravação, em cada leitura e nas releituras de 20 em 20 segundos.
--
-- O que muda:
--   1. ops_obra_historico (nova): uma linha por entrada do histórico (organização, negócio, quando, a entrada inteira em jsonb), sem
--      duplicados (chave = md5 do texto da entrada, única por negócio). RLS ligada e sem políticas: só se lê pela função do ponto 3.
--   2. Um gatilho em ops_obra (antes de inserir ou atualizar): as entradas de estado_emylia.mudancasPlano vão para ops_obra_historico
--      (as repetidas não entram) e no estado ficam só as 40 mais recentes (os agentes e os avisos usam as recentes). Serve para todos os
--      que gravam a obra (obra_guardar_negocio, o servidor dos agentes, versões antigas do ecrã abertas), sem mudar nenhuma função.
--   3. obra_historico_ler(p_org, p_numero): o histórico inteiro de uma obra, do mais antigo para o mais recente, com as mesmas regras de
--      quem vê a obra que obra_ler_negocios (20270112150000): o técnico só as obras onde trabalha; os outros com pessoas.view e o âmbito.
--   4. As obras de agora: o histórico passa para a tabela e o estado fica com as 40 mais recentes. Nada se apaga: a conferência no fim
--      verifica que cada entrada que estava no estado está na tabela.
--
-- O ecrã (Estúdio da obra e Estúdio do plano, «Todas as alterações ao plano») lê o histórico inteiro por obra_historico_ler quando o
-- painel abre, e junta-lhe as alterações que ainda não gravou.
--
-- Reversão (só como migration nova): DROP TRIGGER ops_obra_historico_mover ON public.ops_obra; e, para pôr o histórico de volta no
-- estado: UPDATE ops_obra o SET estado_emylia = jsonb_set(estado_emylia, '{mudancasPlano}', (SELECT jsonb_agg(h.entrada ORDER BY h.q, h.id)
-- FROM ops_obra_historico h WHERE h.negocio_id = o.negocio_id)) WHERE EXISTS (SELECT 1 FROM ops_obra_historico h WHERE h.negocio_id = o.negocio_id);
-- ============================================================
SET lock_timeout = '5s';
SET statement_timeout = '120s';

DO $g$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'ops_obra' AND column_name = 'estado_emylia') THEN
    RAISE EXCEPTION 'ops_obra sem estado_emylia: rever antes de aplicar 20270134600000.';
  END IF;
  IF to_regprocedure('public.fn_neg_so_execucao(uuid,text)') IS NULL OR to_regprocedure('public.fn_neg_ids_do_tecnico(uuid)') IS NULL
     OR to_regprocedure('public.fn_neg_ambito_tudo(uuid,text)') IS NULL OR to_regprocedure('public.fn_neg_ids_com_tarefa(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Faltam as funções de âmbito de obra_ler_negocios: rever antes de aplicar 20270134600000.';
  END IF;
END $g$;

-- ---------------------------------------------------------------- 1. a tabela
CREATE TABLE IF NOT EXISTS public.ops_obra_historico (
  id              bigserial PRIMARY KEY,
  organization_id uuid NOT NULL,
  negocio_id      uuid NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
  chave           text NOT NULL,
  q               timestamptz NOT NULL,
  entrada         jsonb NOT NULL,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ops_obra_historico_unica UNIQUE (negocio_id, chave)
);
CREATE INDEX IF NOT EXISTS ops_obra_historico_neg_q_idx ON public.ops_obra_historico (negocio_id, q);
COMMENT ON TABLE public.ops_obra_historico IS 'O histórico das alterações ao plano de cada obra (antes em ops_obra.estado_emylia.mudancasPlano). Uma linha por entrada, sem repetidas. Lê-se por obra_historico_ler. 20270134600000.';
ALTER TABLE public.ops_obra_historico ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_obra_historico FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ops_obra_historico TO service_role;

-- ---------------------------------------------------------------- 2. o gatilho
CREATE OR REPLACE FUNCTION public.fn_ops_obra_historico_mover() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE
  v_l jsonb; v_n int;
BEGIN
  IF NEW.negocio_id IS NULL OR NEW.estado_emylia IS NULL OR jsonb_typeof(NEW.estado_emylia) <> 'object' THEN RETURN NEW; END IF;
  v_l := NEW.estado_emylia -> 'mudancasPlano';
  IF v_l IS NULL OR jsonb_typeof(v_l) <> 'array' THEN RETURN NEW; END IF;
  v_n := jsonb_array_length(v_l);
  IF v_n = 0 THEN RETURN NEW; END IF;
  INSERT INTO ops_obra_historico (organization_id, negocio_id, chave, q, entrada)
  SELECT NEW.organization_id, NEW.negocio_id, md5(e::text),
         CASE WHEN e->>'q' ~ '^\d{4}-\d{2}-\d{2}T' THEN (e->>'q')::timestamptz ELSE now() END, e
  FROM jsonb_array_elements(v_l) AS e
  WHERE jsonb_typeof(e) = 'object'
  ON CONFLICT (negocio_id, chave) DO NOTHING;
  -- no estado, só as 40 mais recentes (as que chegam no fim da lista)
  IF v_n > 40 THEN
    NEW.estado_emylia := jsonb_set(NEW.estado_emylia, '{mudancasPlano}',
      (SELECT coalesce(jsonb_agg(x.e ORDER BY x.i), '[]'::jsonb) FROM jsonb_array_elements(v_l) WITH ORDINALITY AS x(e, i) WHERE x.i > v_n - 40));
  END IF;
  RETURN NEW;
END $f$;
COMMENT ON FUNCTION public.fn_ops_obra_historico_mover() IS 'Gatilho de ops_obra: as entradas de estado_emylia.mudancasPlano vão para ops_obra_historico e no estado ficam as 40 mais recentes. 20270134600000.';
REVOKE ALL ON FUNCTION public.fn_ops_obra_historico_mover() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ops_obra_historico_mover ON public.ops_obra;
CREATE TRIGGER ops_obra_historico_mover BEFORE INSERT OR UPDATE OF estado_emylia ON public.ops_obra
  FOR EACH ROW EXECUTE FUNCTION public.fn_ops_obra_historico_mover();

-- ---------------------------------------------------------------- 3. a leitura
CREATE OR REPLACE FUNCTION public.obra_historico_ler(p_org uuid, p_numero integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE
  v_neg negocios%ROWTYPE; v_ok boolean;
BEGIN
  SELECT * INTO v_neg FROM negocios WHERE organization_id = p_org AND numero = p_numero AND deleted_at IS NULL;
  IF v_neg.id IS NULL THEN RETURN '[]'::jsonb; END IF;
  -- as mesmas regras de obra_ler_negocios (20270112150000)
  IF public.fn_neg_so_execucao(p_org, 'pessoas.view') THEN
    v_ok := v_neg.id = ANY (public.fn_neg_ids_do_tecnico(p_org));
  ELSE
    PERFORM public.fn_cat_exigir(p_org, 'pessoas.view');
    v_ok := public.fn_neg_ambito_tudo(p_org, 'pessoas.view')
         OR public.fn_ambito_casa(public.crm_scope_keys('pessoas.view'), v_neg.organization_id, ARRAY[v_neg.assigned_to, v_neg.created_by])
         OR v_neg.id = ANY (public.fn_neg_ids_com_tarefa(p_org));
  END IF;
  IF NOT coalesce(v_ok, false) THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((SELECT jsonb_agg(h.entrada ORDER BY h.q, h.id) FROM ops_obra_historico h WHERE h.negocio_id = v_neg.id), '[]'::jsonb);
END $f$;
COMMENT ON FUNCTION public.obra_historico_ler(uuid, integer) IS 'O histórico inteiro das alterações ao plano de uma obra (pelo número do negócio), do mais antigo para o mais recente, com as regras de quem vê a obra de obra_ler_negocios. 20270134600000.';
REVOKE ALL ON FUNCTION public.obra_historico_ler(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obra_historico_ler(uuid, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------- 4. as obras de agora
-- o que estava no estado, para a conferência
DROP TABLE IF EXISTS pg_temp.historico_antes;
CREATE TEMP TABLE historico_antes AS
SELECT o.negocio_id, md5(e::text) AS chave
FROM ops_obra o, jsonb_array_elements(o.estado_emylia -> 'mudancasPlano') AS e
WHERE o.negocio_id IS NOT NULL AND jsonb_typeof(o.estado_emylia -> 'mudancasPlano') = 'array' AND jsonb_typeof(e) = 'object';

-- passar pelo gatilho (mexe só no estado_emylia; atualizada_em fica como está)
UPDATE ops_obra SET estado_emylia = estado_emylia
WHERE negocio_id IS NOT NULL AND jsonb_typeof(estado_emylia -> 'mudancasPlano') = 'array';

-- ---------------------------------------------------------------- conferir
DO $c$
DECLARE v_falta int; v_grande int;
BEGIN
  SELECT count(*) INTO v_falta FROM historico_antes a
  WHERE NOT EXISTS (SELECT 1 FROM ops_obra_historico h WHERE h.negocio_id = a.negocio_id AND h.chave = a.chave);
  IF v_falta > 0 THEN RAISE EXCEPTION 'CONFERIR: % entradas do histórico não chegaram a ops_obra_historico', v_falta; END IF;
  SELECT count(*) INTO v_grande FROM ops_obra WHERE jsonb_array_length(CASE WHEN jsonb_typeof(estado_emylia -> 'mudancasPlano') = 'array' THEN estado_emylia -> 'mudancasPlano' ELSE '[]'::jsonb END) > 40;
  IF v_grande > 0 THEN RAISE EXCEPTION 'CONFERIR: % obras ainda com mais de 40 entradas no estado', v_grande; END IF;
  IF has_function_privilege('anon', 'public.obra_historico_ler(uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'CONFERIR: obra_historico_ler ficou aberta a anon';
  END IF;
  RAISE NOTICE 'Histórico: % entradas em ops_obra_historico.', (SELECT count(*) FROM ops_obra_historico);
END $c$;

DROP TABLE IF EXISTS pg_temp.historico_antes;
