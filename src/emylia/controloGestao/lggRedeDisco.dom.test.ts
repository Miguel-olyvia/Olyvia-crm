import { afterEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 10/12 · Ligações › Análise de gestão › Rede: os negócios à volta de cada passo ficam dentro do raio máximo (metade da distância ao
// passo vizinho). Com muitos negócios: disco em espiral, parados primeiro, o resto no selo «+N». Com poucos: os anéis de sempre.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
// fase 0 = Por contactar, 1 = Contacto, 2 = Visita (sem proposta nem EC); criado há muito tempo = parado (mais de 14 dias no passo)
const neg = (i: number, fase: number, parado: boolean) => ({ id: "n" + i, numero: 1000 + i, titulo: "Obra " + i, cliente: "Cliente " + i, cliente_colaborador: false, linha: "geral",
  comercial: "Ana Silva", obra_ids: [], estado: "aberto", fase, criado: parado ? "2026-01-05" : "2026-12-08", ganho_em: null, orcamentos: [], contratos: [], faturas: [] });
const N_GRANDE = 400, N_PARADOS = 60;
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [], pessoas: [], equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [
    ...Array.from({ length: 5 }, (_, i) => neg(i, 0, false)),
    // os parados vêm misturados no meio dos outros: têm de aparecer primeiro na mesma
    ...Array.from({ length: N_GRANDE }, (_, i) => neg(100 + i, 1, i % 6 === 3 && i < N_PARADOS * 6)),
    ...Array.from({ length: 3 }, (_, i) => neg(900 + i, 2, i === 1)),
  ],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function montar() {
  parar?.(); document.body.innerHTML = ""; location.hash = "#/ligacoes";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base() as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

type Passo = { k: string; x: number; y: number; r: number; dots: SVGCircleElement[]; mais: SVGGElement | null };
/** os passos da rede pela ordem do desenho: cada g.lgg-nd seguido das suas bolinhas e do selo «+N» */
function passos(raiz: Element): Passo[] {
  const svg = raiz.querySelector("#lggRd"); expect(svg).not.toBeNull();
  const out: Passo[] = [];
  const nd = svg!.querySelector("g.lgg-nd")!.parentElement!;
  for (const el of Array.from(nd.children)) {
    if (el.matches("g.lgg-nd")) { const c = el.querySelector("circle.c")!; out.push({ k: el.getAttribute("data-lggf")!, x: +c.getAttribute("cx")!, y: +c.getAttribute("cy")!, r: +c.getAttribute("r")!, dots: [], mais: null }); }
    else if (el.matches("circle.lgg-dn")) out[out.length - 1].dots.push(el as SVGCircleElement);
    else if (el.matches("g.lgg-mais")) out[out.length - 1].mais = el as SVGGElement;
  }
  return out;
}
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const pos = (c: Element) => ({ x: +c.getAttribute("cx")!, y: +c.getAttribute("cy")! });

describe("Rede: negócios à volta de cada passo sem invadir os vizinhos", () => {
  it("abre na vista Análise de gestão › Rede", async () => {
    const raiz = await montar();
    expect(raiz.querySelector('[data-lgv="gestao"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(raiz.querySelector('[data-lggv="rede"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(passos(raiz).map((p) => p.k)).toEqual(["contactar", "contacto", "visita", "negocio", "financeiro", "arranque", "obra", "receber", "fechado"]);
  });

  it("(a) com 400 negócios nenhuma bolinha passa de metade da distância ao passo vizinho", async () => {
    const P = passos(await montar());
    P.forEach((p, i) => {
      const meia = Math.min(...[P[i - 1], P[i + 1]].filter(Boolean).map((q) => dist(p, q) / 2));
      p.dots.forEach((c) => {
        const d = dist(p, pos(c)) + +c.getAttribute("r")!;
        expect(d, `${p.k} · ${c.getAttribute("data-lggn")}`).toBeLessThanOrEqual(meia);
      });
    });
    const g = P[1];
    expect(g.dots.length).toBeGreaterThan(40);
    expect(g.dots.length).toBeLessThan(N_GRANDE);
    // bolinhas mais pequenas, nunca abaixo de 2,5 px; os parados continuam maiores
    const rN = g.dots.filter((c) => !c.classList.contains("pr")).map((c) => +c.getAttribute("r")!);
    const rP = g.dots.filter((c) => c.classList.contains("pr")).map((c) => +c.getAttribute("r")!);
    expect(Math.min(...rN)).toBeGreaterThanOrEqual(2.5);
    expect(Math.max(...rN)).toBeLessThan(4.5);
    expect(Math.min(...rP)).toBeGreaterThan(Math.max(...rN));
  });

  it("(b) os parados aparecem todos e antes dos outros", async () => {
    const g = passos(await montar())[1];
    const pr = g.dots.map((c) => c.classList.contains("pr"));
    expect(pr.filter(Boolean).length).toBe(N_PARADOS);
    expect(pr.slice(0, N_PARADOS).every(Boolean)).toBe(true);
    // teclado: com mais de 40 bolinhas, só os parados ficam no Tab; os outros continuam clicáveis e com nome
    g.dots.forEach((c) => {
      expect(c.getAttribute("tabindex")).toBe(c.classList.contains("pr") ? "0" : "-1");
      expect(c.getAttribute("aria-label")).toMatch(/^Nº \d+/);
      expect(c.querySelector("title")).not.toBeNull();
    });
  });

  it("(c) o selo «+N» mostra os que ficaram de fora e abre a lista do passo", async () => {
    const raiz = await montar();
    const g = passos(raiz)[1], resto = N_GRANDE - g.dots.length;
    expect(g.mais).not.toBeNull();
    expect((g.mais!.querySelector("text")!.textContent ?? "").trim()).toBe(`+${resto}`);
    expect(g.mais!.getAttribute("aria-label")).toBe(`Mais ${resto} negócios neste passo; carrega no passo para ver todos`);
    expect(g.mais!.getAttribute("data-lggf")).toBe("contacto");
    expect(passos(raiz)[0].mais).toBeNull();
    g.mais!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await espera(30);
    expect(raiz.querySelector('g.lgg-nd[data-lggf="contacto"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(raiz.querySelectorAll('#view tr[data-lggn], #view [data-lggn]:not(circle)').length).toBeGreaterThan(0);
  });

  it("o negócio seguido aparece sempre, mesmo além da capacidade", async () => {
    const raiz = await montar();
    const ultimo = String(1000 + 100 + N_GRANDE - 1);
    expect(passos(raiz)[1].dots.some((c) => c.getAttribute("data-lggn") === ultimo)).toBe(false);
    raiz.querySelector<HTMLElement>('g.lgg-nd[data-lggf="contacto"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await espera(30);
    const linha = raiz.querySelector<HTMLElement>(`#view [data-lggn="${ultimo}"]:not(circle)`);
    expect(linha).not.toBeNull();
    linha!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await espera(30);
    const g = passos(raiz)[1];
    const eu = g.dots.find((c) => c.getAttribute("data-lggn") === ultimo);
    expect(eu).toBeDefined();
    expect(eu!.classList.contains("eu")).toBe(true);
    expect(eu!.getAttribute("r")).toBe("7");
    expect(eu!.getAttribute("tabindex")).toBe("0");
    expect(g.dots.filter((c) => c.classList.contains("pr")).length).toBe(N_PARADOS);
    expect((g.mais!.querySelector("text")!.textContent ?? "").trim()).toBe(`+${N_GRANDE - g.dots.length}`);
  });

  it("(d) com poucos negócios o desenho fica igual (anéis de 24 a 11 px do passo)", async () => {
    const P = passos(await montar());
    for (const p of [P[0], P[2]]) {
      const n = p.dots.length;
      expect(n).toBeGreaterThan(0);
      expect(p.mais).toBeNull();
      p.dots.forEach((c, j) => {
        const anel = Math.floor(j / 24), cap = Math.min(24, n - anel * 24), ang = -Math.PI / 2 + (2 * Math.PI * (j % 24)) / cap, rr = p.r + 11 + anel * 11;
        expect(Math.abs(+c.getAttribute("cx")! - (p.x + rr * Math.cos(ang)))).toBeLessThan(0.2);
        expect(Math.abs(+c.getAttribute("cy")! - (p.y + rr * Math.sin(ang)))).toBeLessThan(0.2);
        expect(c.getAttribute("r")).toBe(c.classList.contains("pr") ? "5.5" : "4.5");
        expect(c.getAttribute("tabindex")).toBe("0");
      });
    }
  });
});
