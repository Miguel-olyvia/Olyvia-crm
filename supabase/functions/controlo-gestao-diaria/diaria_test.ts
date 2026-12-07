import { assert, assertEquals, assertMatch, assertStringIncludes } from "jsr:@std/assert@1";
import { tratarDiaria, type DepsDiaria } from "./diaria.ts";
import { comPainel } from "./painel.ts";
import { conteudoEmail, contextoDiaria, mdParaHtml } from "./email.ts";

const ORG = "3242e925-da26-459a-8258-be04d904e355", USER = "36129490-8956-4cdc-83a9-5fa950663618";
const base = () => ({
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: ORG,
  sA: {
    org: { id: ORG, nome: "Empresa X" },
    parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [{ nome: "Renda", mensal: 1000, ativo: true, categoria: "instalacoes" }], oficios: [], cargos: [], pessoas: [],
    equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0,
  },
  sB: [{ id: "n2", numero: 2, titulo: "Remodelação WC", cliente: "Bruno Costa", cliente_colaborador: false, obra_ids: [], orcamentos: [
    { id: "q3", versao: 1, estado: "aceite", adenda: false, preco_final: 1000, calc: { preco_linhas: 1000, custo_linhas: 900, mao_obra: 450, custo_materiais: 450, consumiveis: 0, equipamentos: 0, estrutura: 0, ajuste: 0, horas: 10 } }] }],
  sC: [], gantt: [], q3: { neg: [], users: [], comerciais_org: [] },
});

type Chamada = { modelo: string; corpo: Record<string, unknown> };
function gemini(respostas: unknown[]) {
  const chamadas: Chamada[] = [];
  return { chamadas, chamar: async (modelo: string, corpo: Record<string, unknown>) => { chamadas.push({ modelo, corpo }); return { status: 200, json: respostas[Math.min(chamadas.length - 1, respostas.length - 1)] }; } };
}
const ferramenta = (name: string) => ({ candidates: [{ content: { parts: [{ functionCall: { name, args: {} } }] }, finishReason: "STOP" }] });
const texto = (t: string) => ({ candidates: [{ content: { parts: [{ text: t }] }, finishReason: "STOP" }] });

function deps(o: Partial<DepsDiaria> & { prefs?: unknown; g?: ReturnType<typeof gemini> } = {}) {
  const linhas = new Map<string, Record<string, unknown>>();
  const envios: { to: string; subject: string; html: string; text: string }[] = [];
  const cobrancas: number[] = [];
  const g = o.g ?? gemini([ferramenta("resumo_empresa"), texto("**Macro**\n- Tudo [estável](#/geral)\n\nFonte: Pulso · dados de 07/12/2026")]);
  const d: DepsDiaria = {
    segredoConfere: async (t) => t === "x".repeat(40),
    agora: () => new Date("2026-12-08T07:05:00Z"),
    lerAnalise: async (_o, _u, dia) => (linhas.get(dia) as never) ?? null,
    reservar: async (_o, _u, dia, semNomes) => void linhas.set(dia, { estado: "a_gerar", criado_em: new Date().toISOString(), sem_nomes: semNomes }),
    anterior: async () => ({ dia: "2026-12-05", numeros: { cinco: [{ nome: "Carteira", valor: "1 000 €" }] } }),
    terminar: async (_o, _u, dia, campos) => void linhas.set(dia, { ...linhas.get(dia), ...campos }),
    ler: async (fn, _o, _u, args) => {
      if (fn === "cg_an_memoria_ler") return args?.chave === "diaria" ? ("prefs" in o ? o.prefs : { email: true }) : null;
      if (fn === "cg_ler_base") return base();
      if (fn === "cg_ler_oficios") return [];
      if (fn === "cg_an_acoes_listar") return [];
      return {};
    },
    cobrar: async (_o, n) => { cobrancas.push(n); return { blocked: false }; },
    reembolsar: async (_o, n) => void cobrancas.push(-n),
    emailDe: async () => "ceo@empresa.pt",
    enviar: async (_o, m) => { envios.push(m); return "enviado"; },
    chamarModelo: g.chamar,
    modelos: { principal: "m1" },
    comPainel,
    ...o,
  };
  return { d, linhas, envios, cobrancas, g };
}
const pedido = (corpo: unknown, token = "x".repeat(40)) =>
  new Request("http://x/controlo-gestao-diaria", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(corpo) });

Deno.test("sem o token do Vault: 401 e nada corre", async () => {
  const { d, linhas } = deps();
  const r = await tratarDiaria(pedido({ org: ORG, user: USER }, "errado"), d);
  assertEquals(r.status, 401);
  assertEquals(linhas.size, 0);
});

Deno.test("o painel monta-se sem ecrã, o Analista usa as ferramentas do painel e o email sai pelo SMTP", async () => {
  const { d, linhas, envios, cobrancas, g } = deps();
  const r = await tratarDiaria(pedido({ org: ORG, user: USER }), d);
  const j = await r.json();
  assertEquals(j, { estado: "feita", email: "enviado" });
  const l = linhas.get("2026-12-08")!;
  assertEquals(l.estado, "feita");
  assertStringIncludes(String(l.texto), "**Macro**");
  assert(Array.isArray((l.numeros as { cinco: unknown[] }).cinco) && (l.numeros as { cinco: unknown[] }).cinco.length === 5);
  assertEquals(l.email_enviado, true);
  assertEquals(cobrancas, [2]);
  // a 2.ª volta leva o resultado da ferramenta do painel; as ferramentas só de ecrã não vão
  const tools = (g.chamadas[0].corpo.tools as { functionDeclarations: { name: string }[] }[])[0].functionDeclarations.map((f) => f.name);
  assert(tools.includes("resumo_empresa") && tools.includes("acompanhamento"));
  assert(!tools.includes("propor_acao") && !tools.includes("lembrar"));
  const sistema = JSON.stringify(g.chamadas[0].corpo.systemInstruction);
  assertStringIncludes(sistema, "O que mudou desde 05/12");
  const resultado = JSON.stringify(g.chamadas[1].corpo.contents);
  assertStringIncludes(resultado, "Carteira aceite");
  // email
  assertEquals(envios.length, 1);
  assertEquals(envios[0].to, "ceo@empresa.pt");
  assertEquals(envios[0].subject, "Análise do dia · Empresa X · 08/12/2026");
  assertStringIncludes(envios[0].html, "<b>Macro</b>");
  assert(!envios[0].html.includes("#/geral"));
});

Deno.test("quem não pediu, ou já tem a de hoje, não gasta nada", async () => {
  const a = deps({ prefs: { email: false } });
  assertEquals((await (await tratarDiaria(pedido({ org: ORG, user: USER }), a.d)).json()).estado, "nao_subscrito");
  assertEquals(a.cobrancas, []);
  const b = deps();
  b.linhas.set("2026-12-08", { estado: "feita", criado_em: "2026-12-08T07:00:00Z" });
  assertEquals((await (await tratarDiaria(pedido({ org: ORG, user: USER }), b.d)).json()).estado, "ja_feita");
  assertEquals(b.g.chamadas.length, 0);
});

Deno.test("sem acesso ao Controlo de Gestão: para antes de cobrar", async () => {
  const { d, cobrancas } = deps({ ler: async () => { throw Object.assign(new Error("x"), { code: "42501" }); } });
  assertEquals((await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json()).estado, "sem_acesso");
  assertEquals(cobrancas, []);
});

Deno.test("modelo em baixo: falhou e devolve os créditos", async () => {
  const { d, linhas, cobrancas } = deps({ chamarModelo: async () => ({ status: 503 }) });
  const j = await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json();
  assertEquals(j, { estado: "falhou", erro: "modelo_indisponivel" });
  assertEquals(linhas.get("2026-12-08")!.estado, "falhou");
  assertEquals(cobrancas, [2, -2]);
});

Deno.test("sem nomes: o modelo não recebe o nome do cliente", async () => {
  const g = gemini([ferramenta("listar_negocios"), texto("ok")]);
  const { d } = deps({ prefs: { email: true, sem_nomes: true }, g });
  await tratarDiaria(pedido({ org: ORG, user: USER }), d);
  const tudo = JSON.stringify(g.chamadas.map((c) => c.corpo));
  assert(!/Bruno|Costa/.test(tudo), "o nome do cliente foi ao modelo");
});

Deno.test("email: markdown simples, sem ligações do painel, com o rodapé", () => {
  assertEquals(mdParaHtml("**A** <x>\n- um [dois](#/negocios/neg/2)"), '<p style="margin:6px 0"><b>A</b> &lt;x&gt;</p><ul style="margin:4px 0 10px;padding-left:20px"><li style="margin:2px 0">um dois</li></ul>');
  const e = conteudoEmail({ org: "Mudelar", dia: "2026-12-08", hora: "07:04", texto: "x", semNomes: true });
  assertMatch(e.texto, /Feita às 07:04 .* sem nomes de clientes/);
  assertStringIncludes(contextoDiaria(null), "primeira análise");
});

const segunda = () => new Date("2026-12-07T07:05:00Z");

Deno.test("à segunda: resumo da semana (3 créditos), com as datas das duas semanas e as 5 decisões", async () => {
  const { d, linhas, envios, cobrancas, g } = deps({ agora: segunda });
  const j = await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json();
  assertEquals(j, { estado: "feita", email: "enviado", tipo: "semanal" });
  assertEquals(cobrancas, [3]);
  const tudo = JSON.stringify(g.chamadas[0].corpo);
  assertStringIncludes(tudo, "RESUMO DA SEMANA");
  assertStringIncludes(tudo, "de=2026-11-30, ate=2026-12-06, comparar_de=2026-11-23, comparar_ate=2026-11-29");
  assertStringIncludes(tudo, "As 5 decisões da semana");
  assertEquals((linhas.get("2026-12-07")!.numeros as { tipo: string }).tipo, "semanal");
  assertEquals(envios[0].subject, "Resumo da semana · Empresa X · 07/12/2026");
  assertStringIncludes(envios[0].html, "Resumo da semana · 07/12/2026");
  assertStringIncludes(envios[0].text, "resumo da semana");
});

Deno.test("à segunda, com o resumo semanal desligado: a análise do dia de sempre", async () => {
  const { d, envios, cobrancas } = deps({ agora: segunda, prefs: { email: true, semanal: false } });
  const j = await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json();
  assertEquals(j, { estado: "feita", email: "enviado" });
  assertEquals(cobrancas, [2]);
  assertEquals(envios[0].subject, "Análise do dia · Empresa X · 07/12/2026");
});

Deno.test("os alertas no momento entram na análise com as opções da pessoa, e nunca há email de alertas", async () => {
  const g = gemini([texto("ok")]);
  const base0 = deps().d.ler;
  const { d, envios } = deps({ g, ler: async (fn, o, u, args) => fn === "cg_an_memoria_ler" && args?.chave === "alertas" ? { cfg: { tipos: { atraso: false }, x: 40 } } : base0(fn, o, u, args) });
  await tratarDiaria(pedido({ org: ORG, user: USER }), d);
  const tudo = JSON.stringify(g.chamadas[0].corpo);
  assertStringIncludes(tudo, "ALERTAS NO MOMENTO");
  assertStringIncludes(tudo, "desvio de obra acima de 40 %");
  assertEquals(envios.length, 1); // só a análise
  assert(!/alerta/i.test(envios[0].subject));
});

Deno.test("os textos da função dizem «orçamentado», nunca «orçado»", () => {
  for (const f of ["diaria.ts", "email.ts", "modelo.ts", "painel.ts", "index.ts"]) {
    assert(!/orçad[oa]/.test(Deno.readTextFileSync(new URL("./" + f, import.meta.url))), f);
  }
});
