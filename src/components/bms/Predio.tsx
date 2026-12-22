// A cara de cada edifício: um prédio redondo, sempre com a mesma cor e o mesmo telhado (saem do id), que mostra como o edifício está.
// feliz: em ordem · assim: pede atenção · triste: tem um problema · dorme: ainda não tem nada registado.
import { useMemo } from "react";
import { cn } from "@/lib/utils";

export type Humor = "feliz" | "assim" | "triste" | "dorme";

const CORES = [["#7C92FF", "#5A74F5"], ["#74D2A8", "#4DB588"], ["#FFB48F", "#F2936A"], ["#BBA4FF", "#9A7EF2"], ["#FFD470", "#EFB83C"], ["#FFA3BA", "#F07F9C"]] as const;
const DITO: Record<Humor, string> = { feliz: "Está em ordem", assim: "Pede atenção", triste: "Tem um problema", dorme: "Ainda sem nada registado" };

export function humorDoEdificio(e: { total: number; comProblema: number; saude?: number | null } | undefined | null): Humor {
  if (!e || e.total === 0) return "dorme";
  if (e.comProblema > 0) return "triste";
  return e.saude != null && e.saude < 70 ? "assim" : "feliz";
}

export function Predio({ semente, humor, className, dizer }: { semente: string; humor: Humor; className?: string; dizer?: boolean }) {
  const h = useMemo(() => { let x = 7; for (const c of semente) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; }, [semente]);
  const [cor, escura] = CORES[h % CORES.length]!;
  const topo = (h >>> 4) % 3;
  const tinta = "#1F2340";
  const boca = { feliz: "M33 57q7 8 14 0", assim: "M34 59h12", triste: "M34 61q6-6 12 0", dorme: "M37 59q3 3 6 0" }[humor];
  return (
    <svg viewBox="0 0 80 88" role={dizer ? "img" : undefined} aria-label={dizer ? DITO[humor] : undefined} aria-hidden={dizer ? undefined : true} className={cn("w-auto shrink-0 overflow-visible", className)}>
      <ellipse cx="40" cy="84" rx="27" ry="3.5" fill={tinta} opacity=".1" />
      <g className="bms-acena">
        {topo === 0 ? <><path d="M40 16V7" stroke={escura} strokeWidth="3" strokeLinecap="round" /><circle cx="40" cy="6" r="4" fill={escura} /></>
          : topo === 1 ? <rect x="48" y="6" width="9" height="16" rx="3.5" fill={escura} />
          : <><path d="M40 16q-1-8-8-9 1 8 8 9zM40 16q1-10 9-11-1 10-9 11z" fill="#4DB588" /></>}
        <rect x="14" y="14" width="52" height="69" rx="19" fill={cor} />
        <path d="M14 64v0a19 19 0 0 0 19 19h14a19 19 0 0 0 19-19v4a19 19 0 0 1-19 15H33a19 19 0 0 1-19-15z" fill={escura} opacity=".55" />
        {[24, 36, 48].map((x) => <rect key={x} x={x} y="23" width="8" height="9" rx="3" fill="#fff" opacity={humor === "dorme" ? 0.35 : 0.85} />)}
        {humor === "dorme" ? (
          <path d="M26 49q3.5 3 7 0M47 49q3.5 3 7 0" fill="none" stroke={tinta} strokeWidth="2.6" strokeLinecap="round" />
        ) : (
          <g className="bms-pisca" style={{ animationDelay: `-${(h % 50) / 10}s` }} fill={tinta}>
            <circle cx="29.5" cy="48" r="3.6" /><circle cx="50.5" cy="48" r="3.6" /><circle cx="30.8" cy="46.7" r="1.2" fill="#fff" /><circle cx="51.8" cy="46.7" r="1.2" fill="#fff" />
          </g>
        )}
        <circle cx="23" cy="56" r="3.6" fill="#fff" opacity=".35" /><circle cx="57" cy="56" r="3.6" fill="#fff" opacity=".35" />
        <path d={boca} fill="none" stroke={tinta} strokeWidth="2.8" strokeLinecap="round" />
        {humor === "triste" ? <g transform="rotate(-24 58 24)"><rect x="49" y="20" width="18" height="8" rx="4" fill="#FFF3E3" /><path d="M56 22.5h4M56 25.5h4" stroke="#E2B98C" strokeWidth="1.4" strokeLinecap="round" /></g> : null}
        {humor === "dorme" ? <text x="60" y="13" fontSize="11" fontWeight="800" fill={escura}>z</text> : null}
      </g>
    </svg>
  );
}
