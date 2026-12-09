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
  let seq = 0;
  const g = o.g ?? gemini([ferramenta("resumo_empresa"), texto("**Macro**\n- Tudo [estável](#/geral)\n\nFonte: Pulso · dados de 07/12/2026")]);
  const d: DepsDiaria = {
    segredoConfere: async (t) => t === "x".repeat(40),
    agora: () => new Date("2026-12-08T07:05:00Z"),
    lerAnalise: async (_o, _u, dia) => (linhas.get(dia) as never) ?? null,
    // como index.ts: nunca por cima de uma 'feita'; a marca distingue cada reserva
    reservar: async (_o, _u, dia, semNomes) => {
      if (linhas.get(dia)?.estado === "feita") return null;
      const marca = `${new Date().toISOString()}#${++seq}`;
      linhas.set(dia, { estado: "a_gerar", criado_em: marca, sem_nomes: semNomes });
      return marca;
    },
    anterior: async () => ({ dia: "2026-12-05", numeros: { cinco: [{ nome: "Carteira", valor: "1 000 €" }] } }),
    terminar: async (_o, _u, dia, campos) => void linhas.set(dia, { ...linhas.get(dia), ...campos }),
    concluir: async (_o, _u, dia, reserva, campos) => {
      const l = linhas.get(dia);
      if (!l || l.estado !== "a_gerar" || l.criado_em !== reserva) return false;
      linhas.set(dia, { ...l, ...campos });
      return true;
    },
    ler: async (fn, _o, _u, args) => {
      if (fn === "cg_an_memoria_ler") return args?.chave === "diaria" ? ("prefs" in o ? o.prefs : { email: true }) : null;
      if (fn === "cg_ler_base") return base();
      if (fn === "cg_ler_oficios") return [];
      if (fn === "cg_an_acoes_listar") return [];
      return {};
    },
    cobrar: async (_o, n) => { cobrancas.push(n); return { blocked: false }; },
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

Deno.test("modelo em baixo: falhou e não cobra (só se cobra com a análise gravada)", async () => {
  const { d, linhas, cobrancas } = deps({ chamarModelo: async () => ({ status: 503 }) });
  const j = await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json();
  assertEquals(j, { estado: "falhou", erro: "modelo_indisponivel" });
  assertEquals(linhas.get("2026-12-08")!.estado, "falhou");
  assertEquals(cobrancas, []);
});

// ---------------------------------------------------------------------------------------------------------------------
// 09/12 · A3: nunca duas cobranças para o mesmo dia e pessoa
// ---------------------------------------------------------------------------------------------------------------------
Deno.test("a função morre a meio do modelo: nada cobrado; a nova tentativa cobra uma vez; a antiga, se acordar, não grava nem cobra", async () => {
  // a 1.ª execução fica «morta» dentro do Analista (à espera do modelo), sem prender a fila do painel das outras
  let soltar!: () => void;
  const preso = new Promise<void>((ok) => (soltar = ok));
  let n = 0;
  const g = gemini([ferramenta("resumo_empresa"), texto("**Macro**\n- ok")]);
  const { d, linhas, cobrancas, envios } = deps({
    g,
    comPainel: ((dados: Parameters<typeof comPainel>[0], motor: Parameters<typeof comPainel>[1], semNomes: boolean, fn: Parameters<typeof comPainel>[3]) => {
      if (n++ > 0) return comPainel(dados, motor, semNomes, fn);
      return preso.then(async () => {
        const sample = motor.use("sample") as (i: { role: string; content: unknown }[], o: object) => Promise<unknown>;
        await sample([{ role: "user", content: "regras" }, { role: "user", content: "faz a análise do dia" }], {});
        return { numeros: null };
      });
    }) as DepsDiaria["comPainel"],
  });
  const antiga = tratarDiaria(pedido({ org: ORG, user: USER }), d);
  await new Promise((r) => setTimeout(r, 50));
  assertEquals(linhas.get("2026-12-08")!.estado, "a_gerar");
  assertEquals(cobrancas, []); // ainda não cobrou nada
  // passou meia hora: o cron das 8h volta a tentar
  linhas.get("2026-12-08")!.criado_em = new Date(Date.now() - 40 * 60_000).toISOString();
  const nova = await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json();
  assertEquals(nova, { estado: "feita", email: "enviado" });
  assertEquals(cobrancas, [2]);
  // a 1.ª acorda e o modelo responde-lhe com texto: a reserva já não é dela
  soltar();
  const j = await (await antiga).json();
  assertEquals(j.estado, "substituida");
  assertEquals(cobrancas, [2]);
  assertEquals(envios.length, 1);
  assertStringIncludes(String(linhas.get("2026-12-08")!.texto), "**Macro**");
  // e às 9h já está feita
  assertEquals((await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json()).estado, "ja_feita");
  assertEquals(cobrancas, [2]);
});

Deno.test("uma linha 'feita' nunca volta a ser reservada (mesmo que a leitura inicial não a visse)", async () => {
  const { d, linhas, cobrancas, g } = deps();
  linhas.set("2026-12-08", { estado: "feita", criado_em: "2026-12-08T07:00:00Z", texto: "a de hoje" });
  const j = await (await tratarDiaria(pedido({ org: ORG, user: USER }), { ...d, lerAnalise: async () => null })).json();
  assertEquals(j.estado, "ja_feita");
  assertEquals(cobrancas, []);
  assertEquals(g.chamadas.length, 0);
  assertEquals(linhas.get("2026-12-08")!.texto, "a de hoje");
});

Deno.test("tempo total do modelo esgotado: falha sem cobrar, antes do limite da Edge Function", async () => {
  // o modelo pede sempre mais uma ferramenta e demora 30 ms (respeita o cancelamento)
  const chamadas: number[] = [];
  const lento = (_m: string, _c: Record<string, unknown>, s: AbortSignal) =>
    new Promise<{ status: number; json?: unknown }>((ok, ko) => {
      chamadas.push(Date.now());
      const t = setTimeout(() => ok({ status: 200, json: ferramenta("resumo_empresa") }), 30);
      s.addEventListener("abort", () => { clearTimeout(t); ko(new Error("abortado")); }, { once: true });
    });
  const { d, linhas, cobrancas } = deps({ chamarModelo: lento, tempoModeloMs: 100 });
  const t0 = Date.now();
  const j = await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json();
  assertEquals(j, { estado: "falhou", erro: "modelo_indisponivel" });
  assert(Date.now() - t0 < 2000, "não respeitou o tempo total");
  assert(chamadas.length >= 1 && chamadas.length < 16, `chamadas: ${chamadas.length}`);
  assertEquals(linhas.get("2026-12-08")!.estado, "falhou");
  assertEquals(cobrancas, []);
});

Deno.test("sem créditos no fim: não fica a análise nem vai email; às 8h/9h não volta a gastar o modelo", async () => {
  const { d, linhas, cobrancas, envios, g } = deps({ cobrar: async () => ({ blocked: true }) });
  const j = await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json();
  assertEquals(j, { estado: "falhou", erro: "sem_creditos" });
  const l = linhas.get("2026-12-08")!;
  assertEquals(l.estado, "falhou");
  assertEquals(l.texto, null);
  assertEquals(envios.length, 0);
  const n = g.chamadas.length;
  assertEquals((await (await tratarDiaria(pedido({ org: ORG, user: USER }), d)).json()).estado, "sem_creditos");
  assertEquals(g.chamadas.length, n);
  assertEquals(cobrancas, []);
});

Deno.test("as instruções do painel passam pela limpeza de dados pessoais (como no controlo-gestao-ai)", async () => {
  const g = gemini([texto("ok")]);
  const { d } = deps({ g, anterior: async () => ({ dia: "2026-12-05", numeros: { contacto: "ana.silva@exemplo.pt", iban: "PT50000201231234567890154" } }) });
  await tratarDiaria(pedido({ org: ORG, user: USER }), d);
  const sistema = JSON.stringify(g.chamadas[0].corpo.systemInstruction);
  assertStringIncludes(sistema, "O que mudou desde 05/12"); // o contexto chegou ao modelo…
  assert(!sistema.includes("ana.silva@exemplo.pt"), "email foi ao modelo"); // …limpo
  assert(!sistema.includes("PT50000201231234567890154"), "IBAN foi ao modelo");
});

Deno.test("email: o nome da empresa não parte o assunto (sem quebras de linha)", () => {
  const e = conteudoEmail({ org: "Empresa X\r\nBcc: alguem@exemplo.pt\n", dia: "2026-12-08", hora: "07:04", texto: "x", semNomes: false });
  assert(!/[\r\n]/.test(e.assunto), e.assunto);
  assertEquals(e.assunto, "Análise do dia · Empresa X Bcc: alguem@exemplo.pt · 08/12/2026");
  assertEquals(conteudoEmail({ org: "\n\t", dia: "2026-12-08", hora: "07:04", texto: "x", semNomes: false }).assunto, "Análise do dia · a empresa · 08/12/2026");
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
