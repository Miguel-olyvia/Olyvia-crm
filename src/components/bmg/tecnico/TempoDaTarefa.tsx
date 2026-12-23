// BMG-Services (23/12): o tempo real no Hoje do técnico: a linha do cartão (a contar, em pausa, previsto) e o campo da folha «Terminei»,
// onde quem fez a tarefa pode corrigir o tempo antes de gravar.
import { Pause, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TarefaTecnico } from "@/hooks/bmg/tiposAreaTecnico";
import { CampoDuracao } from "../CampoDuracao";
import { textoDuracao } from "../duracao";
import { aContar, minutosAgora, textoContado, textoEstadoTempo, useAgora } from "../tempo";

export function TempoDoCartao({ t }: { t: Pick<TarefaTecnico, "tempo" | "duracao_min" | "estado"> }) {
  const corre = aContar(t.tempo);
  const agora = useAgora(corre);
  if (t.estado === "feita") return null;
  if (!t.tempo) return t.duracao_min ? <p className="flex items-center gap-2 text-[15px] text-muted-foreground"><Timer className="h-4 w-4" aria-hidden="true" />Previsto {textoDuracao(t.duracao_min)}</p> : null;
  const passou = !!t.duracao_min && minutosAgora(t.tempo, agora) > t.duracao_min;
  const pct = t.duracao_min ? Math.min(100, (minutosAgora(t.tempo, agora) * 100) / t.duracao_min) : null;
  const Icone = corre ? Timer : Pause;
  return (
    <div data-testid="tempo-da-tarefa" className={cn("rounded-xl px-3 py-2.5", corre ? "bg-primary/[0.08]" : "bg-muted/60")}>
      <p className="flex items-center gap-2 text-[15px]">
        <Icone className={cn("h-5 w-5 shrink-0", corre ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
        <span className="min-w-0 flex-1">{textoEstadoTempo(t.tempo)}</span>
        <b className={cn("shrink-0 font-semibold tabular-nums", passou && "text-amber-700 dark:text-amber-300")}>{textoContado(t.tempo, t.duracao_min, agora)}</b>
      </p>
      {pct !== null ? (
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
          <span className={cn("block h-full rounded-full transition-[width] duration-500", passou ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
        </span>
      ) : null}
    </div>
  );
}

/** O maior tempo que se pode escrever à mão. */
const MAXIMO = 1439;

/** O tempo com que a folha abre: o que já contou (null = por confirmar, ou não começou). */
export const tempoInicial = (t: Pick<TarefaTecnico, "tempo">): number | null => {
  if (!t.tempo || t.tempo.por_confirmar) return null;
  return Math.max(1, minutosAgora(t.tempo));
};

/** «Quanto demorou», na folha. Só aparece a quem começou a tarefa. */
export function CampoTempoReal({ t, valor, aoMudar, erro }: { t: Pick<TarefaTecnico, "tempo" | "duracao_min">; valor: number | null; aoMudar: (m: number | null) => void; erro?: string }) {
  if (!t.tempo) return null;
  if (valor !== null && valor > MAXIMO) {
    return <p className="text-[15px]"><span className="text-muted-foreground">Quanto demorou: </span><b className="font-semibold">{textoDuracao(valor)}</b></p>;
  }
  return (
    <CampoDuracao rotulo="Quanto demorou" valor={valor} aoMudar={aoMudar} erro={erro}
      ajuda={t.tempo.por_confirmar ? "A tarefa ficou aberta mais de 12 horas. Escreva quanto demorou; se não souber, deixe vazio e fica por confirmar."
        : `Contado pela app${t.duracao_min ? ` (previsto ${textoDuracao(t.duracao_min)})` : ""}. Corrija se não estiver certo.`} />
  );
}

export const erroTempoReal = (m: number | null): string | undefined => (m !== null && m < 1 ? "Escreva pelo menos 1 minuto." : undefined);
