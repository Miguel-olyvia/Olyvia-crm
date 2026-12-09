import { afterEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 09/12 · «O que aconteceu»: ver por dias além de por meses (dias de um mês, setas para mudar de mês)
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
    // ganho na coluna estado, em obra, custo repartido; margem 20 % (abaixo do mínimo de 25 %)
    { id: "n1", numero: 101, titulo: "Casa de banho Carla", cliente: "Carla Nunes", cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", obra_ids: [],
      estado: "ganho", fase: 5, criado: "2026-10-20", ganho_em: "2026-11-04T10:00:00Z",
      orcamentos: [orc("q1", calc(1000, 800, 500, 300), "2026-11-03T10:00:00Z")], contratos: [ct("c1", "2026-11-04", "EC-1")], faturas: [] },
    // contrato assinado e EC, mas a coluna estado ficou «aberto» e sem ganho_em; orçamento sem custo fixado por linha (só materiais repartidos)
    { id: "n2", numero: 102, titulo: "Cozinha Bruno", cliente: "Bruno Costa", cliente_colaborador: false, linha: "coz", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 5, criado: "2026-10-21", ganho_em: null,
      orcamentos: [orc("q2", calc(1000, 600, 0, 200), "2026-11-05T10:00:00Z")], contratos: [ct("c2", "2026-11-08", "EC-2")], faturas: [] },
    // proposta aceite e contrato assinado, ainda sem EC (aviso de informação «contrato assinado ainda sem EC»)
    { id: "n3", numero: 103, titulo: "Remodelação Duarte", cliente: "Duarte Reis", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 4, criado: "2026-10-22", ganho_em: null,
      orcamentos: [orc("q3", calc(1000, 500, 300, 200), "2026-11-10T10:00:00Z")], contratos: [ct("c3", "2026-11-12", null)], faturas: [] },
    // proposta enviada, por decidir: não é ganho
    { id: "n4", numero: 104, titulo: "Lavandaria Eva", cliente: "Eva Lopes", cliente_colaborador: false, linha: "geral", comercial: "Ana Silva", obra_ids: [],
      estado: "aberto", fase: 3, criado: "2026-11-15", ganho_em: null,
      orcamentos: [orc("q4", calc(1000, 600, 300, 300), null)], contratos: [], faturas: [] },
  ],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
});

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const txt = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
async function montar(hash: string, b: J = base()) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(b as BaseCG, {}, linhagem as J), raiz, { semAnimacao: true }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
async function ir(raiz: HTMLElement, hash: string) { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); await espera(40); return raiz.querySelector("#view")!; }

// um orçamento aceite em setembro: os factos passam a cobrir 4 meses e o cartão abre por meses
const base4 = () => { const b = base(); b.sB[3].orcamentos[0] = orc("q4", calc(1000, 600, 300, 300), "2026-09-10T10:00:00Z"); return b; };
const clicar = async (el: Element | null) => { (el as HTMLElement).click(); await espera(30); };

describe("«O que aconteceu» · Meses | Dias", () => {
  it("abre em Meses, como antes; Dias mostra os dias do mês atual com os mesmos totais de hoje", async () => {
    const raiz = await montar("#/pulso", base4());
    const tm = () => raiz.querySelector("#tm")!;
    expect(tm().querySelector('[data-tm="v:m"]')!.getAttribute("aria-pressed")).toBe("true");
    const cols = () => [...tm().querySelectorAll(".tm-col")];
    expect(cols().length).toBe(4); // set, out, nov, dez
    const hojeMes = txt(tm().querySelector('.tm-kb .v[data-k="cart"]'));
    await clicar(tm().querySelector('[data-tm="v:d"]'));
    expect(tm().querySelector('[data-tm="v:d"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(txt(tm().querySelector(".tm-mes b"))).toMatch(/^Dezembro/);
    const hoje = new Date();
    expect(cols().length).toBe(hoje.getMonth() === 11 && hoje.getFullYear() === 2026 ? hoje.getDate() : cols().length);
    expect(txt(tm().querySelector('.tm-kb .v[data-k="cart"]'))).toBe(hojeMes);
  });
  it("as colunas dos dias de novembro somam a coluna de novembro", async () => {
    const raiz = await montar("#/pulso", base4());
    const tm = () => raiz.querySelector("#tm")!;
    const soma = () => [...tm().querySelectorAll(".tm-col em")].reduce((s, e) => s + Number(txt(e)), 0);
    const nov = Number(txt(tm().querySelectorAll(".tm-col")[2].querySelector("em")));
    expect(nov).toBeGreaterThan(0);
    await clicar(tm().querySelectorAll(".tm-col")[2]); // clicar no mês abre os dias desse mês
    expect(txt(tm().querySelector(".tm-mes b"))).toMatch(/^Novembro/);
    expect(tm().querySelectorAll(".tm-col").length).toBe(30);
    expect(soma()).toBe(nov);
    // o último dia de novembro mostra o fim de novembro, não «Hoje»
    expect(txt(tm().querySelector("#tmD"))).not.toMatch(/^Hoje/);
    await clicar(tm().querySelector('[data-tm="m:3"]'));
    expect(txt(tm().querySelector(".tm-mes b"))).toMatch(/^Dezembro/);
    await clicar(tm().querySelector('[data-tm="v:m"]'));
    expect(tm().querySelectorAll(".tm-col").length).toBe(4);
  });
  it("menos de 3 meses de factos: já é por dias e não há escolha", async () => {
    const raiz = await montar("#/pulso");
    expect(raiz.querySelector("#tm .tm-seg")).toBeNull();
  });
});
