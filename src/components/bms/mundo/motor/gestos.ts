// BMG Services, o Mundo: o rato, o dedo e a roda. Um dedo (ou o botão esquerdo) roda a câmara, a não ser que quem usa queira esse
// arrasto (arrastar um móvel, desenhar uma sala); dois dedos (ou o botão direito) deslizam, aproximam e rodam. Largar depressa sem
// mexer é um toque.
import type { Motor } from "./motor";

export interface AoGesto {
  toque: (x: number, y: number, tipo: string) => void;
  /** O botão direito sem mexer. */
  outro?: (x: number, y: number) => void;
  /** Se a roda do rato aproxima (senão, a página rola). */
  roda?: () => boolean;
  pairar?: (x: number, y: number) => void;
  sair?: () => void;
  /** Devolve true para ficar com o arrasto. */
  pegar?: (x: number, y: number, tipo: string) => boolean;
  arrastar?: (x: number, y: number) => void;
  largar?: (x: number, y: number, cancelado: boolean) => void;
}

export function ligarGestos(m: Motor, ouvir: () => AoGesto): () => void {
  const el = m.elemento, dedos = new Map<number, { x: number; y: number }>();
  let ini = { x: 0, y: 0, t: 0 }, modo: "nada" | "espera" | "rodar" | "deslizar" | "meu" | "dois" = "nada", par = { d: 0, a: 0, x: 0, y: 0 };
  const medirPar = () => { const [a, b] = [...dedos.values()] as [{ x: number; y: number }, { x: number; y: number }]; return { d: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  const baixo = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button === 1) e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* um ponteiro que já saiu */ }
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dedos.size === 2) { if (modo === "meu") ouvir().largar?.(e.clientX, e.clientY, true); modo = "dois"; par = medirPar(); return; }
    if (dedos.size > 2) return;
    ini = { x: e.clientX, y: e.clientY, t: performance.now() };
    modo = e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey) ? "deslizar" : "espera";
  };
  const mexe = (e: PointerEvent) => {
    const d = dedos.get(e.pointerId);
    if (!d) { if (e.pointerType === "mouse") ouvir().pairar?.(e.clientX, e.clientY); return; }
    const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
    if (modo === "dois" && dedos.size >= 2) {
      const p = medirPar(); let g = p.a - par.a; if (g > Math.PI) g -= 2 * Math.PI; if (g < -Math.PI) g += 2 * Math.PI;
      m.camara.deslizar(p.x - par.x, p.y - par.y); if (par.d > 10) m.camara.aproximar(par.d / Math.max(10, p.d)); m.camara.q.az += g; par = p; m.pedir(); return;
    }
    if (modo === "espera") {
      if (Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < (e.pointerType === "mouse" ? 4 : 9)) return;
      modo = ouvir().pegar?.(ini.x, ini.y, e.pointerType) ? "meu" : "rodar";
    }
    if (modo === "meu") ouvir().arrastar?.(e.clientX, e.clientY);
    else if (modo === "rodar") { m.camara.rodar(dx, dy); m.pedir(); } else if (modo === "deslizar") { m.camara.deslizar(dx, dy); m.pedir(); }
  };
  const cima = (e: PointerEvent) => {
    if (!dedos.delete(e.pointerId)) return;
    if (modo === "dois") { if (!dedos.size) modo = "nada"; return; }
    if (modo === "meu") ouvir().largar?.(e.clientX, e.clientY, e.type === "pointercancel");
    else if (modo === "espera" && e.type === "pointerup" && performance.now() - ini.t < 700) ouvir().toque(e.clientX, e.clientY, e.pointerType);
    else if (modo === "deslizar" && e.button === 2 && e.type === "pointerup" && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 5) ouvir().outro?.(e.clientX, e.clientY);
    modo = "nada";
  };
  const roda = (e: WheelEvent) => { if (ouvir().roda?.() === false) return; e.preventDefault(); const k = e.deltaMode === 1 ? 24 : 1; m.camara.aproximar(Math.exp(Math.max(-160, Math.min(160, e.deltaY * k)) * (e.ctrlKey ? 0.006 : 0.0013)), e.deltaY < 0 ? noPlano(m, e) : null); m.pedir(); };
  const menu = (e: Event) => e.preventDefault(), sai = () => ouvir().sair?.();
  el.addEventListener("pointerdown", baixo); el.addEventListener("pointermove", mexe); el.addEventListener("pointerup", cima); el.addEventListener("pointercancel", cima);
  el.addEventListener("wheel", roda, { passive: false }); el.addEventListener("contextmenu", menu); el.addEventListener("pointerleave", sai);
  return () => { el.removeEventListener("pointerdown", baixo); el.removeEventListener("pointermove", mexe); el.removeEventListener("pointerup", cima); el.removeEventListener("pointercancel", cima); el.removeEventListener("wheel", roda); el.removeEventListener("contextmenu", menu); el.removeEventListener("pointerleave", sai); };
}
const noPlano = (m: Motor, e: WheelEvent) => { const p = m.noChao(e.clientX, e.clientY); return p ? m.camara.q.alvo.clone().set(p.x, 0, p.z) : null; };
