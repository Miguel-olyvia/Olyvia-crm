import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 14/12 · Analista com rosto: botão redondo flutuante (mesmo #anBtn, aria e atalho), ao lado dos botões redondos da app,
// expressão só a partir de estado que já existe (AN.busy, leitura em voz alta, ditado, avisos novos de anPonto, AN.ok).
const base = (custo = 600): BaseCG => ({
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }], oficios: [], cargos: [], pessoas: [],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: [], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: custo, mao_obra: 300, custo_materiais: 200, consumiveis: 0, equipamentos: 0, estrutura: 100, ajuste: 0, horas: 10 } }] }],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

type Estado = { state: string };
let soltar: (() => void) | null = null;
let ttsOuvintes: ((e: Estado) => void)[] = [];
const tts = { onState: (f: (e: Estado) => void) => { ttsOuvintes.push(f); }, speak: async () => {}, stop: async () => {}, active: () => false };
const motor = {
  use: (n: string) => n === "sample"
    ? async () => { if (soltar === null) return { text: "Feito." }; await new Promise<void>((ok) => { soltar = ok; }); return { text: "Feito." }; }
    : n === "tts" ? tts : null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const $ = <T extends HTMLElement = HTMLElement>(r: ParentNode, s: string) => r.querySelector(s) as T;
function montar(opts: Record<string, unknown> = {}, custo = 600) {
  parar?.();
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(custo), {}, null), raiz, { semAnimacao: true, claude: motor, ...opts }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  return raiz;
}
const cara = (raiz: HTMLElement) => $(raiz, "#anFab").dataset.cara;
const mm = window.matchMedia;
const caixa = () => ({ left: 900, right: 956, top: 700, bottom: 756, width: 56, height: 56, x: 900, y: 700, toJSON() {} }) as DOMRect;

beforeEach(() => { soltar = null; ttsOuvintes = []; sessionStorage.clear(); localStorage.clear(); location.hash = ""; document.body.innerHTML = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; window.matchMedia = mm; });

describe("Analista · botão redondo com rosto", () => {
  it("o botão sai da barra de ações para o canto, com o mesmo id, aria e atalho, e o rosto lá dentro", async () => {
    const raiz = montar(); await espera(40);
    const b = $<HTMLButtonElement>(raiz, "#anBtn");
    expect(b.hidden).toBe(false);
    expect(b.closest(".acts")).toBeNull();
    expect(b.closest("#anFab")).not.toBeNull();
    expect(b.getAttribute("aria-controls")).toBe("an");
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(b.getAttribute("aria-label")).toContain("atalho A");
    expect(b.querySelector(".an-face svg.an-cara")).not.toBeNull();
    expect(cara(raiz)).toBe("repouso");
    // a bolha descreve o botão e só usa o que existe: sem novidades, o convite
    expect(b.getAttribute("aria-describedby")).toBe("anBolha");
    expect($(raiz, "#anBolhaT").textContent).toBe("Pergunta-me o que quiseres sobre a empresa");
  });

  it("abre e fecha; o rosto passa para o cabeçalho e a conversa vazia mostra o rosto grande e as pastilhas (nenhuma pergunta se perde)", async () => {
    const raiz = montar(); await espera(40);
    const b = $<HTMLButtonElement>(raiz, "#anBtn");
    b.click();
    expect($(raiz, "#an").hidden).toBe(false);
    expect(b.getAttribute("aria-expanded")).toBe("true");
    expect(raiz.classList.contains("an-on")).toBe(true);
    expect($(raiz, ".an-h .an-face-h svg.an-cara")).not.toBeNull();
    expect($(raiz, "#anVz .an-hero .an-face-xl svg.an-cara")).not.toBeNull();
    const chips = [...raiz.querySelectorAll("#anVz .an-chips button")];
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.length).toBeLessThanOrEqual(4);
    const todas = [...raiz.querySelectorAll("#anVz .an-chips button, #anVz .an-exs button")].map((x) => x.textContent);
    expect(new Set(todas).size).toBe(todas.length);
    expect(todas).toContain("Como está a empresa hoje?");
    expect(todas.length).toBeGreaterThanOrEqual(10);
    b.click();
    expect($(raiz, "#an").hidden).toBe(true);
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(raiz.classList.contains("an-on")).toBe(false);
  });

  it("a pensar enquanto AN.busy; volta ao repouso no fim", async () => {
    const raiz = montar(); await espera(40);
    soltar = () => {}; // o modelo fica à espera
    $<HTMLButtonElement>(raiz, "#anBtn").click();
    $<HTMLTextAreaElement>(raiz, "#anQ").value = "Como está a empresa hoje?";
    $<HTMLFormElement>(raiz, "#anF").dispatchEvent(new Event("submit", { cancelable: true }));
    await espera(20);
    expect(cara(raiz)).toBe("pensa");
    expect($(raiz, ".an-face-h").dataset.cara).toBe("pensa");
    expect($(raiz, "#anBolhaT").textContent).toContain("a pensar");
    soltar!(); await espera(40);
    expect(cara(raiz)).toBe("repouso");
  });

  it("a falar enquanto a resposta é lida em voz alta", async () => {
    const raiz = montar(); await espera(40);
    expect(ttsOuvintes.length).toBeGreaterThan(0);
    ttsOuvintes.forEach((f) => f({ state: "speaking" }));
    expect(cara(raiz)).toBe("fala");
    ttsOuvintes.forEach((f) => f({ state: "idle" }));
    expect(cara(raiz)).toBe("repouso");
  });

  it("atento com avisos novos: o mesmo número do selo; ao abrir, o número sai e o rosto acalma", async () => {
    // a última visita sem avisos: tudo o que houver agora é novo
    localStorage.setItem("olyvia-cg-analista-visto:Empresa X", JSON.stringify({ em: "2026-12-01T08:00:00Z", k: [] }));
    const raiz = montar({}, 950); await espera(40);
    const dot = $(raiz, "#anBtn .an-dot");
    expect(dot.hidden).toBe(false);
    const n = dot.textContent!;
    expect(cara(raiz)).toBe("atento");
    expect($(raiz, "#anBolhaT").textContent).toMatch(new RegExp(`^Tenho ${n} avisos? novos?`));
    $<HTMLButtonElement>(raiz, "#anBtn").click();
    expect(dot.hidden).toBe(true);
    expect(cara(raiz)).toBe("repouso");
  });

  it("sem Analista: o botão continua escondido e fica o rosto apagado com a explicação", async () => {
    const raiz = montar({ claude: { use: () => null } }); await espera(40);
    expect($(raiz, "#anBtn").hidden).toBe(true);
    const off = $(raiz, "#anOff");
    expect(off.hidden).toBe(false);
    expect(off.getAttribute("tabindex")).toBe("0");
    expect(off.querySelector(".an-face-off")!.getAttribute("data-cara")).toBe("off");
    expect(off.textContent).toContain("indisponível");
    expect(cara(raiz)).toBe("off");
  });

  it("fica ao lado dos botões redondos da app (mesma linha e tamanho); sem eles, no canto", async () => {
    let raiz = montar(); await espera(10);
    expect(raiz.classList.contains("an-fab-canto")).toBe(true);
    parar?.(); parar = null; document.body.innerHTML = "";
    const chat = document.createElement("button"); chat.setAttribute("data-chat-equipa", ""); document.body.appendChild(chat);
    const W = document.documentElement.clientWidth || window.innerWidth, H = document.documentElement.clientHeight || window.innerHeight;
    chat.getBoundingClientRect = () => ({ left: W - 80, right: W - 24, top: H - 80, bottom: H - 24, width: 56, height: 56, x: W - 80, y: H - 80, toJSON() {} }) as DOMRect;
    raiz = montar(); await espera(10);
    expect(raiz.classList.contains("an-fab-canto")).toBe(false);
    expect(raiz.style.getPropertyValue("--an-fab-r")).toBe("92px");
    expect(raiz.style.getPropertyValue("--an-fab-b")).toBe("24px");
    expect(raiz.style.getPropertyValue("--an-fab-s")).toBe("56px");
    parar?.(); parar = null;
    expect(raiz.style.getPropertyValue("--an-fab-r")).toBe(""); // ao sair do CG não fica nada
  });

  it("o painel começa por baixo da barra de topo fixa da app (o «fechar» fica à vista) e o rosto continua à vista para fechar", async () => {
    const top = document.createElement("header"); top.style.position = "fixed"; document.body.appendChild(top);
    const W = document.documentElement.clientWidth || window.innerWidth;
    top.getBoundingClientRect = () => ({ left: 0, right: W, top: 0, bottom: 58, width: W, height: 58, x: 0, y: 0, toJSON() {} }) as DOMRect;
    const raiz = montar(); await espera(10);
    const b = $<HTMLButtonElement>(raiz, "#anBtn");
    b.click();
    expect(raiz.style.getPropertyValue("--an-top")).toBe("58px");
    expect($(raiz, "#anX")).not.toBeNull();
    expect(b.hidden).toBe(false);
    b.click(); // o rosto fecha o painel
    expect($(raiz, "#an").hidden).toBe(true);
    parar?.(); parar = null;
    expect(raiz.style.getPropertyValue("--an-top")).toBe("");
  });

  it("olhos seguem o rato, exceto com movimento reduzido", async () => {
    const raiz = montar(); await espera(40);
    const f = $(raiz, "#anBtn .an-face"); f.getBoundingClientRect = caixa;
    document.dispatchEvent(Object.assign(new MouseEvent("pointermove", { clientX: 0, clientY: 0 }), { pointerType: "mouse" }));
    await espera(50);
    expect(f.style.getPropertyValue("--ex")).not.toBe("");
    parar?.(); parar = null; document.body.innerHTML = "";
    window.matchMedia = ((q: string) => ({ ...mm(q), matches: /reduce/.test(q) })) as typeof window.matchMedia;
    const r2 = montar(); await espera(40);
    const f2 = $(r2, "#anBtn .an-face"); f2.getBoundingClientRect = caixa;
    document.dispatchEvent(Object.assign(new MouseEvent("pointermove", { clientX: 0, clientY: 0 }), { pointerType: "mouse" }));
    await espera(50);
    expect(f2.style.getPropertyValue("--ex")).toBe("");
  });
});
