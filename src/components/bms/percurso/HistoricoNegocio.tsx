// O que já se passou num negócio, do mais recente para o mais antigo. Lê-se só quando se abre.
import { useState } from "react";
import { useHistoricoNegocio } from "@/hooks/bms/useHistoricoBms";
import type { Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { diaMes } from "../cobrancas/regrasCobrancas";
import { Carregando, ErroLeitura, MaisDetalhes, TOM } from "../pecas";
import { diaLisboa, horaLisboa } from "../tarefas/regrasTarefas";

export function HistoricoNegocio({ negocio }: { negocio: Negocio }) {
  const [aberto, setAberto] = useState(false), q = useHistoricoNegocio(negocio, aberto);
  return (
    <MaisDetalhes rotulo="Histórico" aberto={aberto} aoMudar={setAberto}>
      {q.error ? <ErroLeitura erro={q.error} /> : q.isLoading ? <Carregando texto="A ver o que se passou…" /> : !q.data ? <p className="px-1 text-sm text-muted-foreground">Ainda não há histórico.</p> : (
        <ol className="space-y-3 px-1">
          {q.data.map((l) => (
            <li key={l.id} className="flex items-start gap-3">
              <span aria-hidden="true" className={cn("mt-1.5 h-3 w-3 shrink-0 rounded-full", TOM[l.tom])} />
              <span className="min-w-0 flex-1"><span className="block break-words text-[15px] font-bold leading-snug">{l.texto}</span>{l.nota ? <span className="block break-words text-sm text-muted-foreground">{l.nota}</span> : null}</span>
              <time dateTime={l.quando} className="shrink-0 pt-0.5 text-sm tabular-nums text-muted-foreground">{diaMes(diaLisboa(l.quando))}, {horaLisboa(l.quando)}</time>
            </li>
          ))}
        </ol>
      )}
    </MaisDetalhes>
  );
}
