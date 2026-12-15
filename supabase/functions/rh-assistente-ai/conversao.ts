// rh-assistente-ai — validação do pedido, limpeza de dados pessoais e conversão para o formato nativo do Gemini.
//
// Cópia do controlo-gestao-ai/conversao.ts (15/12), para o Assistente do RH não mudar sozinho quando o Analista do CG muda.
// O contrato é o mesmo; o único acrescento é o campo opcional `flags` (ver o topo de handler.ts).
// Porque não se usa o callAiGateway (_shared/aiGateway.ts): o gateway fala a forma OpenAI e manda cada resposta de
// ferramenta num turno "user" separado, não aceita uma assinatura de reserva quando a conversa vem do browser sem
// thought_signature, e não exporta o saneador de esquemas. Aqui a conversa é toda do browser (stateless), por isso a
// conversão é feita à mão sobre a API nativa (a mesma do _shared/gemini.ts), com a mesma chave (getAiGatewayKey).
import { z } from "npm:zod";

export const LIMITES = {
  mensagens: 60,
  ferramentas: 28, // o mesmo teto do CG (o motor do browser é o mesmo)
  sistema: 24000,
  textoUtilizador: 4000,
  textoAssistente: 16000,
  resultado: 30000,
  idChamada: 24000, // o id leva a thought_signature do Gemini (ver idComAssinatura)
  descricaoFerramenta: 2000,
  esquemaFerramenta: 20000,
  corpoBytes: 1_500_000,
} as const;

const NOME_FERRAMENTA = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/;
const nome = z.string().regex(NOME_FERRAMENTA);

const chamada = z.object({
  id: z.string().min(1).max(LIMITES.idChamada),
  name: nome,
  args: z.unknown().optional(),
});

const mensagem = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), content: z.string().trim().min(1).max(LIMITES.textoUtilizador) }),
  z.object({
    role: z.literal("assistant"),
    content: z.string().max(LIMITES.textoAssistente).optional(),
    calls: z.array(chamada).max(LIMITES.ferramentas).optional(),
  }),
  z.object({
    role: z.literal("tool"),
    id: z.string().min(1).max(LIMITES.idChamada),
    name: nome,
    result: z.unknown().optional(),
  }),
]);

const ferramenta = z.object({
  name: nome,
  description: z.string().max(LIMITES.descricaoFerramenta),
  parameters: z.record(z.unknown()).refine((p) => JSON.stringify(p).length <= LIMITES.esquemaFerramenta, "esquema grande demais"),
});

/**
 * Extra do RH (opcional): o que o ecrã sabe das permissões de quem pergunta. Só ajusta o tom e evita que o assistente sugira
 * ecrãs que a pessoa não abre; a segurança real é a RLS das ferramentas no browser. Só booleanos (nada de texto livre).
 */
export const esquemaFlags = z.object({
  pode_custos: z.boolean().optional(),
  pode_ausencias: z.boolean().optional(),
  pode_assiduidade: z.boolean().optional(),
  pode_contratos: z.boolean().optional(),
  pode_processamento: z.boolean().optional(),
  pode_admissoes: z.boolean().optional(),
  pode_denuncias: z.boolean().optional(),
}).strict();
export type Flags = z.infer<typeof esquemaFlags>;

export const esquemaPedido = z.object({
  org: z.string().uuid(),
  tier: z.enum(["quick", "default", "analise"]).optional(),
  sistema: z.string().max(LIMITES.sistema).optional(),
  messages: z.array(mensagem).min(1).max(LIMITES.mensagens),
  tools: z.array(ferramenta).max(LIMITES.ferramentas),
  flags: esquemaFlags.optional(),
});

export type Pedido = z.infer<typeof esquemaPedido>;
export type Mensagem = z.infer<typeof mensagem>;

/** Valida o corpo e a coerência da conversa. Devolve a mensagem de erro (sem conteúdo do pedido) ou o pedido. */
export function validarPedido(corpo: unknown): { ok: true; pedido: Pedido } | { ok: false; erro: string } {
  const r = esquemaPedido.safeParse(corpo);
  if (!r.success) {
    const p = r.error.issues[0];
    return { ok: false, erro: `Pedido inválido (${p?.path.join(".") || "corpo"}: ${p?.message ?? "formato"}).` };
  }
  const pedido = r.data;
  const ultima = pedido.messages[pedido.messages.length - 1];
  if (ultima.role === "assistant") return { ok: false, erro: "Pedido inválido: a última mensagem não pode ser do assistente." };
  const nomes = new Set<string>();
  for (const t of pedido.tools) {
    if (nomes.has(t.name)) return { ok: false, erro: `Pedido inválido: ferramenta repetida (${t.name}).` };
    nomes.add(t.name);
  }
  // cada resultado responde a um pedido do assistente que ainda está por responder (o Gemini exige o par certo)
  const porResponder = new Map<string, string>();
  for (const m of pedido.messages) {
    if (m.role === "assistant") {
      porResponder.clear();
      for (const c of m.calls ?? []) porResponder.set(c.id, c.name);
    } else if (m.role === "tool") {
      if (porResponder.get(m.id) !== m.name) {
        return { ok: false, erro: "Pedido inválido: resultado de ferramenta sem pedido correspondente." };
      }
      porResponder.delete(m.id);
    } else {
      porResponder.clear();
    }
  }
  return { ok: true, pedido };
}

// ---------------------------------------------------------------------------------------------------------------------
// Limpeza de dados pessoais (defesa; os nomes podem ir ao Gemini por decisão do utilizador)
// Só em TEXTO: os números das ferramentas (valores JSON numéricos) nunca são tocados, para não estragar montantes.
// ---------------------------------------------------------------------------------------------------------------------

const RE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const RE_IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/g;
const RE_NIF_ROTULADO = /\b(NIF|NIPC|NISS|contribuinte|seg(?:\.|urança)\s*social)(\s*(?:n\.?º|nº|n\.)?\s*[:#]?\s*)(\d[\d ]{7,12}\d)/gi;
const RE_TELEFONE = /(?<![\d.,])(?:(?:\+|00)351[ -]?)?(?:9[1236]\d|2\d{2})[ -]?\d{3}[ -]?\d{3}(?![\d.,])/g;
const RE_NOVE_DIGITOS = /(?<![\d.,])\d{9}(?![\d.,])/g;

function ibanValido(s: string): boolean {
  const iban = s.replace(/ /g, "").toUpperCase();
  if (iban.length < 15 || iban.length > 34) return false;
  const rearr = iban.slice(4) + iban.slice(0, 4);
  let resto = 0;
  for (const ch of rearr) {
    const v = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) resto = (resto * 10 + Number(d)) % 97;
  }
  return resto === 1;
}

/** NIF português: primeiro dígito válido e dígito de controlo (módulo 11). */
export function nifValido(s: string): boolean {
  if (!/^\d{9}$/.test(s) || !"1235689".includes(s[0])) return false;
  let soma = 0;
  for (let i = 0; i < 8; i++) soma += Number(s[i]) * (9 - i);
  const resto = soma % 11;
  const controlo = resto < 2 ? 0 : 11 - resto;
  return controlo === Number(s[8]);
}

export function limparTexto(s: string): string {
  return s
    .replace(RE_EMAIL, "[email removido]")
    .replace(RE_IBAN, (m) => {
      // o padrão é guloso (pode apanhar palavras em maiúsculas a seguir): procura o maior prefixo que seja IBAN válido
      for (let fim = m.length; fim >= 15; fim--) {
        const p = m.slice(0, fim);
        if (/[A-Z0-9]$/.test(p) && ibanValido(p)) return `[IBAN removido]${m.slice(fim)}`;
      }
      return m;
    })
    .replace(RE_NIF_ROTULADO, (_m, rot, sep) => `${rot}${sep}[removido]`)
    .replace(RE_TELEFONE, "[telefone removido]")
    .replace(RE_NOVE_DIGITOS, (m) => (nifValido(m) ? "[NIF removido]" : m));
}

/** Limpa recursivamente as strings (valores e chaves) de um valor JSON; números, booleanos e null ficam iguais. */
export function limparValor(v: unknown, profundidade = 0): unknown {
  if (profundidade > 40) return null;
  if (typeof v === "string") return limparTexto(v);
  if (Array.isArray(v)) return v.map((x) => limparValor(x, profundidade + 1));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[limparTexto(k)] = limparValor(x, profundidade + 1);
    return out;
  }
  return v;
}

/** Resultado de ferramenta: limpo, serializado e cortado a 12000 caracteres. Sempre um objeto (o Gemini exige Struct). */
export function resultadoParaGemini(result: unknown): Record<string, unknown> {
  const limpo = limparValor(result === undefined ? null : result);
  let texto: string;
  try {
    texto = JSON.stringify(limpo) ?? "null";
  } catch {
    texto = String(limpo);
  }
  if (texto.length > LIMITES.resultado) {
    return { resultado: texto.slice(0, LIMITES.resultado), cortado: true };
  }
  if (limpo && typeof limpo === "object" && !Array.isArray(limpo)) return limpo as Record<string, unknown>;
  return { resultado: limpo };
}

// ---------------------------------------------------------------------------------------------------------------------
// thought_signature: o Gemini 3 exige-a de volta na chamada seguinte. O contrato com o browser só tem {id,name,args},
// por isso a assinatura viaja DENTRO do id ("rh_<aleatório>~<assinatura>") e o servidor continua sem estado.
// ---------------------------------------------------------------------------------------------------------------------

const SEP_ASSINATURA = "~";
/** Valor documentado pela Google para chamadas sem assinatura (conversa reconstruída / outro modelo). */
export const ASSINATURA_RESERVA = "skip_thought_signature_validator";

export function novoId(assinatura?: string): string {
  const base = `rh_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  return assinatura ? `${base}${SEP_ASSINATURA}${assinatura}` : base;
}

export function assinaturaDoId(id: string): string | undefined {
  const i = id.indexOf(SEP_ASSINATURA);
  if (i < 0) return undefined;
  const a = id.slice(i + 1);
  return a.length > 0 ? a : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// Pedido → Gemini
// ---------------------------------------------------------------------------------------------------------------------

export interface ParteGemini {
  text?: string;
  functionCall?: { name: string; args: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
  thoughtSignature?: string;
  thought?: boolean;
}
export interface ConteudoGemini {
  role: "user" | "model";
  parts: ParteGemini[];
}

function argsObjeto(a: unknown): Record<string, unknown> {
  return a && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, unknown>) : {};
}

/**
 * Converte as mensagens do browser em `contents` do Gemini.
 * - assistant com calls → turno "model" com functionCall (assinatura tirada do id; se nenhuma chamada do turno tiver
 *   assinatura, a primeira leva a de reserva). `assinaturasReais=false` troca todas pela de reserva (modelo de reserva).
 * - resultados seguidos → UM turno "user" com todas as functionResponse (o Gemini quer-nas juntas).
 */
export function mensagensParaGemini(mensagens: Mensagem[], opcoes: { assinaturasReais?: boolean } = {}): ConteudoGemini[] {
  const reais = opcoes.assinaturasReais !== false;
  const contents: ConteudoGemini[] = [];
  for (const m of mensagens) {
    if (m.role === "user") {
      contents.push({ role: "user", parts: [{ text: limparTexto(m.content) }] });
    } else if (m.role === "assistant") {
      const parts: ParteGemini[] = [];
      if (m.content && m.content.trim()) parts.push({ text: limparTexto(m.content) });
      const calls = m.calls ?? [];
      const algumaAssinada = reais && calls.some((c) => assinaturaDoId(c.id));
      calls.forEach((c, i) => {
        const real = reais ? assinaturaDoId(c.id) : undefined;
        const assinatura = real ?? (!algumaAssinada && i === 0 ? ASSINATURA_RESERVA : undefined);
        parts.push({
          functionCall: { name: c.name, args: limparValor(argsObjeto(c.args)) as Record<string, unknown> },
          ...(assinatura ? { thoughtSignature: assinatura } : {}),
        });
      });
      if (parts.length > 0) contents.push({ role: "model", parts });
    } else {
      const parte: ParteGemini = { functionResponse: { name: m.name, response: resultadoParaGemini(m.result) } };
      const anterior = contents[contents.length - 1];
      if (anterior && anterior.role === "user" && anterior.parts.every((p) => p.functionResponse)) anterior.parts.push(parte);
      else contents.push({ role: "user", parts: [parte] });
    }
  }
  return contents;
}

// Subconjunto OpenAPI que o Gemini aceita em `parameters` (o resto do JSON Schema é retirado).
const CHAVES_ESQUEMA = new Set([
  "type", "format", "description", "nullable", "enum", "properties", "required", "items", "minItems", "maxItems",
  "minimum", "maximum", "minLength", "maxLength", "pattern", "anyOf", "title", "propertyOrdering", "default",
  "minProperties", "maxProperties", "example",
]);

export function esquemaParaGemini(esquema: unknown, profundidade = 0): unknown {
  if (profundidade > 20 || !esquema || typeof esquema !== "object" || Array.isArray(esquema)) return esquema;
  const e = esquema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) {
    if (k === "const") {
      out.enum = [v];
      continue;
    }
    if (!CHAVES_ESQUEMA.has(k)) continue;
    out[k] = v;
  }
  if (Array.isArray(out.type)) {
    const tipos = out.type as unknown[];
    const outro = tipos.find((t) => t !== "null");
    if (typeof outro === "string") out.type = outro;
    else delete out.type;
    if (tipos.includes("null")) out.nullable = true;
  }
  if (Array.isArray(out.enum)) out.enum = (out.enum as unknown[]).map((x) => String(x));
  if (out.properties && typeof out.properties === "object") {
    out.properties = Object.fromEntries(
      Object.entries(out.properties as Record<string, unknown>).map(([k, v]) => [k, esquemaParaGemini(v, profundidade + 1)]),
    );
  }
  if (out.items) out.items = esquemaParaGemini(out.items, profundidade + 1);
  if (Array.isArray(out.anyOf)) out.anyOf = (out.anyOf as unknown[]).map((x) => esquemaParaGemini(x, profundidade + 1));
  return out;
}

export function ferramentasParaGemini(tools: Pedido["tools"]) {
  if (tools.length === 0) return undefined;
  return [{
    functionDeclarations: tools.map((t) => {
      const p = esquemaParaGemini(t.parameters) as Record<string, unknown>;
      // sem propriedades o Gemini recusa um objeto vazio: declara-se sem parâmetros
      const temProps = p && p.properties && Object.keys(p.properties as object).length > 0;
      return { name: t.name, description: t.description, ...(temProps ? { parameters: { ...p, type: "object" } } : {}) };
    }),
  }];
}

export function corpoGemini(pedido: Pedido, instrucaoSistema: string, opcoes: { assinaturasReais?: boolean } = {}) {
  const corpo: Record<string, unknown> = {
    contents: mensagensParaGemini(pedido.messages, opcoes),
    systemInstruction: { parts: [{ text: instrucaoSistema }] },
    // análise: respostas longas (resumo da semana, revisão de contratos de toda a equipa)
    generationConfig: { temperature: 0.2, maxOutputTokens: pedido.tier === "analise" ? 16384 : 8192 },
  };
  const tools = ferramentasParaGemini(pedido.tools);
  if (tools) {
    corpo.tools = tools;
    corpo.toolConfig = { functionCallingConfig: { mode: "AUTO" } };
  }
  return corpo;
}

// ---------------------------------------------------------------------------------------------------------------------
// Gemini → resposta
// ---------------------------------------------------------------------------------------------------------------------

export type RespostaAnalista =
  | { tipo: "texto"; text: string; truncated?: boolean }
  | { tipo: "ferramentas"; calls: { id: string; name: string; args: Record<string, unknown> }[]; text?: string };

export interface Uso {
  entrada?: number;
  saida?: number;
}

/** Interpreta a resposta do generateContent. `null` = sem resposta utilizável (conta como falha do modelo). */
// deno-lint-ignore no-explicit-any
export function respostaDoGemini(j: any): { resposta: RespostaAnalista; uso: Uso } | null {
  const uso: Uso = { entrada: j?.usageMetadata?.promptTokenCount, saida: j?.usageMetadata?.candidatesTokenCount };
  const cand = j?.candidates?.[0];
  if (!cand) {
    if (j?.promptFeedback?.blockReason) {
      return { resposta: { tipo: "texto", text: "Não posso responder a esse pedido." }, uso };
    }
    return null;
  }
  const partes: ParteGemini[] = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
  const textos: string[] = [];
  const calls: { id: string; name: string; args: Record<string, unknown> }[] = [];
  for (const p of partes) {
    if (p.thought) continue;
    if (typeof p.text === "string") textos.push(p.text);
    if (p.functionCall?.name) {
      calls.push({ id: novoId(p.thoughtSignature), name: p.functionCall.name, args: argsObjeto(p.functionCall.args) });
    }
  }
  const texto = textos.join("").trim();
  if (calls.length > 0) return { resposta: { tipo: "ferramentas", calls, ...(texto ? { text: texto } : {}) }, uso };
  const razao = String(cand.finishReason ?? "STOP");
  if (!texto) {
    if (razao === "SAFETY" || razao === "PROHIBITED_CONTENT" || razao === "BLOCKLIST" || razao === "SPII") {
      return { resposta: { tipo: "texto", text: "Não posso responder a esse pedido." }, uso };
    }
    return null;
  }
  return { resposta: { tipo: "texto", text: texto, ...(razao === "MAX_TOKENS" ? { truncated: true } : {}) }, uso };
}
