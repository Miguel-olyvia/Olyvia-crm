-- 20270139250000: o custo de cada pessoa é o da ficha do RH (aba Custo), numa só função comum (14/12/2026, aprovado pelo PM).
--
-- Antes: o «Custo do comercial» do Controlo de Gestão (cg_ler_base, q3.comerciais_org.custo_mes) só lia a retribuição em vigor
-- (comerciais só com cargo ficavam «sem retribuição no RH») e, tal como public.cat_custo_pessoal_escritorio (20270138700000),
-- anualizava: (R × meses × (1+TSU) + IHT × 12 + max(seguros, 5 % × R × meses)) ÷ 12.
-- Agora as duas usam public.cg_custo_mensal_pessoa(p_org, p_pessoa, p_data), o espelho em SQL da aba Custo (contasDoMes.ts +
-- processamentoTotais.ts), no período da folha que contém o dia (hoje):
--   R = a retribuição do período (escolherRetribuicaoVigente); sem nenhuma, o salário MENSAL do cargo da ficha (pessoas.cargo_id,
--       estimativaPeloCargo; origem 'cargo'). Duodécimos como o Processamento (divisor 168 ÷ (12 + 2 × pct/100); por decidir = 0 %).
--   + provisão de férias e Natal = R × 2/12 × (1 − duodécimos %)            (linha nova aprovada, também no RH)
--   + IHT = R × iht_pct da regra em vigor no último dia do período, só com direito (pessoas_direitos_salariais.iht)
--   + códigos de valor fixo mensal activos + km/ajudas lançados no período
--   + TSU (23,75 % ou a taxa desta pessoa, pessoas_custo_excecoes) × (salário base + duodécimos + provisão)
--   + seguro do cargo (hr_cargos.seguro_acidentes_pct) × salário base.
-- Fora (não se reproduzem em SQL ou não pertencem a esta coluna): subsídio de alimentação (precisa do relatório de assiduidade dia
-- a dia), horas extra, noturnas, desconto de faltas, subsídios de férias/Natal pagos no próprio mês (a provisão já os reparte),
-- lançamentos manuais (pontuais) e equipamentos.
-- cg_ler_base: as mesmas chaves (custo_visivel, tem_ret, custo_mes) + pelo_cargo (true = estimado pelo salário do cargo); tudo só com
-- 'ret' (hr.pessoas.retribuicao.view), como antes. cat_custo_pessoal_escritorio: as mesmas chaves; o valor passa a ser a soma dos
-- custos da ficha (sem anualização nem mínimo de seguros). A função comum não se pode chamar de fora (sem EXECUTE para authenticated).

-- O custo de UMA pessoa no mês, como a ficha do RH (aba Custo) o mostra. Nunca sai para o ecrã: só pelos chamadores (definer).
CREATE OR REPLACE FUNCTION public.cg_custo_mensal_pessoa(p_org uuid, p_pessoa uuid, p_data date DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_data date := coalesce(p_data, (now() AT TIME ZONE 'Europe/Lisbon')::date);
  v_ini date; v_fim date; v_ano int; v_mes int; v_periodo uuid;
  v_ret record; v_n_ret int;
  v_cargo uuid; v_seguro_pct numeric;
  v_sal record;
  v_r numeric;            -- retribuição mensal equivalente (calcularRetribuicaoMensal)
  v_duod_pct numeric;     -- 0 | 50 | 100; null (por decidir / estimativa) conta como 0
  v_divisor numeric; v_base_mes numeric;
  v_salario_base numeric; v_duodecimos numeric; v_provisao numeric;
  v_regra jsonb; v_iht_pct numeric; v_direito_iht boolean; v_iht numeric;
  v_codigos numeric; v_km_ajudas numeric;
  v_retribuicao numeric; v_base_tsu numeric; v_taxa numeric; v_excecao numeric; v_tsu numeric; v_seguro numeric;
  v_origem text;
BEGIN
  -- O período da folha que contém o dia (o mesmo do Processamento; dia de início da organização).
  SELECT f.data_inicio, f.data_fim, f.ano, f.mes, f.periodo_id INTO v_ini, v_fim, v_ano, v_mes, v_periodo
    FROM public.hr_periodo_folha_do_dia(p_org, v_data) f;
  IF v_fim IS NULL THEN
    v_ini := date_trunc('month', v_data)::date; v_fim := (date_trunc('month', v_data) + interval '1 month - 1 day')::date;
    v_ano := extract(year FROM v_data); v_mes := extract(month FROM v_data);
  END IF;

  -- 1. A retribuição do período (useRetribuicoesVigentesDaOrganizacao + escolherRetribuicaoVigente): as versões que tocam o
  --    período (valido_ate exclusivo); uma só = essa; várias = a que cobre o último dia, senão a de valido_de mais recente.
  SELECT count(*) INTO v_n_ret FROM public.pessoas_retribuicoes r
   WHERE r.organization_id = p_org AND r.pessoa_id = p_pessoa AND r.deleted_at IS NULL
     AND r.valido_de <= v_fim AND (r.valido_ate IS NULL OR r.valido_ate > v_ini);
  IF v_n_ret > 0 THEN
    SELECT r.valor_base, r.periodicidade, r.duodecimos_pct INTO v_ret FROM public.pessoas_retribuicoes r
     WHERE r.organization_id = p_org AND r.pessoa_id = p_pessoa AND r.deleted_at IS NULL
       AND r.valido_de <= v_fim AND (r.valido_ate IS NULL OR r.valido_ate > v_ini)
     ORDER BY (v_n_ret = 1 OR (r.valido_de <= v_fim AND (r.valido_ate IS NULL OR r.valido_ate > v_fim))) DESC, r.valido_de DESC, r.id
     LIMIT 1;
    v_r := CASE v_ret.periodicidade
             WHEN 'mensal' THEN v_ret.valor_base
             WHEN 'anual' THEN v_ret.valor_base / 12
             WHEN 'semanal' THEN v_ret.valor_base * 52 / 12
             -- 'hora': o Processamento usa as horas planeadas do mês (assiduidade), que aqui não se leem: usam-se as horas
             -- semanais do vínculo em vigor (× 52 / 12). Aproximação; nenhuma retribuição à hora na Mudelar (14/12/2026).
             WHEN 'hora' THEN v_ret.valor_base * coalesce((SELECT nullif(v.horas_semanais_equivalentes, 0) FROM public.pessoas_vinculos v
                                WHERE v.organization_id = p_org AND v.pessoa_id = p_pessoa AND v.deleted_at IS NULL
                                  AND v.data_inicio <= v_fim AND (v.data_fim IS NULL OR v.data_fim >= v_ini)
                                ORDER BY (v.estado = 'activo') DESC NULLS LAST, v.data_inicio DESC LIMIT 1), 0) * 52 / 12
           END;  -- 'diaria': sem conversão (como o Processamento) = sem valor
    v_duod_pct := coalesce(v_ret.duodecimos_pct, 0);
    v_origem := CASE WHEN v_r IS NOT NULL THEN 'retribuicao' END;
  END IF;

  -- O cargo da ficha (pessoas.cargo_id, o que a aba Custo usa para a estimativa e para o seguro).
  SELECT p.cargo_id INTO v_cargo FROM public.pessoas p WHERE p.id = p_pessoa AND p.organization_id = p_org;
  SELECT c.seguro_acidentes_pct INTO v_seguro_pct FROM public.hr_cargos c
   WHERE c.id = v_cargo AND c.organization_id = p_org AND c.deleted_at IS NULL;

  -- 2. Sem nenhuma retribuição: a estimativa pelo cargo (estimativaPeloCargo): o período do cargo no 1.º dia do mês (antes do
  --    primeiro vale o primeiro, mas só se começar dentro do próprio mês), salário > 0 e só MENSAL; duodécimos por decidir.
  IF v_n_ret = 0 AND v_cargo IS NOT NULL THEN
    SELECT s.salario_base, s.periodicidade, s.valido_de INTO v_sal FROM public.hr_cargo_salario_em(v_cargo, make_date(v_ano, v_mes, 1)) s;
    IF v_sal.salario_base > 0 AND v_sal.periodicidade = 'mensal'
       AND NOT (v_sal.valido_de > make_date(v_ano, v_mes, 1) AND date_trunc('month', v_sal.valido_de) <> make_date(v_ano, v_mes, 1)) THEN
      v_r := v_sal.salario_base; v_duod_pct := 0; v_origem := 'cargo';
    END IF;
  END IF;

  IF v_r IS NULL THEN
    RETURN jsonb_build_object('mensal', NULL, 'origem', NULL, 'iht', NULL);
  END IF;

  -- 3. Salário base e duodécimos (calcularDivisorDuodecimos / decomposicaoDoResultado); provisão de férias e Natal = a parte dos
  --    2 subsídios que NÃO vai em duodécimos, por mês: R × 2/12 × (1 − duodécimos %). Os subsídios pagos no mês de férias/Natal não
  --    entram (a provisão já os reparte pelos 12 meses).
  v_divisor := 168 / (12 + 2 * (v_duod_pct / 100));
  v_base_mes := v_r * 14 / v_divisor;
  v_salario_base := round(v_base_mes * v_divisor / 14, 2);
  v_duodecimos := round(round(v_base_mes, 2) - v_salario_base, 2);
  v_provisao := round(v_r * 2 / 12 * (1 - v_duod_pct / 100), 2);

  -- 4. IHT: com direito e percentagem na regra em vigor no último dia do período (calcularLinhasRegra).
  v_regra := public.hr_regras_salariais_em(p_org, v_fim);
  v_iht_pct := (v_regra ->> 'iht_pct')::numeric;
  v_direito_iht := EXISTS (SELECT 1 FROM public.pessoas_direitos_salariais ds WHERE ds.organization_id = p_org AND ds.pessoa_id = p_pessoa AND ds.iht);
  v_iht := CASE WHEN v_direito_iht AND v_iht_pct IS NOT NULL THEN round(v_r * v_iht_pct / 100, 2) END;

  -- 5. Códigos de valor fixo mensal (activos, da organização) e km/ajudas lançados no período (não anulados). Fora da base da TSU.
  --    Os lançamentos manuais (pontuais) e os equipamentos NÃO entram.
  SELECT coalesce(round(sum(coalesce(c.valor_fixo, 0)), 2), 0) INTO v_codigos FROM public.hr_codigos_processamento c
   WHERE c.organization_id = p_org AND c.activo AND c.modo_calculo = 'valor_fixo_mensal';
  SELECT coalesce(round(sum(l.valor), 2), 0) INTO v_km_ajudas FROM public.hr_processamento_lancamentos l
   WHERE v_periodo IS NOT NULL AND l.periodo_id = v_periodo AND l.pessoa_id = p_pessoa AND l.organization_id = p_org
     AND l.anulado_em IS NULL AND l.tipo IN ('km', 'ajudas');

  -- 6. Retribuição, TSU (taxa da empresa 23,75 % ou a taxa desta pessoa) sobre salário base + duodécimos + provisão (+ subsídio de
  --    alimentação, que aqui não se reproduz), seguro do cargo só sobre o salário base (contasDoMes).
  v_retribuicao := greatest(0, v_salario_base + v_duodecimos + v_provisao + coalesce(v_iht, 0) + v_codigos + v_km_ajudas);
  v_base_tsu := greatest(0, v_salario_base + v_duodecimos + v_provisao);
  SELECT e.taxa_empresa INTO v_excecao FROM public.pessoas_custo_excecoes e WHERE e.organization_id = p_org AND e.pessoa_id = p_pessoa;
  v_taxa := coalesce(v_excecao, 23.75);
  v_tsu := round(v_base_tsu * v_taxa / 100, 2);
  v_seguro := CASE WHEN v_seguro_pct > 0 THEN round(v_salario_base * v_seguro_pct / 100, 2) ELSE 0 END;

  RETURN jsonb_build_object(
    'mensal', round(v_retribuicao + v_tsu + v_seguro, 2),
    'origem', v_origem,
    'iht', v_iht,
    'salario_base', v_salario_base, 'duodecimos', v_duodecimos, 'provisao', v_provisao,
    'codigos', v_codigos, 'km_ajudas', v_km_ajudas, 'retribuicao', round(v_retribuicao, 2),
    'base_tsu', v_base_tsu, 'taxa_pct', v_taxa, 'taxa_da_pessoa', v_excecao IS NOT NULL, 'tsu', v_tsu,
    'seguro_pct', v_seguro_pct, 'seguro', v_seguro,
    'mes', to_char(make_date(v_ano, v_mes, 1), 'YYYY-MM'));
END;
$function$;

COMMENT ON FUNCTION public.cg_custo_mensal_pessoa(uuid, uuid, date) IS
  'Custo de uma pessoa no mês da folha que contém p_data (hoje), igual à aba Custo da ficha do RH: R (retribuição do período, senão o salário MENSAL do cargo da ficha) + duodécimos + provisão de férias e Natal R×2/12×(1−duodécimos %) + IHT (com direito) + códigos de valor fixo + km/ajudas do período + TSU (23,75 % ou a taxa da pessoa) sobre salário base+duodécimos+provisão + seguro do cargo × salário base. Fora: subsídio de alimentação, horas extra, noturnas, faltas, lançamentos manuais e equipamentos. Interna: só para cg_ler_base e cat_custo_pessoal_escritorio.';

REVOKE ALL ON FUNCTION public.cg_custo_mensal_pessoa(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cg_custo_mensal_pessoa(uuid, uuid, date) TO service_role;

CREATE OR REPLACE FUNCTION public.cat_custo_pessoal_escritorio(p_org uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Toda a pessoa viva, sem saída, que NÃO é técnico de obra (fn_rh_pessoa_tecnica): financeiro, RH, informática, direção, comerciais,
  -- supervisores… Custo do mês = o custo da ficha do RH (aba Custo), pela função comum public.cg_custo_mensal_pessoa (20270139250000):
  -- R + provisão de férias e Natal + IHT + TSU sobre (R + duodécimos + provisão) + seguro do cargo × R. Sem anualização (×14/12)
  -- nem mínimo de seguros: a mesma conta do «Custo do comercial» do Controlo de Gestão, para nunca divergirem.
  WITH d AS (SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date AS d0),
  esc AS (
    SELECT p.id, p.nome_completo AS nome
      FROM public.pessoas p, d
     WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= d.d0)
       AND NOT public.fn_rh_pessoa_tecnica(p_org, p.id)
  ),
  cus AS (
    SELECT e.id, e.nome, (k.j ->> 'mensal')::numeric AS custo, k.j ->> 'origem' AS origem, (k.j ->> 'iht')::numeric AS iht
      FROM esc e, d CROSS JOIN LATERAL (SELECT public.cg_custo_mensal_pessoa(p_org, e.id, d.d0) AS j) k
  )
  SELECT jsonb_build_object(
    'mensal', round(coalesce(sum(c.custo), 0), 2),
    'pessoas', count(*),
    'com_salario', count(c.custo),
    'sem_salario', coalesce(jsonb_agg(c.nome ORDER BY c.nome) FILTER (WHERE c.custo IS NULL), '[]'::jsonb),
    'pelo_cargo', coalesce(jsonb_agg(c.nome ORDER BY c.nome) FILTER (WHERE c.custo IS NOT NULL AND c.origem = 'cargo'), '[]'::jsonb),
    'com_iht', count(c.iht))
  FROM cus c
$function$;

COMMENT ON FUNCTION public.cat_custo_pessoal_escritorio(uuid) IS
  'Custo mensal do pessoal que não é técnico de obra, ao vivo: a soma do custo de cada pessoa como a ficha do RH (aba Custo) o mostra, por public.cg_custo_mensal_pessoa (R + provisão de férias e Natal + IHT + TSU + seguro do cargo; R = retribuição, senão o salário mensal do cargo). Só o total sai para fora; nunca o salário de cada pessoa.';

REVOKE ALL ON FUNCTION public.cat_custo_pessoal_escritorio(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cat_custo_pessoal_escritorio(uuid) TO service_role;

-- cg_ler_base: a versão viva (pg_get_functiondef, md5 7c0f4be77c647e1526a5c6c9e8291e46) com só o custo do comercial trocado.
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
      'oficios',case when p_sem_oficios then null else (select jsonb_agg(jsonb_build_object('id',s.id,'nome',s.nome,'chave',s.chave,'ativo',s.ativo,'custo_hora',case when v_och and (d.n >= 3 or v_ret) then d.custo_hora end,'fonte',d.fonte,'n',d.n,'nomes',d.nomes,'cargos',d.cargos) order by s.nome) from public.ops_skill s cross join o left join public.fn_cat_custo_hora_oficios_det(p_org) d on d.skill_id = s.id where s.organization_id=o.id) end,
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
           -- 20270135200000: custo mensal para a empresa, só com a permissão de ver retribuições. 20270139250000: é o custo da ficha do RH
           -- (aba Custo) pela função comum public.cg_custo_mensal_pessoa — a mesma de cat_custo_pessoal_escritorio; sem retribuição, o
           -- salário mensal do cargo (pelo_cargo = true: «estimado pelo cargo»). tem_ret continua a dizer se há retribuição no RH.
           'custo_visivel',v_ret,'tem_ret',case when v_ret then cm.j ->> 'origem' = 'retribuicao' end,
           'custo_mes',case when v_ret and (cm.j ->> 'mensal')::numeric > 0 then round((cm.j ->> 'mensal')::numeric, 2) end,
           'pelo_cargo',case when v_ret then cm.j ->> 'origem' = 'cargo' end))
         from org cross join public.pessoas p join public.pessoas_contas pc on pc.pessoa_id=p.id and pc.estado='activa' and pc.revogada_em is null left join public.hr_cargos c on c.id=p.cargo_id
         cross join lateral (select case when v_ret then public.cg_custo_mensal_pessoa(org.id, p.id, null) end as j) cm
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
$function$;
