// controlo-gestao-diaria · o ciclo modelo ↔ ferramentas no servidor (o mesmo que motorApp.ts faz no browser).
// As ferramentas são as do painel montado sem ecrã (painel.ts); o pedido ao Gemini é o mesmo do controlo-gestao-ai
// (conversao.ts e prompt.ts), sem selos nem cobrança por volta: a análise do dia cobra uma vez (diaria.ts).
import { corpoGemini, LIMITES, limparTexto, respostaDoGemini, validarPedido, type Mensagem } from "../controlo-gestao-ai/conversao.ts";
import { instrucaoSistema } from "../controlo-gestao-ai/prompt.ts";

export const MAX_VOLTAS = 16;
/** 09/12: tempo máximo do ciclo todo (todas as voltas), abaixo do limite da Edge Function (150 s), para a função nunca morrer
 *  a meio por tempo. Esgotado: Error("tempo_esgotado") e a análise falha sem cobrar (diaria.ts só cobra com o texto gravado). */
export const TEMPO_TOTAL_MS = 120_000;
/** tempo máximo de cada chamada ao modelo (nunca passa do que resta do total) */
export const TEMPO_CHAMADA_MS = 90_000;
/** ferramentas que só fazem sentido com o CEO no ecrã (cartões, apresentações, preferências, navegação): fora no servidor */
export const FERRAMENTAS_SO_ECRA = new Set(["propor_acao", "propor_apresentacao", "lembrar", "navegar"]);

export type FerramentaPainel = { name: string; description: string; inputSchema?: unknown; execute: (i: unknown, c: object) => unknown };
export type ChamarModelo = (modelo: string, corpo: Record<string, unknown>, sinal: AbortSignal) => Promise<{ status: number; json?: unknown }>;
export type Modelos = { principal: string; reserva?: string };

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));

export function cortarResultado(r: unknown): unknown {
  let s: string;
  try {
    s = JSON.stringify(r === undefined ? null : r);
  } catch {
    s = String(r);
  }
  if (s.length <= LIMITES.resultado) return JSON.parse(s);
  const nota = " … [resultado cortado: pede menos de cada vez]";
  return s.slice(0, LIMITES.resultado - nota.length) + nota;
}

/**
 * O `sample` que a maquete chama (input = [regras, ...histórico, pergunta]). Devolve o texto final.
 * Erros do modelo saem como Error("modelo_indisponivel"); o painel trata-os como no ecrã.
 */
export function criarSampleServidor(o: {
  org: string; chamarModelo: ChamarModelo; modelos: Modelos; tempoMs?: number; tempoTotalMs?: number; agora?: () => number;
  aoTerminar?: (texto: string, truncado: boolean) => void;
}) {
  const agora = o.agora ?? Date.now;
  return async (input: { role: string; content: unknown }[], op: { tools?: FerramentaPainel[] } = {}) => {
    const limite = agora() + (o.tempoTotalMs ?? TEMPO_TOTAL_MS);
    const [regras, ...resto] = input;
    // as instruções do painel passam pela mesma limpeza de dados pessoais do controlo-gestao-ai (handler.ts)
    const sistema = instrucaoSistema(limparTexto(str(regras?.content).slice(0, LIMITES.sistema)));
    const ferramentas = (op.tools ?? []).filter((t) => !FERRAMENTAS_SO_ECRA.has(t.name)).slice(0, LIMITES.ferramentas);
    const tools = ferramentas.map((t) => ({ name: t.name, description: str(t.description).slice(0, LIMITES.descricaoFerramenta), parameters: t.inputSchema ?? { type: "object", properties: {} } }));
    const msgs: Mensagem[] = resto.map((m) =>
      (m.role === "assistant" ? { role: "assistant", content: str(m.content).slice(0, LIMITES.textoAssistente) } : { role: "user", content: str(m.content).slice(0, LIMITES.textoUtilizador) }) as Mensagem
    );
    const textos: string[] = [];
    for (let volta = 1; volta <= MAX_VOLTAS; volta++) {
      const v = validarPedido({ org: o.org, tier: "analise", messages: msgs, tools });
      if (!v.ok) throw new Error("pedido_invalido");
      if (limite - agora() <= 0) throw new Error("tempo_esgotado");
      const r = await gerar({ ...o, limite, agora }, (reais) => corpoGemini(v.pedido, sistema, { assinaturasReais: reais }));
      if (r.tipo === "texto") {
        o.aoTerminar?.(r.text, !!r.truncated);
        return { text: r.text, truncated: !!r.truncated };
      }
      if (r.text) textos.push(r.text);
      if (volta === MAX_VOLTAS) break;
      msgs.push({ role: "assistant", ...(r.text ? { content: r.text.slice(0, LIMITES.textoAssistente) } : {}), calls: r.calls } as Mensagem);
      for (const c of r.calls) {
        const t = ferramentas.find((f) => f.name === c.name);
        let result: unknown;
        if (!t) result = { ok: false, erro: `Ferramenta desconhecida: ${c.name}` };
        else {
          try {
            result = await t.execute(c.args ?? {}, {});
          } catch (e) {
            result = { erro: e instanceof Error ? e.message : "Erro na ferramenta." };
          }
        }
        msgs.push({ role: "tool", id: c.id, name: c.name, result: cortarResultado(result) } as Mensagem);
      }
    }
    const t = textos.join("\n\n");
    o.aoTerminar?.(t, true);
    return { text: t, truncated: true };
  };
}

async function gerar(
  o: { chamarModelo: ChamarModelo; modelos: Modelos; tempoMs?: number; limite: number; agora: () => number },
  corpo: (reais: boolean) => Record<string, unknown>,
) {
  const tentar = async (m: string, reais: boolean) => {
    // cada tentativa (principal e reserva) fica dentro do que resta do tempo total
    const ms = Math.min(o.tempoMs ?? TEMPO_CHAMADA_MS, o.limite - o.agora());
    if (ms <= 0) throw new Error("tempo_esgotado");
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    try {
      return await o.chamarModelo(m, corpo(reais), ctl.signal);
    } finally {
      clearTimeout(t);
    }
  };
  let r: { status: number; json?: unknown };
  try {
    r = await tentar(o.modelos.principal, true);
    if (r.status >= 400 && r.status < 500 && r.status !== 429 && o.modelos.reserva && o.modelos.reserva !== o.modelos.principal) r = await tentar(o.modelos.reserva, false);
  } catch {
    throw new Error("modelo_indisponivel");
  }
  if (r.status < 200 || r.status >= 300) throw new Error("modelo_indisponivel");
  const lida = respostaDoGemini(r.json);
  if (!lida) throw new Error("modelo_indisponivel");
  return lida.resposta;
}
