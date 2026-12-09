-- ==============================================================================
-- 20270136400000 — Controlo de Gestão: correções do lote 1 (parte servidor)
-- ==============================================================================
-- Aprovado pelo utilizador (09/12/2026). Só funções do Controlo de Gestão (cg_*); lê os outros módulos, não lhes mexe.
-- Cada função parte da definição VIVA no ramo RH (pg_get_functiondef, 09/12), não de migrações antigas:
--   cg_ler_compras  md5 5da6c9b6bd56430d24abf9be273b14b1
--   cg_ler_funil    md5 637082c6a7f368521d31851a9ca78637
--   cg_ler_base     md5 7cc57989a23facdcca815967b85af01d
--   cg_servidor_ler md5 81165bbad3d19bf3eeed793e2b3239d7
--
--   A4. cg_ler_compras · «por_receber»: deixa de contar POs por aprovar (pending) e canceladas, como o ecrã
--       (maquete.js poCancelada/poPorAprovar). Mudelar: 4 POs / 2 064,95 € → 1 PO / 208,95 €.
--   A5. cg_ler_funil · só negócios não apagados, como sB/sC:
--       bloco 03: propostas, contratos (negócio do contrato, da proposta de venda direta ou da adenda), adendas e envios;
--       bloco 02: respostas da visita, fotos, medidas e agenda ligada a negócio apagado (a agenda sem negócio conta na mesma).
--       Mudelar: aceites 64 / 707 992,04 € → 56 / 676 500,51 € sem IVA; contratos 707 992,03 € → 676 500,50 €.
--   A7. cg_ler_base · sB: cada negócio leva `nc` = [{numero, valor, motivo, data}] das notas de crédito (negocio_respostas
--       'nc_lista', escrita só por neg_nc_registar); `valor` SEM IVA; [] se não houver.
--   A3b. cg_servidor_ler: retirado o set_config('statement_timeout', '60s', true), que dentro da própria instrução não tem efeito.
-- Também: os comentários de cg_ler_base com acentos estragados (ã → Ã£) ficam com os acentos certos.
-- SECURITY DEFINER, search_path = '' e cg_contexto ficam como estavam; CREATE OR REPLACE mantém os GRANTs
-- (cg_ler_*: authenticated; cg_servidor_ler: só service_role).
-- Reversão: repor as quatro definições vivas acima (md5).
-- ==============================================================================
SET lock_timeout = '5s';

-- ------------------------------------------------------------------ cg_ler_compras
CREATE OR REPLACE FUNCTION public.cg_ler_compras(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.cg_contexto(p_org);

  RETURN jsonb_build_object(
    -- extra/sql/06
    '06', (
      with m as (select p_org o),
      po as (select p.*, (select coalesce(sum(i.quantity),0) from public.purchase_order_items i where i.purchase_order_id = p.id) qtd,
                    (select coalesce(sum(i.received_quantity),0) from public.purchase_order_items i where i.purchase_order_id = p.id) qtd_rec,
                    (select coalesce(sum((i.quantity - coalesce(i.received_quantity,0)) * i.unit_price),0) from public.purchase_order_items i where i.purchase_order_id = p.id and i.quantity > coalesce(i.received_quantity,0)) valor_por_receber,
                    public.fn_supplier_contract_sla_days(p.supplier_id, p.order_date) sla
             from public.purchase_orders p, m where p.organization_id = m.o and p.deleted_at is null)
      select json_build_object(
       'gerado_em', now(),
       'pos_por_estado', (select json_agg(x) from (select status, source_type origem, count(*) n, round(sum(total_value),2) valor, round(sum(valor_por_receber),2) valor_por_receber from po group by 1,2 order by 1) x),
       'por_receber', (select json_build_object('pos', count(*), 'valor', round(sum(valor_por_receber),2),
           'atrasadas_vs_data_prevista', count(*) filter (where expected_delivery < current_date),
           'dias_atraso_medio', round(avg(current_date - expected_delivery) filter (where expected_delivery < current_date),1),
           'sem_data_prevista', count(*) filter (where expected_delivery is null))
           -- 20270136400000: como o ecrã (maquete.js poCancelada/poPorAprovar): canceladas e por aprovar (ainda não encomendadas) não são «por receber»
           from po where valor_por_receber > 0 and status not in ('received','cancelled','canceled','cancelada','cancelado','anulada','pending','por_aprovar')),
       'sla_contrato', (select json_build_object('recebidas', count(*), 'com_sla', count(sla), 'dentro', count(*) filter (where sla is not null and actual_delivery_date - order_date <= sla),
           'fora', count(*) filter (where sla is not null and actual_delivery_date - order_date > sla),
           'atraso_medio_fora', round(avg(actual_delivery_date - order_date - sla) filter (where sla is not null and actual_delivery_date - order_date > sla),1),
           'prazo_medio_dias', round(avg(actual_delivery_date - order_date),1))
           from po where status = 'received' and actual_delivery_date is not null),
       'portal_fornecedor', json_build_object(
           'publicacoes', (select json_agg(x) from (select status, count(*) n, count(viewed_at) vistas, count(confirmed_at) confirmadas, count(promised_date) com_data_prometida from public.supplier_po_publications, m where organization_id = m.o group by 1) x),
           'contas_ligadas', (select json_agg(x) from (select status, count(*) n from public.supplier_account_links, m where organization_id = m.o group by 1) x),
           'contratos', (select json_agg(x) from (select status, kind, count(*) n, round(avg(delivery_sla_days),1) sla_medio, round(avg(payment_terms_days),1) prazo_pag_medio from public.supplier_contracts, m where organization_id = m.o group by 1,2) x),
           'eventos_contrato', (select json_object_agg(event_type, c) from (select event_type, count(*) c from public.supplier_contract_events, m where organization_id = m.o group by 1) x)),
       'fornecedores', (select json_build_object('total', count(*), 'ativos', count(*) filter (where is_active), 'com_sla', count(delivery_sla_days), 'com_contrato', count(commercial_terms_contract_id),
           'com_pos', (select count(distinct supplier_id) from po)) from public.suppliers, m where organization_id = m.o and deleted_at is null),
       'top_fornecedores_valor', (select json_agg(x) from (select s.name fornecedor, count(*) pos, round(sum(po.total_value),2) valor from po join public.suppliers s on s.id = po.supplier_id group by 1 order by 3 desc nulls last limit 10) x),
       'guias_fornecedor', (select json_agg(x) from (select status, count(*) n from public.supplier_delivery_notes, m where organization_id = m.o group by 1) x),
       'rececoes', (select json_build_object('linhas', count(*), 'revertidas', count(reverted_at), 'para_stock', count(*) filter (where kind ilike '%stock%'), 'por_tipo', (select json_object_agg(coalesce(kind,'?'), c) from (select kind, count(*) c from public.purchase_order_receipts, m where organization_id = m.o group by 1) y), 'de', min(received_at)::date, 'ate', max(received_at)::date) from public.purchase_order_receipts, m where organization_id = m.o),
       'leituras_codigo', (select count(*) from public.receiving_scans, m where organization_id = m.o),
       'alteracoes_preco', (select json_build_object('n', count(*), 'subidas', count(*) filter (where new_price > old_price), 'descidas', count(*) filter (where new_price < old_price),
           'variacao_media_pct', round(avg((new_price - old_price) / nullif(old_price,0) * 100),1), 'de', min(changed_at)::date, 'ate', max(changed_at)::date) from public.item_supplier_price_history, m where organization_id = m.o),
       'datas_pos', (select json_build_object('de', min(order_date), 'ate', max(order_date)) from po)
      )
    )::jsonb
  );
END;
$function$
;

-- ------------------------------------------------------------------ cg_ler_funil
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
      -- 20270136400000: só negócios não apagados (como sB/sC); a agenda sem negócio conta na mesma
      with m as (select p_org o),
      nv as (select n.id from public.negocios n, m where n.organization_id = m.o and n.deleted_at is null),
      s as (select s.*, b.board_type from public.schedule_items s left join public.schedule_boards b on b.id = s.board_id, m where s.organization_id = m.o
              and (s.negocio_id is null or s.negocio_id in (select id from nv))),
      r as (select campo_chave k, valor v, negocio_id from public.negocio_respostas, m where organization_id = m.o and negocio_id in (select id from nv))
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
           'fotos_visita', (select count(*) from public.negocio_visita_fotos, m where organization_id = m.o and negocio_id in (select id from nv)),
           'negocios_com_medidas', (select count(*) from public.negocio_medidas, m where organization_id = m.o and negocio_id in (select id from nv)),
           'medidas_fechadas', (select count(*) from public.negocio_medidas, m where organization_id = m.o and fechada and negocio_id in (select id from nv))))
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
            from public.quotes q join public.negocios n on n.id = q.negocio_id and n.deleted_at is null, m where q.organization_id = m.o and q.deleted_at is null and q.fluxo_emylia),
      -- 20270136400000: só negócios não apagados (como sB/sC). O negócio de um contrato: o do contrato, o da proposta de venda
      -- direta (como o bloco 01 e sB) ou o da adenda.
      nv as (select n.id from public.negocios n, m where n.organization_id = m.o and n.deleted_at is null),
      cn as (select c.*, coalesce(c.negocio_id, qv.negocio_id, ad.negocio_id) neg_id from public.client_contracts c cross join m
              left join public.quotes qv on c.negocio_id is null and qv.id = c.quote_id and qv.fluxo_emylia and qv.venda_direta and qv.adenda_id is null and qv.deleted_at is null
              left join public.adendas ad on ad.id = c.adenda_id
             where c.organization_id = m.o and c.deleted_at is null),
      ct as (select * from cn where neg_id in (select id from nv))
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
       'adendas', (select json_agg(x) from (select estado, count(*) n, round(sum(total),2) total_s_iva, round(sum(total_com_iva),2) total_c_iva, round(avg(dias_a_mais),1) dias_a_mais_medio from public.adendas, m where organization_id = m.o and negocio_id in (select id from nv) group by 1) x),
       'envios_proposta', (select json_agg(x) from (select ps.channel canal, ps.status, count(*) n, count(ps.first_opened_at) abertas, coalesce(sum(ps.open_count),0) aberturas
           from public.proposal_sends ps, m where ps.organization_id = m.o
            and not exists (select 1 from public.proposals p join public.negocios n on n.id = p.negocio_id where p.id = ps.proposal_id and n.deleted_at is not null) group by 1,2) x),
       'envios_contrato', (select json_agg(x) from (select cs.channel canal, cs.status, count(*) n, count(cs.first_opened_at) abertas
           from public.contract_sends cs, m where cs.organization_id = m.o
            and not exists (select 1 from cn join public.negocios n on n.id = cn.neg_id where cn.id = cs.contract_id and n.deleted_at is not null) group by 1,2) x),
       'contratos', (select json_agg(x) from (select status, (adenda_id is not null) adenda, coalesce(signature_method,'(vazio)') metodo, count(*) n, count(signature_date) assinados, count(ec_emitida_em) ec_emitidas,
           round(sum(total_value_sem_iva),2) valor_s_iva from ct group by 1,2,3) x),
       'datas', (select json_build_object('de', min(created_at), 'ate', max(created_at)) from q)
      )
    )::jsonb
  );
END;
$function$
;

-- ------------------------------------------------------------------ cg_ler_base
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
      -- 20270134100000: horas_mes = horas produtivas dos técnicos do RH, ao vivo (cat_horas_mes); o detalhe e o pessoal de escritório à parte
      'parametros',(select (to_jsonb(p)-'organization_id'-'atualizado_por') || jsonb_build_object('horas_mes', public.cat_horas_mes(o.id)) from public.cat_parametros p, o where p.organization_id=o.id),
      'horas_produtivas',(select public.cat_horas_produtivas(o.id) from o),
      'pessoal_escritorio',(select public.cat_custo_pessoal_escritorio(o.id) from o),
      'margem_linha',(select jsonb_agg(jsonb_build_object('linha',linha,'margem_minima',margem_minima)) from public.cat_margem_linha m, o where m.organization_id=o.id),
      -- 20270133500000: os custos fixos calculados dos módulos (cat_estrutura_dos_modulos), com a origem de cada linha
      'estrutura',(select jsonb_agg(jsonb_build_object('id',e.id,'nome',e.nome,'categoria',e.categoria,'mensal',e.mensal,'ativo',e.ativo,'origem',e.origem) order by e.ordem, e.nome) from o cross join lateral public.cat_estrutura_dos_modulos(o.id) e),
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
      'estrutura',(select json_agg(json_build_object('nome',e.nome,'cat',e.categoria,'mensal',e.mensal,'ativo',e.ativo,'origem',e.origem) order by e.ordem, e.nome) from org cross join lateral public.cat_estrutura_dos_modulos(org.id) e),
      'param',(select (to_jsonb(cp) - 'organization_id' - 'atualizado_por') || jsonb_build_object('horas_mes', public.cat_horas_mes(org.id)) from org, public.cat_parametros cp where cp.organization_id=org.id)
      )
    )::jsonb
  );
END;
$function$
;

-- ------------------------------------------------------------------ cg_servidor_ler
CREATE OR REPLACE FUNCTION public.cg_servidor_ler(p_fn text, p_org uuid, p_user uuid, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v jsonb;
BEGIN
  IF p_fn IS NULL OR p_fn NOT IN ('cg_ler_base', 'cg_ler_oficios', 'cg_ler_saude', 'cg_ler_fontes', 'cg_ler_funil', 'cg_ler_operacao',
                                  'cg_ler_compras', 'cg_ler_agentes', 'cg_ler_equipamentos_obras', 'cg_an_acoes_listar', 'cg_an_memoria_ler') THEN
    RAISE EXCEPTION 'Função não permitida.' USING ERRCODE = '22023';
  END IF;
  IF p_org IS NULL OR p_user IS NULL THEN
    RAISE EXCEPTION 'Faltam a organização ou a pessoa.' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  -- 20270136400000: retirado o set_config('statement_timeout', '60s', true) que estava aqui. Dentro da própria instrução não
  -- tem efeito (o limite da instrução já está armado quando a função corre). Cada leitura fica com o limite da ligação do
  -- PostgREST (authenticator, 8 s; service_role não tem limite próprio). A análise do dia tem de caber em 8 s por leitura
  -- (hoje cabe: cg_ler_base é a mais lenta, ~2 s na Mudelar).
  IF p_fn = 'cg_ler_base' THEN
    v := public.cg_ler_base(p_org, coalesce((p_args ->> 'sem_oficios')::boolean, false));
  ELSIF p_fn = 'cg_an_memoria_ler' THEN
    v := public.cg_an_memoria_ler(p_org, p_args ->> 'chave');
  ELSE
    EXECUTE format('SELECT to_jsonb(public.%I($1))', p_fn) INTO v USING p_org;
  END IF;
  RETURN v;
END;
$function$
;

