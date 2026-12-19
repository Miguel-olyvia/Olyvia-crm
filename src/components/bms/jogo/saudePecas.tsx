// BMLar Beta (18/12/2026): as peças visuais da saúde do edifício (secção 20.5): o anel que enche, a medalha das listas, as estrelas,
// as barras das partes e a linha do histórico (SVG à mão, sem bibliotecas). Tema BMG: formas retas, linhas finas, sem sombras.
// A cor nunca vem sozinha: há sempre um ícone ou um texto com a faixa. Com «reduzir movimento» nada se anima.
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { CircleAlert, CircleCheck, CircleX, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { caminhoHistorico, faixaSaude, NOME_FAIXA, type FaixaSaude } from "./regrasLiga";
import type { PontoHistorico } from "./regrasSaude";

/* ================================================================== movimento ================================================================== */

const CONSULTA_MOVIMENTO = "(prefers-reduced-motion: reduce)";
function subscreverMovimento(aoMudar: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const m = window.matchMedia(CONSULTA_MOVIMENTO);
  m.addEventListener?.("change", aoMudar);
  return () => m.removeEventListener?.("change", aoMudar);
}
const lerMovimento = () => (typeof window !== "undefined" && !!window.matchMedia?.(CONSULTA_MOVIMENTO).matches);

/** true quando a pessoa pediu menos movimento ao sistema. */
function useMenosMovimento(): boolean {
  return useSyncExternalStore(subscreverMovimento, lerMovimento, () => false);
}

/** O valor mostrado: começa em 0 e passa ao alvo logo a seguir à montagem (a transição CSS faz o resto). Sem movimento: logo o alvo. */
function useValorAnimado(alvo: number, animar: boolean): number {
  const menos = useMenosMovimento();
  const [mostrado, setMostrado] = useState(animar && !menos ? 0 : alvo);
  useEffect(() => {
    if (!animar || menos) {
      setMostrado(alvo);
      return;
    }
    const id = window.requestAnimationFrame(() => setMostrado(alvo));
    return () => window.cancelAnimationFrame(id);
  }, [alvo, animar, menos]);
  return mostrado;
}

/* ================================================================== cores da faixa ================================================================== */

// O verde do tema não chega ao contraste de texto pequeno em fundo claro (fica por 3,5:1): o TEXTO leva um verde mais escuro
// (6,5:1 em branco); os ícones, os traços e as barras ficam com o verde do tema.
// eslint-disable-next-line react-refresh/only-export-components
export const COR_FAIXA: Record<FaixaSaude, { texto: string; icone: string; traco: string; fundo: string; borda: string }> = {
  boa: { texto: "text-[hsl(152_60%_26%)] dark:text-success", icone: "text-success", traco: "stroke-success", fundo: "bg-success", borda: "border-success/50" },
  atencao: { texto: "text-warning-text", icone: "text-warning-text", traco: "stroke-warning", fundo: "bg-warning", borda: "border-warning/60" },
  fraca: { texto: "text-destructive", icone: "text-destructive", traco: "stroke-destructive", fundo: "bg-destructive", borda: "border-destructive/50" },
};

export function IconeFaixa({ faixa, className }: { faixa: FaixaSaude; className?: string }) {
  const Icone = faixa === "boa" ? CircleCheck : faixa === "atencao" ? CircleAlert : CircleX;
  return <Icone className={cn("shrink-0", COR_FAIXA[faixa].icone, className)} aria-hidden="true" />;
}

/* ================================================================== anel ================================================================== */

/** O anel da saúde: enche até ao valor (0 a 100), com o número no meio. */
export function AnelSaude({ valor, tamanho = 128, espessura = 10, animar = true, legenda, className }: {
  valor: number; tamanho?: number; espessura?: number; animar?: boolean; legenda?: string; className?: string;
}) {
  const v = Math.round(Math.min(100, Math.max(0, valor)));
  const mostrado = useValorAnimado(v, animar);
  const faixa = faixaSaude(v);
  const r = (tamanho - espessura) / 2;
  const perimetro = 2 * Math.PI * r;
  const grande = tamanho >= 96;
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: tamanho, height: tamanho }}>
      <svg viewBox={`0 0 ${tamanho} ${tamanho}`} width={tamanho} height={tamanho} aria-hidden="true" className="-rotate-90">
        <circle cx={tamanho / 2} cy={tamanho / 2} r={r} fill="none" strokeWidth={espessura} className="stroke-border" />
        <circle
          cx={tamanho / 2}
          cy={tamanho / 2}
          r={r}
          fill="none"
          strokeWidth={espessura}
          strokeLinecap="butt"
          strokeDasharray={perimetro}
          strokeDashoffset={perimetro * (1 - mostrado / 100)}
          className={cn(COR_FAIXA[faixa].traco, "motion-safe:transition-[stroke-dashoffset] motion-safe:duration-1000 motion-safe:ease-out")}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className={cn("bms-titulo font-semibold tabular-nums", grande ? "text-4xl" : tamanho >= 48 ? "text-base" : "text-xs")}>{v}</span>
        {grande ? <span className="mt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{legenda ?? "de 100"}</span> : null}
      </div>
    </div>
  );
}

/* ================================================================== estrelas ================================================================== */

/** Estrelas só para ler (1 a 5), com o número dito ao leitor de ecrã. */
export function EstrelasFixas({ n, total = 5, className, tamanho = "h-4 w-4" }: { n: number; total?: number; className?: string; tamanho?: string }) {
  const cheias = Math.round(Math.min(total, Math.max(0, n)));
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role="img" aria-label={`${cheias} de ${total} estrelas`}>
      {Array.from({ length: total }, (_, i) => (
        <Star key={i} aria-hidden="true" className={cn(tamanho, i < cheias ? "fill-primary text-primary" : "fill-transparent text-muted-foreground")} />
      ))}
    </span>
  );
}

/* ================================================================== medalha ================================================================== */

/** A medalha das listas: o anel pequeno com o número, a faixa (ícone e texto) e as estrelas do edifício. */
export function MedalhaSaude({ valor, estrelas, tamanho = "normal" }: { valor: number; estrelas: number; tamanho?: "pequena" | "normal" }) {
  const v = Math.round(Math.min(100, Math.max(0, valor)));
  const faixa = faixaSaude(v);
  const pequena = tamanho === "pequena";
  return (
    <span
      role="img"
      aria-label={`Saúde ${v} de 100, ${NOME_FAIXA[faixa].toLowerCase()}, ${Math.round(estrelas)} de 5 estrelas`}
      className="inline-flex min-w-0 items-center gap-2"
    >
      <AnelSaude valor={v} tamanho={pequena ? 32 : 44} espessura={pequena ? 4 : 5} animar={!pequena} />
      <span className="flex min-w-0 flex-col gap-0.5" aria-hidden="true">
        <span className={cn("inline-flex items-center gap-1 text-xs font-semibold", COR_FAIXA[faixa].texto)}>
          <IconeFaixa faixa={faixa} className="h-3.5 w-3.5" />
          {NOME_FAIXA[faixa]}
        </span>
        {!pequena || estrelas > 0 ? <EstrelasFixas n={estrelas} tamanho={pequena ? "h-3 w-3" : "h-3.5 w-3.5"} /> : null}
      </span>
    </span>
  );
}

/* ================================================================== barra de uma parte ================================================================== */

export function BarraParte({ rotulo, valor, legenda, peso }: { rotulo: string; valor: number; legenda: string; peso?: string }) {
  const v = Math.round(Math.min(100, Math.max(0, valor)));
  const mostrado = useValorAnimado(v, true);
  const faixa = faixaSaude(v);
  const id = useId();
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span id={id} className="text-[11px] font-semibold uppercase tracking-[0.18em]">
          {rotulo}
          {peso ? <span className="ml-1 font-normal normal-case tracking-normal text-muted-foreground">{peso}</span> : null}
        </span>
        <span className={cn("inline-flex items-center gap-1 text-sm font-semibold tabular-nums", COR_FAIXA[faixa].texto)}>
          <IconeFaixa faixa={faixa} className="h-3.5 w-3.5" />
          {v}
        </span>
      </div>
      <div role="meter" aria-labelledby={id} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} className="h-2 w-full border border-foreground/40 bg-border">
        <div className={cn("h-full motion-safe:transition-[width] motion-safe:duration-700 motion-safe:ease-out", COR_FAIXA[faixa].fundo)} style={{ width: `${mostrado}%` }} />
      </div>
      <p className="text-xs leading-snug text-muted-foreground">{legenda}</p>
    </div>
  );
}

/* ================================================================== histórico ================================================================== */

/** A linha dos últimos dias (100 em cima, 0 em baixo), com a linha dos 90 tracejada e o último ponto marcado. */
export function LinhaHistorico({ pontos, titulo, className }: { pontos: readonly PontoHistorico[]; titulo: string; className?: string }) {
  const L = 300;
  const A = 64;
  const { d, pontos: xy } = caminhoHistorico(pontos, L, A, 4);
  if (!d) return <p className="text-xs text-muted-foreground">Ainda não há dias suficientes para a linha.</p>;
  const ultimo = xy[xy.length - 1]!;
  const y90 = 4 + (A - 8) * (1 - 0.9);
  const min = Math.min(...pontos.map((p) => p.valor));
  const max = Math.max(...pontos.map((p) => p.valor));
  return (
    <figure className={cn("min-w-0", className)}>
      <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" className="h-16 w-full" role="img" aria-label={`${titulo}: de ${pontos[0]!.valor} a ${pontos[pontos.length - 1]!.valor}, mínimo ${min}, máximo ${max}.`}>
        <line x1={0} x2={L} y1={y90} y2={y90} className="stroke-muted-foreground/40" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        <path d={d} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <rect x={ultimo.x - 3} y={ultimo.y - 3} width={6} height={6} className="fill-primary" />
      </svg>
      <figcaption className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>Há {pontos.length - 1} dias</span>
        <span>a tracejado: 90</span>
        <span>Hoje</span>
      </figcaption>
    </figure>
  );
}

/* ================================================================== esqueleto ================================================================== */

export function EsqueletoSaude({ linhas = 3 }: { linhas?: number }) {
  return (
    <div role="status" aria-label="A calcular a saúde do edifício" className="space-y-4 border border-border p-4 sm:p-6">
      <div className="flex items-center gap-4">
        <div className="h-24 w-24 shrink-0 rounded-full bg-muted motion-safe:animate-pulse" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-1/2 bg-muted motion-safe:animate-pulse" />
          <div className="h-3 w-1/3 bg-muted motion-safe:animate-pulse" />
        </div>
      </div>
      {Array.from({ length: linhas }, (_, i) => (
        <div key={i} className="h-3 w-full bg-muted motion-safe:animate-pulse" />
      ))}
    </div>
  );
}
