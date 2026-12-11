#!/usr/bin/env node
/**
 * Controlo de Gestão · gera a linhagem da app (separador «Ligações») a partir da linhagem auditada da maquete.
 *
 * Uso: node scripts/controlo-gestao/preparar-linhagem.cjs <linhagem.json> <snapshot.json da maquete>
 *   linhagem: C:\Olyvia\vault\gestao-geral\v2\linhagem\linhagem.json
 *   snapshot: C:\Olyvia\vault\gestao-geral\v2\dados\snapshot.json (só para garantir que nenhum nome de cliente entra)
 *
 * O que muda em relação à maquete:
 *   - a camada «extração» deixa de ser o retrato (snapshot.json, extra/*.json) e passa a ser o campo da RPC que a app lê em direto
 *     (cg_ler_base, cg_ler_funil, cg_ler_operacao, cg_ler_compras, cg_ler_agentes);
 *   - «Mudelar» nos filtros passa a «organização aberta»;
 *   - os valores «no painel» e «hoje» eram números de 27/11: na app ficam vazios (os números certos são os do ecrã, em direto);
 *   - os estados que não são «ok» vêm da auditoria de 27/11 e ficam marcados como tal na nota;
 *   - CORRECOES (30/11/2026): passos explícitos sobre nós e arestas, conferidos com as RPCs reais
 *     (migrações 20270131100000, 20270131200000 e 20270131600000 — esta substitui cg_ler_base/funil/operacao/agentes),
 *     com montarDados.ts e com a maquete gerada (maquete.js, regras de 30/11). Cada passo confirma que os ids existem
 *     (ou que não existem, quando cria) e falha se não.
 */
const fs = require("fs");
const path = require("path");
const [, , linPath, snapPath] = process.argv;
if (!linPath || !snapPath) { console.error("uso: preparar-linhagem.cjs <linhagem.json> <snapshot.json>"); process.exit(1); }
const L = JSON.parse(fs.readFileSync(linPath, "utf8"));
const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));

const RPC_EXTRA = { "01": "cg_ler_funil", "02": "cg_ler_funil", "03": "cg_ler_funil", "04": "cg_ler_operacao", "05": "cg_ler_operacao", "06": "cg_ler_compras",
  "07": "cg_ler_operacao", "08": "cg_ler_operacao", "09": "cg_ler_operacao", "10": "cg_ler_agentes", "11": "cg_ler_agentes", "12": "cg_ler_operacao" };

const TROCA = [
  // mesmas limpezas do build.cjs da maquete
  [/\(valor_base — SENSÍVEL, não sai\)/g, "(retribuição base — protegida, não sai)"], [/build retira salario_base/g, "build retira a retribuição base"],
  [/fn_cat_custo_hora_salario/g, "fn_cat_custo_hora_* (Catálogo)"], [/\bOrdenado \+ comissões/g, "Vencimento + comissões"], [/\) ordenado; top/g, ") por ordem; top"], [/ ordenados por /g, " por ordem de "],
  // da maquete para a app
  [/extra\/(\d\d)_[a-z_]+\.json/g, (_, k) => `${RPC_EXTRA[k]} → ${k}`],
  [/dados\/extra\/\*\.json/g, "cg_ler_funil / cg_ler_operacao / cg_ler_compras / cg_ler_agentes"],
  [/\bsnapshot\.json\b/g, "cg_ler_base"], [/\bsnapshot\./g, "cg_ler_base → "], [/\bsnapshot\b/g, "cg_ler_base"],
  [/\bgantt\.json\b/g, "cg_ler_base → gantt"], [/\bcomerciais\.json\b/g, "cg_ler_base → q3 (comerciais, montarComerciais)"],
  [/\bbuild\.cjs\b/g, "montarDados.ts"], [/\bbuild:/g, "montarDados:"],
  [/organization_id = Mudelar/g, "organization_id = organização aberta"], [/\bda Mudelar\b/g, "da organização"], [/\bna Mudelar\b/g, "na organização"], [/\bMudelar\b/g, "organização"],
];
const limpa = (v) => (v == null ? null : TROCA.reduce((s, [re, by]) => s.replace(re, by), String(v)));
const CLI = [...new Set(snap.negocios.map((n) => n.cliente).filter((c) => c && c.length > 3))];
const semCli = (v, onde) => { if (v == null) return null; const t = String(v); if (CLI.some((c) => t.includes(c))) { console.warn("linhagem: campo com nome de cliente fica de fora:", onde); return null; } return t; };

const F = ["nome", "modulo", "descricao", "filtros", "formula", "nota"];
const nos = L.nos.map((n) => {
  const o = { id: n.id, camada: n.camada, tipo: n.tipo, ...Object.fromEntries(F.map((k) => [k, semCli(limpa(n[k]), n.id + "." + k)])), valor_painel: null, valor_hoje: null, estado: n.estado,
    sql_verificacao: n.sql_verificacao ? path.basename(n.sql_verificacao) : null };
  if (n.camada === "extracao") o.tipo = "rpc";
  if (n.estado !== "ok") o.nota = "Auditoria de 27/11 (a confirmar em direto)" + (o.nota ? `: ${o.nota}` : ".");
  return o;
});
let arestas = L.arestas.map((a) => [a.de, a.para, semCli(limpa(a.como), a.de + "→" + a.para)]);

/* ================================================================================================
   CORRECOES (30/11/2026) — aplicadas depois das trocas, por esta ordem. Nada aqui é à mão no JSON.
   ================================================================================================ */
const DATA_CORRECOES = "30/11/2026";
const no = (id, camada, tipo, nome, modulo, descricao, extra = {}) => ({ id, camada, tipo, nome, modulo, descricao, filtros: null, formula: null, nota: null, valor_painel: null, valor_hoje: null, estado: "ok", sql_verificacao: null, ...extra });
const NOTA_RET = "O €/h vem a null para quem não tem a permissão hr.pessoas.retribuicao.view nesta organização (cg_contexto.ret).";
const NOTA_OFI = "O €/h do ofício vem a null sem services.view (cg_contexto.oficios_ch); com ela, só sai se o ofício tiver 3+ pessoas ou com hr.pessoas.retribuicao.view.";
const junta = (a, b) => (a ? `${a} ${b}` : b);
const COLAB = "CTE colab: email do cliente (anew_entities.email ou anew_entity_emails) = email de uma conta ativa não-cliente da organização (anew_memberships status='active', role_is_client≠true → anew_users.email)";
const FONTES_COLAB = ["t.anew_entities.email", "t.anew_entity_emails", "t.anew_memberships", "t.anew_users.email"];
const EXTRAS_INTERNO = { "x.extra.01": 'cg_ler_funil."01"', "x.extra.03": 'cg_ler_funil."03"', "x.extra.08": 'cg_ler_operacao."08"', "x.extra.10": 'cg_ler_agentes."10"', "x.extra.11": 'cg_ler_agentes."11"' };

// (1) rótulo de cada aresta fonte → extração que ainda não cita a RPC (citava sA.sql, sB.sql, g2.sql, q3.sql/build.py, dados/extra/sql/…)
const ROTULO_FONTE_EXTRACAO = {
  "x.snap.negocios": "cg_ler_base.sB · negocios da organização, deleted_at is null",
  "x.snap.negocios.cliente": "cg_ler_base.sB cliente · left join anew_entities on entity_id",
  "x.snap.negocios.comercial": "cg_ler_base.sB comercial / comercial_id · anew_users (full_name|name) de negocios.assigned_to",
  "x.snap.orc": "cg_ler_base.sB orcamentos[] · quotes do negócio, deleted_at is null e fluxo_emylia",
  "x.snap.orc.calc": "cg_ler_base.sB CTE ql/qs · somas por orçamento (round 2 casas); custo = coalesce(custo_un_exato, cost_price, 0)",
  "x.snap.orc.parcelas": "cg_ler_base.sB orcamentos[].parcelas · quote_prestacoes por ordem",
  "x.snap.orc.principal": "cg_ler_base.sB orcamentos[] (estado, adenda, versao) → montarDados.principal()",
  "x.snap.ct": "cg_ler_base.sB contratos[] · client_contracts do negócio ou da venda direta (negocio_id null, quote_id de orçamento venda_direta do negócio), deleted_at is null",
  "x.snap.ct.pos": "cg_ler_base.sB CTE po · purchase_orders source_type='contract', source_id = contrato, deleted_at is null",
  "x.snap.ct.saidas": "cg_ler_base.sB CTE sm · stock_movements sale_source_type='contract'",
  "x.snap.fat": "cg_ler_base.sB faturas[] · faturas do negócio",
  "x.snap.fat.pag": "cg_ler_base.sB faturas[].pagamentos[] (+ recibos.numero)",
  "x.snap.adendas": "cg_ler_base.sB adendas[] (+ Σ adenda_linhas custo e horas)",
  "x.snap.obra_ids": "cg_ler_base.sB obra_ids · ops_obra do negócio",
  "x.snap.obras": "cg_ler_base.sC · ops_obra de negócio não apagado da organização",
  "x.snap.obras.fases": "cg_ler_base.sC fases[].tarefas[]",
  "x.snap.obras.emylia": "cg_ler_base.sC emylia.tarefas · jsonb_array_elements(estado_emylia->'plano'->'tasks')",
  "x.snap.obras.real": "cg_ler_base.sC emylia.real / realFases",
  "x.gantt": "cg_ler_base.gantt · plano do estado_emylia → montarDados.planoDe()",
  "x.snap.parametros": "cg_ler_base.sA.parametros · cat_parametros da organização",
  "x.snap.margem_linha": "cg_ler_base.sA.margem_linha",
  "x.snap.estrutura": "cg_ler_base.sA.estrutura (apagado_em is null) → montarDados: Σ mensal ativo ÷ horas_mes",
  "x.snap.oficios": "cg_ler_base.sA.oficios · lateral fn_cat_custo_hora_oficio_det(org, skill)",
  "x.snap.cargos": "cg_ler_base.sA.cargos · hr_cargos (deleted_at is null), €/h por fn_rh_custo_hora_cargo_em; sem salário",
  "x.snap.pessoas": "cg_ler_base.sA.pessoas · pessoas da organização, deleted_at is null",
  "x.snap.equipamentos": "cg_ler_base.sA.equipamentos",
  "x.snap.servicos": "cg_ler_base.sA.servicos_catalogo",
  "x.snap.warehouses": "cg_ler_base.sA.warehouses",
  "x.com": "cg_ler_base.q3 → montarComerciais",
  ...Object.fromEntries(Object.entries(RPC_EXTRA).map(([k, r]) => [`x.extra.${k}`, `${r}."${k}"`])),
};

const CORRECOES = [
  { passo: "2 · extrações x.snap.*: caminho da RPC e o que é calculado no browser",
    nosAlterar: {
      "x.snap.negocios": { nome: "cg_ler_base → sB[] (negocios: id, numero, titulo, estado, fase, linha, criado, ganho_em, perdido_em, anulado_em, cliente_colaborador, comercial_id)",
        descricao: "Uma linha por negócio da organização (deleted_at is null). montarDados: D.negocios. cliente_colaborador é calculado no SQL (regra cliente_colaborador)." },
      "x.snap.negocios.cliente": { nome: "cg_ler_base → sB[].cliente (anew_entities.display_name)" },
      "x.snap.negocios.comercial": { nome: "cg_ler_base → sB[].comercial / comercial_id", descricao: "Nome do comercial e id da conta (negocios.assigned_to → anew_users)." },
      "x.snap.orc": { nome: "cg_ler_base → sB[].orcamentos[] (id, estado, adenda, versao, preco_final, total_com_iva, desconto_fracao, aprovacao, enviado, aceite)",
        descricao: "Versões do negócio só do fluxo Emylia (fluxo_emylia), ordenadas «adenda nulls first, versao».", filtros: "deleted_at is null · fluxo_emylia" },
      "x.snap.orc.calc": { nome: "cg_ler_base → sB[].orcamentos[].calc (preco_linhas, custo_linhas, horas, mao_obra, custo_materiais, consumiveis, equipamentos, estrutura, ajuste)",
        descricao: "Somas por orçamento (CTE ql/qs): Σ pu×q, Σ cu×q com cu = coalesce(custo_un_exato, cost_price, 0), Σ horas_un×q, Σ mao_obra_un×q…; materiais = linhas não-serviço." },
      "x.snap.orc.parcelas": { nome: "cg_ler_base → sB[].orcamentos[].parcelas (quote_prestacoes)" },
      "x.snap.orc.principal": { nome: "cg_ler_base → sB[].orcamentos[] → montarDados.principal() (orcamento_principal_id)",
        descricao: "Calculado no browser (montarDados.principal): o aceite sem adenda; senão a versão mais alta sem adenda não substituída nem anulada. Fallback de n.q quando não há aceite.",
        estado: "ok", nota: "Não é coluna da BD: vem de montarDados.ts. Só usado quando não há orçamento aceite (não afeta a carteira)." },
      "x.snap.ct": { nome: "cg_ler_base → sB[].contratos[] (estado, ec, ec_emitida_em, total, total_sem_iva, assinado, adenda, venda_direta, substituido)",
        descricao: "Contratos do negócio e o da venda direta (negocio_id null, ligado pelo quote_id). substituido = replaced_by_contract_id preenchido." },
      "x.snap.ct.pos": { nome: "cg_ler_base → sB[].contratos[].pos[] (numero, estado, fornecedor, total, recebido_valor, itens)",
        descricao: "POs com source_type='contract' e source_id = contrato (CTE po). Só aqui se filtra por contrato; o bloco 06 lê todas." },
      "x.snap.ct.saidas": { nome: "cg_ler_base → sB[].contratos[].stock_saidas (movimentos, saida_qtd, saida_valor_custo_medio)",
        descricao: "Saídas de stock por EC (CTE sm): saída/venda menos estorno_venda; valor = qtd × coalesce(unit_cost_at_time, stocks.average_cost do produto no armazém, 0)." },
      "x.snap.fat": { nome: "cg_ler_base → sB[].faturas[] (numero, estado, emitida, vencimento, total, iva, base_*, adenda)",
        descricao: "Faturas do negócio. adenda = adenda_id preenchido ou prestação de um orçamento de adenda (quote_prestacao_id → quote_prestacoes → quotes.adenda_id)." },
      "x.snap.fat.pag": { nome: "cg_ler_base → sB[].faturas[].pagamentos[] (valor, metodo, validado, recusado, recibo)" },
      "x.snap.adendas": { nome: "cg_ler_base → sB[].adendas[] (numero, estado, total, total_com_iva, assinada, custo_linhas, horas)" },
      "x.snap.obra_ids": { nome: "cg_ler_base → sB[].obra_ids", descricao: "Obras do negócio; n.obras[0] é a obra usada no modelo (fração por fazer e desvio)." },
      "x.snap.obras": { nome: "cg_ler_base → sC[] (obras: codigo, estado, negocio_id, iniciada_em, concluida_em, data_inicio_prevista)",
        descricao: "Uma linha por obra de negócio não apagado da organização." },
      "x.snap.obras.fases": { nome: "cg_ler_base → sC[].fases[].tarefas[] (minutos_previstos, inicio/fim_planeado, estado, oficio, pessoas[custo_hora])",
        descricao: "Fases e tarefas; €/h das pessoas por fn_rh_custo_hora_pessoa.", nota: NOTA_RET },
      "x.snap.obras.emylia": { nome: "cg_ler_base → sC[].emylia.tarefas[] (h_prev, h_real, ch, tecnico, exec_estado, envios[horas,ch,quem])", nota: `ch e envios[].ch: ${NOTA_RET}` },
      "x.snap.obras.real": { nome: "cg_ler_base → sC[].emylia.real / realFases" },
      "x.gantt": { nome: "cg_ler_base → gantt[] (plano: inicio, estado, tasks[], imprevistos, orc.linhas) → montarDados.planoDe()",
        descricao: "Plano tal como a app o guarda + linhas da proposta (orçamento sem adenda do fluxo Emylia: o aceite, senão a versão mais alta), para o Gantt, o dinheiro por fase e o previsto da obra.",
        nota: `ex.ch e ex.env[].ch: ${NOTA_RET}` },
      "x.snap.parametros": { nome: "cg_ler_base → sA.parametros (cat_parametros)",
        descricao: "Parâmetros de custo da organização tal como estão em cat_parametros: tsu, meses, horas_ano, horas_mes, margem_minima, margem_alvo, seguros_ano." },
      "x.snap.margem_linha": { nome: "cg_ler_base → sA.margem_linha", descricao: "Margem mínima por linha de negócio (cat_margem_linha)." },
      "x.snap.estrutura": { nome: "cg_ler_base → sA.estrutura[] → montarSnapshot (total_mensal_ativo, taxa_estrutura_eur_h)",
        descricao: "Custos fixos (sA.estrutura); o total mensal ativo e a taxa €/h (total ÷ horas_mes) são calculados no browser (montarDados.ts, montarSnapshot)." },
      "x.snap.oficios": { nome: "cg_ler_base → sA.oficios[] (custo_hora, fonte, n, nomes)", nota: NOTA_OFI },
      "x.snap.cargos": { nome: "cg_ler_base → sA.cargos[] (nome, custo_hora, tecnico_obra)", nota: NOTA_RET },
      "x.snap.pessoas": { nome: "cg_ler_base → sA.pessoas[] (custo_hora, custo_hora_origem, tecnica, oficios, cargo, horas_semana, estado)",
        descricao: "Pessoas com €/h (fn_rh_custo_hora_pessoa_em_det); a retribuição não sai.", nota: NOTA_RET },
      "x.snap.equipamentos": { nome: "cg_ler_base → sA.equipamentos[] (compra, residual, eur_hora, warehouse_id, servicos_que_usam)" },
      "x.snap.servicos": { nome: "cg_ler_base → sA.servicos_catalogo (total, com_equip)" },
      "x.snap.warehouses": { nome: "cg_ler_base → sA.warehouses[] (nome, code, cidade, stock_linhas)" },
      "x.com": { nome: "cg_ler_base → q3 {neg, users, comerciais_org, papeis, estrutura, param} → montarComerciais",
        descricao: "Comerciais = pessoas com conta ativa e não revogada (pessoas_contas) que passam fn_neg_e_comercial; a carteira por comercial é calculada no browser (montarDados.ts, montarComerciais) sobre o sB: aceite sem adenda de versão mais alta, perdidos e anulados fora, mesma regra de teste que o ecrã. Sem salários." },
    } },

  { passo: "3 · x.com lê o orçamento já extraído (sB) e as pessoas/contas/cargos do q3",
    arestasRemover: [["t.quotes.preco_final", "x.com"], ["t.quote_lines", "x.com"]],
    arestasNovas: [
      ["x.snap.orc", "x.com", "montarComerciais · aceite sem adenda de versão mais alta (preco_final)"],
      ["x.snap.orc.calc", "x.com", "montarComerciais · preco_linhas / custo_linhas do orçamento escolhido"],
      ["x.snap.negocios", "x.com", "montarComerciais · perdidos e anulados fora; regra de teste (titulo, cliente, cliente_colaborador)"],
      ["t.pessoas", "x.com", "cg_ler_base.q3 comerciais_org · pessoas da organização, deleted_at is null"],
      ["t.hr_cargos", "x.com", "cg_ler_base.q3 comerciais_org · left join hr_cargos on cargo_id (nome, periodicidade, tecnico_obra)"],
      ["t.anew_users", "x.com", "cg_ler_base.q3 users · anew_users.name (conta sem ficha RH)"],
    ],
    arestasRotulo: [
      ["t.pessoas_contas", "x.com", "cg_ler_base.q3 · pessoas_contas estado='activa' e revogada_em is null (comerciais_org); users[].pessoa"],
      ["f.fn_neg_e_comercial", "x.com", "cg_ler_base.q3 · fn_neg_e_comercial(org, anew_user)"],
      ["t.negocios.assigned_to", "x.com", "cg_ler_base.q3 neg[].assigned_to"],
    ] },

  { passo: "4 · x.extra.12 conta entidades, não lê o nome do cliente",
    nosNovos: [no("t.anew_entities", "fonte", "tabela", "anew_entities (type, status, created_at)", "Negócios", "Entidades (clientes) da organização.", { filtros: "organization_id = organização aberta · deleted_at is null" })],
    arestasRemover: [["t.anew_entities.display_name", "x.extra.12"]],
    arestasNovas: [["t.anew_entities", "x.extra.12", 'cg_ler_operacao."12" clientes · count(*) por tipo, estado e mês de criação']],
    nosAlterar: { "t.anew_entities.display_name": { descricao: "Nome do cliente (negocios.entity_id); entra nas regras de teste/demo pelo texto. A «equipa interna» já não é por nome: é a regra cliente_colaborador (pelo email)." } } },

  { passo: "5 · retribuição só pelas funções de €/h",
    nosAlterar: {
      "t.pessoas_retribuicoes": { descricao: "Retribuição; não é lida pelas RPCs cg_*: só entra pelo €/h calculado nas funções do RH." },
      "f.fn_rh_custo_hora_pessoa_em_det": { descricao: "€/h da pessoa numa data e a origem: retribuição em vigor → salário do cargo técnico → null." },
    },
    arestasRemover: [["t.pessoas_retribuicoes", "x.snap.pessoas"], ["t.pessoas_retribuicoes", "i.com.custo"]],
    arestasNovas: [
      ["t.pessoas_retribuicoes", "f.fn_rh_custo_hora_pessoa_em_det", "retribuição em vigor na data"],
      ["t.pessoas_retribuicoes", "f.fn_rh_custo_hora_pessoa", "retribuição em vigor hoje"],
      ["t.hr_cargos", "f.fn_rh_custo_hora_pessoa_em_det", "salário do cargo técnico (sem retribuição)"],
    ],
    arestasRotulo: [["f.fn_rh_custo_hora_pessoa_em_det", "x.snap.pessoas", "cg_ler_base.sA.pessoas · lateral fn_rh_custo_hora_pessoa_em_det(org, pessoa, current_date): custo_hora e origem, só com ret"]] },

  { passo: "6 · pessoas_vinculos: horas/semana no sA; tipo e fim de contrato no 07",
    nosAlterar: { "t.pessoas_vinculos": { nome: "pessoas_vinculos (horas_semanais_equivalentes, tipo_contrato, regime, data_fim)" } },
    arestasRotulo: [
      ["t.pessoas_vinculos", "x.snap.pessoas", "cg_ler_base.sA.pessoas[].horas_semana · só horas_semanais_equivalentes (vínculo ativo primeiro, o mais recente)"],
      ["t.pessoas_vinculos", "x.extra.07", 'cg_ler_operacao."07" · vínculo em vigor: tipo_contrato, regime, data_fim, periodo_experimental_ate'],
    ] },

  { passo: "7 · cargo da pessoa pelo cargo em vigor",
    nosNovos: [no("f.fn_rh_pessoa_cargo_vigente", "fonte", "rpc", "fn_rh_pessoa_cargo_vigente(pessoa uuid, data date)", "RH", "Cargo em vigor da pessoa numa data (pessoas_cargos valido_de/valido_ate).")],
    arestasRemover: [["t.hr_cargos", "x.snap.pessoas"]],
    arestasNovas: [
      ["t.hr_cargos", "f.fn_rh_pessoa_cargo_vigente", "pessoas_cargos em vigor → cargo_id"],
      ["f.fn_rh_pessoa_cargo_vigente", "x.snap.pessoas", "cg_ler_base.sA.pessoas[].cargo = hr_cargos.nome do cargo em vigor (current_date)"],
    ] },

  { passo: "8 · filtros de quotes (fluxo_emylia) e purchase_orders (contract só no sB)",
    nosAlterar: {
      "t.quotes": { nome: "quotes", descricao: "Versões de orçamento. As leituras cg_* só contam o fluxo Emylia (fluxo_emylia): sB orcamentos[], gantt orc, funil 01 e propostas 03.",
        filtros: "organization_id = organização aberta · deleted_at is null · fluxo_emylia (sB, gantt, 01, 03)" },
      "t.purchase_orders": { nome: "purchase_orders (source_type, source_id, status, total_value)",
        descricao: "Encomendas a fornecedor. sB: só source_type='contract' (POs da EC, por contrato); 06 (cg_ler_compras): todas.", filtros: "organization_id = organização aberta · deleted_at is null" },
      "t.client_contracts": { nome: "client_contracts (negocio_id, quote_id, replaced_by_contract_id)",
        descricao: "Contrato do negócio e EC; o da venda direta liga pelo quote_id; o substituído tem replaced_by_contract_id." },
    },
    arestasRotulo: [["t.purchase_orders", "x.extra.06", 'cg_ler_compras."06" · todas as POs da organização (deleted_at is null), sem filtro de source_type']] },

  { passo: "9 · itens das POs no sB: só recebido e contagem",
    arestasRotulo: [["t.purchase_order_items", "x.snap.ct.pos", "cg_ler_base.sB CTE po · só received_quantity × unit_price (recebido_valor) e count(*) (itens)"]] },

  { passo: "10 · montarGrafo é uma regra (TS), copiada em SQL no bloco 11",
    nosAlterar: { "f.montarGrafo": { tipo: "regra", nome: "montarGrafo() (src/emylia/cerebro/grafoConhecimento.ts)",
      descricao: "Regra em TS (grafoConhecimento.ts) sobre olyvia_conhecimento; copiada em SQL no bloco 11 de cg_ler_agentes." } },
    arestasRotulo: [["f.montarGrafo", "x.extra.11", 'cg_ler_agentes."11" · a mesma regra de montarGrafo() em SQL']] },

  { passo: "11 · assinatura de fn_rh_custo_hora_cargo_em",
    nosAlterar: { "f.fn_rh_custo_hora_cargo_em": { nome: "fn_rh_custo_hora_cargo_em(org uuid, cargo uuid, data date, horas_semana numeric)",
      descricao: "€/h de um cargo numa data; o 4.º argumento (horas/semana) vai a null no sA." } },
    arestasRotulo: [["f.fn_rh_custo_hora_cargo_em", "x.snap.cargos", "cg_ler_base.sA.cargos · fn_rh_custo_hora_cargo_em(org, cargo, current_date, null), só com ret"]] },

  { passo: "12 · sem arestas fonte → indicador: passam pela extração respetiva",
    arestasRemover: [
      ["t.quotes.accepted_at", "i.tm.cart"], ["t.client_contracts.signature_date", "i.tm.ass"], ["t.client_contracts.ec_emitida_em", "i.tm.ec"],
      ["t.faturas.emitida_em", "i.tm.fat"], ["t.pagamentos", "i.tm.rec"], ["t.ops_obra.iniciada_em", "i.tm.obr"], ["t.negocios.ganho_em", "i.tm.gan"],
      ["t.ops_obra.plano.exec", "i.al.sem_custo_real"],
    ],
    arestasNovas: [
      ["x.snap.fat", "d.tmDados", "faturas[].emitida (faturas válidas)"],
      ["x.snap.fat.pag", "d.tmDados", "pagamentos[].validado (pagamentos validados de faturas válidas)"],
      ["x.snap.obras.emylia", "i.al.sem_custo_real", "tarefas[].envios: só horas e €/h da mão de obra; equipamento, consumíveis e estrutura sem registo"],
      ["x.com", "i.com.custo", "comerciais sem vencimento nem comissões ligados (texto fixo)"],
      ["x.snap.pessoas", "i.com.custo", "a retribuição só sai como €/h (fn_rh_custo_hora_pessoa_em_det); vencimento e comissões por ligar"],
    ],
    // garantia: a fonte continua a chegar ao indicador, passando por uma extração
    caminhos: [
      ["t.quotes.accepted_at", "i.tm.cart"], ["t.client_contracts.signature_date", "i.tm.ass"], ["t.client_contracts.ec_emitida_em", "i.tm.ec"],
      ["t.faturas.emitida_em", "i.tm.fat"], ["t.pagamentos", "i.tm.rec"], ["t.ops_obra.iniciada_em", "i.tm.obr"], ["t.negocios.ganho_em", "i.tm.gan"],
      ["t.ops_obra.plano.exec", "i.al.sem_custo_real"], ["t.pessoas_retribuicoes", "i.com.custo"],
    ] },

  { passo: "13 · regra cliente_colaborador (SQL) em vez da lista EQUIPA_INTERNA",
    nosNovos: [
      no("t.anew_entities.email", "fonte", "coluna", "anew_entities.email", "Negócios", "Email principal do cliente (negocios.entity_id)."),
      no("t.anew_entity_emails", "fonte", "tabela", "anew_entity_emails (entity_id, email)", "Negócios", "Outros emails do cliente."),
      no("t.anew_memberships", "fonte", "tabela", "anew_memberships (user_id, status, role_is_client)", "Negócios", "Contas da organização; conta da equipa = status 'active' e role_is_client não verdadeiro."),
      no("t.anew_users.email", "fonte", "coluna", "anew_users.email", "Negócios", "Email da conta (deleted_at is null)."),
    ],
    arestasNovas: [
      ...FONTES_COLAB.map((f) => [f, "x.snap.negocios", `cg_ler_base.sB cliente_colaborador · ${COLAB}`]),
      ...FONTES_COLAB.flatMap((f) => Object.entries(EXTRAS_INTERNO).map(([x, r]) => [f, x, `${r} · qualidade 'interno' (${COLAB})`])),
    ],
    nosAlterar: {
      "d.motivoNeg": { formula: "fora se (titulo+cliente) ~ /teste/i | /\\bdemo\\b/i | titulo ~ /^[a-z]{4,8}$/ | cliente_colaborador | (q.pf>0 e custo_linhas≤0)",
        nota: "cliente_colaborador vem do SQL (cg_ler_base.sB): o email do cliente é o de uma conta ativa não-cliente da organização. É a mesma regra da qualidade «interno» dos blocos 01, 03, 08, 10 e 11." },
      "d.XQ": { descricao: "Qualidade por número (teste/interno/real) das fontes novas; interno = regra cliente_colaborador." },
    },
    arestasRotulo: [["x.snap.negocios", "d.motivoNeg", "titulo, cliente_colaborador; regex sobre título/cliente e custo do orçamento"]] },

  { passo: "14 · propostas no sB e custo médio nas saídas de stock",
    nosNovos: [
      no("t.proposals", "fonte", "tabela", "proposals (proposal_number, status, value, value_sem_iva, sent_at, accepted_at, signature_image)", "Orçamentos", "Propostas do portal ligadas ao negócio.", { filtros: "deleted_at is null" }),
      no("t.stocks.average_cost", "fonte", "coluna", "stocks.average_cost", "Inventário/Compras", "Custo médio do produto no armazém (quando o movimento não tem unit_cost_at_time)."),
    ],
    arestasNovas: [
      ["t.proposals", "x.snap.negocios", "cg_ler_base.sB propostas[] · proposals do negócio, deleted_at is null"],
      ["t.proposals", "x.extra.04", 'cg_ler_operacao."04" aceitacao_otp · propostas OTP (signature_image) e aceites'],
      ["t.stocks.average_cost", "x.snap.ct.saidas", "cg_ler_base.sB CTE sm · coalesce(unit_cost_at_time, stocks.average_cost do produto no armazém, 0)"],
      ["t.stocks", "x.snap.warehouses", "cg_ler_base.sA.warehouses · stock_linhas, stock_valor, stock_sem_custo"],
    ] },

  { passo: "15 · €/h a null sem permissão",
    nosAlterar: { "i.al.pessoas_sem_ch": { descricao: "Sem retribuição nem cargo técnico — ou sem a permissão hr.pessoas.retribuicao.view (o €/h vem a null para todos)." } } },

  { passo: "16 · extrações usadas no ecrã ligadas ao que mostram",
    arestasNovas: [
      ["x.snap.obra_ids", "d.M.negs.frac", "n.obras[0]: 1.ª obra do negócio"],
      ["x.snap.obra_ids", "d.M.negs.desvioMO", "n.obras[0]: 1.ª obra do negócio"],
      ["x.snap.cargos", "i.pes.ch_medio", "Pessoas · «Como se faz o €/h» · €/h por cargo (chSim)"],
      ["x.snap.warehouses", "i.eq.kpis", "Equipamentos · «Com armazém»: armazéns disponíveis"],
      ["x.snap.adendas", "i.neg.tabela", "detalhe do negócio · Adendas"],
      ["x.snap.adendas", "i.an.detalhe_negocio", "adendas[] (numero, estado, total)"],
      ["x.snap.ct.saidas", "i.neg.tabela", "detalhe do negócio · contrato: unidades saídas de stock"],
    ] },

  { passo: "17 · derivados com as regras de 30/11",
    nosNovos: [no("d.prevDaProposta", "derivado", "variavel", "prevDaProposta(o.pl) → t.hPrev / t.moPrev", null,
      "Previsto da obra pela proposta, como o Estúdio da obra (src/emylia/estudioObra/custoObra.ts).",
      { formula: "horas e mão de obra das linhas de serviço da proposta (gantt orc.linhas) repartidas pelas tarefas do plano que as fazem (svcs ↔ chave); correções, tarefas novas e de adenda = 0; demolição sem serviço = horas do orçamento × €/h do ofício; sem proposta no plano: null (fica o plano)" })],
    nosAlterar: {
      "d.n.q": { formula: "entre os aceites sem adenda, o de versão mais alta → senão orcamento_principal_id (montarDados.principal) → senão o 1.º sem adenda" },
      "d.n.etapa": { formula: "'perdido' se perdido ou anulado (negFora) | 'obra' se ∃ contrato não substituído com ec e ec_emitida_em | 'assinar' se q aceite | 'proposta' se enviado | 'rascunho' | 'sem'" },
      "d.contratado": { formula: "Σ ct.total dos contratos sem adenda assinados (ctAss: signed | assinado | active), sem os substituídos; a adenda tem as suas faturas à parte" },
      "d.motivoFat": { formula: "fora se estado = 'anulada' | numero ~ /teste/i | numero não ~ /^(FT|FR|FS|NC)\\s?\\d{4}\\//i" },
      "d.n.faturado": { formula: "faturado = Σ total das faturas válidas; recebido = Σ pagoVal das faturas válidas sem adenda; recebidoAd = o das faturas de adenda (à parte)" },
      "d.n.pos": { formula: "POs de todos os contratos (n.ctTodos, também os substituídos), sem canceladas; posTot = Σ total; posReceb = Σ recebido_valor" },
      "d.TODAS_POS": { formula: "flatMap(n.pos): só POs de contrato (sB), sem canceladas" },
      "d.CART": { formula: "NEG_OK.filter(!negFora(n) && n.q.estado='aceite' && n.q.c) · negFora = perdido ou anulado" },
      "d.COMS": { formula: "D.comerciais ∪ {n.comercial sem par}; negócio ↔ comercial pelo id da conta (comercial_id = uid, comDe), sem id pelo nome",
        nota: "Ligação pelo id da conta (negocios.assigned_to); só sem id cai no nome." },
      "d.chSim": { formula: "sem simulação: o €/h da BD (o ofício é o do Catálogo); com simulação: recupera V do €/h atual e re-aplica (V×(1+tsu)+máx(seguros,5 %V))/horas; ofício de fonte rh = média das pessoas simuladas" },
      "d.o.hPrev": { formula: "Σ previsto por tarefa: o da proposta (prevDaProposta) quando o plano a tem; senão plano.h_prev ?? minutos_previstos/60. hPlano = horas do plano, à parte" },
      "d.o.hReal": { formula: "hReal = Σ h_real (tarefas com registo); hRem por tarefa = 0 se acabada (feita|validada), senão máx(0, previsto − registado); previsto = o da proposta (prevDaProposta) quando existe" },
      "d.o.desvio": { formula: "só tarefas acabadas com horas: com a proposta, hReal × chReal − mão de obra da proposta (moPrev); sem ela, (hReal − hPrev) × chReal" },
      "d.xc.forn": { formula: "TODAS_POS (só POs de contrato, sem canceladas) por fornecedor, conferidas com Σ extra06.pos_por_estado; partidas por /\\bdemo\\b/i. Se não baterem: extra06.top_fornecedores_valor (só os 10 maiores) com a nota «inclui só os 10 maiores fornecedores»" },
      "d.planoDe": { nome: "montarDados.ts planoDe(id) → o.pl" },
      "i.al.pos_por_receber": { formula: "TODAS_POS.filter(neg.ok && estado≠'received' && não pending/por_aprovar), Σ total" },
      "i.obr.horas_plan": { formula: "Σ o.hPrev (proposta) · plano: Σ o.hPlano; tarefas; pessoas atribuídas" },
      "i.fat.ec": { formula: "Σ ct.total com ec_em (CART; contratos não substituídos)" },
    },
    arestasNovas: [
      ["d.planoDe", "d.prevDaProposta", "o.pl.orc.linhas e tasks[].svcs"],
      ["x.snap.oficios", "d.prevDaProposta", "€/h do ofício (demolição sem serviço)"],
      ["d.prevDaProposta", "d.o.hPrev", "previsto da proposta por tarefa"],
      ["d.prevDaProposta", "d.o.desvio", "mão de obra da proposta (moPrev)"],
      ["x.snap.negocios", "d.CART", "negFora: estado perdido ou anulado_em"],
      ["d.o.ini", "i.obr.tabela", "Gantt: início/fim da obra"],
      ["d.o.ini", "i.an.obras", "inicio da obra"],
    ],
    arestasRotulo: [
      ["x.snap.negocios.comercial", "d.COMS", "ligação pelo id (comercial_id), sem id pelo nome"],
      ["x.com", "d.COMS", "comerciais[].uid / nome"],
      ["d.CART", "d.COMS", "comDe(n): pelo id, sem id pelo nome"],
      ["x.snap.fat", "d.motivoFat", "numero e estado (anulada)"],
    ] },

  { passo: "18 · textos do retrato → leitura em direto",
    nosAlterar: {
      "d.o.atrasadas": { nota: "HOJE = dia da leitura de cg_ler_base (gerado_em, em Lisboa), não o dia de abertura do painel." },
      "d.tmDados": { nota: "HOJE = dia da leitura de cg_ler_base (gerado_em, em Lisboa). «Obras em curso» conta pelo estado; as planeadas com data de início ficam de fora (aviso à parte)." },
      "i.rodape.retratos": { descricao: "Diz de quando são os dados: a leitura em direto de cg_ler_base e as leituras de cg_ler_funil, cg_ler_operacao, cg_ler_compras e cg_ler_agentes.",
        formula: "retratosHtml(): D.meta.gerado_em + D.meta.hora (cg_ler_base.gerado_em, Lisboa); hora de cada leitura extra (D.extra.gerado_em)" },
      "x.extra.11": { descricao: "Grafo do Cérebro anonimizado; montarExtra tira daqui D.extra.qual (qualidade por número, regra cliente_colaborador)." },
      "x.extra.01": { descricao: "Funil dos negócios (qualidade teste/interno/real; interno = regra cliente_colaborador)." },
    } },

  { passo: "19 · sem números do retrato em fórmulas e notas",
    nosAlterar: {
      "d.capMes": { formula: "TEC.length × P.horas_ano ÷ 12 (com o simulador: S.horas)" },
      "i.topo.cap": { formula: "meses contratados por fazer = Σ hRem dos negócios com EC ÷ capMes · + meses aceites por assinar = Σ hRem dos aceites sem EC ÷ capMes · capMes = técnicos × horas_ano ÷ 12 · cor só pelos contratados: verde 3 a 12, amarelo 1,5 a 3 ou mais de 12, vermelho menos de 1,5",
        nota: "Corrigido a 27/11: antes eram todas as horas vendidas (aceites e contratadas, feitas ou não) e a Estrutura dividia por horas_mes." },
      "i.est.taxa": { formula: "Σ mensal ativo ÷ P.horas_mes" },
      "i.est.cobertura": { formula: "Σ hRem com EC ÷ capMes · + Σ hRem dos aceites sem EC ÷ capMes (horas_mes fica só para a taxa de estrutura)", nota: "Corrigido a 27/11 (antes: horas vendidas ÷ horas_mes)." },
      "i.geral.cat.est": { nota: "Estrutura = horas × taxa de estrutura (€/h) congelada no envio da proposta (quote_line_custos.estrutura_un)." },
      "i.topo.margem": { formula: "T.mEac = (Σpf − ΣcustoEac)/Σpf · amarelo se < P.margem_alvo, algum negócio < mínimo da linha ou queda > 1 p.p.; vermelho se < P.margem_minima",
        nota: "Enquanto nenhuma tarefa acabada tiver horas nas obras válidas, a margem esperada é a da proposta." },
      "i.dec.abaixo_alvo": { descricao: "Negócios entre o mínimo da linha e P.margem_alvo." },
      "i.dec.abaixo_minimo": { nota: "Mínimo da linha = cat_margem_linha.margem_minima, senão P.margem_minima." },
      "i.topo.receber": { nota: "Faturas fora da série (ex.: «FT aaaa/TESTE-…») ou anuladas ficam fora mesmo marcadas pagas: o recebido conta só pagamentos validados de faturas válidas sem adenda (motivoFat)." },
      "i.obr.horas_plan": { nota: "Previsto = o da proposta quando o plano a tem (prevDaProposta); as horas do plano aparecem à parte (hPlano). Ambos podem diferir das horas vendidas na carteira." },
      "i.fat.ec": { nota: "Mesmo conjunto do número 3 do Pulso: sem IVA pelo orçamento aceite, com IVA pelos contratos com EC." },
      "i.dec.obras_desvio": { nota: "Só tarefas acabadas entram no desvio." },
      "i.obr.desvio": { nota: "Corrigido a 27/11: só tarefas acabadas (feitas ou validadas) contam." },
      "i.cm.presa": { nota: "Não é o «Aceite sem EC»: são contratos ainda sem assinatura, de todas as qualidades, sem IVA." },
      "i.pulso.estado_geral": { nota: "O círculo segue o pior dos 5 números." },
    },
    arestasRotulo: [["d.TEC", "d.capMes", "técnicos × horas_ano ÷ 12"], ["x.snap.parametros", "d.capMes", "P.horas_ano"]] },

  { passo: "20 · notas «sem nota» partidas",
    nosAlterar: { "i.al.sem_custo_real": { nota: "Auditoria de 27/11 (a confirmar em direto)." }, "i.op.vazios": { nota: "Auditoria de 27/11 (a confirmar em direto)." } } },

  // 11/12 · cartão «Qualidade dos dados» nas Ligações (maquete.js QUAL/qualidadeLigHtml) e a leitura cg_ler_qualidade (migração 20270138610000)
  { passo: "21 · Qualidade dos dados (cg_ler_qualidade e o cartão das Ligações)",
    nosNovos: [
      no("t.hr_processamento_resultados", "fonte", "tabela", "hr_processamento_resultados (periodo_id)", "RH", "Resultados do processamento salarial por pessoa e período.",
        { filtros: "organization_id = organização aberta" }),
      no("x.qualidade", "extracao", "rpc", "cg_ler_qualidade → pessoas_sem_retribuicao {n, tecnicas, escritorio, total}, meses_processados", null,
        "Só contagens (nunca nomes nem valores): pessoas ativas sem retribuição em vigor, técnicas (fn_rh_pessoa_tecnica) e de escritório; períodos distintos processados no RH.",
        { filtros: "pessoas deleted_at is null e (data_saida is null ou ≥ hoje) · retribuição deleted_at is null, valido_de ≤ hoje e (valido_ate is null ou ≥ hoje)", nota: "Leitura secundária (CG_SECUNDARIAS); sem ela o cartão mostra «—» nessas linhas." }),
      no("i.lig.qualidade", "indicador", "indicador", "Qualidade dos dados (QUAL)", "Ligações",
        "Por módulo: contagem, impacto e onde se corrige, para cada verificação que falseia os números do painel. As de contagem 0 ficam em «Sem problemas».",
        { formula: "QUAL(): motivoFat/motivoNeg, Fornecedor Demo nas POs, OBRAS_PLAN_INI, D.saude (cg_ler_saude), D.qual (cg_ler_qualidade), HP.tecnicos[].falta, XD.rh, D.oficios.fonte, D.equip, q.c.n_congeladas, D.par_em_falta, faturas sem vencimento" }),
    ],
    arestasNovas: [
      ["t.pessoas", "x.qualidade", "cg_ler_qualidade · pessoas ativas (deleted_at is null, sem saída)"],
      ["t.pessoas_retribuicoes", "x.qualidade", "cg_ler_qualidade · existe retribuição em vigor (só conta)"],
      ["f.fn_rh_pessoa_tecnica", "x.qualidade", "cg_ler_qualidade · técnica ou escritório"],
      ["t.hr_processamento_resultados", "x.qualidade", "cg_ler_qualidade · count(distinct periodo_id)"],
      ["x.qualidade", "i.lig.qualidade", "D.qual (montarDados.montarQual) · pessoas sem retribuição e meses processados"],
      ["d.motivoFat", "i.lig.qualidade", "faturas de teste (FATS_T)"],
      ["d.motivoNeg", "i.lig.qualidade", "negócios excluídos (NEG_X) por motivo"],
      ["x.snap.fat", "i.lig.qualidade", "faturas válidas sem vencimento"],
      ["x.snap.ct.pos", "i.lig.qualidade", "POs do Fornecedor Demo (/\\bdemo\\b/i no fornecedor)"],
      ["x.snap.obras", "i.lig.qualidade", "obras «planeada» com data de início (OBRAS_PLAN_INI)"],
      ["x.snap.orc.calc", "i.lig.qualidade", "orçamentos sem custo fixado por linha (n_congeladas = 0)"],
      ["x.snap.oficios", "i.lig.qualidade", "ofícios com €/h de referência"],
      ["x.snap.equipamentos", "i.lig.qualidade", "equipamentos ativos sem armazém"],
      ["x.snap.parametros", "i.lig.qualidade", "parâmetros do Catálogo em falta e horas do mês"],
      ["x.snap.estrutura", "i.lig.qualidade", "custos fixos em falta"],
      ["x.extra.07", "i.lig.qualidade", "contratos a termo certo sem data de fim"],
      ["i.com.custo", "i.lig.qualidade", "cg_ler_saude · comerciais sem retribuição e processamento salarial"],
      ["i.cm.taxa_aceitacao", "i.lig.qualidade", "cg_ler_saude · aceites no próprio dia"],
      ["i.op.vazios", "i.lig.qualidade", "cg_ler_saude · módulos sem registos"],
      ["i.al.sem_custo_real", "i.lig.qualidade", "cg_ler_saude · obras em curso sem custo real"],
      ["i.lig.qualidade", "e.geral.etapa", "ligação «Ver tudo o que falseia os números → Ligações»"],
      ["i.lig.qualidade", "e.analista", "diagnostico · verificacoes_de_qualidade"],
    ] },

  // 11/12 · cartão «Prazos das obras» no separador Obras (maquete.js prazoDaObra/prazosObrasHtml) e a leitura cg_ler_prazos (migração 20270138620000)
  { passo: "22 · Prazos das obras (cg_ler_prazos e o cartão das Obras)",
    nosNovos: [
      no("x.prazos", "extracao", "rpc", "cg_ler_prazos → [{negocio_id, proposta, prazo_execucao_dias, inicio_previsto, aceite_em}]", null,
        "Por negócio com obra, a proposta aceite mais recente: só as 2 chaves de proposals.terms, validadas como em lerTermos (inteiro > 0; dia AAAA-MM-DD que existe; senão null).",
        { filtros: "proposals accepted_at is not null e deleted_at is null · negócio com obra (ops_obra.negocio_id, negócio não apagado)", nota: "Leitura secundária (CG_SECUNDARIAS); sem ela o prometido ao cliente mostra «—»." }),
      no("i.obras.prazos", "indicador", "indicador", "Prazos das obras (prazoDaObra)", "Obras",
        "Por obra: fim do orçamento, fim provável, dias úteis de atraso, aceite pelo gestor e prometido ao cliente; total de obras atrasadas.",
        { formula: "em curso: max(0, fim provável − fim do plano) + max(0, derrapagem − fimAceite) (torreObras.ts resumoDaObra; previsaoObra.ts previsao); outros estados: 0 · prometido = inicio_previsto + prazo_execucao_dias dias úteis" }),
    ],
    arestasNovas: [
      ["t.proposals", "x.prazos", "cg_ler_prazos · terms (prazo_execucao_dias, inicio_previsto), proposal_number, accepted_at"],
      ["t.ops_obra.negocio_id", "x.prazos", "cg_ler_prazos · só negócios com obra"],
      ["x.prazos", "i.obras.prazos", "D.prazos (montarDados.montarPrazos) · prometido ao cliente"],
      ["x.gantt", "i.obras.prazos", "o mesmo plano vivo do Gantt (pv): base, fimAceite, inicio, trabalho, tasks[].exec"],
      ["i.obras.prazos", "e.obras", "cartão «Prazos das obras» e bloco «Prazo» na gaveta da obra"],
      ["i.obras.prazos", "e.analista", "obras · dias_uteis_de_atraso, fim_orcamento, fim_provavel, prometido_ao_cliente"],
      ["x.prazos", "i.lig.qualidade", "obras sem prazo prometido na proposta"],
    ] },

  // 11/12 · cartão «Antiguidade das dívidas» no separador Faturação (maquete.js antig/antigHtml), resumo na gaveta «Por receber» e Analista (faturacao). Sem leitura nova.
  { passo: "23 · Antiguidade das dívidas e prazo médio de recebimento (cartão da Faturação)",
    nosNovos: [
      no("i.fat.antiguidade", "indicador", "indicador", "Antiguidade das dívidas e prazo médio de recebimento (antig)", "Faturação",
        "Em dívida por fatura válida, por escalão desde o vencimento (ainda não venceu, 0-30, 31-60, 61-90, > 90 dias, sem vencimento) e por cliente, com as notas de crédito à parte; reconciliação com o «Por receber»; prazo médio de recebimento (12 meses e todo o período) e a tempo / fora de prazo.",
        { formula: "em dívida = f.total − f.pagoVal (> 0,5 €), só fatOk de CART · escalão = dias desde f.venc (vencida: venc < hoje) · por receber = (Σ escalões − Σ ncDe) + (Σ contratado − Σ faturado bruto) + acertos (faturas com total − pago ≤ 0,5 €) · prazo médio = Σ(p.valor × dias de f.emitida a p.validado) ÷ Σ p.valor, pagamentos validados e não recusados" }),
    ],
    arestasNovas: [
      ["x.snap.fat", "i.fat.antiguidade", "vencimento e emissão de cada fatura (escalões e prazo médio)"],
      ["x.snap.fat.pag", "i.fat.antiguidade", "pagamentos validados e não recusados: data de validação e valor (prazo médio de recebimento)"],
      ["d.f.pagoVal", "i.fat.antiguidade", "em dívida = total − pago validado"],
      ["d.motivoFat", "i.fat.antiguidade", "só faturas válidas (as de teste e as anuladas ficam fora)"],
      ["d.n.faturado", "i.fat.antiguidade", "notas de crédito do negócio (coluna à parte) e faturado bruto"],
      ["d.contratado", "i.fat.antiguidade", "contratado ainda por faturar (reconciliação)"],
      ["d.dinheiro", "i.fat.antiguidade", "reconciliação com o «Por receber (contratado)»"],
      ["i.fat.antiguidade", "e.faturacao", "cartão «Antiguidade das dívidas» e resumo por escalão na gaveta «Por receber»"],
      ["i.fat.antiguidade", "e.analista", "faturacao · antiguidade, prazo_medio_recebimento_dias"],
    ] },
];

/* ---- motor das correções (falha se um id não existir) */
const byId = () => new Map(nos.map((n) => [n.id, n]));
const conta = { nosNovos: 0, nosAlterados: 0, camposAlterados: 0, nosRemovidos: 0, arestasNovas: 0, arestasRemovidas: 0, arestasRerrotuladas: 0, rotulosFonteExtracao: 0 };
const falha = (passo, msg) => { throw new Error(`linhagem · passo «${passo}»: ${msg}`); };
const idx = (de, para) => arestas.findIndex((a) => a[0] === de && a[1] === para);

// (1) rótulos fonte → extração
{
  const M = byId();
  for (const k of Object.keys(ROTULO_FONTE_EXTRACAO)) if (!M.has(k)) falha("1", `extração ${k} não existe`);
  arestas = arestas.map((a) => {
    const de = M.get(a[0]), para = M.get(a[1]);
    const como = a[2] || "";
    if (!de || !para || de.camada !== "fonte" || para.camada !== "extracao" || (/cg_ler_/.test(como) && !/\.sql\b|build/.test(como))) return a;
    const r = ROTULO_FONTE_EXTRACAO[a[1]];
    if (!r) falha("1", `sem rótulo para a extração ${a[1]} (aresta ${a[0]} → ${a[1]}: «${a[2]}»)`);
    conta.rotulosFonteExtracao++;
    return [a[0], a[1], r];
  });
}

for (const c of CORRECOES) {
  const P = c.passo;
  for (const n of c.nosNovos || []) {
    if (byId().has(n.id)) falha(P, `o nó ${n.id} já existe`);
    nos.push(n); conta.nosNovos++;
  }
  for (const [id, alt] of Object.entries(c.nosAlterar || {})) {
    const n = byId().get(id);
    if (!n) falha(P, `o nó ${id} não existe`);
    const v = typeof alt === "function" ? alt(n) : alt;
    for (const [k, val] of Object.entries(v)) { if (!(k in n)) falha(P, `campo ${k} desconhecido em ${id}`); if (n[k] !== val) { n[k] = val; conta.camposAlterados++; } }
    conta.nosAlterados++;
  }
  for (const [de, para] of c.arestasRemover || []) {
    const i = idx(de, para);
    if (i < 0) falha(P, `a aresta ${de} → ${para} não existe`);
    arestas.splice(i, 1); conta.arestasRemovidas++;
  }
  for (const [de, para, como] of c.arestasNovas || []) {
    const M = byId();
    if (!M.has(de) || !M.has(para)) falha(P, `aresta nova ${de} → ${para}: nó em falta`);
    if (idx(de, para) >= 0) falha(P, `a aresta ${de} → ${para} já existe`);
    arestas.push([de, para, como]); conta.arestasNovas++;
  }
  for (const [de, para, como] of c.arestasRotulo || []) {
    const i = idx(de, para);
    if (i < 0) falha(P, `a aresta ${de} → ${para} não existe (para mudar o rótulo)`);
    arestas[i] = [de, para, como]; conta.arestasRerrotuladas++;
  }
  for (const id of c.nosRemover || []) {
    const i = nos.findIndex((n) => n.id === id);
    if (i < 0) falha(P, `o nó ${id} não existe (para remover)`);
    if (arestas.some((a) => a[0] === id || a[1] === id)) falha(P, `o nó ${id} ainda tem arestas`);
    nos.splice(i, 1); conta.nosRemovidos++;
  }
  // caminho fonte → … → indicador, a passar por uma extração
  for (const [f, ind] of c.caminhos || []) {
    const M = byId(), vis = new Set(), fila = [[f, false]];
    let ok = false;
    while (fila.length && !ok) {
      const [x, viaX] = fila.shift();
      for (const a of arestas) if (a[0] === x) {
        const via = viaX || M.get(a[1]).camada === "extracao", k = a[1] + "|" + via;
        if (a[1] === ind && via) { ok = true; break; }
        if (!vis.has(k)) { vis.add(k); fila.push([a[1], via]); }
      }
    }
    if (!ok) falha(P, `${f} já não chega a ${ind} por uma extração`);
  }
}

/* ================================================================================================
   PROCESSO (30/11/2026, passo final) — a camada «processo»: o funcionamento da empresa, quem escreve onde.
   Lê src/emylia/controloGestao/processo.json (etapas e automações levantadas do código, com ficheiro:linha).
   - nós camada "processo": ids p.* (tipo "etapa") e a.* (tipo "automacao"); o «estado» do processo.json (estado resultante)
     fica em `resultado`, porque `estado` é a saúde do nó (ok, suspeito…) em todo o mapa;
   - arestas processo → fonte (tipo "escreve") por cada `escreve`: t.<tabela>.<coluna> → senão o nó equivalente (EQUIV) →
     senão o prefixo mais longo que exista (t.<tabela>) → senão cria t.<tabela> (módulo em MOD_NOVAS);
   - arestas processo → processo: «seguinte» (etapa → etapa) e «dispara» (etapa → automação, quando o nome da automação
     aparece no que dispara a etapa); AUTO_EXTRA para as automações que não escrevem (guarda / lembrete).
   As arestas do processo levam um 4.º campo com o tipo; as outras continuam com 3.
   ================================================================================================ */
const PROC = JSON.parse(fs.readFileSync(path.join(__dirname, "../../src/emylia/controloGestao/processo.json"), "utf8"));
const conta2 = { nosProcesso: 0, fontesNovas: 0, escreve: 0, seguinte: 0, dispara: 0, extra: 0 };
{
  // escrita → nó fonte que já existe com outro id (o mesmo sítio na base)
  const EQUIV = {
    "client_portal_users": "t.client_portal", "client_portal_documents": "t.client_portal",
    "supplier_po_publications": "t.supplier_portal",
    "ops_obra.imprevistos": "t.ops_obra.posobra", "ops_obra.auto": "t.ops_obra.posobra",
  };
  // módulo das tabelas que passam a ser fonte só por serem escritas pelo processo
  const MOD_NOVAS = {
    entity_interactions: "Negócios", levantamentos: "Negócios", levantamento_linhas: "Negócios", anew_leads: "Negócios",
    schedule_item_assignees: "Agenda", quote_sends: "Orçamentos",
    client_contract_pedidos: "Contratos/EC", client_contract_clausulas: "Contratos/EC", contract_sends: "Contratos/EC",
    sms_otp_codes: "Portal", negocio_respostas_cliente: "Portal", negocio_vista_cliente: "Portal",
    negocio_rececao_cliente: "Obras", supplier_delivery_notes: "Inventário/Compras", receiving_scans: "Inventário/Compras",
    workflow_execution_log: "Operação", scheduled_emails: "Operação", entity_audit_log: "Operação",
  };
  // automações que não escrevem nada: ligação explícita (e com o porquê)
  const AUTO_EXTRA = {
    "a.trg.so_portal": [["t.quotes.estado", "guarda", "recusa aceitar o orçamento fora do portal (42501)"], ["t.client_contracts.status", "guarda", "recusa assinar o contrato fora do portal (42501)"]],
    "a.cron.sms": [["p.neg.fase1.marcar_visita", "lembra", "lembrete por SMS da visita marcada (a edge function process-scheduled-sms não existe)"]],
  };
  const txt = (v, onde) => semCli(v == null || v === "" ? null : String(v), onde);
  const M = byId();
  const ids = new Set([...PROC.etapas, ...PROC.automacoes].map((x) => x.id));
  if (ids.size !== PROC.etapas.length + PROC.automacoes.length) throw new Error("processo: ids repetidos");
  for (const id of ids) if (M.has(id)) throw new Error("processo: o id já existe na linhagem: " + id);
  const base = (x, tipo) => ({ id: x.id, camada: "processo", tipo, nome: txt(x.nome, x.id), filtros: null, formula: null, nota: null, valor_painel: null, valor_hoje: null, estado: "ok", sql_verificacao: null });
  for (const e of PROC.etapas) {
    nos.push({ ...base(e, "etapa"), modulo: e.modulo, descricao: txt(e.descricao, e.id + ".descricao"), fase: e.fase ?? null,
      dispara: (e.dispara || []).map((d) => ({ tipo: d.tipo, nome: txt(d.nome, e.id), onde: txt(d.onde, e.id) })), escreve: e.escreve || [],
      resultado: txt(e.estado, e.id + ".estado"), permissao: txt(e.permissao, e.id + ".permissao"), seguinte: e.seguinte || [], variantes: txt(e.variantes, e.id + ".variantes") });
    conta2.nosProcesso++;
  }
  for (const a of PROC.automacoes) {
    nos.push({ ...base(a, "automacao"), modulo: "Automações", descricao: txt(a.faz, a.id + ".faz"), escreve: a.escreve || [], quando: txt(a.quando, a.id + ".quando"), onde: txt(a.onde, a.id + ".onde") });
    conta2.nosProcesso++;
  }
  // processo → fonte
  const alvo = (w) => {
    if (EQUIV[w]) return EQUIV[w];
    const p = w.split(".");
    for (let k = p.length; k >= 1; k--) { const id = "t." + p.slice(0, k).join("."); if (byId().has(id)) return id; }
    const tab = p[0];
    if (!MOD_NOVAS[tab]) throw new Error(`processo: a tabela ${tab} é escrita mas não tem nó fonte nem módulo em MOD_NOVAS`);
    nos.push(no("t." + tab, "fonte", "tabela", tab, MOD_NOVAS[tab], `Tabela escrita pelo processo (${tab}); não é lida pelas RPCs cg_*.`, { filtros: "organization_id = organização aberta" }));
    conta2.fontesNovas++;
    return "t." + tab;
  };
  for (const x of [...PROC.etapas, ...PROC.automacoes]) {
    const G = new Map();
    for (const w of x.escreve || []) { const t = alvo(w); if (!G.has(t)) G.set(t, []); G.get(t).push(w); }
    for (const [t, ws] of G) { arestas.push([x.id, t, "escreve " + ws.join(", "), "escreve"]); conta2.escreve++; }
    for (const [para, tipo, como] of AUTO_EXTRA[x.id] || []) {
      if (!byId().has(para)) throw new Error(`processo: ${x.id} → ${para}: nó em falta`);
      arestas.push([x.id, para, como, tipo]); conta2.extra++;
    }
  }
  // etapa → etapa (seguinte)
  for (const e of PROC.etapas) for (const s of e.seguinte || []) {
    if (!ids.has(s)) throw new Error(`processo: ${e.id} → seguinte ${s} não existe`);
    arestas.push([e.id, s, "seguinte", "seguinte"]); conta2.seguinte++;
  }
  // etapa → automação (o nome da automação aparece no que dispara a etapa)
  for (const a of PROC.automacoes) {
    const toks = String(a.nome).split(/\s*(?:\/|,|\(|\))\s*/).map((s) => s.trim()).filter((s) => s.length >= 8 && /^[a-z0-9_\-]+$/.test(s));
    for (const e of PROC.etapas) {
      const d = (e.dispara || []).find((d) => toks.some((t) => String(d.nome).includes(t)));
      if (d && idx(e.id, a.id) < 0) { arestas.push([e.id, a.id, `dispara · ${d.tipo}: ${d.nome}`, "dispara"]); conta2.dispara++; }
    }
  }
}

/* ---- garantias finais (as mesmas do teste linhagem.test.ts) */
{
  const M = byId(), cam = (id) => M.get(id).camada;
  const mal = arestas.filter((a) => !M.has(a[0]) || !M.has(a[1]));
  if (mal.length) throw new Error("linhagem: arestas para nós que não existem: " + JSON.stringify(mal.slice(0, 5)));
  const vistos = new Set();
  for (const a of arestas) { const k = a[0] + "→" + a[1]; if (vistos.has(k)) throw new Error("linhagem: aresta repetida " + k); vistos.add(k); }
  const fi = arestas.filter((a) => cam(a[0]) === "fonte" && cam(a[1]) === "indicador");
  if (fi.length) throw new Error("linhagem: arestas fonte → indicador diretas: " + JSON.stringify(fi));
  const velho = arestas.filter((a) => /\.sql\b|build\.py|build planoDe|dados\/extra/.test(a[2] || ""));
  if (velho.length) throw new Error("linhagem: rótulos ainda citam ficheiros da maquete: " + JSON.stringify(velho.slice(0, 5)));
  const semRpc = nos.filter((n) => n.camada === "extracao" && !/cg_ler_/.test(n.nome || ""));
  if (semRpc.length) throw new Error("linhagem: extrações sem cg_ler_: " + semRpc.map((n) => n.id).join(", "));
  const ent = new Map(nos.map((n) => [n.id, []]));
  arestas.forEach((a) => ent.get(a[1]).push(a[0]));
  const chegaFonte = (id) => { const vis = new Set([id]), p = [id]; while (p.length) { const x = p.pop(); if (cam(x) === "fonte") return true; for (const y of ent.get(x)) if (!vis.has(y)) { vis.add(y); p.push(y); } } return false; };
  const orf = nos.filter((n) => n.camada === "indicador" && !chegaFonte(n.id));
  if (orf.length) throw new Error("linhagem: indicadores sem fonte: " + orf.map((n) => n.id).join(", "));
  // processo: só liga a fontes ou a outro nó do processo; e todo o nó do processo liga a uma fonte ou a outra etapa
  const pm = arestas.filter((a) => cam(a[0]) === "processo" && !["fonte", "processo"].includes(cam(a[1])) || cam(a[1]) === "processo" && cam(a[0]) !== "processo");
  if (pm.length) throw new Error("linhagem: arestas do processo fora de fonte/processo: " + JSON.stringify(pm.slice(0, 5)));
  const soltos = nos.filter((n) => n.camada === "processo" && !arestas.some((a) => (a[0] === n.id && ["fonte", "processo"].includes(cam(a[1]))) || (a[1] === n.id && cam(a[0]) === "processo")));
  if (soltos.length) throw new Error("linhagem: nós do processo sem ligação: " + soltos.map((n) => n.id).join(", "));
}

// 30/11 (passo final): (a) notas com números do retrato de 27/11 saem — os números certos são os do ecrã e os da Saúde em direto
// (cg_ler_saude, aplicada em montarDados.aplicarSaude); (b) sql_verificacao fica vazio: os ficheiros linhagem/sql da maquete têm a
// regra antiga com nomes de pessoas e não estão na app.
const NOTAS_DO_RETRATO = ["i.fat.excluidas", "i.op.avisos", "i.an.detalhe_negocio", "i.tm.obr", "i.cm.taxa_aceitacao", "i.com.custo", "i.op.compras"];
for (const id of NOTAS_DO_RETRATO) {
  const n = nos.find((x) => x.id === id);
  if (!n) throw new Error("linhagem: nó a limpar não existe: " + id);
  n.nota = null;
}
for (const n of nos) n.sql_verificacao = null;

// 30/11 (o Rafael): as comunicações falhadas saem do painel — o CEO não controla isso e já existe Definições › Falhas de envio.
// Saem os dois indicadores da Operação e o cálculo deles, com as suas ligações; as fontes (email_logs, avisos ao cliente) ficam.
{
  const FORA = ["i.op.emails", "i.op.avisos", "d.xc.mail"];
  for (const id of FORA) if (!nos.some((n) => n.id === id)) throw new Error("linhagem: nó a retirar não existe: " + id);
  for (let i = arestas.length - 1; i >= 0; i--) if (FORA.includes(arestas[i][0]) || FORA.includes(arestas[i][1])) arestas.splice(i, 1);
  for (const id of FORA) nos.splice(nos.findIndex((n) => n.id === id), 1);
  const ent = new Map(nos.map((n) => [n.id, []]));
  arestas.forEach((a) => ent.get(a[1]).push(a[0]));
  const cam = new Map(nos.map((n) => [n.id, n.camada]));
  const chega = (id) => { const vis = new Set([id]), p = [id]; while (p.length) { const x = p.pop(); if (cam.get(x) === "fonte") return true; for (const y of ent.get(x)) if (!vis.has(y)) { vis.add(y); p.push(y); } } return false; };
  const orf = nos.filter((n) => n.camada === "indicador" && !chega(n.id));
  if (orf.length) throw new Error("linhagem: indicadores sem fonte depois de retirar as comunicações: " + orf.map((n) => n.id).join(", "));
}

// 30/11 (nomes para o CEO): registos, leituras, cálculos e automações passam a ter nome e explicação em português de gestão
// (nomes-ceo.json). O nome e a descrição técnicos ficam em «tecnico» / «tecnico_desc», na parte «Para técnicos» da ficha.
{
  const NOMES = JSON.parse(fs.readFileSync(path.join(__dirname, "nomes-ceo.json"), "utf8"));
  const precisa = (n) => ["fonte", "extracao", "derivado"].includes(n.camada) || n.tipo === "automacao";
  const falta = nos.filter((n) => precisa(n) && !NOMES[n.id]).map((n) => n.id);
  if (falta.length) throw new Error("linhagem: pontos sem nome para o CEO em nomes-ceo.json: " + falta.join(", "));
  const sobra = Object.keys(NOMES).filter((id) => !nos.some((n) => n.id === id));
  if (sobra.length) throw new Error("linhagem: nomes-ceo.json tem pontos que já não existem: " + sobra.join(", "));
  for (const n of nos) {
    const c = NOMES[n.id]; if (!c) continue;
    if (!c.nome || !c.oque) throw new Error("linhagem: nome ou explicação vazios em " + n.id);
    n.tecnico = n.nome; n.tecnico_desc = n.descricao;
    n.nome = semCli(c.nome, n.id + ".nome"); n.descricao = semCli(c.oque, n.id + ".descricao");
  }
  for (const n of nos.filter((x) => NOMES[x.id])) {
    const k = n.nome.toLowerCase();
    const outro = nos.find((x) => x !== n && String(x.nome).toLowerCase() === k);
    if (outro) throw new Error(`linhagem: nome repetido «${n.nome}» em ${n.id} e ${outro.id}`);
  }
}

// 11/12: «orçamentado», nunca «orçado» (regra do painel; o linhagem.app.json em git já estava assim, corrigido à mão a 09/12)
{
  const orc = (v) => (typeof v === "string" ? v.replace(/\borçad(o|a|os|as)\b/g, "orçamentad$1") : v);
  for (const n of nos) for (const k of Object.keys(n)) n[k] = orc(n[k]);
  arestas = arestas.map((a) => a.map(orc));
}

const gerado_de = `Gerado a ${DATA_CORRECOES} por scripts/controlo-gestao/preparar-linhagem.cjs a partir do mapa auditado da maquete (vault/gestao-geral/v2/linhagem/linhagem.json, auditoria de 27/11), com as correções de ${DATA_CORRECOES} conferidas com as RPCs cg_ler_* (migrações 20270131100000, 20270131200000 e 20270131600000), montarDados.ts e maquete.js.`;
const txt = JSON.stringify({ gerado_de, nos, arestas });
// «montarSnapshot» é a função de montarDados.ts (não o retrato): é a única forma permitida
if (/(?<!montar)snapshot|Mudelar|salario|valor_base|SENSIVEL/i.test(txt)) {
  const m = txt.match(/.{0,60}((?<!montar)snapshot|Mudelar|salario|valor_base|SENSIVEL).{0,60}/i);
  throw new Error("linhagem ainda com texto da maquete ou sensível: " + (m && m[0]));
}
const OUT = path.join(__dirname, "../../src/emylia/controloGestao/linhagem.app.json");
fs.writeFileSync(OUT, JSON.stringify({ gerado_de, nos, arestas }));
console.log("ok", nos.length, "nós", arestas.length, "arestas · correções:", JSON.stringify(conta), "· processo:", JSON.stringify(conta2));
