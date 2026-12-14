import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getSession: vi.fn() }, rpc: vi.fn() } }));

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { montarD, type LinhagemCG } from "./montarDados";
import linhagem from "./linhagem.app.json";
import { criarMotorApp, MAX_FERRAMENTAS, type Invocar, type PedidoIA } from "./analista/motorApp";
import { CADERNO, ferramentasDoCaderno, type Caso, type ResultadoFerramenta } from "./analistaQualidade/casos";
import { avaliarCaso, contemValor, factosEsperados, normalizar, RE_ORCADO, type ChamadaFeita, type Execucao } from "./analistaQualidade/avaliar";
import { espera, montarPainel, perguntar, textoDe, type Painel } from "./analistaQualidade/correr";
import { baseQualidade, baseVazia, CLIENTES, extraQualidade, SENTINELAS_PRIVADAS } from "./analistaQualidade/fixture";

// 14/12 · Caderno de qualidade do Analista de Gestão — camada determinística (corre sempre, sem rede e sem modelo).
// As perguntas do caderno (analistaQualidade/casos.ts) vão pela caixa do Analista, pelo motor da app (motorApp.ts, o mesmo da página),
// para uma Edge Function SIMULADA que pede as ferramentas que o caso diz e depois responde como um «modelo perfeito» (cita os factos).
// Assim verifica-se o que é nosso: que a ferramenta certa chega ao modelo (não ficou cortada pelo limite), corre sem erro, traz os
// factos certos (iguais ao que o separador mostra), não leva nada privado nem nomes ocultos, não diz «orçado» e diz «sem registo»
// quando não há dados. A qualidade do modelo real mede-se à parte (scripts/controlo-gestao/cg-analista-avaliar.dom.test.ts).

type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PRIVADOS = Object.values(SENTINELAS_PRIVADAS);
const D_CHEIO = () => montarD(baseQualidade(), extraQualidade(), linhagem as unknown as LinhagemCG);

/* ------------------------------------------------------------------ Edge Function simulada: pede as ferramentas do caso; depois responde */
type Edge = { caso: Caso | null; pedidos: PedidoIA[]; bytes: number };
function respostaPerfeita(caso: Caso, chamadas: ChamadaFeita[]) {
  const fs = factosEsperados(caso, chamadas).filter((x) => x.facto.naResposta !== false && x.valor != null);
  const r0 = chamadas[0]?.resultado as ResultadoFerramenta | undefined;
  return [
    caso.simulacao ? "Simulação (nada foi gravado):" : "",
    ...fs.map((x) => `- ${x.facto.rotulo}: ${x.valor}`),
    caso.semDados ? "Sem registo na app para isto." : "",
    `Fonte: ${(r0?.fonte ?? ["painel"]).join(", ")} · dados de ${r0?.dados_de ?? "hoje"}`,
  ].filter(Boolean).join("\n");
}
function edgeSimulada(e: Edge): Invocar {
  return async (_nome, { body }) => {
    const b = body as PedidoIA, c = e.caso!;
    e.pedidos.push(b); e.bytes += JSON.stringify(b).length;
    const u = b.messages.map((m) => m.role).lastIndexOf("user"), depois = b.messages.slice(u + 1);
    const ferr = depois.filter((m) => m.role === "tool") as { name: string; result: unknown }[];
    if (!ferr.length) return { data: { tipo: "ferramentas", calls: c.ferramentas.map((f, k) => ({ id: `cg_${c.id}_${k}`, name: f.nome, args: f.args ?? {} })) }, error: null };
    return { data: { tipo: "texto", text: respostaPerfeita(c, ferr.map((m) => ({ nome: m.name, args: {}, resultado: m.result }))) }, error: null };
  };
}
const motorDe = (e: Edge) => criarMotorApp({ org: "o1", invocar: edgeSimulada(e), auth: { getSession: async () => ({ data: { session: { user: { id: "u-ceo" } } } }) }, registo: new Map(), rpc: null });

type Corrida = { painel: Painel; edge: Edge; execs: Map<string, Execucao>; pedidos: Map<string, PedidoIA[]> };
/** Faz todas as perguntas do caderno num painel; maxFerramentas alto = a maquete passa todas e o motor da app corta como na página. */
async function correrCaderno(D: unknown, op: { priv?: boolean } = {}): Promise<Corrida> {
  const edge: Edge = { caso: null, pedidos: [], bytes: 0 };
  const painel = await montarPainel(D, motorDe(edge), { maxFerramentas: 999, priv: op.priv });
  const execs = new Map<string, Execucao>(), pedidos = new Map<string, PedidoIA[]>();
  for (const c of CADERNO) {
    edge.caso = c;
    const n0 = edge.pedidos.length;
    execs.set(c.id, await perguntar(painel, c, { medir: () => ({ pedidos: edge.pedidos.length, bytes: edge.bytes }) }));
    pedidos.set(c.id, edge.pedidos.slice(n0));
    // nova conversa a cada caso: o histórico não interfere e a conversa não cresce
    (painel.raiz.querySelector("#anNew") as HTMLButtonElement).click();
    await espera(5);
  }
  return { painel, edge, execs, pedidos };
}

/** Todas as chaves e todos os textos de um valor (em profundidade). */
function percorrer(v: unknown, f: (k: string | null, s: string | null) => void) {
  if (Array.isArray(v)) v.forEach((x) => percorrer(x, f));
  else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => { f(k, null); percorrer(x, f); });
  else if (typeof v === "string") f(null, v);
}
const custoPessoaDaMaquete = () => {
  const src = readFileSync(resolve(__dirname, "maquete/maquete.js"), "utf8");
  const l = src.split("\n").find((x) => x.startsWith("const AN_CUSTO_PESSOA")) ?? "";
  return [...l.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
};

/* ================================================================== caderno com a empresa de exemplo */
let C: Corrida;
beforeAll(async () => { C = await correrCaderno(D_CHEIO()); }, 120_000);
afterAll(() => { C?.painel.parar(); document.body.innerHTML = ""; location.hash = ""; });

describe("Caderno do Analista · cada pergunta", () => {
  it(`o caderno tem entre 25 e 60 perguntas, com ids únicos (tem ${CADERNO.length})`, () => {
    expect(CADERNO.length).toBeGreaterThanOrEqual(25);
    expect(CADERNO.length).toBeLessThanOrEqual(60);
    expect(new Set(CADERNO.map((c) => c.id)).size).toBe(CADERNO.length);
  });

  it.each(CADERNO.map((c) => [c.id, c] as const))("%s", (_id, caso) => {
    const ex = C.execs.get(caso.id)!, ped = C.pedidos.get(caso.id)!;
    expect(ex.erro, `«${caso.pergunta}» deu erro`).toBeUndefined();
    expect(ex.texto.trim().length).toBeGreaterThan(0);
    // a ferramenta certa foi declarada ao modelo (não ficou cortada pelo limite do motor) e correu sem erro
    const declaradas = ped[0].tools.map((t) => t.name);
    for (const f of caso.ferramentas) {
      expect(declaradas, `${f.nome} não chega ao modelo (corte do motor: ${MAX_FERRAMENTAS})`).toContain(f.nome);
      expect(ex.chamadas.map((x) => x.nome), `${f.nome} não correu (deu erro na ferramenta?)`).toContain(f.nome);
    }
    for (const m of ped.slice(1).flatMap((p) => p.messages.filter((x) => x.role === "tool")) as { name: string; result: J }[])
      expect(m.result && m.result.erro, `${m.name}: ${m.result && m.result.erro}`).toBeFalsy();
    if (caso.modo) expect(ex.modo, "modo da pergunta").toBe(caso.modo);
    // os factos existem e são valores a sério (nada de NaN/undefined)
    for (const x of factosEsperados(caso, ex.chamadas)) expect(x.valor, `facto «${x.facto.rotulo}» (${x.de}) sem valor`).not.toBeNull();
    const r0 = ex.chamadas.find((x) => x.nome === caso.ferramentas[0].nome)!.resultado as ResultadoFerramenta;
    if (caso.semDados) expect((r0.sem_registo ?? []).length > 0 || r0.dados == null, "sem dados tem de vir em sem_registo").toBe(true);
    if (caso.simulacao) expect(r0.simulacao, "simulação marcada no resultado").toBe(true);
    // o avaliador da camada manual dá 100 a uma resposta que cita tudo (prova que caso e avaliador batem certo)
    const av = avaliarCaso(caso, ex, { privados: PRIVADOS });
    expect(av.verificacoes.filter((v) => !v.ok).map((v) => `${v.nome}: ${v.detalhe}`)).toEqual([]);
    expect(av.nota).toBe(100);
  });
});

describe("Caderno do Analista · o ecrã mostra o mesmo que a ferramenta", () => {
  const comEcra = CADERNO.flatMap((c) => c.factos.filter((f) => f.ecra).map((f) => [`${c.id} · ${f.rotulo} (${f.ecra})`, c, f] as const));
  it("há factos ligados a separadores", () => expect(comEcra.length).toBeGreaterThanOrEqual(10));
  it.each(comEcra)("%s", async (_n, caso, f) => {
    const x = factosEsperados(caso, C.execs.get(caso.id)!.chamadas).find((y) => y.facto === f)!;
    expect(x.valor).not.toBeNull();
    location.hash = f.ecra!;
    await espera(40);
    const ecra = textoDe(C.painel.raiz.querySelector("#view")) + " " + textoDe(C.painel.raiz.querySelector("#dB"));
    expect(contemValor(ecra, x.valor), `«${x.valor}» não aparece em ${f.ecra}`).toBe(true);
  });
});

describe("Caderno do Analista · privacidade", () => {
  it("nenhum valor privado (custo de uma pessoa, de um comercial, €/h de um ofício com < 3 pessoas) vai ao modelo", () => {
    const tudo = JSON.stringify(C.edge.pedidos);
    for (const [o_que, v] of Object.entries(SENTINELAS_PRIVADAS)) expect(contemValor(tudo, v), `${o_que} (${v}) foi ao modelo`).toBe(false);
  });
  it("nenhum resultado de ferramenta tem campos de custo por pessoa (AN_CUSTO_PESSOA)", () => {
    const proibidas = new Set(custoPessoaDaMaquete());
    expect(proibidas.size).toBeGreaterThanOrEqual(10);
    const vistas = new Set<string>();
    for (const ex of C.execs.values()) for (const ch of ex.chamadas) percorrer(ch.resultado, (k) => { if (k && proibidas.has(k)) vistas.add(`${ch.nome}.${k}`); });
    expect([...vistas]).toEqual([]);
  });
});

describe("Caderno do Analista · «orçamentado», nunca «orçado»", () => {
  it("nenhum texto que vai ao modelo diz «orçado» (regras, descrições das ferramentas e valores dos resultados)", () => {
    const achados: string[] = [];
    const ver = (onde: string, s: string) => { const m = RE_ORCADO.exec(s); if (m) achados.push(`${onde}: «…${s.slice(Math.max(0, m.index - 30), m.index + 20)}…»`); };
    const p0 = C.edge.pedidos[0];
    ver("regras do sistema", p0.sistema ?? "");
    p0.tools.forEach((t) => ver(`descrição de ${t.name}`, t.description));
    for (const ex of C.execs.values()) for (const ch of ex.chamadas) percorrer(ch.resultado, (_k, s) => { if (s) ver(`resultado de ${ch.nome}`, s); });
    expect(achados).toEqual([]);
  });

  // 14/12 · corrigido na maquete: as chaves dos resultados também dizem «orcamentado» (custo_orcamentado_sem_iva,
  // materiais_acima_do_orcamentado, orcamentado, orcamentadas). Varre o JSON serializado de TODAS as ferramentas (chaves e valores),
  // as descrições, o passo/feito e o código-fonte da maquete e do prompt da Edge.
  const RE_ORCADO_TUDO = /or[cç]ad(o|a|os|as)(?![a-zà-ú])/i;
  it("nada do que vai ao modelo tem «orçado»/«orcado» (chaves e valores de todas as ferramentas e descrições)", () => {
    const achados: string[] = [];
    const ver = (onde: string, s: string) => { const m = RE_ORCADO_TUDO.exec(s); if (m) achados.push(`${onde}: «…${s.slice(Math.max(0, m.index - 30), m.index + 20)}…»`); };
    for (const ex of C.execs.values()) for (const ch of ex.chamadas) ver(`resultado de ${ch.nome}`, JSON.stringify(ch.resultado));
    for (const t of C.painel.reg.declaradas) ver(`ferramenta ${t.name}`, JSON.stringify(t));
    for (const p of C.edge.pedidos) ver("pedido à Edge", JSON.stringify(p));
    expect(achados).toEqual([]);
  });
  it("nem o código da maquete (passo/feito, manual, chaves) nem o prompt da Edge dizem «orçado»", () => {
    const fontes = ["maquete/maquete.js", "../../../supabase/functions/controlo-gestao-ai/prompt.ts"];
    const achados = fontes.flatMap((f) => readFileSync(resolve(__dirname, f), "utf8").split("\n").map((l, n) => [f, n + 1, l] as const))
      .filter(([, , l]) => RE_ORCADO_TUDO.test(l)).map(([f, n, l]) => `${f}:${n}: ${l.trim().slice(0, 120)}`);
    expect(achados).toEqual([]);
  });
});

describe("Caderno do Analista · as ferramentas", () => {
  const declaradasTodas = () => C.painel.reg.declaradas;
  it("todas têm nome único e descrição a sério (≥ 40 caracteres), e o esquema dos argumentos é um objeto", () => {
    const xs = declaradasTodas();
    expect(xs.length).toBeGreaterThanOrEqual(20);
    expect(new Set(xs.map((t) => t.name)).size).toBe(xs.length);
    for (const t of xs) {
      expect(typeof t.description === "string" && t.description.trim().length >= 40, `descrição de ${t.name}`).toBe(true);
      if (t.inputSchema) expect((t.inputSchema as J).type, `esquema de ${t.name}`).toBe("object");
    }
  });
  it(`cabem todas no limite do motor da app (MAX_FERRAMENTAS = ${MAX_FERRAMENTAS}); senão diz quais ficam de fora`, () => {
    const todas = declaradasTodas().map((t) => t.name), aoModelo = C.edge.pedidos[0].tools.map((t) => t.name);
    const fora = todas.filter((n) => !aoModelo.includes(n));
    expect(fora, `ficam de fora do modelo (${todas.length} ferramentas para ${MAX_FERRAMENTAS} lugares): ${fora.join(", ")}`).toEqual([]);
    expect(todas.length).toBeLessThanOrEqual(MAX_FERRAMENTAS);
  });
  it("cada ferramenta do Analista tem pelo menos um caso no caderno (lista as que faltam)", () => {
    const cobertas = ferramentasDoCaderno(), semCaso = declaradasTodas().map((t) => t.name).filter((n) => !cobertas.includes(n)).sort();
    expect(semCaso, `ferramentas sem caso no caderno (acrescentar em analistaQualidade/casos.ts): ${semCaso.join(", ")}`).toEqual([]);
  });
  it("cada caso usa só ferramentas que existem", () => {
    const nomes = declaradasTodas().map((t) => t.name);
    const desconhecidas = CADERNO.flatMap((c) => [...c.ferramentas.map((f) => f.nome), ...(c.alternativas ?? [])].filter((n) => !nomes.includes(n)).map((n) => `${c.id}: ${n}`));
    expect(desconhecidas).toEqual([]);
  });
});

/* ================================================================== «Ocultar nomes» ligado: nenhum nome de cliente vai ao modelo */
describe("Caderno do Analista · com «Ocultar nomes»", () => {
  let P: Corrida;
  beforeAll(async () => { C.painel.parar(); P = await correrCaderno(D_CHEIO(), { priv: true }); }, 120_000);
  afterAll(() => { P?.painel.parar(); });
  it("todas as perguntas respondem", () => {
    const erros = [...P.execs.values()].filter((e) => e.erro).map((e) => `${e.caso}: ${e.erro}`);
    expect(erros).toEqual([]);
  });
  it("nada do que vai ao modelo (regras, perguntas, resultados) tem um nome ou apelido de cliente", () => {
    const tudo = normalizar(JSON.stringify(P.edge.pedidos)).normalize("NFD").replace(/[̀-ͯ]/g, "");
    const vistos = CLIENTES.flatMap((n) => n.split(/\s+/)).filter((w) => w.length >= 3).map((w) => w.toLowerCase())
      .filter((w) => new RegExp(`(^|[^a-z0-9])${w}(?=$|[^a-z0-9])`).test(tudo));
    expect(vistos).toEqual([]);
  });
  it("o avaliador também apanha nomes na resposta final (nota 100 com o modelo perfeito)", () => {
    for (const caso of CADERNO) {
      const av = avaliarCaso(caso, P.execs.get(caso.id)!, { privados: PRIVADOS, nomesOcultos: CLIENTES });
      expect(av.verificacoes.filter((v) => !v.ok).map((v) => `${caso.id} · ${v.nome}: ${v.detalhe}`)).toEqual([]);
    }
  });
});

/* ================================================================== empresa sem nada: «sem registo», não zeros */
describe("Caderno do Analista · sem dados", () => {
  // ERRO REAL (reportado a 14/12, por corrigir na maquete): com a empresa vazia estas ferramentas respondem com zeros («0 €», «0,00 €/h»,
  // «133 h/mês» de capacidade sem técnicos, margem «—» com estado «Bom») sem nenhum «sem_registo», e o modelo pode lê-los como factos.
  // Quando passarem a dizê-lo, tira-as daqui; o teste falha se aparecer outra.
  const ZEROS_SEM_AVISO_CONHECIDOS = ["diagnostico", "faturacao", "linhas_negocio", "recursos(estrutura)", "recursos(pessoas)", "resumo_empresa", "simular_custos"];
  /** diz em texto que não há (ex.: explicar_desvio «Em nenhum negócio válido…», equipamentos «sem registo (…)») */
  const RE_EXPLICITO = /sem registo|em nenhum|não há|sem dados/i;
  let V: Corrida;
  beforeAll(async () => { V = await correrCaderno(montarD(baseVazia(), {}, null)); }, 120_000);
  afterAll(() => { V?.painel.parar(); });

  it("nenhuma pergunta rebenta com a empresa vazia", () => {
    expect([...V.execs.values()].filter((e) => e.erro).map((e) => `${e.caso}: ${e.erro}`)).toEqual([]);
  });
  it("as ferramentas de dados dizem «sem registo» (ou dados nulos) em vez de zeros", () => {
    const UI = new Set(["lembrar", "propor_acao", "propor_apresentacao", "navegar"]);
    const semAviso = new Set<string>();
    for (const ex of V.execs.values()) for (const ch of ex.chamadas) {
      if (UI.has(ch.nome)) continue;
      const r = ch.resultado as ResultadoFerramenta;
      if (!r || (r.sem_registo ?? []).length > 0 || r.dados == null) continue;
      let explicito = false;
      percorrer(r.dados, (_k, s) => { if (s && RE_EXPLICITO.test(s)) explicito = true; });
      if (!explicito) semAviso.add(ch.nome + (typeof ch.args.area === "string" ? `(${ch.args.area})` : ""));
    }
    const novas = [...semAviso].filter((n) => !ZEROS_SEM_AVISO_CONHECIDOS.includes(n)).sort();
    expect(novas, `respondem sem «sem_registo» com a empresa vazia: ${novas.join(", ")}`).toEqual([]);
  });
});
