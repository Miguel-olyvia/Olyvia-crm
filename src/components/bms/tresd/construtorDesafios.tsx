// BMLar Beta (21/12/2026): os desafios no modo «Construir»: o botão com o nível e os pontos (na fila dos pisos), o painel com cada
// desafio e a sua barrinha, e os confetes quando se cumpre um. Leve: não importa three.
import { Check, Trophy, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { botaoIcone, chip, rotulo } from "./construtorEstilos";
import { DESAFIOS, type EquipamentosDoPiso, type EstadoDesafios } from "./regrasDesafios";
import type { Construcao } from "./regrasConstrucao";

export const ESTILO_DESAFIOS = `
@keyframes construtor-confete { 0% { transform: translate3d(0,-10vh,0) rotate(0); opacity: 1; } 100% { transform: translate3d(var(--dx), 90vh, 0) rotate(var(--r)); opacity: 0; } }
.construtor-confete { position: absolute; top: 0; width: 8px; height: 12px; animation: construtor-confete 1.6s cubic-bezier(.2,.6,.4,1) forwards; }
@keyframes construtor-medalha { 0% { transform: scale(.6); opacity: 0; } 30% { transform: scale(1.08); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
.construtor-medalha { animation: construtor-medalha 420ms ease-out; }
@keyframes construtor-balao { 0% { transform: scale(0) translateY(8px); opacity: 0; } 60% { transform: scale(1.15) translateY(-2px); opacity: 1; } 100% { transform: scale(1) translateY(0); opacity: 1; } }
.construtor-balao { animation: construtor-balao 380ms cubic-bezier(.2,.9,.3,1.3) both; }
@keyframes construtor-sobe { 0% { transform: translateY(10px) scale(.6); opacity: 0; } 20% { transform: translateY(0) scale(1.25); opacity: 1; } 70% { opacity: 1; } 100% { transform: translateY(-70px) scale(1); opacity: 0; } }
.construtor-sobe { animation: construtor-sobe 2.4s ease-out forwards; }
@media (prefers-reduced-motion: reduce) { .construtor-confete { display: none; } .construtor-medalha, .construtor-balao { animation: none; } .construtor-sobe { animation-duration: 0.01s; animation-delay: 1.8s; } }
`;

/** O botão dos desafios: o nível e os pontos. */
export function BotaoDesafios({ estado, aberto, aoAbrir, n }: { estado: EstadoDesafios; aberto: boolean; aoAbrir: () => void; n: number }) {
  return (
    <button
      key={n} type="button" aria-expanded={aberto} onClick={aoAbrir}
      aria-label={`Desafios: ${estado.nivel}, ${estado.pontos} de ${estado.total} pontos`}
      className={cn(chip(aberto), "inline-flex shrink-0 items-center gap-1.5 normal-case tracking-normal", n ? "construtor-medalha" : "")}
    >
      <Trophy className="h-4 w-4 text-amber-500" aria-hidden="true" />
      <span className="hidden font-semibold sm:inline">{estado.nivel}</span>
      <span className="tabular-nums">{estado.pontos}</span>
    </button>
  );
}

/** O painel dos desafios (por cima do 3D, como os outros painéis). */
export function PainelDesafios({ c, eq, estado, aoFechar }: { c: Construcao; eq?: EquipamentosDoPiso; estado: EstadoDesafios; aoFechar: () => void }) {
  const pct = Math.round((estado.pontos / Math.max(estado.total, 1)) * 100);
  return (
    <div role="dialog" aria-label="Desafios" data-construtor-painel="" className="construtor-entra absolute inset-x-0 bottom-0 z-40 max-h-[70%] overflow-y-auto overscroll-contain border-t border-border bg-card p-3 sm:inset-x-auto sm:bottom-auto sm:right-16 sm:top-2 sm:max-h-[calc(100%-1rem)] sm:w-96 sm:border">
      <div className="flex items-start gap-2">
        <Trophy className="mt-0.5 h-6 w-6 shrink-0 text-amber-500" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className={cn(rotulo, "text-xs")}>Desafios do edifício</p>
          <p className="text-lg font-semibold">{estado.nivel}</p>
          <p className="text-xs text-muted-foreground">
            {estado.pontos} de {estado.total} pontos{estado.seguinte ? ` · faltam ${estado.seguinte.faltam} para ${estado.seguinte.nome}` : " · nível máximo"}
          </p>
        </div>
        <button type="button" className={botaoIcone} aria-label="Fechar os desafios" onClick={aoFechar}><X className="h-5 w-5" aria-hidden="true" /></button>
      </div>
      <div className="mt-2 h-2 w-full bg-muted" role="progressbar" aria-label="Pontos" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-amber-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <ul className="mt-3 space-y-2">
        {DESAFIOS.map((d) => {
          const [f, t] = d.progresso(c, eq);
          const feito = f >= t;
          return (
            <li key={d.id} className={cn("flex items-center gap-2 border border-border p-2", feito && "bg-amber-50 dark:bg-amber-950/30")}>
              <span className={cn("grid h-8 w-8 shrink-0 place-items-center", feito ? "bg-amber-500 text-white" : "bg-muted text-muted-foreground")} aria-hidden="true">
                {feito ? <Check className="h-4 w-4" /> : <span className="text-[11px] font-semibold tabular-nums">{d.pontos}</span>}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{d.nome}{feito ? <span className="sr-only"> (cumprido)</span> : null}</p>
                <p className="text-xs text-muted-foreground">{d.como}</p>
                {!feito && t > 1 ? (
                  <div className="mt-1 flex items-center gap-2">
                    <div className="h-1.5 flex-1 bg-muted"><div className="h-full bg-foreground/60" style={{ width: `${Math.round((f / t) * 100)}%` }} /></div>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{f} de {t}</span>
                  </div>
                ) : null}
              </div>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">+{d.pontos}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const CORES = ["#f59e0b", "#ef4444", "#10b981", "#3b82f6", "#a855f7", "#ec4899"];
/** Os confetes da festa (n muda a cada desafio cumprido; 0 = nada). Só se vêem; não tapam nada nem recebem toques. */
export function Confetes({ n }: { n: number }) {
  if (!n) return null;
  return (
    <div key={n} className="pointer-events-none absolute inset-0 z-50 overflow-hidden" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => {
        const x = (i * 37) % 100, dx = ((i * 53) % 40) - 20, r = (i * 97) % 720;
        return (
          <span
            key={i} className="construtor-confete"
            style={{ left: `${x}%`, background: CORES[i % CORES.length], animationDelay: `${(i % 9) * 60}ms`, ["--dx" as string]: `${dx}vw`, ["--r" as string]: `${r}deg` }}
          />
        );
      })}
    </div>
  );
}
