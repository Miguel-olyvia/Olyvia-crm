-- ==============================================================================
-- 20270131900000_cg_ler_fontes.sql
--
-- CONTROLO DE GESTÃO: public.cg_ler_fontes(p_org) -> jsonb, a frescura das fontes para as
-- Ligações: { "<tabela>": {n, ultima, col_data} }. Só contagens e datas; nenhum conteúdo.
-- Depende de 20270131100000 (cg_contexto).
--
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...).
--
-- TABELAS: os nós de camada «fonte» de src/emylia/controloGestao/linhagem.app.json (t.<tabela>
-- ou t.<tabela>.<coluna> -> a tabela) mais as tabelas em «escreve» do processo (processo.json;
-- ops_obra.plano.*, .agentes, .real, .auto e .imprevistos são JSON de ops_obra.estado_emylia ->
-- ops_obra). Ficam de fora: client_portal, modulos_vazios e supplier_portal (nós de
-- agrupamento, não são tabelas) e anew_users (global).
--
--  n         = registos da organização VIVOS (deleted_at / apagado_em null e is_deleted falso,
--              quando a tabela os tem).
--  ultima    = a maior das colunas de data indicadas em col_data, sobre TODOS os registos da
--              organização (apagar também é uma alteração); null se a tabela não tiver data.
--  col_data  = as colunas usadas, separadas por «|»: as de alteração/criação (updated_at,
--              atualizado_em, atualizada_em, created_at, criado_em, criada_em) quando existem;
--              senão as de evento da tabela (ex.: faturas emitida_em|erp_lida_em,
--              pagamentos comunicado_em|validado_em, negocio_historico ocorrido_em).
--  Organização: organization_id; sem ela, pela ligação: anew_entity_emails (entidade),
--  purchase_order_items (PO), quote_lines (orçamento), schedule_item_assignees (marcação),
--  sms_otp_codes (reference_id de contrato de fornecedor, proposta, contrato ou venda direta
--  da organização), workflow_execution_log (regra da organização, ou source_record_id de
--  contrato/negócio da organização: hoje o rule_id vem sempre vazio).
--
-- SEGURANÇA: STABLE SECURITY DEFINER, search_path vazio; cg_contexto primeiro; EXECUTE só para
-- authenticated. Sem tabelas nem colunas novas; nenhuma outra função é tocada.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---- Guardas ----------------------------------------------------------------------
DO $g$
DECLARE
  v_t text;
BEGIN
  -- G1 A função nova ainda não existe (CREATE FUNCTION sem OR REPLACE).
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
              WHERE ns.nspname::text = 'public' AND p.proname::text = 'cg_ler_fontes') THEN
    RAISE EXCEPTION 'G1: public.cg_ler_fontes já existe. Investigar.';
  END IF;
  IF to_regprocedure('public.cg_contexto(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta public.cg_contexto(uuid).';
  END IF;
  -- G2 Tabelas lidas (as 70 da resposta e as de ligação à organização).
  FOREACH v_t IN ARRAY ARRAY[
    'adendas', 'anew_entities', 'anew_entity_emails', 'anew_leads', 'anew_memberships', 'cat_equipamentos',
    'cat_estrutura', 'cat_margem_linha', 'cat_parametros', 'cat_servico_equipamentos', 'client_contract_clausulas', 'client_contract_pedidos',
    'client_contracts', 'client_portal_documents', 'client_portal_users', 'contract_sends', 'direct_sales', 'email_logs',
    'entity_audit_log', 'entity_interactions', 'faturas', 'hr_cargos', 'item_supplier_price_history', 'levantamento_linhas',
    'levantamentos', 'negocio_avisos_cliente', 'negocio_historico', 'negocio_medidas', 'negocio_mensagens', 'negocio_rececao_cliente',
    'negocio_respostas', 'negocio_respostas_cliente', 'negocio_vista_cliente', 'negocios', 'notifications', 'olyvia_conhecimento',
    'ops_obra', 'ops_obra_fase', 'ops_obra_tarefa', 'ops_obra_tarefa_rh', 'ops_skill', 'pagamentos',
    'pessoas', 'pessoas_acessos_sensiveis', 'pessoas_contas', 'pessoas_retribuicoes', 'pessoas_vinculos', 'proposal_sends',
    'proposals', 'purchase_order_items', 'purchase_order_receipts', 'purchase_orders', 'quote_line_custos', 'quote_lines',
    'quote_prestacoes', 'quote_sends', 'quotes', 'receiving_scans', 'recibos', 'schedule_item_assignees',
    'schedule_items', 'scheduled_emails', 'services', 'sms_otp_codes', 'stock_movements', 'stocks',
    'supplier_contracts', 'supplier_delivery_notes', 'supplier_po_publications', 'suppliers', 'warehouses', 'workflow_automation_rules',
    'workflow_execution_log'] LOOP
    IF to_regclass('public.' || v_t) IS NULL THEN
      RAISE EXCEPTION 'G2: falta a tabela public.%.', v_t;
    END IF;
  END LOOP;
END;
$g$;

-- ==============================================================================
-- cg_ler_fontes: por tabela-fonte, nº de registos vivos da organização e a última alteração
-- ==============================================================================
CREATE FUNCTION public.cg_ler_fontes(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.cg_contexto(p_org);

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
      select 'entity_audit_log' t, (select jsonb_build_object('n', count(*), 'ultima', max(x.created_at), 'col_data', 'created_at') from public.entity_audit_log x where x.organization_id = p_org) j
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
$$;

REVOKE ALL ON FUNCTION public.cg_ler_fontes(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_fontes(uuid) TO authenticated;

-- ==============================================================================
-- Conferir
-- ==============================================================================
DO $conferir$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_fontes(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_ler_fontes(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.cg_ler_fontes(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C1: direitos de execução errados em cg_ler_fontes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.cg_ler_fontes(uuid)') AND p.prosecdef
                   AND p.provolatile = 's' AND 'search_path=""' = ANY (p.proconfig)) THEN
    RAISE EXCEPTION 'C2: cg_ler_fontes não é STABLE SECURITY DEFINER com search_path vazio.';
  END IF;
END;
$conferir$;

COMMIT;
