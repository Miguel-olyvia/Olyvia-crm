import { afterEach, describe, expect, it, vi } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 10/12 · só visual: cêntimos/«€» mais pequenos sem mudar o texto, minigráfico nos cartões do herói e transições entre separadores
// (sem startViewTransition o routing é o de sempre).
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number, custo: number, mo: number, mat: number) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: mo, custo_materiais: mat, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: mo ? 20 : 0, n_linhas: 4, n_congeladas: mo ? 4 : 0 });
const ct = (id: string, assinado: string | null, ec: string | null) => ({ id, numero: "CT-" + id, estado: assinado ? "signed" : "draft", assinado, ec, ec_emitida_em: ec ? assinado : null, total: 1230, total_sem_iva: 1000, adenda: false, pos: [] });
const orc = (id: string, c: J, aceite: string | null) => ({ id, versao: 1, estado: aceite ? "aceite" : "enviado", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite, preco_final: 1000, total_com_iva: 1230, calc: c });
const neg = (id: string, numero: number, aceite: string, contrato: J) => ({ id, numero, titulo: "Obra " + numero, cliente: "Cliente " + numero, cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [],
  estado: "aberto", fase: 5, criado: "2026-10-20", ganho_em: null, orcamentos: [orc("q" + id, calc(1000, 700, 400, 300), aceite)], contratos: [contrato], faturas: [] });
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [{ id: "of1", nome: "Pedreiro", fonte: "rh", n: 1, nomes: ["Lucas Andrade"], custo_hora: 15, ativo: true }],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    neg("n1", 101, "2026-11-03T10:00:00Z", ct("c1", "2026-11-04", "EC-1")),
    neg("n2", 102, "2026-11-05T10:00:00Z", ct("c2", "2026-11-08", "EC-2")),
    neg("n3", 103, "2026-11-10T10:00:00Z", ct("c3", "2026-11-12", null)),
  ],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const txt = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
async function montar(hash: string, opts: J = {}) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base() as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true, ...opts }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
const D = document as J;
afterEach(() => { parar?.(); parar = null; delete D.startViewTransition; document.body.innerHTML = ""; location.hash = ""; });
const eur0 = (v: number) => new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
const cartao = (raiz: Element, k: string) => raiz.querySelector(`#view .pz-k[href="#/geral/set/${k}"]`) as HTMLElement;

describe("euros: cêntimos e «€» mais pequenos sem mudar o texto", () => {
  it("o «€» do cartão Carteira fica em <small class=\"cents\"> e o textContent continua igual ao valor", async () => {
    const raiz = await montar("#/pulso");
    const v = cartao(raiz, "carteira").querySelector(".v")!;
    const sm = v.querySelector("small.cents");
    expect(sm).not.toBeNull();
    expect(sm!.textContent).toMatch(/€$/);
    const semChip = v.cloneNode(true) as Element; semChip.querySelectorAll(".iva").forEach((x) => x.remove());
    expect(semChip.textContent).toBe(eur0(3000));
    expect(cartao(raiz, "carteira").getAttribute("aria-label")).toContain(eur0(3000));
  });
  it("percentagens e meses não levam <small class=\"cents\">", async () => {
    const raiz = await montar("#/pulso");
    expect(cartao(raiz, "margem").querySelector(".v small.cents")).toBeNull();
    expect(cartao(raiz, "cap").querySelector(".v small.cents")).toBeNull();
  });
});

describe("minigráfico nos cartões do herói", () => {
  it("Carteira tem minigráfico quando o último ponto bate com o cartão; Margem e Trabalho em carteira não têm", async () => {
    const raiz = await montar("#/pulso");
    const sp = cartao(raiz, "carteira").querySelector(".pz-spark");
    expect(sp).not.toBeNull();
    expect(sp!.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    expect(txt(sp)).toMatch(/desde /);
    expect(cartao(raiz, "carteira").getAttribute("aria-label")).toMatch(/evolução: .+ desde /);
    expect(cartao(raiz, "margem").querySelector(".pz-spark")).toBeNull();
    expect(cartao(raiz, "cap").querySelector(".pz-spark")).toBeNull();
  });
  it("Por receber mostra a série com a legenda «recebido válido»", async () => {
    const raiz = await montar("#/pulso");
    const sp = cartao(raiz, "receber").querySelector(".pz-spark");
    expect(sp).not.toBeNull();
    expect(txt(sp)).toMatch(/^recebido válido /);
  });
});

describe("transições entre separadores", () => {
  it("sem startViewTransition o routing funciona como antes", async () => {
    expect(typeof D.startViewTransition).toBe("undefined");
    const raiz = await montar("#/pulso");
    expect(raiz.querySelector("#view .pz-hero")).not.toBeNull();
    location.hash = "#/geral"; await espera(60);
    expect(raiz.querySelector("#tabs [aria-current]")!.getAttribute("href")).toBe("#/geral");
    expect(raiz.querySelector("#view .pz-hero")).toBeNull();
    expect(raiz.querySelector("#view .hl")).not.toBeNull();
  });
  it("com startViewTransition: o cartão clicado leva «cg-foco» para o destino e os nomes limpam-se no fim", async () => {
    const raiz = await montar("#/pulso", { semAnimacao: false });
    let antes = "", depois = "", alvo: HTMLElement | null = null, n = 0;
    let acabar: () => void = () => {};
    D.startViewTransition = (fn: () => void) => {
      n++; antes = cartao(raiz, "carteira")?.style.viewTransitionName ?? "";
      fn();
      alvo = raiz.querySelector("#view .kpis,#view .hls,#view section,#view .card") as HTMLElement;
      depois = alvo?.style.viewTransitionName ?? "";
      return { finished: new Promise<void>((ok) => { acabar = ok; }) };
    };
    const k = cartao(raiz, "carteira");
    k.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    location.hash = "#/geral/set/carteira"; await espera(60);
    expect(n).toBe(1);
    expect(antes).toBe("cg-foco");
    expect(depois).toBe("cg-foco");
    expect(raiz.querySelector("#tabs [aria-current]")!.getAttribute("href")).toBe("#/geral");
    acabar(); await espera(10);
    expect(alvo!.style.viewTransitionName).toBe("");
  });
});

// 10/12 · redesenho ao vivo (a página passa semAnimacao + manterScroll): sem entrada animada e sem subir ao topo; a primeira
// abertura continua igual (entrada animada e scroll para o topo).
describe("redesenho ao vivo: sem piscar nem voltar ao topo", () => {
  it("com semAnimacao + manterScroll a 1.ª rota não faz scrollTo nem a entrada (.ent)", async () => {
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const raiz = await montar("#/pulso", { semAnimacao: true, manterScroll: true });
    expect(scroll).not.toHaveBeenCalled();
    expect(raiz.querySelector("#view")!.classList.contains("ent")).toBe(false);
    scroll.mockRestore();
  });
  it("na primeira abertura (sem opções) continua a entrada e o scroll para o topo", async () => {
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const raiz = await montar("#/pulso", { semAnimacao: false });
    expect(scroll).toHaveBeenCalledWith({ top: 0 });
    expect(raiz.querySelector("#view")!.classList.contains("ent")).toBe(true);
    scroll.mockRestore();
  });
});
