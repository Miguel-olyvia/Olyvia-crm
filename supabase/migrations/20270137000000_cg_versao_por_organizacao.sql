-- ==============================================================================
-- 20270137000000 · Controlo de Gestão · cg_versao outra vez por organização (e rápida)
--
-- Queixa (10/12): o painel /controlo-gestao estava sempre a piscar e a voltar ao topo. Uma das causas: a 20270136900000 passou a
-- cg_versao para os contadores do pg_stat da tabela inteira (todas as organizações), por isso QUALQUER escrita de QUALQUER empresa
-- mudava a impressão e o painel relia e redesenhava-se a toda a hora.
--
-- Agora a impressão volta a ser só da organização aberta, com as MESMAS leituras por organização de antes da 20270136900000
-- (count + soma dos xmin por organização nas 123 tabelas; as 5 tabelas B3 só com as colunas lidas), mas sem as repetir todas em
-- cada pergunta:
--   · cg_versao_cache (tabela nova do CG): por organização e por parte, a assinatura calculada e a «chave» com que foi calculada
--     (arranque do servidor + reset das estatísticas + md5 da consulta + contadores pg_stat inseridas/alteradas/apagadas de todas
--     as tabelas que a consulta lê, incluindo as das junções).
--   · Em cada pergunta lê-se só o pg_stat (catálogo, milissegundos). Só as partes cuja chave mudou (alguém escreveu nalguma das
--     suas tabelas, de qualquer organização) voltam a ser calculadas, por organização, e guardadas. Uma escrita noutra empresa
--     recalcula essa parte, dá a mesma assinatura e a impressão NÃO muda (sem releitura nem redesenho).
--   · Exatidão igual à de antes: inserções, alterações e apagamentos de linhas da organização mudam count/xmin da parte; o
--     contador mexe sempre antes (é lido ANTES de a parte ser calculada, num instantâneo posterior), por isso nada fica por ver.
--     Os contadores chegam ao pg_stat até ~1-10 s depois do commit (o painel pergunta de 20 em 20 s). Servidor reiniciado ou
--     estatísticas a zero: a chave muda em todas as partes → recalculam-se todas (~80 ms com cache; 7-14 s com a base fria, mais do
--     que os 8 s do statement_timeout). Por isso cada pergunta recalcula no máximo ~1,5 s de partes (as nunca calculadas primeiro,
--     depois as que esperam há mais tempo); as restantes ficam para as perguntas seguintes e, até lá, entra a assinatura guardada
--     (a alteração aparece umas perguntas mais tarde, nunca se perde). Nas primeiras perguntas de uma organização sem cache as
--     partes por calcular entram como «?»: a impressão muda uma vez quando ficam todas calculadas (uma releitura a mais).
--     TRUNCATE não mexe nos contadores (a app não esvazia estas tabelas assim).
--     Um VACUUM FREEZE muda o xmin sem mexer nos contadores: só aparece (como uma releitura a mais) quando a parte for recalculada.
--   · A função passa de STABLE a VOLATILE (grava a cache). A app e a edge function controlo-gestao-ai chamam-na por POST (rpc).
--     Só uma chamada de cada vez recalcula cada organização (pg_try_advisory_xact_lock): as outras usam o que está guardado.
--
-- cg_contexto (acesso), SECURITY DEFINER, search_path = '' e o contexto/datas na impressão ficam iguais; CREATE OR REPLACE mantém
-- os GRANTs (EXECUTE: postgres e authenticated). cg_versao_cache: RLS ligada, sem políticas, sem privilégios para anon/authenticated
-- (só a cg_versao, SECURITY DEFINER, a lê e grava). Nenhum índice novo, nenhuma tabela/função de outro módulo tocada.
-- Reversão: repor a definição viva guardada antes (a da 20270136900000, contadores globais, secção 3) e depois
-- DROP TABLE public.cg_versao_cache.
-- ==============================================================================
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.cg_versao_cache (
  organization_id uuid        NOT NULL,
  parte           text        NOT NULL,
  chave           text        NOT NULL,  -- com que contadores/consulta/arranque foi calculada
  assinatura      text,                  -- resultado da consulta da parte, só desta organização
  calculado_em    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, parte)
);
COMMENT ON TABLE public.cg_versao_cache IS
  'Controlo de Gestão (20270137000000): assinaturas por organização e por tabela da cg_versao; recalculadas só quando os contadores pg_stat das tabelas da parte mudam. Escrita só pela cg_versao.';
ALTER TABLE public.cg_versao_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cg_versao_cache FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cg_versao_cache TO service_role;

CREATE OR REPLACE FUNCTION public.cg_versao(p_org uuid)
 RETURNS text
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ctx jsonb;
  v_arranque text;
  v_partes text[];
  v_p text[];
  v_k text[];
  v_s text[];
  v_sig text;
  v_inicio timestamptz := pg_catalog.clock_timestamp();
BEGIN
  v_ctx := public.cg_contexto(p_org);
  -- contadores reiniciados (servidor reiniciado ou reset às estatísticas) nunca podem repetir uma chave antiga
  v_arranque := concat_ws('/', pg_catalog.pg_postmaster_start_time(),
    (select pg_catalog.pg_stat_get_db_stat_reset_time(d.oid) from pg_catalog.pg_database d where d.datname = pg_catalog.current_database()));

  -- 1. as partes cuja chave mudou. Os contadores leem-se AQUI, antes de cada parte ser calculada (cada EXECUTE abaixo tem um
  --    instantâneo posterior): uma alteração contada já está visível na consulta, nunca fica guardada uma assinatura sem ela.
  WITH p(parte, tabelas, sql) AS (VALUES
      ('activities', array['activities']::text[], $q$select count(*)::text from public.activities x where x.organization_id = $1$q$),
      ('adenda_linhas', array['adenda_linhas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.adenda_linhas x where x.organization_id = $1$q$),
      ('adendas', array['adendas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.adendas x where x.organization_id = $1$q$),
      ('ai_assistant_conversations', array['ai_assistant_conversations']::text[], $q$select count(*)::text from public.ai_assistant_conversations x where x.organization_id = $1$q$),
      ('anew_addresses', array['anew_addresses','anew_entity_addresses','anew_entities','quotes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_addresses x where x.id in (select ea.address_id from public.anew_entity_addresses ea join public.anew_entities e on e.id = ea.entity_id where e.organization_id = $1 union select q.site_address_id from public.quotes q where q.organization_id = $1)$q$),
      ('anew_entities', array['anew_entities']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entities x where x.organization_id = $1$q$),
      ('anew_entity_addresses', array['anew_entity_addresses','anew_entities']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entity_addresses x join public.anew_entities e on e.id = x.entity_id where e.organization_id = $1$q$),
      ('anew_entity_emails', array['anew_entity_emails','anew_entities']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entity_emails x join public.anew_entities e on e.id = x.entity_id where e.organization_id = $1$q$),
      ('anew_leads', array['anew_leads']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_leads x where x.organization_id = $1$q$),
      ('anew_memberships', array['anew_memberships']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_memberships x where x.organization_id = $1$q$),
      ('ativo', array['ativo']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo x where x.organization_id = $1$q$),
      ('ativo_eventos', array['ativo_eventos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo_eventos x where x.organization_id = $1$q$),
      ('ativo_subtipo', array['ativo_subtipo']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo_subtipo x where x.organization_id = $1$q$),
      ('campaigns', array['campaigns']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.campaigns x where x.organization_id = $1$q$),
      ('cat_equipamentos', array['cat_equipamentos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_equipamentos x where x.organization_id = $1$q$),
      ('cat_estrutura', array['cat_estrutura']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_estrutura x where x.organization_id = $1$q$),
      ('cat_margem_linha', array['cat_margem_linha']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_margem_linha x where x.organization_id = $1$q$),
      ('cat_parametros', array['cat_parametros']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_parametros x where x.organization_id = $1$q$),
      ('cat_servico_equipamentos', array['cat_servico_equipamentos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_servico_equipamentos x where x.organization_id = $1$q$),
      ('cat_servico_microtarefas', array['cat_servico_microtarefas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_servico_microtarefas x where x.organization_id = $1$q$),
      ('client_contracts', array['client_contracts']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.client_contracts x where x.organization_id = $1$q$),
      ('client_portal_documents', array['client_portal_documents']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.client_portal_documents x where x.organization_id = $1$q$),
      ('client_portal_users', array['client_portal_users']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.client_portal_users x where x.organization_id = $1$q$),
      ('contract_sends', array['contract_sends']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.contract_sends x where x.organization_id = $1$q$),
      ('deals', array['deals']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.deals x where x.organization_id = $1$q$),
      ('denuncias', array['denuncias']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.denuncias x where x.organization_id = $1$q$),
      ('direct_sale_sends', array['direct_sale_sends']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.direct_sale_sends x where x.organization_id = $1$q$),
      ('direct_sales', array['direct_sales']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.direct_sales x where x.organization_id = $1$q$),
      ('email_logs', array['email_logs']::text[], $q$select coalesce(string_agg(concat_ws(':', y.status, y.n, y.de, y.ate), ',' order by y.status nulls first), '0') from (select x.status, count(*) n, extract(epoch from min(x.created_at)) de, extract(epoch from max(x.created_at)) ate from public.email_logs x where x.organization_id = $1 group by 1) y$q$),
      ('entity_interactions', array['entity_interactions']::text[], $q$select concat_ws(',', count(*), extract(epoch from max(x.updated_at)), extract(epoch from max(x.created_at))) from public.entity_interactions x where x.organization_id = $1$q$),
      ('faturas', array['faturas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.faturas x where x.organization_id = $1$q$),
      ('fleet_assignments', array['fleet_assignments']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_assignments x where x.organization_id = $1$q$),
      ('fleet_compliance', array['fleet_compliance']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_compliance x where x.organization_id = $1$q$),
      ('fleet_drivers', array['fleet_drivers']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_drivers x where x.organization_id = $1$q$),
      ('fleet_expenses', array['fleet_expenses']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_expenses x where x.organization_id = $1$q$),
      ('fleet_incidents', array['fleet_incidents']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_incidents x where x.organization_id = $1$q$),
      ('fleet_maintenance_plans', array['fleet_maintenance_plans']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_maintenance_plans x where x.organization_id = $1$q$),
      ('fleet_odometer_readings', array['fleet_odometer_readings']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_odometer_readings x where x.organization_id = $1$q$),
      ('fleet_vehicles', array['fleet_vehicles']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_vehicles x where x.organization_id = $1$q$),
      ('form_submissions', array['form_submissions']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.form_submissions x where x.organization_id = $1$q$),
      ('forms', array['forms']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.forms x where x.organization_id = $1$q$),
      ('hr_ausencias_tipos', array['hr_ausencias_tipos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_ausencias_tipos x where x.organization_id = $1$q$),
      ('hr_cargos', array['hr_cargos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_cargos x where x.organization_id = $1$q$),
      ('hr_cargos_oficios', array['hr_cargos_oficios']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_cargos_oficios x where x.organization_id = $1$q$),
      ('hr_cargos_periodos', array['hr_cargos_periodos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_cargos_periodos x where x.organization_id = $1$q$),
      ('hr_contrato_avisos', array['hr_contrato_avisos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_contrato_avisos x where x.organization_id = $1$q$),
      ('inventory_counts', array['inventory_counts']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.inventory_counts x where x.organization_id = $1$q$),
      ('item_supplier_price_history', array['item_supplier_price_history']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.item_supplier_price_history x where x.organization_id = $1$q$),
      ('lead_contact_results', array['lead_contact_results']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.lead_contact_results x where x.organization_id = $1$q$),
      ('lead_sources', array['lead_sources']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.lead_sources x where x.organization_id = $1$q$),
      ('linha_comunicacao', array['linha_comunicacao']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.linha_comunicacao x where x.organization_id = $1$q$),
      ('levantamentos', array['levantamentos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.levantamentos x where x.organization_id = $1$q$),
      ('licenca', array['licenca']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.licenca x where x.organization_id = $1$q$),
      ('negocio_avisos_cliente', array['negocio_avisos_cliente']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_avisos_cliente x where x.organization_id = $1$q$),
      ('negocio_eventos', array['negocio_eventos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_eventos x where x.organization_id = $1$q$),
      ('negocio_historico', array['negocio_historico']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_historico x where x.organization_id = $1$q$),
      ('negocio_medidas', array['negocio_medidas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_medidas x where x.organization_id = $1$q$),
      ('negocio_mensagens', array['negocio_mensagens']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_mensagens x where x.organization_id = $1$q$),
      ('negocio_obra_fotos', array['negocio_obra_fotos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_obra_fotos x where x.organization_id = $1$q$),
      ('negocio_qualificacoes', array['negocio_qualificacoes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_qualificacoes x where x.organization_id = $1$q$),
      ('negocio_respostas', array['negocio_respostas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_respostas x where x.organization_id = $1$q$),
      ('negocio_visita_fotos', array['negocio_visita_fotos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_visita_fotos x where x.organization_id = $1$q$),
      ('negocio_vista_cliente', array['negocio_vista_cliente']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_vista_cliente x where x.organization_id = $1$q$),
      ('negocio_workflow_config', array['negocio_workflow_config']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_workflow_config x where x.organization_id = $1$q$),
      ('negocios', array['negocios']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocios x where x.organization_id = $1$q$),
      ('notifications', array['notifications']::text[], $q$select concat_ws(',', count(*), sum(hashtextextended(row(x.id, x.is_read, x.is_dismissed, x.is_resolved, x.type, x.entity_type, x.priority, extract(epoch from x.created_at))::text, 0))) from public.notifications x where x.organization_id = $1$q$),
      ('olyvia_conhecimento', array['olyvia_conhecimento']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.olyvia_conhecimento x where x.organization_id = $1$q$),
      ('ops_obra', array['ops_obra']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra x where x.organization_id = $1$q$),
      ('ops_obra_aviso', array['ops_obra_aviso']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_aviso x where x.organization_id = $1$q$),
      ('ops_obra_extra', array['ops_obra_extra']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_extra x where x.organization_id = $1$q$),
      ('ops_obra_fase', array['ops_obra_fase']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_fase x where x.organization_id = $1$q$),
      ('ops_obra_registo', array['ops_obra_registo']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_registo x where x.organization_id = $1$q$),
      ('ops_obra_tarefa', array['ops_obra_tarefa']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_tarefa x where x.organization_id = $1$q$),
      ('ops_obra_tarefa_atraso', array['ops_obra_tarefa_atraso']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_tarefa_atraso x where x.organization_id = $1$q$),
      ('ops_obra_tarefa_rh', array['ops_obra_tarefa_rh']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_tarefa_rh x where x.organization_id = $1$q$),
      ('ops_skill', array['ops_skill']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_skill x where x.organization_id = $1$q$),
      ('organization_inventory_settings', array['organization_inventory_settings']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.organization_inventory_settings x where x.organization_id = $1$q$),
      ('pagamentos', array['pagamentos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pagamentos x where x.organization_id = $1$q$),
      ('pessoas', array['pessoas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas x where x.organization_id = $1$q$),
      ('pessoas_acessos_sensiveis', array['pessoas_acessos_sensiveis']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_acessos_sensiveis x where x.organization_id = $1$q$),
      ('pessoas_ausencias_dias', array['pessoas_ausencias_dias']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_ausencias_dias x where x.organization_id = $1$q$),
      ('pessoas_ausencias_direitos', array['pessoas_ausencias_direitos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_ausencias_direitos x where x.organization_id = $1$q$),
      ('pessoas_ausencias_pedidos', array['pessoas_ausencias_pedidos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_ausencias_pedidos x where x.organization_id = $1$q$),
      ('pessoas_cargos', array['pessoas_cargos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_cargos x where x.organization_id = $1$q$),
      ('pessoas_contas', array['pessoas_contas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_contas x where x.organization_id = $1$q$),
      ('pessoas_convites_admissao', array['pessoas_convites_admissao']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_convites_admissao x where x.organization_id = $1$q$),
      ('pessoas_dados_alteracoes', array['pessoas_dados_alteracoes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_dados_alteracoes x where x.organization_id = $1$q$),
      ('pessoas_documentos', array['pessoas_documentos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_documentos x where x.organization_id = $1$q$),
      ('pessoas_faltas', array['pessoas_faltas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_faltas x where x.organization_id = $1$q$),
      ('pessoas_horas_extra', array['pessoas_horas_extra']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_horas_extra x where x.organization_id = $1$q$),
      ('pessoas_oficios', array['pessoas_oficios']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_oficios x where x.organization_id = $1$q$),
      ('pessoas_papeis_negocio', array['pessoas_papeis_negocio']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_papeis_negocio x where x.organization_id = $1$q$),
      ('pessoas_picagens', array['pessoas_picagens']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_picagens x where x.organization_id = $1$q$),
      ('pessoas_retribuicoes', array['pessoas_retribuicoes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_retribuicoes x where x.organization_id = $1$q$),
      ('pessoas_vinculos', array['pessoas_vinculos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_vinculos x where x.organization_id = $1$q$),
      ('pessoas_vinculos_alteracoes', array['pessoas_vinculos_alteracoes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_vinculos_alteracoes x where x.organization_id = $1$q$),
      ('pessoas_vinculos_horas', array['pessoas_vinculos_horas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_vinculos_horas x where x.organization_id = $1$q$),
      ('schedule_holidays', array['schedule_holidays']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_holidays x where x.organization_id = $1 or x.organization_id is null$q$),
      ('products', array['products','quote_lines','quotes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.products x where x.organization_id = $1 and x.id = any (array(select l.product_id from public.quote_lines l join public.quotes q on q.id = l.quote_id where q.organization_id = $1 union select case when c.value ->> 'source_id' ~ '^[0-9a-fA-F-]{36}$' then (c.value ->> 'source_id')::uuid end from public.quote_lines l join public.quotes q on q.id = l.quote_id cross join lateral jsonb_array_elements(case when jsonb_typeof(l.selected_attributes -> 'bundle_components') = 'array' then l.selected_attributes -> 'bundle_components' else '[]'::jsonb end) c where q.organization_id = $1))$q$),
      ('proposal_rejection_reasons', array['proposal_rejection_reasons']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.proposal_rejection_reasons x where x.organization_id = $1$q$),
      ('proposal_sends', array['proposal_sends']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.proposal_sends x where x.organization_id = $1$q$),
      ('proposals', array['proposals']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.proposals x where x.organization_id = $1$q$),
      ('purchase_order_item_cancellations', array['purchase_order_item_cancellations']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_order_item_cancellations x where x.organization_id = $1$q$),
      ('purchase_order_items', array['purchase_order_items','purchase_orders']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_order_items x join public.purchase_orders p on p.id = x.purchase_order_id where p.organization_id = $1$q$),
      ('purchase_order_receipts', array['purchase_order_receipts']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_order_receipts x where x.organization_id = $1$q$),
      ('purchase_orders', array['purchase_orders']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_orders x where x.organization_id = $1$q$),
      ('quote_line_custos', array['quote_line_custos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quote_line_custos x where x.organization_id = $1$q$),
      ('quote_lines', array['quote_lines','quotes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quote_lines x join public.quotes q on q.id = x.quote_id where q.organization_id = $1$q$),
      ('quote_prestacoes', array['quote_prestacoes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quote_prestacoes x where x.organization_id = $1$q$),
      ('quotes', array['quotes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quotes x where x.organization_id = $1$q$),
      ('receiving_scans', array['receiving_scans']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.receiving_scans x where x.organization_id = $1$q$),
      ('recibos', array['recibos']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.recibos x where x.organization_id = $1$q$),
      ('schedule_boards', array['schedule_boards']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_boards x where x.organization_id = $1$q$),
      ('schedule_items', array['schedule_items']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_items x where x.organization_id = $1$q$),
      ('schedule_resources', array['schedule_resources']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_resources x where x.organization_id = $1$q$),
      ('scheduled_emails', array['scheduled_emails']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.scheduled_emails x where x.organization_id = $1$q$),
      ('services', array['services']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.services x where x.organization_id = $1$q$),
      ('stock_movements', array['stock_movements']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.stock_movements x where x.organization_id = $1$q$),
      ('stocks', array['stocks']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.stocks x where x.organization_id = $1$q$),
      ('supplier_account_links', array['supplier_account_links']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_account_links x where x.organization_id = $1$q$),
      ('supplier_contract_events', array['supplier_contract_events']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_contract_events x where x.organization_id = $1$q$),
      ('supplier_contracts', array['supplier_contracts']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_contracts x where x.organization_id = $1$q$),
      ('supplier_delivery_notes', array['supplier_delivery_notes']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_delivery_notes x where x.organization_id = $1$q$),
      ('supplier_po_publications', array['supplier_po_publications']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_po_publications x where x.organization_id = $1$q$),
      ('supplier_price_change_requests', array['supplier_price_change_requests']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_price_change_requests x where x.organization_id = $1$q$),
      ('suppliers', array['suppliers']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.suppliers x where x.organization_id = $1$q$),
      ('visitas', array['visitas']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.visitas x where x.organization_id = $1$q$),
      ('warehouses', array['warehouses']::text[], $q$select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.warehouses x where x.organization_id = $1$q$)
  ), k AS (
    SELECT p.parte, p.sql,
           concat_ws('|', v_arranque, md5(p.sql),
             (select string_agg(concat_ws(':', t.n, c.oid, pg_catalog.pg_stat_get_tuples_inserted(c.oid), pg_catalog.pg_stat_get_tuples_updated(c.oid), pg_catalog.pg_stat_get_tuples_deleted(c.oid)), ',' order by t.n)
                from unnest(p.tabelas) t(n) left join pg_catalog.pg_class c on c.oid = pg_catalog.to_regclass('public.' || t.n))) AS chave
      FROM p
  )
  SELECT array_agg(k.parte ORDER BY k.parte),
         -- as nunca calculadas primeiro, depois as que esperam há mais tempo
         array_agg(k.parte ORDER BY g.calculado_em NULLS FIRST, k.parte) FILTER (WHERE g.chave IS DISTINCT FROM k.chave),
         array_agg(k.chave ORDER BY g.calculado_em NULLS FIRST, k.parte) FILTER (WHERE g.chave IS DISTINCT FROM k.chave),
         array_agg(k.sql   ORDER BY g.calculado_em NULLS FIRST, k.parte) FILTER (WHERE g.chave IS DISTINCT FROM k.chave)
    INTO v_partes, v_p, v_k, v_s
    FROM k LEFT JOIN public.cg_versao_cache g ON g.organization_id = p_org AND g.parte = k.parte;

  -- 2. só essas se calculam outra vez, por organização, até ~1,5 s por pergunta (com a base fria — depois de um reinício, em que
  --    todas as chaves mudam — uma volta completa demorava 7-14 s e passava os 8 s do statement_timeout). As que ficarem para trás
  --    calculam-se nas perguntas seguintes (de 20 em 20 s); até lá a impressão usa a assinatura guardada (uma alteração nessas
  --    tabelas só aparece uns segundos mais tarde, nunca se perde: a chave continua diferente até a parte ser calculada).
  --    Uma só chamada de cada vez recalcula cada organização (as outras, ao mesmo tempo, usam o que está guardado: sem esperas).
  IF coalesce(array_length(v_p, 1), 0) > 0
     AND pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtext('public.cg_versao'), pg_catalog.hashtext(p_org::text)) THEN
    FOR i IN 1 .. array_length(v_p, 1) LOOP
      EXIT WHEN i > 1 AND pg_catalog.clock_timestamp() - v_inicio > interval '1.5 seconds';
      EXECUTE v_s[i] INTO v_sig USING p_org;
      INSERT INTO public.cg_versao_cache AS g (organization_id, parte, chave, assinatura, calculado_em)
      VALUES (p_org, v_p[i], v_k[i], v_sig, now())
      ON CONFLICT (organization_id, parte) DO UPDATE
        SET chave = excluded.chave, assinatura = excluded.assinatura, calculado_em = excluded.calculado_em;
    END LOOP;
  END IF;

  RETURN (
    select md5(array_to_string(array[
      v_ctx::text,
      -- 20270136500000 (B3): o dia muda à meia-noite de Lisboa (ativos_hoje) e também à meia-noite UTC (current_date), porque as
      -- leituras cg_ler_* ainda usam current_date (€/h, cargo e vínculo em vigor): ficam os dois, para o painel nunca ficar com o dia antigo.
      current_date::text,
      public.ativos_hoje()::text, -- 20270133500000: o mês da estrutura (Lisboa)
      -- «?» = parte ainda nunca calculada para esta organização (só nas primeiras perguntas de cada empresa)
      (select string_agg(u.parte || '=' || coalesce(g.assinatura, case when g.parte is null then '?' else '-' end), '|' order by u.parte)
         from unnest(v_partes) u(parte) left join public.cg_versao_cache g on g.organization_id = p_org and g.parte = u.parte)
    ]::text[], '|'))
  );
END;
$function$
;
