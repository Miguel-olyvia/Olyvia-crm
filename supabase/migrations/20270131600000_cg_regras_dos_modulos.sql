-- ==============================================================================
-- 20270131600000_cg_regras_dos_modulos.sql
--
-- CONTROLO DE GESTÃO: as leituras cg_* passam a seguir as regras dos módulos (auditoria de
-- 30/11/2026, correções aprovadas pelo utilizador). Depende de 20270131100000 e 20270131200000.
--
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...).
--
-- COMO FOI FEITA: o texto de cada função substituída é o pg_get_functiondef VIVO (ramo RH,
-- 30/11/2026) com trocas pontuais; a guarda G1 confirma o md5 da definição viva antes de
-- substituir. CREATE OR REPLACE só em funções cg_* (nossas). Nenhuma outra função ou tabela
-- é tocada; sem tabelas nem colunas novas. cg_contexto, cg_ler_compras e cg_ler_agentes não mudam.
--
-- O QUE MUDA (as chaves existentes mantêm-se; acrescentam-se 3)
--  cg_ler_base
--   sB  (P1) contratos[]: também os da VENDA DIRETA = contrato com negocio_id NULL, sem adenda,
--            não apagado, cujo quote_id é um orçamento do negócio com fluxo_emylia, venda_direta,
--            sem adenda e não apagado (a ligação de fn_neg_contrato_ec, 2.º ramo, sem o filtro
--            de estado). As POs e as saídas de stock seguem o contrato como antes.
--            NOVAS chaves em cada contrato: venda_direta (negocio_id IS NULL) e substituido
--            (replaced_by_contract_id IS NOT NULL).
--       (P3) faturas[].adenda: verdadeiro também se a fatura vem de uma prestação de um
--            orçamento de adenda (quote_prestacao_id -> quote_prestacoes.quote_id ->
--            quotes.adenda_id), como neg_ler_negocios (20270125600000). estado mantém-se.
--       (P7) orcamentos[]: só fluxo_emylia (neg_ler_negocios). Custo das linhas no calc e nas
--            categorias: coalesce(custo_un_exato, cost_price, 0) (fn_neg_ler_orcamento,
--            20270110800000).
--       (4)  NOVA chave comercial_id = negocios.assigned_to (anew_users.id), ao lado de comercial.
--   sC  (7)  só obras com negocio_id de um negócio NÃO apagado da organização (obra_ler_negocios).
--   gantt(7) idem; (P7) o orçamento da obra só fluxo_emylia; orc.linhas[].cu =
--            coalesce(custo_un_exato, cost_price, 0).
--  cg_ler_funil
--   "01" (P1) sig/ec (com_contrato_assinado, com_ec_emitida e os tempos que dependem deles)
--            contam também o contrato da venda direta, ligado ao negócio pelo orçamento.
--        (6) fase = CASE WHEN anulado_em IS NULL THEN greatest(coalesce(fase,0),
--            fn_neg_fase_minima(id)) ELSE coalesce(fase,0) END (como neg_ler_negocios).
--  cg_ler_operacao
--   "07" (5) pessoa ativa = estado_registo = 'activo' (RH, estruturaReal.ts pessoasOrgReais),
--            em vez de data_saida.
--   "08" (7) só obras de negócio não apagado da organização.
--   "12" (7) problemas_cliente_json: só obras de negócio não apagado (coerência).
--  cg_ler_agentes
--   "10" (7) as obras lidas (feitos, degraus, recusadas, propostas vistas): só de negócio não
--            apagado (coerência). O grafo ("11") lê o Cérebro, não ops_obra: não muda.
--  NOVA public.cg_versao(p_org) -> text (md5): impressão digital leve para a app perguntar de
--   20 em 20 s e só reler quando muda. Chama cg_contexto; EXECUTE só para authenticated.
--   Cobre TODAS as 123 tabelas lidas por qualquer cg_* (diretamente, pelo SQL dinâmico do 12 e
--   pelas funções chamadas: custo/h, reservas da EC, SLA, fase mínima), cada uma filtrada pela
--   organização: 118 por organization_id; quote_lines, purchase_order_items, anew_entity_emails,
--   anew_entity_addresses e anew_addresses pela ligação (orçamentos, POs, entidades); products só
--   os que as reservas da EC leem (produto da linha e componentes de pack). Fora: tabelas globais
--   (anew_users, anew_organizations, postal_codes). Por tabela: count(*) + sum(xmin) (o xmin muda
--   em qualquer UPDATE). Inclui as flags de cg_contexto e current_date.
--   Medido na Mudelar: ~21 ms de execução (+ ~34 ms de planeamento nas primeiras chamadas de cada
--   ligação; depois o plpgsql reutiliza o plano).
--
-- EFEITO MEDIDO HOJE NA MUDELAR (30/11/2026): só P3 mexe em números (3 faturas de prestação
-- de adenda passam a adenda=true). As outras regras não mudam valores hoje: não há contratos
-- de venda direta (os 3 contratos sem negócio são de adenda, em rascunho), nem orçamentos fora
-- do fluxo Emylia, nem linhas com cost_price sem custo_un_exato, nem obras de negócio apagado,
-- nem fase abaixo da mínima, nem pessoas em que estado_registo e data_saida discordem.
--
-- DESEMPENHO (EXPLAIN ANALYZE das expressões novas, Mudelar): ver o relatório da migração;
-- cg_ler_base ~2,1 s; cg_ler_funil ~0,3 s; cg_ler_operacao ~0,15 s (limite 8 s).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---- Guardas: as definições vivas são as esperadas; dependências --------------------
DO $g$
DECLARE
  v_t text;
  v_c text;
BEGIN
  -- G1 Só se substitui a partir da definição viva conhecida (md5 de pg_get_functiondef no ramo RH, 30/11/2026).
  IF md5(pg_get_functiondef(to_regprocedure('public.cg_ler_base(uuid)'))) IS DISTINCT FROM '80d34cf59f26e3a01090e6e36c7d734b' THEN
    RAISE EXCEPTION 'G1: a definição viva de public.cg_ler_base não é a esperada (md5 80d34cf59f26e3a01090e6e36c7d734b). Alguém a mudou: partir da nova.';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.cg_ler_funil(uuid)'))) IS DISTINCT FROM '41928f6c2a22aa19c2ec10553fcff18d' THEN
    RAISE EXCEPTION 'G1: a definição viva de public.cg_ler_funil não é a esperada (md5 41928f6c2a22aa19c2ec10553fcff18d). Alguém a mudou: partir da nova.';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.cg_ler_operacao(uuid)'))) IS DISTINCT FROM 'dd5f661fcd4bc34f44dce23ed7fa3a99' THEN
    RAISE EXCEPTION 'G1: a definição viva de public.cg_ler_operacao não é a esperada (md5 dd5f661fcd4bc34f44dce23ed7fa3a99). Alguém a mudou: partir da nova.';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.cg_ler_agentes(uuid)'))) IS DISTINCT FROM '6745c9a1da4e6b8e56610440d1e5968f' THEN
    RAISE EXCEPTION 'G1: a definição viva de public.cg_ler_agentes não é a esperada (md5 6745c9a1da4e6b8e56610440d1e5968f). Alguém a mudou: partir da nova.';
  END IF;
  IF to_regprocedure('public.cg_contexto(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta public.cg_contexto(uuid) (20270131100000).';
  END IF;
  -- G1b cg_versao é nova
  IF to_regprocedure('public.cg_versao(uuid)') IS NOT NULL OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
       WHERE ns.nspname::text = 'public' AND p.proname::text = 'cg_versao') THEN
    RAISE EXCEPTION 'G1: public.cg_versao já existe. Investigar.';
  END IF;
  FOREACH v_t IN ARRAY ARRAY['activities', 'adenda_linhas', 'adendas', 'ai_assistant_conversations', 'anew_addresses', 'anew_entities', 'anew_entity_addresses', 'anew_entity_emails', 'anew_leads', 'anew_memberships', 'ativo', 'ativo_eventos', 'campaigns', 'cat_equipamentos', 'cat_estrutura', 'cat_margem_linha', 'cat_parametros', 'cat_servico_equipamentos', 'cat_servico_microtarefas', 'client_contracts', 'client_portal_documents', 'client_portal_users', 'contract_sends', 'deals', 'denuncias', 'direct_sale_sends', 'direct_sales', 'email_logs', 'entity_interactions', 'faturas', 'fleet_assignments', 'fleet_compliance', 'fleet_drivers', 'fleet_expenses', 'fleet_incidents', 'fleet_maintenance_plans', 'fleet_odometer_readings', 'fleet_vehicles', 'form_submissions', 'forms', 'hr_ausencias_tipos', 'hr_cargos', 'hr_cargos_oficios', 'hr_cargos_periodos', 'hr_contrato_avisos', 'inventory_counts', 'item_supplier_price_history', 'lead_contact_results', 'lead_sources', 'levantamentos', 'negocio_avisos_cliente', 'negocio_eventos', 'negocio_historico', 'negocio_medidas', 'negocio_mensagens', 'negocio_obra_fotos', 'negocio_qualificacoes', 'negocio_respostas', 'negocio_visita_fotos', 'negocio_vista_cliente', 'negocio_workflow_config', 'negocios', 'notifications', 'olyvia_conhecimento', 'ops_obra', 'ops_obra_aviso', 'ops_obra_extra', 'ops_obra_fase', 'ops_obra_registo', 'ops_obra_tarefa', 'ops_obra_tarefa_atraso', 'ops_obra_tarefa_rh', 'ops_skill', 'organization_inventory_settings', 'pagamentos', 'pessoas', 'pessoas_acessos_sensiveis', 'pessoas_ausencias_dias', 'pessoas_ausencias_direitos', 'pessoas_ausencias_pedidos', 'pessoas_cargos', 'pessoas_contas', 'pessoas_convites_admissao', 'pessoas_dados_alteracoes', 'pessoas_documentos', 'pessoas_faltas', 'pessoas_horas_extra', 'pessoas_oficios', 'pessoas_papeis_negocio', 'pessoas_picagens', 'pessoas_retribuicoes', 'pessoas_vinculos', 'pessoas_vinculos_alteracoes', 'products', 'proposal_rejection_reasons', 'proposal_sends', 'proposals', 'purchase_order_item_cancellations', 'purchase_order_items', 'purchase_order_receipts', 'purchase_orders', 'quote_line_custos', 'quote_lines', 'quote_prestacoes', 'quotes', 'receiving_scans', 'recibos', 'schedule_boards', 'schedule_items', 'schedule_resources', 'scheduled_emails', 'services', 'stock_movements', 'stocks', 'supplier_account_links', 'supplier_contract_events', 'supplier_contracts', 'supplier_delivery_notes', 'supplier_po_publications', 'supplier_price_change_requests', 'suppliers', 'visitas', 'warehouses'] LOOP
    IF to_regclass('public.' || v_t) IS NULL THEN
      RAISE EXCEPTION 'G1: falta a tabela public.% (lida por cg_versao).', v_t;
    END IF;
  END LOOP;
  -- G2 Função nova chamada (só leitura; não é alterada).
  IF pg_get_function_result(to_regprocedure('public.fn_neg_fase_minima(uuid)')) IS DISTINCT FROM 'smallint' THEN
    RAISE EXCEPTION 'G2: falta public.fn_neg_fase_minima(uuid) -> smallint.';
  END IF;
  -- G3 Colunas novas lidas.
  FOR v_t, v_c IN SELECT * FROM (VALUES
    ('quote_lines', 'cost_price'),
    ('quote_lines', 'custo_un_exato'),
    ('quotes', 'fluxo_emylia'),
    ('quotes', 'venda_direta'),
    ('quotes', 'adenda_id'),
    ('client_contracts', 'quote_id'),
    ('client_contracts', 'replaced_by_contract_id'),
    ('client_contracts', 'adenda_id'),
    ('faturas', 'quote_prestacao_id'),
    ('quote_prestacoes', 'quote_id'),
    ('pessoas', 'estado_registo'),
    ('negocios', 'anulado_em'),
    ('negocios', 'fase'),
    ('negocios', 'assigned_to')) x(t, c) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || v_t)
                    AND a.attname::text = v_c AND NOT a.attisdropped) THEN
      RAISE EXCEPTION 'G3: falta a coluna public.%.%.', v_t, v_c;
    END IF;
  END LOOP;
END;
$g$;

-- ==============================================================================
-- Funções substituídas (texto = definição viva + as trocas descritas no cabeçalho)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.cg_ler_base(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ctx jsonb;
  v_ret boolean;
  v_och boolean;
BEGIN
  v_ctx := public.cg_contexto(p_org);
  v_ret := coalesce((v_ctx ->> 'ret')::boolean, false);
  v_och := coalesce((v_ctx ->> 'oficios_ch')::boolean, false);

  RETURN jsonb_build_object(
    'versao', 1,
    'gerado_em', now(),
    'org', p_org,
    -- sA.sql: parâmetros, estrutura, ofícios, cargos, pessoas, armazéns, equipamentos, contagens
    'sA', (
      with o as (select p_org id)
      select jsonb_build_object(
      'org',(select jsonb_build_object('id',a.id,'nome',a.name) from public.anew_organizations a, o where a.id=o.id),
      'parametros',(select to_jsonb(p)-'organization_id'-'atualizado_por' from public.cat_parametros p, o where p.organization_id=o.id),
      'margem_linha',(select jsonb_agg(jsonb_build_object('linha',linha,'margem_minima',margem_minima)) from public.cat_margem_linha m, o where m.organization_id=o.id),
      'estrutura',(select jsonb_agg(jsonb_build_object('id',e.id,'nome',e.nome,'categoria',e.categoria,'mensal',e.mensal,'ativo',e.ativo) order by e.ordem) from public.cat_estrutura e, o where e.organization_id=o.id and e.apagado_em is null),
      'oficios',(select jsonb_agg(jsonb_build_object('id',s.id,'nome',s.nome,'chave',s.chave,'ativo',s.ativo,'custo_hora',case when v_och and (d.n >= 3 or v_ret) then d.custo_hora end,'fonte',d.fonte,'n',d.n,'nomes',d.nomes,'cargos',d.cargos) order by s.nome) from public.ops_skill s cross join o cross join lateral public.fn_cat_custo_hora_oficio_det(o.id,s.id) d where s.organization_id=o.id),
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
      qs as (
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
      qcat as (select quote_id, jsonb_object_agg(coalesce(categoria,'-'), jsonb_build_object('preco',p,'custo',c)) cats from (select quote_id,categoria,round(sum(pu*q),2) p,round(sum(cu*q),2) c from ql group by 1,2) x group by 1),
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
       'obra_ids',(select jsonb_agg(ob.id) from public.ops_obra ob where ob.negocio_id=n.id)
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
          'tarefas',(select jsonb_agg(jsonb_build_object('nome',t->>'nome','oficio',t->>'sk','perfil',t->>'perfilId','fase',t->'fase','h_prev',t->'h','dia',t->'dia','dur',t->'dur',
                'tecnico',coalesce((select p.nome_completo from public.pessoas p where p.id::text=t->>'tec'),t->>'tec'),
                'exec_estado',t->'exec'->>'estado','h_real',t->'exec'->'horas','ch',case when v_ret then t->'exec'->'ch' end,
                'envios',(select jsonb_agg(jsonb_build_object('k',v->>'k','horas',v->'horas','ch',case when v_ret then v->'ch' end,'quem',v->>'quem','dia',v->'dia')) from jsonb_array_elements(case when jsonb_typeof(t->'exec'->'envios')='array' then t->'exec'->'envios' else '[]' end) v)
              )) from jsonb_array_elements(case when jsonb_typeof(ob.estado_emylia->'plano'->'tasks')='array' then ob.estado_emylia->'plano'->'tasks' else '[]' end) t),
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
      'comerciais_org',(select json_agg(json_build_object('pessoa',p.id,'nome',p.nome_completo,'cargo_txt',p.cargo,'cargo',c.nome,'cargo_per',c.periodicidade,'tecnico',c.tecnico_obra,'anew_user',pc.anew_user_id,'admissao',p.data_admissao,'saida',p.data_saida))
         from org, public.pessoas p join public.pessoas_contas pc on pc.pessoa_id=p.id and pc.estado='activa' and pc.revogada_em is null left join public.hr_cargos c on c.id=p.cargo_id
         where p.organization_id=org.id and p.deleted_at is null and pc.organization_id=org.id and public.fn_neg_e_comercial(org.id,pc.anew_user_id)),
      'papeis',(select json_agg(json_build_object('pessoa',pp.pessoa_id,'papel',pp.papel)) from org, public.pessoas_papeis_negocio pp where pp.organization_id=org.id),
      'estrutura',(select json_agg(json_build_object('nome',nome,'cat',categoria,'mensal',mensal,'ativo',ativo)) from org, public.cat_estrutura e where e.organization_id=org.id and e.apagado_em is null),
      'param',(select to_jsonb(cp) - 'organization_id' - 'atualizado_por' from org, public.cat_parametros cp where cp.organization_id=org.id)
      )
    )::jsonb
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.cg_ler_funil(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.cg_contexto(p_org);

  RETURN jsonb_build_object(
    -- extra/sql/01
    '01', (
      with m as (select p_org o),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      n as (
       select n.*, case when n.titulo ~* '(teste|claude|demo|fsdfdas|ffffff|bhhbyhb)' then 'teste'
                        when (exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = n.entity_id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = n.entity_id)) then 'interno' else 'real' end q
       from public.negocios n, m where n.organization_id = m.o and n.deleted_at is null),
      r as (select negocio_id, campo_chave k, valor v from public.negocio_respostas, m where organization_id = m.o),
      qt as (select negocio_id, min(enviado_em) env, min(accepted_at) acc from public.quotes, m
             where organization_id = m.o and deleted_at is null and fluxo_emylia and adenda_id is null group by 1),
      cc as (select coalesce(c.negocio_id, qv.negocio_id) negocio_id, min(c.signature_date) sig, min(c.ec_emitida_em) ec
       from public.client_contracts c cross join m
       left join public.quotes qv on c.negocio_id is null and qv.id = c.quote_id and qv.fluxo_emylia and qv.venda_direta and qv.adenda_id is null and qv.deleted_at is null
       where c.organization_id = m.o and c.deleted_at is null and c.adenda_id is null and coalesce(c.negocio_id, qv.negocio_id) is not null group by 1),
      b as (
       select n.id, n.numero, n.q, n.estado, case when n.anulado_em is null then greatest(coalesce(n.fase, 0), public.fn_neg_fase_minima(n.id)) else coalesce(n.fase, 0) end fase, n.created_at, coalesce(n.pedido_em, n.created_at) pedido,
        (select case v when 'Email' then 'Correio eletronico' when 'Telefone' then 'Chamada' else v end from r where r.negocio_id = n.id and k = 'origem') origem,
        (select v from r where r.negocio_id = n.id and k = 'resultado') resultado,
        (select v from r where r.negocio_id = n.id and k = 'v1_estado') visita_estado,
        (select nullif(v,'')::date from r where r.negocio_id = n.id and k = 'v1_data' and v ~ '^\d{4}-\d{2}-\d{2}$') visita_data,
        qt.env, qt.acc, cc.sig, cc.ec, n.ganho_em, n.perdido_em, n.motivo_perda, n.fase_perda
       from n left join qt on qt.negocio_id = n.id left join cc on cc.negocio_id = n.id)
      select json_build_object(
       'gerado_em', now(), 'org', (select a.name from public.anew_organizations a where a.id = p_org),
       'regra_fases', '["Por contactar","Contacto","Visita","Negócio","Financeiro","Obra"] (negocios.fase 0-5)',
       'total', (select count(*) from b),
       'por_qualidade', (select json_object_agg(q, c) from (select q, count(*) c from b group by 1) x),
       'por_fase', (select json_agg(x order by fase) from (select fase, (array['Por contactar','Contacto','Visita','Negócio','Financeiro','Obra'])[fase+1] nome, estado,
           count(*) total, count(*) filter (where q='real') reais from b group by fase, estado) x),
       'por_mes_pedido', (select json_agg(x order by mes) from (select to_char(pedido,'YYYY-MM') mes, count(*) total, count(*) filter (where q='real') reais from b group by 1) x),
       'por_origem', (select json_agg(x) from (select coalesce(origem,'(sem registo)') origem, count(*) total, count(*) filter (where q='real') reais,
           count(*) filter (where acc is not null) aceites from b group by 1) x),
       'resultado_contacto', (select json_agg(x) from (select coalesce(resultado,'(sem registo)') resultado, count(*) from b group by 1) x),
       'conversao_reais', (select json_build_object(
           'negocios', count(*),
           'com_contacto', count(*) filter (where resultado is not null),
           'com_visita_feita', count(*) filter (where visita_estado = 'Feita'),
           'com_visita_marcada', count(*) filter (where visita_estado = 'Marcada'),
           'com_orcamento_enviado', count(*) filter (where env is not null),
           'com_orcamento_aceite', count(*) filter (where acc is not null),
           'com_contrato_assinado', count(*) filter (where sig is not null),
           'com_ec_emitida', count(*) filter (where ec is not null),
           'ganhos', count(*) filter (where estado = 'ganho'),
           'perdidos', count(*) filter (where estado = 'perdido')) from b where q = 'real'),
       'tempos_medios_dias_reais', (select json_build_object(
           'pedido_a_visita', round(avg(visita_data - pedido::date) filter (where visita_data is not null)::numeric, 1),
           'visita_a_envio', round(avg(env::date - visita_data) filter (where visita_data is not null and env is not null)::numeric, 1),
           'pedido_a_envio', round(avg(extract(epoch from env - pedido)/86400) filter (where env is not null)::numeric, 1),
           'envio_a_aceite', round(avg(extract(epoch from acc - env)/86400) filter (where acc is not null and env is not null)::numeric, 1),
           'aceite_a_assinatura', round(avg(extract(epoch from sig - acc)/86400) filter (where sig is not null and acc is not null)::numeric, 1),
           'assinatura_a_ec', round(avg(extract(epoch from ec - sig)/86400) filter (where ec is not null and sig is not null)::numeric, 1),
           'amostras', json_build_object('visita', count(visita_data), 'envio', count(env), 'aceite', count(acc), 'assinatura', count(sig), 'ec', count(ec)),
           'nota', 'visita_data = negocio_respostas.v1_data; negócios importados a 11/2026 com datas sintéticas de envio/aceite: tempos pouco fiáveis') from b where q = 'real'),
       'motivos_perda', (select coalesce(json_agg(x), '[]'::json) from (select motivo_perda, fase_perda, count(*) from b where estado = 'perdido' group by 1,2) x),
       'datas', (select json_build_object('de', min(pedido), 'ate', max(pedido)) from b)
      )
    )::jsonb,
    -- extra/sql/02
    '02', (
      with m as (select p_org o),
      s as (select s.*, b.board_type from public.schedule_items s left join public.schedule_boards b on b.id = s.board_id, m where s.organization_id = m.o),
      r as (select campo_chave k, valor v, negocio_id from public.negocio_respostas, m where organization_id = m.o)
      select json_build_object(
       'gerado_em', now(),
       'agenda_total', (select count(*) from s),
       'agenda_por_tipo', (select json_agg(x) from (select coalesce(visit_kind,'(outro)') tipo, status::text estado, coalesce(visit_outcome,'(sem resultado)') resultado, origin::text origem,
           count(*) n, min(start_datetime)::date de, max(start_datetime)::date ate from s group by 1,2,3,4) x),
       'agenda_por_semana', (select json_agg(x order by semana) from (select to_char(date_trunc('week', start_datetime),'YYYY-MM-DD') semana, count(*) n,
           count(*) filter (where start_datetime < now()) passadas from s group by 1) x),
       'agenda_ligada_a_negocio', (select count(*) from s where negocio_id is not null),
       'agenda_confirmadas', (select count(*) from s where confirmed_at is not null),
       'recursos_agenda', (select json_agg(x) from (select resource_type, count(*) n, count(*) filter (where is_active) ativos from public.schedule_resources, m where organization_id = m.o group by 1) x),
       'visita_no_negocio', (select json_build_object(
           'estado', (select json_object_agg(v, c) from (select v, count(*) c from r where k='v1_estado' group by 1) x),
           'tipo', (select json_object_agg(v, c) from (select v, count(*) c from r where k='v1_tipo' group by 1) x),
           'duracao', (select json_object_agg(v, c) from (select v, count(*) c from r where k='v1_duracao' group by 1) x),
           'por_dia', (select json_object_agg(v, c) from (select v, count(*) c from r where k='v1_data' group by 1 order by 1) x),
           'fotos_visita', (select count(*) from public.negocio_visita_fotos, m where organization_id = m.o),
           'negocios_com_medidas', (select count(*) from public.negocio_medidas, m where organization_id = m.o),
           'medidas_fechadas', (select count(*) from public.negocio_medidas, m where organization_id = m.o and fechada)))
      )
    )::jsonb,
    -- extra/sql/03
    '03', (
      with m as (select p_org o),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      q as (select q.*, n.numero neg, case when n.titulo ~* '(teste|claude|demo|fsdfdas|ffffff|bhhbyhb)' then 'teste' when (exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = n.entity_id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = n.entity_id)) then 'interno' else 'real' end qual
            from public.quotes q left join public.negocios n on n.id = q.negocio_id, m where q.organization_id = m.o and q.deleted_at is null and q.fluxo_emylia)
      select json_build_object(
       'gerado_em', now(),
       'por_estado', (select json_agg(x) from (select estado, (adenda_id is not null) adenda, qual, count(*) n, round(sum(preco_final),2) preco_final_s_iva, round(sum(total_com_iva),2) total_c_iva from q group by 1,2,3 order by 1,2,3) x),
       'em_aberto_enviadas_nao_aceites', (select json_build_object('n', count(*), 'valor_s_iva', round(coalesce(sum(preco_final),0),2), 'negocios', json_agg(neg))
           from q where adenda_id is null and estado = 'enviado'),
       'taxa_aceitacao', (select json_build_object('enviadas', count(*) filter (where enviado_em is not null), 'aceites', count(*) filter (where estado='aceite'),
           'recusadas', count(*) filter (where recusada_em is not null),
           'regra', 'aceites / enviadas (versoes principais, sem adendas) - como relatoriosOlyvia.docNegocios: ganhos/(propostas+ganhos)') from q where adenda_id is null),
       'desconto', (select json_build_object('media_fracao_todas', round(avg(coalesce(desconto_fracao,0)),4), 'com_desconto', count(*) filter (where desconto_fracao > 0),
           'media_fracao_quando_ha', round(avg(desconto_fracao) filter (where desconto_fracao > 0),4), 'max', max(desconto_fracao),
           'valor_descontado_s_iva', round(sum(case when desconto_fracao > 0 and desconto_fracao < 1 then preco_final * desconto_fracao / (1 - desconto_fracao) else 0 end),2))
           from q where adenda_id is null and estado in ('aceite','enviado')),
       'aprovacao_margem', (select json_agg(x) from (select coalesce(aprovacao,'(nao precisou)') aprovacao, count(*) n, count(justificacao_margem) com_justificacao from q group by 1) x),
       'versoes_por_negocio', (select json_agg(x) from (select versoes, count(*) negocios from (select negocio_id, count(*) versoes from q where adenda_id is null group by 1) y group by 1 order by 1) x),
       'motivos_nova_versao', (select coalesce(json_agg(x),'[]') from (select unnest(motivos_versao) motivo, count(*) from q group by 1) x),
       'motivos_recusa', (select coalesce(json_agg(x),'[]') from (select unnest(recusa_motivos) motivo, count(*) from q group by 1) x),
       'pedidos_do_cliente', (select coalesce(json_agg(x),'[]') from (select unnest(pedido_cliente_motivos) motivo, count(*) from q group by 1) x),
       'adendas', (select json_agg(x) from (select estado, count(*) n, round(sum(total),2) total_s_iva, round(sum(total_com_iva),2) total_c_iva, round(avg(dias_a_mais),1) dias_a_mais_medio from public.adendas, m where organization_id = m.o group by 1) x),
       'envios_proposta', (select json_agg(x) from (select channel canal, status, count(*) n, count(first_opened_at) abertas, coalesce(sum(open_count),0) aberturas from public.proposal_sends, m where organization_id = m.o group by 1,2) x),
       'envios_contrato', (select json_agg(x) from (select channel canal, status, count(*) n, count(first_opened_at) abertas from public.contract_sends, m where organization_id = m.o group by 1,2) x),
       'contratos', (select json_agg(x) from (select status, (adenda_id is not null) adenda, coalesce(signature_method,'(vazio)') metodo, count(*) n, count(signature_date) assinados, count(ec_emitida_em) ec_emitidas,
           round(sum(total_value_sem_iva),2) valor_s_iva from public.client_contracts, m where organization_id = m.o and deleted_at is null group by 1,2,3) x),
       'datas', (select json_build_object('de', min(created_at), 'ate', max(created_at)) from q)
      )
    )::jsonb
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.cg_ler_operacao(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.cg_contexto(p_org);

  RETURN jsonb_build_object(
    -- extra/sql/04
    '04', (
      with m as (select p_org o)
      select json_build_object(
       'gerado_em', now(),
       'contas_portal', (select json_agg(x) from (select portal_status estado, count(*) n, count(first_login_at) primeiro_login, count(last_login_at) com_login, count(password_changed_at) mudou_pass from public.client_portal_users, m where organization_id = m.o group by 1) x),
       'documentos_publicados', (select json_agg(x) from (select document_type::text tipo, count(*) n, count(*) filter (where is_visible and revoked_at is null) visiveis from public.client_portal_documents, m where organization_id = m.o group by 1) x),
       'aceitacao_otp', json_build_object(
           'propostas_otp', (select count(*) from public.proposals, m where organization_id = m.o and signature_image = 'OTP_SMS_VERIFIED'),
           'propostas_aceites', (select count(*) from public.proposals, m where organization_id = m.o and accepted_at is not null),
           'contratos_otp', (select count(*) from public.client_contracts, m where organization_id = m.o and signature_image = 'OTP_SMS_VERIFIED'),
           'contratos_assinados', (select count(*) from public.client_contracts, m where organization_id = m.o and signature_date is not null),
           'contratos_por_metodo', (select json_object_agg(coalesce(signature_method,'(vazio)'), c) from (select signature_method, count(*) c from public.client_contracts, m where organization_id = m.o and signature_date is not null group by 1) x)),
       'avisos_ao_cliente', (select json_agg(x) from (select split_part(chave, ':', 1) tipo, estado, count(*) n, max(tentativas) max_tentativas from public.negocio_avisos_cliente, m where organization_id = m.o group by 1,2 order by 1,2) x),
       'avisos_falhados', (select count(*) from public.negocio_avisos_cliente, m where organization_id = m.o and estado = 'falhado'),
       'mensagens', (select json_agg(x) from (select autor_tipo, count(*) n, count(lida_em) lidas from public.negocio_mensagens, m where organization_id = m.o group by 1) x),
       'vista_cliente_publicada', (select count(*) from public.negocio_vista_cliente, m where organization_id = m.o)
      )
    )::jsonb,
    -- extra/sql/05
    '05', (
      with m as (select p_org o),
      w as (select w.* from public.warehouses w, m where w.organization_id = m.o and w.deleted_at is null),
      st as (select s.* from public.stocks s, m where s.organization_id = m.o and s.deleted_at is null),
      mv as (select s.* from public.stock_movements s, m where s.organization_id = m.o),
      res as (select r.* from m, public.fn_client_order_line_reservations(m.o, null) r)
      select json_build_object(
       'gerado_em', now(),
       'armazens', (select json_agg(x) from (select w.code, w.name, w.is_active ativo, coalesce(w.is_vehicle,false) viatura, coalesce(w.serves_customers,false) serve_clientes,
           (select count(*) from st where st.warehouse_id = w.id) linhas_stock,
           (select coalesce(sum(st.quantity),0) from st where st.warehouse_id = w.id) unidades,
           (select round(coalesce(sum(st.quantity * st.average_cost),0),2) from st where st.warehouse_id = w.id) valor_custo_medio,
           (select count(*) from st where st.warehouse_id = w.id and st.average_cost is null and st.quantity <> 0) linhas_sem_custo
           from w order by w.code) x),
       'ruturas', (select json_build_object('abaixo_do_minimo', count(*) filter (where minimum_quantity > 0 and quantity <= minimum_quantity),
           'no_ponto_de_encomenda', count(*) filter (where reorder_point > 0 and quantity <= reorder_point), 'negativos', count(*) filter (where quantity < 0),
           'com_minimo_definido', count(*) filter (where minimum_quantity > 0)) from st),
       'movimentos', (select json_agg(x) from (select movement_type tipo, count(*) n, sum(quantity) qtd, count(unit_cost_at_time) com_custo, min(created_at)::date de, max(created_at)::date ate from mv group by 1 order by 2 desc) x),
       'transferencias', (select count(distinct transfer_group_id) from mv where transfer_group_id is not null),
       'reservas_ec', (select json_build_object('linhas', count(*), 'contratos', count(distinct contract_id), 'produtos', count(distinct product_id),
           'qtd_precisa', sum(qty_needed), 'qtd_servida', sum(qty_served), 'qtd_encomendada', sum(qty_ordered), 'qtd_recebida', sum(qty_received),
           'qtd_reservada', sum(qty_reserved), 'qtd_em_falta', sum(qty_missing),
           'linhas_com_falta', count(*) filter (where coalesce(qty_missing,0) > 0), 'contratos_com_falta', count(distinct contract_id) filter (where coalesce(qty_missing,0) > 0)) from res),
       'contagens', (select json_agg(x) from (select status, count(*) n from public.inventory_counts, m where organization_id = m.o group by 1) x),
       'definicoes', (select json_build_object('stock_deduction_trigger', stock_deduction_trigger, 'armazem_omissao_definido', default_warehouse_id is not null) from public.organization_inventory_settings, m where organization_id = m.o limit 1)
      )
    )::jsonb,
    -- extra/sql/07
    '07', (
      with m as (select p_org o),
      p as (select p.* from public.pessoas p, m where p.organization_id = m.o and p.deleted_at is null),
      a as (select * from p where estado_registo = 'activo'),
      v as (select v.* from public.pessoas_vinculos v, m where v.organization_id = m.o and v.deleted_at is null),
      vc as (select distinct on (pessoa_id) * from v where data_inicio <= current_date and (data_fim is null or data_fim >= current_date) order by pessoa_id, data_inicio desc),
      cg as (select distinct on (pc.pessoa_id) pc.pessoa_id, c.nome, c.tecnico_obra from public.pessoas_cargos pc join public.hr_cargos c on c.id = pc.cargo_id, m
             where pc.organization_id = m.o and pc.valido_de <= current_date and (pc.valido_ate is null or pc.valido_ate >= current_date) order by pc.pessoa_id, pc.valido_de desc)
      select json_build_object(
       'gerado_em', now(),
       'pessoas_registo', (select count(*) from p),
       'ativas', (select count(*) from a),
       'estado_registo', (select json_object_agg(coalesce(estado_registo,'(vazio)'), c) from (select estado_registo, count(*) c from p group by 1) x),
       'com_conta_app', (select count(distinct pessoa_id) from public.pessoas_contas, m where organization_id = m.o),
       'com_vinculo_em_vigor', (select count(*) from a where id in (select pessoa_id from vc)),
       'por_tipo_contrato', (select json_agg(x) from (select coalesce(tipo_contrato,'(vazio)') tipo_contrato, coalesce(regime,'(vazio)') regime, count(*) n from vc where pessoa_id in (select id from a) group by 1,2) x),
       'por_cargo', (select json_agg(x) from (select coalesce(cg.nome,'(sem cargo)') cargo, coalesce(cg.tecnico_obra,false) tecnico_obra, count(*) n from a left join cg on cg.pessoa_id = a.id group by 1,2 order by 3 desc) x),
       'tecnicos_obra', (select count(*) from a join cg on cg.pessoa_id = a.id where cg.tecnico_obra),
       'por_local', (select json_object_agg(coalesce(local_trabalho,'(vazio)'), c) from (select local_trabalho, count(*) c from a group by 1) x),
       'com_oficio', (select count(distinct pessoa_id) from public.pessoas_oficios, m where organization_id = m.o),
       'entradas_por_mes', (select json_agg(x order by mes) from (select to_char(data_admissao,'YYYY-MM') mes, count(*) n from p where data_admissao is not null group by 1) x),
       'saidas_por_mes', (select coalesce(json_agg(x order by mes),'[]') from (select to_char(data_saida,'YYYY-MM') mes, count(*) n from p where data_saida is not null group by 1) x),
       'sem_data_admissao', (select count(*) from p where data_admissao is null),
       'contratos_a_terminar', (select json_build_object('ate_30_dias', count(*) filter (where data_fim between current_date and current_date + 30),
           'ate_90_dias', count(*) filter (where data_fim between current_date and current_date + 90), 'sem_data_fim', count(*) filter (where data_fim is null), 'termo_certo_sem_data_fim', count(*) filter (where data_fim is null and tipo_contrato = 'termo_certo')) from vc),
       'periodo_experimental_a_acabar_60d', (select count(*) from vc where periodo_experimental_ate between current_date and current_date + 60),
       'alteracoes_vinculo', (select count(*) from public.pessoas_vinculos_alteracoes, m where organization_id = m.o),
       'alteracoes_ficha_por_mes', (select json_agg(x order by mes) from (select to_char(created_at,'YYYY-MM') mes, count(*) n from public.pessoas_dados_alteracoes, m where organization_id = m.o group by 1) x),
       'acessos_dados_sensiveis', (select json_build_object('n', count(*), 'por_campo', (select json_object_agg(case campo when 'niss' then 'seguranca_social' when 'conta_bancaria' then 'dados_bancarios' when 'retribuicao' then 'remuneracao' else 'outro' end, c) from (select campo, count(*) c from public.pessoas_acessos_sensiveis, m where organization_id = m.o group by 1) y)) from public.pessoas_acessos_sensiveis, m where organization_id = m.o),
       'ausencias_pedidos_mudelar', (select count(*) from public.pessoas_ausencias_pedidos, m where organization_id = m.o),
       'ausencias_pedidos_outras_orgs_ref', null::bigint,
       'ausencias_tipos_configurados', (select count(*) from public.hr_ausencias_tipos, m where organization_id = m.o),
       'documentos_rh_mudelar', (select count(*) from public.pessoas_documentos, m where organization_id = m.o),
       'documentos_rh_outras_orgs_ref', null::bigint,
       'faltas_mudelar', (select count(*) from public.pessoas_faltas, m where organization_id = m.o),
       'picagens_mudelar', (select count(*) from public.pessoas_picagens, m where organization_id = m.o),
       'horas_extra_mudelar', (select count(*) from public.pessoas_horas_extra, m where organization_id = m.o),
       'datas', (select json_build_object('admissao_de', min(data_admissao), 'admissao_ate', max(data_admissao), 'registo_de', min(created_at)::date, 'registo_ate', max(created_at)::date) from p)
      )
    )::jsonb,
    -- extra/sql/08
    '08', (
      with m as (select p_org o),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      ob as (select o.*, n.numero neg, case when n.titulo ~* '(teste|claude|demo|fsdfdas|ffffff|bhhbyhb)' then 'teste' when (exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = n.entity_id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = n.entity_id)) then 'interno' else 'real' end qual
             from public.ops_obra o join public.negocios n on n.id = o.negocio_id and n.deleted_at is null, m where o.organization_id = m.o and n.organization_id = m.o),
      im as (select ob.codigo, ob.qual, i from ob, jsonb_array_elements(case when jsonb_typeof(ob.estado_emylia->'imprevistos') = 'array' then ob.estado_emylia->'imprevistos' else '[]' end) i),
      r as (select r.campo_chave k, r.valor v, r.negocio_id from public.negocio_respostas r, m where r.organization_id = m.o)
      select json_build_object(
       'gerado_em', now(),
       'obras_por_estado', (select json_agg(x) from (select estado, qual, count(*) n from ob group by 1,2 order by 1,2) x),
       'autos_rececao', (select json_agg(x) from (select codigo, qual, estado_emylia->'auto'->>'estado' estado, estado_emylia->'auto'->>'assinado' assinado_em,
           (select v from r where r.negocio_id = ob.negocio_id and k = 'garantia') garantia
           from ob where estado_emylia->'auto' is not null and jsonb_typeof(estado_emylia->'auto') = 'object') x),
       'garantia_contratada', (select json_object_agg(v, c) from (select v, count(*) c from r where k = 'garantia' group by 1) x),
       'satisfacao', (select json_build_object('respostas', count(*), 'media', round(avg(v::numeric),2), 'distribuicao', (select json_object_agg(v, c) from (select v, count(*) c from r where k = 'satisfacao' group by 1) y))
           from r where k = 'satisfacao' and v ~ '^[1-5]$'),
       'vistorias', (select count(*) from r where k = 'vistoria' and v <> ''),
       'imprevistos', (select json_build_object('total', count(*), 'obras', count(distinct codigo),
           'por_gravidade', (select json_object_agg(coalesce(g,'?'), c) from (select i->>'grav' g, count(*) c from im group by 1) y),
           'por_estado', (select json_object_agg(coalesce(e,'?'), c) from (select i->>'estado' e, count(*) c from im group by 1) y),
           'por_pedido', (select json_object_agg(coalesce(e,'?'), c) from (select i->>'pedido' e, count(*) c from im group by 1) y),
           'dias_atraso_total', sum(nullif(i->>'atraso','')::numeric)) from im),
       'problemas_cliente_assistencia', (select coalesce(sum(jsonb_array_length(estado_emylia->'problemas')),0) from ob where jsonb_typeof(estado_emylia->'problemas') = 'array'),
       'alteracoes_plano_em_curso', (select coalesce(sum(jsonb_array_length(estado_emylia->'alteracoes')),0) from ob where jsonb_typeof(estado_emylia->'alteracoes') = 'array'),
       'mudancas_plano', (select coalesce(sum(jsonb_array_length(estado_emylia->'mudancasPlano')),0) from ob where jsonb_typeof(estado_emylia->'mudancasPlano') = 'array'),
       'conversa_obra_mensagens', (select coalesce(sum(jsonb_array_length(estado_emylia->'chat')),0) from ob where jsonb_typeof(estado_emylia->'chat') = 'array'),
       'avisos_obra', (select json_object_agg(tipo, c) from (select tipo, count(*) c from public.ops_obra_aviso, m where organization_id = m.o group by 1) x),
       'fotos_obra', (select count(*) from public.negocio_obra_fotos, m where organization_id = m.o)
      )
    )::jsonb,
    -- extra/sql/09
    '09', (
      with m as (select p_org o),
      nt as (select n.* from public.notifications n, m where n.organization_id = m.o)
      select json_build_object(
       'gerado_em', now(),
       'notificacoes', (select json_build_object('total', count(*), 'por_ler', count(*) filter (where not coalesce(is_read,false)),
           'por_tratar', count(*) filter (where not coalesce(is_read,false) and not coalesce(is_dismissed,false) and not coalesce(is_resolved,false)),
           'de', min(created_at)::date, 'ate', max(created_at)::date) from nt),
       'notificacoes_por_tipo', (select json_agg(x) from (select type tipo, coalesce(entity_type,'-') entidade, coalesce(priority,'-') prioridade, count(*) n, count(*) filter (where not coalesce(is_read,false)) por_ler from nt group by 1,2,3 order by 4 desc) x),
       'notificacoes_por_dia', (select json_agg(x order by dia) from (select created_at::date dia, count(*) n from nt group by 1) x),
       'correio_enviado', (select json_agg(x) from (select status, count(*) n, min(created_at)::date de, max(created_at)::date ate from public.email_logs, m where organization_id = m.o group by 1) x),
       'correio_agendado', (select json_agg(x) from (select status, count(*) n from public.scheduled_emails, m where organization_id = m.o group by 1) x),
       'eventos_negocio', (select json_agg(x) from (select tipo, coalesce(canal,'-') canal, count(*) n from public.negocio_eventos, m where organization_id = m.o group by 1,2) x),
       'historico_negocio_por_dia', (select json_agg(x order by dia) from (select ocorrido_em::date dia, count(*) n, count(*) filter (where tipo = 'w') avisos, count(*) filter (where tipo = 'x') erros from public.negocio_historico, m where organization_id = m.o group by 1) x),
       'configuracao_workflow', (select json_build_object('momento_ganho', momento_ganho, 'conversao_ao_ganhar', conversao_ao_ganhar, 'recusa_proposta', recusa_proposta, 'recusa_contrato', recusa_contrato, 'reflexao_dias', reflexao_dias) from public.negocio_workflow_config, m where organization_id = m.o limit 1),
       'assistente_ia_conversas', (select count(*) from public.ai_assistant_conversations, m where organization_id = m.o),
       'utilizadores_ativos', (select count(*) from public.anew_memberships, m where organization_id = m.o)
      )
    )::jsonb,
    -- extra/sql/12
    '12', (
      with m as (select p_org o),
      t(tabela, area) as (values
       ('anew_leads','Comercial - leads (modelo antigo /leads; hoje o funil vive em negocios fase 0-2 + anew_entities)'),
       ('lead_sources','Comercial - fontes de leads'), ('lead_contact_results','Comercial - resultados de contacto (config)'),
       ('campaigns','Comercial - campanhas'), ('forms','Comercial - formularios'), ('form_submissions','Comercial - submissoes de formularios'),
       ('deals','Comercial - deals (modelo antigo)'), ('visitas','Comercial - visitas (tabela propria; hoje a visita esta em negocio_respostas v1_* e schedule_items)'),
       ('proposal_rejection_reasons','Comercial - motivos de recusa (config)'),
       ('direct_sales','Venda direta'), ('direct_sale_sends','Venda direta - envios'),
       ('fleet_vehicles','Frota - viaturas'), ('fleet_expenses','Frota - custos'), ('fleet_odometer_readings','Frota - quilometros'),
       ('fleet_assignments','Frota - atribuicoes'), ('fleet_compliance','Frota - seguros/inspecoes'), ('fleet_maintenance_plans','Frota - planos de manutencao'),
       ('fleet_incidents','Frota - ocorrencias'), ('fleet_drivers','Frota - condutores'),
       ('ativo','Ativos'), ('ativo_eventos','Ativos - eventos (compra, amortizacao, devolucao)'),
       ('pessoas_ausencias_pedidos','RH - pedidos de ferias/ausencias'), ('pessoas_ausencias_dias','RH - dias de ausencia'), ('pessoas_ausencias_direitos','RH - direitos de ferias'),
       ('pessoas_documentos','RH - documentos/contratos emitidos'), ('pessoas_faltas','RH - faltas'), ('pessoas_picagens','RH - picagens'),
       ('pessoas_horas_extra','RH - horas extra'), ('hr_contrato_avisos','RH - avisos de fim de contrato'), ('pessoas_convites_admissao','RH - convites de admissao'),
       ('denuncias','Canal de denuncias'), ('inventory_counts','Inventario - contagens'), ('purchase_order_item_cancellations','Inventario - anulacoes de resto de PO'),
       ('supplier_price_change_requests','Portal do fornecedor - pedidos de alteracao de preco'), ('ops_obra_registo','Obra - registos de execucao'),
       ('ops_obra_tarefa_atraso','Obra - atrasos de tarefa'), ('ops_obra_extra','Obra - extras'), ('entity_interactions','Clientes - interacoes'),
       ('activities','Atividades'), ('levantamentos','Levantamentos (questionario)'), ('negocio_qualificacoes','Qualificacao do negocio'))
      select json_build_object(
       'gerado_em', now(),
       'modulos', (select json_agg(json_build_object('tabela', tabela, 'area', area,
          'mudelar', (xpath('/row/c/text()', query_to_xml(format('select count(*) c from public.%I where organization_id = %L', tabela, (select o from m)), false, true, '')))[1]::text::int,
          'outras_orgs_ref', null::int)) from t),
       'problemas_cliente_json', (select coalesce(sum(jsonb_array_length(estado_emylia->'problemas')),0) from public.ops_obra, m where organization_id = m.o and jsonb_typeof(estado_emylia->'problemas') = 'array' and exists (select 1 from public.negocios nv where nv.id = ops_obra.negocio_id and nv.organization_id = m.o and nv.deleted_at is null)),
       'clientes', (select json_build_object('entidades', count(*), 'por_tipo', (select json_object_agg(coalesce(type,'?'), c) from (select type, count(*) c from public.anew_entities, m where organization_id = m.o and deleted_at is null group by 1) y),
           'por_estado', (select json_object_agg(coalesce(status,'?'), c) from (select status, count(*) c from public.anew_entities, m where organization_id = m.o and deleted_at is null group by 1) y),
           'com_negocio', (select count(distinct entity_id) from public.negocios, m where organization_id = m.o and deleted_at is null),
           'com_portal', (select count(distinct entity_id) from public.client_portal_users, m where organization_id = m.o),
           'criadas_por_mes', (select json_agg(z order by mes) from (select to_char(created_at,'YYYY-MM') mes, count(*) n from public.anew_entities, m where organization_id = m.o and deleted_at is null group by 1) z))
         from public.anew_entities, m where organization_id = m.o and deleted_at is null)
      )
    )::jsonb
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.cg_ler_agentes(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.cg_contexto(p_org);

  RETURN jsonb_build_object(
    -- extra/sql/10
    '10', (
      with m as (select p_org o),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      k as (select c.* from public.olyvia_conhecimento c, m where c.organization_id = m.o),
      ob as (select k.numero, k.dados, k.atualizado_em, case when n.titulo ~* '(teste|claude|demo|fsdfdas|ffffff|bhhbyhb)' then 'teste' when (exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = n.entity_id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = n.entity_id)) then 'interno' else 'real' end qual
             from k left join public.negocios n on n.numero = k.numero and n.organization_id = (select o from m) where k.tipo = 'obra'),
      pr as (select ob.numero, ob.qual, lower(p->>'agente') agente, coalesce(p->>'modo','pede') modo from ob, jsonb_array_elements(case when jsonb_typeof(ob.dados->'propostas')='array' then ob.dados->'propostas' else '[]' end) p),
      fe as (select o.codigo, f->>'q' q, lower(f->>'agente') agente, coalesce((f->>'auto')::boolean, true) auto, f->>'quem' quem, f ? 'desfeito' desfeito
             from public.ops_obra o, m, jsonb_array_elements(case when jsonb_typeof(o.estado_emylia->'agentes'->'feitos')='array' then o.estado_emylia->'agentes'->'feitos' else '[]' end) f
             where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null)),
      dg as (select o.codigo, d.key agente, d.value::int degrau from public.ops_obra o, m, jsonb_each_text(case when jsonb_typeof(o.estado_emylia->'agentes'->'degraus')='object' then o.estado_emylia->'agentes'->'degraus' else '{}' end) d where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null))
      select json_build_object(
       'gerado_em', now(),
       'notas_por_tipo', (select json_agg(x) from (select tipo, count(*) n, min(atualizado_em) de, max(atualizado_em) ate from k group by 1 order by 2 desc) x),
       'ultima_escrita', (select max(atualizado_em) from k),
       'resumo_do_dia', (select json_build_object('atualizado_em', atualizado_em, 'obras', dados->'obras', 'decisoes_a_espera', dados->'decisoes', 'feitos_hoje_pelos_agentes', dados->'feitos', 'volta', dados->'volta', 'origem', dados->'origem')
           from k where tipo = 'resumo' order by atualizado_em desc limit 1),
       'obras', (select json_agg(x order by numero) from (select numero, qual, dados->>'estado' estado, (dados->>'decisoes')::int decisoes_registadas,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'pede') pedem_decisao,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'prazo') aplicam_ao_fim_do_dia,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'ja') aplicam_ja,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'ver') so_observam,
           jsonb_array_length(case when jsonb_typeof(dados->'feitos')='array' then dados->'feitos' else '[]' end) feitos_hoje,
           dados->'degraus' degraus from ob) x),
       'propostas_por_agente', (select json_agg(x) from (select agente, count(*) total, count(*) filter (where modo='pede') pedem, count(*) filter (where modo='prazo') prazo,
           count(*) filter (where modo='ja') ja, count(*) filter (where modo='ver') ver, count(distinct numero) obras from pr group by 1 order by 2 desc) x),
       'decisoes_a_espera_total', (select count(*) from pr where modo = 'pede'),
       'decisoes_a_espera_obras_reais', (select count(*) from pr where modo = 'pede' and qual = 'real'),
       'feitos_historico', (select json_build_object('total', count(*), 'desfeitos', count(*) filter (where desfeito),
           'sozinhos', count(*) filter (where auto), 'aprovados_por_pessoa', count(*) filter (where not auto),
           'por_agente', (select json_object_agg(agente, c) from (select agente, count(*) c from fe group by 1) y),
           'por_dia', (select json_agg(z order by dia) from (select left(q,10) dia, count(*) n, count(*) filter (where auto) sozinhos, count(*) filter (where not auto) aprovados from fe group by 1) z)) from fe),
       'recusadas', (select coalesce(sum((select count(*) from jsonb_object_keys(case when jsonb_typeof(o.estado_emylia->'agentes'->'recusadas')='object' then o.estado_emylia->'agentes'->'recusadas' else '{}' end))),0) from public.ops_obra o, m where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null)),
       'propostas_vistas', (select coalesce(sum((select count(*) from jsonb_object_keys(case when jsonb_typeof(o.estado_emylia->'agentes'->'vistos')='object' then o.estado_emylia->'agentes'->'vistos' else '{}' end))),0) from public.ops_obra o, m where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null)),
       'degraus_mudados_a_mao', (select coalesce(json_agg(x),'[]') from (select agente, degrau, count(*) obras from dg group by 1,2) x),
       'degraus_de_origem', json_build_object('plano',2,'equipa',2,'materiais',1,'cliente',1,'margem',1,'aprendizagem',0),
       'avisos_sino_agentes', (select json_build_object('n', count(*), 'por_ler', count(*) filter (where not coalesce(is_read,false))) from public.notifications, m where organization_id = m.o and type = 'agentes_decisoes')
      )
    )::jsonb,
    -- extra/sql/11
    '11', (
      with m as (select p_org o),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      k as (select c.chave, c.tipo, c.numero, c.titulo, c.texto, c.dados from public.olyvia_conhecimento c, m
            where c.organization_id = m.o and c.tipo in ('guia','resumo','negocio','obra','orcamento','custos')),
      kn as (select distinct on (id) * from (select coalesce(chave, tipo || ':' || coalesce(numero::text, titulo)) id, * from k) z order by id),
      temas(id, titulo, re) as (values ('tema:negocios','Negocios','neg[óo]cio|proposta|or[çc]amento|fases? d'), ('tema:obras','Obras','\mobras?\M|plano|gantt|est[úu]dio'),
            ('tema:agentes','Agentes','agente|degrau|autonomia|aprend'), ('tema:voz','Voz e chat','\mvoz\M|falar|chat|ovelha'), ('tema:portal','Portal do cliente','portal')),
      agentes(id, nome) as (values ('plano','Plano'),('equipa','Equipa'),('materiais','Materiais'),('cliente','Cliente'),('margem','Margem'),('aprendizagem','Aprendizagem')),
      neg as (select numero, case when titulo ~* '(teste|claude|demo|fsdfdas|ffffff|bhhbyhb)' then 'teste' when (exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = negocios.entity_id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = negocios.entity_id)) then 'interno' else 'real' end qual from public.negocios, m where organization_id = m.o),
      guia_t as (select g.id, t.id tema from kn g join temas t on g.titulo ~* t.re where g.tipo = 'guia'),
      guia_f as (select g.id, t.id tema from kn g join temas t on split_part(g.texto, '. ', 1) ~* t.re where g.tipo = 'guia' and g.id not in (select id from guia_t)),
      guia_e as (select id, tema from guia_t union all select id, tema from guia_f
                 union all select id, 'tema:obras' from kn where tipo = 'guia' and id not in (select id from guia_t) and id not in (select id from guia_f)),
      pr as (select kn.numero, a.id agente, bool_or(coalesce(p->>'modo','pede') = 'pede') pede
             from kn, jsonb_array_elements(case when jsonb_typeof(kn.dados->'propostas')='array' then kn.dados->'propostas' else '[]' end) p
             join agentes a on lower(p->>'agente') in (a.id, lower(a.nome)) where kn.tipo = 'obra' group by 1,2
             union all
             select kn.numero, a.id, false from kn, jsonb_array_elements(case when jsonb_typeof(kn.dados->'feitos')='array' then kn.dados->'feitos' else '[]' end) f
             join agentes a on lower(f->>'agente') in (a.id, lower(a.nome)) where kn.tipo = 'obra'),
      e0 as (
        select id de, 'tema:negocios' para, 'tema' tipo, false ativa from kn where tipo = 'negocio'
        union all select x.id, coalesce(n.id, case when x.tipo = 'obra' then 'tema:obras' else 'tema:negocios' end), case when n.id is null then 'tema' else 'negocio' end, false
          from kn x left join kn n on n.tipo = 'negocio' and n.numero = x.numero where x.tipo in ('orcamento','custos','obra')
        union all select o.id, c.id, 'negocio', false from kn c join kn o on o.tipo = 'orcamento' and o.numero = c.numero where c.tipo = 'custos'
        union all select id, 'tema:obras', 'tema', false from kn where tipo = 'obra'
        union all select id, 'tema:obras', 'tema', false from kn where tipo = 'resumo'
        union all select id, 'tema:agentes', 'tema', false from kn where tipo = 'resumo'
        union all select id, tema, 'tema', false from guia_e
        union all select 'agente:' || a.id, 'tema:agentes', 'tema', false from agentes a where exists (select 1 from kn where tipo in ('obra','resumo'))
        union all select r.id, o.id, 'resumo', false from kn r, kn o where r.tipo = 'resumo' and o.tipo = 'obra'
        union all select 'agente:' || pr.agente, o.id, 'agente', bool_or(pr.pede) from pr join kn o on o.tipo = 'obra' and o.numero = pr.numero group by pr.agente, o.id),
      tcom as (select distinct t from (select de t from e0 union select para from e0) z where t like 'tema:%'),
      e1 as (select * from e0 union all
             select a, b, 'tema', false from (values ('tema:portal','tema:negocios'),('tema:voz','tema:agentes'),('tema:obras','tema:agentes'),('tema:negocios','tema:obras')) v(a,b)
             where a in (select t from tcom) and b in (select t from tcom)),
      ed as (select least(de,para) de, greatest(de,para) para, min(tipo) tipo, bool_or(ativa) ativa from e1 where de <> para group by 1,2),
      nos as (
        select kn.id, kn.tipo, kn.numero, case when kn.tipo = 'guia' then kn.titulo when kn.tipo = 'resumo' then 'O dia das obras' else initcap(kn.tipo) || ' ' || kn.numero end rotulo,
               case when kn.tipo = 'obra' then coalesce((select count(*) from pr where pr.numero = kn.numero and pr.pede), 0) else 0 end decisoes_flag,
               (select qual from neg where neg.numero = kn.numero) qualidade
        from kn
        union all select t.id, 'tema', null, t.titulo, 0, null from temas t where t.id in (select t from tcom)
        union all select 'agente:' || a.id, 'agente', null, a.nome, 0, null from agentes a where exists (select 1 from kn where tipo in ('obra','resumo'))),
      nos_g as (select n.*, (select count(*) from ed where ed.de = n.id or ed.para = n.id) grau from nos n)
      select json_build_object(
       'gerado_em', now(),
       'regra', 'montarGrafo() em src/emylia/cerebro/grafoConhecimento.ts; decisoes_flag = n.o de agentes que pedem decisao nessa obra',
       'resumo', json_build_object('nos', (select count(*) from nos_g), 'arestas', (select count(*) from ed),
           'nos_por_tipo', (select json_object_agg(tipo, c) from (select tipo, count(*) c from nos_g group by 1) x),
           'arestas_por_tipo', (select json_object_agg(tipo, c) from (select tipo, count(*) c from ed group by 1) x),
           'arestas_ativas', (select count(*) from ed where ativa),
           'grau_medio', (select round(avg(grau),2) from nos_g), 'nos_isolados', (select count(*) from nos_g where grau = 0)),
       'nos', (select json_agg(json_build_object('id', id, 'tipo', tipo, 'numero', numero, 'rotulo', rotulo, 'grau', grau, 'qualidade', qualidade, 'agentes_a_pedir', decisoes_flag) order by tipo, numero) from nos_g),
       'arestas', (select json_agg(json_build_object('de', de, 'para', para, 'tipo', tipo, 'ativa', ativa)) from ed)
      )
    )::jsonb
  );
END;
$function$;

-- ==============================================================================
-- cg_versao: impressão digital leve do que o painel mostra, para a app perguntar de 20 em 20 s
-- e só reler tudo quando muda. Por tabela da organização: count(*) + sum(xmin) — o xmin de uma
-- linha muda em QUALQUER UPDATE (seja qual for a coluna), e as inserções e remoções mudam a
-- contagem/soma; não converte JSON nem ordena. Inclui as flags de cg_contexto (mudar de
-- permissões relê) e current_date (há números que dependem do dia). Não apanha mudanças em
-- tabelas globais (anew_users, anew_organizations, postal_codes). 123 tabelas, cada uma filtrada pela
-- organização (ou pela ligação). Medido na Mudelar: ~21 ms (+ ~34 ms de plano nas primeiras chamadas).
-- ==============================================================================
CREATE FUNCTION public.cg_versao(p_org uuid)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ctx jsonb;
BEGIN
  v_ctx := public.cg_contexto(p_org);
  RETURN (
    select md5(array_to_string(array[
      v_ctx::text,
      current_date::text,
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.activities x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.adenda_linhas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.adendas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ai_assistant_conversations x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_addresses x where x.id in (select ea.address_id from public.anew_entity_addresses ea join public.anew_entities e on e.id = ea.entity_id where e.organization_id = p_org union select q.site_address_id from public.quotes q where q.organization_id = p_org)),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entities x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entity_addresses x join public.anew_entities e on e.id = x.entity_id where e.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entity_emails x join public.anew_entities e on e.id = x.entity_id where e.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_leads x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_memberships x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo_eventos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.campaigns x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_equipamentos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_estrutura x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_margem_linha x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_parametros x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_servico_equipamentos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.cat_servico_microtarefas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.client_contracts x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.client_portal_documents x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.client_portal_users x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.contract_sends x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.deals x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.denuncias x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.direct_sale_sends x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.direct_sales x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.email_logs x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.entity_interactions x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.faturas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_assignments x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_compliance x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_drivers x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_expenses x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_incidents x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_maintenance_plans x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_odometer_readings x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.fleet_vehicles x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.form_submissions x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.forms x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_ausencias_tipos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_cargos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_cargos_oficios x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_cargos_periodos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.hr_contrato_avisos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.inventory_counts x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.item_supplier_price_history x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.lead_contact_results x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.lead_sources x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.levantamentos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_avisos_cliente x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_eventos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_historico x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_medidas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_mensagens x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_obra_fotos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_qualificacoes x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_respostas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_visita_fotos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_vista_cliente x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocio_workflow_config x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.negocios x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.notifications x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.olyvia_conhecimento x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_aviso x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_extra x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_fase x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_registo x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_tarefa x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_tarefa_atraso x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_obra_tarefa_rh x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ops_skill x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.organization_inventory_settings x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pagamentos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_acessos_sensiveis x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_ausencias_dias x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_ausencias_direitos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_ausencias_pedidos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_cargos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_contas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_convites_admissao x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_dados_alteracoes x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_documentos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_faltas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_horas_extra x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_oficios x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_papeis_negocio x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_picagens x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_retribuicoes x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_vinculos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_vinculos_alteracoes x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.products x where x.organization_id = p_org and x.id = any (array(select l.product_id from public.quote_lines l join public.quotes q on q.id = l.quote_id where q.organization_id = p_org union select case when c.value ->> 'source_id' ~ '^[0-9a-fA-F-]{36}$' then (c.value ->> 'source_id')::uuid end from public.quote_lines l join public.quotes q on q.id = l.quote_id cross join lateral jsonb_array_elements(case when jsonb_typeof(l.selected_attributes -> 'bundle_components') = 'array' then l.selected_attributes -> 'bundle_components' else '[]'::jsonb end) c where q.organization_id = p_org))),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.proposal_rejection_reasons x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.proposal_sends x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.proposals x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_order_item_cancellations x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_order_items x join public.purchase_orders p on p.id = x.purchase_order_id where p.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_order_receipts x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.purchase_orders x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quote_line_custos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quote_lines x join public.quotes q on q.id = x.quote_id where q.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quote_prestacoes x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.quotes x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.receiving_scans x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.recibos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_boards x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_items x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_resources x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.scheduled_emails x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.services x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.stock_movements x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.stocks x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_account_links x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_contract_events x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_contracts x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_delivery_notes x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_po_publications x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.supplier_price_change_requests x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.suppliers x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.visitas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.warehouses x where x.organization_id = p_org)
    ]::text[], '|'))
  );
END;
$$;

-- Direitos (CREATE OR REPLACE mantém-nos; repetidos por segurança)
REVOKE ALL ON FUNCTION public.cg_versao(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_versao(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.cg_ler_base(uuid) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.cg_ler_funil(uuid) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.cg_ler_operacao(uuid) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.cg_ler_agentes(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_base(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cg_ler_funil(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cg_ler_operacao(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cg_ler_agentes(uuid) TO authenticated;

-- ==============================================================================
-- Conferir
-- ==============================================================================
DO $conferir$
DECLARE
  v_f text;
BEGIN
  FOREACH v_f IN ARRAY ARRAY['public.cg_ler_base(uuid)', 'public.cg_ler_funil(uuid)', 'public.cg_ler_operacao(uuid)', 'public.cg_ler_agentes(uuid)', 'public.cg_versao(uuid)'] LOOP
    IF NOT has_function_privilege('authenticated', v_f, 'EXECUTE')
       OR has_function_privilege('anon', v_f, 'EXECUTE')
       OR has_function_privilege('service_role', v_f, 'EXECUTE') THEN
      RAISE EXCEPTION 'C1: direitos de execução errados em %.', v_f;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure(v_f) AND p.prosecdef AND p.provolatile = 's'
                     AND 'search_path=""' = ANY (p.proconfig)) THEN
      RAISE EXCEPTION 'C1: % não é STABLE SECURITY DEFINER com search_path vazio.', v_f;
    END IF;
  END LOOP;
  IF NOT (SELECT p.prosrc LIKE ALL (ARRAY['%l.cost_price%', '%comercial_id%', '%substituido%', '%qpa.id = f.quote_prestacao_id%', '%nv.deleted_at is null%']) FROM pg_proc p WHERE p.oid = to_regprocedure('public.cg_ler_base(uuid)')) THEN
    RAISE EXCEPTION 'C2: public.cg_ler_base não ficou com as regras novas.';
  END IF;
  IF NOT (SELECT p.prosrc LIKE ALL (ARRAY['%fn_neg_fase_minima%', '%qv.venda_direta%']) FROM pg_proc p WHERE p.oid = to_regprocedure('public.cg_ler_funil(uuid)')) THEN
    RAISE EXCEPTION 'C2: public.cg_ler_funil não ficou com as regras novas.';
  END IF;
  IF NOT (SELECT p.prosrc LIKE ALL (ARRAY['%estado_registo = ''activo''%', '%n.deleted_at is null, m%', '%nv.id = ops_obra.negocio_id%']) FROM pg_proc p WHERE p.oid = to_regprocedure('public.cg_ler_operacao(uuid)')) THEN
    RAISE EXCEPTION 'C2: public.cg_ler_operacao não ficou com as regras novas.';
  END IF;
  IF NOT (SELECT p.prosrc LIKE ALL (ARRAY['%nv.id = o.negocio_id%']) FROM pg_proc p WHERE p.oid = to_regprocedure('public.cg_ler_agentes(uuid)')) THEN
    RAISE EXCEPTION 'C2: public.cg_ler_agentes não ficou com as regras novas.';
  END IF;
END;
$conferir$;

COMMIT;
