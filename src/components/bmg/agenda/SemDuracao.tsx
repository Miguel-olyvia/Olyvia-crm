// BMG-Services (23/12): as tarefas sem duração desta semana, para preencher depressa: um toque em «1h» grava. Cada limpeza aparece uma vez
// (a duração vale para toda a série). Grava pelo mesmo caminho do arrastar (bmg_mover_bloco), por isso também se desfaz.
import { Clock3, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { BlocoAgendaF4 } from "@/hooks/bmg/tiposF4";
import { DURACOES_RAPIDAS, textoDuracao, textoSemDuracao } from "../duracao";
import { ROTULO_TIPO_BLOCO } from "../equipas/regrasEquipas";
import { criarMovimento, edicaoBloco, semDuracao, type Movimento } from "./regrasGantt";

/** Uma entrada por tarefa (não por dia), por edifício e título. */
export function tarefasSemDuracao(blocos: readonly BlocoAgendaF4[]): BlocoAgendaF4[] {
  const m = new Map<string, BlocoAgendaF4>();
  for (const b of blocos) if (semDuracao(b) && !m.has(`${b.tipo}|${b.ref_id}`)) m.set(`${b.tipo}|${b.ref_id}`, b);
  return [...m.values()].sort((a, b) => (a.edificio_nome ?? "").localeCompare(b.edificio_nome ?? "", "pt") || a.titulo.localeCompare(b.titulo, "pt"));
}

export function ListaSemDuracao({ tarefas, nomeDe, aoMover, aoFechar }: {
  tarefas: readonly BlocoAgendaF4[]; nomeDe: ReadonlyMap<string, string>; aoMover: (m: Movimento) => void; aoFechar: () => void;
}) {
  return (
    <section className="bmg-painel p-3" aria-label="Tarefas sem duração" data-testid="agenda-sem-duracao">
      <header className="mb-2 flex items-start gap-2 px-1">
        <Clock3 className="mt-0.5 h-4 w-4 flex-none text-[color:var(--bmg-a-t)]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{tarefas.length ? textoSemDuracao(tarefas.length) : "Todas as tarefas desta vista já têm duração."}</h2>
          {tarefas.length ? <p className="text-xs text-muted-foreground">Escolha quanto demora cada uma: fica logo gravado. Numa limpeza vale para toda a série.</p> : null}
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={aoFechar} aria-label="Fechar as tarefas sem duração"><X className="h-4 w-4" aria-hidden="true" /></Button>
      </header>
      <ul className="grid max-h-[320px] gap-1 overflow-y-auto">
        {tarefas.map((b) => {
          const pode = edicaoBloco(b).horas;
          return (
            <li key={`${b.tipo}|${b.ref_id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl px-2 py-1.5 hover:bg-[color:var(--bmg-linha-hover)]">
              <span className="min-w-[220px] flex-1">
                <b className="block text-sm font-semibold leading-tight">{b.titulo}</b>
                <small className="block text-xs text-muted-foreground">{[b.edificio_nome, b.espaco, ROTULO_TIPO_BLOCO[b.tipo], b.pessoa_id ? nomeDe.get(b.pessoa_id) : null].filter(Boolean).join(" · ")}</small>
              </span>
              {pode ? (
                <span className="flex flex-wrap gap-1" role="group" aria-label={`Duração de ${b.titulo}`}>
                  {DURACOES_RAPIDAS.map((d) => (
                    <button key={d} type="button" onClick={() => { const m = criarMovimento(b, { duracao: d }, "serie"); if (m) aoMover(m); }}
                      className="h-7 rounded-full border border-input bg-background px-2.5 text-xs font-semibold tabular-nums hover:border-[color:var(--bmg-a)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]">
                      {textoDuracao(d)}
                    </button>
                  ))}
                </span>
              ) : <span className="text-xs text-muted-foreground">Sem permissão para mudar</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
