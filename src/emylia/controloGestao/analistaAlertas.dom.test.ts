import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import fonteMaquete from "./maquete/maquete.js?raw";

// 07/12 · alertas no momento (ponto 4): só no módulo, no sino; quatro tipos com os números do painel, sem simulação.
// Dados de 02/12/2026 (quarta): a semana que vem é a de 07/12, com o feriado de 08/12 (capacidade 40 h ÷ 5 × 4 = 32 h).
const base = (): BaseCG => ({
  versao: 1, gerado_em: "2026-12-02T10:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }], oficios: [], cargos: [],
    pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: [], tecnica: true, custo_hora: 15, custo_hora_origem: "retribuicao", estado: "ativo" }],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: ["ob1"],
    orcamentos: [{ id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000,
      calc: { preco_linhas: 1000, custo_linhas: 900, mao_obra: 500, custo_materiais: 200, consumiveis: 0, equipamentos: 0, estrutura: 200, ajuste: 0, horas: 10 } }],
    contratos: [{ id: "c1", numero: "CT-1", estado: "signed", assinado: "2026-11-01", ec: "EC-1", ec_emitida_em: "2026-11-02", total: 1230, total_sem_iva: 1000, adenda: false,
      pos: [{ numero: "PO-1", data: "2026-11-05", estado: "received", fornecedor: "F", total: 500, recebido_valor: 500 }] }],
    faturas: [{ numero: "FT 2026/10", estado: "emitida", emitida: "2026-11-10", vencimento: "2026-11-20", total: 1230, pagamentos: [] }] }],
  sC: [{ id: "ob1", codigo: "OB-0001", estado: "em_curso", titulo: "WC", negocio_id: "n2", negocio_numero: 2, fases: [] }],
  gantt: [{ id: "ob1", plano: { inicio: "2026-12-02", estado: "aprovado", dia: 0, tasks: [
    { nome: "Demolir azulejo", fase: 1, dia: 0, dur: 3, h: 6, tec: "p1" },
    { nome: "Canalização", fase: 2, dia: 3, dur: 2, h: 40, tec: "p1" },
  ] } }],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

type Msg = { role: string; content: string };
let entradas: Msg[][] = [];
const loja = new Map<string, unknown>();
const db = {
  collection: (c: string) => ({ doc: (id: string) => ({ id,
    get: async () => ({ exists: loja.has(`${c}/${id}`), data: () => JSON.parse(JSON.stringify(loja.get(`${c}/${id}`))) }),
    set: async (o: unknown) => { loja.set(`${c}/${id}`, JSON.parse(JSON.stringify(o))); } }) }),
};
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (input: Msg[]) => { entradas.push(input); return { text: `Resposta ${entradas.length}` }; },
    db, user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function montar(b = base()) {
  parar?.(); document.body.innerHTML = "";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(b, {}, null), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(80);
  return raiz;
}
const ponto = (raiz: HTMLElement) => { const d = raiz.querySelector<HTMLElement>("#bellN")!; return d.style.display === "none" ? 0 : Number(d.textContent); };
async function abrirSino(raiz: HTMLElement) {
  raiz.querySelector<HTMLButtonElement>("#bellBtn")!.click();
  await espera(20); window.dispatchEvent(new HashChangeEvent("hashchange")); await espera(40);
  return raiz.querySelector("#dB")!.textContent || "";
}
const casos = () => (loja.get("data/users/u1/alertas") as { casos: Record<string, { v: string | null }> }).casos;

beforeEach(() => { entradas = []; loja.clear(); location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("Alertas no momento (sino do módulo)", () => {
  it("os quatro tipos, com os números do painel; o sino conta os novos", async () => {
    const raiz = await montar();
    expect(ponto(raiz)).toBe(4);
    const dB = await abrirSino(raiz);
    expect(raiz.querySelector("#dE")!.textContent).toBe("Alertas no momento");
    // margem: 1 000 € − (900 € + 300 € de materiais acima do orçamentado) = −20 %, contrato assinado a 01/11
    expect(dB).toMatch(/Nº 2 assinado com margem esperada de [−-]20,0\s?%, abaixo do mínimo de 25\s?%/);
    expect(dB).toContain("desde 01/11/2026");
    // desvio: 1 200 € contra 900 € orçamentado = +33 % (limite 15 %)
    expect(dB).toMatch(/OB-0001: custo esperado 33\s?% acima do orçamentado/);
    expect(dB).toMatch(/orçamentado 900\s?€ → esperado no fim 1\s?200\s?€ .* materiais comprados acima do orçamentado 300\s?€/);
    // atraso: FT 2026/10 vencida a 20/11, por pagar
    expect(dB).toMatch(/Bruno Costa: 1\s?230\s?€ em atraso há 12 dias/);
    expect(dB).toContain("FT 2026/10");
    // carga: 40 h na semana de 07/12 para 32 h (feriado a 08/12)
    expect(dB).toMatch(/Lucas Andrade: 40,0 h na próxima semana, para 32 h de capacidade \(125\s?%\)/);
    // nada de email, e o painel diz «orçamentado»
    expect(dB).toContain("nunca por email");
    expect(fonteMaquete).not.toMatch(/orçad[oa]/);
  });

  it("«Visto» fica guardado na memória da pessoa; só volta a ser novo se deixar de acontecer e voltar", async () => {
    loja.set("data/users/u1/alertas", { cfg: { tipos: {}, x: 15 }, casos: { "margem:antigo": { p: "2026-11-01T09:00:00Z", v: "2026-11-02T09:00:00Z" } } });
    let raiz = await montar();
    expect(Object.keys(casos())).not.toContain("margem:antigo"); // deixou de acontecer: sai
    await abrirSino(raiz);
    raiz.querySelector<HTMLButtonElement>('[data-alm="visto"][data-alm-id="margem:n2"]')!.click(); await espera(30);
    expect(ponto(raiz)).toBe(3);
    expect(casos()["margem:n2"].v).toBeTruthy();
    // outra vez: continua visto
    location.hash = ""; raiz = await montar();
    expect(ponto(raiz)).toBe(3);
    await abrirSino(raiz);
    raiz.querySelector<HTMLButtonElement>('[data-alm="todos"]')!.click(); await espera(30);
    expect(ponto(raiz)).toBe(0);
    expect(raiz.querySelector("#dB")!.textContent).toContain("Já vistos");
    // a fatura foi paga: o caso sai; volta a vencer outra: é novo outra vez
    const b = base() as unknown as { sB: { faturas: { pagamentos: unknown[] }[] }[] };
    b.sB[0].faturas[0].pagamentos = [{ valor: 1230, validado: true }];
    location.hash = ""; raiz = await montar(b as unknown as BaseCG);
    expect(Object.keys(casos()).some((k) => k.startsWith("atraso:"))).toBe(false);
    location.hash = ""; raiz = await montar();
    expect(ponto(raiz)).toBe(1);
  });

  it("as opções: tipos e limite do desvio, guardados para a pessoa", async () => {
    const raiz = await montar();
    await abrirSino(raiz);
    const atraso = raiz.querySelector<HTMLInputElement>('[data-alm-cfg="atraso"]')!;
    atraso.checked = false; atraso.dispatchEvent(new Event("change", { bubbles: true })); await espera(20);
    const x = raiz.querySelector<HTMLInputElement>('[data-alm-cfg="x"]')!;
    x.value = "50"; x.dispatchEvent(new Event("change", { bubbles: true })); await espera(20);
    const dB = raiz.querySelector("#dB")!.textContent || "";
    expect(dB).not.toContain("em atraso há");
    expect(dB).not.toContain("acima do orçamentado (");
    expect(dB).not.toContain("OB-0001: custo esperado");
    expect(ponto(raiz)).toBe(2);
    expect((loja.get("data/users/u1/alertas") as { cfg: unknown }).cfg).toEqual({ tipos: { margem: true, desvio: true, atraso: false, carga: true }, x: 50 });
  });

  it("«Pedir ao Analista» abre o Analista com a pergunta; os alertas vão no contexto, sem nomes se ocultos", async () => {
    const raiz = await montar();
    raiz.querySelector<HTMLButtonElement>("#privBtn")!.click(); await espera(20);
    const dB = await abrirSino(raiz);
    expect(dB).not.toContain("Bruno Costa");
    expect(dB).toContain("B. C.");
    raiz.querySelector<HTMLButtonElement>('[data-alm="pedir"][data-alm-id="margem:n2"]')!.click(); await espera(80);
    expect(raiz.querySelector<HTMLElement>("#an")!.hidden).toBe(false);
    expect(entradas.length).toBe(1);
    const pergunta = entradas[0][entradas[0].length - 1].content, regras = entradas[0][0].content;
    expect(pergunta).toContain("Nº 2 foi assinado com a margem esperada abaixo do mínimo");
    expect(regras).toContain("ALERTAS NO MOMENTO");
    expect(regras).toContain("Cliente com pagamento em atraso");
    expect(regras).toContain("desvio de obra acima de 15 %");
    expect(regras).not.toMatch(/Bruno|Costa/);
    expect(casos()["margem:n2"].v).toBeTruthy();
  });
});
