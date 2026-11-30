// 30/11: a cache das miniaturas 3D (puro, sem three). Uma promessa por chave (o desenho: GLB, cor, textura, medida): a mesma chave pedida duas vezes, mesmo ao mesmo tempo, renderiza uma só
// vez. No máximo MAX_MINIATURAS imagens em memória (~10 KB cada, ~2 MB), por ordem de uso (LRU). Uma falha (null) fica guardada VALIDADE_FALHA_MS e depois volta a tentar-se.
// Quem pede pode largar o pedido (a linha saiu do ecrã): se ninguém o espera quando a fila lhe chega, o renderizador salta-o (`aindaPrecisa`) e o resultado, que não é uma falha, não fica guardado.
import type { PedidoMiniatura } from "./pedidoMiniatura";

export const MAX_MINIATURAS = 200;
/** Quanto tempo uma miniatura que falhou não se repete (ms). */
export const VALIDADE_FALHA_MS = 60_000;

/** `aindaPrecisa`: false quando todos os que pediram esta imagem já a largaram (o renderizador pode saltar o pedido). */
export type Renderizar = (p: PedidoMiniatura, aindaPrecisa?: () => boolean) => Promise<string | null>;
interface Entrada { promessa: Promise<string | null>; falhouEm?: number; esperam: number }
const entradas = new Map<string, Entrada>();

/** O pedido de uma miniatura: a promessa (a imagem, ou null) e `largar`, que diz que quem pediu já não a espera (a linha saiu do ecrã). Nunca lança. */
export function pedirMiniatura(pedido: PedidoMiniatura, renderizar: Renderizar): { promessa: Promise<string | null>; largar: () => void } {
  const tida = entradas.get(pedido.chave);
  let entrada: Entrada;
  if (tida && !(tida.falhouEm !== undefined && Date.now() - tida.falhouEm >= VALIDADE_FALHA_MS)) {
    entradas.delete(pedido.chave); entradas.set(pedido.chave, tida); // passa a ser a mais recente
    entrada = tida;
  } else {
    const nova: Entrada = { promessa: Promise.resolve(null), esperam: 0 };
    nova.promessa = Promise.resolve().then(() => renderizar(pedido, () => nova.esperam > 0)).catch(() => null).then((v) => {
      // saltado porque ninguém o esperava: não é uma falha, e não se guarda (a linha, ao voltar, pede-o outra vez)
      if (v === null && nova.esperam <= 0) { if (entradas.get(pedido.chave) === nova) entradas.delete(pedido.chave); return v; }
      if (v === null) nova.falhouEm = Date.now();
      return v;
    });
    entradas.delete(pedido.chave);
    entradas.set(pedido.chave, nova);
    while (entradas.size > MAX_MINIATURAS) { const velha = entradas.keys().next().value; if (velha === undefined) break; entradas.delete(velha); }
    entrada = nova;
  }
  entrada.esperam += 1;
  let largado = false;
  return { promessa: entrada.promessa, largar: () => { if (largado) return; largado = true; entrada.esperam = Math.max(0, entrada.esperam - 1); } };
}

/** A miniatura (data: URL) do pedido, de memória se a há; null se não se conseguiu desenhar. Nunca lança. Quem a pede nunca larga (o pedido corre sempre). */
export function obterMiniatura(pedido: PedidoMiniatura, renderizar: Renderizar): Promise<string | null> {
  return pedirMiniatura(pedido, renderizar).promessa;
}

/** Para os testes: esquece tudo. */
export function limparMiniaturas(): void { entradas.clear(); }
