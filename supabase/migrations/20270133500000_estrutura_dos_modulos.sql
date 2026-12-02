-- 20270133500000: os custos fixos mensais (custo de estrutura) passam a vir dos módulos onde as coisas se registam (02/12).
--
-- Até aqui o €/h de estrutura das propostas novas e o Controlo de Gestão liam public.cat_estrutura, que só tinha as 5 linhas de
-- DEMONSTRAÇÃO da carga do Catálogo (20261231930000: 900 renda, 1200 viaturas, 300 seguros, 800 gestão, 200 software = 3 400 €), que
-- ninguém vê nem edita na app Atual. A FÓRMULA não muda (€/h estrutura = Σ mensal das linhas ativas ÷ cat_parametros.horas_mes); muda a
-- ORIGEM de cada valor mensal:
--   Ativos   ativo grupo 'estrutura' em uso: alugado = renda se o contrato toca o mês; comprado = quota de amortização do mês + manutenção/12.
--            Por tipo (e subtipo quando existe; um subtipo «Seguro…» dá a linha «Seguros da empresa»).
--   Frota    viaturas vivas e em uso (nem vendidas nem inativas): renda mensal + média mensal das despesas dos últimos 12 meses.
--   Licenças licenca ativas em EUR: custo mensal equivalente (anual ÷ 12, × lugares contratados nos modelos com lugares).
--   Linhas   linha_comunicacao não canceladas em EUR: mensalidade.
--   (Pessoal não operacional: NÃO entra — não há no RH uma regra explícita do que é «não operacional».)
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...).
--
-- O QUE FAZ
--  1. public.cat_estrutura_dos_modulos(p_org): SECURITY DEFINER, só leitura, search_path vazio, SEM EXECUTE para PUBLIC/anon/authenticated
--     (só a chamam as leituras abaixo, que fazem as verificações de acesso: cat_ler_catalogo* = services.view sem o corte do técnico;
--     cg_ler_base = cg_contexto).
--  2. cat_ler_catalogo e cat_ler_catalogo_servicos: a chave 'estrutura' vem da função nova (id, nome, categoria, mensal, ativo, ordem +
--     origem). Partiu da definição VIVA (pg_get_functiondef a 02/12); o resto fica igual (o CASE WHEN v_tec THEN '[]' incluído).
--  3. cg_ler_base: sA.estrutura e q3.estrutura vêm da função nova (+ origem). cg_versao (a impressão digital da cache do painel) passa a
--     ver também licenca, linha_comunicacao, ativo_subtipo e o dia de Lisboa (ativo, fleet_vehicles e fleet_expenses já lá estavam).
--     Definições VIVAS de 02/12. cg_ler_fontes não muda (descreve a tabela cat_estrutura em si, que continua a existir).
--  4. cat_estrutura: as 5 linhas de demonstração das duas organizações do ramo RH (Mudelar e nike) saem por remoção lógica (apagado_em),
--     só se ainda tiverem exatamente os valores de exemplo. Nenhum DELETE. A tabela deixa de ser lida (cat_guardar_estrutura fica).
--  Não mexe: o motor do orçamento, quote_line_custos (custos congelados das propostas feitas), nenhuma tabela, RLS ou permissão.
--
-- NA PROMOÇÃO PARA A MAIN: os ids do passo 4 são os do ramo RH; na principal, medir antes as linhas de exemplo (mesmos nome/categoria/
-- mensal) e trocar os ids. Confirmar também com pg_get_functiondef que as 4 funções vivas na principal são estas.
-- COMO SE REVERTE: voltar a aplicar as definições anteriores (20270131600000 / 20270128200000), DROP da função nova e
-- UPDATE cat_estrutura SET apagado_em = NULL nos 10 ids abaixo.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
BEGIN
  IF to_regprocedure('public.cat_estrutura_dos_modulos(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'EDM01: cat_estrutura_dos_modulos ja existe';
  END IF;
  IF to_regprocedure('public.cat_ler_catalogo(uuid)') IS NULL OR to_regprocedure('public.cat_ler_catalogo_servicos(uuid)') IS NULL
     OR to_regprocedure('public.cg_ler_base(uuid)') IS NULL OR to_regprocedure('public.cg_versao(uuid)') IS NULL
     OR to_regprocedure('public.cg_contexto(uuid)') IS NULL OR to_regprocedure('public.ativos_hoje()') IS NULL THEN
    RAISE EXCEPTION 'EDM02: falta uma funcao de que esta migration depende';
  END IF;
  IF to_regclass('public.ativo') IS NULL OR to_regclass('public.ativo_subtipo') IS NULL OR to_regclass('public.fleet_vehicles') IS NULL
     OR to_regclass('public.fleet_expenses') IS NULL OR to_regclass('public.licenca') IS NULL OR to_regclass('public.linha_comunicacao') IS NULL
     OR to_regclass('public.cat_estrutura') IS NULL THEN
    RAISE EXCEPTION 'EDM03: falta uma tabela de que esta migration depende';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. a função nova (só leitura, interna)
CREATE FUNCTION public.cat_estrutura_dos_modulos(p_org uuid)
RETURNS TABLE (id text, nome text, categoria text, mensal numeric, ativo boolean, ordem integer, origem text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $fn$
  -- Os custos fixos do mês corrente (Europe/Lisbon, public.ativos_hoje()), calculados a partir dos módulos onde se registam.
  -- Só linhas com valor > 0. A fórmula do €/h (Σ mensal ÷ cat_parametros.horas_mes) fica nos sítios de sempre.
  WITH m AS (
    SELECT h.d,
           (extract(year FROM h.d)::int * 12 + extract(month FROM h.d)::int - 1) AS im,
           date_trunc('month', h.d)::date AS ini,
           (date_trunc('month', h.d) + interval '1 month - 1 day')::date AS fim
      FROM (SELECT public.ativos_hoje() AS d) h
  ),
  -- Ativos -> Estrutura, em uso. A mesma conta do ecrã dos Ativos (contaAtivo.ts, valorAtivo.ts, resumoAtivo.ts do ramo feature/rh-pessoas):
  --  alugado: a renda INTEIRA se o contrato toca o mês (rendaDoMes); comprado: a quota do mês = amortizado até ao mês - amortizado até ao
  --  mês anterior (quotaDoMes: (compra - residual) / vida ao cêntimo, a partir do mês da compra, com o resto no último mês; 0 depois da
  --  vida) + a manutenção do ano / 12.
  ae AS (
    SELECT a.tipo, st.chave AS sub_chave, st.rotulo_pt AS sub_rotulo,
           CASE WHEN a.forma_aquisicao = 'alugado' THEN
                  CASE WHEN a.renda_mensal IS NOT NULL AND a.inicio_aluguer IS NOT NULL
                         AND a.inicio_aluguer <= m.fim
                         AND (a.fim_aluguer IS NULL OR a.fim_aluguer >= m.ini)
                         AND (a.desativado_em IS NULL OR a.desativado_em >= m.ini)
                       THEN round(a.renda_mensal, 2) ELSE 0 END
                ELSE coalesce(q.quota, 0) + coalesce(a.manutencao_ano, 0) / 12
           END AS v
      FROM public.ativo a
      CROSS JOIN m
      LEFT JOIN public.ativo_subtipo st ON st.id = a.subtipo_id AND st.organization_id = a.organization_id
      LEFT JOIN LATERAL (
        SELECT round(sum(CASE WHEN t.k = m.im THEN t.dep ELSE -t.dep END), 2) AS quota
          FROM (
            SELECT k.k,
                   CASE WHEN greatest(0, least(k.k, b.i0 + b.vida - 1) - b.i0 + 1) >= b.vida THEN round(b.base, 2)
                        ELSE least(round(b.base, 2), round(round(b.base / b.vida, 2) * greatest(0, least(k.k, b.i0 + b.vida - 1) - b.i0 + 1), 2))
                   END AS dep
              FROM (SELECT greatest(0, a.valor_compra - coalesce(a.valor_residual, 0)) AS base, a.vida_meses AS vida,
                           extract(year FROM a.data_compra)::int * 12 + extract(month FROM a.data_compra)::int - 1 AS i0) b
              CROSS JOIN (VALUES (m.im), (m.im - 1)) k(k)
          ) t
         WHERE a.forma_aquisicao = 'comprado' AND a.valor_compra IS NOT NULL AND a.data_compra IS NOT NULL AND coalesce(a.vida_meses, 0) > 0
      ) q ON true
     WHERE a.organization_id = p_org AND a.grupo = 'estrutura' AND a.estado = 'ativo'
  ),
  at_linhas AS (
    SELECT CASE WHEN g.seguro THEN 'ativos:seguros'
                WHEN g.sub_chave IS NOT NULL THEN 'ativos:' || g.tipo || ':' || g.sub_chave
                ELSE 'ativos:' || g.tipo END AS id,
           CASE WHEN g.seguro THEN 'Seguros da empresa'
                ELSE CASE g.tipo WHEN 'instalacoes' THEN 'Armazéns e instalações' WHEN 'mobiliario' THEN 'Mobiliário'
                                 WHEN 'eletronica' THEN 'Eletrónica' ELSE 'Outros bens de estrutura' END
                     || CASE WHEN g.sub_rotulo IS NOT NULL THEN ' · ' || g.sub_rotulo ELSE '' END END AS nome,
           CASE WHEN g.seguro THEN 'Seguros' WHEN g.tipo = 'instalacoes' THEN 'Renda' ELSE 'Outro' END AS categoria,
           sum(g.v) AS mensal,
           CASE WHEN g.seguro THEN 45 ELSE CASE g.tipo WHEN 'instalacoes' THEN 10 WHEN 'mobiliario' THEN 20 WHEN 'eletronica' THEN 30 ELSE 40 END END AS ordem
      FROM (SELECT x.*, (coalesce(x.sub_chave, '') ~* '^seguro' OR coalesce(x.sub_rotulo, '') ~* '^seguro') AS seguro FROM ae x) g
     GROUP BY 1, 2, 3, 5
  ),
  -- Frota: as viaturas vivas e em uso (a regra «ativa» da Frota, regras.ts: nem vendida nem inativa): a renda mensal + a média mensal das
  -- despesas dos últimos 12 meses (o seguro das viaturas entra aqui, como despesa da Frota; a Frota não guarda compra nem vida: sem amortização).
  fv AS (
    SELECT v.id, v.monthly_rent FROM public.fleet_vehicles v
     WHERE v.organization_id = p_org AND v.deleted_at IS NULL AND v.status NOT IN ('sold', 'inactive')
  ),
  frota AS (
    SELECT 'frota:viaturas'::text AS id, 'Viaturas'::text AS nome, 'Viaturas'::text AS categoria,
           coalesce((SELECT sum(fv.monthly_rent) FROM fv), 0)
           + coalesce((SELECT sum(e.amount) FROM public.fleet_expenses e CROSS JOIN m
                        WHERE e.organization_id = p_org AND e.vehicle_id IN (SELECT fv.id FROM fv)
                          AND e.spent_on > (m.d - interval '12 months')::date AND e.spent_on <= m.d), 0) / 12 AS mensal,
           50 AS ordem
     WHERE EXISTS (SELECT 1 FROM fv)
  ),
  -- Licenças ativas em euros (licencas.ts custoMensalEquivalente: anual / 12, x lugares nos modelos com lugares; a pagar por uso não
  -- tem custo mensal). Outras moedas nunca se convertem (a regra do ecrã): ficam de fora.
  lic AS (
    SELECT 'licencas:software'::text AS id, 'Licenças de software'::text AS nome, 'Licenças e software'::text AS categoria,
           sum(round(CASE WHEN l.periodicidade = 'anual' THEN l.custo_unitario / 12 ELSE l.custo_unitario END
                     * CASE WHEN l.modelo IN ('por_utilizador', 'por_dispositivo') THEN coalesce(l.lugares_contratados, 0) ELSE 1 END, 2)) AS mensal,
           60 AS ordem
      FROM public.licenca l
     WHERE l.organization_id = p_org AND l.estado = 'ativa' AND l.moeda = 'EUR' AND l.periodicidade <> 'por_uso' AND l.custo_unitario IS NOT NULL
  ),
  -- Linhas de comunicações não canceladas em euros (linhas.ts totaisMensais).
  lin AS (
    SELECT 'linhas:comunicacoes'::text AS id, 'Telemóveis e linhas'::text AS nome, 'Licenças e software'::text AS categoria,
           sum(round(c.mensalidade, 2)) AS mensal, 70 AS ordem
      FROM public.linha_comunicacao c
     WHERE c.organization_id = p_org AND c.estado <> 'cancelada' AND c.moeda = 'EUR' AND c.mensalidade IS NOT NULL
  ),
  tudo AS (
    SELECT al.id, al.nome, al.categoria, al.mensal, al.ordem, 'ativos'::text AS origem FROM at_linhas al
    UNION ALL SELECT f.id, f.nome, f.categoria, f.mensal, f.ordem, 'frota' FROM frota f
    UNION ALL SELECT l.id, l.nome, l.categoria, l.mensal, l.ordem, 'licencas' FROM lic l
    UNION ALL SELECT c.id, c.nome, c.categoria, c.mensal, c.ordem, 'linhas' FROM lin c
  )
  SELECT t.id, t.nome, t.categoria, round(t.mensal, 2), true, t.ordem, t.origem
    FROM tudo t
   WHERE p_org IS NOT NULL AND round(coalesce(t.mensal, 0), 2) > 0
   ORDER BY t.ordem, t.nome;
$fn$;

COMMENT ON FUNCTION public.cat_estrutura_dos_modulos(uuid) IS
  '20270133500000: os custos fixos mensais (custo de estrutura) calculados dos módulos (Ativos/Estrutura, Frota, Licenças, Linhas). Interna: só a chamam cat_ler_catalogo, cat_ler_catalogo_servicos e cg_ler_base, que fazem as verificações de acesso.';
REVOKE ALL ON FUNCTION public.cat_estrutura_dos_modulos(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cat_estrutura_dos_modulos(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.cat_estrutura_dos_modulos(uuid) FROM authenticated;

-- ------------------------------------------------------------------------------------------------ 2. Catálogo (definições vivas de 02/12, só a chave estrutura muda)
CREATE OR REPLACE FUNCTION public.cat_ler_catalogo(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r jsonb; v_ret boolean;
  v_tec boolean; v_mat boolean; -- 20270111100000
BEGIN
  -- 20270111100000: sem services.view (perfil, papel ou admin) mas com negocios.obra.executar: o Catálogo sem dinheiro. Ficam técnicos,
  -- ofícios (sem custo/hora nem salário), categorias, serviços (sem margem nem justificação do preço), passos, equipamentos (sem compra,
  -- residual e manutenção) e os seus usos; os produtos e os consumos só com negocios.obra.materiais. Fora: parâmetros, margens,
  -- estrutura, preços de serviço e de produto e fornecedores.
  v_tec := public.fn_neg_so_execucao(p_org, 'services.view');
  -- 20270113100000 (F1): sem services.view, quem tem pessoas.view ou uma permissão negocios.* (perfil, papel ou admin) recebe o
  -- mesmo corte do técnico (sem preços, custos, margens, parâmetros, estrutura nem fornecedores; os produtos só com
  -- negocios.obra.materiais). Sem nada disto continua o CT001. Quem tem services.view fica igual.
  IF NOT v_tec AND NOT public.fn_cat_pode(p_org, 'services.view') THEN
    v_tec := public.fn_cat_pode(p_org, 'pessoas.view')
      OR EXISTS (SELECT 1 FROM public.anew_permissions ap
                 WHERE ap.code LIKE 'negocios.%' AND public.fn_cat_pode(p_org, ap.code));
  END IF;
  IF NOT v_tec THEN
    PERFORM public.fn_cat_exigir(p_org, 'services.view');
  END IF;
  v_mat := NOT v_tec OR public.fn_cat_pode(p_org, 'negocios.obra.materiais');
  -- 20261231998000: o custo/hora de cada técnico só vai a quem vê as retribuições; a média por ofício (perfis) vai sempre
  v_ret := public.is_system_admin_user(auth.uid()) OR public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.retribuicao.view', p_org);
  WITH svc AS (SELECT * FROM services WHERE organization_id = p_org AND no_catalogo AND NOT is_deleted),
       prod AS (SELECT * FROM products WHERE organization_id = p_org AND tipo_catalogo IS NOT NULL AND NOT is_deleted),
       -- as pessoas técnicas (cargo técnico de obra, sem saída passada) e os ofícios efetivos (do cargo e extras)
       -- 20270110600000: entram também as do perfil de técnico de obra (negocios.obra.tecnico), mesmo sem ofícios (perfis vazio);
       --   as de cargo técnico sem ofícios continuam de fora
       rh AS (SELECT p.id, p.nome_completo,
                     coalesce(array_agg(e.skill_id ORDER BY e.skill_id) FILTER (WHERE e.skill_id IS NOT NULL), '{}') AS perfis FROM pessoas p
              LEFT JOIN LATERAL public.fn_rh_oficios_efetivos(p_org, p.id) e ON true
              WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= current_date)
                AND (e.skill_id IS NOT NULL OR public.fn_rh_pessoa_tecnico_por_perfil(p_org, p.id))
              GROUP BY p.id, p.nome_completo)
  SELECT jsonb_build_object(
    'parametros', CASE WHEN v_tec THEN NULL ELSE (SELECT to_jsonb(x) FROM (SELECT meses, tsu, seguros_ano, horas_ano, horas_mes, meses_desatualizado, margem_minima, margem_alvo
                    FROM cat_parametros WHERE organization_id = p_org) x) END,
    'margemLinha', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT linha, margem_minima FROM cat_margem_linha WHERE organization_id = p_org) x), '[]') END,
    'categorias', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, name, parent_id, sort_order FROM service_categories
                    WHERE organization_id = p_org AND NOT is_deleted) x), '[]'),
    'perfis', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT s.id, s.chave, s.nome, CASE WHEN v_tec THEN NULL ELSE s.salario_referencia END AS salario_referencia, s.ativo,
                    CASE WHEN v_tec THEN NULL ELSE d.custo_hora END AS custo_hora, d.fonte, d.n, d.nomes, d.cargos
                    FROM ops_skill s CROSS JOIN LATERAL public.fn_cat_custo_hora_oficio_det(p_org, s.id) d WHERE s.organization_id = p_org) x), '[]'),
    'equipamentos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, nome, CASE WHEN v_tec THEN NULL ELSE compra END AS compra, vida_anos, vida_horas,
                    CASE WHEN v_tec THEN NULL ELSE residual END AS residual, CASE WHEN v_tec THEN NULL ELSE manutencao_ano END AS manutencao_ano, uso_ano_horas, ativo,
                    -- 20270128200000: o armazém onde o equipamento fica (nome só se for da mesma organização)
                    warehouse_id, (SELECT w.name FROM warehouses w WHERE w.id = cat_equipamentos.warehouse_id AND w.organization_id = cat_equipamentos.organization_id) AS armazem
                    FROM cat_equipamentos WHERE organization_id = p_org AND apagado_em IS NULL) x), '[]'),
    -- 20270133500000: os custos fixos deixam de vir da tabela antiga de linhas de exemplo e são calculados dos módulos (Ativos, Frota,
    -- Licenças, Linhas); os mesmos campos + origem. Mesmo corte do técnico.
    'estrutura', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ordem, x.nome) FROM (SELECT id, nome, categoria, mensal, ativo, ordem, origem
                    FROM public.cat_estrutura_dos_modulos(p_org)) x), '[]') END,
    'servicos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, chave, name, sku, unidade, service_category_id, service_subcategory_id, linhas, medida,
                    modo_preco, CASE WHEN v_tec THEN NULL ELSE margem END AS margem, CASE WHEN v_tec THEN NULL ELSE justificacao_preco END AS justificacao_preco, fases, receita_origem, icone, exige_produto_categoria_id, exige_produto_medida,
                    exige_produto_fator, exige_produto_arredondar, pergunta_manter, entulho_modo, entulho_m3, entulho_kg FROM svc) x), '[]'),
    'precosServico', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT sp.service_id, sp.price, sp.valid_from, sp.nota, sp.vat_rate, sp.created_at
                    FROM service_prices sp JOIN svc ON svc.id = sp.service_id WHERE sp.price_type = 'retail') x), '[]') END,
    'passos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT t.servico_id, t.ordem, t.nome, t.minutos_por_unidade, t.minutos_fixos, t.skill_id, t.fase
                    FROM ops_obra_servico_tarefa t JOIN svc ON svc.id = t.servico_id WHERE t.organization_id = p_org) x), '[]'),
    'usosEquip', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT service_id, equipamento_id, horas, ordem FROM cat_servico_equipamentos
                    WHERE organization_id = p_org) x), '[]'),
    'usosCons', CASE WHEN NOT v_mat THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT m.service_id, m.product_id, coalesce(m.quantidade_exata, m.quantity) AS quantity, m.opcional, m.sort_order
                    FROM service_materials m JOIN svc ON svc.id = m.service_id WHERE m.deleted_at IS NULL) x), '[]') END,
    'produtos', CASE WHEN NOT v_mat THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, name, sku, tipo_catalogo, unidade, catalogo_categoria_id, servico_id, fator_servico,
                    entulho_m3, entulho_kg, short_description, marca_livre, fornecedor_livre, image_urls FROM prod) x), '[]') END,
    'precosProduto', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT pp.product_id, pp.price_type::text AS price_type, coalesce(pp.preco_exato, pp.price) AS price, pp.valid_from
                    FROM product_prices pp JOIN prod ON prod.id = pp.product_id) x), '[]') END,
    'fornecedores', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT v.product_id, v.purchase_price, v.preco_data, v.ligacao, su.name AS fornecedor
                    FROM cat_v_produto_fornecedor v LEFT JOIN suppliers su ON su.id = v.supplier_id WHERE v.organization_id = p_org) x), '[]') END,
    -- os técnicos vêm só do RH (sai ops_utilizador_perfil); o custo/hora de cada um só com retribuicao.view
    'tecnicos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
                    SELECT rh.id, rh.nome_completo AS nome, CASE WHEN v_ret THEN public.fn_rh_custo_hora_pessoa(p_org, rh.id) END AS custo_hora,
                    rh.perfis FROM rh) x), '[]'),
    've_custo_tecnicos', v_ret
  ) INTO r;
  RETURN r;
END $function$;

CREATE OR REPLACE FUNCTION public.cat_ler_catalogo_servicos(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE r jsonb; v_ret boolean;
  v_tec boolean; v_mat boolean;
BEGIN
  -- as permissões e os cortes são os de cat_ler_catalogo (20270111100000 e 20270113100000), sem mudança
  v_tec := public.fn_neg_so_execucao(p_org, 'services.view');
  IF NOT v_tec AND NOT public.fn_cat_pode(p_org, 'services.view') THEN
    v_tec := public.fn_cat_pode(p_org, 'pessoas.view')
      OR EXISTS (SELECT 1 FROM public.anew_permissions ap
                 WHERE ap.code LIKE 'negocios.%' AND public.fn_cat_pode(p_org, ap.code));
  END IF;
  IF NOT v_tec THEN
    PERFORM public.fn_cat_exigir(p_org, 'services.view');
  END IF;
  v_mat := NOT v_tec OR public.fn_cat_pode(p_org, 'negocios.obra.materiais');
  v_ret := public.is_system_admin_user(auth.uid()) OR public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.retribuicao.view', p_org);
  WITH svc AS (SELECT * FROM services WHERE organization_id = p_org AND no_catalogo AND NOT is_deleted),
       -- 20270121000000: só os produtos dos consumos dos serviços (o resto de cat_ler_catalogo fica igual)
       prod AS (SELECT * FROM products p WHERE p.organization_id = p_org AND p.tipo_catalogo IS NOT NULL AND NOT p.is_deleted
                  AND p.id IN (SELECT m.product_id FROM service_materials m JOIN svc ON svc.id = m.service_id WHERE m.deleted_at IS NULL)),
       rh AS (SELECT p.id, p.nome_completo,
                     coalesce(array_agg(e.skill_id ORDER BY e.skill_id) FILTER (WHERE e.skill_id IS NOT NULL), '{}') AS perfis FROM pessoas p
              LEFT JOIN LATERAL public.fn_rh_oficios_efetivos(p_org, p.id) e ON true
              WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= current_date)
                AND (e.skill_id IS NOT NULL OR public.fn_rh_pessoa_tecnico_por_perfil(p_org, p.id))
              GROUP BY p.id, p.nome_completo)
  SELECT jsonb_build_object(
    'parametros', CASE WHEN v_tec THEN NULL ELSE (SELECT to_jsonb(x) FROM (SELECT meses, tsu, seguros_ano, horas_ano, horas_mes, meses_desatualizado, margem_minima, margem_alvo
                    FROM cat_parametros WHERE organization_id = p_org) x) END,
    'margemLinha', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT linha, margem_minima FROM cat_margem_linha WHERE organization_id = p_org) x), '[]') END,
    'categorias', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, name, parent_id, sort_order FROM service_categories
                    WHERE organization_id = p_org AND NOT is_deleted) x), '[]'),
    'perfis', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT s.id, s.chave, s.nome, CASE WHEN v_tec THEN NULL ELSE s.salario_referencia END AS salario_referencia, s.ativo,
                    CASE WHEN v_tec THEN NULL ELSE d.custo_hora END AS custo_hora, d.fonte, d.n, d.nomes, d.cargos
                    FROM ops_skill s CROSS JOIN LATERAL public.fn_cat_custo_hora_oficio_det(p_org, s.id) d WHERE s.organization_id = p_org) x), '[]'),
    'equipamentos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, nome, CASE WHEN v_tec THEN NULL ELSE compra END AS compra, vida_anos, vida_horas,
                    CASE WHEN v_tec THEN NULL ELSE residual END AS residual, CASE WHEN v_tec THEN NULL ELSE manutencao_ano END AS manutencao_ano, uso_ano_horas, ativo,
                    -- 20270128200000: o armazém onde o equipamento fica (nome só se for da mesma organização)
                    warehouse_id, (SELECT w.name FROM warehouses w WHERE w.id = cat_equipamentos.warehouse_id AND w.organization_id = cat_equipamentos.organization_id) AS armazem
                    FROM cat_equipamentos WHERE organization_id = p_org AND apagado_em IS NULL) x), '[]'),
    -- 20270133500000: os custos fixos deixam de vir da tabela antiga de linhas de exemplo e são calculados dos módulos (Ativos, Frota,
    -- Licenças, Linhas); os mesmos campos + origem. Mesmo corte do técnico.
    'estrutura', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ordem, x.nome) FROM (SELECT id, nome, categoria, mensal, ativo, ordem, origem
                    FROM public.cat_estrutura_dos_modulos(p_org)) x), '[]') END,
    'servicos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, chave, name, sku, unidade, service_category_id, service_subcategory_id, linhas, medida,
                    modo_preco, CASE WHEN v_tec THEN NULL ELSE margem END AS margem, CASE WHEN v_tec THEN NULL ELSE justificacao_preco END AS justificacao_preco, fases, receita_origem, icone, exige_produto_categoria_id, exige_produto_medida,
                    exige_produto_fator, exige_produto_arredondar, pergunta_manter, entulho_modo, entulho_m3, entulho_kg FROM svc) x), '[]'),
    'precosServico', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT sp.service_id, sp.price, sp.valid_from, sp.nota, sp.vat_rate, sp.created_at
                    FROM service_prices sp JOIN svc ON svc.id = sp.service_id WHERE sp.price_type = 'retail') x), '[]') END,
    'passos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT t.servico_id, t.ordem, t.nome, t.minutos_por_unidade, t.minutos_fixos, t.skill_id, t.fase
                    FROM ops_obra_servico_tarefa t JOIN svc ON svc.id = t.servico_id WHERE t.organization_id = p_org) x), '[]'),
    'usosEquip', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT service_id, equipamento_id, horas, ordem FROM cat_servico_equipamentos
                    WHERE organization_id = p_org) x), '[]'),
    'usosCons', CASE WHEN NOT v_mat THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT m.service_id, m.product_id, coalesce(m.quantidade_exata, m.quantity) AS quantity, m.opcional, m.sort_order
                    FROM service_materials m JOIN svc ON svc.id = m.service_id WHERE m.deleted_at IS NULL) x), '[]') END,
    'produtos', CASE WHEN NOT v_mat THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id, name, sku, tipo_catalogo, unidade, catalogo_categoria_id, servico_id, fator_servico,
                    entulho_m3, entulho_kg, short_description, marca_livre, fornecedor_livre, image_urls FROM prod) x), '[]') END,
    'precosProduto', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT pp.product_id, pp.price_type::text AS price_type, coalesce(pp.preco_exato, pp.price) AS price, pp.valid_from
                    FROM product_prices pp JOIN prod ON prod.id = pp.product_id) x), '[]') END,
    -- 20270121000000: só os fornecedores dos produtos acima
    'fornecedores', CASE WHEN v_tec THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT v.product_id, v.purchase_price, v.preco_data, v.ligacao, su.name AS fornecedor
                    FROM cat_v_produto_fornecedor v LEFT JOIN suppliers su ON su.id = v.supplier_id
                    WHERE v.organization_id = p_org AND v.product_id IN (SELECT prod.id FROM prod)) x), '[]') END,
    'tecnicos', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
                    SELECT rh.id, rh.nome_completo AS nome, CASE WHEN v_ret THEN public.fn_rh_custo_hora_pessoa(p_org, rh.id) END AS custo_hora,
                    rh.perfis FROM rh) x), '[]'),
    've_custo_tecnicos', v_ret
  ) INTO r;
  RETURN r;
END $function$;

-- ------------------------------------------------------------------------------------------------ 3. Controlo de Gestão (definições vivas de 02/12)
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
      -- 20270133500000: os custos fixos calculados dos módulos (cat_estrutura_dos_modulos), com a origem de cada linha
      'estrutura',(select jsonb_agg(jsonb_build_object('id',e.id,'nome',e.nome,'categoria',e.categoria,'mensal',e.mensal,'ativo',e.ativo,'origem',e.origem) order by e.ordem, e.nome) from o cross join lateral public.cat_estrutura_dos_modulos(o.id) e),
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
      'estrutura',(select json_agg(json_build_object('nome',e.nome,'cat',e.categoria,'mensal',e.mensal,'ativo',e.ativo,'origem',e.origem) order by e.ordem, e.nome) from org cross join lateral public.cat_estrutura_dos_modulos(org.id) e),
      'param',(select to_jsonb(cp) - 'organization_id' - 'atualizado_por' from org, public.cat_parametros cp where cp.organization_id=org.id)
      )
    )::jsonb
  );
END;
$function$;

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
      current_date::text,
      public.ativos_hoje()::text, -- 20270133500000: o mês da estrutura (Lisboa)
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
$function$;

-- ------------------------------------------------------------------------------------------------ 4. as linhas de demonstração saem
-- Medido a 02/12 no ramo RH: 5 linhas vivas na Mudelar (3242e925…) e 5 na nike (b6ffce4f…), todas da carga 20261231930000
-- (criado_em 2026-10-27 16:51:33), 3 400 € por organização. As 3 linhas «E2E-PERM» da nike já estavam apagadas e não se tocam.
DO $demo$
DECLARE
  c_ids constant uuid[] := ARRAY[
    '854bded2-c1e7-44ff-942a-e3303a9bf257', '7d63132d-1be4-4417-8db7-7ba200c5fc40', '8ec9a8a3-378f-49f5-911b-c87b94921f47',
    '3f5b6735-815b-405c-b22f-aa7b825d9560', '78b6c733-16cb-4986-aab1-8ff94afba736',   -- Mudelar
    '5c73002f-6efb-4a99-a57a-446b1b99281d', 'cc804bd6-b2b3-48bb-abd3-e4ea668d10bf', '3f4a29f8-cb93-421c-a8e0-8f3b234213de',
    'a2c9d4ac-1126-4e75-aaff-dbc0df4708c0', 'c72a7a82-20b1-4514-a4b5-b1542ae2c3f4'    -- nike
  ]::uuid[];
  v_n integer;
BEGIN
  -- EDM04 só sai o que ainda é exatamente o exemplo (nome, categoria e valor da carga); se alguém o mudou, para e mede-se outra vez.
  SELECT count(*) INTO v_n FROM public.cat_estrutura e
   WHERE e.id = ANY (c_ids) AND e.apagado_em IS NULL
     AND (e.nome, e.categoria, e.mensal) IN (('Renda do armazém e escritório', 'Renda', 900), ('Viaturas (2 carrinhas)', 'Viaturas', 1200),
                                             ('Seguros da empresa', 'Seguros', 300), ('Gestão e administrativo', 'Pessoal não operacional', 800),
                                             ('Software e telemóveis', 'Licenças e software', 200));
  IF v_n <> 10 THEN
    RAISE EXCEPTION 'EDM04: esperava 10 linhas de exemplo vivas em cat_estrutura, ha %', v_n;
  END IF;
  UPDATE public.cat_estrutura e SET apagado_em = now() WHERE e.id = ANY (c_ids) AND e.apagado_em IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 10 THEN
    RAISE EXCEPTION 'EDM05: retiradas % linhas de exemplo (esperado 10)', v_n;
  END IF;
END
$demo$;

-- ------------------------------------------------------------------------------------------------ verificações finais
DO $fim$
DECLARE
  v_n integer;
BEGIN
  -- EDM06 a função nova não se chama de fora
  IF has_function_privilege('authenticated', 'public.cat_estrutura_dos_modulos(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cat_estrutura_dos_modulos(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'EDM06: cat_estrutura_dos_modulos tem EXECUTE para anon/authenticated';
  END IF;
  -- EDM07 as leituras continuam abertas a quem já as chamava
  IF NOT has_function_privilege('authenticated', 'public.cat_ler_catalogo(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.cat_ler_catalogo_servicos(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.cg_ler_base(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.cg_versao(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'EDM07: uma leitura perdeu o EXECUTE de authenticated';
  END IF;
  -- EDM08 nenhuma leitura volta a ler cat_estrutura
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('cat_ler_catalogo', 'cat_ler_catalogo_servicos', 'cg_ler_base')
     AND pg_get_functiondef(p.oid) ~ 'cat_estrutura[^_]';
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'EDM08: % leituras ainda leem cat_estrutura', v_n;
  END IF;
END
$fim$;

COMMIT;
