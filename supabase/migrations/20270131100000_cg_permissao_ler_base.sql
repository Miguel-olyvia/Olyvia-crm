-- ==============================================================================
-- 20270131100000_cg_permissao_ler_base.sql
--
-- CONTROLO DE GESTÃO (painel do CEO), fase 1: permissão + guarda + leitura base.
-- Plano: vault/gestao-geral/v2/PLANO-APP-FASE1.md (2.0, 2.1, 2.7).
--
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...).
-- Antes do push: confirmar supabase/.temp/project-ref = uetjghdkwbywbftedtth e correr
-- `supabase migration list --linked` (só as cg_* podem estar pendentes).
--
-- O QUE FAZ
--  1. Permissão NOVA controlo_gestao.view (categoria management_control), concedida UMA vez
--     aos papéis GLOBAIS super_admin e system_admin (bloco $conceder$, como nos ativos).
--     Idempotente (ON CONFLICT DO NOTHING). O papel do CEO de cada organização recebe-a
--     depois pelo editor de papéis.
--  2. public.cg_contexto(p_org) -> jsonb: guarda interna, sem EXECUTE para ninguém.
--     Exige auth.uid(); has_anew_permission_in_org_or_ancestor(uid, X, p_org) para
--     X = controlo_gestao.view e pessoas.view (a org ou uma acima; o system_admin verdadeiro
--     passa sempre); fn_neg_ambito_tudo(p_org,'pessoas.view') e fn_quote_custos_pode(p_org)
--     (ambas aceitam o system_admin sem associação na org: is_system_admin); senão 42501
--     «Só para administradores». Devolve {ret, oficios_ch}; estas duas flags continuam a
--     exigir a permissão NA organização (has_anew_permission_in_org, associação directa).
--  3. public.cg_ler_base(p_org) -> jsonb {versao:1, gerado_em, org, sA, sB, sC, gantt, q3}:
--     o MESMO JSON que os SQL da maquete (vault/gestao-geral/v2/dados-27: sql/sA.sql,
--     sql/sB.sql, sql/sC.sql, gantt/g2.sql, comerciais/sql/q3.sql), com p_org no lugar do id
--     fixo da Mudelar e todos os nomes qualificados com public. Filtros, arredondamentos,
--     ordenações e nomes de chaves iguais. NÃO porta o q4.sql (outras organizações).
--
-- DIFERENÇAS INTENCIONAIS FACE AO SQL ORIGINAL
--  a) €/h por pessoa (sai do salário) só com ret = hr.pessoas.retribuicao.view na org;
--     sem ela a chave fica com null:
--       sA.pessoas[].custo_hora, sA.pessoas[].custo_hora_origem, sA.cargos[].custo_hora,
--       sC[].fases[].tarefas[].pessoas[].custo_hora,
--       sC[].emylia.tarefas[].ch, sC[].emylia.tarefas[].envios[].ch,
--       gantt[].plano.tasks[].ex.ch, gantt[].plano.tasks[].ex.env[].ch
--       (no gantt o SQL original já passa por json_strip_nulls: null = chave ausente, como
--        acontece hoje quando o dado não existe).
--  b) sA.oficios[].custo_hora só com oficios_ch (services.view) E (n >= 3 OU ret); senão null.
--  c) sB[] ganha a chave cliente_colaborador (boolean): o email da entidade cliente
--     (anew_entities.email ou anew_entity_emails.email; trim + minúsculas) é o email de uma
--     conta anew_users não apagada com associação ATIVA e NÃO-cliente (role_is_client) na
--     organização. O email nunca sai.
--  d) q3: «param» sem organization_id nem atualizado_por; «users[]» sem «auth» (uuid de
--     autenticação). O frontend não os usa.
--  Nada mais muda: sem salários/retribuição base, NIF, IBAN, emails nem telefones (os SQL de
--  origem já não os liam).
--
-- SEGURANÇA
--  SECURITY DEFINER com search_path vazio (lê vários módulos e calcula no servidor o que não
--  pode sair). cg_ler_base: EXECUTE só para authenticated; cg_contexto: ninguém.
--  Sem tabelas nem colunas novas; nenhuma função existente é alterada.
--
-- DESEMPENHO (medido no ramo RH a 30/11/2026, EXPLAIN ANALYZE dos SQL de origem, Mudelar):
--  sA ~1,6-1,9 s, sB ~0,14 s, sC ~0,2 s, g2 ~0,09 s, q3 ~0,02 s -> ~2,1 s no total
--  (statement_timeout do authenticated = 8 s).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---- Guardas (estado limpo e dependências) --------------------------------------
DO $g$
DECLARE
  v_x text;
  v_n integer;
BEGIN
  -- G1 Nenhuma das funções desta migração existe (CREATE FUNCTION sem OR REPLACE; nunca substituir).
  SELECT count(*) INTO v_n
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname::text = 'public' AND p.proname::text IN ('cg_contexto', 'cg_ler_base');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'G1: já existem % função(ões) com nomes desta migração. Investigar.', v_n;
  END IF;
  -- G2 Tabelas lidas.
  FOREACH v_x IN ARRAY ARRAY[
    'adenda_linhas', 'adendas', 'anew_entities', 'anew_entity_emails', 'anew_memberships',
    'anew_organizations', 'anew_permissions', 'anew_role_permissions', 'anew_roles', 'anew_users',
    'ativo', 'cat_equipamentos', 'cat_estrutura', 'cat_margem_linha', 'cat_parametros',
    'cat_servico_equipamentos', 'cat_servico_microtarefas', 'client_contracts', 'faturas',
    'fleet_vehicles', 'hr_cargos', 'hr_cargos_oficios', 'negocios', 'ops_obra', 'ops_obra_extra',
    'ops_obra_fase', 'ops_obra_tarefa', 'ops_obra_tarefa_atraso', 'ops_obra_tarefa_rh', 'ops_skill',
    'pagamentos', 'pessoas', 'pessoas_contas', 'pessoas_papeis_negocio', 'pessoas_vinculos',
    'proposals', 'purchase_order_items', 'purchase_orders', 'quote_line_custos', 'quote_lines',
    'quote_prestacoes', 'quotes', 'recibos', 'services', 'stock_movements', 'stocks', 'suppliers',
    'warehouses'] LOOP
    IF to_regclass('public.' || v_x) IS NULL THEN
      RAISE EXCEPTION 'G2: falta a tabela public.%.', v_x;
    END IF;
  END LOOP;
  -- G3 Funções chamadas (assinatura exacta) e forma das que devolvem TABLE.
  FOREACH v_x IN ARRAY ARRAY[
      'auth.uid()',
      'public.has_anew_permission_in_org(uuid, text, uuid)',
      'public.has_anew_permission_in_org_or_ancestor(uuid, text, uuid)',
      'public.fn_neg_ambito_tudo(uuid, text)',
      'public.fn_quote_custos_pode(uuid)',
      'public.fn_cat_custo_hora_oficio_det(uuid, uuid)',
      'public.fn_rh_custo_hora_cargo_em(uuid, uuid, date, numeric)',
      'public.fn_rh_pessoa_cargo_vigente(uuid, date)',
      'public.fn_rh_pessoa_tecnica(uuid, uuid)',
      'public.fn_rh_oficios_efetivos(uuid, uuid)',
      'public.fn_rh_custo_hora_pessoa_em_det(uuid, uuid, date)',
      'public.fn_rh_custo_hora_pessoa(uuid, uuid)',
      'public.fn_neg_e_comercial(uuid, uuid)'] LOOP
    IF to_regprocedure(v_x) IS NULL THEN
      RAISE EXCEPTION 'G3: falta a função %.', v_x;
    END IF;
  END LOOP;
  IF pg_get_function_result(to_regprocedure('public.fn_cat_custo_hora_oficio_det(uuid, uuid)')) IS DISTINCT FROM 'TABLE(custo_hora numeric, fonte text, n integer, nomes text[], cargos text[])' THEN
    RAISE EXCEPTION 'G3: public.fn_cat_custo_hora_oficio_det(uuid, uuid) mudou de forma (esperado TABLE(custo_hora numeric, fonte text, n integer, nomes text[], cargos text[])). Rever os blocos que a leem.';
  END IF;
  IF pg_get_function_result(to_regprocedure('public.fn_rh_custo_hora_pessoa_em_det(uuid, uuid, date)')) IS DISTINCT FROM 'TABLE(custo_hora numeric, origem text)' THEN
    RAISE EXCEPTION 'G3: public.fn_rh_custo_hora_pessoa_em_det(uuid, uuid, date) mudou de forma (esperado TABLE(custo_hora numeric, origem text)). Rever os blocos que a leem.';
  END IF;
  IF pg_get_function_result(to_regprocedure('public.fn_rh_oficios_efetivos(uuid, uuid)')) IS DISTINCT FROM 'TABLE(skill_id uuid, origem text)' THEN
    RAISE EXCEPTION 'G3: public.fn_rh_oficios_efetivos(uuid, uuid) mudou de forma (esperado TABLE(skill_id uuid, origem text)). Rever os blocos que a leem.';
  END IF;
END;
$g$;

-- ==============================================================================
-- 1. Permissão nova (só os papéis GLOBAIS super_admin e system_admin)
-- ==============================================================================
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('controlo_gestao.view', 'Controlo de Gestão: ver o painel',
   'Ver o painel do CEO. Cada número só aparece se a pessoa também puder ver o módulo de onde vem; os custos e as margens só com «Ver custos».',
   'management_control', NULL, 790, false, 'organization', false)
ON CONFLICT (code) DO NOTHING;

DO $conceder$
DECLARE
  v_papel      text;
  v_role       uuid;
  v_n          integer;
  v_prev_claim text;
BEGIN
  FOREACH v_papel IN ARRAY ARRAY['super_admin', 'system_admin'] LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'CONCEDER: % papéis % globais de sistema (esperado 1).', v_n, v_papel;
    END IF;
    SELECT r.id INTO v_role FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;

    -- protect_system_role_permissions só deixa escrever em papéis de sistema com a claim de
    -- service_role: LOCAL e reposta logo a seguir (padrão de 20270105500000 / 20270126900000).
    -- Nenhum trigger é desligado.
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_role, c.code, NULL::uuid
      FROM unnest(ARRAY['controlo_gestao.view']) AS c(code)
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;
END;
$conceder$;

-- ==============================================================================
-- 2. Guarda interna (sem EXECUTE para ninguém; corre dentro das RPCs cg_*)
-- ==============================================================================
-- Exige sessão; controlo_gestao.view e pessoas.view na organização OU numa acima dela
-- (has_anew_permission_in_org_or_ancestor: o system_admin verdadeiro passa sempre); âmbito
-- total dos negócios (fn_neg_ambito_tudo) e ver custos (fn_quote_custos_pode). Devolve as flags
-- (também na organização ou numa acima, como a entrada):
--   ret        = hr.pessoas.retribuicao.view na organização (€/h por pessoa e por cargo)
--   oficios_ch = services.view na organização (€/h por ofício, com 3+ pessoas ou com ret)
CREATE FUNCTION public.cg_contexto(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR p_org IS NULL
     OR NOT coalesce(public.has_anew_permission_in_org_or_ancestor(v_uid, 'controlo_gestao.view', p_org), false)
     OR NOT coalesce(public.has_anew_permission_in_org_or_ancestor(v_uid, 'pessoas.view', p_org), false)
     OR NOT coalesce(public.fn_neg_ambito_tudo(p_org, 'pessoas.view'), false)
     OR NOT coalesce(public.fn_quote_custos_pode(p_org), false) THEN
    RAISE EXCEPTION 'Só para administradores'
      USING ERRCODE = '42501',
            DETAIL = 'O Controlo de Gestão exige a permissão do painel e de ver pessoas nesta organização (ou numa acima), o âmbito de todos os negócios e ver custos.';
  END IF;
  RETURN jsonb_build_object(
    'ret',        public.has_anew_permission_in_org_or_ancestor(v_uid, 'hr.pessoas.retribuicao.view', p_org),
    'oficios_ch', public.has_anew_permission_in_org_or_ancestor(v_uid, 'services.view', p_org));
END;
$$;

-- ==============================================================================
-- 3. cg_ler_base: os mesmos JSON que sA.sql, sB.sql, sC.sql, gantt/g2.sql e
--    comerciais/sql/q3.sql (vault/gestao-geral/v2/dados-27), com p_org no lugar do id fixo.
--    Diferenças intencionais: ver o cabeçalho.
-- ==============================================================================
CREATE FUNCTION public.cg_ler_base(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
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
        select l.quote_id, l.tipo_emylia tipo, l.categoria, coalesce(l.quantidade_exata,l.qt,0) q, coalesce(l.preco_un_exato,0) pu, coalesce(l.custo_un_exato,0) cu, l.iva_percent, l.visible_to_client vis,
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
       'criado',n.created_at,'ganho_em',n.ganho_em,'perdido_em',n.perdido_em,'motivo_perda',n.motivo_perda,'anulado_em',n.anulado_em,'comercial',(select coalesce(to_jsonb(u)->>'full_name',to_jsonb(u)->>'name',to_jsonb(u)->>'display_name') from public.anew_users u where u.id=n.assigned_to),
       'orcamentos',(select jsonb_agg(jsonb_build_object('id',q.id,'numero',q.quote_number,'versao',q.versao,'estado',q.estado,'adenda',q.adenda_id is not null,'enviado',q.enviado_em,'aceite',q.accepted_at,'aprovacao',q.aprovacao,'justificacao_margem',q.justificacao_margem,
            'desconto_fracao',q.desconto_fracao,'desconto_pct',q.desconto_global_percent,'preco_final',q.preco_final,'total_com_iva',q.total_com_iva,'inicio_obra',q.inicio_obra,
            'calc',to_jsonb(qs)-'quote_id','categorias',qc.cats,
            'parcelas',(select jsonb_agg(jsonb_build_object('rotulo',p.rotulo,'pct',p.pct,'marco',p.marco,'fase',p.fase) order by p.ordem) from public.quote_prestacoes p where p.quote_id=q.id)) order by q.adenda_id nulls first, q.versao)
          from public.quotes q left join qs on qs.quote_id=q.id left join qcat qc on qc.quote_id=q.id where q.negocio_id=n.id and q.deleted_at is null),
       'propostas',(select jsonb_agg(jsonb_build_object('numero',p.proposal_number,'estado',p.status,'valor',p.value,'valor_sem_iva',p.value_sem_iva,'enviada',p.sent_at,'aceite',p.accepted_at)) from public.proposals p where p.negocio_id=n.id and p.deleted_at is null),
       'contratos',(select jsonb_agg(jsonb_build_object('id',c.id,'numero',c.contract_number,'ec',c.order_number,'estado',c.status,'total',c.total_value,'total_sem_iva',c.total_value_sem_iva,'assinado',c.signature_date,'ec_emitida_em',c.ec_emitida_em,'adenda',c.adenda_id is not null,
            'pos',po.l,'stock_saidas',sm.j) order by c.contract_number) from public.client_contracts c left join po on po.source_id=c.id left join sm on sm.sale_source_id=c.id where c.negocio_id=n.id and c.deleted_at is null),
       'adendas',(select jsonb_agg(jsonb_build_object('numero',a.numero,'estado',a.estado,'total',a.total,'total_com_iva',a.total_com_iva,'assinada',a.assinada_em,'dias_a_mais',a.dias_a_mais,
            'custo_linhas',(select round(sum(coalesce(al.custo_un,0)*coalesce(al.quantidade,0)),2) from public.adenda_linhas al where al.adenda_id=a.id),
            'horas',(select round(sum(coalesce(al.horas_un,0)*coalesce(al.quantidade,0)),2) from public.adenda_linhas al where al.adenda_id=a.id))) from public.adendas a where a.negocio_id=n.id),
       'faturas',(select jsonb_agg(jsonb_build_object('numero',f.numero,'emitida',f.emitida_em,'vencimento',f.vencimento,'estado',f.estado,'base_mao_obra',f.base_mao_obra,'base_materiais',f.base_materiais,'iva',f.iva,'total',f.total,'adenda',f.adenda_id is not null,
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
      ) order by ob.codigo) from public.ops_obra ob cross join o where ob.organization_id=o.id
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
           'linhas',(select json_agg(json_build_object('t',l.tipo_emylia,'chave',s.chave,'d',coalesce(l.descricao_snapshot,l.item_description),'q',coalesce(l.quantidade_exata,l.qt,0),'pu',l.preco_un_exato,'cu',l.custo_un_exato,
                'mo',c.mao_obra_un,'h',c.horas_un,'cg',c.congelado) order by l.ordem) from public.quote_lines l left join public.services s on s.id=l.service_id left join public.quote_line_custos c on c.quote_line_id=l.id where l.quote_id=q.id))
         from public.quotes q where q.negocio_id=ob.negocio_id and q.deleted_at is null and q.adenda_id is null order by (q.estado='aceite') desc, q.versao desc limit 1)
      ) order by ob.codigo) from public.ops_obra ob cross join o where ob.organization_id=o.id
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
$$;

-- ==============================================================================
-- 4. Direitos
-- ==============================================================================
REVOKE ALL ON FUNCTION public.cg_contexto(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.cg_ler_base(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_base(uuid) TO authenticated;

-- ==============================================================================
-- 5. Conferir
-- ==============================================================================
DO $conferir$
DECLARE
  v_n integer;
BEGIN
  -- C1 A RPC: authenticated executa, anon e service_role não; DEFINER com search_path vazio.
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_base(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_ler_base(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.cg_ler_base(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C1: direitos de execução errados em cg_ler_base.';
  END IF;
  -- C2 A guarda interna: ninguém executa.
  IF has_function_privilege('authenticated', 'public.cg_contexto(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_contexto(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.cg_contexto(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C2: cg_contexto ficou executável por anon, authenticated ou service_role.';
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.oid IN (to_regprocedure('public.cg_contexto(uuid)'), to_regprocedure('public.cg_ler_base(uuid)'))
     AND p.prosecdef AND p.provolatile = 's' AND 'search_path=""' = ANY (p.proconfig);
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'C3: % de 2 funções cg_* são STABLE SECURITY DEFINER com search_path vazio.', v_n;
  END IF;
  -- C4 A permissão existe e está nos 2 papéis globais de sistema.
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code = 'controlo_gestao.view';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'C4: controlo_gestao.view não está no catálogo.';
  END IF;
  SELECT count(DISTINCT r.code) INTO v_n
    FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code = 'controlo_gestao.view'
     AND r.organization_id IS NULL AND r.is_system = true AND r.deleted_at IS NULL
     AND r.code IN ('super_admin', 'system_admin');
  IF v_n <> 2 THEN
    RAISE EXCEPTION 'C4: controlo_gestao.view em % de 2 papéis globais (super_admin, system_admin).', v_n;
  END IF;
END;
$conferir$;

COMMIT;
