// controlo-gestao-ai — selo das chamadas de ferramenta (07/12).
//
// O servidor não guarda estado: é o browser que manda a conversa. Antes, qualquer pedido que terminasse num resultado de
// ferramenta era tratado como «continuação» e não cobrava créditos, mesmo que o browser inventasse o pedido do assistente.
// Agora cada id de chamada que o servidor devolve leva um selo HMAC (utilizador + empresa + volta + hora). Uma continuação só
// é gratuita se responder a chamadas seladas por este servidor, para este utilizador e empresa, há menos de 15 minutos e
// com menos de MAX_VOLTAS_GRATIS voltas. Senão conta como pergunta nova (cobra).
// 09/12: o selo cobre também a PERGUNTA (resumoPergunta: SHA-256 da última mensagem do utilizador e do «sistema» do painel).
// Antes, um id selado antigo servia para mandar uma pergunta nova (ou outro «sistema», que vem do browser) sem cobrar. O formato
// do id não muda: o resumo entra só no texto assinado e o servidor volta a calculá-lo a partir do pedido; se não bater, cobra.
//
// Formato: cg_<aleatório>[~assinatura]  →  cg_<aleatório>.<volta>.<ms>.<mac>[~assinatura]
// (a assinatura do Gemini fica no fim, depois do «~», como antes: assinaturaDoId continua a funcionar.)

const SEP_ASSINATURA = "~";
export const MAX_VOLTAS_GRATIS = 16;
export const VALIDADE_SELO_MS = 15 * 60_000;

export interface ContextoSelo {
  segredo: string;
  utilizador: string;
  org: string;
  /** resumoPergunta(...) deste pedido: a pergunta a que as chamadas respondem */
  pergunta: string;
}

const enc = new TextEncoder();

async function mac(segredo: string, texto: string): Promise<string> {
  const chave = await crypto.subtle.importKey("raw", enc.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", chave, enc.encode(texto)));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 22);
}

function partir(id: string): { base: string; resto: string } {
  const i = id.indexOf(SEP_ASSINATURA);
  return i < 0 ? { base: id, resto: "" } : { base: id.slice(0, i), resto: id.slice(i) };
}

const texto = (raiz: string, volta: number, ms: number, c: ContextoSelo) => `cg-selo|${raiz}.${volta}.${ms}|${c.utilizador}|${c.org}|${c.pergunta}`;

/**
 * SHA-256 (hex) da pergunta: a última mensagem do utilizador na conversa e o «sistema» do painel (null se não vierem).
 * O browser reenvia ambos iguais em todas as voltas da mesma pergunta (motorApp.ts), por isso o resumo não muda entre voltas.
 */
export async function resumoPergunta(ultimaDoUtilizador: string | undefined, sistema: string | undefined): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(JSON.stringify([ultimaDoUtilizador ?? null, sistema ?? null]))));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Sela o id de uma chamada devolvida pelo modelo (volta = nº desta resposta na pergunta, a 1.ª é 1). */
export async function selar(id: string, volta: number, c: ContextoSelo, agora = Date.now()): Promise<string> {
  const { base, resto } = partir(id);
  const raiz = base.split(".")[0];
  return `${raiz}.${volta}.${agora}.${await mac(c.segredo, texto(raiz, volta, agora, c))}${resto}`;
}

/** A volta do selo, ou null se não for válido (outro utilizador/empresa, alterado, sem selo, ou fora de prazo). */
export async function lerSelo(id: string, c: ContextoSelo, agora = Date.now()): Promise<{ volta: number } | null> {
  const partes = partir(id).base.split(".");
  if (partes.length !== 4) return null;
  const [raiz, v, t, m] = partes;
  const volta = Number(v), ms = Number(t);
  if (!Number.isInteger(volta) || volta < 1 || !Number.isFinite(ms)) return null;
  if (agora - ms > VALIDADE_SELO_MS || ms - agora > 60_000) return null;
  if ((await mac(c.segredo, texto(raiz, volta, ms, c))) !== m) return null;
  return { volta };
}
