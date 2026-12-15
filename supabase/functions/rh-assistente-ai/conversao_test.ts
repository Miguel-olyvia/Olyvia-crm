// Run: deno test --allow-env supabase/functions/rh-assistente-ai/
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  ASSINATURA_RESERVA,
  LIMITES,
  assinaturaDoId,
  corpoGemini,
  esquemaParaGemini,
  limparTexto,
  limparValor,
  mensagensParaGemini,
  nifValido,
  novoId,
  respostaDoGemini,
  resultadoParaGemini,
  validarPedido,
} from "./conversao.ts";

const ORG = "6143a685-1111-4222-8333-444455556666";

Deno.test("validarPedido: pedido mínimo válido; flags opcionais só com booleanos conhecidos", () => {
  const r = validarPedido({ org: ORG, messages: [{ role: "user", content: "Quem está fora hoje?" }], tools: [] });
  assert(r.ok);
  const m = [{ role: "user", content: "a" }];
  assert(validarPedido({ org: ORG, messages: m, tools: [], flags: { pode_custos: true, pode_denuncias: false } }).ok);
  assert(validarPedido({ org: ORG, messages: m, tools: [], flags: {} }).ok);
  assert(!validarPedido({ org: ORG, messages: m, tools: [], flags: { pode_custos: 1 } }).ok);
  assert(!validarPedido({ org: ORG, messages: m, tools: [], flags: { pode_tudo: true } }).ok);
  assert(!validarPedido({ org: ORG, messages: m, tools: [], flags: "admin" }).ok);
});

Deno.test("validarPedido: recusa org inválida, mensagens a mais, última do assistente e resultado órfão", () => {
  assert(!validarPedido({ org: "x", messages: [{ role: "user", content: "a" }], tools: [] }).ok);
  const muitas = Array.from({ length: LIMITES.mensagens + 1 }, () => ({ role: "user", content: "a" }));
  assert(!validarPedido({ org: ORG, messages: muitas, tools: [] }).ok);
  assert(!validarPedido({ org: ORG, messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }], tools: [] }).ok);
  assert(!validarPedido({
    org: ORG,
    messages: [{ role: "user", content: "a" }, { role: "tool", id: "x", name: "ler", result: {} }],
    tools: [],
  }).ok);
  const t = { name: "f", description: "d", parameters: {} };
  assert(!validarPedido({ org: ORG, messages: [{ role: "user", content: "a" }], tools: Array(LIMITES.ferramentas + 1).fill(0).map((_, i) => ({ ...t, name: `f${i}` })) }).ok);
  assert(!validarPedido({ org: ORG, messages: [{ role: "user", content: "x".repeat(4001) }], tools: [] }).ok);
});

Deno.test("limpeza: email, IBAN, NIF (com controlo), telefone; números JSON intactos", () => {
  const t = limparTexto("Fala com ana@exemplo.pt ou 912 345 678; IBAN PT50 0002 0123 1234 5678 9015 4; NIF 123456789.");
  assert(!t.includes("ana@exemplo.pt"));
  assert(!t.includes("912 345 678"));
  assert(!t.includes("PT50 0002"));
  assert(!t.includes("123456789"));
  assert(nifValido("123456789"));
  assertEquals(limparTexto("PT50 0002 0123 1234 5678 9015 4 NIF ABC"), "[IBAN removido] NIF ABC");
  assertEquals(limparTexto("Receita 123456780 €"), "Receita 123456780 €"); // 9 dígitos sem controlo válido nem prefixo de telefone
  assertEquals(limparValor({ total: 912345678, nota: "ok" }), { total: 912345678, nota: "ok" });
});

Deno.test("resultadoParaGemini: objeto passa, lista embrulhada, corte em LIMITES.resultado", () => {
  assertEquals(resultadoParaGemini({ a: 1 }), { a: 1 });
  assertEquals(resultadoParaGemini([1, 2]), { resultado: [1, 2] });
  const grande = resultadoParaGemini({ x: "a".repeat(LIMITES.resultado + 8000) });
  assertEquals(grande.cortado, true);
  assertEquals((grande.resultado as string).length, LIMITES.resultado);
});

Deno.test("assinatura viaja no id", () => {
  const id = novoId("ABC+/=");
  assert(id.startsWith("rh_"));
  assertEquals(assinaturaDoId(id), "ABC+/=");
  assertEquals(assinaturaDoId(novoId()), undefined);
});

Deno.test("mensagensParaGemini: papéis, functionCall com assinatura e respostas juntas num turno", () => {
  const idA = novoId("SIG1");
  const idB = novoId();
  const c = mensagensParaGemini([
    { role: "user", content: "Vendas do mês?" },
    { role: "assistant", content: "Vou ver.", calls: [{ id: idA, name: "vendas", args: { mes: "2026-11" } }, { id: idB, name: "custos", args: null }] },
    { role: "tool", id: idA, name: "vendas", result: { total: 1000 } },
    { role: "tool", id: idB, name: "custos", result: [1, 2] },
  ]);
  assertEquals(c.length, 3);
  assertEquals(c[0], { role: "user", parts: [{ text: "Vendas do mês?" }] });
  assertEquals(c[1].role, "model");
  assertEquals(c[1].parts[0], { text: "Vou ver." });
  assertEquals(c[1].parts[1], { functionCall: { name: "vendas", args: { mes: "2026-11" } }, thoughtSignature: "SIG1" });
  assertEquals(c[1].parts[2], { functionCall: { name: "custos", args: {} } });
  assertEquals(c[2].role, "user");
  assertEquals(c[2].parts.length, 2);
  assertEquals(c[2].parts[0], { functionResponse: { name: "vendas", response: { total: 1000 } } });
  assertEquals(c[2].parts[1], { functionResponse: { name: "custos", response: { resultado: [1, 2] } } });
});

Deno.test("mensagensParaGemini: sem assinatura usa a de reserva na 1.ª chamada; modo reserva troca todas", () => {
  const msgs = [
    { role: "user" as const, content: "a" },
    { role: "assistant" as const, calls: [{ id: "c1", name: "f", args: {} }, { id: "c2", name: "g", args: {} }] },
    { role: "tool" as const, id: "c1", name: "f", result: {} },
    { role: "tool" as const, id: "c2", name: "g", result: {} },
  ];
  const c = mensagensParaGemini(msgs);
  assertEquals(c[1].parts[0].thoughtSignature, ASSINATURA_RESERVA);
  assertEquals(c[1].parts[1].thoughtSignature, undefined);
  const r = mensagensParaGemini([msgs[0], { role: "assistant", calls: [{ id: novoId("REAL"), name: "f", args: {} }] }], { assinaturasReais: false });
  assertEquals(r[1].parts[0].thoughtSignature, ASSINATURA_RESERVA);
});

Deno.test("ferramentas: esquema JSON reduzido ao subconjunto do Gemini; prompt do servidor antes do painel", () => {
  const e = esquemaParaGemini({
    $schema: "x",
    type: "object",
    additionalProperties: false,
    properties: { mes: { type: ["string", "null"], description: "AAAA-MM" }, tipo: { const: "vendas" } },
    required: ["mes"],
  });
  assertEquals(e, {
    type: "object",
    properties: { mes: { type: "string", nullable: true, description: "AAAA-MM" }, tipo: { enum: ["vendas"] } },
    required: ["mes"],
  });
  const v = validarPedido({
    org: ORG,
    sistema: "Regras do painel",
    messages: [{ role: "user", content: "Olá" }],
    tools: [
      { name: "vendas", description: "Vendas", parameters: { type: "object", properties: { mes: { type: "string" } } } },
      { name: "resumo", description: "Resumo", parameters: { type: "object", properties: {} } },
    ],
  });
  assert(v.ok);
  // deno-lint-ignore no-explicit-any
  const corpo = corpoGemini(v.pedido, "SERVIDOR\nPAINEL") as any;
  assertEquals(corpo.generationConfig.temperature, 0.2);
  assertEquals(corpo.toolConfig, { functionCallingConfig: { mode: "AUTO" } });
  assertEquals(corpo.tools[0].functionDeclarations[0], {
    name: "vendas",
    description: "Vendas",
    parameters: { type: "object", properties: { mes: { type: "string" } } },
  });
  assertEquals(corpo.tools[0].functionDeclarations[1], { name: "resumo", description: "Resumo" });
  assertEquals(corpo.systemInstruction.parts[0].text, "SERVIDOR\nPAINEL");
});

Deno.test("respostaDoGemini: texto, cortado, chamadas e vazio", () => {
  const t = respostaDoGemini({ candidates: [{ content: { parts: [{ text: "Olá" }] }, finishReason: "STOP" }] });
  assertEquals(t?.resposta, { tipo: "texto", text: "Olá" });
  const c = respostaDoGemini({ candidates: [{ content: { parts: [{ text: "x", thought: true }, { text: "Corta" }] }, finishReason: "MAX_TOKENS" }] });
  assertEquals(c?.resposta, { tipo: "texto", text: "Corta", truncated: true });
  const f = respostaDoGemini({
    candidates: [{ content: { parts: [{ functionCall: { name: "vendas", args: { mes: "2026-11" } }, thoughtSignature: "S" }] } }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3 },
  });
  assert(f && f.resposta.tipo === "ferramentas");
  if (f.resposta.tipo === "ferramentas") {
    assertEquals(f.resposta.calls[0].name, "vendas");
    assertEquals(f.resposta.calls[0].args, { mes: "2026-11" });
    assertEquals(assinaturaDoId(f.resposta.calls[0].id), "S");
  }
  assertEquals(f?.uso, { entrada: 10, saida: 3 });
  assertEquals(respostaDoGemini({ candidates: [{ content: { parts: [] }, finishReason: "STOP" }] }), null);
});
