// Quando e como se carrega a cena 3D da entrada. O three vem num ficheiro à parte, pedido só depois de a página estar à vista:
// o formulário do login nunca espera por ele, e qualquer falha aqui deixa a página como está, com a imagem parada.
import type { Motor, OpcoesMotor } from "./motor/motor";

export type ModoCena = "sem" | "parada" | "leve" | "cheia";
const pergunta = (q: string) => typeof matchMedia === "function" && matchMedia(q).matches;
export const poucoMovimento = () => pergunta("(prefers-reduced-motion: reduce)");

/** `sem`: não há WebGL, ou a pessoa pediu para poupar dados; `parada`: uma imagem 3D sem movimento; `leve`: telemóvel ou máquina modesta. */
export function modoDaCena(): ModoCena {
  const n = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  if (n.connection?.saveData || (n.deviceMemory ?? 8) <= 1) return "sem";
  let rapido = false;
  try {
    const abrir = (exigente: boolean) => { const g = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: exigente }); g?.getExtension("WEBGL_lose_context")?.loseContext(); return !!g; };
    rapido = abrir(true); if (!rapido && !abrir(false)) return "sem";
  } catch { return "sem"; }
  if (!rapido || poucoMovimento()) return "parada";
  return pergunta("(pointer: coarse)") || window.innerWidth < 760 || (n.hardwareConcurrency ?? 8) <= 4 ? "leve" : "cheia";
}

/** Espera que o browser esteja livre (a página já pintada), no máximo `ms`. Devolve como cancelar. */
export function quandoLivre(f: () => void, ms = 1200): () => void {
  if (typeof window.requestIdleCallback === "function") { const i = window.requestIdleCallback(f, { timeout: ms }); return () => window.cancelIdleCallback(i); }
  const i = window.setTimeout(f, 250); return () => window.clearTimeout(i);
}

/** À parte, para os testes o trocarem. */
export const importacao = { motor: () => import("./motor/motor") };
export async function criarMotor(casa: HTMLElement, o: OpcoesMotor): Promise<Motor> { const { Motor: M } = await importacao.motor(); return new M(casa, o); }
