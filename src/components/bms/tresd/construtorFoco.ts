// BMLar Beta: as ajudas do foco do teclado no modo «Construir» (o ecrã é uma janela por cima de tudo: o Tab não pode sair dela,
// e o foco nunca fica perdido quando um painel fecha). Leve: sem React nem three.

const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** O que recebe o foco com o Tab dentro de `raiz`, pela ordem do ecrã (o que está escondido não conta). */
export function focaveis(raiz: HTMLElement): HTMLElement[] {
  return Array.from(raiz.querySelectorAll<HTMLElement>(FOCAVEIS)).filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
}

/**
 * Prende o Tab dentro de `raiz`: do último passa ao primeiro e, com Shift, do primeiro ao último. Chama-se no «keydown».
 * Fora do Tab não faz nada.
 */
export function prenderTab(ev: Pick<KeyboardEvent, "key" | "shiftKey" | "preventDefault">, raiz: HTMLElement): void {
  if (ev.key !== "Tab") return;
  const lista = focaveis(raiz);
  if (!lista.length) { ev.preventDefault(); raiz.focus(); return; }
  const primeiro = lista[0]!, ultimo = lista[lista.length - 1]!;
  const agora = document.activeElement;
  const dentro = agora instanceof HTMLElement && raiz.contains(agora) && agora !== raiz;
  if (ev.shiftKey) {
    if (!dentro || agora === primeiro) { ev.preventDefault(); ultimo.focus(); }
  } else if (!dentro || agora === ultimo) {
    ev.preventDefault();
    primeiro.focus();
  }
}

/** O foco ficou sem dono: o elemento que o tinha saiu do ecrã ou desligou-se (o navegador devolve-o à página). */
export function focoPerdido(): boolean {
  const agora = document.activeElement;
  return !agora || agora === document.body;
}

/** Dá o foco sem fazer rolar a página. */
export function focar(el: HTMLElement | null | undefined): void {
  el?.focus({ preventScroll: true });
}

/** Onde se guarda se os atalhos de uma só tecla (R, «?», 1 a 8) estão ligados. */
export const CHAVE_ATALHOS = "bmg-construir-atalhos";
/** Ligados por omissão: só «0» os desliga. */
export function lerAtalhos(): boolean {
  try { return window.localStorage.getItem(CHAVE_ATALHOS) !== "0"; } catch { return true; }
}
export function guardarAtalhos(ligados: boolean): void {
  try { window.localStorage.setItem(CHAVE_ATALHOS, ligados ? "1" : "0"); } catch { /* sem memória: fica só nesta sessão */ }
}
