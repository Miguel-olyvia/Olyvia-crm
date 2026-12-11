// 11/12/2026 (desempenho; «cerca de 100 pedidos ao abrir é demais»): a base do testarh é pequena (Micro) e os pedidos fazem fila. Ao abrir a
// página dos negócios (Hoje, Operações, Negócios), os contadores do menu, as notificações, o chat e duas leituras do Catálogo que a página
// não mostra logo (microtarefas, rendimentos) iam ao mesmo tempo que os negócios e as obras e atrasavam-nos. Agora esperam que a página
// mostre os dados (libertarSecundarios) ou, no máximo, MAX_ESPERA_MS. Nas outras páginas não esperam nada.
import { useSyncExternalStore } from "react";

/** As páginas que leem muito ao abrir: os pedidos secundários esperam por elas. */
const PESADAS = /^\/(negocios|home)(\/|$)/;
/** Nunca se espera mais do que isto (uma página que falhou não deixa o menu sem contadores). */
export const MAX_ESPERA_MS = 8000;

let livre = false;
let relogio: ReturnType<typeof setTimeout> | null = null;
const quem = new Set<() => void>();

function soltar(): void {
  if (livre) return;
  livre = true;
  if (relogio) clearTimeout(relogio);
  relogio = null;
  for (const f of [...quem]) f();
}

function decidir(): void {
  if (livre || relogio) return;
  const caminho = typeof window === "undefined" ? "" : window.location.pathname;
  if (!PESADAS.test(caminho)) { livre = true; return; }
  relogio = setTimeout(soltar, MAX_ESPERA_MS);
}

/** A página pesada já mostrou os dados: os pedidos secundários podem ir. */
export function libertarSecundarios(): void {
  decidir();
  soltar();
}

/** Se os pedidos secundários já podem ir (na primeira chamada decide-se pela página em que se entrou). */
export function secundariosLivres(): boolean {
  decidir();
  return livre;
}

/** Espera até os pedidos secundários poderem ir. */
export function depoisDoPrincipal(): Promise<void> {
  if (secundariosLivres()) return Promise.resolve();
  return new Promise((ok) => {
    const f = () => { quem.delete(f); ok(); };
    quem.add(f);
  });
}

function subscrever(f: () => void): () => void {
  quem.add(f);
  return () => { quem.delete(f); };
}

/** Para os hooks: `enabled: ... && livres`. */
export function useSecundariosLivres(): boolean {
  return useSyncExternalStore(subscrever, secundariosLivres, () => true);
}

/** Para os testes. */
export function reporPrioridade(estado: boolean | null): void {
  if (relogio) clearTimeout(relogio);
  relogio = null;
  quem.clear();
  livre = estado ?? false;
  if (estado === null) livre = false;
}
