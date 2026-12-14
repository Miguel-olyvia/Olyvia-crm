import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { montarD, montarPrazos, type BaseCG, type PrazosCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";
import { definirRelogioReal, diaReal, type Plano, type Tarefa } from "../motor";
import { resumoDaObra, type ExtrasObra } from "../operacoes/torreObras";

// 11/12 · cartão «Prazos das obras» (separador Obras), bloco «Prazo» na gaveta e Analista (obras). O atraso tem de ser IGUAL ao da torre
// de controlo das Operações (torreObras.ts: resumoDaObra), calculado no mesmo plano vivo do Estúdio que o Gantt do CG desenha.
// Paridade: os planos da app (os mesmos fixtures de torreObras.test.ts, previsaoObra.test.ts e obraAlemDoFim.test.ts) passam pela
// mesma forma que o cg_ler_base devolve (gantt: base [[dia, dur]], fimAceite = dias, tasks[].ex), pelo montarD e pela maquete.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/* ------------------------------------------------------------------ os fixtures da app */
const T = (nome: string, dia: number, dur: number, extra: Partial<Tarefa> = {}): Tarefa => ({ nome, svcs: [], dia, dur, sk: "x", h: dur * 8, tec: null, fase: 1, ...extra });
const torre = (tasks: Tarefa[], estado: Plano["estado"] = "em curso", dia = 0): Plano => ({ tasks, estado, dia, origem: "orcamento", inicio: "2026-12-07" });
const X: ExtrasObra = { pedem: 0, comPrazo: 0, conflitos: 0, faltaMat: false, pago: true, faltaArrancar: [] };
const feitaT = { estado: "feita" as const, horas: 8, fotos: [] as string[] };
const validadaEm = (dia: number) => ({ estado: "validada" as const, horas: 8, fotos: [], envios: [{ q: "", dia, quem: "x", k: "feita" as const, horas: 8 }] });
const esticada = (): Plano => ({ ...torre([T("Demolição", 0, 2, { exec: feitaT as Tarefa["exec"] }), T("Pintura", 2, 20)], "em curso", 5), base: [{ dia: 0, dur: 2 }, { dia: 2, dur: 3 }] } as Plano);
const pausada = { exec: { estado: "em curso" as const, horas: 0, fotos: [] as string[], pausa: { q: "10 dez 2026", motivo: "Aberta no Infraspeak" } } } as Partial<Tarefa>;
const alemDoFim = (): Plano => ({
  tasks: [T("Demolição", 0, 1, { exec: feitaT }), T("Canalização", 1, 2, { exec: feitaT }), T("Revestimentos", 3, 1, { exec: feitaT }), T("Montagem de louças", 4, 1, pausada)],
  estado: "em curso", dia: 4, origem: "orcamento", inicio: "2026-02-02",
});

/** Os casos: nome, plano e o dia de hoje (o do teste de origem). */
const H_TORRE = "2026-12-09", H_ALEM = "2026-02-13";
const CASOS: { k: string; p: () => Plano; hoje: string }[] = [
  { k: "atrasada", p: () => torre([T("Demolição", 0, 2), T("Pintura", 2, 3)], "em curso", 3), hoje: H_TORRE },
  { k: "com base", p: esticada, hoje: H_TORRE },
  { k: "com fimAceite", p: () => ({ ...esticada(), fimAceite: { dias: 17, quem: "Gestor", q: "hoje" } } as Plano), hoje: H_TORRE },
  { k: "fimAceite parcial", p: () => ({ ...esticada(), fimAceite: { dias: 5, quem: "Gestor", q: "hoje" } } as Plano), hoje: H_TORRE },
  { k: "sem base", p: () => ({ ...esticada(), base: undefined } as Plano), hoje: H_TORRE },
  { k: "por validar", p: () => torre([T("Demolição", 0, 2, { exec: { estado: "feita", horas: 16, fotos: [] } }), T("Pintura", 2, 3)], "em curso", 2), hoje: H_TORRE },
  { k: "longa atrasada", p: () => torre([T("A", 0, 2), T("B", 2, 40)], "em curso", 4), hoje: H_TORRE },
  { k: "por arrancar", p: () => torre([T("Demolição", 0, 2)], "aprovado"), hoje: H_TORRE },
  { k: "concluída", p: () => ({ ...torre([T("A", 0, 1)], "concluída"), base: [{ dia: 0, dur: 1 }] } as Plano), hoje: H_TORRE },
  // previsaoObra.test.ts (no ritmo e atrás) e obraAlemDoFim.test.ts (passou do fim com a montagem pausada)
  { k: "previsão no ritmo", p: () => ({ tasks: [T("A", 0, 2, { tec: "a", exec: { ...validadaEm(1), envios: [{ q: "", dia: 0, quem: "x", k: "registo", horas: 8 }, { q: "", dia: 1, quem: "x", k: "feita", horas: 8 }] } }), T("B", 2, 2, { tec: "a" })], estado: "em curso", dia: 1, origem: "orcamento", inicio: "2027-03-01" }), hoje: "2027-03-02" },
  { k: "previsão atrás", p: () => ({ tasks: [T("A", 0, 4, { tec: "a", exec: { estado: "em curso", horas: 4, fotos: [] } }), T("B", 4, 4, { tec: "a" })], estado: "em curso", dia: 3, origem: "orcamento", inicio: "2027-03-01" }), hoje: "2027-03-04" },
  { k: "além do fim (pausada)", p: alemDoFim, hoje: H_ALEM },
];

/** A obra como o motor da app a vê com o relógio real (motor.ts: o dia de hoje no plano é o diaReal) e o atraso da torre. */
function atrasoDaTorre(p0: Plano, hoje: string, relogio: boolean): number {
  definirRelogioReal(relogio);
  const p = JSON.parse(JSON.stringify(p0)) as Plano;
  if (relogio) { const r = diaReal(p, new Date(hoje + "T12:00:00")); if (r) p.dia = r.dia; }
  return resumoDaObra(p, X, new Date(hoje + "T12:00:00")).atraso;
}

/* ------------------------------------------------------------------ da app para o CG: a forma do cg_ler_base (gantt) */
const semNulos = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
function ganttDe(id: string, codigo: string, p: Plano): J {
  return {
    id, codigo,
    plano: {
      inicio: p.inicio ?? null, estado: p.estado, dia: p.dia, origem: p.origem ?? null, fimAceite: p.fimAceite?.dias ?? null, trabalho: p.trabalho ?? null,
      base: p.base?.length ? p.base.map((b) => [b.dia, b.dur]) : null,
      tasks: p.tasks.map((t) => semNulos({
        nome: t.nome, fase: t.fase, dia: t.dia, dur: t.dur, h: t.h, sk: t.sk, tec: t.tec, svcs: t.svcs, corrige: t.corrige, adenda: t.adenda, problema: t.problema, bloqueio: t.bloqueio,
        ex: t.exec ? semNulos({ e: t.exec.estado, h: t.exec.horas, pausa: t.exec.pausa ? true : undefined, env: (t.exec.envios ?? []).map((v) => ({ k: v.k, dia: v.dia, h: v.horas, quem: v.quem })) }) : undefined,
      })),
    },
    imprevistos: [], orc: null,
  };
}
const ESTADO_OBRA: Record<string, string> = { "em curso": "em_curso", "concluída": "concluida" };
const PAR = { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null };
const calc = (pf: number) => ({ preco_linhas: pf, custo_linhas: pf * 0.6, mao_obra: pf * 0.4, custo_materiais: pf * 0.2, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 10, n_linhas: 3, n_congeladas: 3 });
function baseCom(obras: { codigo: string; p: Plano; concluida?: string }[], hoje: string): J {
  return {
    versao: 1, gerado_em: hoje + "T10:00:00Z", org: "o1",
    sA: {
      org: { id: "o1", nome: "Empresa X" }, parametros: { ...PAR }, margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [],
      oficios: [{ id: "of1", nome: "Pedreiro", fonte: "rh", n: 1, nomes: ["A"], custo_hora: 15, ativo: true }],
      pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: ["Pedreiro"], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" }],
      equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
    },
    sB: obras.map((o, i) => ({
      id: `n${i + 1}`, numero: 100 + i, titulo: "Casa de banho", cliente: `Cliente ${i + 1}`, cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", obra_ids: [`ob${i + 1}`], estado: "ganho", fase: 5,
      orcamentos: [{ id: `q${i + 1}`, versao: 1, estado: "aceite", adenda: false, enviado: "2026-11-01T10:00:00Z", aceite: "2026-11-03T10:00:00Z", preco_final: 1000, total_com_iva: 1230, calc: calc(1000) }],
      contratos: [], faturas: [],
    })),
    sC: obras.map((o, i) => ({ id: `ob${i + 1}`, codigo: o.codigo, estado: ESTADO_OBRA[o.p.estado] ?? "planeada", titulo: "Casa de banho", negocio_id: `n${i + 1}`, negocio_numero: 100 + i,
      iniciada_em: o.p.estado === "em curso" || o.p.estado === "concluída" ? o.p.inicio + "T08:00:00Z" : null, concluida_em: o.concluida ?? null, fases: [], emylia: { plano_estado: o.p.estado } })),
    gantt: obras.map((o, i) => ganttDe(`ob${i + 1}`, o.codigo, o.p)),
    q3: { neg: [], users: [], comerciais_org: [] },
  };
}

/* ------------------------------------------------------------------ a maquete */
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
{ const ctx: J = new Proxy({}, { get: (_t, k) => (k === "canvas" ? null : () => ctx), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as J; }
type Ferr = { name: string; execute: (i: unknown, c: object) => Promise<unknown> };
let aoPerguntar: ((tools: Ferr[]) => Promise<void>) | null = null;
const motor = {
  notaRegisto: "",
  use: (n: string) => ({
    sample: async (_i: unknown, o: { tools?: Ferr[] }) => { if (aoPerguntar) await aoPerguntar(o.tools ?? []); return { text: "Feito." }; },
    user: { id: async () => "u1", nome: async () => "Rafael" },
  } as Record<string, unknown>)[n] ?? null,
};
let parar: (() => void) | null = null;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** O texto como se lê (os nós de texto separados por espaço, como o ecrã separa as linhas de uma célula). */
const txt = (el: Element | null) => {
  if (!el) return "";
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out: string[] = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.textContent ?? "");
  return out.join(" ").replace(/\s+/g, " ").trim();
};
async function montar(hash: string, b: J, prazos: PrazosCG | null = null) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const D = montarD(b as BaseCG, {}, linhagem as J, null, null, null, null, prazos);
  const r = arrancarMaquete(structuredClone(D), raiz, { semAnimacao: true, claude: motor }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
/** O Analista (ferramenta obras): o que devolve para cada obra, por código. */
async function analistaObras(raiz: HTMLElement): Promise<Record<string, J>> {
  let r: J = null;
  aoPerguntar = async (tools) => { const t = tools.find((x) => x.name === "obras"); expect(t).toBeTruthy(); r = await t!.execute({ incluir_testes: true }, {}); };
  if (raiz.querySelector<HTMLElement>("#an")!.hidden) raiz.querySelector<HTMLButtonElement>("#anBtn")!.click();
  raiz.querySelector<HTMLTextAreaElement>("#anQ")!.value = "obras atrasadas";
  raiz.querySelector<HTMLFormElement>("#anF")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await espera(80);
  expect(r).toBeTruthy();
  return Object.fromEntries(r.dados.obras.map((o: J) => [o.codigo, o]));
}
const celAtraso = (raiz: Element, codigo: string) => txt(raiz.querySelector(`#obPrazos [data-prz="${codigo}"] td:nth-child(6)`));
const relogio = (dia: string) => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(dia + "T12:00:00")); };

beforeEach(() => { aoPerguntar = null; sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; definirRelogioReal(false); vi.useRealTimers(); });

describe("Prazos das obras · paridade com a torre de controlo das Operações", () => {
  for (const c of CASOS) {
    it(`${c.k}: o atraso do CG é o da torre (relógio real, como o CG lê a obra)`, async () => {
      relogio(c.hoje);
      const esperado = atrasoDaTorre(c.p(), c.hoje, true);
      const raiz = await montar("#/obras", baseCom([{ codigo: "OB-1", p: c.p() }], c.hoje));
      const an = await analistaObras(raiz);
      expect(an["OB-1"].dias_uteis_de_atraso).toBe(esperado);
      expect(celAtraso(raiz, "OB-1")).toBe(c.p().estado !== "em curso" ? "—" : esperado ? `+${esperado} d.ú.` : "no prazo");
    });
  }
  it("os casos cobrem obras atrasadas e no prazo (a paridade não passa por tudo dar 0)", () => {
    const v = CASOS.map((c) => { relogio(c.hoje); const a = atrasoDaTorre(c.p(), c.hoje, true); vi.useRealTimers(); return a; });
    expect(v.filter((a) => a > 0).length).toBeGreaterThanOrEqual(5);
    expect(v.filter((a) => a === 0).length).toBeGreaterThanOrEqual(3);
    // com base o atraso soma a derrapagem (17); com o fim aceite pelo gestor (17) volta ao da previsão; aceite parcial: só o resto
    const [comBase, aceite, parcial] = ["com base", "com fimAceite", "fimAceite parcial"].map((k) => v[CASOS.findIndex((c) => c.k === k)]);
    expect(comBase - aceite).toBe(17);
    expect(comBase - parcial).toBe(5);
  });
  it("sem o relógio real (planos sem origem no orçamento): também igual à torre", async () => {
    relogio(H_TORRE);
    const casos = CASOS.filter((c) => c.hoje === H_TORRE).map((c) => ({ ...c, p: () => ({ ...c.p(), origem: undefined } as Plano) }));
    const raiz = await montar("#/obras", baseCom(casos.map((c, i) => ({ codigo: `OB-${i + 1}`, p: c.p() })), H_TORRE));
    const an = await analistaObras(raiz);
    casos.forEach((c, i) => expect(an[`OB-${i + 1}`].dias_uteis_de_atraso, c.k).toBe(atrasoDaTorre(c.p(), H_TORRE, false)));
  });
});

describe("Prazos das obras · cartão, gaveta e Analista", () => {
  it("depois do Gantt: fim do orçamento, fim provável, atraso (selo), aceite pelo gestor e total de atrasadas", async () => {
    relogio(H_TORRE);
    const b = baseCom([{ codigo: "OB-1", p: esticada() }, { codigo: "OB-2", p: torre([T("A", 0, 3)], "aprovado") }, { codigo: "OB-3", p: { ...esticada(), fimAceite: { dias: 17, quem: "G", q: "hoje" } } as Plano }], H_TORRE);
    const raiz = await montar("#/obras", b);
    const c = raiz.querySelector("#obPrazos")!;
    expect(c).toBeTruthy();
    expect(txt(c.querySelector("h2"))).toBe("Prazos das obras");
    // depois do cartão do Gantt e antes da tabela das obras (que fica igual)
    const gantt = [...raiz.querySelectorAll("section.card h2")].find((h) => txt(h) === "Plano das obras")!.closest("section")!;
    expect(gantt.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(c.compareDocumentPosition(raiz.querySelector("#obT")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const atr1 = atrasoDaTorre(esticada(), H_TORRE, true);
    const linha1 = c.querySelector('[data-prz="OB-1"]')!;
    expect(linha1.querySelector("td:nth-child(6) .mg")!.className).toBe(`mg ${atr1 > 5 ? "bad" : "warn"}`);
    expect(txt(linha1)).toContain("plano +17 d.ú. face ao orçamento");
    expect(txt(c.querySelector('[data-prz="OB-3"] td:nth-child(7)'))).toBe("+17 d.ú.");
    expect(celAtraso(raiz, "OB-2")).toBe("—");
    // OB-1 atrasada; OB-3 tem a derrapagem toda aceite pelo gestor e a previsão no ritmo (no prazo); OB-2 por arrancar
    expect(celAtraso(raiz, "OB-3")).toBe(atrasoDaTorre({ ...esticada(), fimAceite: { dias: 17, quem: "G", q: "hoje" } } as Plano, H_TORRE, true) ? "" : "no prazo");
    expect(txt(c.querySelector(".kpi .v"))).toBe("1");
    expect(txt(c.querySelector(".kpi .h"))).toMatch(/^de 2 obras em curso/);
    // a ligação «Abrir a obra no Estúdio» pelo mecanismo das ligações da app
    expect(linha1.querySelector("a[data-app]")!.getAttribute("data-app")).toBe("/negocios?vista=operacoes&obra=100");
    expect(txt(linha1.querySelector("a[data-app]"))).toBe("Abrir a obra no Estúdio ↗");
    // sem a leitura dos prazos: prometido «—»
    expect(txt(linha1.querySelector("td:nth-child(8)"))).toBe("—");
  });

  it("prometido ao cliente: data (início + prazo em dias úteis) e a diferença face ao fim provável; sem terms → «sem prazo na proposta»", async () => {
    relogio(H_TORRE);
    const b = baseCom([{ codigo: "OB-1", p: esticada() }, { codigo: "OB-2", p: esticada() }], H_TORRE);
    const raiz = await montar("#/obras", b, [
      { negocio_id: "n1", proposta: "P-2026-0001", prazo_execucao_dias: 10, inicio_previsto: "2026-12-07", aceite_em: "2026-11-03T10:00:00Z" },
      { negocio_id: "n2", proposta: "P-2026-0002", prazo_execucao_dias: null, inicio_previsto: null, aceite_em: "2026-11-03T10:00:00Z" },
    ]);
    const l1 = txt(raiz.querySelector('#obPrazos [data-prz="OB-1"] td:nth-child(8)'));
    // 10 dias úteis desde seg 7 dez (8 é feriado): 7, 9, 10, 11, 14, 15, 16, 17, 18, 21 → 21/12/2026
    expect(l1).toMatch(/^21\/12\/2026 P-2026-0001 · 10 d\.ú\. desde 07\/12\/2026 \+\d+ d\.ú\. do fim provável$/);
    expect(txt(raiz.querySelector('#obPrazos [data-prz="OB-2"] td:nth-child(8)'))).toBe("sem prazo na proposta");
    expect(txt(raiz.querySelectorAll("#obPrazos .kpi .v")[1])).toBe("1");
    const an = await analistaObras(raiz);
    expect(an["OB-1"].prometido_ao_cliente).toMatchObject({ data: "21/12/2026", proposta: "P-2026-0001", prazo_dias_uteis: 10, inicio_previsto: "07/12/2026" });
    expect(an["OB-1"].prometido_ao_cliente.diferenca_dias_uteis).toBeGreaterThan(0);
    expect(an["OB-2"].prometido_ao_cliente).toBe("sem prazo na proposta aceite");
    expect(an["OB-1"].fim_orcamento).toBe("14/12/2026"); // a base tem 5 dias úteis desde 7 dez (8 é feriado): 7, 9, 10, 11 e 14
    expect(typeof an["OB-1"].fim_provavel).toBe("string");
    // o que a ferramenta já devolvia continua lá
    expect(an["OB-1"]).toHaveProperty("horas_previstas");
    expect(an["OB-1"]).toHaveProperty("equipamentos_no_plano");
  });

  it("concluída: data de conclusão face ao fim do orçamento; atraso só conta em curso", async () => {
    relogio(H_TORRE);
    const p = { ...torre([T("A", 0, 3)], "concluída"), base: [{ dia: 0, dur: 2 }] } as Plano;
    const raiz = await montar("#/obras", baseCom([{ codigo: "OB-1", p, concluida: "2026-12-11T17:00:00Z" }], H_TORRE));
    const l = raiz.querySelector('#obPrazos [data-prz="OB-1"]')!;
    // base: 2 dias desde 7 dez → 9/12; concluída a 11/12 → +2 d.ú.
    expect(txt(l.querySelector("td:nth-child(4)"))).toContain("09/12/2026");
    expect(txt(l.querySelector("td:nth-child(5)"))).toBe("concluída a 11/12/2026 +2 d.ú. face ao orçamento");
    expect(celAtraso(raiz, "OB-1")).toBe("—");
  });

  it("gaveta da obra: bloco «Prazo» com o mesmo atraso do cartão", async () => {
    relogio(H_TORRE);
    const raiz = await montar("#/obras/obra/OB-1", baseCom([{ codigo: "OB-1", p: esticada() }], H_TORRE));
    await espera(40);
    const dl = raiz.querySelector('#dB [data-prz-dr="OB-1"]')!;
    expect(dl).toBeTruthy();
    const secs = [...raiz.querySelectorAll("#dB .sec")].map((s) => txt(s));
    expect(secs).toContain("Prazo");
    expect(txt(dl)).toContain(`Dias úteis de atraso +${atrasoDaTorre(esticada(), H_TORRE, true)} d.ú.`);
  });

  it("ao vivo: mexer no plano no Estúdio (tarefa a acabar mais tarde, fim aceite) muda o atraso na leitura seguinte, como no Gantt", async () => {
    relogio(H_TORRE);
    const antes = esticada();
    const r1 = await montar("#/obras", baseCom([{ codigo: "OB-1", p: antes }], H_TORRE));
    const a1 = (await analistaObras(r1))["OB-1"].dias_uteis_de_atraso;
    expect(a1).toBe(atrasoDaTorre(antes, H_TORRE, true));
    // o gestor estica a pintura 4 dias no Estúdio
    const mais = esticada(); mais.tasks[1].dur += 4;
    const r2 = await montar("#/obras", baseCom([{ codigo: "OB-1", p: mais }], H_TORRE));
    const a2 = (await analistaObras(r2))["OB-1"].dias_uteis_de_atraso;
    expect(a2).toBe(atrasoDaTorre(mais, H_TORRE, true));
    expect(a2).toBe(a1 + 4);
    expect(celAtraso(r2, "OB-1")).toBe(`+${a2} d.ú.`);
    // e depois aceita o fim («Está certo?» → OK): os 21 dias da derrapagem deixam de contar
    const aceite = { ...mais, fimAceite: { dias: 21, quem: "Gestor", q: "hoje" } } as Plano;
    const r3 = await montar("#/obras", baseCom([{ codigo: "OB-1", p: aceite }], H_TORRE));
    const a3 = (await analistaObras(r3))["OB-1"].dias_uteis_de_atraso;
    expect(a3).toBe(atrasoDaTorre(aceite, H_TORRE, true));
    expect(a3).toBe(a2 - 21);
  });
});

describe("montarPrazos", () => {
  it("só as chaves conhecidas; prazo inteiro > 0 e dia AAAA-MM-DD, senão null; sem leitura → null", () => {
    expect(montarPrazos([{ negocio_id: "n1", proposta: "P-1", prazo_execucao_dias: 20, inicio_previsto: "2027-01-11", aceite_em: "2026-11-03T10:00:00Z", extra: "x" } as J]))
      .toEqual({ n1: { proposta: "P-1", prazo: 20, inicio: "2027-01-11", aceite: "2026-11-03T10:00:00Z" } });
    expect(montarPrazos([{ negocio_id: "n1", prazo_execucao_dias: 2.5, inicio_previsto: "11/01/2027" }])).toEqual({ n1: { proposta: null, prazo: null, inicio: null, aceite: null } });
    expect(montarPrazos([])).toEqual({});
    expect(montarPrazos(null)).toBeNull();
    expect(montarPrazos({} as never)).toBeNull();
  });
});

/* ------------------------------------------------------------------ 14/12 · Gantt: obras atrasadas/paradas destacadas como nas Operações */
describe("Plano das obras (Gantt) · obras atrasadas e paradas", () => {
  const gantt = (raiz: Element) => raiz.querySelector('[data-gxs="main"]')!;
  const linhas = (raiz: Element) => [...gantt(raiz).querySelectorAll(".gr.o")].map((r) => ({ cod: txt(r.querySelector(".gxl .nm a")), cls: r.className, al: [...r.querySelectorAll(".b.gal")].map((b) => txt(b)) }));
  // começam hoje (dia 0 do plano): nada pode estar atrasado para a torre
  const hoje0 = (p: Plano): Plano => ({ ...p, inicio: H_TORRE });
  const noPrazo = () => hoje0(torre([T("Demolição", 0, 2), T("Pintura", 2, 20)], "em curso", 0));
  const comPausa = () => hoje0(torre([T("Demolição", 0, 2), T("Pintura", 2, 20, pausada)], "em curso", 0));
  const comBloqueio = () => hoje0(torre([T("Demolição", 0, 2, { bloqueio: "imp1" }), T("Pintura", 2, 20, { bloqueio: "imp1" })], "em curso", 0));
  const atrasada = CASOS.find((c) => c.k === "longa atrasada")!.p;
  const montarTodas = () => montar("#/obras", baseCom([
    { codigo: "OB-1", p: noPrazo() }, { codigo: "OB-2", p: comPausa() }, { codigo: "OB-3", p: comBloqueio() }, { codigo: "OB-4", p: atrasada() },
  ], H_TORRE));

  it("atrasada: o selo tem os mesmos dias úteis da torre (resumoDaObra); paradas por pausa e por imprevisto; no prazo sem selo", async () => {
    relogio(H_TORRE);
    const dias = atrasoDaTorre(atrasada(), H_TORRE, true);
    expect(dias).toBeGreaterThan(0);
    // as outras três estão no prazo para a torre (assim o selo «Atrasada» não aparece nelas)
    for (const p of [noPrazo, comPausa, comBloqueio]) { relogio(H_TORRE); expect(atrasoDaTorre(p(), H_TORRE, true)).toBe(0); }
    relogio(H_TORRE);
    const L = Object.fromEntries(linhas(await montarTodas()).map((l) => [l.cod, l]));
    expect(L["OB-4"].al).toEqual([`Atrasada · +${dias} d.ú.`]);
    expect(L["OB-4"].cls).toContain("al-atr");
    expect(L["OB-2"].al).toEqual(["Parada · 1 tarefa"]);
    expect(L["OB-3"].al).toEqual(["Parada · 2 tarefas"]);
    expect(L["OB-2"].cls).toContain("al-par");
    expect(L["OB-1"].al).toEqual([]);
    expect(L["OB-1"].cls).not.toMatch(/al-/);
  });

  it("ordem: atrasadas primeiro, depois as paradas (mais tarefas primeiro), depois as outras", async () => {
    relogio(H_TORRE);
    expect(linhas(await montarTodas()).map((l) => l.cod)).toEqual(["OB-4", "OB-3", "OB-2", "OB-1"]);
  });

  it("«Só paradas/atrasadas (N)»: conta as assinaladas, filtra, junta-se à procura e sobrevive aos redesenhos", async () => {
    relogio(H_TORRE);
    const raiz = await montarTodas();
    const bt = () => gantt(raiz).querySelector<HTMLButtonElement>('[data-gx="so"]')!;
    expect(txt(bt())).toBe("Só paradas/atrasadas (3)");
    expect(bt().getAttribute("aria-pressed")).toBe("false");
    bt().click();
    expect(bt().getAttribute("aria-pressed")).toBe("true");
    expect(linhas(raiz).map((l) => l.cod)).toEqual(["OB-4", "OB-3", "OB-2"]);
    // outro botão (ligações) redesenha: o filtro mantém-se
    gantt(raiz).querySelector<HTMLButtonElement>('[data-gx="lig"]')!.click();
    expect(linhas(raiz).map((l) => l.cod)).toEqual(["OB-4", "OB-3", "OB-2"]);
    // com a procura: só as assinaladas que batem; a contagem segue a procura
    const q = raiz.querySelector<HTMLInputElement>("#obQ")!;
    q.value = "Cliente 2"; q.dispatchEvent(new Event("input", { bubbles: true }));
    expect(linhas(raiz).map((l) => l.cod)).toEqual(["OB-2"]);
    expect(txt(bt())).toBe("Só paradas/atrasadas (1)");
    q.value = "Cliente 1"; q.dispatchEvent(new Event("input", { bubbles: true }));
    expect(linhas(raiz)).toEqual([]);
    expect(txt(gantt(raiz))).toContain("Nenhuma obra parada ou atrasada");
    expect(txt(bt())).toBe("Só paradas/atrasadas (0)");
    bt().click();
    expect(linhas(raiz).map((l) => l.cod)).toEqual(["OB-1"]);
    expect(gantt(raiz).querySelector('[data-gx="so"]')).toBeNull(); // sem assinaladas e desligado: o botão não aparece
    q.value = ""; q.dispatchEvent(new Event("input", { bubbles: true }));
    expect(linhas(raiz).map((l) => l.cod)).toEqual(["OB-4", "OB-3", "OB-2", "OB-1"]);
  });

  it("gaveta da obra: o mesmo selo e destaque", async () => {
    relogio(H_TORRE);
    const raiz = await montar("#/obras/obra/OB-1", baseCom([{ codigo: "OB-1", p: comPausa() }], H_TORRE));
    await espera(40);
    const r = raiz.querySelector('#dB [data-gxs="dr"] .gr.o')!;
    expect(r.className).toContain("al-par");
    expect(txt(r.querySelector(".b.gal"))).toBe("Parada · 1 tarefa");
  });
});
