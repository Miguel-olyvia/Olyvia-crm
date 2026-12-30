// A equipa a trabalhar, em desenho: um técnico por pessoa, à frente do edifício. De dia há sol; de noite há lua. Só enfeita: o que diz está em texto ao lado.
import { useMemo } from "react";
import type { Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { ordem } from "../../pecas";

const FARDA: Record<Servico, readonly [string, string]> = { limpeza: ["#74D2A8", "#4DB588"], manutencao: ["#FFB48F", "#F2936A"], concierge: ["#BBA4FF", "#9A7EF2"] };
const PELE = ["#FFD9BD", "#E8B48C", "#C98D63", "#F6C9A6", "#A86E48"], CABELO = ["#3B2A20", "#6B4327", "#1F2340", "#B5733A", "#4A4A5E"];
const TINTA = "#1F2340";

/** Um técnico redondo, com a ferramenta do ofício. Não representa ninguém: as cores vão à vez. */
export function Boneco({ servico, i = 0, className }: { servico: Servico; i?: number; className?: string }) {
  const [cor, escura] = FARDA[servico], pele = PELE[i % PELE.length]!, cabelo = CABELO[(i * 3 + 1) % CABELO.length]!;
  return (
    <svg viewBox="0 0 64 92" aria-hidden="true" className={cn("w-auto shrink-0 overflow-visible", className)}>
      <ellipse cx="30" cy="88" rx="20" ry="3" fill={TINTA} opacity=".14" />
      <g className="bms-trabalha" style={ordem(i)}>
        <rect x="19" y="72" width="9" height="15" rx="4.5" fill={TINTA} /><rect x="32" y="72" width="9" height="15" rx="4.5" fill={TINTA} />
        <rect x="13" y="42" width="34" height="37" rx="15" fill={cor} /><path d="M13 62v2a15 15 0 0 0 15 15h4a15 15 0 0 0 15-15v-2a15 15 0 0 1-15 12h-4a15 15 0 0 1-15-12z" fill={escura} opacity=".6" />
        <rect x="8" y="47" width="9" height="21" rx="4.5" fill={escura} transform="rotate(12 12 48)" />
        <circle cx="30" cy="27" r="16.5" fill={pele} />
        {servico === "manutencao" ? <><path d="M12.5 24a17.5 17.5 0 0 1 35 0z" fill="#FFD470" /><rect x="10" y="22" width="40" height="5" rx="2.5" fill="#EFB83C" /></> : servico === "limpeza" ? <><path d="M13 23a17.2 17.2 0 0 1 34 0z" fill={escura} /><rect x="38" y="20.5" width="15" height="4.6" rx="2.3" fill={escura} /></> : <path d="M13.6 26C11 9 24 7 30 8c10-1 19 6 16.4 18-3-7-8-9-14-9.5-7 0-15 2-18.8 9.500z" fill={cabelo} />}
        <g className="bms-pisca" style={{ animationDelay: `-${(i * 13) % 50 / 10}s` }} fill={TINTA}><circle cx="24" cy="30" r="2.5" /><circle cx="36" cy="30" r="2.5" /></g>
        <path d="M25 36.5q5 4.5 10 0" fill="none" stroke={TINTA} strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="19.5" cy="35" r="2.5" fill="#FF8FA3" opacity=".45" /><circle cx="40.5" cy="35" r="2.5" fill="#FF8FA3" opacity=".45" />
        {/* a ferramenta, na mão que está no ar */}
        {servico === "limpeza" ? <g><path d="M53 74V34" stroke="#8A93B8" strokeWidth="3.2" strokeLinecap="round" /><rect x="42" y="27" width="22" height="7" rx="3.5" fill="#4F63D9" /></g>
          : servico === "manutencao" ? <g stroke="#8A93B8" strokeWidth="4" strokeLinecap="round" fill="none"><path d="M53 68V46" /><path d="M48 36q0 9 5 9t5-9" /></g>
          : <g><rect x="45" y="40" width="16" height="20" rx="3.5" fill="#fff" /><path d="M49 46h8M49 50.5h8M49 55h5" stroke={escura} strokeWidth="1.8" strokeLinecap="round" /></g>}
        <rect x="42" y="46" width="9" height="19" rx="4.5" fill={escura} transform="rotate(-34 46 48)" /><circle cx="53" cy="60" r="4.2" fill={pele} />
      </g>
    </svg>
  );
}

const CABEM = 7;
export function CenaEquipa({ servico, pessoas, hora, className }: { servico: Servico; pessoas: number; hora: string; className?: string }) {
  const h = Number(hora.slice(0, 2)), noite = h >= 20 || h < 6, n = Math.min(pessoas, pessoas > CABEM ? CABEM - 1 : CABEM), janelas = useMemo(() => Array.from({ length: 10 }, (_, i) => i), []);
  return (
    <div aria-hidden="true" className={cn("relative h-44 overflow-hidden rounded-[1.75rem] transition-colors duration-700 sm:h-52", noite ? "bg-[#2B3270]" : "bg-[#D9E4FF]", className)}>
      <span className={cn("absolute right-6 top-5 h-11 w-11 rounded-full transition-all duration-700", noite ? "bg-[#F4F1D8] shadow-[0_0_28px_6px_rgba(244,241,216,0.35)]" : "bg-[#FFD470] shadow-[0_0_28px_8px_rgba(255,212,112,0.6)]")} />
      <div className={cn("absolute inset-x-5 bottom-2 top-9 grid grid-cols-5 grid-rows-2 gap-2 rounded-t-[1.75rem] p-3 pb-12 transition-colors duration-700 sm:inset-x-10 sm:gap-3 sm:p-4 sm:pb-14", noite ? "bg-[#46509E]" : "bg-[#8FA3FF]")}>
        {janelas.map((i) => <span key={i} className={cn("relative overflow-hidden rounded-xl transition-colors duration-700", noite ? (i % 3 ? "bg-[#FFE3A1]" : "bg-[#5E69BD]") : "bg-[#EAF1FF]")}><span className="bms-brilho absolute inset-y-0 left-0 w-1/3 bg-white/80" style={ordem(i)} /></span>)}
      </div>
      <span className={cn("absolute inset-x-0 bottom-0 h-7 transition-colors duration-700", noite ? "bg-[#1F2555]" : "bg-[#B9CBFF]")} />
      <div className="absolute inset-x-0 bottom-2 flex items-end justify-center">
        {Array.from({ length: n }, (_, i) => <span key={i} className="bms-salta" style={{ ...ordem(0), marginInline: n > 5 ? "-0.4rem" : n > 3 ? "0.1rem" : "0.6rem" }}><Boneco servico={servico} i={i} className="h-24 sm:h-28" /></span>)}
        {pessoas > n ? <span key="mais" className="bms-salta mb-8 ml-2 grid h-11 min-w-11 place-items-center rounded-full bg-card px-2 text-sm font-bold text-foreground shadow-cartao">+{pessoas - n}</span> : null}
      </div>
    </div>
  );
}

/** As 24 horas do dia, com o tempo de trabalho a cheio (o que passa da meia-noite volta ao princípio). */
export function FitaDoDia({ hora, min }: { hora: string; min: number }) {
  const de = (Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5))) || 0, ate = de + Math.min(1440, Math.max(0, min)), pct = (m: number) => `${(m / 1440) * 100}%`;
  return (
    <div aria-hidden="true">
      <div className="relative h-4 overflow-hidden rounded-full bg-[hsl(var(--botao-suave))]">
        <span className="absolute inset-y-0 rounded-full bg-primary motion-safe:transition-[left,width] motion-safe:duration-500" style={{ left: pct(de), width: pct(Math.min(1440, ate) - de) }} />
        {ate > 1440 ? <span className="absolute inset-y-0 left-0 rounded-full bg-primary/60 motion-safe:transition-[width] motion-safe:duration-500" style={{ width: pct(ate - 1440) }} /> : null}
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground">{["0h", "6h", "12h", "18h", "24h"].map((x) => <span key={x}>{x}</span>)}</div>
    </div>
  );
}
