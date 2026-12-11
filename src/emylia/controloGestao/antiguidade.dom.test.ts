import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarD, type BaseCG } from "./montarDados";
import { MARKUP, arrancarMaquete } from "./maquete/maquete.js";
import linhagem from "./linhagem.app.json";

// 11/12 · cartão «Antiguidade das dívidas» (separador Faturação), resumo na gaveta «Por receber» e Analista (faturacao).
// Sem leitura nova: os mesmos dados do cg_ler_base que a Faturação já usa. Só acrescenta: o que já existia fica igual.
// Dados de 11/12/2026 (HOJE = gerado_em, 12:00).
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const HOJE = "2026-12-11";
const calc = (pf: number) => ({ preco_linhas: pf, custo_linhas: pf * 0.6, mao_obra: pf * 0.4, custo_materiais: pf * 0.2, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 10, n_linhas: 3, n_congeladas: 3 });
const pag = (valor: number, validado: string | null, recusado = false) => ({ valor, metodo: "transferencia", recibo: null, validado, recusado });
const fat = (numero: string, emitida: string | null, vencimento: string | null, total: number, pagamentos: J[] = [], extra: J = {}) =>
  ({ numero, estado: "emitida", emitida, vencimento, total, iva: null, base_materiais: null, base_mao_obra: 0, adenda: false, pagamentos, ...extra });
const ct = (id: string, total: number) => ({ id, numero: "CT-" + id, estado: "signed", assinado: "2026-05-01", ec: "EC-" + id, ec_emitida_em: "2026-05-02", total, total_sem_iva: total / 1.23, adenda: false, pos: [] });
const neg = (i: number, cliente: string, contratos: J[], faturas: J[], nc: J[] = []) => ({
  id: `n${i}`, numero: 100 + i, titulo: "Remodelação WC", cliente, cliente_colaborador: false, linha: "wc", comercial: "Ana Silva", obra_ids: [], estado: "ganho", fase: 5,
  orcamentos: [{ id: `q${i}`, versao: 1, estado: "aceite", adenda: false, enviado: "2026-04-01T10:00:00Z", aceite: "2026-04-03T10:00:00Z", preco_final: 10000, total_com_iva: 12300, calc: calc(10000) }],
  contratos, faturas, nc,
});

/** O caso de referência:
 *  n1 (Ana Ribeiro, contrato 12 300 €): F1 3 000 € vencida há 102 dias (> 90) · F2 2 000 € vencida há 41 dias, paga 500 € (e 1 000 € recusados) → 1 500 € em 31-60
 *    · F3 1 000 € ainda não venceu · F4 400 € sem vencimento · F7 1 230 € paga a tempo (20 dias) · FT TESTE 5 000 € e FT 2026/6 anulada (fora) · NC 100 € sem IVA (123 € com IVA)
 *  n2 (Bruno Costa, contrato 4 000 €): F8 2 460 € vencida há 20 dias, paga 1 000 € (10 dias) → 1 460 € em 0-30 · F9 600 € de 2025 paga aos 60 dias (fora de prazo)
 *  Prazo médio: 12 meses (1 230×20 + 500×40 + 1 000×10) ÷ 2 730 = 20 dias; todo o período + 600×60 → 90 600 ÷ 3 330 = 27,2 dias. */
function base(mudar?: (b: J) => void): BaseCG {
  const b: J = {
    versao: 1, gerado_em: HOJE + "T10:00:00Z", org: "o1",
    sA: {
      org: { id: "o1", nome: "Empresa X" },
      parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
      margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "Renda", origem: "ativos" }], cargos: [], oficios: [],
      pessoas: [{ id: "p1", nome: "Lucas Andrade", cargo: "Oficial", oficios: [], tecnica: true, custo_hora: 20, custo_hora_origem: "retribuicao", estado: "ativo" }],
      equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
    },
    sB: [
      neg(1, "Ana Ribeiro", [ct("1", 12300)], [
        fat("FT 2026/1", "2026-08-01", "2026-08-31", 3000),
        fat("FT 2026/2", "2026-10-01", "2026-10-31", 2000, [pag(500, "2026-11-10T15:00:00Z"), pag(1000, "2026-11-12T15:00:00Z", true)]),
        fat("FT 2026/3", "2026-12-01", "2026-12-31", 1000),
        fat("FT 2026/4", "2026-12-01", null, 400),
        fat("FT TESTE 1", "2026-06-01", "2026-06-15", 5000),
        fat("FT 2026/6", "2026-06-01", "2026-06-15", 700, [], { estado: "anulada" }),
        fat("FT 2026/7", "2026-06-01", "2026-07-01", 1230, [pag(1230, "2026-06-21T10:00:00Z")], { iva: 230, base_materiais: 1000 }),
      ], [{ numero: "NC 2026/1", valor: 100, motivo: "Desconto", data: "2026-11-20" }]),
      neg(2, "Bruno Costa", [ct("2", 4000)], [
        fat("FT 2026/8", "2026-11-01", "2026-11-21", 2460, [pag(1000, "2026-11-11T10:00:00Z")]),
        fat("FT 2025/1", "2025-01-01", "2025-01-31", 600, [pag(600, "2025-03-02T10:00:00Z")]),
      ]),
    ],
    sC: [], gantt: [], q3: { neg: [], users: [], comerciais_org: [] },
  };
  mudar?.(b);
  return b as BaseCG;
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
const txt = (el: Element | null) => {
  if (!el) return "";
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out: string[] = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n.textContent ?? "");
  return out.join(" ").replace(/\s+/g, " ").trim();
};
/** «12 847,00 €» / «−123 €» → número. */
const val = (s: string) => Number(s.replace(/[^\d,−-]/g, "").replace("−", "-").replace(",", "."));
async function montar(hash: string, b: BaseCG, priv = false) {
  parar?.(); document.body.innerHTML = ""; location.hash = hash;
  const raiz = document.createElement("div"); raiz.className = "cg-root"; raiz.innerHTML = MARKUP; document.body.appendChild(raiz);
  const D = montarD(b, {}, linhagem as J);
  const r = arrancarMaquete(structuredClone(D), raiz, { semAnimacao: true, claude: motor, priv }) as unknown;
  parar = typeof r === "function" ? (r as () => void) : null;
  await espera(60);
  return raiz;
}
async function analistaFat(raiz: HTMLElement): Promise<J> {
  let r: J = null;
  aoPerguntar = async (tools) => { const t = tools.find((x) => x.name === "faturacao"); expect(t).toBeTruthy(); r = await t!.execute({}, {}); };
  if (raiz.querySelector<HTMLElement>("#an")!.hidden) raiz.querySelector<HTMLButtonElement>("#anBtn")!.click();
  raiz.querySelector<HTMLTextAreaElement>("#anQ")!.value = "quanto falta receber";
  raiz.querySelector<HTMLFormElement>("#anF")!.dispatchEvent(new Event("submit", { cancelable: true }));
  await espera(80);
  expect(r).toBeTruthy();
  return r.dados;
}
const card = (raiz: Element) => raiz.querySelector("#fatAntig")!;
/** O rodapé da tabela por cliente, sem a célula «Total»: 6 escalões, notas de crédito, total. */
const rodape = (raiz: Element) => [...card(raiz).querySelectorAll("tfoot td")].slice(1).map((td) => val(txt(td)));
const linhaCli = (raiz: Element, nome: string) => [...card(raiz).querySelectorAll("tbody tr[data-ag]")].find((tr) => txt(tr).startsWith(nome))!;

beforeEach(() => { aoPerguntar = null; sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { parar?.(); parar = null; document.body.innerHTML = ""; location.hash = ""; });

describe("Antiguidade das dívidas · cartão da Faturação", () => {
  it("logo a seguir a «Do contratado ao recebido» e antes de «Faturas emitidas»; os KPIs do topo ficam iguais", async () => {
    const raiz = await montar("#/faturacao", base());
    const c = card(raiz);
    expect(c).toBeTruthy();
    expect(txt(c.querySelector("h2"))).toBe("Antiguidade das dívidas");
    const h2 = (t: string) => [...raiz.querySelectorAll("#view section.card h2")].find((h) => txt(h) === t)!.closest("section")!;
    expect(h2("Do contratado ao recebido").compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(c.compareDocumentPosition(h2("Faturas emitidas")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // a fila de KPIs do topo continua com os mesmos 4
    const topo = raiz.querySelector("#view .kpis")!;
    expect([...topo.querySelectorAll(":scope > .kpi .l")].map(txt)).toEqual(["Contratado com IVA", "Faturado", "Recebido", "Excluídas"]);
  });

  it("escalões desde o vencimento: só faturas válidas, pagamento parcial abate, o recusado não; NC fora dos escalões", async () => {
    const raiz = await montar("#/faturacao", base());
    // rodapé: 6 escalões, notas de crédito, total
    expect(rodape(raiz).slice(0, 6)).toEqual([1000, 1460, 1500, 0, 3000, 400]);
    expect(rodape(raiz)[6]).toBeCloseTo(-123, 2);
    expect(rodape(raiz)[7]).toBeCloseTo(7237, 0);
    // por cliente: a NC só aparece na linha do cliente, na coluna à parte
    const ana = [...linhaCli(raiz, "Ana Ribeiro").querySelectorAll("td")].map((td) => txt(td));
    expect(ana.slice(1, 7).map((s) => (s === "—" ? 0 : val(s)))).toEqual([1000, 0, 1500, 0, 3000, 400]);
    expect(val(ana[7])).toBeCloseTo(-123, 1);
    expect(val(ana[8])).toBeCloseTo(5900 - 123, 1);
    const bruno = [...linhaCli(raiz, "Bruno Costa").querySelectorAll("td")].map((td) => txt(td));
    expect(bruno[7]).toBe("—");
    expect(val(bruno[8])).toBe(1460);
    // as de teste e a anulada não contam em lado nenhum do cartão
    expect(txt(card(raiz))).not.toMatch(/5\s?000|700,0/);
    // a barra tem os escalões com valor (sem «61-90», que está a 0)
    expect(card(raiz).querySelectorAll(".trk > span").length).toBe(5);
    // vencido: > 90 + 31-60 + 0-30 = 5 960 € em 3 faturas
    const kv = [...card(raiz).querySelectorAll(".kpi")].map(txt);
    expect(kv[1]).toMatch(/^Vencido 5\s?960 € 3 faturas vencidas · 3\s?000 € há mais de 90 dias$/);
  });

  it("reconciliação: faturado por receber + contratado por faturar = «Por receber» existente", async () => {
    const raiz = await montar("#/faturacao", base());
    const p = [...card(raiz).querySelectorAll("[data-ag-rec] .t")].map((t) => val(t.childNodes[0].textContent!));
    const [porRec, fatPorRec, porFat] = p;
    expect(p.length).toBe(3);
    expect(fatPorRec).toBeCloseTo(7237, 2);
    expect(porFat).toBeCloseTo(16300 - 10690, 2);
    expect(porRec).toBeCloseTo(fatPorRec + porFat, 2);
    // o mesmo «Por receber» do Pulso e do Analista (dinheiro().falta)
    const d = await analistaFat(raiz);
    expect(val(d.por_receber)).toBe(Math.round(porRec));
    expect(d.antiguidade.reconciliacao.por_receber_contratado).toBe(d.por_receber);
    expect(card(raiz).querySelector("[data-ag-acima]")).toBeNull();
  });

  it("acertos e faturado acima do contratado: a soma continua a bater", async () => {
    const raiz = await montar("#/faturacao", base((b) => {
      b.sB.push(neg(3, "Carla Dias", [ct("3", 1000)], [fat("FT 2026/10", "2026-11-01", "2026-12-01", 3000), fat("FT 2026/11", "2026-11-01", "2026-12-01", 500, [pag(500.3, "2026-11-05T10:00:00Z")])]));
      b.sB[0].contratos = [ct("1", 5000)]; b.sB[1].contratos = [ct("2", 1000)]; // contratado 7 000 € para 14 190 € faturados
    }));
    const t = [...card(raiz).querySelectorAll("[data-ag-rec] .t")].map((x) => val(x.childNodes[0].textContent!));
    expect(t.length).toBe(4); // com a parcela dos acertos (−0,30 €)
    expect(t[3]).toBeCloseTo(-0.3, 2);
    expect(t[0]).toBeCloseTo(t[1] + t[2] + t[3], 2);
    expect(card(raiz).querySelector("[data-ag-acima]")).toBeTruthy();
    expect(txt(card(raiz).querySelector("[data-ag-acima]"))).toBe("faturado acima do contratado");
    const d = await analistaFat(raiz);
    expect(d.antiguidade.reconciliacao.por_receber_contratado).toBe(d.por_receber);
    expect(d.antiguidade.reconciliacao.aviso).toBe("faturado acima do contratado");
  });

  it("prazo médio de recebimento ponderado pelo valor: 12 meses e todo o período; a tempo / fora de prazo", async () => {
    const raiz = await montar("#/faturacao", base());
    const k = txt(card(raiz).querySelector("[data-ag-pm]"));
    expect(k).toMatch(/^Prazo médio de recebimento 20 dias últimos 12 meses · 3 pagamentos · 2\s?730 € todo o período: 27 dias/);
    // a tempo: F7 (1 230) e F8 (1 000); fora: F2 (500, validado depois do vencimento) e F9 (600)
    expect(k).toMatch(/a tempo 2\s?230 € \(2\) · fora de prazo 1\s?100 € \(2\)/);
    const d = await analistaFat(raiz);
    expect(d.prazo_medio_recebimento_dias).toMatchObject({ ultimos_12_meses: 20, todo_o_periodo: 27, pagamentos: 4, a_tempo: { pagamentos: 2 }, fora_de_prazo: { pagamentos: 2 } });
  });

  it("as faturas de teste não contam (nem no prazo médio, nem nos escalões)", async () => {
    const raiz = await montar("#/faturacao", base((b) => {
      b.sB[0].faturas.find((f: J) => f.numero === "FT TESTE 1").pagamentos = [pag(5000, "2026-12-10T10:00:00Z")];
    }));
    const d = await analistaFat(raiz);
    expect(d.prazo_medio_recebimento_dias.ultimos_12_meses).toBe(20);
    expect(d.antiguidade.escaloes.map((e: J) => e.faturas)).toEqual([1, 1, 1, 0, 1, 1]);
  });

  it("sem faturas válidas: «Sem faturas válidas por receber» com ligação à Qualidade dos dados", async () => {
    const raiz = await montar("#/faturacao", base((b) => {
      b.sB = [neg(1, "Ana Ribeiro", [ct("1", 12300)], [fat("FT TESTE 1", "2026-06-01", "2026-06-15", 5000), fat("XPTO-1", "2026-06-01", "2026-06-15", 900)])];
    }));
    const c = card(raiz);
    expect(txt(c.querySelector(".none b"))).toBe("Sem faturas válidas por receber");
    expect(txt(c.querySelector(".none"))).toContain("2 faturas emitidas ficaram fora (2 de teste)");
    expect(c.querySelector('a[href="#/ligacoes/qualidade"]')).toBeTruthy();
    const t = [...c.querySelectorAll("[data-ag-rec] .t")].map((x) => val(x.childNodes[0].textContent!));
    expect(t).toEqual([12300, 0, 12300]);
    const d = await analistaFat(raiz);
    expect(d.antiguidade.sem_faturas_validas).toBe(true);
    expect(d.prazo_medio_recebimento_dias.todo_o_periodo).toBeNull();
  });

  it("ocultar nomes: o cartão e o Analista não mostram os nomes dos clientes", async () => {
    const raiz = await montar("#/faturacao", base(), true);
    const c = card(raiz);
    expect(c.innerHTML).not.toContain("Ana Ribeiro");
    expect(c.innerHTML).not.toContain("Bruno Costa");
    expect(txt(c)).toContain("A. R.");
    const d = await analistaFat(raiz);
    const s = JSON.stringify(d.antiguidade);
    expect(s).not.toContain("Ana Ribeiro");
    expect(d.antiguidade.por_cliente.map((x: J) => x.cliente)).toEqual(["A. R.", "B. C."]);
  });

  it("ao vivo: um pagamento validado muda o escalão na leitura seguinte; recusado volta atrás", async () => {
    const r1 = await montar("#/faturacao", base());
    expect(rodape(r1)[4]).toBe(3000); // > 90 dias
    const r2 = await montar("#/faturacao", base((b) => { b.sB[0].faturas[0].pagamentos = [pag(3000, "2026-12-10T10:00:00Z")]; }));
    expect(rodape(r2)[4]).toBe(0);
    expect(rodape(r2)[7]).toBeCloseTo(7237 - 3000, 0);
    const r3 = await montar("#/faturacao", base((b) => { b.sB[0].faturas[0].pagamentos = [pag(3000, "2026-12-10T10:00:00Z", true)]; }));
    expect(rodape(r3)[4]).toBe(3000);
  });
});

describe("Antiguidade das dívidas · gaveta «Por receber» e Analista", () => {
  it("a gaveta acrescenta o resumo por escalão no fim, sem tirar o que já mostrava", async () => {
    const raiz = await montar("#/geral/set/receber", base());
    await espera(40);
    const dB = raiz.querySelector("#dB")!;
    const secs = [...dB.querySelectorAll(".sec")].map(txt);
    expect(secs).toContain("Por negócio");
    expect(secs).toContain("Faturas excluídas (anuladas ou de teste)");
    expect(secs[secs.length - 1]).toBe("Antiguidade das dívidas (desde o vencimento)");
    const t = dB.querySelector("[data-ag-dr]")!;
    const ls = [...t.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map(txt));
    expect(ls.map((l) => l[0])).toEqual(["Ainda não venceu", "0-30 dias", "31-60 dias", "61-90 dias", "> 90 dias", "Sem data de vencimento"]);
    expect(ls.map((l) => Number(l[1]))).toEqual([1, 1, 1, 0, 1, 1]);
    expect(ls.map((l) => val(l[2]))).toEqual([1000, 1460, 1500, 0, 3000, 400]);
    expect(txt(dB)).toContain("Prazo médio de recebimento: 20 dias nos últimos 12 meses");
  });

  it("Analista faturacao: o que já devolvia continua lá e acrescenta antiguidade e prazo médio", async () => {
    const raiz = await montar("#/faturacao", base());
    const d = await analistaFat(raiz);
    for (const k of ["contratado", "faturado_valido", "recebido_valido", "por_receber", "faturas_validas", "faturas_vencidas_por_pagar", "faturas_de_teste_fora", "por_negocio"]) expect(d).toHaveProperty(k);
    expect(d.faturas_vencidas_por_pagar).toBe(3);
    expect(d.antiguidade.escaloes.map((e: J) => e.escalao)).toEqual(["Ainda não venceu", "0-30 dias", "31-60 dias", "61-90 dias", "> 90 dias", "Sem data de vencimento"]);
    expect(d.antiguidade.escaloes.filter((e: J) => /dias$/.test(e.escalao) && e.escalao !== "Ainda não venceu").reduce((a: number, e: J) => a + e.faturas, 0)).toBe(d.faturas_vencidas_por_pagar);
    expect(d.antiguidade.por_cliente[0]).toMatchObject({ cliente: "Ana Ribeiro", negocios: [101] });
  });
});
