// BMG-Services (fase 1): o anel do SLA da ocorrência (o anel da linha do tempo do protótipo) com o texto ao lado: nunca só cor.
// O anel mostra o que ainda resta do prazo; «!» quando passou.
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { estadoSla, type TomSla } from "./regras";

const COR: Record<TomSla, string> = {
  bom: "text-green-700 dark:text-success",
  info: "text-sky-700 dark:text-info",
  medio: "text-amber-700 dark:text-warning",
  mau: "text-red-700 dark:text-red-400",
  sem: "text-muted-foreground",
};

export function AnelSla({ o, tamanho = 34, comTexto = true, agora }: {
  o: Pick<OcorrenciaResumo, "estado" | "sla_horas" | "sla_limite" | "criada_em" | "resolvida_em">;
  tamanho?: number;
  comTexto?: boolean;
  agora?: number;
}) {
  const s = estadoSla(o, agora);
  const w = Math.max(3, tamanho / 8);
  const r = (tamanho - w) / 2;
  const c = 2 * Math.PI * r;
  const resta = s.gasto === null ? 0 : Math.max(0, Math.min(1, 1 - s.gasto));
  const centro = s.gasto === null ? "—" : s.tom === "mau" ? "!" : `${Math.round(resta * 100)}`;
  return (
    <span className={cn("inline-flex items-center gap-2", COR[s.tom])} title={o.sla_horas ? `SLA de ${o.sla_horas} h` : "Sem SLA"}>
      <span className="relative inline-grid shrink-0 place-items-center" style={{ width: tamanho, height: tamanho }} aria-hidden="true">
        <svg width={tamanho} height={tamanho} viewBox={`0 0 ${tamanho} ${tamanho}`} className="-rotate-90">
          <circle cx={tamanho / 2} cy={tamanho / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={w} />
          {s.gasto !== null ? (
            <circle cx={tamanho / 2} cy={tamanho / 2} r={r} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round"
              strokeDasharray={`${c * (s.tom === "mau" ? 1 : resta)} ${c}`} />
          ) : null}
        </svg>
        <span className="absolute text-[10px] font-bold tabular-nums">{centro}</span>
      </span>
      {comTexto ? (
        <span className="inline-flex items-center gap-1 text-xs font-medium"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{s.texto}</span>
      ) : <span className="sr-only">{s.texto}</span>}
    </span>
  );
}
