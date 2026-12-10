-- ==============================================================================
-- 20270136900000 · Controlo de Gestão · leituras do servidor sem timeouts
--
-- O painel /controlo-gestao dava «Não foi possível ler os dados» (57014: authenticated tem statement_timeout = 8 s) na máquina
-- Micro do ramo RH (2 vCPU partilhados, 1 GB, shared_buffers 256 MB). Os números no ecrã ficam EXATAMENTE iguais.
--
-- 1. cg_contagens_base (tabela nova do CG) + cg_contagens_refrescar() + job pg_cron «cg-contagens» (de 30 em 30 min).
--    Guarda, por organização, quantas linhas do entity_audit_log têm created_at entre desde e ate (contagem exata).
--    O entity_audit_log NÃO é só de inserções: o job audit-log-cleanup (03:00 UTC) apaga created_at < now() - 90 dias. Por isso
--    a base conta só a janela [desde, ate] com desde = ate - 88 dias: essas linhas não podem ser apagadas pela limpeza enquanto
--    desde >= now() - 90 dias (a leitura exige desde >= now() - 89 dias e 12 h, ou seja, a base vale ~1,5 dias sem o job).
--    O refrescar é incremental (soma as linhas novas em ]ate antigo, ate novo] e tira as que saíram da janela em [desde antigo,
--    desde novo[ — ambas pelo índice idx_audit_log_org_date) e recontado de raiz uma vez por dia (corrida das 04:00 UTC, depois da
--    limpeza), sem base, com a base fora de prazo, ou com p_completo = true. ate = now() - 1 minuto (folga para transações que
--    começaram antes e fazem commit depois). Limitações (documentadas): uma linha do audit inserida com created_at explícito
--    dentro da janela já contada, ou um DELETE manual fora da limpeza, só entra na recontagem diária.
--    workflow_execution_log e quote_lines NÃO usam base: são pequenas (5 ms e 16 ms com cache) e a organização de uma linha do
--    workflow_execution_log pode mudar (rule_id ON DELETE SET NULL; contratos/negócios apagados) — ficam contadas ao vivo, como antes.
-- 2. cg_ler_fontes: o entity_audit_log passa a base + linhas mais recentes que ate + linhas mais antigas que desde (pelo índice);
--    'ultima' pela ponta do índice (order by created_at desc limit 1; created_at é NOT NULL). Sem base válida: conta tudo, como antes.
--    O resto da função fica tal e qual (JSON igual: comparado antes/depois na mesma transação).
-- 3. cg_versao (só deteta mudanças; não aparece no ecrã): as 123 tabelas lidas com count + xmin por organização passam para os
--    contadores do pg_stat (inseridas/alteradas/apagadas, da tabela inteira); ficam exatas por organização as 5 tabelas B3
--    (activities, ai_assistant_conversations, email_logs, entity_interactions, notifications) e o contexto/datas. Ver o comentário
--    na função. De ~4-6 s (sessão fria) para milissegundos.
-- 4. cg_ler_base: PASSO 2 da 20270136500000 (B2b) — sC[].emylia deixa de trazer 'tarefas' (o ecrã reconstrói-a do gantt com
--    tarefasDoGantt desde o commit 53c31068, ancestral de origin/feature/rh-pessoas; a edge function controlo-gestao-diaria
--    publicada (v7) já traz obrasComTarefas/tarefasDoGantt). A definição viva era exatamente o PASSO 1 dessa migração.
--    Payload da Mudelar: 2,03 MB → 1,75-1,84 MB (a lista 'tarefas' era ~14 %, não 80 %).
--    E, sem mudar o resultado (JSON igual, md5 comparado com p_sem_oficios true e false, mesma transação):
--    · v_horas_mes tira-se de v_horas_prod: cat_horas_mes(p_org) é, no Catálogo, (cat_horas_produtivas(p_org) ->> 'horas_mes')::numeric
--      — a mesma conta corria duas vezes (~0,5 s);
--    · sB: os CTE qs e qcat passam a MATERIALIZED (o planeador metia-os na subconsulta de cada negócio e reagregava todas as linhas
--      de orçamento da empresa 125 vezes: ~0,7 s de 0,8 s do sB).
--    Mudelar, sessão quente: ~2,2 s → ~1,35 s.
--
-- SECURITY DEFINER, search_path = '' e cg_contexto ficam como estavam nas funções cg_ler_*/cg_versao; CREATE OR REPLACE mantém os
-- GRANTs (EXECUTE: postgres e authenticated). cg_contagens_refrescar: só postgres/service_role. cg_contagens_base: RLS ligada, sem
-- políticas, sem privilégios para anon/authenticated (só é lida dentro das funções SECURITY DEFINER do CG).
-- Reversão: repor as definições vivas guardadas antes (cg_ler_fontes, cg_versao, cg_ler_base = PASSO 1 da 20270136500000),
-- SELECT cron.unschedule('cg-contagens'); DROP FUNCTION public.cg_contagens_refrescar(boolean); DROP TABLE public.cg_contagens_base.
-- ==============================================================================
SET lock_timeout = '5s';

-- ------------------------------------------------------------------ 1 · base das contagens
CREATE TABLE IF NOT EXISTS public.cg_contagens_base (
  organization_id uuid        NOT NULL,
  tabela          text        NOT NULL,
  n               bigint      NOT NULL,
  ate             timestamptz NOT NULL,   -- conta as linhas com data <= ate ...
  desde           timestamptz,            -- ... e >= desde (null = sem limite inferior)
  atualizado_em   timestamptz NOT NULL DEFAULT now(),
  recontado_em    timestamptz NOT NULL DEFAULT now(),  -- última recontagem de raiz (as outras corridas são incrementais)
  PRIMARY KEY (organization_id, tabela)
);
COMMENT ON TABLE public.cg_contagens_base IS
  'Controlo de Gestão (20270136900000): contagens exatas guardadas para cg_ler_fontes (n linhas com data em [desde, ate]). Escrita só por cg_contagens_refrescar() (job cg-contagens).';
ALTER TABLE public.cg_contagens_base ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cg_contagens_base FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cg_contagens_base TO service_role;

CREATE OR REPLACE FUNCTION public.cg_contagens_refrescar(p_completo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ate   timestamptz := now() - interval '1 minute';
  v_desde timestamptz := now() - interval '1 minute' - interval '88 days';
  v_diaria boolean := (now() AT TIME ZONE 'UTC')::time >= time '04:00' AND (now() AT TIME ZONE 'UTC')::time < time '04:30';
  v_org uuid;
  v_b public.cg_contagens_base%ROWTYPE;
  v_n bigint;
  v_raiz boolean;
  v_res jsonb := '[]'::jsonb;
BEGIN
  -- uma corrida de cada vez (o job e uma chamada à mão não se pisam)
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('public.cg_contagens_refrescar'));

  FOR v_org IN SELECT o.id FROM public.anew_organizations o ORDER BY o.id LOOP
    SELECT b.* INTO v_b FROM public.cg_contagens_base b WHERE b.organization_id = v_org AND b.tabela = 'entity_audit_log';
    v_raiz := p_completo OR v_diaria OR NOT FOUND OR v_b.desde IS NULL
              OR v_b.desde < now() - interval '89 days 12 hours'   -- fora de prazo: a limpeza pode ter apagado linhas contadas
              OR v_b.ate >= v_ate OR v_b.desde > v_desde;          -- relógio para trás / corrida repetida: recontar
    IF v_raiz THEN
      SELECT count(*) INTO v_n FROM public.entity_audit_log y
       WHERE y.organization_id = v_org AND y.created_at >= v_desde AND y.created_at <= v_ate;
    ELSE
      v_n := v_b.n
        + (SELECT count(*) FROM public.entity_audit_log y WHERE y.organization_id = v_org AND y.created_at > v_b.ate AND y.created_at <= v_ate)
        - (SELECT count(*) FROM public.entity_audit_log y WHERE y.organization_id = v_org AND y.created_at >= v_b.desde AND y.created_at < v_desde);
    END IF;
    INSERT INTO public.cg_contagens_base AS b (organization_id, tabela, n, ate, desde, atualizado_em, recontado_em)
    VALUES (v_org, 'entity_audit_log', v_n, v_ate, v_desde, now(), now())
    ON CONFLICT (organization_id, tabela) DO UPDATE
      SET n = excluded.n, ate = excluded.ate, desde = excluded.desde, atualizado_em = excluded.atualizado_em,
          recontado_em = CASE WHEN v_raiz THEN excluded.recontado_em ELSE b.recontado_em END;
    v_res := v_res || jsonb_build_array(jsonb_build_object('org', v_org, 'n', v_n, 'raiz', v_raiz));
  END LOOP;
  -- organizações que deixaram de existir
  DELETE FROM public.cg_contagens_base b WHERE NOT EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = b.organization_id);
  RETURN jsonb_build_object('ate', v_ate, 'desde', v_desde, 'orgs', v_res);
END;
$function$
;
REVOKE ALL ON FUNCTION public.cg_contagens_refrescar(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cg_contagens_refrescar(boolean) TO service_role;

-- ------------------------------------------------------------------ 2 · cg_ler_fontes
CREATE OR REPLACE FUNCTION public.cg_ler_fontes(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_b public.cg_contagens_base%ROWTYPE;
  v_aud_n bigint;
BEGIN
  PERFORM public.cg_contexto(p_org);

  -- 20270136900000: o número de registos do entity_audit_log (~230 mil linhas na Mudelar, 250 MB) já não se conta todo em cada
  -- leitura (era > 100 s com a base fria). Conta exata = base guardada por cg_contagens_refrescar() (linhas com created_at entre
  -- desde e ate) + as linhas mais recentes que ate + as linhas mais antigas que desde, ambas pelo índice (organization_id, created_at).
  -- A base só vale enquanto a limpeza diária (audit-log-cleanup: apaga created_at < now() - 90 dias) não puder ter tocado nas linhas
  -- que ela conta (desde dentro dos 90 dias, com folga); sem base válida conta-se tudo ao vivo, como antes.
  SELECT b.* INTO v_b FROM public.cg_contagens_base b WHERE b.organization_id = p_org AND b.tabela = 'entity_audit_log';
  IF FOUND AND v_b.desde IS NOT NULL AND v_b.desde >= now() - interval '89 days 12 hours' THEN
    v_aud_n := v_b.n
      + (SELECT count(*) FROM public.entity_audit_log y WHERE y.organization_id = p_org AND y.created_at > v_b.ate)
      + (SELECT count(*) FROM public.entity_audit_log y WHERE y.organization_id = p_org AND y.created_at < v_b.desde);
  ELSE
    v_aud_n := (SELECT count(*) FROM public.entity_audit_log y WHERE y.organization_id = p_org);
  END IF;

  RETURN (
    select jsonb_object_agg(f.t, f.j order by f.t) from (
      select 'adendas' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.criada_em), max(x.enviada_em), max(x.aceite_em), max(x.assinada_em), max(x.recusada_em), max(x.anulada_em)), 'col_data', 'criada_em|enviada_em|aceite_em|assinada_em|recusada_em|anulada_em') from public.adendas x where x.organization_id = p_org) j
      union all
      select 'anew_entities' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.anew_entities x where x.organization_id = p_org) j
      union all
      select 'anew_entity_emails' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.anew_entity_emails x join public.anew_entities l on l.id = x.entity_id where l.organization_id = p_org) j
      union all
      select 'anew_leads' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.anew_leads x where x.organization_id = p_org) j
      union all
      select 'anew_memberships' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.anew_memberships x where x.organization_id = p_org) j
      union all
      select 'cat_equipamentos' t, (select jsonb_build_object('n', count(*) filter (where x.apagado_em is null), 'ultima', max(x.criado_em), 'col_data', 'criado_em') from public.cat_equipamentos x where x.organization_id = p_org) j
      union all
      select 'cat_estrutura' t, (select jsonb_build_object('n', count(*) filter (where x.apagado_em is null), 'ultima', max(x.criado_em), 'col_data', 'criado_em') from public.cat_estrutura x where x.organization_id = p_org) j
      union all
      select 'cat_margem_linha' t, (select jsonb_build_object('n', count(*), 'ultima', null::timestamptz, 'col_data', null::text) from public.cat_margem_linha x where x.organization_id = p_org) j
      union all
      select 'cat_parametros' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.atualizado_em), 'col_data', 'atualizado_em') from public.cat_parametros x where x.organization_id = p_org) j
      union all
      select 'cat_servico_equipamentos' t, (select jsonb_build_object('n', count(*), 'ultima', null::timestamptz, 'col_data', null::text) from public.cat_servico_equipamentos x where x.organization_id = p_org) j
      union all
      select 'client_contract_clausulas' t, (select jsonb_build_object('n', count(*), 'ultima', null::timestamptz, 'col_data', null::text) from public.client_contract_clausulas x where x.organization_id = p_org) j
      union all
      select 'client_contract_pedidos' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.pedido_em), 'col_data', 'pedido_em') from public.client_contract_pedidos x where x.organization_id = p_org) j
      union all
      select 'client_contracts' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.client_contracts x where x.organization_id = p_org) j
      union all
      select 'client_portal_documents' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.client_portal_documents x where x.organization_id = p_org) j
      union all
      select 'client_portal_users' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.client_portal_users x where x.organization_id = p_org) j
      union all
      select 'contract_sends' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.contract_sends x where x.organization_id = p_org) j
      union all
      select 'email_logs' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.email_logs x where x.organization_id = p_org) j
      union all
      select 'entity_audit_log' t, jsonb_build_object('n', v_aud_n, 'ultima', (select y.created_at from public.entity_audit_log y where y.organization_id = p_org order by y.created_at desc limit 1), 'col_data', 'created_at') j
      union all
      select 'entity_interactions' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.entity_interactions x where x.organization_id = p_org) j
      union all
      select 'faturas' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.emitida_em), max(x.erp_lida_em)), 'col_data', 'emitida_em|erp_lida_em') from public.faturas x where x.organization_id = p_org) j
      union all
      select 'hr_cargos' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.hr_cargos x where x.organization_id = p_org) j
      union all
      select 'item_supplier_price_history' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.changed_at), 'col_data', 'changed_at') from public.item_supplier_price_history x where x.organization_id = p_org) j
      union all
      select 'levantamento_linhas' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.levantamento_linhas x where x.organization_id = p_org) j
      union all
      select 'levantamentos' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.levantamentos x where x.organization_id = p_org) j
      union all
      select 'negocio_avisos_cliente' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.criado_em), max(x.enviado_em), max(x.tentado_em)), 'col_data', 'criado_em|enviado_em|tentado_em') from public.negocio_avisos_cliente x where x.organization_id = p_org) j
      union all
      select 'negocio_historico' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.ocorrido_em), 'col_data', 'ocorrido_em') from public.negocio_historico x where x.organization_id = p_org) j
      union all
      select 'negocio_medidas' t, (select jsonb_build_object('n', count(*), 'ultima', null::timestamptz, 'col_data', null::text) from public.negocio_medidas x where x.organization_id = p_org) j
      union all
      select 'negocio_mensagens' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.created_at), max(x.lida_em)), 'col_data', 'created_at|lida_em') from public.negocio_mensagens x where x.organization_id = p_org) j
      union all
      select 'negocio_rececao_cliente' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.assinado_em), 'col_data', 'assinado_em') from public.negocio_rececao_cliente x where x.organization_id = p_org) j
      union all
      select 'negocio_respostas' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.atualizado_em), 'col_data', 'atualizado_em') from public.negocio_respostas x where x.organization_id = p_org) j
      union all
      select 'negocio_respostas_cliente' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.criada_em), max(x.aplicada_em)), 'col_data', 'criada_em|aplicada_em') from public.negocio_respostas_cliente x where x.organization_id = p_org) j
      union all
      select 'negocio_vista_cliente' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.atualizada_em), 'col_data', 'atualizada_em') from public.negocio_vista_cliente x where x.organization_id = p_org) j
      union all
      select 'negocios' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.negocios x where x.organization_id = p_org) j
      union all
      select 'notifications' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.notifications x where x.organization_id = p_org) j
      union all
      select 'olyvia_conhecimento' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.atualizado_em), 'col_data', 'atualizado_em') from public.olyvia_conhecimento x where x.organization_id = p_org) j
      union all
      select 'ops_obra' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.atualizada_em), max(x.criada_em)), 'col_data', 'atualizada_em|criada_em') from public.ops_obra x where x.organization_id = p_org) j
      union all
      select 'ops_obra_fase' t, (select jsonb_build_object('n', count(*), 'ultima', null::timestamptz, 'col_data', null::text) from public.ops_obra_fase x where x.organization_id = p_org) j
      union all
      select 'ops_obra_tarefa' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.atualizada_em), max(x.criada_em)), 'col_data', 'atualizada_em|criada_em') from public.ops_obra_tarefa x where x.organization_id = p_org) j
      union all
      select 'ops_obra_tarefa_rh' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.atribuida_em), 'col_data', 'atribuida_em') from public.ops_obra_tarefa_rh x where x.organization_id = p_org) j
      union all
      select 'ops_skill' t, (select jsonb_build_object('n', count(*), 'ultima', null::timestamptz, 'col_data', null::text) from public.ops_skill x where x.organization_id = p_org) j
      union all
      select 'pagamentos' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.comunicado_em), max(x.validado_em)), 'col_data', 'comunicado_em|validado_em') from public.pagamentos x where x.organization_id = p_org) j
      union all
      select 'pessoas' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.pessoas x where x.organization_id = p_org) j
      union all
      select 'pessoas_acessos_sensiveis' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.pessoas_acessos_sensiveis x where x.organization_id = p_org) j
      union all
      select 'pessoas_contas' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.pessoas_contas x where x.organization_id = p_org) j
      union all
      select 'pessoas_retribuicoes' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.pessoas_retribuicoes x where x.organization_id = p_org) j
      union all
      select 'pessoas_vinculos' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.pessoas_vinculos x where x.organization_id = p_org) j
      union all
      select 'proposal_sends' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.proposal_sends x where x.organization_id = p_org) j
      union all
      select 'proposals' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null and coalesce(x.is_deleted, false) = false), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.proposals x where x.organization_id = p_org) j
      union all
      select 'purchase_order_items' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.purchase_order_items x join public.purchase_orders l on l.id = x.purchase_order_id where l.organization_id = p_org) j
      union all
      select 'purchase_order_receipts' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.received_at), max(x.reverted_at)), 'col_data', 'received_at|reverted_at') from public.purchase_order_receipts x where x.organization_id = p_org) j
      union all
      select 'purchase_orders' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.purchase_orders x where x.organization_id = p_org) j
      union all
      select 'quote_line_custos' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.congelado_em), 'col_data', 'congelado_em') from public.quote_line_custos x where x.organization_id = p_org) j
      union all
      select 'quote_lines' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.quote_lines x join public.quotes l on l.id = x.quote_id where l.organization_id = p_org) j
      union all
      select 'quote_prestacoes' t, (select jsonb_build_object('n', count(*), 'ultima', null::timestamptz, 'col_data', null::text) from public.quote_prestacoes x where x.organization_id = p_org) j
      union all
      select 'quote_sends' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.quote_sends x where x.organization_id = p_org) j
      union all
      select 'quotes' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.quotes x where x.organization_id = p_org) j
      union all
      select 'receiving_scans' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.receiving_scans x where x.organization_id = p_org) j
      union all
      select 'recibos' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.emitido_em), 'col_data', 'emitido_em') from public.recibos x where x.organization_id = p_org) j
      union all
      select 'schedule_item_assignees' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.schedule_item_assignees x join public.schedule_items l on l.id = x.item_id where l.organization_id = p_org) j
      union all
      select 'schedule_items' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.schedule_items x where x.organization_id = p_org) j
      union all
      select 'scheduled_emails' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.scheduled_emails x where x.organization_id = p_org) j
      union all
      select 'services' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null and coalesce(x.is_deleted, false) = false), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.services x where x.organization_id = p_org) j
      union all
      select 'sms_otp_codes' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.sms_otp_codes x where exists (select 1 from public.supplier_contracts l where l.id = x.reference_id and l.organization_id = p_org) or exists (select 1 from public.proposals l where l.id = x.reference_id and l.organization_id = p_org) or exists (select 1 from public.client_contracts l where l.id = x.reference_id and l.organization_id = p_org) or exists (select 1 from public.direct_sales l where l.id = x.reference_id and l.organization_id = p_org)) j
      union all
      select 'stock_movements' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.stock_movements x where x.organization_id = p_org) j
      union all
      select 'stocks' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.stocks x where x.organization_id = p_org) j
      union all
      select 'supplier_delivery_notes' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.supplier_delivery_notes x where x.organization_id = p_org) j
      union all
      select 'supplier_po_publications' t, (select jsonb_build_object('n', count(*), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.supplier_po_publications x where x.organization_id = p_org) j
      union all
      select 'suppliers' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.suppliers x where x.organization_id = p_org) j
      union all
      select 'warehouses' t, (select jsonb_build_object('n', count(*) filter (where x.deleted_at is null), 'ultima', greatest(max(x.updated_at), max(x.created_at)), 'col_data', 'updated_at|created_at') from public.warehouses x where x.organization_id = p_org) j
      union all
      select 'workflow_execution_log' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.executed_at), 'col_data', 'executed_at') from public.workflow_execution_log x where exists (select 1 from public.workflow_automation_rules l where l.id = x.rule_id and l.organization_id = p_org) or (x.source_entity = 'contract' and exists (select 1 from public.client_contracts l where l.id = x.source_record_id and l.organization_id = p_org)) or (x.source_entity = 'negocio' and exists (select 1 from public.negocios l where l.id = x.source_record_id and l.organization_id = p_org))) j
    ) f
  );
END;
$function$
;

-- ------------------------------------------------------------------ 3 · cg_versao
CREATE OR REPLACE FUNCTION public.cg_versao(p_org uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ctx jsonb;
BEGIN
  v_ctx := public.cg_contexto(p_org);
  RETURN (
    select md5(array_to_string(array[
      v_ctx::text,
      -- 20270136500000 (B3): o dia muda à meia-noite de Lisboa (ativos_hoje) e também à meia-noite UTC (current_date), porque as
      -- leituras cg_ler_* ainda usam current_date (€/h, cargo e vínculo em vigor): ficam os dois, para o painel nunca ficar com o dia antigo.
      current_date::text,
      public.ativos_hoje()::text, -- 20270133500000: o mês da estrutura (Lisboa)
      -- 20270136500000 (B3): nas tabelas que mudam a toda a hora sem mexer nos números, a impressão leva só o que as cg_ler_* leem
      -- delas (antes: qualquer alteração de qualquer coluna, por xmin). As outras tabelas ficam como estavam.
      -- activities: só se conta (cg_ler_operacao 12 «modulos»; cg_ler_saude «existe»)
      (select count(*)::text from public.activities x where x.organization_id = p_org),
      -- ai_assistant_conversations: só se conta (cg_ler_operacao 09 «assistente_ia_conversas»); cada mensagem mexia no updated_at
      (select count(*)::text from public.ai_assistant_conversations x where x.organization_id = p_org),
      -- email_logs: por estado, número e primeira/última data (cg_ler_operacao 09 «correio_enviado»; cg_ler_fontes: n e max(created_at))
      (select coalesce(string_agg(concat_ws(':', y.status, y.n, y.de, y.ate), ',' order by y.status nulls first), '0')
         from (select x.status, count(*) n, extract(epoch from min(x.created_at)) de, extract(epoch from max(x.created_at)) ate from public.email_logs x where x.organization_id = p_org group by 1) y),
      -- entity_interactions: número e última alteração (cg_ler_operacao 12; cg_ler_fontes: n e greatest(max(updated_at), max(created_at)))
      (select concat_ws(',', count(*), extract(epoch from max(x.updated_at)), extract(epoch from max(x.created_at))) from public.entity_interactions x where x.organization_id = p_org),
      -- notifications: só as colunas lidas (cg_ler_operacao 09: lida/dispensada/resolvida, tipo, entidade, prioridade, data;
      -- cg_ler_agentes: tipo e lida; cg_ler_fontes: n e max(created_at)). Mudar o texto, a ligação ou os dados não relê o painel.
      (select concat_ws(',', count(*), sum(hashtextextended(row(x.id, x.is_read, x.is_dismissed, x.is_resolved, x.type, x.entity_type, x.priority, extract(epoch from x.created_at))::text, 0)))
         from public.notifications x where x.organization_id = p_org),
      -- 20270136900000: as outras 123 tabelas (todas as que esta impressão lia por organização com count + xmin, incluindo as
      -- das junções) entram pelos contadores do PostgreSQL (pg_stat): linhas inseridas, alteradas e apagadas em cada tabela. Qualquer
      -- inserção, alteração ou apagamento — incluindo o que um max(data) não vê — mexe num contador, por isso nada que o painel mostra
      -- muda sem a impressão mudar. Os contadores são da tabela inteira (todas as organizações): uma alteração noutra organização
      -- também relê o painel (releitura a mais, nunca a menos). Antes: 128 leituras por organização, ~4-6 s com a sessão fria (a abrir
      -- e planear 128 tabelas); agora uma consulta ao catálogo. Os contadores chegam ao pg_stat até ~1 s depois do commit (o painel
      -- pergunta de 60 em 60 s) e voltam a zero quando o servidor reinicia ou se faz reset às estatísticas: o arranque do servidor e
      -- a data do último reset entram na impressão, para que contadores reiniciados nunca repitam uma impressão antiga.
      -- TRUNCATE não mexe nestes contadores (nenhuma destas tabelas é esvaziada com TRUNCATE pela app).
      pg_catalog.pg_postmaster_start_time()::text,
      (select coalesce(pg_catalog.pg_stat_get_db_stat_reset_time(d.oid)::text, '-') from pg_catalog.pg_database d where d.datname = pg_catalog.current_database()),
      (select string_agg(concat_ws(':', t.n, c.oid, pg_catalog.pg_stat_get_tuples_inserted(c.oid), pg_catalog.pg_stat_get_tuples_updated(c.oid), pg_catalog.pg_stat_get_tuples_deleted(c.oid)), ',' order by t.n)
         from unnest(array[
           'adenda_linhas','adendas','anew_addresses','anew_entities','anew_entity_addresses','anew_entity_emails','anew_leads',
           'anew_memberships','ativo','ativo_eventos','ativo_subtipo','campaigns','cat_equipamentos','cat_estrutura',
           'cat_margem_linha','cat_parametros','cat_servico_equipamentos','cat_servico_microtarefas','client_contracts',
           'client_portal_documents','client_portal_users','contract_sends','deals','denuncias','direct_sale_sends','direct_sales',
           'faturas','fleet_assignments','fleet_compliance','fleet_drivers','fleet_expenses','fleet_incidents',
           'fleet_maintenance_plans','fleet_odometer_readings','fleet_vehicles','form_submissions','forms','hr_ausencias_tipos',
           'hr_cargos','hr_cargos_oficios','hr_cargos_periodos','hr_contrato_avisos','inventory_counts',
           'item_supplier_price_history','lead_contact_results','lead_sources','levantamentos','licenca','linha_comunicacao',
           'negocio_avisos_cliente','negocio_eventos','negocio_historico','negocio_medidas','negocio_mensagens',
           'negocio_obra_fotos','negocio_qualificacoes','negocio_respostas','negocio_visita_fotos','negocio_vista_cliente',
           'negocio_workflow_config','negocios','olyvia_conhecimento','ops_obra','ops_obra_aviso','ops_obra_extra','ops_obra_fase',
           'ops_obra_registo','ops_obra_tarefa','ops_obra_tarefa_atraso','ops_obra_tarefa_rh','ops_skill',
           'organization_inventory_settings','pagamentos','pessoas','pessoas_acessos_sensiveis','pessoas_ausencias_dias',
           'pessoas_ausencias_direitos','pessoas_ausencias_pedidos','pessoas_cargos','pessoas_contas','pessoas_convites_admissao',
           'pessoas_dados_alteracoes','pessoas_documentos','pessoas_faltas','pessoas_horas_extra','pessoas_oficios',
           'pessoas_papeis_negocio','pessoas_picagens','pessoas_retribuicoes','pessoas_vinculos','pessoas_vinculos_alteracoes',
           'pessoas_vinculos_horas','products','proposal_rejection_reasons','proposal_sends','proposals',
           'purchase_order_item_cancellations','purchase_order_items','purchase_order_receipts','purchase_orders',
           'quote_line_custos','quote_lines','quote_prestacoes','quotes','receiving_scans','recibos','schedule_boards',
           'schedule_holidays','schedule_items','schedule_resources','scheduled_emails','services','stock_movements','stocks',
           'supplier_account_links','supplier_contract_events','supplier_contracts','supplier_delivery_notes',
           'supplier_po_publications','supplier_price_change_requests','suppliers','visitas','warehouses'
         ]::text[]) t(n)
         left join pg_catalog.pg_class c on c.oid = pg_catalog.to_regclass('public.' || t.n))
    ]::text[], '|'))
  );
END;
$function$
;

-- ------------------------------------------------------------------ 4 · cg_ler_base (PASSO 2 da 20270136500000, B2b, + desempenho)
CREATE OR REPLACE FUNCTION public.cg_ler_base(p_org uuid, p_sem_oficios boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ctx jsonb;
  v_ret boolean;
  v_och boolean;
  -- 20270136500000 (B2a): as contas do Catálogo que entravam duas vezes calculam-se uma só vez e reutilizam-se (as mesmas funções,
  -- ao vivo; STABLE, por isso o valor é o mesmo dentro da leitura): cat_horas_mes (sA.parametros e q3.param),
  -- cat_estrutura_dos_modulos (sA.estrutura e q3.estrutura) e cat_horas_produtivas (sA.horas_produtivas).
  v_horas_mes numeric;
  v_horas_prod jsonb;
  v_estrutura jsonb;
BEGIN
  v_ctx := public.cg_contexto(p_org);
  v_ret := coalesce((v_ctx ->> 'ret')::boolean, false);
  v_och := coalesce((v_ctx ->> 'oficios_ch')::boolean, false);
  -- 20270136900000: cat_horas_mes(p_org) é, no Catálogo, exatamente (cat_horas_produtivas(p_org) ->> 'horas_mes')::numeric — tira-se
  -- do mesmo resultado em vez de fazer a conta duas vezes (~0,5 s). Mesmo valor (STABLE, a mesma leitura).
  v_horas_prod := public.cat_horas_produtivas(p_org);
  v_horas_mes := (v_horas_prod ->> 'horas_mes')::numeric;
  -- a lista de sA.estrutura, tal e qual; q3.estrutura é a mesma lista com outros nomes de campo (abaixo)
  v_estrutura := (select jsonb_agg(jsonb_build_object('id',e.id,'nome',e.nome,'categoria',e.categoria,'mensal',e.mensal,'ativo',e.ativo,'origem',e.origem) order by e.ordem, e.nome) from public.cat_estrutura_dos_modulos(p_org) e);

  RETURN jsonb_build_object(
    'versao', 1,
    'gerado_em', now(),
    'org', p_org,
    -- sA.sql: parâmetros, estrutura, ofícios, cargos, pessoas, armazéns, equipamentos, contagens
    'sA', (
      with o as (select p_org id)
      select jsonb_build_object(
      'org',(select jsonb_build_object('id',a.id,'nome',a.name) from public.anew_organizations a, o where a.id=o.id),
      -- 20270134100000: horas_mes = horas produtivas dos técnicos do RH, ao vivo (cat_horas_mes); o detalhe e o pessoal de escritório à parte
      'parametros',(select (to_jsonb(p)-'organization_id'-'atualizado_por') || jsonb_build_object('horas_mes', v_horas_mes) from public.cat_parametros p, o where p.organization_id=o.id),
      'horas_produtivas',v_horas_prod,
      'pessoal_escritorio',(select public.cat_custo_pessoal_escritorio(o.id) from o),
      'margem_linha',(select jsonb_agg(jsonb_build_object('linha',linha,'margem_minima',margem_minima)) from public.cat_margem_linha m, o where m.organization_id=o.id),
      -- 20270133500000: os custos fixos calculados dos módulos (cat_estrutura_dos_modulos), com a origem de cada linha
      'estrutura',v_estrutura,
      -- 20270136000000: com p_sem_oficios o €/h dos ofícios vem à parte (cg_ler_oficios, em paralelo); a conta é a mesma
      'oficios',case when p_sem_oficios then null else (select jsonb_agg(jsonb_build_object('id',s.id,'nome',s.nome,'chave',s.chave,'ativo',s.ativo,'custo_hora',case when v_och and (d.n >= 3 or v_ret) then d.custo_hora end,'fonte',d.fonte,'n',d.n,'nomes',d.nomes,'cargos',d.cargos) order by s.nome) from public.ops_skill s cross join o cross join lateral public.fn_cat_custo_hora_oficio_det(o.id,s.id) d where s.organization_id=o.id) end,
      'cargos',(select jsonb_agg(jsonb_build_object('id',c.id,'nome',c.nome,'periodicidade',c.periodicidade,'tecnico_obra',c.tecnico_obra,'activo',c.activo,'custo_hora',case when v_ret then public.fn_rh_custo_hora_cargo_em(o.id,c.id,current_date,null) end,'oficios',(select jsonb_agg(k.nome) from public.hr_cargos_oficios co join public.ops_skill k on k.id=co.skill_id where co.cargo_id=c.id))) from public.hr_cargos c, o where c.organization_id=o.id and c.deleted_at is null),
      'pessoas',(select jsonb_agg(jsonb_build_object('id',p.id,'nome',p.nome_completo,'numero',p.numero_interno,'cargo_txt',p.cargo,'cargo',(select c.nome from public.hr_cargos c where c.id=public.fn_rh_pessoa_cargo_vigente(p.id,current_date)),'tecnica',public.fn_rh_pessoa_tecnica(o.id,p.id),'admissao',p.data_admissao,'saida',p.data_saida,'estado',p.estado_registo,
         'oficios',(select jsonb_agg(k.nome order by k.nome) from public.fn_rh_oficios_efetivos(o.id,p.id) e join public.ops_skill k on k.id=e.skill_id),
         'custo_hora',case when v_ret then d.custo_hora end,'custo_hora_origem',case when v_ret then d.origem end,
         'horas_semana',(select v.horas_semanais_equivalentes from public.pessoas_vinculos v where v.pessoa_id=p.id and v.deleted_at is null order by (v.estado='activo') desc nulls last, v.data_inicio desc limit 1)) order by p.nome_completo)
        from public.pessoas p cross join o cross join lateral public.fn_rh_custo_hora_pessoa_em_det(o.id,p.id,current_date) d where p.organization_id=o.id and p.deleted_at is null),
      'warehouses',(select jsonb_agg(jsonb_build_object('id',w.id,'nome',w.name,'code',w.code,'cidade',w.city,'serve_clientes',w.serves_customers,'veiculo',w.is_vehicle,
         'stock_linhas',(select count(*) from public.stocks s where s.warehouse_id=w.id and s.deleted_at is null and s.quantity<>0),
         'stock_valor',(select round(sum(s.quantity*coalesce(s.average_cost,0)),2) from public.stocks s where s.warehouse_id=w.id and s.deleted_at is null),
         'stock_sem_custo',(select count(*) from public.stocks s where s.warehouse_id=w.id and s.deleted_at is null and s.quantity<>0 and coalesce(s.average_cost,0)=0))) from public.warehouses w, o where w.organization_id=o.id and w.deleted_at is null),
      'equipamentos',(select jsonb_agg(jsonb_build_object('id',e.id,'nome',e.nome,'compra',e.compra,'residual',e.residual,'vida_anos',e.vida_anos,'vida_horas',e.vida_horas,'manutencao_ano',e.manutencao_ano,'uso_ano_horas',e.uso_ano_horas,'ativo',e.ativo,'warehouse_id',e.warehouse_id,'armazem',w.name,
         'vida_efetiva_h',coalesce(e.vida_horas,e.vida_anos*e.uso_ano_horas),
         'eur_hora',round(case when coalesce(e.vida_horas,e.vida_anos*e.uso_ano_horas)>0 then greatest(0,e.compra-coalesce(e.residual,0))/coalesce(e.vida_horas,e.vida_anos*e.uso_ano_horas) else 0 end + case when e.uso_ano_horas>0 then coalesce(e.manutencao_ano,0)/e.uso_ano_horas else 0 end,4),
         'servicos_que_usam',(select count(*) from public.cat_servico_equipamentos se where se.equipamento_id=e.id)) order by e.nome) from public.cat_equipamentos e cross join o left join public.warehouses w on w.id=e.warehouse_id where e.organization_id=o.id and e.apagado_em is null),
      'ativos',(select count(*) from public.ativo a, o where a.organization_id=o.id),
      'frota',(select count(*) from public.fleet_vehicles f, o where f.organization_id=o.id and f.deleted_at is null),
      'servicos_catalogo',(select jsonb_build_object('total',count(*),'no_catalogo',count(*) filter (where s.no_catalogo),'com_equip',count(*) filter (where exists(select 1 from public.cat_servico_equipamentos se where se.service_id=s.id)),'com_microtarefas',count(*) filter (where exists(select 1 from public.cat_servico_microtarefas m where m.service_id=s.id))) from public.services s, o where s.organization_id=o.id and coalesce(s.is_deleted,false)=false)
      )
    ),
    -- sB.sql: negócios com orçamentos/contratos/POs/faturas/pagamentos (+ cliente_colaborador)
    'sB', (
      with o as (select p_org id),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      ql as (
        select l.quote_id, l.tipo_emylia tipo, l.categoria, coalesce(l.quantidade_exata,l.qt,0) q, coalesce(l.preco_un_exato,0) pu, coalesce(l.custo_un_exato,l.cost_price,0) cu, l.iva_percent, l.visible_to_client vis,
               c.horas_un, c.mao_obra_un, c.equipamentos_un, c.consumiveis_un, c.estrutura_un, c.ajuste_un, c.congelado
        from public.quote_lines l join public.quotes q on q.id=l.quote_id left join public.quote_line_custos c on c.quote_line_id=l.id, o where q.organization_id=o.id and q.deleted_at is null),
      -- 20270136900000: MATERIALIZED — sem isto o planeador metia qs (e qcat) dentro da subconsulta de cada negócio e voltava a agregar
      -- todas as linhas de orçamento da empresa por cada negócio (~0,7 s de 0,8 s do sB). Os mesmos valores, calculados uma vez.
      qs as MATERIALIZED (
        select quote_id,
          round(sum(pu*q),2) preco_linhas, round(sum(cu*q),2) custo_linhas,
          round(sum(case when tipo='servico' then cu*q else 0 end),2) custo_servicos,
          round(sum(case when coalesce(tipo,'')<>'servico' then cu*q else 0 end),2) custo_materiais,
          round(sum(coalesce(horas_un,0)*q),2) horas,
          round(sum(coalesce(mao_obra_un,0)*q),2) mao_obra, round(sum(coalesce(equipamentos_un,0)*q),2) equipamentos,
          round(sum(coalesce(consumiveis_un,0)*q),2) consumiveis, round(sum(coalesce(estrutura_un,0)*q),2) estrutura, round(sum(coalesce(ajuste_un,0)*q),2) ajuste,
          round(sum(case when tipo='servico' then pu*q else 0 end),2) preco_servicos, round(sum(case when coalesce(tipo,'')<>'servico' then pu*q else 0 end),2) preco_materiais,
          count(*) n_linhas, count(*) filter (where congelado) n_congeladas, jsonb_agg(distinct tipo) tipos
        from ql group by 1),
      qcat as MATERIALIZED (select quote_id, jsonb_object_agg(coalesce(categoria,'-'), jsonb_build_object('preco',p,'custo',c)) cats from (select quote_id,categoria,round(sum(pu*q),2) p,round(sum(cu*q),2) c from ql group by 1,2) x group by 1),
      po as (select p.source_id, jsonb_agg(jsonb_build_object('numero',p.order_number,'estado',p.status,'total',p.total_value,'data',p.order_date,'entrega',p.actual_delivery_date,
                'itens',(select count(*) from public.purchase_order_items i where i.purchase_order_id=p.id),
                'recebido_valor',(select round(sum(coalesce(i.received_quantity,0)*coalesce(i.unit_price,0)),2) from public.purchase_order_items i where i.purchase_order_id=p.id),
                'fornecedor',(select s.name from public.suppliers s where s.id=p.supplier_id)) order by p.order_number) l
              from public.purchase_orders p, o where p.organization_id=o.id and p.deleted_at is null and p.source_type='contract' group by 1),
      sm as (select m.sale_source_id, jsonb_build_object('movimentos',count(*),
                'saida_qtd',sum(case when m.movement_type in ('saida','venda') then m.quantity when m.movement_type='estorno_venda' then -m.quantity else 0 end),
                'saida_valor_custo_medio',round(sum((case when m.movement_type in ('saida','venda') then m.quantity when m.movement_type='estorno_venda' then -m.quantity else 0 end)*coalesce(m.unit_cost_at_time,(select s.average_cost from public.stocks s where s.product_id=m.product_id and s.warehouse_id=m.warehouse_id and s.deleted_at is null limit 1),0)),2)) j
              from public.stock_movements m, o where m.organization_id=o.id and m.sale_source_type='contract' group by 1)
      select jsonb_agg(jsonb_build_object(
       'id',n.id,'numero',n.numero,'titulo',n.titulo,'cliente',e.display_name,'cliente_colaborador',(exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = e.id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = e.id)),'estado',n.estado,'fase',n.fase,'linha',n.linha,'servico_pedido',n.servico_pedido,'venda_direta',n.venda_direta,'origem',n.origem,
       'criado',n.created_at,'ganho_em',n.ganho_em,'perdido_em',n.perdido_em,'motivo_perda',n.motivo_perda,'anulado_em',n.anulado_em,'comercial',(select coalesce(to_jsonb(u)->>'full_name',to_jsonb(u)->>'name',to_jsonb(u)->>'display_name') from public.anew_users u where u.id=n.assigned_to),'comercial_id',n.assigned_to,
       'orcamentos',(select jsonb_agg(jsonb_build_object('id',q.id,'numero',q.quote_number,'versao',q.versao,'estado',q.estado,'adenda',q.adenda_id is not null,'enviado',q.enviado_em,'aceite',q.accepted_at,'aprovacao',q.aprovacao,'justificacao_margem',q.justificacao_margem,
            'desconto_fracao',q.desconto_fracao,'desconto_pct',q.desconto_global_percent,'preco_final',q.preco_final,'total_com_iva',q.total_com_iva,'inicio_obra',q.inicio_obra,
            'calc',to_jsonb(qs)-'quote_id','categorias',qc.cats,
            'parcelas',(select jsonb_agg(jsonb_build_object('rotulo',p.rotulo,'pct',p.pct,'marco',p.marco,'fase',p.fase) order by p.ordem) from public.quote_prestacoes p where p.quote_id=q.id)) order by q.adenda_id nulls first, q.versao)
          from public.quotes q left join qs on qs.quote_id=q.id left join qcat qc on qc.quote_id=q.id where q.negocio_id=n.id and q.deleted_at is null and q.fluxo_emylia),
       'propostas',(select jsonb_agg(jsonb_build_object('numero',p.proposal_number,'estado',p.status,'valor',p.value,'valor_sem_iva',p.value_sem_iva,'enviada',p.sent_at,'aceite',p.accepted_at)) from public.proposals p where p.negocio_id=n.id and p.deleted_at is null),
       'contratos',(select jsonb_agg(jsonb_build_object('id',c.id,'numero',c.contract_number,'ec',c.order_number,'estado',c.status,'total',c.total_value,'total_sem_iva',c.total_value_sem_iva,'assinado',c.signature_date,'ec_emitida_em',c.ec_emitida_em,'adenda',c.adenda_id is not null,
            'venda_direta',c.negocio_id is null,'substituido',c.replaced_by_contract_id is not null,'pos',po.l,'stock_saidas',sm.j) order by c.contract_number) from public.client_contracts c left join po on po.source_id=c.id left join sm on sm.sale_source_id=c.id where c.deleted_at is null and (c.negocio_id=n.id or (c.negocio_id is null and c.adenda_id is null and exists (select 1 from public.quotes qv where qv.id = c.quote_id and qv.negocio_id = n.id and qv.fluxo_emylia and qv.venda_direta and qv.adenda_id is null and qv.deleted_at is null)))),
       'adendas',(select jsonb_agg(jsonb_build_object('numero',a.numero,'estado',a.estado,'total',a.total,'total_com_iva',a.total_com_iva,'assinada',a.assinada_em,'dias_a_mais',a.dias_a_mais,
            'custo_linhas',(select round(sum(coalesce(al.custo_un,0)*coalesce(al.quantidade,0)),2) from public.adenda_linhas al where al.adenda_id=a.id),
            'horas',(select round(sum(coalesce(al.horas_un,0)*coalesce(al.quantidade,0)),2) from public.adenda_linhas al where al.adenda_id=a.id))) from public.adendas a where a.negocio_id=n.id),
       'faturas',(select jsonb_agg(jsonb_build_object('numero',f.numero,'emitida',f.emitida_em,'vencimento',f.vencimento,'estado',f.estado,'base_mao_obra',f.base_mao_obra,'base_materiais',f.base_materiais,'iva',f.iva,'total',f.total,'adenda',(f.adenda_id is not null or exists (select 1 from public.quote_prestacoes qpa join public.quotes qa on qa.id = qpa.quote_id where qpa.id = f.quote_prestacao_id and qa.adenda_id is not null)),
            'pagamentos',(select jsonb_agg(jsonb_build_object('valor',pg.valor,'metodo',pg.metodo,'comunicado',pg.comunicado_em,'validado',pg.validado_em,'recusado',pg.recusado_motivo,'recibo',(select r.numero from public.recibos r where r.pagamento_id=pg.id limit 1))) from public.pagamentos pg where pg.fatura_id=f.id)) order by f.emitida_em) from public.faturas f where f.negocio_id=n.id),
       'obra_ids',(select jsonb_agg(ob.id) from public.ops_obra ob where ob.negocio_id=n.id),
       -- 20270136400000: notas de crédito do negócio (só leitura de negocio_respostas 'nc_lista', escrita por neg_nc_registar).
       -- «valor» é SEM IVA (o formulário dos Pagamentos pede-o sem IVA); [] se não houver.
       'nc',coalesce((select jsonb_agg(jsonb_build_object('numero',e->>'numero',
                 'valor',case when e->>'valor' ~ '^\s*-?\d+(\.\d+)?\s*$' then round((e->>'valor')::numeric,2) end,
                 'motivo',e->>'motivo','data',e->>'em') order by x.ord)
            from public.negocio_respostas r
            cross join lateral jsonb_array_elements(r.valor::jsonb) with ordinality x(e, ord)
           where r.negocio_id=n.id and r.campo_chave='nc_lista' and r.divisao='' and r.valor ~ '^\s*\['
             and pg_input_is_valid(r.valor,'jsonb') and jsonb_typeof(e)='object'),'[]'::jsonb)
      ) order by n.numero) from public.negocios n cross join o left join public.anew_entities e on e.id=n.entity_id where n.organization_id=o.id and n.deleted_at is null
    ),
    -- sC.sql: obras, fases, tarefas, estado_emylia
    'sC', (
      with o as (select p_org id)
      select jsonb_agg(jsonb_build_object(
       'id',ob.id,'codigo',ob.codigo,'titulo',ob.titulo,'estado',ob.estado,'negocio_id',ob.negocio_id,'negocio_numero',(select n.numero from public.negocios n where n.id=ob.negocio_id),
       'data_inicio_prevista',ob.data_inicio_prevista,'iniciada_em',ob.iniciada_em,'concluida_em',ob.concluida_em,'criada_em',ob.criada_em,'minutos_por_dia',ob.minutos_por_dia,
       'gestor',(select p.nome_completo from public.pessoas p where p.id=ob.gestor_id),
       'fases',(select jsonb_agg(jsonb_build_object('ordem',f.ordem,'nome',f.nome,
           'tarefas',(select jsonb_agg(jsonb_build_object('ordem',t.ordem,'nome',t.nome,'estado',t.estado,'chave',t.chave,'minutos_previstos',t.minutos_previstos,'minutos_estimativa',t.minutos_estimativa,'minutos_origem',t.minutos_origem,
                'inicio_planeado',t.inicio_planeado,'fim_planeado',t.fim_planeado,'inicio_original',t.inicio_original,'fim_original',t.fim_original,'validada_em',t.validada_em,
                'oficio',(select k.nome from public.ops_skill k where k.id=t.skill_id),'pessoas_previstas',t.pessoas_previstas,'medida',t.medida,'medida_qt',t.medida_qt,'medida_real',t.medida_real,
                'servico',(select s.name from public.services s where s.id=t.servico_id),
                'equip_servico',(select jsonb_agg(jsonb_build_object('equip',e.nome,'horas_un',se.horas)) from public.cat_servico_equipamentos se join public.cat_equipamentos e on e.id=se.equipamento_id where se.service_id=t.servico_id),
                'pessoas',(select jsonb_agg(jsonb_build_object('nome',p.nome_completo,'custo_hora',case when v_ret then public.fn_rh_custo_hora_pessoa(o.id,p.id) end)) from public.ops_obra_tarefa_rh r join public.pessoas p on p.id=r.pessoa_id where r.tarefa_id=t.id),
                'atrasos',(select jsonb_agg(jsonb_build_object('motivo',a.motivo,'minutos_extra',a.minutos_extra,'novo_fim',a.novo_fim)) from public.ops_obra_tarefa_atraso a where a.tarefa_id=t.id)
              ) order by t.ordem) from public.ops_obra_tarefa t where t.fase_id=f.id)) order by f.ordem) from public.ops_obra_fase f where f.obra_id=ob.id),
       'tarefas_sem_fase',(select count(*) from public.ops_obra_tarefa t where t.obra_id=ob.id and t.fase_id is null),
       'extras',(select jsonb_agg(jsonb_build_object('descricao',x.descricao,'valor_estimado',x.valor_estimado,'estado',x.estado)) from public.ops_obra_extra x where x.obra_id=ob.id),
       'emylia',jsonb_build_object(
          'plano_estado',ob.estado_emylia->'plano'->>'estado','plano_inicio',ob.estado_emylia->'plano'->>'inicio','plano_origem',ob.estado_emylia->'plano'->>'origem',
          -- 20270136500000 (B2b): sem a lista 'tarefas' (estado_emylia.plano.tasks), que repetia a do gantt da mesma obra (gantt[].plano.tasks,
          -- ligação por id). O ecrã reconstrói-a do gantt (montarDados.ts, tarefasDoGantt). Era ~80 % da leitura.
          'real',ob.estado_emylia->'real',
          'realFases',case when jsonb_typeof(ob.estado_emylia->'realFases')='object' then (ob.estado_emylia->'realFases') - 'x' end,
          'ec',case when jsonb_typeof(ob.estado_emylia->'ec')='object' then jsonb_build_object('n',ob.estado_emylia->'ec'->'n','estado',ob.estado_emylia->'ec'->'estado','custo',ob.estado_emylia->'ec'->'custo','valor',ob.estado_emylia->'ec'->'valor','linhas',jsonb_array_length(coalesce(ob.estado_emylia->'ec'->'linhas','[]'))) end,
          'ecsAjuste',(select jsonb_agg(jsonb_build_object('n',a->'n','estado',a->'estado','custo',a->'custo','valor',a->'valor')) from jsonb_array_elements(case when jsonb_typeof(ob.estado_emylia->'ecsAjuste')='array' then ob.estado_emylia->'ecsAjuste' else '[]' end) a),
          'imprevistos',case when jsonb_typeof(ob.estado_emylia->'imprevistos')='array' then jsonb_array_length(ob.estado_emylia->'imprevistos') end,
          'alteracoes',case when jsonb_typeof(ob.estado_emylia->'alteracoes')='array' then jsonb_array_length(ob.estado_emylia->'alteracoes') end
       )
      ) order by ob.codigo) from public.ops_obra ob cross join o join public.negocios nv on nv.id = ob.negocio_id and nv.organization_id = o.id and nv.deleted_at is null where ob.organization_id=o.id
    ),
    -- gantt/g2.sql: plano do Estúdio por obra
    'gantt', (
      with o as (select p_org id),
      arr as (select 1)
      select json_agg(json_build_object(
       'id',ob.id,'codigo',ob.codigo,
       'plano',json_build_object('inicio',ob.estado_emylia->'plano'->>'inicio','estado',ob.estado_emylia->'plano'->>'estado','dia',ob.estado_emylia->'plano'->'dia','origem',ob.estado_emylia->'plano'->>'origem',
          'fimAceite',ob.estado_emylia->'plano'->'fimAceite'->'dias','restricoes',ob.estado_emylia->'plano'->'restricoes',
                'trabalho',ob.estado_emylia->'plano'->'trabalho',
          'base',(select json_agg(json_build_array(b->'dia',b->'dur') order by k) from jsonb_array_elements(case when jsonb_typeof(ob.estado_emylia->'plano'->'base')='array' then ob.estado_emylia->'plano'->'base' else '[]' end) with ordinality x(b,k)),
          'tasks',(select json_agg(json_strip_nulls(json_build_object('nome',t->>'nome','fase',t->'fase','dia',t->'dia','dur',t->'dur','ini',t->'ini','dias',t->'dias','h',t->'h','hNossa',t->'hNossa','ordem',t->'ordem',
              'sk',t->>'sk','tec',t->>'tec','tecNome',(select p.nome_completo from public.pessoas p where p.id::text=t->>'tec'),'svcs',t->'svcs','deps',t->'deps','semDeps',t->'semDeps','corrige',t->'corrige','adenda',t->>'adenda','nova',t->'nova','interna',t->'interna','problema',t->>'problema','bloqueio',t->>'bloqueio','antecipada',t->'antecipada',
              'ex',case when jsonb_typeof(t->'exec')='object' then json_strip_nulls(json_build_object('e',t->'exec'->>'estado','h',t->'exec'->'horas','ch',case when v_ret then t->'exec'->'ch' end,'pausa',case when t->'exec' ? 'pausa' and t->'exec'->'pausa' <> 'null'::jsonb then true end,
                 'env',(select json_agg(json_build_object('k',v->>'k','dia',v->'dia','h',v->'horas','ch',case when v_ret then v->'ch' end,'quem',v->>'quem')) from jsonb_array_elements(case when jsonb_typeof(t->'exec'->'envios')='array' then t->'exec'->'envios' else '[]' end) v))) end
            )) order by k) from jsonb_array_elements(case when jsonb_typeof(ob.estado_emylia->'plano'->'tasks')='array' then ob.estado_emylia->'plano'->'tasks' else '[]' end) with ordinality x(t,k))),
       'imprevistos',(select json_agg(json_build_object('id',i->>'id','dia',i->'dia','texto',i->>'texto','estado',i->>'estado','atraso',i->'atraso')) from jsonb_array_elements(case when jsonb_typeof(ob.estado_emylia->'imprevistos')='array' then ob.estado_emylia->'imprevistos' else '[]' end) i),
       'orc',(select json_build_object('quote',q.id,'numero',q.quote_number,'desc',q.desconto_fracao,'pf',q.preco_final,
           'linhas',(select json_agg(json_build_object('t',l.tipo_emylia,'chave',s.chave,'d',coalesce(l.descricao_snapshot,l.item_description),'q',coalesce(l.quantidade_exata,l.qt,0),'pu',l.preco_un_exato,'cu',coalesce(l.custo_un_exato,l.cost_price,0),
                'mo',c.mao_obra_un,'h',c.horas_un,'cg',c.congelado) order by l.ordem) from public.quote_lines l left join public.services s on s.id=l.service_id left join public.quote_line_custos c on c.quote_line_id=l.id where l.quote_id=q.id))
         from public.quotes q where q.negocio_id=ob.negocio_id and q.deleted_at is null and q.adenda_id is null and q.fluxo_emylia order by (q.estado='aceite') desc, q.versao desc limit 1)
      ) order by ob.codigo) from public.ops_obra ob cross join o join public.negocios nv on nv.id = ob.negocio_id and nv.organization_id = o.id and nv.deleted_at is null where ob.organization_id=o.id
    )::jsonb,
    -- comerciais/sql/q3.sql: comerciais
    'q3', (
      with org as (select p_org id),
      neg as (select n.numero, n.estado, n.assigned_to, n.created_by, n.dono_papel from public.negocios n, org where n.organization_id=org.id and n.deleted_at is null),
      us as (select distinct x u from (select assigned_to x from neg union select created_by from neg) z where x is not null)
      select json_build_object(
      'neg',(select json_agg(neg order by numero) from neg),
      'users',(select json_agg(json_build_object('anew_user',u.id,'nome',to_jsonb(u)->>'name','pessoa',pc.pessoa_id,'pc_estado',pc.estado,
         'e_comercial',public.fn_neg_e_comercial(org.id,u.id))) from org, us join public.anew_users u on u.id=us.u left join public.pessoas_contas pc on pc.anew_user_id=u.id and pc.organization_id=(select id from org)),
      'comerciais_org',(select json_agg(json_build_object('pessoa',p.id,'nome',p.nome_completo,'cargo_txt',p.cargo,'cargo',c.nome,'cargo_per',c.periodicidade,'tecnico',c.tecnico_obra,'anew_user',pc.anew_user_id,'admissao',p.data_admissao,'saida',p.data_saida,
           -- 20270135200000: custo mensal para a empresa (a conta de cat_custo_pessoal_escritorio), só com a permissão de ver retribuições
           'custo_visivel',v_ret,'tem_ret',case when v_ret then cm.mensal is not null end,
           'custo_mes',case when v_ret and cm.mensal > 0 then round((cm.mensal * cm.meses * (1 + cm.tsu / 100) + greatest(cm.seguros, cm.mensal * cm.meses * 0.05)) / 12, 2) end))
         from org cross join public.pessoas p join public.pessoas_contas pc on pc.pessoa_id=p.id and pc.estado='activa' and pc.revogada_em is null left join public.hr_cargos c on c.id=p.cargo_id
         cross join lateral (
           with par as (select coalesce(max(cp.meses), 14) as meses, coalesce(max(cp.tsu), 23.75) as tsu, coalesce(max(cp.seguros_ano), 713) as seguros
                          from public.cat_parametros cp where cp.organization_id = org.id)
           select par.meses, par.tsu, par.seguros,
                  (select case r.periodicidade
                            when 'mensal' then r.valor_base
                            when 'semanal' then r.valor_base * 52 / 12
                            when 'hora' then r.valor_base * coalesce(nullif(
                                   (select v.horas_semanais_equivalentes from public.pessoas_vinculos v
                                     where v.organization_id = org.id and v.pessoa_id = p.id and v.deleted_at is null
                                       and v.data_inicio <= current_date and (v.data_fim is null or v.data_fim >= current_date)
                                     order by (v.estado = 'activo') desc nulls last, v.data_inicio desc limit 1), 0), 40) * 52 / 12
                            when 'anual' then r.valor_base / nullif(par.meses, 0)
                          end
                     from public.pessoas_retribuicoes r
                    where r.organization_id = org.id and r.pessoa_id = p.id and r.deleted_at is null
                      and (r.valido_de is null or r.valido_de <= current_date) and (r.valido_ate is null or r.valido_ate >= current_date)
                    order by r.valido_de desc nulls last, r.created_at desc limit 1) as mensal
             from par) cm
         where p.organization_id=org.id and p.deleted_at is null and pc.organization_id=org.id
           -- 20270133800000: só quem tem o PERFIL «Comercial» na organização (antes fn_neg_e_comercial = quem pode preencher
           -- visitas, o que punha os administradores na tabela). Quem tiver negócios atribuídos sem este perfil continua a
           -- aparecer no ecrã, numa linha própria (a maquete acrescenta-o a partir de negocios.assigned_to).
           -- como antes: pessoa que não saiu e conta de utilizador viva (não apagada, com login)
           and (p.data_saida is null or p.data_saida >= current_date)
           and exists (select 1 from public.anew_users u where u.id = pc.anew_user_id and u.deleted_at is null and u.auth_user_id is not null)
           and exists (select 1 from public.anew_memberships m join public.anew_roles r on r.id = m.role_id
                       where m.user_id = pc.anew_user_id and m.organization_id = org.id and m.status = 'active'
                         and m.role_is_client is not true and r.code = 'comercial' and r.deleted_at is null)),
      'papeis',(select json_agg(json_build_object('pessoa',pp.pessoa_id,'papel',pp.papel)) from org, public.pessoas_papeis_negocio pp where pp.organization_id=org.id),
      -- 20270136500000 (B2a): a mesma lista de sA.estrutura (v_estrutura, já pela ordem ordem, nome), com os nomes de campo de q3
      'estrutura',(select jsonb_agg(jsonb_build_object('nome',x->'nome','cat',x->'categoria','mensal',x->'mensal','ativo',x->'ativo','origem',x->'origem') order by k) from jsonb_array_elements(v_estrutura) with ordinality z(x,k)),
      'param',(select (to_jsonb(cp) - 'organization_id' - 'atualizado_por') || jsonb_build_object('horas_mes', v_horas_mes) from org, public.cat_parametros cp where cp.organization_id=org.id)
      )
    )::jsonb
  );
END;
$function$
;

-- ------------------------------------------------------------------ 5 · job pg_cron (de 30 em 30 min) e primeira contagem
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'cg-contagens') THEN
    PERFORM cron.unschedule('cg-contagens');
  END IF;
  PERFORM cron.schedule('cg-contagens', '*/30 * * * *', 'SELECT public.cg_contagens_refrescar()');
END $$;

-- Primeira contagem: a primeira corrida do job (sem linha na base → recontagem de raiz; pode levar minutos com a base fria, por
-- isso corre no pg_cron, sem statement_timeout, e não aqui). Até lá cg_ler_fontes conta o entity_audit_log ao vivo, como antes.
-- No ramo RH foi antecipada com um job temporário de uma só corrida (cg-contagens-inicial), removido a seguir.
