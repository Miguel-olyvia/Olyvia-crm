// 11/12/2026 (Rúben: «quando clico num item do menu, o ecrã todo fica branco. O menu devia manter-se, para ter uma transição fluida»).
// As páginas carregam-se à parte (React.lazy). Aqui:
//   - lazyPagina: um lazy que se pode pré-carregar (precarregar()) e que diz quando o React está à espera do código de uma página
//     (usePaginaACarregar: a barra fina no topo do conteúdo, enquanto a página anterior fica à vista);
//   - registarPrecarga / precarregarRota: o código da página de um endereço, para o menu o pedir ao passar o rato ou o foco;
//   - precarregarEmIdle: as páginas mais usadas, quando o browser estiver sem nada que fazer.
import { lazy, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from "react";

type Modulo<T> = { default: T };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PaginaLazy<T extends ComponentType<any>> = LazyExoticComponent<T> & { precarregar: () => Promise<unknown> };

let aEspera = 0;
const ouvintes = new Set<() => void>();
function mudar(d: number): void {
  aEspera = Math.max(0, aEspera + d);
  for (const f of [...ouvintes]) f();
}
function subscrever(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

/** Se o React está à espera do código de alguma página (a pré-carga sozinha não conta). */
export function usePaginaACarregar(): boolean {
  return useSyncExternalStore(subscrever, () => aEspera > 0, () => false);
}

/** React.lazy que se pode pré-carregar. Um erro a carregar deixa tentar outra vez (não fica guardado). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPagina<T extends ComponentType<any>>(importar: () => Promise<Modulo<T>>): PaginaLazy<T> {
  let pedido: Promise<Modulo<T>> | null = null;
  let pronto = false;
  const precarregar = (): Promise<Modulo<T>> => {
    if (!pedido) {
      pedido = importar().then((m) => { pronto = true; return m; }, (e: unknown) => { pedido = null; throw e; });
    }
    return pedido;
  };
  const C = lazy(() => {
    const p = precarregar();
    if (pronto) return p;
    // o React está à espera: a barra aparece até o código chegar (ou falhar)
    mudar(1);
    return p.finally(() => mudar(-1));
  }) as PaginaLazy<T>;
  C.precarregar = precarregar;
  return C;
}

const precargas: { prefixo: string; f: () => Promise<unknown> }[] = [];

/** Liga endereços ao código da página (o prefixo mais comprido ganha: «/catalogo/produtos» antes de «/catalogo»). */
export function registarPrecarga(mapa: Record<string, { precarregar: () => Promise<unknown> }>): void {
  for (const [prefixo, c] of Object.entries(mapa)) precargas.push({ prefixo, f: c.precarregar });
  precargas.sort((a, b) => b.prefixo.length - a.prefixo.length);
}

/** Pede o código da página do endereço (sem esperar, sem erros: é só para ganhar tempo). */
export function precarregarRota(endereco: string | null | undefined): void {
  if (!endereco) return;
  const caminho = endereco.split(/[?#]/)[0];
  const p = precargas.find((x) => caminho === x.prefixo || caminho.startsWith(x.prefixo.endsWith("/") ? x.prefixo : `${x.prefixo}/`));
  if (p) void p.f().catch(() => undefined);
}

/** As páginas mais usadas, uma a uma, quando o browser estiver livre. */
export function precarregarEmIdle(enderecos: readonly string[]): () => void {
  let vivo = true;
  const ric = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const proxima = (i: number) => {
    if (!vivo || i >= enderecos.length) return;
    const correr = () => { if (!vivo) return; precarregarRota(enderecos[i]); proxima(i + 1); };
    if (ric) ric(correr, { timeout: 4000 }); else window.setTimeout(correr, 300);
  };
  proxima(0);
  return () => { vivo = false; };
}
