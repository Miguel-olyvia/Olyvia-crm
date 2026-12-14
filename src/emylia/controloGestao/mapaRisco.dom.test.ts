import { afterEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 14/12 · Mapa de risco redesenhado (só visual e interação): eixo log, etiquetas sem sobreposição, alvo pelo ponto mais próximo,
// zoom, filtros nas pastilhas e lista «Abaixo do mínimo». Regra fixa: todos os negócios da carteira continuam no mapa.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number, custo: number) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: 0, custo_materiais: custo, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 0, n_linhas: 2, n_congeladas: 0 });
const ct = (id: string) => ({ id, numero: "CT-" + id, estado: "signed", assinado: "2026-11-04", ec: "EC-" + id, ec_emitida_em: "2026-11-04", total: 1230, total_sem_iva: 1000, adenda: false, pos: [] });
const orc = (id: string, pf: number, custo: number) => ({ id, versao: 1, estado: "aceite", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite: "2026-11-03T10:00:00Z", preco_final: pf, total_com_iva: pf * 1.23, calc: calc(pf, custo) });
const neg = (numero: number, linha: string, pf: number, custo: number) => ({ id: "n" + numero, numero, titulo: "Obra " + numero, cliente: `Maria Fernandes ${numero}`, cliente_colaborador: false, linha, comercial: "Ana Silva", obra_ids: [],
  estado: "aberto", fase: 5, criado: "2026-10-20", ganho_em: null, orcamentos: [orc("q" + numero, pf, custo)], contratos: [ct("c" + numero)], faturas: [] });
// [número, linha, preço, custo] — mínimos: wc 28 %, coz 30 %, geral 25 % (por omissão); alvo 35 %
const NEGS: [number, string, number, number][] = [
  [201, "geral", 1200, 840], // 30 %
  [202, "wc", 2500, 2000], // 20 % · abaixo
  [203, "coz", 9000, 7200], // 20 % · abaixo
  [204, "coz", 9100, 7300], // ~19,8 % · abaixo, colado ao 203
  [205, "geral", 55000, 30000], // ~45,5 %
  [206, "wc", 3000, 900], // 70 % · acima do eixo (▲)
  [207, "geral", 4000, 6000], // −50 % · negativa, abaixo
  [208, "geral", 1500, 4500], // −200 % · abaixo do eixo (▼)
  [209, "coz", 60000, 50000], // ~16,7 % · abaixo, maior € em falta
  [210, "geral", 5000, 3500], // 30 %
  [211, "geral", 5000, 3510], // 29,8 % · sobreposto ao 210
];
const base = (): J => ({
  versao: 1, gerado_em: "2026-12-09T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR },
    margem_linha: [{ linha: "wc", margem_minima: 28 }, { linha: "coz", margem_minima: 30 }], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
    oficios: [{ id: "of1", nome: "Pedreiro", fonte: "rh", n: 1, nomes: ["Lucas Andrade"], custo_hora: 15, ativo: true }],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [...NEGS.map(([n, l, pf, c]) => neg(n, l, pf, c)), neg(299, "geral", 0, 500)], // 299: aceite sem preço — fica fora da carteira pela regra de qualidade
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function montar(opts: J = {}) {
  parar?.(); document.body.innerHTML = ""; location.hash = "#/pulso";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base() as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true, ...opts }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });
const pts = (raiz: Element) => [...raiz.querySelectorAll<SVGGElement>("#risk .pt")];
const pt = (raiz: Element, nr: number) => raiz.querySelector<SVGGElement>(`#risk .pt[data-nr="${nr}"]`)!;
const xy = (el: Element) => ({ x: +el.getAttribute("data-cx")!, y: +el.getAttribute("data-cy")! });
// o jsdom não tem caixa: getBoundingClientRect dá 0, por isso clientX/Y = coordenadas do viewBox
const ev = (el: Element, tipo: string, x: number, y: number) => el.dispatchEvent(new MouseEvent(tipo, { bubbles: true, clientX: x, clientY: y, button: 0 }));
const hit = (raiz: Element) => raiz.querySelector("#risk .rk-hit")!;
const NRS = NEGS.map((n) => String(n[0])).sort();

describe("Mapa de risco · todos os negócios continuam no mapa", () => {
  it("um ponto por negócio da carteira (com ▲ acima de 50 % e ▼ abaixo de −100 %); sem preço fica fora pela regra de qualidade", async () => {
    const raiz = await montar();
    const svg = raiz.querySelector("#risk svg")!;
    expect(pts(raiz).map((p) => p.dataset.nr).sort()).toEqual(NRS);
    expect(svg.getAttribute("data-n")).toBe(String(NEGS.length));
    expect(pts(raiz).filter((p) => p.classList.contains("out"))).toHaveLength(0);
    expect(pt(raiz, 206).dataset.sh).toBe("up");
    expect(pt(raiz, 208).dataset.sh).toBe("dn");
    expect(pt(raiz, 207).dataset.sh).toBe("c"); // −50 % no eixo
    const nota = raiz.querySelector("#risk .rk-nt")!.textContent!;
    expect(nota).toMatch(/▲ 1 negócio acima de 50/);
    expect(nota).toMatch(/▼ 1 negócio abaixo de .100/);
    expect(raiz.querySelector('#risk .pt[data-nr="299"]')).toBeNull();
  });

  it("escala logarítmica: posição monotónica no preço e décadas com a mesma largura", async () => {
    const raiz = await montar();
    const ps = NEGS.filter((n) => n[0] !== 211).map(([nr, , pf]) => ({ pf, x: xy(pt(raiz, nr)).x })).sort((a, b) => a.pf - b.pf);
    for (let i = 1; i < ps.length; i++) expect(ps[i].x).toBeGreaterThan(ps[i - 1].x);
    const tk = new Map([...raiz.querySelectorAll("#risk .rk-xt")].map((t) => [t.textContent!.replace(/\s/g, " "), +t.getAttribute("x")!]));
    for (const k of ["1 k €", "2 k €", "5 k €", "10 k €", "20 k €", "50 k €"]) expect(tk.has(k)).toBe(true);
    expect(Math.abs((tk.get("10 k €")! - tk.get("1 k €")!) - (tk.get("50 k €")! - tk.get("5 k €")!))).toBeLessThan(0.3);
  });

  it("etiquetas só dos abaixo do mínimo, caixas sem se intersetarem e sem capturar cliques", async () => {
    const raiz = await montar();
    const lbs = [...raiz.querySelectorAll<SVGGElement>("#risk .lb")];
    expect(lbs.length).toBeGreaterThanOrEqual(3);
    const bx = new Set(pts(raiz).filter((p) => p.classList.contains("bx")).map((p) => p.dataset.nr));
    lbs.forEach((l) => expect(bx.has(l.dataset.nr)).toBe(true));
    const cx = lbs.map((l) => l.dataset.b!.split(",").map(Number));
    for (let i = 0; i < cx.length; i++) for (let j = i + 1; j < cx.length; j++) {
      const [ax, ay, aw, ah] = cx[i], [bxx, by, bw, bh] = cx[j];
      expect(ax < bxx + bw && bxx < ax + aw && ay < by + bh && by < ay + ah).toBe(false);
    }
    expect(raiz.querySelector("#risk .lbs")!.getAttribute("aria-hidden")).toBe("true");
    // a etiqueta do maior € em falta (209) cabe sempre primeiro
    expect(lbs.some((l) => l.dataset.nr === "209")).toBe(true);
  });
});

describe("Mapa de risco · interação", () => {
  it("clique abre o negócio mais próximo, mesmo com pontos sobrepostos; longe de tudo não abre nada", async () => {
    const raiz = await montar();
    const a = xy(pt(raiz, 210)), b = xy(pt(raiz, 211));
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(3); // de facto sobrepostos
    ev(hit(raiz), "click", a.x, a.y); await espera(20);
    expect(location.hash).toBe("#/pulso/neg/210");
    location.hash = "#/pulso"; await espera(20);
    ev(hit(raiz), "click", b.x, b.y + 0.05); await espera(20);
    expect(location.hash).toBe("#/pulso/neg/211");
    location.hash = "#/pulso"; await espera(20);
    ev(hit(raiz), "click", a.x + 4, a.y + 4); await espera(20); // dentro do raio de 18 px
    expect(location.hash).toMatch(/#\/pulso\/neg\/21[01]$/);
    location.hash = "#/pulso"; await espera(20);
    const g = raiz.querySelector("#risk .rk-hit")!; const x = +g.getAttribute("x")! + 2, y = +g.getAttribute("y")! + 2;
    ev(g, "click", x, y); await espera(20);
    expect(location.hash).toBe("#/pulso");
  });

  it("passar o rato realça o ponto e o tooltip traz Nº, cliente, linha, preço, margem, mínimo e diferença em €", async () => {
    const raiz = await montar();
    const p = xy(pt(raiz, 209));
    ev(hit(raiz), "pointermove", p.x + 3, p.y);
    expect(pt(raiz, 209).classList.contains("cur")).toBe(true);
    expect(raiz.querySelector(".rk-it.cur")!.getAttribute("data-rnr")).toBe("209");
    const t = raiz.querySelector("#tip")!.textContent!.replace(/\s/g, " ");
    expect(t).toMatch(/Nº 209 · Maria Fernandes 209 · Cozinhas · 60 ?000 € · margem esperada 16,7 ?% · mínimo 30 ?% · faltam 8 ?000 € para o mínimo/);
  });

  it("pastilhas: filtrar esbate os outros mas não remove nenhum; volta atrás no segundo clique", async () => {
    const raiz = await montar();
    const b = raiz.querySelector<HTMLButtonElement>('[data-risk="coz"]')!;
    b.click();
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(raiz.querySelector("#risk")!.classList.contains("hi")).toBe(true);
    expect(pts(raiz)).toHaveLength(NEGS.length);
    expect(pts(raiz).filter((p) => p.classList.contains("on")).map((p) => p.dataset.nr).sort()).toEqual(["203", "204", "209"]);
    const ab = raiz.querySelector<HTMLButtonElement>('[data-risk="abaixo"]')!;
    ab.click();
    expect(b.getAttribute("aria-pressed")).toBe("false");
    expect(ab.getAttribute("aria-pressed")).toBe("true");
    expect(pts(raiz).filter((p) => p.classList.contains("on")).map((p) => p.dataset.nr).sort()).toEqual(["202", "203", "204", "207", "208", "209"]);
    ab.click();
    expect(raiz.querySelector("#risk")!.classList.contains("hi")).toBe(false);
    expect(pts(raiz)).toHaveLength(NEGS.length);
  });

  it("zoom por retângulo amplia; Repor vista e duplo clique repõem; os pontos nunca saem do DOM", async () => {
    const raiz = await montar();
    const r = raiz.querySelector<HTMLButtonElement>("[data-riskz]")!;
    expect(r.disabled).toBe(true);
    const a = xy(pt(raiz, 203)), c = xy(pt(raiz, 210));
    ev(hit(raiz), "pointerdown", Math.min(a.x, c.x) - 30, Math.min(a.y, c.y) - 30);
    ev(hit(raiz), "pointermove", Math.max(a.x, c.x) + 30, Math.max(a.y, c.y) + 30);
    ev(document.body, "pointerup", Math.max(a.x, c.x) + 30, Math.max(a.y, c.y) + 30);
    expect(raiz.querySelector("#risk svg")!.classList.contains("zoomed")).toBe(true);
    expect(raiz.querySelector<HTMLButtonElement>("[data-riskz]")!.disabled).toBe(false);
    expect(pts(raiz)).toHaveLength(NEGS.length);
    expect(pts(raiz).filter((p) => !p.classList.contains("out")).map((p) => p.dataset.nr)).toEqual(expect.arrayContaining(["203", "210"]));
    expect(pt(raiz, 205).classList.contains("out")).toBe(true);
    expect(raiz.querySelector("#riskNote")!.textContent).toMatch(/Vista ampliada: \d+ negócios fora da vista/);
    // o clique que termina o arrasto não abre negócio nenhum
    ev(hit(raiz), "click", a.x, a.y); await espera(20);
    expect(location.hash).toBe("#/pulso");
    raiz.querySelector<HTMLButtonElement>("[data-riskz]")!.click();
    expect(raiz.querySelector("#risk svg")!.classList.contains("zoomed")).toBe(false);
    expect(pts(raiz).filter((p) => p.classList.contains("out"))).toHaveLength(0);
    // de novo, e repor com duplo clique
    ev(hit(raiz), "pointerdown", 200, 100); ev(hit(raiz), "pointermove", 400, 250); ev(document.body, "pointerup", 400, 250);
    expect(raiz.querySelector("#risk svg")!.classList.contains("zoomed")).toBe(true);
    ev(hit(raiz), "dblclick", 300, 200);
    expect(raiz.querySelector("#risk svg")!.classList.contains("zoomed")).toBe(false);
    expect(pts(raiz)).toHaveLength(NEGS.length);
  });

  it("lista «Abaixo do mínimo» pelo € em falta, ligada ao ponto (realce e abrir)", async () => {
    const raiz = await montar();
    const it = [...raiz.querySelectorAll<HTMLButtonElement>(".rk-it")];
    expect(it.map((b) => b.dataset.rnr)).toEqual(["209", "208", "207", "204", "203", "202"]);
    const v = it.map((b) => +b.querySelector(".v")!.firstChild!.textContent!.replace(/\D/g, ""));
    for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThanOrEqual(v[i - 1]);
    it[2].dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    expect(pt(raiz, 207).classList.contains("cur")).toBe(true);
    expect(raiz.querySelector("#risk .rk-ring")!.classList.contains("on")).toBe(true);
    it[0].click(); await espera(20);
    expect(location.hash).toBe("#/pulso/neg/209");
  });

  it("teclado: um só ponto no Tab, setas percorrem os pontos e Enter abre", async () => {
    const raiz = await montar();
    const zero = pts(raiz).filter((p) => p.getAttribute("tabindex") === "0");
    expect(zero).toHaveLength(1);
    zero[0].focus();
    zero[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    const a = document.activeElement as SVGGElement;
    expect(a).not.toBe(zero[0]);
    expect(a.classList.contains("pt")).toBe(true);
    expect(a.getAttribute("tabindex")).toBe("0");
    expect(zero[0].getAttribute("tabindex")).toBe("-1");
    a.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await espera(20);
    expect(location.hash).toBe(`#/pulso/neg/${a.dataset.nr}`);
  });

  it("«Ocultar nomes»: tooltip, rótulos e lista só com iniciais", async () => {
    const raiz = await montar({ priv: true });
    const html = raiz.querySelector("#risk")!.innerHTML + raiz.querySelector(".rk-ab")!.innerHTML;
    expect(html).not.toMatch(/Maria|Fernandes/);
    expect(pt(raiz, 209).dataset.tip).toContain("M. F. 2.");
    expect(raiz.querySelector('.rk-it[data-rnr="209"]')!.textContent).toContain("M. F. 2.");
  });
});
