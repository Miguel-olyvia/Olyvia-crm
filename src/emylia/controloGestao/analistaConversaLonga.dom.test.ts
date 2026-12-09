import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 09/12 · respostas longas (a análise do dia) guardavam-se cortadas aos 4000 caracteres e, ao reabrir, perdia-se «O que decidir hoje».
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
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };
type Conv = { id: string; titulo: string; mensagens: Msg[]; atualizado_em: string };
let entradas: Msg[][] = [];
let resposta: (n: number) => string = (n) => `Resposta ${n}`;
let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
const loja = new Map<string, unknown>();
const convs = new Map<string, Conv>();
let seq = 0;
const db = {
  collection: (c: string) => ({ doc: (id: string) => ({ id,
    get: async () => ({ exists: loja.has(`${c}/${id}`), data: () => JSON.parse(JSON.stringify(loja.get(`${c}/${id}`))) }),
    set: async (o: unknown) => { loja.set(`${c}/${id}`, JSON.parse(JSON.stringify(o))); } }) }),
};
const conversas = {
  listar: async () => [...convs.values()].reverse().map((c) => ({ id: c.id, titulo: c.titulo, n: c.mensagens.length, criado_em: c.atualizado_em, atualizado_em: c.atualizado_em })),
  ler: async (id: string) => convs.get(id) ?? null,
  gravar: async ({ id, titulo, mensagens }: { id?: string | null; titulo: string; mensagens: Msg[] }) => {
    const k = id && convs.has(id) ? id : `c${++seq}`;
    convs.set(k, { id: k, titulo, mensagens, atualizado_em: "2026-12-07T09:00:00Z" });
    return k;
  },
  apagar: async (id: string) => convs.delete(id),
};
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (input: Msg[], o: { tools?: Ferr[] }) => { entradas.push(input); if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: resposta(entradas.length) }; },
    db, conversas,
    user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
function montar() {
  parar?.(); document.body.innerHTML = "";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  return raiz;
}
const $ = <T extends HTMLElement>(raiz: HTMLElement, s: string) => raiz.querySelector(s) as T;
async function perguntar(raiz: HTMLElement, q: string) {
  if ($(raiz, "#an").hidden) $<HTMLButtonElement>(raiz, "#anBtn").click();
  $<HTMLTextAreaElement>(raiz, "#anQ").value = q;
  $<HTMLFormElement>(raiz, "#anF").dispatchEvent(new Event("submit", { cancelable: true }));
  await espera(60);
}

beforeEach(() => { resposta = (n) => `Resposta ${n}`; entradas = []; aoPerguntar = null; loja.clear(); convs.clear(); seq = 0; sessionStorage.clear(); location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; });

const LONGA = "**Macro**\n" + "linha de análise com números e ligações. ".repeat(150) + "\n\n**O que decidir hoje**\n1. Cobrar o negócio Nº 1050.";

describe("Analista · respostas longas nas conversas guardadas", () => {
  it("guarda a resposta inteira e, ao reabrir, mostra «O que decidir hoje»; ao modelo vão só 4000 caracteres", async () => {
    expect(LONGA.length).toBeGreaterThan(6000);
    resposta = () => LONGA;
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Análise do dia");
    const c = [...convs.values()][0];
    expect(c.mensagens[1].content).toBe(LONGA);
    expect(Object.keys(c.mensagens[1])).toEqual(["role", "content"]);

    $<HTMLButtonElement>(raiz, "#anNew").click(); await espera(30);
    (raiz.querySelector(".an-cvs .an-cvb") as HTMLButtonElement).click(); await espera(30);
    expect($(raiz, "#anChat").textContent).toContain("O que decidir hoje");

    resposta = () => "ok";
    await perguntar(raiz, "E agora?");
    const ult = entradas[entradas.length - 1];
    const assist = ult.find((m) => m.role === "assistant")!;
    expect(assist.content.length).toBe(4000);
    expect(ult.every((m) => !("ecra" in m))).toBe(true);
    // a conversa regravada continua com a resposta inteira
    expect([...convs.values()][0].mensagens[1].content).toBe(LONGA);
  });

  it("uma conversa enorme deixa de levar as trocas mais antigas em vez de falhar no servidor", async () => {
    resposta = (n) => `R${n} ` + "x".repeat(11990);
    const raiz = montar(); await espera(50);
    for (let i = 0; i < 40; i++) await perguntar(raiz, `Pergunta ${i}`);
    const c = [...convs.values()][0];
    expect(new Blob([JSON.stringify(c.mensagens)]).size).toBeLessThanOrEqual(450000);
    expect(c.mensagens[c.mensagens.length - 2].content).toBe("Pergunta 39");
    expect(c.mensagens[0].role).toBe("user");
  }, 30000);
});
