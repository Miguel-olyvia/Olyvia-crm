import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 09/12 · lote 1 de correções do Controlo de Gestão: privacidade do Analista (custos por pessoa), adendas no contratado e à parte
// nos custos, notas de crédito, parâmetros do Catálogo em falta e €/h médio dos técnicos.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const calc = (pf: number, custo: number, mat = 0, horas = 10) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: custo - mat, custo_materiais: mat, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas });
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [{ id: "of1", nome: "Eletricista", fonte: "rh", n: 2, nomes: ["A", "B"], custo_hora: 18, ativo: true }, { id: "of2", nome: "Pedreiro", fonte: "rh", n: 3, nomes: ["C", "D", "E"], custo_hora: 15, ativo: true }],
    pessoas: [
      { id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" },
      { id: "p2", nome: "Tiago Reis", cargo: "Ajudante", oficios: ["Pedreiro"], tecnica: true, custo_hora: null, custo_hora_origem: null, estado: "ativo" },
    ],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    { id: "n1", numero: 1, titulo: "Casa de banho", cliente: "Carla Nunes", cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", obra_ids: ["ob1"],
      orcamentos: [{ id: "q1", versao: 1, estado: "aceite", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite: "2026-11-03T10:00:00Z", preco_final: 1000, total_com_iva: 1230, calc: calc(1000, 700, 300) }],
      contratos: [
        { id: "c1", numero: "CT-1", estado: "signed", assinado: "2026-11-04", ec: "EC-1", ec_emitida_em: "2026-11-05", total: 1230, total_sem_iva: 1000, adenda: false,
          pos: [{ numero: "PO-1", data: "2026-11-06", estado: "received", fornecedor: "F", total: 300, recebido_valor: 300 }] },
        // contrato da adenda: rascunho, valor 0 (como na Mudelar); as POs dele não são desvio do principal
        { id: "c2", numero: "CT-1-A", estado: "draft", total: 0, total_sem_iva: 0, adenda: true,
          pos: [{ numero: "PO-A", data: "2026-11-20", estado: "received", fornecedor: "F", total: 80, recebido_valor: 80 }] },
      ],
      adendas: [
        { numero: 1, estado: "assinada", total: 200, total_com_iva: 246, assinada: "2026-11-17T11:32:00Z", custo_linhas: 150, horas: 5 },
        { numero: 2, estado: "anulada", total: 100, total_com_iva: 123, assinada: null, custo_linhas: 70, horas: 2 },
      ],
      faturas: [
        { numero: "FT 2026/1", estado: "emitida", emitida: "2026-11-05", vencimento: "2026-12-30", total: 1230, base_materiais: 1000, base_mao_obra: 0, iva: 230, pagamentos: [{ valor: 1230, validado: "2026-11-10T09:00:00Z" }] },
        { numero: "FT 2026/2", estado: "emitida", emitida: "2026-11-18", vencimento: "2026-12-30", total: 246, base_materiais: 200, base_mao_obra: 0, iva: 46, adenda: true, pagamentos: [{ valor: 100, validado: "2026-11-20T09:00:00Z" }] },
      ],
      nc: [{ numero: "NC 2026/1", valor: 100, motivo: "Desconto acordado", data: "2026-12-05" }, { numero: "NC 2026/2", valor: null, motivo: "Por fechar", data: "2026-12-06" }] },
  ],
  sC: [{ id: "ob1", codigo: "OB-0001", estado: "em_curso", titulo: "Casa de banho", negocio_id: "n1", negocio_numero: 1, iniciada_em: "2026-11-10T08:00:00Z", fases: [],
    emylia: { plano_estado: "aprovado", tarefas: [
      { nome: "Pintura", fase: 3, h_prev: 2, h_real: 3, ch: 20, oficio: "Pedreiro", tecnico: "Lucas Andrade", exec_estado: "feita", envios: [] },
      { nome: "Revestimento de parede (adenda AD 2026/1-1)", fase: 3, h_prev: 3, h_real: 5, ch: 20, oficio: "Pedreiro", tecnico: "Lucas Andrade", exec_estado: "feita", envios: [] },
    ] } }],
  gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

type Msg = { role: string; content: string };
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };
type R = { dados: Record<string, J>; sem_registo: string[] };
let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (_input: Msg[], o: { tools?: Ferr[] }) => { if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: "Feito." }; },
    user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function montar(b: J = base(), hash = "") {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(b as BaseCG, {}, null), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(80);
  return raiz;
}
/** corre uma ferramenta do Analista e devolve o resultado tal como vai ao modelo (depois de anLimpa) */
async function ferramenta(nome: string, i: Record<string, unknown> = {}, b: J = base()) {
  const raiz = await montar(b); let r: R | null = null;
  aoPerguntar = async (tools) => { const t = tools.find((x) => x.name === nome); expect(t, nome).toBeTruthy(); r = await t!.execute(i, {}) as R; };
  if (raiz.querySelector<HTMLElement>("#an")!.hidden) raiz.querySelector<HTMLButtonElement>("#anBtn")!.click();
  raiz.querySelector<HTMLTextAreaElement>("#anQ")!.value = "pergunta";
  raiz.querySelector<HTMLFormElement>("#anF")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await espera(80);
  return r as unknown as R;
}
const e = (v: number) => new RegExp(`^${String(v).replace(/\B(?=(\d{3})+(?!\d))/g, "\\s?")}\\s?€$`);

beforeEach(() => { aoPerguntar = null; sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("A2 · privacidade: custos por pessoa nunca vão ao modelo", () => {
  const comBase = (custos: (number | null)[]) => {
    const b = base();
    b.q3.comerciais_org = custos.map((c, k) => ({ pessoa: `c${k}`, nome: `Comercial ${k}`, cargo: "Comercial", anew_user: `u${k}`, custo_visivel: true, custo_mes: c }));
    b.q3.neg = [{ numero: 1, assigned_to: "u0" }];
    return b;
  };
  it("comerciais: sem custo_mes por pessoa; com menos de 3 comerciais com custo nem o total vai", async () => {
    const r = await ferramenta("comerciais", {}, comBase([1503.17, 1777.5, null]));
    const t = JSON.stringify(r);
    expect(t).not.toContain("custo_mes");
    expect(t).not.toMatch(/1\s?503|1\s?504|1\s?777|1\s?778|3\s?280|3\s?281/);
    expect(String(r.dados.custo_equipa_comercial)).toMatch(/oculto ao Analista: só 2 pessoas com custo/);
  });
  it("comerciais: com 3 ou mais comerciais com custo vai só o total da equipa", async () => {
    const r = await ferramenta("comerciais", {}, comBase([1000, 1100, 1200]));
    const t = JSON.stringify(r);
    expect(t).not.toContain("custo_mes");
    expect(t).not.toMatch(/1\s?100|1\s?200/);
    expect(r.dados.custo_equipa_comercial.mensal).toMatch(e(3300));
    expect(r.dados.custo_equipa_comercial.comerciais_com_custo).toBe(3);
  });
  it("recursos: €/h de ofício com menos de 3 pessoas e o pessoal de escritório com menos de 3 salários ficam ocultos", async () => {
    const b = base();
    b.sA.estrutura.push({ nome: "Pessoal de escritório", mensal: 2500, ativo: true, categoria: "Pessoal não operacional", origem: "rh" });
    b.sA.pessoal_escritorio = { mensal: 2500, pessoas: 2, com_salario: 2, sem_salario: [] };
    const r = await ferramenta("recursos", { area: "todas" }, b);
    const t = JSON.stringify(r);
    expect(t).not.toContain("custo_mes");
    expect(t).not.toMatch(/2\s?500/);
    const of = r.dados.pessoas.oficios as { oficio: string; custo_hora: string }[];
    expect(of.find((o) => o.oficio === "Eletricista")!.custo_hora).toMatch(/^oculto/);
    expect(of.find((o) => o.oficio === "Pedreiro")!.custo_hora).toMatch(/15,00\s?€\/h/);
    const rh = (r.dados.estrutura.linhas as { origem: string | null; mensal: string }[]).find((l) => l.origem === "RH")!;
    expect(rh.mensal).toMatch(/^oculto ao Analista/);
  });
  it("explicar_desvio: por tarefa vão as horas e o desvio, não o custo real (horas × €/h de quem a fez)", async () => {
    const fonte = readFileSync(resolve(__dirname, "maquete/maquete.js"), "utf8");
    const linha = fonte.split(String.fromCharCode(10)).find((l) => l.includes("tarefas_que_mais_pesam:"))!;
    expect(linha).toContain("horas_reais");
    expect(linha).not.toContain("custo_real");
    expect(linha).not.toContain("custo_previsto");
  });
});

describe("A6 · adendas: no contratado e à parte nos custos", () => {
  it("as adendas assinadas contam no contratado pelo valor da adenda (o contrato da adenda está em rascunho)", async () => {
    const r = await ferramenta("detalhe_negocio", { numero: 1 });
    const d = r.dados;
    expect(d.dinheiro_com_iva.contratado).toMatch(e(1476)); // 1230 + 246 (a anulada não conta)
    expect(d.dinheiro_com_iva.dos_quais_adendas_assinadas).toMatch(e(246));
    // POs: a da adenda (80 €) fica à parte; materiais do principal 300 € contra 300 € orçamentados → nada acima
    expect(d.compras.do_orcamento_principal).toMatch(e(300));
    expect(d.compras.das_adendas).toMatch(e(80));
    expect(d.esperado_no_fim.materiais_acima_do_orcamentado).toMatch(/^0\s?€$/);
    expect(d.adendas_a_parte.receita_sem_iva).toMatch(e(200));
    expect(d.adendas_a_parte.custo_registado).toMatch(e(180)); // 5 h × 20 €/h + 80 € de compras
  });
  it("as horas da tarefa de adenda não são desvio da mão de obra do principal", async () => {
    const r = await ferramenta("obras", { codigo: "OB-0001" });
    // só a Pintura: (3 − 2) h × 20 €/h = +20 €; a tarefa de adenda (5 h) fica fora
    expect(r.dados.obras[0].desvio_mao_obra).toMatch(/^\+20\s?€$/);
  });
  it("a gaveta do negócio mostra as adendas com receita e custos à parte", async () => {
    const raiz = await montar(base(), "#/negocios/neg/1");
    const t = (raiz.querySelector("#dB")!.textContent || "").replace(/\s+/g, " ");
    expect(t).toContain("Adendas à parte do orçamento principal");
    expect(t).toContain("dos quais 246,00 € de adendas assinadas");
    expect(t).toContain("não entram no desvio do orçamento principal");
  });
});

describe("A7 · notas de crédito (valor sem IVA, abatido com o IVA das faturas)", () => {
  it("abatem ao faturado válido e ao por receber com o IVA efetivo das faturas; sem valor não abatem", async () => {
    const r = await ferramenta("faturacao");
    const d = r.dados;
    // 100 € sem IVA × (1 + 276 ÷ 1200 = 23 %) = 123 € com IVA; a NC 2026/2 sem valor não abate
    expect(d.contratado).toMatch(e(1476));
    expect(d.faturado_valido).toMatch(e(1353)); // 1230 + 246 − 123
    expect(d.recebido_valido).toMatch(e(1330));
    expect(d.por_receber).toMatch(/^23\s?€$/); // 1476 − 123 − 1330
    expect(d.notas_de_credito.total_com_iva).toMatch(/^123\s?€$/);
    expect(d.notas_de_credito.por_confirmar).toBe(1);
    expect(d.por_negocio[0].por_receber).toMatch(/^23\s?€$/);
  });
  it("a taxa é a das faturas do negócio (6 %), não 23 % fixo", async () => {
    const b = base();
    b.sB[0].faturas[0].iva = 60; b.sB[0].faturas[0].base_materiais = 1000; delete b.sB[0].faturas[1].iva;
    const r = await ferramenta("detalhe_negocio", { numero: 1 }, b);
    const nc = r.dados.dinheiro_com_iva.notas_de_credito;
    expect(nc[0].valor_sem_iva).toMatch(/^100\s?€$/);
    expect(nc[0].abatido_com_iva).toMatch(/^106\s?€$/);
    expect(nc[1].valor_sem_iva).toBe("valor por confirmar (não abate)");
  });
  it("sem base nas faturas usa 23 % e o detalhe diz «IVA estimado»", async () => {
    const b = base();
    for (const f of b.sB[0].faturas) { delete f.iva; delete f.base_materiais; }
    const raiz = await montar(b, "#/negocios/neg/1");
    const t = (raiz.querySelector("#dB")!.textContent || "").replace(/\s+/g, " ");
    expect(t).toContain("IVA estimado");
    expect(t).toContain("123,00 €");
  });
  it("aparecem em «Dinheiro deste negócio» com o valor sem IVA e o abatido com IVA", async () => {
    const raiz = await montar(base(), "#/negocios/neg/1");
    const t = (raiz.querySelector("#dB")!.textContent || "").replace(/\s+/g, " ");
    expect(t).toContain("NC 2026/1");
    expect(t).toContain("Desconto acordado");
    expect(t).toContain("valor por confirmar");
    expect(t).toMatch(/100,00\s?€\s?123,00\s?€/);
    expect(t).toMatch(/Por receber\s?23,00\s?€/);
    expect(t).not.toContain("IVA estimado");
  });
  it("sem o campo nc (base antiga) conta como []", () => {
    const b = base(); delete b.sB[0].nc;
    const D = montarD(b as BaseCG, {}, null) as J;
    expect(D.negocios[0].nc).toEqual([]);
  });
});

describe("Extra · parâmetros em falta e €/h médio dos técnicos", () => {
  it("sem parâmetros do Catálogo não rebenta: usa os valores por omissão e avisa", async () => {
    const b = base(); b.sA.parametros = null;
    const D = montarD(b as BaseCG, {}, null) as J;
    expect(D.par_em_falta).toBe(true);
    expect(D.par.horas_ano).toBe(1345);
    const r = await ferramenta("resumo_empresa", {}, b);
    expect(JSON.stringify(r.dados.avisos_mais_graves)).toContain("Faltam parâmetros do Catálogo");
  });
  it("o €/h médio dos técnicos é só dos que têm €/h (o sem valor não conta como 0)", async () => {
    const raiz = await montar(base(), "#/pessoas");
    const t = (raiz.textContent || "").replace(/\s+/g, " ");
    expect(t).toMatch(/€\/h médio dos técnicos\s?20,00\s?€\/h/);
    expect(t).not.toMatch(/€\/h médio dos técnicos\s?10,00/);
  });
});
