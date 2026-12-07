import { afterEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 07/12 · erros de base: aceite sem preço, empresa sem equipamentos, empresa sem custos fixos.
type Q = Record<string, unknown>;
const base = (o: { pf?: number | null; estrutura?: Q[]; horas_mes?: number; equipamentos?: Q[] } = {}): BaseCG => ({
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: o.horas_mes ?? 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: o.estrutura ?? [], oficios: [], cargos: [], pessoas: [],
    equipamentos: o.equipamentos ?? [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: [], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: o.pf === undefined ? 1000 : o.pf, calc: { preco_linhas: 1000, custo_linhas: 600, mao_obra: 300, custo_materiais: 200, consumiveis: 0, equipamentos: 0, estrutura: 100, ajuste: 0, horas: 10 } }] }],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
let parar: (() => void) | null = null;
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });
function montar(b: BaseCG, hash = "") {
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  location.hash = hash;
  const r = arrancarMaquete(montarD(b, {}, null), raiz, { semAnimacao: true }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  return raiz;
}
const ESTR = [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }];

describe("Controlo de Gestão · erros de base", () => {
  it("proposta aceite a 0 € não encrava o painel e fica fora com o motivo", () => {
    const t0 = Date.now();
    const raiz = montar(base({ pf: 0, estrutura: ESTR }));
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(raiz.textContent).not.toContain("Infinity");
    location.hash = "#/negocios"; window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(raiz.innerHTML).toContain("Proposta aceite sem preço (0 €)");
  });

  it("empresa sem equipamentos: o separador Equipamentos abre com o aviso", () => {
    const raiz = montar(base({ estrutura: ESTR }), "#/equipamentos");
    expect(raiz.textContent).toContain("Sem equipamentos registados");
  });

  it("sem custos fixos a margem não fica a 100 % e há aviso", () => {
    const raiz = montar(base({ estrutura: [] }), "#/geral");
    expect(raiz.textContent).toContain("Faltam os custos fixos da empresa");
    expect(raiz.textContent).not.toMatch(/100,0\s?%/);
    expect(raiz.textContent).toMatch(/40,0\s?%/); // (1000 − 600) ÷ 1000
    expect(raiz.textContent).not.toContain("NaN");
  });

  it("horas do mês a 0: aviso e sem NaN", () => {
    const raiz = montar(base({ estrutura: ESTR, horas_mes: 0 }), "#/geral");
    expect(raiz.textContent).toContain("Faltam os custos fixos da empresa");
    expect(raiz.textContent).not.toContain("NaN");
  });
});
