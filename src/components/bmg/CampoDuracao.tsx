// BMG-Services (23/12): o campo «Duração prevista» (horas + minutos + atalhos), igual em todos os formulários e na Agenda.
// O valor é em minutos; null = por preencher. Escrever só as horas ou só os minutos chega.
import { useEffect, useId, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { DURACOES_RAPIDAS, textoDuracao } from "./duracao";

const partes = (min: number | null) => ({ h: min === null ? "" : String(Math.floor(min / 60)), m: min === null ? "" : String(min % 60) });
const soNumeros = (v: string, max: number) => { const n = v.replace(/\D/g, "").slice(0, 2); return n === "" ? "" : String(Math.min(Number(n), max)); };
const minutosDe = (h: string, m: string): number | null => (h === "" && m === "" ? null : Number(h || 0) * 60 + Number(m || 0));

export function CampoDuracao({ valor, aoMudar, rotulo = "Duração prevista", obrigatorio = false, erro, ajuda, desativado = false, className }: {
  valor: number | null;
  aoMudar: (min: number | null) => void;
  rotulo?: string;
  obrigatorio?: boolean;
  erro?: string;
  ajuda?: string;
  desativado?: boolean;
  className?: string;
}) {
  const id = useId();
  const [t, setT] = useState(() => partes(valor));
  // o valor mudou por fora (um atalho, outro registo): volta a escrever as duas caixas
  useEffect(() => { setT((x) => (minutosDe(x.h, x.m) === valor ? x : partes(valor))); }, [valor]);
  const escrever = (h: string, m: string) => { setT({ h, m }); aoMudar(minutosDe(h, m)); };
  const desc = [erro ? `${id}-erro` : null, ajuda ? `${id}-ajuda` : null].filter(Boolean).join(" ") || undefined;
  return (
    <fieldset className={cn("min-w-0 space-y-1.5", className)} disabled={desativado} aria-describedby={desc}>
      <legend className="text-sm font-medium leading-none">
        {rotulo}{obrigatorio ? <span className="text-destructive" aria-hidden="true"> *</span> : null}
      </legend>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Input inputMode="numeric" value={t.h} onChange={(e) => escrever(soNumeros(e.target.value, 23), t.m)} aria-label={`${rotulo}: horas`}
            aria-invalid={erro ? true : undefined} aria-required={obrigatorio || undefined} aria-describedby={desc} placeholder="0" className="w-14 text-center tabular-nums" />h
          <Input inputMode="numeric" value={t.m} onChange={(e) => escrever(t.h, soNumeros(e.target.value, 59))} aria-label={`${rotulo}: minutos`}
            aria-invalid={erro ? true : undefined} aria-describedby={desc} placeholder="00" className="w-14 text-center tabular-nums" />min
        </span>
        <span className="flex flex-wrap gap-1" role="group" aria-label="Durações habituais">
          {DURACOES_RAPIDAS.map((d) => (
            <button key={d} type="button" aria-pressed={valor === d} onClick={() => { setT(partes(d)); aoMudar(d); }}
              className={cn(
                "h-7 rounded-full border px-2.5 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                valor === d ? "border-[#4462ff] bg-[#4462ff] text-white" : "border-input bg-background hover:border-[#4462ff]",
              )}>
              {textoDuracao(d)}
            </button>
          ))}
        </span>
      </div>
      {erro ? (
        <p id={`${id}-erro`} role="alert" className="flex items-center gap-1.5 text-[13px] font-medium text-destructive"><CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{erro}</p>
      ) : null}
      {ajuda ? <p id={`${id}-ajuda`} className="text-xs text-muted-foreground">{ajuda}</p> : null}
    </fieldset>
  );
}
