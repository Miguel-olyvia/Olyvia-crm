import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";

// 14/12 · O Analista também aprende com as conversas: propõe guardar preferências («Queres que me lembre disto?»),
// regista o tema de cada pergunta e os 👍/👎 (só rótulos), e o separador «Aprendeu» mostra e apaga tudo.
const base = (): BaseCG => ({
  versao: 1, gerado_em: "2026-12-14T08:00:00Z", org: "o1",
  sA: {
    org: { id: "o1", nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }], oficios: [], cargos: [], pessoas: [],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 1023, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: [], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: 600, mao_obra: 300, custo_materiais: 200, consumiveis: 0, equipamentos: 0, estrutura: 100, ajuste: 0, horas: 10 } }] }],
  sC: [], gantt: [],
  q3: { neg: [], users: [], comerciais_org: [] },
} as unknown as BaseCG);

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

type Msg = { role: string; content: string };
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };
type Reg = { notas: { texto: string; origem?: string }[]; habitos: Record<string, unknown>[]; votos: Record<string, unknown>[]; recusas: Record<string, unknown>[]; apagadas: Record<string, unknown>[] };
let entradas: Msg[][] = [];
let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
let resposta = "Resposta curta.";
const res: unknown[] = [];
const loja = new Map<string, unknown>();
const db = {
  collection: (c: string) => ({ doc: (id: string) => ({ id,
    get: async () => ({ exists: loja.has(`${c}/${id}`), data: () => JSON.parse(JSON.stringify(loja.get(`${c}/${id}`))) }),
    set: async (o: unknown) => { loja.set(`${c}/${id}`, JSON.parse(JSON.stringify(o))); } }) }),
};
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (input: Msg[], o: { tools?: Ferr[] }) => { entradas.push(input); if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: resposta }; },
    db, user: { id: async () => "u1", nome: async () => "Rafael" },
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
const reg = () => (loja.get("data/users/u1/analista") ?? { notas: [], habitos: [], votos: [], recusas: [], apagadas: [] }) as Reg;
const regras = () => entradas[entradas.length - 1][0].content;
const secCv = () => regras().split("LIÇÕES APRENDIDAS COM AS CONVERSAS")[1].split("PREFERÊNCIAS QUE O CEO")[0];
const usar = (...nomes: string[]) => async (tools: Ferr[]) => { for (const n of nomes) await tools.find((t) => t.name === n)!.execute({}, {}); };
const propor = (texto: string) => async (tools: Ferr[]) => { res.push(await tools.find((t) => t.name === "lembrar")!.execute({ texto }, {})); };
const novaConversa = async (raiz: HTMLElement) => { $<HTMLButtonElement>(raiz, "#anNew").click(); await espera(20); };
const abrirLic = (raiz: HTMLElement) => (raiz.querySelector('#an [data-anv="lic"]') as HTMLButtonElement).click();
const botao = (raiz: HTMLElement, sel: string, txt: string) => [...raiz.querySelectorAll(sel)].find((b) => b.textContent === txt) as HTMLButtonElement;

beforeEach(() => { entradas = []; aoPerguntar = null; resposta = "Resposta curta."; res.length = 0; loja.clear(); sessionStorage.clear(); location.hash = ""; });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; });

describe("Analista · «Queres que me lembre disto?»", () => {
  it("sem «lembra-te» mostra o cartão e só grava com o clique em Guardar; depois entra nas regras", async () => {
    aoPerguntar = propor("Respostas mais curtas.");
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Isso é muito longo");
    expect((res[0] as { estado: string }).estado).toBe("proposto");
    const card = $(raiz, ".an-lem");
    expect(card.textContent).toContain("Queres que me lembre disto?");
    await espera(20);
    expect(reg().notas).toEqual([]); // nada gravado sem o clique
    botao(raiz, ".an-lem button", "Guardar").click(); await espera(20);
    expect(reg().notas.map((n) => [n.texto, n.origem])).toEqual([["Respostas mais curtas.", "proposta"]]);
    expect(card.textContent).toContain("vou lembrar-me");
    aoPerguntar = null;
    await perguntar(raiz, "Resumo");
    expect(regras()).toContain("- Respostas mais curtas.");
    expect($(raiz, "#anNL").textContent).toBe("1");
  });

  it("«lembra-te» continua a gravar logo (sem cartão)", async () => {
    aoPerguntar = propor("Começa pelas cobranças.");
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Lembra-te: começa pelas cobranças");
    expect((res[0] as { estado: string }).estado).toBe("guardado");
    expect(raiz.querySelector(".an-lem")).toBeNull();
    await espera(20);
    expect(reg().notas.map((n) => n.origem)).toEqual(["pedido"]);
  });

  it("«Não» fica registado sem texto e não volta a ser proposto nesta conversa (numa nova pode)", async () => {
    aoPerguntar = propor("Não me mostres as comissões.");
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Não quero ver as comissões");
    botao(raiz, ".an-lem button", "Não").click(); await espera(20);
    expect(reg().notas).toEqual([]);
    expect(reg().recusas).toHaveLength(1);
    expect(JSON.stringify(reg().recusas)).not.toMatch(/comiss|mostres/i);
    aoPerguntar = propor("Nunca me mostres as comissões.");
    await perguntar(raiz, "Já disse que não quero as comissões");
    expect((res[1] as { estado: string }).estado).toBe("ja_recusado");
    expect(raiz.querySelectorAll(".an-lem")).toHaveLength(1);
    await novaConversa(raiz);
    aoPerguntar = propor("Não me mostres as comissões.");
    await perguntar(raiz, "Não quero ver as comissões");
    expect((res[2] as { estado: string }).estado).toBe("proposto");
  });

  it("o cartão por decidir não se repete na mesma conversa", async () => {
    aoPerguntar = propor("Respostas mais curtas.");
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Isso é muito longo");
    await perguntar(raiz, "Ainda está longo");
    expect((res[1] as { estado: string }).estado).toBe("ja_proposto");
    expect(raiz.querySelectorAll(".an-lem")).toHaveLength(1);
  });
});

describe("Analista · hábitos das conversas", () => {
  it("3 perguntas sobre o mesmo tema viram lição; 2 não", async () => {
    aoPerguntar = usar("obras");
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Como estão as obras?");
    await novaConversa(raiz);
    await perguntar(raiz, "E as obras atrasadas?");
    aoPerguntar = null;
    await perguntar(raiz, "Olá"); // sem ferramentas: não conta
    expect(secCv()).not.toContain("começa pelas obras");
    abrirLic(raiz);
    expect($(raiz, "#anLic").textContent).toContain("a aprender (2 de 3)");
    (raiz.querySelector('#an [data-anv="chat"]') as HTMLButtonElement).click();
    aoPerguntar = usar("obras");
    await perguntar(raiz, "Obras outra vez");
    aoPerguntar = null;
    await perguntar(raiz, "Resumo");
    expect(secCv()).toContain("Nas perguntas gerais (como está a empresa, diagnóstico), começa pelas obras.");
    abrirLic(raiz);
    const lic = $(raiz, "#anLic").textContent!;
    expect(lic).toContain("Perguntas muitas vezes sobre as obras");
    expect(lic).toContain("3 vezes em conversas");
  });

  it("pedidos «mais curto» repetidos viram «Respostas curtas»", async () => {
    const raiz = montar(); await espera(50);
    for (const q of ["Isso é muito longo", "Mais curto, por favor", "Demasiado longo"]) await perguntar(raiz, q);
    await perguntar(raiz, "Resumo");
    expect(secCv()).toContain("Respostas curtas");
  });

  it("depois da análise do dia, perguntar primeiro pelas obras 3 vezes → «Na análise do dia, começa pelas obras»", async () => {
    const raiz = montar(); await espera(50);
    $<HTMLButtonElement>(raiz, "#anBtn").click();
    for (let k = 0; k < 3; k++) {
      aoPerguntar = null;
      botao(raiz, "#anChat button", k === 0 ? "Análise do dia" : "Ver a análise de hoje").click(); await espera(60);
      aoPerguntar = usar("obras");
      await perguntar(raiz, "E as obras?");
      await novaConversa(raiz);
    }
    aoPerguntar = null;
    await perguntar(raiz, "Resumo");
    expect(secCv()).toContain("Na análise do dia, começa pelas obras");
  });

  it("seguimento: depois das obras pergunta pela tesouraria → oferece no fim", async () => {
    const raiz = montar(); await espera(50);
    for (let k = 0; k < 3; k++) {
      aoPerguntar = usar("obras"); await perguntar(raiz, "Obras?");
      aoPerguntar = usar("tesouraria"); await perguntar(raiz, "E o dinheiro?");
      await novaConversa(raiz);
    }
    aoPerguntar = null; await perguntar(raiz, "Resumo");
    expect(secCv()).toContain("Quando responderes sobre as obras, acaba com uma linha a oferecer as cobranças e a tesouraria.");
  });
});

describe("Analista · 👍/👎", () => {
  it("registam, ficam premidos, tiram-se com novo clique e o 👎 abre os motivos", async () => {
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Como está a margem?");
    const up = raiz.querySelector('.an-vb[aria-label="Resposta útil"]') as HTMLButtonElement;
    const dn = raiz.querySelector('.an-vb[aria-label="Resposta pouco útil"]') as HTMLButtonElement;
    const mot = raiz.querySelector(".an-mot") as HTMLElement;
    expect(mot.hidden).toBe(true);
    up.click(); await espera(20);
    expect(up.getAttribute("aria-pressed")).toBe("true");
    expect(reg().votos.map((v) => v.v)).toEqual([1]);
    up.click(); await espera(20);
    expect(up.getAttribute("aria-pressed")).toBe("false");
    expect(reg().votos).toEqual([]);
    dn.click(); await espera(20);
    expect(dn.getAttribute("aria-pressed")).toBe("true");
    expect(mot.hidden).toBe(false);
    expect([...mot.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Muito longo", "Pouco claro", "Faltou fonte", "Não era isto"]);
    botao(raiz, ".an-mot button", "Muito longo").click(); await espera(20);
    expect(reg().votos.map((v) => [v.v, v.m])).toEqual([[-1, "longo"]]);
  });

  it("3 👎 «Muito longo» viram «Respostas curtas»; 3 👍 em listas viram «Usa listas»", async () => {
    const raiz = montar(); await espera(50);
    for (let k = 0; k < 3; k++) {
      await perguntar(raiz, `Pergunta ${k}`);
      const ms = raiz.querySelectorAll(".an-m.a"), m = ms[ms.length - 1];
      (m.querySelector('.an-vb[aria-label="Resposta pouco útil"]') as HTMLButtonElement).click();
      botao(m as HTMLElement, ".an-mot button", "Muito longo").click();
    }
    resposta = "**Resposta**\n- um\n- dois\n- três";
    for (let k = 0; k < 3; k++) {
      await perguntar(raiz, `Lista ${k}`);
      const ms = raiz.querySelectorAll(".an-m.a");
      (ms[ms.length - 1].querySelector('.an-vb[aria-label="Resposta útil"]') as HTMLButtonElement).click();
    }
    await perguntar(raiz, "Resumo");
    expect(secCv()).toContain("Respostas curtas");
    expect(secCv()).toContain("Usa listas curtas para enumerar");
    expect(regras().length).toBeLessThan(24000); // LIMITES.sistema da Edge controlo-gestao-ai
  });
});

describe("Analista · separador «Aprendeu»", () => {
  it("três secções, origem, contador total e «Apagar» que só volta com 3 ocorrências novas", async () => {
    aoPerguntar = propor("Começa pelas cobranças.");
    const raiz = montar(); await espera(50);
    await perguntar(raiz, "Lembra-te: começa pelas cobranças");
    aoPerguntar = usar("obras");
    for (let k = 0; k < 3; k++) await perguntar(raiz, `Obras ${k}`);
    expect($(raiz, "#anNL").textContent).toBe("2"); // 1 preferência + 1 lição das conversas
    abrirLic(raiz);
    const box = $(raiz, "#anLic");
    const secs = [...box.querySelectorAll(".an-sec")].map((h) => h.textContent);
    expect(secs).toEqual(["O que o Analista aprendeu", "Preferências guardadas", "Lições das conversas", "Lições das ações"]);
    expect(box.textContent).toMatch(/Pedido por ti \(«lembra-te»\) a \d/);
    expect(box.textContent).toContain("3 vezes em conversas");
    const ap = box.querySelector('button[aria-label="Apagar a lição: Perguntas muitas vezes sobre as obras"]') as HTMLButtonElement;
    await espera(5); ap.click(); await espera(20);
    expect(box.textContent).not.toContain("Perguntas muitas vezes sobre as obras");
    expect($(raiz, "#anNL").textContent).toBe("1");
    expect(reg().apagadas.map((a) => a.k)).toEqual(["cv|tema|obras"]);
    (raiz.querySelector('#an [data-anv="chat"]') as HTMLButtonElement).click();
    await espera(5);
    for (let k = 0; k < 2; k++) await perguntar(raiz, `Mais obras ${k}`);
    aoPerguntar = null; await perguntar(raiz, "Resumo");
    expect(secCv()).not.toContain("começa pelas obras");
    aoPerguntar = usar("obras"); await perguntar(raiz, "Obras de novo");
    aoPerguntar = null; await perguntar(raiz, "Resumo");
    expect(secCv()).toContain("começa pelas obras");
  });

  it("estado vazio: o texto quebra a linha dentro do painel (sem overflow horizontal)", async () => {
    const raiz = montar(); await espera(50);
    $<HTMLButtonElement>(raiz, "#anBtn").click(); abrirLic(raiz);
    expect($(raiz, "#anLic .an-lead").textContent).toContain("Ainda sem registos");
    const { readFileSync } = await import("node:fs"); const { resolve } = await import("node:path");
    const css = readFileSync(resolve(__dirname, "maquete/maquete.css"), "utf8");
    expect(css).toMatch(/\.cg-root \.an-b\{overflow-x:hidden;min-width:0\}/);
    expect(css).toMatch(/\.cg-root \.an-lead,\.cg-root \.an-sub[^{]*\{white-space:normal;overflow-wrap:anywhere/);
  });
});

describe("Analista · privacidade do registo das conversas", () => {
  it("nem o texto das perguntas, nem nomes, nem números: só rótulos fixos", async () => {
    resposta = "O cliente Bruno Costa deve 1 500 € no negócio Nº 1023.";
    const raiz = montar(); await espera(50);
    const qs = ["Quanto deve o Bruno Costa no 1023? Isso é muito longo", "E a margem do 1023 com 12 500 €?", "Comissões do Rafael"];
    aoPerguntar = usar("tesouraria", "obras"); await perguntar(raiz, qs[0]);
    aoPerguntar = usar("explicar_desvio"); await perguntar(raiz, qs[1]);
    aoPerguntar = usar("comissoes"); await perguntar(raiz, qs[2]);
    raiz.querySelectorAll('.an-vb[aria-label="Resposta pouco útil"]').forEach((b) => (b as HTMLButtonElement).click());
    botao(raiz, ".an-mot button", "Faltou fonte").click();
    await espera(30);
    const r = reg();
    expect(r.habitos.length).toBe(3);
    expect(r.votos.length).toBe(3);
    const s = JSON.stringify({ h: r.habitos, v: r.votos, r: r.recusas, a: r.apagadas });
    for (const q of qs) expect(s).not.toContain(q);
    expect(s).not.toMatch(/bruno|costa|rafael|deve|margem do/i);
    // fora o id e a data, nada tem algarismos
    const semIdData = JSON.stringify([...r.habitos, ...r.votos].map(({ id: _i, em: _e, ...x }) => x));
    expect(semIdData).not.toMatch(/\d{2,}/);
    expect(semIdData.replace(/"(v|l|li|s|d)":-?[01]/g, "")).not.toMatch(/\d/);
    const temas = new Set(r.habitos.flatMap((h) => h.t as string[]));
    expect([...temas].sort()).toEqual(["cobrancas", "comissoes", "margem", "obras"]);
    expect(Object.keys(r.habitos[0]).sort()).toEqual(["em", "id", "p", "t"]);
  });

  it("o registo guardado com lixo é limpo ao ler (só rótulos conhecidos)", async () => {
    const ontem = new Date(Date.now() - 864e5).toISOString();
    loja.set("data/users/u1/analista", { v: 1, acoes: [], esbocos: [], notas: [],
      habitos: [{ id: "a", em: ontem, t: ["obras", "Bruno Costa"], p: "texto livre", pergunta: "Quanto deve o Bruno?" }],
      votos: [{ id: "b", em: ontem, v: -1, m: "porque sim", f: { l: 1 }, texto: "x" }, { id: "c", em: ontem, v: 5 }],
      recusas: [{ id: "d", em: ontem, h: "Não me mostres" }], apagadas: [{ k: "qualquer", em: "x" }] });
    const raiz = montar(); await espera(50);
    aoPerguntar = null; await perguntar(raiz, "Resumo");
    (raiz.querySelector('.an-vb[aria-label="Resposta útil"]') as HTMLButtonElement).click(); await espera(20); // grava o registo
    const r = reg();
    expect(r.habitos).toEqual([{ id: "a", em: ontem, t: ["obras"] }]);
    expect(r.votos.filter((v) => v.id !== "b").map((v) => v.v)).toEqual([1]);
    expect(r.votos.find((v) => v.id === "b")).toEqual({ id: "b", em: ontem, v: -1, f: { l: 1, li: 0, s: 0 }, t: [] });
    expect(r.recusas).toEqual([]);
    expect(r.apagadas).toEqual([]);
  });
});
