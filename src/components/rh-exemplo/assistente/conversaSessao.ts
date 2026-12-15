/**
 * Assistente do RH · a conversa guardada SÓ nesta sessão do browser (`sessionStorage`).
 *
 * Sem tabelas novas (plano RH «wow», ponto 7): fechar o separador apaga tudo; não há histórico entre sessões nesta versão.
 * A chave leva a organização e a conta, para uma conversa nunca aparecer noutra empresa nem a outra pessoa no mesmo browser.
 * Um conteúdo estragado ou de outra versão é ignorado (começa-se do zero).
 */
import type { CodigoErroRh } from "./motor";

export interface MensagemConversa {
  id: string;
  papel: "eu" | "ia";
  texto: string;
  /** O que o ecrã mostra no lugar da pergunta (ex.: «Resumo do dia» para a pergunta escondida do resumo). */
  rotulo?: string;
  /** As fontes lidas (chips «Leu: …»). */
  fontes?: string[];
  erro?: CodigoErroRh;
  truncado?: boolean;
}

export interface ConversaGuardada {
  v: 1;
  mensagens: MensagemConversa[];
  /** O resumo de abertura já foi pedido nesta sessão (não se volta a pedir sozinho). */
  resumoPedido: boolean;
}

export const MAX_MENSAGENS_GUARDADAS = 80;
const MAX_TEXTO = 20000;

/** O prefixo de todas as conversas guardadas (todas as versões, organizações e contas). */
export const PREFIXO_CONVERSAS = "olyvia:rh-assistente:";
export const chaveDaConversa = (org: string, utilizador: string | null): string => `${PREFIXO_CONVERSAS}v1:${org}:${utilizador ?? "anon"}`;

/** Apaga TODAS as conversas do assistente guardadas neste separador (ao sair da sessão). Devolve quantas apagou. */
export function apagarConversas(armazem: Storage | undefined = typeof window !== "undefined" ? window.sessionStorage : undefined): number {
  if (!armazem) return 0;
  try {
    const chaves: string[] = [];
    for (let i = 0; i < armazem.length; i += 1) {
      const k = armazem.key(i);
      if (k?.startsWith(PREFIXO_CONVERSAS)) chaves.push(k);
    }
    chaves.forEach((k) => armazem.removeItem(k));
    return chaves.length;
  } catch {
    return 0;
  }
}

const vazia = (): ConversaGuardada => ({ v: 1, mensagens: [], resumoPedido: false });

function armazem(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function lerConversa(chave: string): ConversaGuardada {
  const s = armazem();
  if (!s) return vazia();
  try {
    const bruto = s.getItem(chave);
    if (!bruto) return vazia();
    const c = JSON.parse(bruto) as Partial<ConversaGuardada>;
    if (c?.v !== 1 || !Array.isArray(c.mensagens)) return vazia();
    const mensagens = c.mensagens
      .filter((m): m is MensagemConversa => !!m && typeof m.id === "string" && (m.papel === "eu" || m.papel === "ia") && typeof m.texto === "string")
      .slice(-MAX_MENSAGENS_GUARDADAS);
    return { v: 1, mensagens, resumoPedido: c.resumoPedido === true };
  } catch {
    return vazia();
  }
}

export function gravarConversa(chave: string, c: ConversaGuardada): void {
  const s = armazem();
  if (!s) return;
  const limpa: ConversaGuardada = {
    v: 1,
    resumoPedido: c.resumoPedido,
    mensagens: c.mensagens.slice(-MAX_MENSAGENS_GUARDADAS).map((m) => ({ ...m, texto: m.texto.slice(0, MAX_TEXTO) })),
  };
  try {
    s.setItem(chave, JSON.stringify(limpa));
  } catch {
    // Sessão cheia ou bloqueada: a conversa continua no ecrã, só não sobrevive a recarregar.
  }
}
