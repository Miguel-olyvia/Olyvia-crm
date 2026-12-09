import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 07/12 · ponto 6: «Porquê?» a partir de qualquer número, conversa por voz e a barra «Análise de hoje» no telemóvel.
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
let hoje: unknown = null;
const loja = new Map<string, unknown>();
const db = {
  collection: (c: string) => ({ doc: (id: string) => ({ id,
    get: async () => ({ exists: loja.has(`${c}/${id}`), data: () => loja.get(`${c}/${id}`) }),
    set: async (o: unknown) => { loja.set(`${c}/${id}`, o); } }) }),
};
// voz falsa: o teste diz o que «se ouviu» e vê o que foi lido
const voz = (() => {
  const fin: ((e: { text: string }) => void)[] = [], est: ((e: { state: string }) => void)[] = [];
  let ativo = false;
  const v = {
    arranques: 0, lidas: [] as string[], falhar: "" as string,
    dict: {
      active: () => ativo, onFinal: (cb: (e: { text: string }) => void) => fin.push(cb), onPartial: () => {}, onState: (cb: (e: { state: string }) => void) => est.push(cb),
      start: async () => { if (v.falhar) throw Object.assign(new Error(v.falhar), { code: v.falhar, detalhe: "not-allowed" }); ativo = true; v.arranques++; est.forEach((f) => f({ state: "listening" })); },
      stop: async () => { if (ativo) { ativo = false; est.forEach((f) => f({ state: "idle" })); } },
    },
    tts: { active: () => false, onState: () => {}, stop: async () => {}, speak: async (t: string) => { v.lidas.push(t); } },
    ouvir: (t: string) => { fin.forEach((f) => f({ text: t })); ativo = false; est.forEach((f) => f({ state: "idle" })); },
    limpar: () => { fin.length = 0; est.length = 0; ativo = false; v.arranques = 0; v.lidas = []; v.falhar = ""; },
  };
  return v;
})();
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (input: Msg[]) => { entradas.push(input); return { text: `**Resposta** ${entradas.length}` }; },
    db, user: { id: async () => "u1", nome: async () => "Rafael" }, diaria: { hoje: async () => hoje },
    dictation: voz.dict, tts: voz.tts,
  } as Record<string, unknown>)[n] ?? null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function montar(hash = "") {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(80);
  return raiz;
}
const ultima = () => entradas[entradas.length - 1][entradas[entradas.length - 1].length - 1].content;

beforeEach(() => { entradas = []; loja.clear(); hoje = null; voz.limpar(); sessionStorage.clear(); });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("Ponto 6 · mais fácil de usar", () => {
  it("«Porquê?» num número de topo: abre o Analista com o número e o contexto", async () => {
    const raiz = await montar();
    const v = raiz.querySelector<HTMLElement>(".pz-k .v, .hl .v, .kpi .v")!;
    expect(v).not.toBeNull();
    v.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    const chip = raiz.querySelector<HTMLButtonElement>(".pq")!;
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toContain("Porquê?");
    chip.click(); await espera(60);
    expect(raiz.querySelector<HTMLElement>("#an")!.hidden).toBe(false);
    const q = ultima();
    expect(q).toMatch(/^Porquê .*\d/);
    expect(q).toContain("no separador Pulso");
    expect(q).toMatch(/em «Carteira aceite»/);
    expect(q).toContain("de onde vem");
  });

  it("«Porquê?» numa tabela leva a coluna e a linha; com nomes ocultos, sem o nome do cliente", async () => {
    const raiz = await montar("#/negocios");
    raiz.querySelector<HTMLButtonElement>("#privBtn")!.click(); await espera(30);
    const td = [...raiz.querySelectorAll<HTMLTableCellElement>("td.r")].find((c) => /\d/.test(c.textContent || ""))!;
    expect(td).toBeTruthy();
    td.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    raiz.querySelector<HTMLButtonElement>(".pq")!.click(); await espera(60);
    const q = ultima();
    expect(q).toContain("Porquê");
    expect(q).toContain("no separador Negócios");
    expect(q).toMatch(/em «[^»]+»/);
    expect(entradas[0].map((m) => m.content).join(" ")).not.toMatch(/Bruno|Costa/);
  });

  it("conversa por voz: falas, a pergunta segue sozinha, a resposta é lida e volta a ouvir; tocar outra vez para", async () => {
    const raiz = await montar();
    raiz.querySelector<HTMLButtonElement>("#anBtn")!.click(); await espera(30);
    expect(raiz.querySelector<HTMLButtonElement>("#anMic")!.hidden).toBe(false);
    expect(raiz.querySelector("#anMic")!.getAttribute("data-tip")).toContain("Google");
    const vc = raiz.querySelector<HTMLButtonElement>("#anVc")!;
    expect(vc).not.toBeNull();
    vc.click(); await espera(10);
    expect(vc.getAttribute("aria-pressed")).toBe("true");
    expect(voz.arranques).toBe(1);
    voz.ouvir("Como está a empresa hoje?"); await espera(80);
    expect(entradas.length).toBe(1);
    expect(ultima()).toBe("Como está a empresa hoje?");
    expect(voz.lidas).toEqual(["Resposta 1"]); // sem o markdown
    expect(voz.arranques).toBe(2); // volta a ouvir
    // sem nada dito: para
    voz.ouvir(""); await espera(30);
    expect(vc.getAttribute("aria-pressed")).toBe("false");
    expect(entradas.length).toBe(1);
  });

  it("telemóvel: a barra «Análise de hoje» aparece quando a análise do dia já está feita e abre-a", async () => {
    let raiz = await montar();
    expect(raiz.querySelector<HTMLElement>("#anHoje")?.hidden ?? true).toBe(true);
    hoje = { texto: "**Macro**\n- tudo estável", feito_em: "2026-12-07T07:03:00Z", email_enviado: true };
    raiz = await montar();
    const b = raiz.querySelector<HTMLButtonElement>("#anHoje")!;
    expect(b.hidden).toBe(false);
    expect(b.textContent).toContain("Análise de hoje");
    expect(b.textContent).toContain("no servidor");
    b.click(); await espera(40);
    expect(raiz.querySelector<HTMLElement>("#an")!.hidden).toBe(false);
    expect(raiz.querySelector("#anChat")!.innerHTML).toContain('<p class="t"><b>Macro</b></p>');
    expect(entradas.length).toBe(0);
  });
});


// 09/12 · os erros da voz passam a ver-se no painel (antes só o leitor de ecrã os lia)
describe("Voz · aviso visível quando o microfone falha", () => {
  it("microfone bloqueado: aparece no painel a causa, como resolver e o erro do browser", async () => {
    const raiz = await montar();
    raiz.querySelector<HTMLButtonElement>("#anBtn")!.click(); await espera(30);
    voz.falhar = "not_granted";
    raiz.querySelector<HTMLButtonElement>("#anMic")!.click(); await espera(30);
    const w = raiz.querySelector<HTMLElement>("#anChat .an-warn.an-voz");
    expect(w).not.toBeNull();
    expect(w!.textContent).toContain("O microfone está bloqueado para este site.");
    expect(w!.textContent).toContain("cadeado");
    expect(w!.textContent).toContain("(erro do browser: not-allowed)");
    expect(raiz.querySelector<HTMLButtonElement>("#anMic")!.hidden).toBe(false);
  });
});
