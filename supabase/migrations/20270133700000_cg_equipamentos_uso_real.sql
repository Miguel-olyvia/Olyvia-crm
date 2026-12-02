-- Controlo de Gestão · uso REAL de cada equipamento, a partir das tarefas terminadas das obras. Só leitura (02/12/2026).
--
-- Parte da definição VIVA de cg_ler_equipamentos_obras (pg_get_functiondef no ramo RH, igual à migração 20270133600000)
-- e só acrescenta; a ligação à máquina e os filtros das obras ficam iguais:
--   plano vivo ops_obra.estado_emylia->'plano'->'tasks'[].svcs → services.chave (mesma organização)
--   → cat_servico_equipamentos → cat_equipamentos não apagados; obras com negócio da organização não apagado.
--
-- Tarefa REAL = exec.estado em ('feita','validada'). Em curso ou sem exec não conta.
-- Horas reais da máquina = Σ exec.horas das tarefas reais que a usam. Uma tarefa com várias máquinas conta as horas todas
-- em cada máquina; a mesma tarefa a usar a máquina por 2 serviços conta uma vez só (lig já é DISTINCT por equipamento/obra/tarefa).
-- O custo real (horas × €/h) faz-se no ecrã com o €/h que o painel já mostra (cg_ler_base → eur_hora): esta leitura não repete a fórmula.
--
-- Acrescenta (versao 2):
--   obras[].tarefas[]: estado (exec.estado ou null), horas (exec.horas, número ou null), quem (quem a deu como feita: último envio k='feita')
--   equip[]: horas_reais (Σ acima) e n_reais (n.º de tarefas reais que contam)
-- cg_versao já vigia ops_obra: quando uma tarefa passa a feita, o painel relê.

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
    -- o registo da execução dessas tarefas (exec.estado, exec.horas e quem a deu como feita); não lê fotos
    tx AS (
      SELECT t.obra_id, t.i, t.t,
             t.t->'exec'->>'estado' AS estado,
             CASE WHEN jsonb_typeof(t.t->'exec'->'horas') = 'number' THEN (t.t->'exec'->>'horas')::numeric END AS horas,
             (SELECT e.x->>'quem'
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(t.t->'exec'->'envios') = 'array' THEN t.t->'exec'->'envios' ELSE '[]'::jsonb END)
                     WITH ORDINALITY e(x, k)
               WHERE e.x->>'k' = 'feita' ORDER BY e.k DESC LIMIT 1) AS quem
      FROM t JOIN lt ON lt.obra_id = t.obra_id AND lt.i = t.i
    ),
    -- cada obra uma só vez, só com essas tarefas
    obras AS (
      SELECT jsonb_agg(jsonb_build_object('id', ob.id, 'codigo', ob.codigo, 'numero', ob.numero, 'estado', ob.estado, 'inicio', ob.p->>'inicio', 'tarefas', x.tarefas)
             ORDER BY ob.codigo) AS j
      FROM ob JOIN (
        SELECT tx.obra_id, jsonb_agg(jsonb_build_object('i', tx.i, 'nome', tx.t->>'nome', 'fase', tx.t->'fase', 'dia', tx.t->'dia', 'dur', tx.t->'dur',
                                                        'estado', tx.estado, 'horas', tx.horas, 'quem', tx.quem) ORDER BY tx.i) AS tarefas
        FROM tx
        GROUP BY tx.obra_id) x ON x.obra_id = ob.id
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
    ),
    -- uso real: só tarefas feitas/validadas; cada tarefa uma vez por equipamento (lig é DISTINCT)
    real_eq AS (
      SELECT l.equipamento_id, sum(coalesce(tx.horas, 0)) AS horas, count(*) AS n
      FROM lig l JOIN tx ON tx.obra_id = l.obra_id AND tx.i = l.i
      WHERE tx.estado IN ('feita', 'validada')
      GROUP BY l.equipamento_id
    )
    SELECT jsonb_build_object(
      'versao', 2,
      'gerado_em', now(),
      'obras', coalesce((SELECT j FROM obras), '[]'::jsonb),
      'equip', coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', eq.id, 'obras', coalesce(pe.obras, '[]'::jsonb),
                                            'horas_reais', coalesce(re.horas, 0), 'n_reais', coalesce(re.n, 0)) ORDER BY eq.id)
        FROM eq LEFT JOIN por_eq pe ON pe.equipamento_id = eq.id LEFT JOIN real_eq re ON re.equipamento_id = eq.id), '[]'::jsonb))
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cg_ler_equipamentos_obras(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cg_ler_equipamentos_obras(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.cg_ler_equipamentos_obras(uuid) FROM service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_equipamentos_obras(uuid) TO authenticated;

COMMENT ON FUNCTION public.cg_ler_equipamentos_obras(uuid) IS
  'Controlo de Gestão: por equipamento, as obras (plano vivo) que usam os serviços a que está ligado e o uso real (horas das tarefas feitas/validadas). Só leitura; acesso por cg_contexto.';
