import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 07/12 · ponto 5 «Mais inteligência»: previsão do fecho do mês, simulação de decisões, comparações e a origem de cada número.
// Dados de segunda, 07/12/2026: dezembro tem 20 dias úteis (feriados a 1, 8 e 25); passaram 4 (2, 3, 4 e 7), por isso o ritmo é × 5.
const calc = (pf: number, custo: number, mat = 0) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: custo - mat, custo_materiais: mat, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 10 });
const base = (): BaseCG => ({
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }], cargos: [],
    oficios: [{ id: "of1", nome: "Canalizador", fonte: "catalogo", n: 1, custo_hora: 20, ativo: true }, { id: "of2", nome: "Eletricista", fonte: "rh", n: 2, custo_hora: 18, ativo: true }],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Canalizador"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    { id: "n1", numero: 1, titulo: "Cozinha nova", cliente: "Carla Nunes", cliente_colaborador: false, linha: "coz", comercial: "Ana Silva", obra_ids: [],
      orcamentos: [{ id: "q1", versao: 1, estado: "aceite", adenda: false, enviado: "2026-12-01T10:00:00Z", aceite: "2026-12-03T10:00:00Z", preco_final: 10000, calc: calc(10000, 7000) }],
      faturas: [{ numero: "FT 2026/20", estado: "emitida", emitida: "2026-12-02", vencimento: "2026-12-20", total: 3000, pagamentos: [] }] },
    { id: "n2", numero: 2, titulo: "Cozinha", cliente: "Bruno Costa", cliente_colaborador: false, linha: "coz", comercial: "Rui Costa", obra_ids: ["ob1"],
      orcamentos: [{ id: "q2", versao: 1, estado: "aceite", adenda: false, enviado: "2026-11-05T10:00:00Z", aceite: "2026-11-10T10:00:00Z", preco_final: 5000, calc: calc(5000, 4000, 1000) }],
      contratos: [{ id: "c2", numero: "CT-2", estado: "signed", assinado: "2026-11-11", ec: "EC-2", ec_emitida_em: "2026-11-12", total: 6150, total_sem_iva: 5000, adenda: false,
        pos: [{ numero: "PO-2", data: "2026-11-15", estado: "received", fornecedor: "F", total: 1500, recebido_valor: 1500 }] }],
      faturas: [{ numero: "FT 2026/11", estado: "emitida", emitida: "2026-11-12", vencimento: "2026-11-25", total: 6150, pagamentos: [{ valor: 2000, validado: "2026-12-03T09:00:00Z" }] }] },
    { id: "n3", numero: 3, titulo: "Cozinha pequena", cliente: "Dora Lima", cliente_colaborador: false, linha: "coz", comercial: "Ana Silva", obra_ids: [],
      orcamentos: [{ id: "q4", versao: 1, estado: "enviado", adenda: false, enviado: "2026-11-20T10:00:00Z", preco_final: 4000, calc: calc(4000, 3000) }] },
  ],
  sC: [{ id: "ob1", codigo: "OB-0002", estado: "em_curso", titulo: "Cozinha", negocio_id: "n2", negocio_numero: 2, iniciada_em: "2026-11-15T08:00:00Z", fases: [] }],
  gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

type Msg = { role: string; content: string };
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };
type R = { simulacao: boolean; links: { rotulo: string; href: string }[]; sem_registo: string[]; parametros_simulacao?: Record<string, unknown>; dados: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
let entradas: Msg[][] = [];
let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
let resposta = "Feito.";
const loja = new Map<string, unknown>();
const db = {
  collection: (c: string) => ({ doc: (id: string) => ({ id,
    get: async () => ({ exists: loja.has(`${c}/${id}`), data: () => loja.get(`${c}/${id}`) }),
    set: async (o: unknown) => { loja.set(`${c}/${id}`, o); } }) }),
};
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (input: Msg[], o: { tools?: Ferr[] }) => { entradas.push(input); if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: resposta }; },
    db, user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function montar(hash = "") {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(80);
  return raiz;
}
async function perguntar(raiz: HTMLElement, q: string) {
  if (raiz.querySelector<HTMLElement>("#an")!.hidden) raiz.querySelector<HTMLButtonElement>("#anBtn")!.click();
  raiz.querySelector<HTMLTextAreaElement>("#anQ")!.value = q;
  raiz.querySelector<HTMLFormElement>("#anF")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await espera(80);
}
/** corre uma ferramenta do Analista e devolve o resultado (o mesmo que o modelo recebe) */
async function ferramenta(nome: string, i: Record<string, unknown> = {}, q = "pergunta") {
  const raiz = await montar(); let r: R | null = null;
  aoPerguntar = async (tools) => { const t = tools.find((x) => x.name === nome); expect(t, nome).toBeTruthy(); r = await t!.execute(i, {}) as R; };
  await perguntar(raiz, q);
  return r as unknown as R;
}

beforeEach(() => { entradas = []; aoPerguntar = null; resposta = "Feito."; loja.clear(); sessionStorage.clear(); });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("Ponto 5 · previsão do fecho do mês", () => {
  it("previsao_mes: até hoje e ao ritmo dos dias úteis, recebimentos previstos sem as vencidas, mês passado; sem tesouraria", async () => {
    const r = await ferramenta("previsao_mes");
    const d = r.dados;
    expect(d.dias_uteis).toEqual({ passados: 4, do_mes: 20, faltam: 16 });
    expect(d.faturado_valido.ate_hoje).toMatch(/^3\s?000\s?€$/);
    expect(d.faturado_valido.ao_ritmo_atual).toMatch(/^15\s?000\s?€$/);
    expect(d.orcamentos_aceites.ate_hoje).toMatch(/^10\s?000\s?€$/);
    expect(d.orcamentos_aceites.ao_ritmo_atual).toMatch(/^50\s?000\s?€$/);
    expect(d.orcamentos_aceites.margem_na_proposta).toMatch(/^30,0\s?%$/);
    expect(d.orcamentos_aceites.margem_ao_ritmo_atual).toMatch(/^15\s?000\s?€$/);
    // recebido 2 000 € validado a 03/12 + FT 2026/20 de 3 000 € que vence a 20/12; a FT 2026/11 (vencida) fica à parte
    expect(d.recebimentos_previstos.recebido_ate_hoje).toMatch(/^2\s?000\s?€$/);
    expect(d.recebimentos_previstos.previsto_no_fim_do_mes).toMatch(/^5\s?000\s?€$/);
    expect(d.recebimentos_previstos.faturas_a_vencer.map((f: { fatura: string }) => f.fatura)).toEqual(["FT 2026/20"]);
    expect(d.recebimentos_previstos.vencidas_por_pagar_a_parte.valor).toMatch(/^4\s?150\s?€$/);
    expect(d.mes_passado.faturado_valido_com_iva).toMatch(/^6\s?150\s?€$/);
    expect(d.mes_passado.orcamentos_aceites_sem_iva).toMatch(/^5\s?000\s?€$/);
    expect(d.mesmo_mes_ano_passado).toBe("sem registo");
    expect(r.sem_registo.join(" ")).toMatch(/Saldo bancário, pagamentos a fornecedores e salários: sem registo/);
    expect(r.links.map((l) => l.href)).toContain("#/negocios/neg/1");
  });

  it("cartão «Fecho do mês (previsão)» na Visão geral, com os mesmos números", async () => {
    const raiz = await montar("#/geral");
    const c = raiz.querySelector("#fecho")!;
    expect(c).not.toBeNull();
    const t = c.textContent || "";
    expect(t).toContain("Fecho do mês (previsão)");
    expect(t).toContain("4 de 20 dias úteis passados");
    expect(t).toMatch(/Faturado · ao ritmo atual\s*15\s?000\s?€/);
    expect(t).toMatch(/Recebimentos previstos\s*5\s?000\s?€/);
    expect(t).toMatch(/vencidas por pagar 4\s?150\s?€ à parte/);
    expect(t).toMatch(/Orçamentos aceites · ao ritmo atual\s*50\s?000\s?€/);
    expect(t).not.toMatch(/tesouraria\s*\d/i);
  });
});

describe("Ponto 5 · simulação de decisões (nada gravado)", () => {
  it("contratar um canalizador: custo, capacidade, taxa de estrutura e o que precisa de vender", async () => {
    const r = await ferramenta("simular_decisao", { tipo: "contratar", tecnicos: 1, oficio: "canalizador" });
    expect(r.simulacao).toBe(true);
    expect(r.parametros_simulacao).toEqual({ tecnicos: "+1", oficio: "Canalizador" });
    const d = r.dados;
    expect(d.decisao).toBe("Contratar 1 técnico de Canalizador");
    expect(d.custo_por_mes).toMatch(/^\+2\s?667\s?€$/); // 20 €/h × 1 600 h ÷ 12
    expect(d.capacidade_mes_antes).toMatch(/^133\s?h$/);
    expect(d.capacidade_mes_depois).toMatch(/^267\s?h$/);
    expect(d.taxa_estrutura_antes).toMatch(/^7,50\s?€\/h$/);
    expect(d.taxa_estrutura_depois).toMatch(/^3,75\s?€\/h$/);
    expect(d.para_se_pagar.horas_vendidas_por_mes).toMatch(/^133\s?h$/);
  });

  it("ofício com menos de 3 pessoas no RH: o €/h fica oculto e pede-se o valor; com custo_hora simula", async () => {
    const r = await ferramenta("simular_decisao", { tipo: "contratar", tecnicos: 1, oficio: "eletricista" });
    expect(r.dados).toEqual({ oficios: ["Canalizador", "Eletricista"] });
    expect(r.sem_registo[0]).toMatch(/€\/h de Eletricista oculto/);
    const r2 = await ferramenta("simular_decisao", { tipo: "contratar", tecnicos: 1, oficio: "eletricista", custo_hora: 18 });
    expect(r2.dados.origem_custo_hora).toBe("indicado na pergunta");
    expect(r2.dados.custo_por_mes).toMatch(/^\+2\s?400\s?€$/);
  });

  it("subir 5 % os preços das cozinhas: margem antes e depois, abaixo do mínimo, aceitação atual; sem elasticidade", async () => {
    const r = await ferramenta("simular_decisao", { tipo: "preco", linha: "cozinha", variacao_pct: 5 });
    expect(r.simulacao).toBe(true);
    const d = r.dados;
    expect(d.linha).toBe("Cozinhas");
    expect(d.preco_antes).toMatch(/^15\s?000\s?€$/);
    expect(d.preco_depois).toMatch(/^15\s?750\s?€$/);
    expect(d.mais_margem_eur).toMatch(/^\+750\s?€$/);
    expect(d.margem_na_proposta_antes).toMatch(/^26,7\s?%$/);
    expect(d.margem_na_proposta_depois).toMatch(/^30,2\s?%$/);
    expect(d.abaixo_do_minimo_antes).toEqual([2]);
    expect(d.abaixo_do_minimo_depois).toEqual([2]);
    expect(d.taxa_aceitacao_atual).toMatchObject({ negocios_com_proposta_enviada: 3, aceites: 2 });
    expect(d.taxa_aceitacao_atual.taxa).toMatch(/^67\s?%$/);
    expect(r.sem_registo.join(" ")).toContain("Efeito do preço na aceitação: sem registo");
  });
});

describe("Ponto 5 · comparar", () => {
  it("comerciais com ranking e média; dois períodos lado a lado", async () => {
    const r = await ferramenta("comparar", { o_que: "comerciais" });
    const l = r.dados.lista;
    expect(l.map((x: { nome: string }) => x.nome)).toEqual(["Ana Silva", "Rui Costa"]);
    expect(l[0]).toMatchObject({ posicao: 1, propostas_enviadas: 2, das_enviadas_aceites: 1, aceites_no_periodo: 1 });
    expect(l[0].taxa_aceitacao).toMatch(/^50\s?%$/);
    expect(l[0].valor_contra_a_media).toMatch(/^\+2\s?500\s?€$/);
    expect(r.dados.total_1.taxa_aceitacao).toMatch(/^67\s?%$/);
    const r2 = await ferramenta("comparar", { o_que: "comerciais", de: "2026-12-01", ate: "2026-12-07", comparar_de: "2026-11-01", comparar_ate: "2026-11-30" });
    const ana = r2.dados.lista.find((x: { nome: string }) => x.nome === "Ana Silva"), rui = r2.dados.lista.find((x: { nome: string }) => x.nome === "Rui Costa");
    expect(ana.periodo_1.valor_aceite_sem_iva).toMatch(/^10\s?000\s?€$/);
    expect(ana.periodo_2.propostas_enviadas).toBe(1);
    expect(ana.variacao_valor).toBe("sem base (período 2 a zero)");
    expect(rui.diferenca_valor_aceite).toMatch(/^[−-]5\s?000\s?€$/);
    expect(r2.dados.periodo_1).toBe("01/12/2026 a 07/12/2026");
  });

  it("obras: desvio contra o orçamentado sem simulação; período antes dos dados = sem registo", async () => {
    const r = await ferramenta("comparar", { o_que: "obras" });
    expect(r.dados.obras[0]).toMatchObject({ posicao: 1, codigo: "OB-0002", tarefas_atrasadas: 0 });
    expect(r.dados.obras[0].desvio_custo).toMatch(/^\+12,5\s?%$/); // 4 000 € orçamentado → 4 500 € (500 € de materiais acima)
    expect(r.links[0].href).toBe("#/obras/obra/OB-0002");
    const r2 = await ferramenta("comparar", { o_que: "linhas", de: "2025-10-01", ate: "2025-12-31" });
    expect(r2.sem_registo.join(" ")).toMatch(/sem registo\. Não extrapolar/);
  });
});

describe("Ponto 5 · origem de cada número", () => {
  it("no fim da resposta: as ligações que a resposta refere e as fontes; só href internos", async () => {
    const raiz = await montar();
    aoPerguntar = async (tools) => { await tools.find((t) => t.name === "comparar")!.execute({ o_que: "comerciais" }, {}); };
    resposta = "A **Ana Silva** lidera com 10 000 € aceites.";
    await perguntar(raiz, "Compara os comerciais");
    const o = raiz.querySelector("#anChat .an-ori")!;
    expect(o).not.toBeNull();
    expect(o.textContent).toContain("Origem");
    const as = [...o.querySelectorAll("a")];
    expect(as.map((a) => a.textContent)).toEqual(["Ana Silva"]);
    expect(as[0].getAttribute("href")).toMatch(/^#\/comerciais\/com\//);
    expect(o.textContent).toContain("Comparar comerciais");
  });

  it("as regras pedem a ligação de cada negócio, obra e comercial e conhecem as ferramentas novas", async () => {
    const raiz = await montar();
    await perguntar(raiz, "Como fecha o mês?");
    const regras = entradas[0][0].content;
    expect(regras).toContain("cada negócio, obra, comercial, linha ou separador que referires leva a sua ligação");
    expect(regras).toContain("previsao_mes");
    expect(regras).not.toMatch(/orçad[oa]/);
  });
});
