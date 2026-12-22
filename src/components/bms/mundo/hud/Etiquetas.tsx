// BMG Services, o Mundo: as etiquetas em HTML que seguem o 3D (nomes, avisos, técnicos, a barra do que está escolhido).
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Motor } from "../motor/motor";

export interface Etiq { id: string; nivel: number; x: number; y: number; z: number; el: ReactNode; /** Fica centrada no ponto (senão, assenta nele). */ centro?: boolean; /** Segue uma pessoa. */ segue?: string; /** Por cima das outras. */ frente?: boolean; /** Esconde-se se a câmara estiver mais longe do que isto. */ ate?: number }

export function Etiquetas({ motor, lista }: { motor: Motor; lista: readonly Etiq[] }) {
  const els = useRef(new Map<string, HTMLDivElement>()), atual = useRef(lista); atual.current = lista;
  const por = useRef((m: Motor) => {
    const { w, h } = m.tamanho;
    for (const e of atual.current) {
      const el = els.current.get(e.id); if (!el) continue;
      const p = e.segue ? m.pessoa(e.segue) : null, v = e.ate && m.camara.distancia > e.ate ? null : m.noEcra(p?.nivel ?? e.nivel, p?.x ?? e.x, e.y, p?.z ?? e.z);
      if (!v || v.x < -60 || v.y < -20 || v.x > w + 60 || v.y > h + 60) { el.style.visibility = "hidden"; continue; }
      const mw = e.frente ? el.offsetWidth / 2 + 8 : 0, x = e.frente ? Math.min(w - mw, Math.max(mw, v.x)) : v.x, y = e.frente ? Math.max(el.offsetHeight + 64, v.y) : v.y;
      el.style.visibility = "visible"; el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) translate(-50%,${e.centro ? "-50%" : "-100%"})`; el.style.zIndex = e.frente ? "900" : String(Math.max(1, 800 - Math.round(v.perto * 700)));
    }
  });
  useEffect(() => { const f = por.current; motor.aoDesenhar = f; return () => { if (motor.aoDesenhar === f) motor.aoDesenhar = null; }; }, [motor]);
  useLayoutEffect(() => { por.current(motor); motor.redesenhar(); }, [motor, lista]);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {lista.map((e) => <div key={e.id} ref={(n) => { if (n) els.current.set(e.id, n); else els.current.delete(e.id); }} className="absolute left-0 top-0 will-change-transform" style={{ visibility: "hidden" }}>{e.el}</div>)}
    </div>
  );
}
