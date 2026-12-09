import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 09/12 · lote 4 (polimento, o ecrã fica como está): plurais com pl(), secções vazias com none(…), title nos textos cortados,
// sinal de menos verdadeiro (−) e o .sl do simulador separado do .sl dos diapositivos da reunião.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number, custo: number, mo: number, mat: number) => ({ preco_linhas: pf, custo_linhas: custo, mao_obra: mo, custo_materiais: mat, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: mo ? 20 : 0, n_linhas: 4, n_congeladas: mo ? 4 : 0 });
const ct = (id: string, assinado: string | null, ec: string | null) => ({ id, numero: "CT-" + id, estado: assinado ? "signed" : "draft", assinado, ec, ec_emitida_em: ec ? assinado : null, total: 1230, total_sem_iva: 1000, adenda: false, pos: [] });
const orc = (id: string, c: J, aceite: string | null) => ({ id, versao: 1, estado: aceite ? "aceite" : "enviado", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite, preco_final: 1000, total_com_iva: 1230, calc: c });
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
    // em obra (EC emitida)
    { id: "n1", numero: 101, titulo: "Casa de banho Carla", cliente: "Carla Nunes", cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", obra_ids: [],
      estado: "ganho", fase: 5, criado: "2026-10-20", ganho_em: "2026-11-04T10:00:00Z",
      orcamentos: [orc("q1", calc(1000, 800, 500, 300), "2026-11-03T10:00:00Z")], contratos: [ct("c1", "2026-11-04", "EC-1")], faturas: [] },
    { id: "n2", numero: 102, titulo: "Cozinha Bruno", cliente: "Bruno Costa", cliente_colaborador: false, linha: "coz", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 5, criado: "2026-10-21", ganho_em: null,
      orcamentos: [orc("q2", calc(1000, 600, 400, 200), "2026-11-05T10:00:00Z")], contratos: [ct("c2", "2026-11-08", "EC-2")], faturas: [] },
    // aceite, contrato assinado, ainda sem EC: um só negócio na etapa «por assinar/sem EC»
    { id: "n3", numero: 103, titulo: "Remodelação Duarte", cliente: "Duarte Reis", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 4, criado: "2026-10-22", ganho_em: null,
      orcamentos: [orc("q3", calc(1000, 500, 300, 200), "2026-11-10T10:00:00Z")], contratos: [ct("c3", "2026-11-12", null)], faturas: [] },
  ],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const txt = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
async function montar(hash: string, b: J = base(), opts: J = {}) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(b as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true, ...opts }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("10 · plurais com pl()", () => {
  it("com um só negócio na etapa: «1 negócio», nunca «1 negócios»", async () => {
    const raiz = await montar("#/geral");
    const v = txt(raiz.querySelector("#view"));
    expect(v).toMatch(/\b1 negócio ·/);
    expect(v).not.toMatch(/\b1 negócios\b/);
    expect(v).toContain("Excluídos por qualidade: 0 negócios, 0 faturas");
  });
});

describe("13 · secções vazias mostram uma mensagem e não só o título", () => {
  it("Faturação sem faturas nem POs", async () => {
    const raiz = await montar("#/faturacao");
    const v = txt(raiz.querySelector("#view"));
    expect(v).toContain("Sem faturas emitidas");
    expect(v).toContain("Sem encomendas a fornecedor");
  });
  it("Obras sem obras válidas: mensagem em vez do cabeçalho do Gantt", async () => {
    const raiz = await montar("#/obras");
    const v = raiz.querySelector("#view")!;
    expect(txt(v)).toContain("Sem obras válidas");
    expect(txt(v)).not.toContain("Invalid Date");
    expect(v.querySelector(".gxc")).toBeNull();
  });
  it("Pessoas sem ninguém na Equipa", async () => {
    const b = base(); b.sA.pessoas = []; b.sA.oficios[0].nomes = [];
    const raiz = await montar("#/pessoas", b);
    expect(txt(raiz.querySelector("#view"))).toContain("Sem pessoas registadas");
  });
});

describe("7 · textos cortados com title", () => {
  it("o nome do cliente cortado em Negócios leva title", async () => {
    const raiz = await montar("#/negocios");
    expect(raiz.querySelector('#view .tn.ell[title="Carla Nunes"]')).toBeTruthy();
  });
  it("com «Ocultar nomes», o title também vai oculto", async () => {
    const raiz = await montar("#/negocios", base(), { priv: true });
    expect(raiz.querySelector('#view .tn.ell[title="C. N."]')).toBeTruthy();
    expect(raiz.querySelector('#view [title="Carla Nunes"]')).toBeNull();
  });
});

describe("11 · sinal de menos verdadeiro", () => {
  it("margem negativa sai com «−» e não com o hífen", async () => {
    const b = base(); b.sB[0].orcamentos[0].calc = calc(1000, 1200, 500, 700);
    const raiz = await montar("#/negocios", b);
    const v = txt(raiz.querySelector("#view"));
    expect(v).toMatch(/−200\s?€/);
    expect(v).toMatch(/−20,0\s?%/);
    expect(v).not.toMatch(/-200\s?€|-20,0\s?%/);
  });
});

describe("1 · o .sl do simulador não é o .sl dos diapositivos", () => {
  const css = readFileSync(resolve(__dirname, "maquete/maquete.css"), "utf8");
  it("as regras do simulador estão dentro da .sgrid e anulam o diapositivo escondido", () => {
    expect(css).toContain(".cg-root .sgrid .sl{position:static;inset:auto;opacity:1;visibility:visible;transform:none;");
    expect(css).toContain(".cg-root .sgrid .sl label{");
    expect(css).not.toMatch(/^\.cg-root \.sl (label|input|small)\b/m);
    // os diapositivos continuam com as regras deles
    expect(css).toMatch(/^\.cg-root \.sl\{position:absolute;inset:0;[^\n]*visibility:hidden\}/m);
  });
  it("os cursores do simulador estão dentro da .sgrid", async () => {
    const raiz = await montar("#/geral");
    const sl = raiz.querySelectorAll(".sgrid > .sl");
    expect(sl.length).toBe(4);
    sl.forEach((d) => expect(d.closest(".sgrid")).toBeTruthy());
  });
});

// 09/12 · os botões flutuantes da app tapavam a caixa de pergunta do Analista: o painel deixa espaço livre em baixo
describe("Analista · espaço para os botões flutuantes da app", () => {
  it("o painel tem margem em baixo (72 px; 88 px a partir de 640 px)", () => {
    const css = readFileSync(resolve(__dirname, "maquete/maquete.css"), "utf8");
    expect(css).toContain(".cg-root .an{padding-bottom:calc(72px + env(safe-area-inset-bottom,0px))}");
    expect(css).toContain("@media (min-width:640px){.cg-root .an{padding-bottom:calc(88px + env(safe-area-inset-bottom,0px))}}");
  });
});
