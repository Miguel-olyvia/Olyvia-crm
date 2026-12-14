import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 07/12 · Analista: com «Ocultar nomes» nada leva nomes de clientes para o modelo (histórico e pergunta incluídos), o estado
// sobrevive aos redesenhos ao vivo, e sair do painel pára o pedido em curso.
const base = (): BaseCG => ({
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }], oficios: [], cargos: [], pessoas: [],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: [], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: 600, mao_obra: 300, custo_materiais: 200, consumiveis: 0, equipamentos: 0, estrutura: 100, ajuste: 0, horas: 10 } }] }],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

type Msg = { role: string; content: string };
let entradas: Msg[][] = [];
let resposta = "O cliente Bruno Costa está bem.";
let esperar: ((s: AbortSignal) => Promise<void>) | null = null;
const motor = {
  use: (n: string) => n === "sample"
    ? async (input: Msg[], o: { signal?: AbortSignal }) => { entradas.push(input); if (esperar && o.signal) await esperar(o.signal); return { text: resposta }; }
    : null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
function montar(opts: Record<string, unknown> = {}) {
  parar?.(); document.body.innerHTML = "";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao: true, claude: motor, ...opts }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  return raiz;
}
async function perguntar(raiz: HTMLElement, q: string) {
  if ((raiz.querySelector("#an") as HTMLElement).hidden) (raiz.querySelector("#anBtn") as HTMLButtonElement).click();
  (raiz.querySelector("#anQ") as HTMLTextAreaElement).value = q;
  (raiz.querySelector("#anF") as HTMLFormElement).dispatchEvent(new Event("submit", { cancelable: true }));
  await espera(60);
}
const texto = (i: Msg[]) => i.slice(1).map((m) => m.content).join("\n"); // sem as regras do sistema

beforeEach(() => { entradas = []; esperar = null; resposta = "O cliente Bruno Costa está bem."; sessionStorage.clear(); location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; });

describe("Analista · privacidade e fim do pedido", () => {
  it("com «Ocultar nomes» a pergunta e o histórico vão sem nomes de clientes", async () => {
    const raiz = montar();
    await espera(50);
    await perguntar(raiz, "Como está o Bruno Costa?");
    expect(texto(entradas[0])).toContain("Bruno Costa"); // sem ocultar: vai como está
    (raiz.querySelector("#privBtn") as HTMLButtonElement).click();
    await perguntar(raiz, "E a obra do costa?");
    const t = texto(entradas[1]);
    expect(t).not.toMatch(/bruno|costa/i);
    expect(t).toContain("B. C."); // a resposta anterior, no histórico
    expect(t).toContain("E a obra do C.?");
    // no ecrã a pergunta fica como foi escrita
    expect(raiz.querySelector("#anChat")!.textContent).toContain("E a obra do costa?");
  });

  it("o estado de «Ocultar nomes» vem da página e volta para ela (sobrevive aos redesenhos)", async () => {
    const avisos: boolean[] = [];
    const raiz = montar({ priv: true, onPriv: (v: boolean) => avisos.push(v) });
    expect(raiz.querySelector("#privBtn")!.getAttribute("aria-pressed")).toBe("true");
    (raiz.querySelector("#privBtn") as HTMLButtonElement).click();
    expect(avisos).toEqual([false]);
  });

  it("sair do painel pára o pedido ao modelo em curso", async () => {
    let sinal: AbortSignal | null = null;
    esperar = (s) => { sinal = s; return new Promise((ok) => s.addEventListener("abort", () => ok())); };
    const raiz = montar();
    await espera(50);
    await perguntar(raiz, "Diagnóstico completo");
    expect(sinal).not.toBeNull();
    expect(sinal!.aborted).toBe(false);
    parar!(); parar = null;
    expect(sinal!.aborted).toBe(true);
  });
});

// 14/12 · comissões comerciais: a comissão por pessoa nunca vai para o modelo (AN_CUSTO_PESSOA tira comissao/comissao_mes/comissoes
// em qualquer nível), mesmo com o cartão «Mês a mês» carregado.
describe("Analista · comissões por pessoa", () => {
  it("AN_CUSTO_PESSOA tem as chaves das comissões", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "maquete/maquete.js"), "utf8");
    const linha = src.split("\n").find((l) => l.startsWith("const AN_CUSTO_PESSOA")) ?? "";
    for (const k of ["comissao", "comissao_mes", "comissoes"]) expect(linha).toContain(`"${k}"`);
  });

  it("com o mês das comissões carregado, o valor de um comercial não chega ao modelo", async () => {
    const api = {
      podeGerir: () => false,
      lerRegras: async () => ({ pode_gerir: false, em_vigor_id: null, versoes: [], codigos: [], pessoas: [] }),
      lerMes: async (m: string) => ({ mes: m, ver_valores: true, comerciais: [{ pessoa_id: "p1", nome: "Ana Silva", inativo: false, fechados: [], margem_gerada: 0,
        comissao: { calculada: 4321.99, confirmada: null, estado: "por_confirmar" }, linhas: [], viatura: [] }], totais: { margem_gerada: 0, comissao: 4321.99 }, pendentes: {}, sem_comercial: [] }),
      emCache: () => undefined, simular: async () => null, gravarRegra: async () => "x",
      normalizarRegra: (r: unknown) => r, normalizarEscaloes: (l: unknown) => l, validarEscaloes: () => null, errosPorLinha: () => [], mensagemEscaloes: () => "", mensagemRegra: () => "",
    };
    location.hash = "#/comerciais";
    const raiz = montar({ comissoes: api });
    await espera(80);
    expect(raiz.querySelector("#cmMes")!.textContent).toMatch(/4321,99/);
    await perguntar(raiz, "Quanto ganha de comissão cada comercial?");
    expect(JSON.stringify(entradas)).not.toMatch(/4321/);
  });
});
