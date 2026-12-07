import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 07/12 · análise do dia no servidor: a preferência «Receber por email» fica na memória da pessoa, e a análise já feita
// no servidor aparece ao abrir o painel sem voltar a perguntar ao modelo.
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
let hoje: unknown = null;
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
    sample: async (input: Msg[], o: { tools?: Ferr[] }) => { entradas.push(input); if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: `Resposta ${entradas.length}` }; },
    db, conversas, diaria: { hoje: async () => hoje },
    user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};

let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
function montar(opts: { semAnimacao?: boolean } = {}) {
  parar?.(); document.body.innerHTML = "";
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const r = arrancarMaquete(montarD(base(), {}, null), raiz, { semAnimacao: opts.semAnimacao ?? true, claude: motor }) as unknown;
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

beforeEach(() => { entradas = []; aoPerguntar = null; loja.clear(); convs.clear(); seq = 0; hoje = null; sessionStorage.clear(); location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; });

describe("Analista · análise do dia no servidor", () => {
  it("«Receber a análise do dia por email» grava na memória da pessoa (chave diaria)", async () => {
    const raiz = montar(); await espera(60);
    $<HTMLButtonElement>(raiz, "#anBtn").click(); await espera(30);
    const caixas = raiz.querySelectorAll<HTMLInputElement>(".an-dcfg input");
    expect(caixas.length).toBe(3);
    expect(caixas[1].disabled).toBe(true);
    expect(caixas[2].disabled).toBe(true);
    expect(caixas[2].checked).toBe(true); // resumo da semana à segunda, ligado por omissão
    caixas[0].click(); await espera(20);
    expect(loja.get("data/users/u1/diaria")).toMatchObject({ email: true, sem_nomes: false });
    expect(caixas[1].disabled).toBe(false);
    caixas[1].click(); await espera(20);
    expect(loja.get("data/users/u1/diaria")).toMatchObject({ email: true, sem_nomes: true, semanal: true });
    caixas[2].click(); await espera(20);
    expect(loja.get("data/users/u1/diaria")).toMatchObject({ email: true, semanal: false });
  });

  it("a análise de hoje feita no servidor abre sozinha, sem perguntar ao modelo", async () => {
    hoje = { texto: "**Macro** tudo bem (servidor)", feito_em: "2026-12-07T07:03:00Z", email_enviado: true };
    const raiz = montar({ semAnimacao: false }); await espera(1200);
    expect($(raiz, "#anChat").textContent).toContain("tudo bem (servidor)");
    expect($(raiz, "#anChat").textContent).toContain("no servidor, enviada por email");
    expect(entradas.length).toBe(0);
  });
});
