-- ==============================================================================
-- 20270131950000_cg_saude_assinatura.sql
--
-- CONTROLO DE GESTÃO: a verificação «forma de assinatura» da Saúde das Ligações (cg_ler_saude) separa dois casos.
--   n      = contratos assinados SEM forma de assinatura e SEM prova (signature_image vazio): incoerência a sério.
--   aviso  = contratos assinados sem forma de assinatura mas COM a prova guardada (o portal grava signature_image
--            «OTP_SMS_VERIFIED» e não preenche signature_method — client-portal-action, sign_contract). A assinatura
--            existe; é o módulo que não grava o campo. O painel mostra «suspeito», não «incoerência».
--   + exemplos_aviso (nº de contrato).
-- Só leitura; só muda esta função do painel. Base de partida: pg_get_functiondef em vigor no ramo RH a 30/11
-- (igual à 20270131700000, fora a codificação dos comentários).
--
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...).
-- ==============================================================================
BEGIN;

CREATE OR REPLACE FUNCTION public.cg_ler_saude(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  -- os módulos do bloco 12 (cg_ler_operacao), por ordem alfabética
  c_modulos constant text[] := ARRAY[
    'activities', 'anew_leads', 'ativo', 'ativo_eventos', 'campaigns', 'deals',
    'denuncias', 'direct_sale_sends', 'direct_sales', 'entity_interactions', 'fleet_assignments', 'fleet_compliance',
    'fleet_drivers', 'fleet_expenses', 'fleet_incidents', 'fleet_maintenance_plans', 'fleet_odometer_readings', 'fleet_vehicles',
    'form_submissions', 'forms', 'hr_contrato_avisos', 'inventory_counts', 'lead_contact_results', 'lead_sources',
    'levantamentos', 'negocio_qualificacoes', 'ops_obra_extra', 'ops_obra_registo', 'ops_obra_tarefa_atraso', 'pessoas_ausencias_dias',
    'pessoas_ausencias_direitos', 'pessoas_ausencias_pedidos', 'pessoas_convites_admissao', 'pessoas_documentos', 'pessoas_faltas', 'pessoas_horas_extra',
    'pessoas_picagens', 'proposal_rejection_reasons', 'purchase_order_item_cancellations', 'supplier_price_change_requests', 'visitas'];
  v_t      text;
  v_tem    boolean;
  v_vaz    text[] := '{}';
  v_vazios jsonb;
BEGIN
  PERFORM public.cg_contexto(p_org);

  -- i.op.vazios: um EXISTS por tabela (pára na 1.ª linha), sem contar
  FOREACH v_t IN ARRAY c_modulos LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE organization_id = $1)', v_t) INTO v_tem USING p_org;
    IF NOT v_tem THEN
      v_vaz := v_vaz || v_t;
    END IF;
  END LOOP;
  v_vazios := jsonb_build_object('n', cardinality(v_vaz), 'total', cardinality(c_modulos),
                                 'exemplos', to_jsonb(coalesce(v_vaz[1:5], '{}'::text[])));

  RETURN (
    with
    -- obras vivas: de negócio não apagado da organização (como obra_ler_negocios / 20270131600000)
    ob as (select o.id, o.codigo, o.estado, o.iniciada_em, o.data_inicio_prevista, o.estado_emylia e,
                  (select coalesce(sum(case when jsonb_typeof(t -> 'exec' -> 'horas') = 'number' then (t -> 'exec' ->> 'horas')::numeric else 0 end), 0)
                     from jsonb_array_elements(case when jsonb_typeof(o.estado_emylia -> 'plano' -> 'tasks') = 'array'
                                                    then o.estado_emylia -> 'plano' -> 'tasks' else '[]'::jsonb end) t) horas_plano
             from public.ops_obra o
             join public.negocios n on n.id = o.negocio_id and n.organization_id = p_org and n.deleted_at is null
            where o.organization_id = p_org),
    -- contratos assinados em vigor
    ct as (select c.contract_number, coalesce(btrim(c.signature_method), '') = '' sem_metodo, coalesce(btrim(c.signature_image), '') <> '' com_prova
             from public.client_contracts c
            where c.organization_id = p_org and c.deleted_at is null and c.replaced_by_contract_id is null
              and c.status in ('signed', 'assinado', 'active')),
    -- faturas vivas (não anuladas, de negócio não apagado)
    fa as (select f.id, f.numero, f.base_mao_obra,
                  (f.numero ~* 'teste' or f.numero !~* '^(FT|FR|FS|NC)\s?\d{4}/') fora_serie,
                  exists (select 1 from public.pagamentos pg where pg.fatura_id = f.id and pg.validado_em is not null) paga
             from public.faturas f
             left join public.negocios n on n.id = f.negocio_id
            where f.organization_id = p_org and coalesce(f.estado, '') <> 'anulada' and (f.negocio_id is null or n.deleted_at is null)),
    -- vínculos a termo certo em vigor (o RH só exige data de fim no termo certo: validacao.ts, contrato.ts)
    vi as (select v.data_fim from public.pessoas_vinculos v join public.pessoas p on p.id = v.pessoa_id and p.deleted_at is null
            where v.organization_id = p_org and v.deleted_at is null and v.tipo_contrato = 'termo_certo'
              and v.data_inicio <= current_date and (v.data_fim is null or v.data_fim >= current_date)),
    -- stock com quantidade
    st as (select s.average_cost, pr.sku from public.stocks s left join public.products pr on pr.id = s.product_id
            where s.organization_id = p_org and s.deleted_at is null and s.quantity <> 0),
    -- tarefas feitas/validadas no ops_obra_tarefa e se a tarefa do plano com o mesmo nome tem horas registadas (exec.horas > 0)
    tf as (select ob.codigo, t.id,
                  exists (select 1 from jsonb_array_elements(case when jsonb_typeof(ob.e -> 'plano' -> 'tasks') = 'array' then ob.e -> 'plano' -> 'tasks' else '[]'::jsonb end) pt
                           where pt ->> 'nome' = t.nome and jsonb_typeof(pt -> 'exec' -> 'horas') = 'number' and (pt -> 'exec' ->> 'horas')::numeric > 0) com_horas
             from ob join public.ops_obra_tarefa t on t.obra_id = ob.id
            where t.estado in ('feita', 'validada')),
    -- comerciais (fn_neg_e_comercial) e retribuição em vigor (só contar)
    co as (select p.id,
                  exists (select 1 from public.pessoas_retribuicoes r where r.pessoa_id = p.id and r.organization_id = p_org and r.deleted_at is null
                            and r.valido_de <= current_date and (r.valido_ate is null or r.valido_ate >= current_date)) com_ret
             from public.pessoas p
             join public.pessoas_contas pc on pc.pessoa_id = p.id and pc.organization_id = p_org and pc.estado = 'activa' and pc.revogada_em is null
            where p.organization_id = p_org and p.deleted_at is null and public.fn_neg_e_comercial(p_org, pc.anew_user_id)),
    -- negócios com orçamento aceite (fluxo Emylia, sem adenda) e se foi aceite no dia em que foi criado ou enviado (Lisboa)
    ac as (select n.numero,
                  bool_or((q.accepted_at at time zone 'Europe/Lisbon')::date = (q.created_at at time zone 'Europe/Lisbon')::date
                          or (q.accepted_at at time zone 'Europe/Lisbon')::date = (q.enviado_em at time zone 'Europe/Lisbon')::date) mesmo_dia
             from public.quotes q join public.negocios n on n.id = q.negocio_id and n.deleted_at is null
            where q.organization_id = p_org and q.deleted_at is null and q.fluxo_emylia and q.adenda_id is null and q.accepted_at is not null
            group by n.numero)
    select jsonb_build_object(
      't.client_contracts.signature_method', (select jsonb_build_object(
          'n', count(*) filter (where sem_metodo and not com_prova), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select contract_number x from ct where sem_metodo and not com_prova order by 1 limit 5) y), '[]'::jsonb),
          'aviso', count(*) filter (where sem_metodo and com_prova),
          'exemplos_aviso', coalesce((select jsonb_agg(x order by x) from (select contract_number x from ct where sem_metodo and com_prova order by 1 limit 5) y), '[]'::jsonb)) from ct),
      't.faturas.numero', (select jsonb_build_object('n', count(*) filter (where fora_serie), 'total', count(*), 'pagas', count(*) filter (where fora_serie and paga),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select numero x from fa where fora_serie order by 1 limit 5) y), '[]'::jsonb)) from fa),
      't.faturas.base_mao_obra', (select jsonb_build_object('n', count(*) filter (where coalesce(base_mao_obra, 0) = 0), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select numero x from fa where coalesce(base_mao_obra, 0) = 0 order by 1 limit 5) y), '[]'::jsonb)) from fa),
      't.ops_obra.iniciada_em', (select jsonb_build_object('n', count(*) filter (where estado = 'planeada' and iniciada_em is not null), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select codigo x from ob where estado = 'planeada' and iniciada_em is not null order by 1 limit 5) y), '[]'::jsonb),
          'previsto_depois_do_inicio', jsonb_build_object(
              'n', count(*) filter (where data_inicio_prevista > (iniciada_em at time zone 'Europe/Lisbon')::date),
              'exemplos', coalesce((select jsonb_agg(x order by x) from (select codigo x from ob where data_inicio_prevista > (iniciada_em at time zone 'Europe/Lisbon')::date order by 1 limit 5) y), '[]'::jsonb))) from ob),
      't.ops_obra.real', (select jsonb_build_object('n', count(*) filter (where abs((e -> 'real' ->> 'custoReal')::numeric - (e -> 'realFases' ->> 'custoReal')::numeric) > 0.01), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select codigo x from ob
              where jsonb_typeof(e -> 'real' -> 'custoReal') = 'number' and jsonb_typeof(e -> 'realFases' -> 'custoReal') = 'number'
                and abs((e -> 'real' ->> 'custoReal')::numeric - (e -> 'realFases' ->> 'custoReal')::numeric) > 0.01 order by 1 limit 5) y), '[]'::jsonb))
         from ob where jsonb_typeof(e -> 'real' -> 'custoReal') = 'number' and jsonb_typeof(e -> 'realFases' -> 'custoReal') = 'number'),
      't.pessoas_vinculos', (select jsonb_build_object('n', count(*) filter (where data_fim is null), 'total', count(*), 'exemplos', '[]'::jsonb) from vi),
      't.stocks', (select jsonb_build_object('n', count(*) filter (where coalesce(average_cost, 0) = 0), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select sku x from st where coalesce(average_cost, 0) = 0 and sku is not null group by 1 order by 1 limit 5) y), '[]'::jsonb)) from st),
      't.ops_obra.plano.exec', (select jsonb_build_object('n', count(*) filter (where not com_horas), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select distinct codigo x from tf where not com_horas order by 1 limit 5) y), '[]'::jsonb)) from tf),
      'i.al.sem_custo_real', (select jsonb_build_object('n', count(*) filter (where horas_plano = 0 and coalesce(case when jsonb_typeof(e -> 'real' -> 'custoReal') = 'number' then (e -> 'real' ->> 'custoReal')::numeric end, 0) = 0), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select codigo x from ob where estado = 'em_curso' and horas_plano = 0
              and coalesce(case when jsonb_typeof(e -> 'real' -> 'custoReal') = 'number' then (e -> 'real' ->> 'custoReal')::numeric end, 0) = 0 order by 1 limit 5) y), '[]'::jsonb))
         from ob where estado = 'em_curso'),
      'i.com.custo', (select jsonb_build_object('n', count(*) filter (where not com_ret), 'total', count(*), 'exemplos', '[]'::jsonb,
          'processamento_salarial', exists (select 1 from public.hr_processamento_resultados h where h.organization_id = p_org)) from co),
      'i.cm.taxa_aceitacao', (select jsonb_build_object('n', count(*) filter (where mesmo_dia), 'total', count(*),
          'exemplos', coalesce((select jsonb_agg(x order by x) from (select numero x from ac where mesmo_dia order by 1 limit 5) y), '[]'::jsonb)) from ac),
      'i.op.vazios', v_vazios
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cg_ler_saude(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_saude(uuid) TO authenticated;

COMMIT;
