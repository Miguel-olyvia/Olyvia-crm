// Run: deno test supabase/functions/controlo-gestao-ai/
// Testa handler.ts com dependências falsas (sem rede, sem Supabase, sem Gemini).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CUSTO_CREDITOS, type Dependencias, tratarPedido } from "./handler.ts";
import { assinaturaDoId, novoId } from "./conversao.ts";
import { PROMPT_SERVIDOR } from "./prompt.ts";

const ORG = "6143a685-1111-4222-8333-444455556666";

interface Opcoes {
  utilizadorValido?: boolean;
  erroCgVersao?: { code: string; message: string } | null;
  respostas?: Array<{ status: number; json?: unknown }>;
  creditosBloqueados?: boolean;
  limitado?: boolean;
}

function montar(o: Opcoes = {}) {
  const registo = {
    cobrancas: 0,
    reembolsos: 0,
    modelos: [] as string[],
    corpos: [] as Record<string, unknown>[],
    rpc: [] as Array<{ nome: string; args: unknown; auth: string }>,
    metricas: [] as Record<string, unknown>[],
  };
  const respostas = [...(o.respostas ?? [{ status: 200, json: { candidates: [{ content: { parts: [{ text: "Ok" }] }, finishReason: "STOP" }] } }])];
  const admin = {
    auth: {
      getUser: (_t: string) =>
        Promise.resolve(o.utilizadorValido === false ? { data: { user: null }, error: { message: "bad" } } : { data: { user: { id: "auth-1" } }, error: null }),
    },
    from: (_t: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { id: "user-1" }, error: null }) }) }),
    }),
  };
  const deps: Dependencias = {
    admin,
    clienteUtilizador: (auth) => ({
      rpc: (nome: string, args: unknown) => {
        registo.rpc.push({ nome, args, auth });
        return Promise.resolve({ data: o.erroCgVersao ? null : "abc", error: o.erroCgVersao ?? null });
      },
    }),
    limitar: () => Promise.resolve({ allowed: !o.limitado, retryAfterSeconds: o.limitado ? 30 : 0 }),
    cobrar: () => {
      registo.cobrancas++;
      return Promise.resolve({ blocked: !!o.creditosBloqueados });
    },
    reembolsar: () => {
      registo.reembolsos++;
      return Promise.resolve();
    },
    chamarModelo: (modelo, corpo) => {
      registo.modelos.push(modelo);
      registo.corpos.push(corpo);
      return Promise.resolve(respostas.shift() ?? { status: 500 });
    },
    modelos: { principal: "gemini-3.8-flash", reserva: "gemini-3.5-flash", rapido: "gemini-3.5-flash-lite" },
    cors: { "Access-Control-Allow-Origin": "https://www.olyvia-ai.com" },
    registar: (m) => registo.metricas.push(m),
  };
  return { deps, registo };
}

function pedido(corpo: unknown, auth: string | null = "Bearer jwt-do-utilizador") {
  const h = new Headers({ "Content-Type": "application/json" });
  if (auth) h.set("Authorization", auth);
  return new Request("http://localhost/functions/v1/controlo-gestao-ai", { method: "POST", headers: h, body: JSON.stringify(corpo) });
}

const BASE = { org: ORG, messages: [{ role: "user", content: "Como está a margem este mês?" }], tools: [] };

Deno.test("sem JWT → 401 sem_sessao", async () => {
  const { deps } = montar();
  const r = await tratarPedido(pedido(BASE, null), deps);
  assertEquals(r.status, 401);
  assertEquals((await r.json()).codigo, "sem_sessao");
});

Deno.test("JWT inválido → 401 sem_sessao", async () => {
  const { deps } = montar({ utilizadorValido: false });
  const r = await tratarPedido(pedido(BASE), deps);
  assertEquals(r.status, 401);
  assertEquals((await r.json()).codigo, "sem_sessao");
});

Deno.test("cg_versao 42501 → 403 sem_permissao, chamada com o JWT do utilizador, sem cobrar nem chamar o modelo", async () => {
  const { deps, registo } = montar({ erroCgVersao: { code: "42501", message: "sem acesso" } });
  const r = await tratarPedido(pedido(BASE), deps);
  assertEquals(r.status, 403);
  assertEquals((await r.json()).codigo, "sem_permissao");
  assertEquals(registo.rpc, [{ nome: "cg_versao", args: { p_org: ORG }, auth: "Bearer jwt-do-utilizador" }]);
  assertEquals(registo.cobrancas, 0);
  assertEquals(registo.modelos.length, 0);
});

Deno.test("pedido inválido → 400 pedido_invalido", async () => {
  const { deps } = montar();
  for (const corpo of [{ ...BASE, org: "nao-uuid" }, { ...BASE, messages: [] }, { org: ORG, messages: [{ role: "sistema", content: "x" }], tools: [] }]) {
    const r = await tratarPedido(pedido(corpo), deps);
    assertEquals(r.status, 400);
    assertEquals((await r.json()).codigo, "pedido_invalido");
  }
  const bruto = new Request("http://localhost/x", { method: "POST", headers: { Authorization: "Bearer j" }, body: "{nao json" });
  assertEquals((await tratarPedido(bruto, deps)).status, 400);
});

Deno.test("texto: 200, cobra 2 créditos, prompt do servidor antes do painel, temperatura 0,2", async () => {
  const { deps, registo } = montar();
  const r = await tratarPedido(pedido({ ...BASE, sistema: "REGRAS DO PAINEL" }), deps);
  assertEquals(r.status, 200);
  assertEquals(await r.json(), { tipo: "texto", text: "Ok" });
  assertEquals(registo.cobrancas, 1);
  assertEquals(CUSTO_CREDITOS, 2);
  assertEquals(registo.modelos, ["gemini-3.8-flash"]);
  // deno-lint-ignore no-explicit-any
  const sis = (registo.corpos[0] as any).systemInstruction.parts[0].text as string;
  assert(sis.startsWith(PROMPT_SERVIDOR));
  assert(sis.indexOf("REGRAS DO PAINEL") > sis.indexOf(PROMPT_SERVIDOR));
  // deno-lint-ignore no-explicit-any
  assertEquals((registo.corpos[0] as any).generationConfig.temperature, 0.2);
  // métricas sem conteúdo
  assert(!JSON.stringify(registo.metricas).includes("margem"));
});

Deno.test("function calls → tipo ferramentas com ids (assinatura no id); continuação não cobra", async () => {
  const { deps, registo } = montar({
    respostas: [{
      status: 200,
      json: { candidates: [{ content: { parts: [{ functionCall: { name: "margem_mes", args: { mes: "2026-11" } }, thoughtSignature: "SIG" }] } }] },
    }],
  });
  const tools = [{ name: "margem_mes", description: "Margem do mês", parameters: { type: "object", properties: { mes: { type: "string" } } } }];
  const r = await tratarPedido(pedido({ ...BASE, tools }), deps);
  assertEquals(r.status, 200);
  const j = await r.json();
  assertEquals(j.tipo, "ferramentas");
  assertEquals(j.calls.length, 1);
  assertEquals(j.calls[0].name, "margem_mes");
  assertEquals(j.calls[0].args, { mes: "2026-11" });
  assert(typeof j.calls[0].id === "string" && j.calls[0].id.length > 0);
  assertEquals(assinaturaDoId(j.calls[0].id), "SIG");
  assertEquals(registo.cobrancas, 1);

  // continuação com o resultado: não cobra e devolve a assinatura ao Gemini
  const { deps: d2, registo: r2 } = montar();
  const cont = {
    ...BASE,
    tools,
    messages: [...BASE.messages, { role: "assistant", calls: j.calls }, { role: "tool", id: j.calls[0].id, name: "margem_mes", result: { margem: 0.31 } }],
  };
  const r2r = await tratarPedido(pedido(cont), d2);
  assertEquals(r2r.status, 200);
  assertEquals(r2.cobrancas, 0);
  // deno-lint-ignore no-explicit-any
  const contents = (r2.corpos[0] as any).contents;
  assertEquals(contents[1].parts[0].thoughtSignature, "SIG");
  assertEquals(contents[2].parts[0].functionResponse, { name: "margem_mes", response: { margem: 0.31 } });
});

Deno.test("4xx do principal → reserva; falha total → 503 e reembolso", async () => {
  const ok = { status: 200, json: { candidates: [{ content: { parts: [{ text: "Reserva" }] } }] } };
  const a = montar({ respostas: [{ status: 400 }, ok] });
  const ra = await tratarPedido(pedido(BASE), a.deps);
  assertEquals(ra.status, 200);
  assertEquals(a.registo.modelos, ["gemini-3.8-flash", "gemini-3.5-flash"]);

  const b = montar({ respostas: [{ status: 429 }] });
  const rb = await tratarPedido(pedido(BASE), b.deps);
  assertEquals(rb.status, 503);
  assertEquals((await rb.json()).codigo, "modelo_indisponivel");
  assertEquals(b.registo.modelos, ["gemini-3.8-flash"]); // 429 não vai à reserva
  assertEquals(b.registo.reembolsos, 1);
});

Deno.test("sem créditos → 402; limite → 429; tier quick usa o modelo rápido", async () => {
  const s = montar({ creditosBloqueados: true });
  const rs = await tratarPedido(pedido(BASE), s.deps);
  assertEquals(rs.status, 402);
  assertEquals((await rs.json()).codigo, "sem_creditos");
  assertEquals(s.registo.modelos.length, 0);

  const l = montar({ limitado: true });
  const rl = await tratarPedido(pedido(BASE), l.deps);
  assertEquals(rl.status, 429);
  assertEquals((await rl.json()).codigo, "limite");

  const q = montar();
  await tratarPedido(pedido({ ...BASE, tier: "quick" }), q.deps);
  assertEquals(q.registo.modelos, ["gemini-3.5-flash-lite"]);
});

Deno.test("tier analise: o mesmo modelo principal, com 16384 tokens", async () => {
  const a = montar();
  const ra = await tratarPedido(pedido({ ...BASE, tier: "analise" }), a.deps);
  assertEquals(ra.status, 200);
  assertEquals(a.registo.modelos, ["gemini-3.8-flash"]);
  assertEquals((a.registo.corpos[0].generationConfig as { maxOutputTokens: number }).maxOutputTokens, 16384);
  const c = montar();
  await tratarPedido(pedido(BASE), c.deps);
  assertEquals((c.registo.corpos[0].generationConfig as { maxOutputTokens: number }).maxOutputTokens, 8192);
});

Deno.test("acesso: base ocupada (57014) duas vezes → 503 ocupado, sem cobrar nem chamar o modelo", async () => {
  const o = montar({ erroCgVersao: { code: "57014", message: "canceling statement due to statement timeout" } });
  o.deps.esperaAcessoMs = 0;
  const r = await tratarPedido(pedido(BASE), o.deps);
  assertEquals(r.status, 503);
  assertEquals((await r.json()).codigo, "ocupado");
  assertEquals(o.registo.rpc.length, 2);
  assertEquals(o.registo.modelos.length, 0);
  assertEquals(o.registo.cobrancas, 0);
});

Deno.test("acesso: falha uma vez e passa à 2.ª → 200", async () => {
  const o = montar();
  o.deps.esperaAcessoMs = 0;
  let n = 0;
  o.deps.clienteUtilizador = (auth) => ({
    rpc: (nome: string, args: unknown) => {
      o.registo.rpc.push({ nome, args, auth });
      return Promise.resolve(n++ === 0 ? { data: null, error: { code: "57014" } } : { data: "abc", error: null });
    },
  });
  const r = await tratarPedido(pedido(BASE), o.deps);
  assertEquals(r.status, 200);
  assertEquals(o.registo.rpc.length, 2);
});

Deno.test("dados pessoais saem limpos para o modelo", async () => {
  const { deps, registo } = montar();
  const id = novoId();
  await tratarPedido(pedido({
    org: ORG,
    tools: [{ name: "f", description: "d", parameters: {} }],
    messages: [
      { role: "user", content: "Contacto ana@exemplo.pt" },
      { role: "assistant", calls: [{ id, name: "f", args: {} }] },
      { role: "tool", id, name: "f", result: { cliente: "Rui", tel: "912345678", total: 912345678 } },
    ],
  }), deps);
  const enviado = JSON.stringify(registo.corpos[0]);
  assert(!enviado.includes("ana@exemplo.pt"));
  assert(!enviado.includes("\"912345678\""));
  assert(enviado.includes("\"total\":912345678"));
  assert(enviado.includes("Rui"));
});
