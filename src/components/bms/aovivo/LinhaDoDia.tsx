// A linha do dia: a onda dos serviços, das 0 às 24 horas. Puxa-se com o dedo, com o rato ou com as setas, e o mapa acompanha.
import { useMemo } from "react";
import type { Servico } from "@/lib/bms/tipos";
import { COR_SERVICO, DIA, PASSO, SERVICOS_VIVOS, horaDoMinuto } from "./regrasAoVivo";

export function LinhaDoDia({ onda, minuto, relogio, dito, aoMudar }: { onda: readonly Record<Servico, number>[]; minuto: number; relogio: number | null; /** O que se passa nesse minuto, para quem ouve o ecrã. */ dito: string; aoMudar: (m: number) => void }) {
  const topo = useMemo(() => Math.max(1, ...onda.map((x) => SERVICOS_VIVOS.reduce((a, s) => a + x[s], 0))), [onda]), corte = minuto / PASSO, por = (m: number) => `${(m / DIA) * 100}%`;
  const barras = useMemo(() => onda.flatMap((x, i) => { let y = 0; return SERVICOS_VIVOS.filter((s) => x[s]).map((s) => { const h = (x[s] / topo) * 46; y += h; return <rect key={`${i}${s}`} x={i + 0.12} width=".76" y={48 - y} height={Math.max(0.6, h)} rx=".3" fill={COR_SERVICO[s]} />; }); }), [onda, topo]);
  return (
    <div className="relative h-[4.25rem] select-none">
      <svg viewBox={`0 0 ${onda.length} 48`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-x-0 top-0 h-12 w-full overflow-visible">
        <line x1="0" x2={onda.length} y1="48" y2="48" stroke="hsl(var(--border))" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <g opacity=".3">{barras}</g>
        <clipPath id="ate-agora"><rect x="0" y="-4" width={corte} height="60" /></clipPath>
        <g clipPath="url(#ate-agora)">{barras}</g>
      </svg>
      {relogio !== null && relogio < DIA ? <span aria-hidden="true" className="absolute top-0 h-12 w-0.5 -translate-x-1/2 rounded-full bg-emerald-600" style={{ left: por(relogio) }} /> : null}
      <span aria-hidden="true" className="pointer-events-none absolute -top-1 h-14 w-1 -translate-x-1/2 rounded-full bg-primary" style={{ left: por(minuto) }}><span className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow-cartao ring-4 ring-card" /></span>
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 text-xs font-semibold tabular-nums text-muted-foreground">{[0, 6, 12, 18, 24].map((h) => <span key={h} className="absolute bottom-0" style={h === 24 ? { right: 0 } : { left: por(h * 60), transform: h ? "translateX(-50%)" : undefined }}>{h}h</span>)}</div>
      <input type="range" min={0} max={DIA - 1} step={5} value={Math.round(minuto / 5) * 5} aria-label="Hora do dia" aria-valuetext={`${horaDoMinuto(minuto)}, ${dito}`} onChange={(e) => aoMudar(Number(e.target.value))} className="peer absolute inset-x-0 top-0 h-14 w-full cursor-ew-resize touch-pan-y opacity-0" />
      <span aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-2xl ring-primary/60 peer-focus-visible:ring-[3px]" />
    </div>
  );
}
