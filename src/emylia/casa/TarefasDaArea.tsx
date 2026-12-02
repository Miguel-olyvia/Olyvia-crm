// 2/12 (Rúben, Schroeder 1050: «no 3D queremos ter detalhado na planta da casa: um clique e ver os serviços por lista de ordem do que vai
// ocorrer naquela área»). Na casa toda, a área destacada mostra as tarefas do plano que se fazem nela, pela ordem em que acontecem: as
// escolhidas no detalhe da tarefa («Onde se faz») e as que dizem a área no nome. Com as datas, quem faz e as horas nessa área.
import { CheckCircle2, ListOrdered } from "lucide-react";
import { TECS, nfmt, type Plano } from "../motor";
import { COR_FASE } from "../fasesObra";
import { rotuloDia } from "../preparacaoObra";
import { tarefasDaArea } from "./areasDaTarefa";

export function TarefasDaArea({ p, area }: { p: Plano; area: string }) {
  const L = tarefasDaArea(p, area);
  return (
    <section aria-label={`O que se faz em ${area}, por ordem`} className="rounded-xl border border-border bg-card p-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold"><ListOrdered className="h-4 w-4 text-primary" aria-hidden="true" />O que se faz em {area}, por ordem</h3>
      {L.length ? (
        <ol className="mt-2 space-y-1.5">
          {L.map(({ t, ti }, i) => {
            const a = t.areas?.find((x) => x.nome.toLocaleLowerCase("pt-PT") === area.toLocaleLowerCase("pt-PT"));
            const feita = t.exec?.estado === "feita" || t.exec?.estado === "validada";
            const quem = TECS.find((x) => x.id === t.tec)?.n;
            return (
              <li key={ti} className="flex items-start gap-2.5 rounded-lg bg-muted/40 px-2.5 py-2">
                <span aria-hidden="true" className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold text-white" style={{ background: COR_FASE[t.fase ?? 1] }}>
                  {feita ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium leading-snug">{t.nomeObra ?? t.nome}{feita && <span className="sr-only"> (feita)</span>}</span>
                  <span className="block text-xs tabular-nums text-muted-foreground">
                    {rotuloDia(p, t.dia)}{t.dur > 1 ? ` a ${rotuloDia(p, t.dia + t.dur - 1)}` : ""} · Fase {t.fase ?? 1}{quem ? ` · ${quem}` : ""}
                    {a?.h != null ? ` · ${nfmt(a.h)} h aqui` : ""}{a?.m2 != null ? ` · ${nfmt(a.m2)} m²` : ""}
                  </span>
                  {a?.nota && <span className="block text-xs text-muted-foreground">{a.nota}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      ) : <p className="mt-1 text-sm text-muted-foreground">Ainda nenhuma tarefa diz esta área. No Gantt, abra uma tarefa e escolha as áreas em «Onde se faz».</p>}
    </section>
  );
}
