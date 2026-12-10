/**
 * O herói do topo dos ecrãs do RH: cartão com o gradiente da marca e uma grelha ténue por cima, título grande, subtítulo,
 * as ações (botões de vidro e o primário branco) e, à direita, os indicadores em vidro.
 *
 * Só apresentação: o título, o texto e as ações vêm de quem o usa, iguais aos de antes. Os indicadores partem a MESMA frase
 * de resumo que a página já mostrava (ver `partirResumo`); a frase inteira continua no documento (para leitores de ecrã e
 * para quem a procura), e os mosaicos são só a forma visual dela.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ENTRADA, GRADIENTE } from "./estilos";

export interface MetricaHero {
  valor: string;
  rotulo: string;
}

/**
 * Parte uma frase de resumo do tipo «11 ativas · 6 entradas em 90 dias · 1 saídas em 90 dias» em número e rótulo, sem
 * textos novos: é a tradução que já existe, só cortada. Se a frase não tiver esse formato, devolve `null` e o herói mostra
 * a frase tal como está.
 */
export function partirResumo(resumo: string): MetricaHero[] | null {
  const partes = resumo.split("·").map((p) => p.trim()).filter(Boolean);
  if (partes.length < 2) return null;
  const metricas: MetricaHero[] = [];
  for (const parte of partes) {
    const m = /^(-?[\d\s.,]+?)\s+(\S.*)$/u.exec(parte);
    if (!m) return null;
    metricas.push({ valor: m[1].trim(), rotulo: m[2].trim() });
  }
  return metricas;
}

/** A grelha ténue por cima do gradiente (decorativa), a desvanecer para a esquerda. Também para os heróis por herança (`HEROI_HERANCA`). */
export function GrelhaRh() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{
        backgroundImage:
          "linear-gradient(rgba(255,255,255,.09) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.09) 1px, transparent 1px)",
        backgroundSize: "28px 28px",
        WebkitMaskImage: "linear-gradient(90deg, transparent 20%, #000)",
        maskImage: "linear-gradient(90deg, transparent 20%, #000)",
      }}
    />
  );
}

interface HeroRhProps {
  /** O conteúdo do `h1` (o título e, se for o caso, o selo). */
  titulo: ReactNode;
  subtitulo?: ReactNode;
  /** A frase de resumo, tal como a página a construía. */
  resumo?: string;
  acoes?: ReactNode;
  className?: string;
}

export function HeroRh({ titulo, subtitulo, resumo, acoes, className }: HeroRhProps) {
  const metricas = resumo ? partirResumo(resumo) : null;
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-3xl px-6 py-7 text-white shadow-[0_18px_40px_hsl(var(--primary)/0.28)] sm:px-9 sm:py-9",
        GRADIENTE,
        ENTRADA,
        className,
      )}
    >
      <GrelhaRh />
      <div className="relative z-[1] flex flex-wrap items-end justify-between gap-7">
        <div className="flex min-w-0 max-w-[560px] flex-col gap-3">
          <h1 className="flex flex-wrap items-center gap-3 text-4xl font-extrabold leading-none tracking-[-0.04em] sm:text-[56px]">
            {titulo}
          </h1>
          {subtitulo && <p className="text-[15px] leading-relaxed text-white/90">{subtitulo}</p>}
          {resumo && (
            <p className={cn("text-sm tabular-nums text-white/90", metricas && "sr-only")}>{resumo}</p>
          )}
          {acoes && <div className="mt-2 flex flex-wrap items-center gap-2.5">{acoes}</div>}
        </div>
        {metricas && (
          <div aria-hidden="true" className="grid min-w-[280px] flex-[0_1_470px] grid-cols-3 gap-3">
            {metricas.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-[18px] border border-white/30 bg-white/15 p-4 backdrop-blur-md sm:p-[18px]",
                  "animate-in fade-in-0 zoom-in-95 fill-mode-both duration-500 motion-reduce:animate-none",
                )}
                style={{ animationDelay: `${120 + i * 80}ms` }}
              >
                <div className="text-3xl font-extrabold leading-none tracking-[-0.03em] tabular-nums sm:text-[44px]">{m.valor}</div>
                <div className="mt-2 text-[13px] leading-tight text-white/90">{m.rotulo}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
