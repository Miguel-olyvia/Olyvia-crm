// BMG Services, o Mundo: o elevador. É por aqui que se anda no edifício: uma cabina azul que sobe e desce pelos pisos (toca-se ou
// arrasta-se), com o telhado em cima e a vista de todos os pisos em baixo.
import { useEffect, useRef } from "react";
import { Home, Layers, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { nomeDoPiso, type PisoC } from "../../tresd/regrasConstrucao";
import type { VistaMundo } from "../motor/motor";
import { FACE, FOCO } from "./base";

export const curtoDoNivel = (n: number) => (n === 0 ? "RC" : n === 99 ? "Cob" : n % 1 ? `${Math.floor(n)}½` : String(n).replace("-", "−"));

export function Elevador({ pisos, nivel, vista, avisos, aoIr, aoFora, aoCamadas, aoJuntar, aoPiso, podeSubir, podeDescer }: {
  pisos: readonly PisoC[]; nivel: number; vista: VistaMundo; avisos: ReadonlySet<number>;
  aoIr: (n: number) => void; aoFora: () => void; aoCamadas: () => void;
  /** Equipa: juntar um piso. */ aoJuntar?: (para: "cima" | "baixo") => void;
  /** Equipa: tocar na cabina abre o piso (nome, copiar, tirar). */ aoPiso?: () => void; podeSubir?: boolean; podeDescer?: boolean;
}) {
  const poco = useRef<HTMLDivElement>(null), arr = useRef(false), era = useRef<number | null>(null), l = [...pisos].sort((a, b) => b.nivel - a.nivel), i = l.findIndex((p) => p.nivel === nivel), H = 44;
  // com muitos pisos, a cabina leva a lista atrás
  useEffect(() => { const cx = poco.current?.parentElement; if (!cx || i < 0) return; const a = (i - 1) * H, b = (i + 2) * H; if (a < cx.scrollTop) cx.scrollTop = a; else if (b > cx.scrollTop + cx.clientHeight) cx.scrollTop = b - cx.clientHeight; }, [i]);
  const noDedo = (y: number) => { const b = poco.current?.getBoundingClientRect(); if (!b) return; const p = l[Math.max(0, Math.min(l.length - 1, Math.floor((y - b.top) / H)))]; if (p && (p.nivel !== nivel || vista !== "piso")) aoIr(p.nivel); };
  const canto = cn("grid h-11 w-11 place-items-center transition-colors hover:bg-foreground/[0.07]", FOCO);
  return (
    <nav aria-label="Pisos do edifício" className={cn("pointer-events-auto flex max-h-full flex-col", FACE)}>
      <button type="button" aria-label="Ver o edifício por fora" title="Por fora" aria-pressed={vista === "fora"} onClick={aoFora} className={cn(canto, "border-b border-foreground/15", vista === "fora" && "bg-foreground text-background hover:bg-foreground")}><Home className="h-5 w-5" aria-hidden="true" /></button>
      {aoJuntar && podeSubir ? <button type="button" aria-label="Juntar um piso por cima" title="Juntar um piso por cima" onClick={() => aoJuntar("cima")} className={cn(canto, "text-primary")}><Plus className="h-4 w-4" aria-hidden="true" /></button> : null}
      <div className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:none]">
        <div ref={poco} className="relative touch-none" style={{ height: l.length * H }}
          onPointerDown={(e) => { arr.current = true; era.current = vista === "piso" ? nivel : null; e.currentTarget.setPointerCapture(e.pointerId); noDedo(e.clientY); }} onPointerMove={(e) => { if (arr.current) noDedo(e.clientY); }}
          onPointerUp={(e) => { const b = poco.current!.getBoundingClientRect(); if (arr.current && aoPiso && era.current === nivel && l[Math.floor((e.clientY - b.top) / H)]?.nivel === nivel) aoPiso(); arr.current = false; }} onPointerCancel={() => { arr.current = false; }}>
          <span aria-hidden="true" className="absolute left-1/2 top-3 -translate-x-1/2 border-l border-dashed border-foreground/25" style={{ height: Math.max(0, l.length * H - 24) }} />
          {i >= 0 ? <span aria-hidden="true" className={cn("absolute left-1 top-1 h-9 w-9 motion-safe:transition-transform motion-safe:duration-500 motion-safe:ease-[cubic-bezier(.3,1.25,.5,1)]", vista === "piso" ? "bg-primary" : "border-2 border-primary/60")} style={{ transform: `translateY(${i * H}px)` }} /> : null}
          {l.map((p) => (
            <button key={p.nivel} type="button" aria-label={`Ir para ${nomeDoPiso(p)}${avisos.has(p.nivel) ? ", tem um problema" : ""}`} title={nomeDoPiso(p)} aria-current={p.nivel === nivel && vista === "piso" ? "true" : undefined} onClick={(e) => { if (e.detail === 0) { if (p.nivel === nivel && vista === "piso" && aoPiso) aoPiso(); else aoIr(p.nivel); } }}
              className={cn("relative flex h-11 w-11 items-center justify-center text-sm font-semibold tabular-nums", p.nivel === nivel && vista === "piso" ? "text-primary-foreground" : "", FOCO)}>
              <span className={p.nivel === nivel && vista === "piso" ? "" : "bg-background px-0.5"}>{curtoDoNivel(p.nivel)}</span>
              {avisos.has(p.nivel) ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full border border-background bg-destructive" /> : null}
            </button>
          ))}
        </div>
      </div>
      {aoJuntar && podeDescer ? <button type="button" aria-label="Juntar uma cave" title="Juntar uma cave" onClick={() => aoJuntar("baixo")} className={cn(canto, "text-primary")}><Plus className="h-4 w-4" aria-hidden="true" /></button> : null}
      {l.length > 1 ? <button type="button" aria-label="Ver todos os pisos separados" title="Todos os pisos" aria-pressed={vista === "camadas"} onClick={aoCamadas} className={cn(canto, "border-t border-foreground/15", vista === "camadas" && "bg-foreground text-background hover:bg-foreground")}><Layers className="h-5 w-5" aria-hidden="true" /></button> : null}
    </nav>
  );
}
