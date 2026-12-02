-- Controlo de Gestão · equipamentos ligados a cada obra, só em leitura (02/12/2026).
--
-- Para cada equipamento do Catálogo (cat_equipamentos não apagados): os serviços a que já está ligado
-- (cat_servico_equipamentos — a mesma ligação que o CG já conta em cg_ler_base → servicos_que_usam) e, por esses serviços,
-- as obras cujo plano vivo os usa: ops_obra.estado_emylia->'plano'->'tasks'[].svcs (chaves) = services.chave da organização.
-- As obras são as mesmas do resto do painel (cg_ler_base → sC/gantt: negócio da organização e não apagado).
-- Devolve { obras: [cada obra uma vez, com inicio e as tarefas (i, nome, fase, dia, dur) que usam equipamento],
--           equip: [por equipamento: { id, obras: [{ id da obra, t: posições das tarefas }] }] }.
-- Só o plano em bruto (inicio, dia, dur): o ecrã converte em datas com a mesma conta do Gantt (dias úteis).
-- Não usa ops_obra_tarefa.servico_id (vazio) nem o painel de exemplo do Estúdio da Obra.
--
-- Leitura à parte, leve, para não pesar a cg_ler_base (statement_timeout de 8 s em authenticated).
-- cg_versao já vigia ops_obra, services, cat_servico_equipamentos e cat_equipamentos: não muda.

CREATE OR REPLACE FUNCTION public.cg_ler_equipamentos_obras(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ctx jsonb;
BEGIN
  -- a mesma verificação de acesso das outras cg_*
  v_ctx := public.cg_contexto(p_org);
  RETURN (
    WITH eq AS (
      SELECT e.id FROM public.cat_equipamentos e WHERE e.organization_id = p_org AND e.apagado_em IS NULL
    ),
    -- serviço → equipamento (o que o Catálogo já liga)
    se AS (
      SELECT DISTINCT se.equipamento_id, s.chave
      FROM public.cat_servico_equipamentos se
      JOIN eq ON eq.id = se.equipamento_id
      JOIN public.services s ON s.id = se.service_id AND s.organization_id = p_org
      WHERE se.organization_id = p_org AND s.chave IS NOT NULL
    ),
    ob AS (
      SELECT ob.id, ob.codigo, ob.estado, nv.numero, ob.estado_emylia->'plano' AS p
      FROM public.ops_obra ob
      JOIN public.negocios nv ON nv.id = ob.negocio_id AND nv.organization_id = p_org AND nv.deleted_at IS NULL
      WHERE ob.organization_id = p_org AND jsonb_typeof(ob.estado_emylia->'plano'->'tasks') = 'array'
    ),
    -- tarefas do plano vivo, pela ordem do plano (i = posição, a partir de 0, como em cg_ler_base → gantt)
    t AS (
      SELECT ob.id AS obra_id, (x.k - 1)::int AS i, x.t
      FROM ob CROSS JOIN LATERAL jsonb_array_elements(ob.p->'tasks') WITH ORDINALITY x(t, k)
      WHERE jsonb_typeof(x.t->'svcs') = 'array'
    ),
    lig AS (
      SELECT DISTINCT se.equipamento_id, t.obra_id, t.i
      FROM t CROSS JOIN LATERAL jsonb_array_elements_text(t.t->'svcs') c(chave)
      JOIN se ON se.chave = c.chave
    ),
    -- as tarefas que usam algum equipamento
    lt AS (SELECT DISTINCT obra_id, i FROM lig),
    -- cada obra uma só vez, só com essas tarefas
    obras AS (
      SELECT jsonb_agg(jsonb_build_object('id', ob.id, 'codigo', ob.codigo, 'numero', ob.numero, 'estado', ob.estado, 'inicio', ob.p->>'inicio', 'tarefas', x.tarefas)
             ORDER BY ob.codigo) AS j
      FROM ob JOIN (
        SELECT t.obra_id, jsonb_agg(jsonb_build_object('i', t.i, 'nome', t.t->>'nome', 'fase', t.t->'fase', 'dia', t.t->'dia', 'dur', t.t->'dur') ORDER BY t.i) AS tarefas
        FROM t JOIN lt ON lt.obra_id = t.obra_id AND lt.i = t.i
        GROUP BY t.obra_id) x ON x.obra_id = ob.id
    ),
    -- por equipamento: a obra e as posições das tarefas (i) que o usam
    por_obra AS (
      SELECT l.equipamento_id, l.obra_id, jsonb_agg(l.i ORDER BY l.i) AS ts
      FROM lig l GROUP BY l.equipamento_id, l.obra_id
    ),
    por_eq AS (
      SELECT po.equipamento_id, jsonb_agg(jsonb_build_object('id', po.obra_id, 't', po.ts) ORDER BY ob.codigo) AS obras
      FROM por_obra po JOIN ob ON ob.id = po.obra_id
      GROUP BY po.equipamento_id
    )
    SELECT jsonb_build_object(
      'versao', 1,
      'gerado_em', now(),
      'obras', coalesce((SELECT j FROM obras), '[]'::jsonb),
      'equip', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', eq.id, 'obras', coalesce(pe.obras, '[]'::jsonb)) ORDER BY eq.id)
        FROM eq LEFT JOIN por_eq pe ON pe.equipamento_id = eq.id), '[]'::jsonb))
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cg_ler_equipamentos_obras(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cg_ler_equipamentos_obras(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.cg_ler_equipamentos_obras(uuid) FROM service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_equipamentos_obras(uuid) TO authenticated;

COMMENT ON FUNCTION public.cg_ler_equipamentos_obras(uuid) IS
  'Controlo de Gestão: por equipamento, as obras (plano vivo) que usam os serviços a que está ligado. Só leitura; acesso por cg_contexto.';
