import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 07/12 · Analista, bloco 2: as conversas ficam guardadas (e reabrem-se), e o que o CEO pede para lembrar entra nas conversas seguintes.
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

beforeEach(() => { entradas = []; aoPerguntar = null; loja.clear(); convs.clear(); seq = 0; sessionStorage.clear(); location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; });

describe("Analista · conversas guardadas", () => {
  it("cada resposta grava a conversa; a segunda atualiza a mesma", async () => {
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Como está a margem?");
    expect(convs.size).toBe(1);
    await perguntar(raiz, "E as cobranças?");
    expect(convs.size).toBe(1);
    const c = [...convs.values()][0];
    expect(c.titulo).toBe("Como está a margem?");
    expect(c.mensagens.map((m) => m.content)).toEqual(["Como está a margem?", "Resposta 1", "E as cobranças?", "Resposta 2"]);
  });

  it("uma conversa nova aparece na lista e reabre-se com o histórico, que segue para o modelo", async () => {
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Como está a margem?");
    $<HTMLButtonElement>(raiz, "#anNew").click(); await espera(30);
    const itens = raiz.querySelectorAll(".an-cvs .an-cvb");
    expect(itens.length).toBe(1);
    expect(itens[0].textContent).toContain("Como está a margem?");
    (itens[0] as HTMLButtonElement).click(); await espera(30);
    expect($(raiz, "#anChat").textContent).toContain("Resposta 1");
    expect($(raiz, "#anChat").textContent).toContain("as respostas têm os números dessa altura");
    await perguntar(raiz, "E agora?");
    expect(entradas[1].slice(1).map((m) => m.content)).toEqual(["Como está a margem?", "Resposta 1", "E agora?"]);
    expect(convs.size).toBe(1); // continuou a mesma conversa
  });

  it("apagar pede confirmação e tira a conversa do servidor", async () => {
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Como está a margem?");
    $<HTMLButtonElement>(raiz, "#anNew").click(); await espera(30);
    const x = raiz.querySelector(".an-cvs li .btn") as HTMLButtonElement;
    x.click(); expect(convs.size).toBe(1);
    x.click(); await espera(20);
    expect(convs.size).toBe(0);
    expect(raiz.querySelectorAll(".an-cvs li").length).toBe(0);
  });
});

describe("Analista · «lembra-te»", () => {
  it("guarda a preferência no registo e ela entra nas regras das conversas seguintes, mesmo depois de recarregar", async () => {
    aoPerguntar = async (tools) => { await tools.find((t) => t.name === "lembrar")!.execute({ texto: "Começa sempre pelas cobranças em atraso." }, {}); };
    let raiz = montar(); await espera(50);
    await perguntar(raiz, "Lembra-te: começa sempre pelas cobranças");
    expect($(raiz, "#anChat").textContent).toContain("Vou lembrar-me nas próximas conversas");
    await espera(20);
    const reg = [...loja.values()][0] as { notas: { texto: string }[] };
    expect(reg.notas.map((n) => n.texto)).toEqual(["Começa sempre pelas cobranças em atraso."]);

    aoPerguntar = null;
    raiz = montar(); await espera(50); // página recarregada: lê o registo guardado
    await perguntar(raiz, "Resumo");
    const regras = entradas[entradas.length - 1][0].content;
    expect(regras).toContain("PREFERÊNCIAS QUE O CEO TE PEDIU PARA LEMBRAR");
    expect(regras).toContain("- Começa sempre pelas cobranças em atraso.");

    // aparece em «O que o Analista aprendeu» e apaga-se lá
    (raiz.querySelector('#an [data-anv="lic"]') as HTMLButtonElement).click();
    expect($(raiz, "#anLic").textContent).toContain("O que pediste para lembrar");
    const b = [...raiz.querySelectorAll("#anLic button")].find((x) => x.textContent === "Apagar") as HTMLButtonElement;
    b.click(); await espera(20);
    expect((loja.values().next().value as { notas: unknown[] }).notas).toEqual([]);
  });

  it("só uma preferência por resposta e sem repetidas", async () => {
    const res: unknown[] = [];
    aoPerguntar = async (tools) => {
      const t = tools.find((x) => x.name === "lembrar")!;
      res.push(await t.execute({ texto: "Respostas curtas." }, {}));
      res.push(await t.execute({ texto: "Outra." }, {}).catch((e: Error) => e.message));
    };
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Lembra-te de respostas curtas");
    aoPerguntar = async (tools) => { res.push(await tools.find((x) => x.name === "lembrar")!.execute({ texto: "respostas curtas." }, {})); };
    await perguntar(raiz, "Outra vez");
    expect((res[0] as { estado: string }).estado).toBe("guardado");
    expect(String(res[1])).toMatch(/Só uma preferência/);
    expect((res[2] as { estado: string }).estado).toBe("ja_existia");
  });
});
