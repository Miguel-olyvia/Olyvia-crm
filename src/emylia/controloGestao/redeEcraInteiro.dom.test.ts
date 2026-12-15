import { afterEach, describe, expect, it, vi } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 15/12 · Ligações › Rede: botão «Ecrã inteiro» ao lado do «Ver tudo». Com a Fullscreen API vai para o ecrã inteiro do browser
// (a raiz .cg-root, para a gaveta, a dica e a Pergunta à Olyvia continuarem por cima); sem ela (iPhone Safari) fica o modo só em CSS.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const neg = (i: number) => ({ id: "n" + i, numero: 1000 + i, titulo: "Obra " + i, cliente: "Cliente " + i, cliente_colaborador: false, linha: "geral",
  comercial: "Ana Silva", obra_ids: [], estado: "aberto", fase: i % 3, criado: "2026-12-08", ganho_em: null, orcamentos: [], contratos: [], faturas: [] });
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [], pessoas: [], equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: Array.from({ length: 6 }, (_, i) => neg(i)), sC: [], gantt: [], q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
// a vista Rede desenha num canvas (o jsdom não o tem): um contexto que aceita tudo e não desenha nada
{ const ctx: J = new Proxy({}, { get: (_t, k) => (k === "canvas" ? null : () => ctx), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as J; }
let parar: (() => void) | null = null;
let fsEl: Element | null = null;
Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fsEl });
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const muda = (el: Element | null) => { fsEl = el; document.dispatchEvent(new Event("fullscreenchange")); };

async function montarRede(api: boolean) {
  parar?.(); document.body.innerHTML = ""; location.hash = "#/ligacoes";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  if (api) {
    (raiz as J).requestFullscreen = vi.fn(() => { muda(raiz); return Promise.resolve(); });
    (document as J).exitFullscreen = vi.fn(() => { muda(null); return Promise.resolve(); });
  }
  const r = arrancarMaquete(montarD(base() as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(40);
  (raiz.querySelector('[data-lgv="rede"]') as HTMLButtonElement).click(); await espera(40);
  expect(raiz.querySelector("#lgVp")).not.toBeNull();
  return raiz;
}
const botao = (raiz: Element) => raiz.querySelector("#lgFs") as HTMLButtonElement;
afterEach(() => { parar?.(); parar = null; fsEl = null; delete (document as J).exitFullscreen; document.body.innerHTML = ""; document.body.style.overflow = ""; location.hash = ""; });

describe("Rede · ecrã inteiro", () => {
  it("o botão fica no grupo do zoom, logo a seguir ao «Ver tudo», com nome claro", async () => {
    const raiz = await montarRede(false);
    const zm = [...raiz.querySelectorAll("#lgVp .rd-zm button")];
    expect(zm.map((b) => b.getAttribute("data-rz") || b.id)).toEqual(["mais", "menos", "tudo", "lgFs"]);
    expect(botao(raiz).getAttribute("aria-label")).toBe("Ecrã inteiro");
    expect(botao(raiz).getAttribute("aria-pressed")).toBe("false");
    expect(botao(raiz).querySelector("svg")).not.toBeNull();
  });

  it("com a Fullscreen API: põe a raiz em ecrã inteiro e sai quando o browser sai (Esc)", async () => {
    const raiz = await montarRede(true);
    botao(raiz).click(); await espera(20);
    expect((raiz as J).requestFullscreen).toHaveBeenCalledTimes(1);
    expect(raiz.classList.contains("rd-fs")).toBe(true);
    expect(botao(raiz).getAttribute("aria-pressed")).toBe("true");
    expect(botao(raiz).getAttribute("aria-label")).toBe("Sair do ecrã inteiro (Esc)");
    expect(botao(raiz).textContent).toContain("Sair do ecrã inteiro");
    expect(document.activeElement).toBe(botao(raiz));
    // o browser sai sozinho (Esc): o painel volta ao normal
    muda(null); await espera(20);
    expect(raiz.classList.contains("rd-fs")).toBe(false);
    expect(botao(raiz).getAttribute("aria-label")).toBe("Ecrã inteiro");
    expect(document.body.style.overflow).toBe("");
  });

  it("com a Fullscreen API: o mesmo botão sai e pede ao browser para sair", async () => {
    const raiz = await montarRede(true);
    botao(raiz).click(); await espera(20);
    botao(raiz).click(); await espera(20);
    expect((document as J).exitFullscreen).toHaveBeenCalledTimes(1);
    expect(fsEl).toBeNull();
    expect(raiz.classList.contains("rd-fs")).toBe(false);
    expect(document.activeElement).toBe(botao(raiz));
  });

  it("sem a Fullscreen API (iPhone Safari): modo só em CSS, Esc sai", async () => {
    const raiz = await montarRede(false);
    botao(raiz).click(); await espera(20);
    expect(raiz.classList.contains("rd-fs")).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");
    botao(raiz).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await espera(20);
    expect(raiz.classList.contains("rd-fs")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });

  it("Esc com a Pergunta à Olyvia aberta fecha só a pergunta", async () => {
    const raiz = await montarRede(false);
    botao(raiz).click(); await espera(20);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true })); await espera(20);
    expect((raiz.querySelector("#ask") as HTMLElement).hidden).toBe(false);
    (raiz.querySelector("#askQ") as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await espera(20);
    expect((raiz.querySelector("#ask") as HTMLElement).hidden).toBe(true);
    expect(raiz.classList.contains("rd-fs")).toBe(true);
  });

  it("redesenho ao vivo na mesma raiz: continua na Rede com um ponto escolhido; sem ele, sai limpo", async () => {
    const raiz = await montarRede(false);
    botao(raiz).click(); await espera(20);
    const remontar = async (hash: string) => {
      parar?.(); raiz.innerHTML = MARKUP; location.hash = hash;
      const r = arrancarMaquete(montarD(base() as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true }) as unknown;
      parar = typeof r === "function" ? (r as () => void) : null; await espera(40);
    };
    await remontar("#/ligacoes/no/x.snap.negocios");
    expect(raiz.querySelector("#lgVp")).not.toBeNull();
    expect(raiz.classList.contains("rd-fs")).toBe(true);
    expect(botao(raiz).getAttribute("aria-label")).toBe("Sair do ecrã inteiro (Esc)");
    expect(document.body.style.overflow).toBe("hidden");
    await remontar("#/ligacoes");
    expect(raiz.querySelector("#lgVp")).toBeNull();
    expect(raiz.classList.contains("rd-fs")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });

  it("sai sozinho quando a Rede deixa de estar à vista (outro separador)", async () => {
    const raiz = await montarRede(false);
    botao(raiz).click(); await espera(20);
    location.hash = "#/pulso"; window.dispatchEvent(new HashChangeEvent("hashchange")); await espera(60);
    expect(raiz.querySelector("#lgVp")).toBeNull();
    expect(raiz.classList.contains("rd-fs")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });
});
