import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// Análise diária do Analista (07/12): abre sozinha na 1.ª abertura do dia, fica guardada neste browser e não volta a chamar a IA no mesmo dia.
const base = (): BaseCG => ({
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [], oficios: [], cargos: [], pessoas: [],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [], sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

const TEXTO = "**Macro**\nEstado geral estável.\n\n**Micro**\nSem negócios abaixo do mínimo.\n\n**O que decidir hoje**\nNada urgente.";
let pedidos: string[] = [];
const motor = {
  use: (n: string) => n === "sample"
    ? async (input: { role: string; content: string }[]) => { pedidos.push(String(input[input.length - 1].content)); return { text: TEXTO }; }
    : null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
function montar(semAnimacao: boolean) {
  parar?.(); document.body.innerHTML = "";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  return raiz;
}
const botao = (raiz: HTMLElement, t: string) => [...raiz.querySelectorAll<HTMLButtonElement>("#an button")].find((b) => b.textContent === t) || null;

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); pedidos = []; location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; });

describe("Analista · análise diária", () => {
  it("na 1.ª abertura do dia abre sozinha, pede macro e micro à IA e guarda o texto", async () => {
    const raiz = montar(false);
    await espera(1500);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toContain("análise diária");
    expect(pedidos[0]).toContain("**Macro**");
    expect(pedidos[0]).toContain("**Micro**");
    expect((raiz.querySelector("#an") as HTMLElement).hidden).toBe(false);
    const chat = raiz.querySelector("#anChat")!.textContent || "";
    expect(chat).toContain("Análise do dia (macro e micro)");
    expect(chat).toContain("Estado geral estável.");
    const g = JSON.parse(sessionStorage.getItem("olyvia-cg-analista-diaria:o1") || "null");
    expect(g.text).toBe(TEXTO);
  });

  it("no mesmo dia não abre sozinha nem volta a chamar a IA; o botão mostra a guardada e «Gerar de novo» refaz", async () => {
    let raiz = montar(false);
    await espera(1500);
    expect(pedidos).toHaveLength(1);
    raiz = montar(false);
    await espera(1500);
    expect(pedidos).toHaveLength(1);
    expect((raiz.querySelector("#an") as HTMLElement).hidden).toBe(true);
    (raiz.querySelector("#anBtn") as HTMLButtonElement).click();
    const ver = botao(raiz, "Ver a análise de hoje");
    expect(ver).not.toBeNull();
    ver!.click();
    await espera(50);
    expect(pedidos).toHaveLength(1);
    expect(raiz.querySelector("#anChat")!.textContent).toContain("Estado geral estável.");
    expect(raiz.querySelector("#anChat")!.textContent).toContain("Análise de hoje feita às");
    botao(raiz, "Gerar de novo")!.click();
    await espera(100);
    expect(pedidos).toHaveLength(2);
  });

  it("num redesenho do painel (dados novos) não dispara a análise", async () => {
    const raiz = montar(true);
    await espera(1500);
    expect(pedidos).toHaveLength(0);
    expect((raiz.querySelector("#an") as HTMLElement).hidden).toBe(true);
  });
});
