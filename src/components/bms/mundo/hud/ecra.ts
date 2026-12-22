// BMG Services, o Mundo: pequenas ajudas do ecrã (o tamanho, o foco do teclado, o que este aparelho lembra).
import { useSyncExternalStore } from "react";

export type Ecra = "telemovel" | "tablet" | "largo";
const ler = (): Ecra => (window.innerWidth < 700 ? "telemovel" : window.innerWidth < 1080 ? "tablet" : "largo");
const ouvir = (f: () => void) => { window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); };
export const useEcra = (): Ecra => useSyncExternalStore(ouvir, ler, () => "largo");
export const poucoMovimento = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const comDedo = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** O Tab dá a volta dentro de `raiz` (o Mundo em ecrã inteiro é uma janela por cima de tudo). */
export function prenderTab(ev: KeyboardEvent, raiz: HTMLElement) {
  const l = Array.from(raiz.querySelectorAll<HTMLElement>(FOCAVEIS)).filter((e) => e.tabIndex >= 0 && e.getClientRects().length > 0), a = document.activeElement;
  if (!l.length) { ev.preventDefault(); raiz.focus(); return; }
  const fora = !(a instanceof HTMLElement) || !raiz.contains(a) || a === raiz;
  if (ev.shiftKey ? fora || a === l[0] : fora || a === l[l.length - 1]) { ev.preventDefault(); (ev.shiftKey ? l[l.length - 1]! : l[0]!).focus(); }
}
export const lembrar = {
  ler: (k: string): string | null => { try { return localStorage.getItem(`bmg-mundo-${k}`); } catch { return null; } },
  guardar: (k: string, v: string) => { try { localStorage.setItem(`bmg-mundo-${k}`, v); } catch { /* sem memória neste aparelho */ } },
};
