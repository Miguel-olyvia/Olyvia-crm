import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG, type LinhagemCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 07/12 · Analista, bloco 3 «Agir»: o Analista não executa nada. Mostra o que fazer, quem, porquê e onde (a etapa do processo),
// o CEO marca «Vou tratar» e o Analista acompanha nos dados do painel se ficou feito.
const base = (custo = 900): BaseCG => ({
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }], oficios: [], cargos: [], pessoas: [],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: [], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: custo, mao_obra: custo / 2, custo_materiais: custo / 2, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 10 } }] }],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

type Msg = { role: string; content: string };
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };
type Acao = Record<string, unknown> & { id: string; estado: string; nota?: string | null; base?: Record<string, unknown> };
let entradas: Msg[][] = [];
let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
const loja = new Map<string, unknown>();
const acoesBD = new Map<string, Acao>();
let aseq = 0;
const db = {
  collection: (c: string) => ({ doc: (id: string) => ({ id,
    get: async () => ({ exists: loja.has(`${c}/${id}`), data: () => JSON.parse(JSON.stringify(loja.get(`${c}/${id}`))) }),
    set: async (o: unknown) => { loja.set(`${c}/${id}`, JSON.parse(JSON.stringify(o))); } }) }),
};
const fecho = (e: string) => (e === "a_tratar" ? null : "2026-12-07T10:00:00Z");
const acoes = {
  listar: async () => [...acoesBD.values()].reverse().map((a) => JSON.parse(JSON.stringify(a))),
  gravar: async (id: string | null, d: Record<string, unknown>) => {
    if (!id) { const k = `a${++aseq}`; acoesBD.set(k, { ...JSON.parse(JSON.stringify(d)), id: k, criado_em: "2026-12-04T10:00:00Z", fechado_em: fecho(String(d.estado)) }); return k; }
    const x = acoesBD.get(id)!; Object.assign(x, { estado: d.estado, nota: d.nota ?? null, fechado_em: fecho(String(d.estado)) }); return id;
  },
  apagar: async (id: string) => acoesBD.delete(id),
};
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (input: Msg[], o: { tools?: Ferr[] }) => { entradas.push(input); if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: "Feito o resumo." }; },
    db, acoes,
    user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
function montar(custo = 900) {
  parar?.(); document.body.innerHTML = "";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(custo), {}, linhagem as unknown as LinhagemCG), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  return raiz;
}
const $ = <T extends HTMLElement>(raiz: HTMLElement, s: string) => raiz.querySelector(s) as T;
async function perguntar(raiz: HTMLElement, q: string) {
  if ($(raiz, "#an").hidden) $<HTMLButtonElement>(raiz, "#anBtn").click();
  $<HTMLTextAreaElement>(raiz, "#anQ").value = q;
  $<HTMLFormElement>(raiz, "#anF").dispatchEvent(new Event("submit", { cancelable: true }));
  await espera(60);
}
const propor = (i: Record<string, unknown>) => async (tools: Ferr[]) => { await tools.find((t) => t.name === "propor_acao")!.execute(i, {}); };
const botao = (raiz: HTMLElement, t: string) => [...raiz.querySelectorAll("#anChat .an-card button")].find((b) => b.textContent === t) as HTMLButtonElement;
const MARGEM = { tipo: "rever_margem", resumo: "Rever a margem do Nº 2 até ao mínimo", quem: "Comercial do negócio", porque: "margem esperada abaixo do mínimo", negocio: 2 };

beforeEach(() => { entradas = []; aoPerguntar = null; loja.clear(); acoesBD.clear(); aseq = 0; sessionStorage.clear(); location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; });

describe("Analista · «O que fazer» (não executa nada)", () => {
  it("o cartão mostra quem, porquê e como se faz, com a etapa e a permissão do processo e a ligação para a app", async () => {
    aoPerguntar = propor(MARGEM);
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "O que fazer com a margem do Nº 2?");
    const card = $(raiz, "#anChat .an-card");
    expect(card.textContent).toContain("O que fazer");
    expect(card.textContent).toContain("Quem faz");
    expect(card.querySelector(".an-como")!.textContent).toContain("Orçamento, verificação e margem");
    expect(card.querySelector(".an-como")!.textContent).toContain("Precisa da permissão: negocios.orcamento.editar");
    expect(card.querySelector('[data-app="/negocios?negocio=2"]')).not.toBeNull();
    expect(card.textContent).toContain("O Analista não faz nada na app");
    expect(card.textContent).not.toMatch(/simulad/i);
    expect(entradas[0][0].content).toContain("tu NUNCA fazes nada na app");
  });

  it("«Vou tratar» guarda no acompanhamento com a fotografia dos dados; «Não» não guarda nada", async () => {
    aoPerguntar = propor(MARGEM);
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "a");
    botao(raiz, "Vou tratar").click(); await espera(20);
    expect(acoesBD.size).toBe(1);
    const a = [...acoesBD.values()][0];
    expect(a).toMatchObject({ tipo: "rever_margem", etapa: "p.neg.fase3.orcamento", negocio: 2, estado: "a_tratar", quem: "Comercial do negócio" });
    expect(typeof (a.base as { mEac: number }).mEac).toBe("number");
    expect($(raiz, "#anNA").textContent).toBe("1");

    await perguntar(raiz, "b");
    const cards = raiz.querySelectorAll("#anChat .an-card");
    ([...cards[1].querySelectorAll("button")].find((b) => b.textContent === "Não") as HTMLButtonElement).click(); await espera(20);
    expect(acoesBD.size).toBe(1);
  });

  it("não aceita negócios que não existem", async () => {
    let erro = "";
    aoPerguntar = async (tools) => { await tools.find((t) => t.name === "propor_acao")!.execute({ ...MARGEM, negocio: 999 }, {}).catch((e: Error) => { erro = e.message; }); };
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "a");
    expect(erro).toMatch(/Não há o negócio Nº 999/);
  });
});

describe("Analista · acompanhamento", () => {
  it("sem mudanças nos dados: «ainda ninguém mexeu», no separador, no briefing e na ferramenta", async () => {
    aoPerguntar = propor(MARGEM);
    let raiz = montar(); await espera(50);
    await perguntar(raiz, "a");
    botao(raiz, "Vou tratar").click(); await espera(20);

    let lido: { dados: { a_tratar: { estado: string; visto_nos_dados: string; ha_dias: number }[] } } | null = null;
    aoPerguntar = async (tools) => { lido = await tools.find((t) => t.name === "acompanhamento")!.execute({}, {}) as typeof lido; };
    raiz = montar(); await espera(60); // releitura: vem do servidor
    $<HTMLButtonElement>(raiz, "#anBtn").click(); await espera(20);
    expect($(raiz, "#anVz .an-segb").textContent).toContain("1 a tratar");
    expect($(raiz, "#anVz .an-segb").textContent).toContain("Ainda ninguém mexeu");
    await perguntar(raiz, "O que ficou por tratar?");
    expect(lido!.dados.a_tratar).toHaveLength(1);
    expect(lido!.dados.a_tratar[0].estado).toBe("sem mudanças");
    expect(lido!.dados.a_tratar[0].ha_dias).toBeGreaterThanOrEqual(3);
    (raiz.querySelector('#an [data-anv="ac"]') as HTMLButtonElement).click();
    expect($(raiz, "#anAc").textContent).toContain("Ainda ninguém mexeu");
    expect($(raiz, "#anAc").textContent).toContain("Onde: Negócios · Orçamento, verificação e margem");
  });

  it("quando os dados mostram a margem no mínimo, fecha sozinho como resolvido", async () => {
    aoPerguntar = propor(MARGEM);
    let raiz = montar(900); await espera(50);
    await perguntar(raiz, "a");
    botao(raiz, "Vou tratar").click(); await espera(20);
    raiz = montar(500); await espera(80); // o comercial reviu o orçamento: custo mais baixo
    const a = [...acoesBD.values()][0];
    expect(a.estado).toBe("resolvido");
    expect(String(a.nota)).toMatch(/margem esperada .* já no mínimo/);
    expect($(raiz, "#anNA").textContent).toBe("0");
  });

  it("«Já está feito» e «Deixar de seguir» fecham no servidor", async () => {
    aoPerguntar = propor({ ...MARGEM, tipo: "falar", resumo: "Falar com o comercial" });
    let raiz = montar(); await espera(50);
    await perguntar(raiz, "a");
    botao(raiz, "Vou tratar").click(); await espera(20);
    raiz = montar(); await espera(60);
    $<HTMLButtonElement>(raiz, "#anBtn").click();
    (raiz.querySelector('#an [data-anv="ac"]') as HTMLButtonElement).click();
    expect($(raiz, "#anAc").textContent).toContain("Isto não se vê nos dados do painel");
    ([...raiz.querySelectorAll("#anAc button")].find((b) => b.textContent === "Já está feito") as HTMLButtonElement).click(); await espera(20);
    expect([...acoesBD.values()][0].estado).toBe("feito");
  });
});
