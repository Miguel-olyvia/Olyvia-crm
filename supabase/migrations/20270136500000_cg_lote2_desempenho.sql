-- ==============================================================================
-- 20270136500000 — Controlo de Gestão: lote 2, desempenho (parte servidor)
-- ==============================================================================
-- Aprovado pelo utilizador (09/12/2026). Só funções do Controlo de Gestão (cg_*); lê os outros módulos, não lhes mexe.
-- Cada função parte da definição VIVA no ramo RH (pg_get_functiondef, 09/12, depois do lote 1 20270136400000):
--   cg_ler_funil    md5 3dd75f26365a986743982b3d2741d076
--   cg_ler_operacao md5 5feb1b8b5891b631b9945ccb833bfc17
--   cg_ler_base     md5 92f25016a38afcc1a74d28f4265968bc
--   cg_versao       md5 2f1ef4c3d67755c5f37c386bf05b54ba
--
--   B1. cg_ler_funil (bloco 01) e cg_ler_operacao (bloco 08): as respostas do negócio (negocio_respostas) deixam de ser lidas
--       com subconsultas por negócio sobre um CTE materializado (custo quadrático). Bloco 01: um pivot (uma linha por negócio)
--       e um join; bloco 08: a garantia por obra lida pela chave primária. Mesmos números. Se a mesma chave existir em mais de
--       uma divisão (hoje só existe a divisão ''), conta a divisão '' (a que a app lê) em vez de dar erro «more than one row».
--       Mudelar (96 negócios): cg_ler_funil ~630 ms → ~95 ms; com 10× os negócios (ensaio sintético): 47,7 s → 0,97 s.
--   B2a. cg_ler_base: cat_horas_mes, cat_horas_produtivas e cat_estrutura_dos_modulos calculadas uma só vez cada (antes
--       cat_horas_mes 2×, cat_estrutura_dos_modulos 2×). Mesmo resultado (md5 igual). cg_ler_base(org, true) ~1,43 s → ~1,15 s.
--   B3. cg_versao: em activities, ai_assistant_conversations, email_logs, entity_interactions e notifications a impressão leva
--       só o que as cg_ler_* leem delas (contagens, estados, datas), não o xmin de qualquer alteração; as restantes tabelas
--       ficam como estavam (todas são lidas por alguma cg_ler_*). O dia: ficam current_date (UTC, usado pelas cg_ler_*) e
--       ativos_hoje() (Lisboa), que já lá estava.
--   (B4, cg_ler_fontes sem a contagem do entity_audit_log, ficou de fora: o ecrã mostraria «null registos».)
--
--   PASSO 2 (no fim, bloco à parte) — B2b. cg_ler_base · sC[].emylia deixa de trazer 'tarefas' (cópia de
--       estado_emylia.plano.tasks, que já vai em gantt[].plano.tasks). SÓ DEPOIS do frontend que reconstrói a lista a partir do
--       gantt (montarDados.ts, tarefasDoGantt) estar no ar, e com a edge function controlo-gestao-diaria redistribuída com ele.
--
-- SECURITY DEFINER, search_path = '' e cg_contexto ficam como estavam; CREATE OR REPLACE mantém os GRANTs
-- (EXECUTE: postgres e authenticated).
-- Reversão: repor as quatro definições vivas acima (md5).
-- ==============================================================================
SET lock_timeout = '5s';

-- ------------------------------------------------------------------ B1 · cg_ler_funil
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
      -- 20270136500000 (B1): as respostas lidas por negócio num só pivot (uma linha por negócio) e um join, em vez de 4 subconsultas
      -- por negócio sobre o CTE inteiro (custo quadrático). Mesma regra: as respostas da organização, de qualquer divisão, e para a
      -- data da visita só valores aaaa-mm-dd. Se a mesma chave existir em mais de uma divisão (hoje não existe: só a divisão ''),
      -- conta a divisão '' e, sem ela, a primeira por ordem; antes dava erro «more than one row returned by a subquery».
      rv as (select distinct on (x.negocio_id, x.campo_chave) x.negocio_id, x.campo_chave k, x.valor v
               from public.negocio_respostas x, m
              where x.organization_id = m.o
                and (x.campo_chave in ('origem', 'resultado', 'v1_estado') or (x.campo_chave = 'v1_data' and x.valor ~ '^\d{4}-\d{2}-\d{2}$'))
              order by x.negocio_id, x.campo_chave, (x.divisao <> ''), x.divisao),
      r as (select negocio_id,
                   max(v) filter (where k = 'origem') origem, max(v) filter (where k = 'resultado') resultado,
                   max(v) filter (where k = 'v1_estado') v1_estado, max(v) filter (where k = 'v1_data') v1_data
              from rv group by negocio_id),
      qt as (select negocio_id, min(enviado_em) env, min(accepted_at) acc from public.quotes, m
             where organization_id = m.o and deleted_at is null and fluxo_emylia and adenda_id is null group by 1),
      cc as (select coalesce(c.negocio_id, qv.negocio_id) negocio_id, min(c.signature_date) sig, min(c.ec_emitida_em) ec
       from public.client_contracts c cross join m
       left join public.quotes qv on c.negocio_id is null and qv.id = c.quote_id and qv.fluxo_emylia and qv.venda_direta and qv.adenda_id is null and qv.deleted_at is null
       where c.organization_id = m.o and c.deleted_at is null and c.adenda_id is null and coalesce(c.negocio_id, qv.negocio_id) is not null group by 1),
      b as (
       select n.id, n.numero, n.q, n.estado, case when n.anulado_em is null then greatest(coalesce(n.fase, 0), public.fn_neg_fase_minima(n.id)) else coalesce(n.fase, 0) end fase, n.created_at, coalesce(n.pedido_em, n.created_at) pedido,
        case r.origem when 'Email' then 'Correio eletronico' when 'Telefone' then 'Chamada' else r.origem end origem,
        r.resultado, r.v1_estado visita_estado, nullif(r.v1_data, '')::date visita_data,
        qt.env, qt.acc, cc.sig, cc.ec, n.ganho_em, n.perdido_em, n.motivo_perda, n.fase_perda
       from n left join qt on qt.negocio_id = n.id left join cc on cc.negocio_id = n.id left join r on r.negocio_id = n.id)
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

-- ------------------------------------------------------------------ B1 · cg_ler_operacao (bloco 08)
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
      r as (select r.campo_chave k, r.valor v, r.negocio_id from public.negocio_respostas r, m where r.organization_id = m.o),
      -- 20270136500000 (B1): a garantia de cada obra num pivot (uma linha por negócio), lido pela chave primária de negocio_respostas
      -- (negocio_id, campo_chave, divisao), em vez de varrer o CTE r inteiro por obra (custo quadrático). Se a garantia existir em mais
      -- de uma divisão (hoje não existe), conta a divisão '' e, sem ela, a primeira por ordem; antes dava erro «more than one row».
      rg as (select distinct on (x.negocio_id) x.negocio_id, x.valor v
               from public.negocio_respostas x, m
              where x.organization_id = m.o and x.campo_chave = 'garantia'
              order by x.negocio_id, (x.divisao <> ''), x.divisao)
      select json_build_object(
       'gerado_em', now(),
       'obras_por_estado', (select json_agg(x) from (select estado, qual, count(*) n from ob group by 1,2 order by 1,2) x),
       'autos_rececao', (select json_agg(x) from (select codigo, qual, estado_emylia->'auto'->>'estado' estado, estado_emylia->'auto'->>'assinado' assinado_em,
           (select rg.v from rg where rg.negocio_id = ob.negocio_id) garantia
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
$function$
;

-- ------------------------------------------------------------------ B2a · cg_ler_base (sem B2b)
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
  v_horas_mes := public.cat_horas_mes(p_org);
  v_horas_prod := public.cat_horas_produtivas(p_org);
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
      -- 20270136500000 (B2a): a mesma lista de sA.estrutura (v_estrutura, já pela ordem ordem, nome), com os nomes de campo de q3
      'estrutura',(select jsonb_agg(jsonb_build_object('nome',x->'nome','cat',x->'categoria','mensal',x->'mensal','ativo',x->'ativo','origem',x->'origem') order by k) from jsonb_array_elements(v_estrutura) with ordinality z(x,k)),
      'param',(select (to_jsonb(cp) - 'organization_id' - 'atualizado_por') || jsonb_build_object('horas_mes', v_horas_mes) from org, public.cat_parametros cp where cp.organization_id=org.id)
      )
    )::jsonb
  );
END;
$function$
;

-- ------------------------------------------------------------------ B3 · cg_versao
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
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.adenda_linhas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.adendas x where x.organization_id = p_org),
      -- ai_assistant_conversations: só se conta (cg_ler_operacao 09 «assistente_ia_conversas»); cada mensagem mexia no updated_at
      (select count(*)::text from public.ai_assistant_conversations x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_addresses x where x.id in (select ea.address_id from public.anew_entity_addresses ea join public.anew_entities e on e.id = ea.entity_id where e.organization_id = p_org union select q.site_address_id from public.quotes q where q.organization_id = p_org)),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entities x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entity_addresses x join public.anew_entities e on e.id = x.entity_id where e.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_entity_emails x join public.anew_entities e on e.id = x.entity_id where e.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_leads x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.anew_memberships x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo_eventos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.ativo_subtipo x where x.organization_id = p_org),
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
      -- email_logs: por estado, número e primeira/última data (cg_ler_operacao 09 «correio_enviado»; cg_ler_fontes: n e max(created_at))
      (select coalesce(string_agg(concat_ws(':', y.status, y.n, y.de, y.ate), ',' order by y.status nulls first), '0')
         from (select x.status, count(*) n, extract(epoch from min(x.created_at)) de, extract(epoch from max(x.created_at)) ate from public.email_logs x where x.organization_id = p_org group by 1) y),
      -- entity_interactions: número e última alteração (cg_ler_operacao 12; cg_ler_fontes: n e greatest(max(updated_at), max(created_at)))
      (select concat_ws(',', count(*), extract(epoch from max(x.updated_at)), extract(epoch from max(x.created_at))) from public.entity_interactions x where x.organization_id = p_org),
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
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.linha_comunicacao x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.levantamentos x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.licenca x where x.organization_id = p_org),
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
      -- notifications: só as colunas lidas (cg_ler_operacao 09: lida/dispensada/resolvida, tipo, entidade, prioridade, data;
      -- cg_ler_agentes: tipo e lida; cg_ler_fontes: n e max(created_at)). Mudar o texto, a ligação ou os dados não relê o painel.
      (select concat_ws(',', count(*), sum(hashtextextended(row(x.id, x.is_read, x.is_dismissed, x.is_resolved, x.type, x.entity_type, x.priority, extract(epoch from x.created_at))::text, 0)))
         from public.notifications x where x.organization_id = p_org),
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
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.pessoas_vinculos_horas x where x.organization_id = p_org),
      (select concat_ws(',', count(*), sum(x.xmin::text::bigint)) from public.schedule_holidays x where x.organization_id = p_org or x.organization_id is null),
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
$function$
;

-- ##############################################################################
-- ##############################################################################
-- ##  PASSO 2 — B2b · cg_ler_base sem sC[].emylia.tarefas
-- ##
-- ##  NÃO APLICAR antes de:
-- ##    1. o frontend do Controlo de Gestão com tarefasDoGantt (montarDados.ts) estar no ar neste ramo;
-- ##    2. a edge function controlo-gestao-diaria (importa montarDados.ts) ter sido redistribuída com esse código.
-- ##  O ecrã antigo e a diária antiga leem sC[].emylia.tarefas: sem este passo continuam a funcionar.
-- ##  É a definição do PASSO 1 (B2a) menos a lista 'tarefas' de sC[].emylia. Reversão: voltar a aplicar o PASSO 1 de cg_ler_base.
-- ##############################################################################
-- ##############################################################################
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
  v_horas_mes := public.cat_horas_mes(p_org);
  v_horas_prod := public.cat_horas_produtivas(p_org);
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
