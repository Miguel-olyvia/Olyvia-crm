// 2/12 (Rúben, Schroeder 1050: «no 3D queremos ter detalhado na planta da casa: um clique e ver os serviços por lista de ordem do que vai
// ocorrer naquela área»). Na casa toda, a área destacada mostra as tarefas do plano que se fazem nela, pela ordem em que acontecem: as
// escolhidas no detalhe da tarefa («Onde se faz») e as que dizem a área no nome. Com as datas, quem faz e as horas nessa área.
// 2/12 (Rúben: «ver o detalhe, drop down das tarefas, microtarefas, etc.»): cada tarefa abre-se e mostra as microtarefas desta área,
// quem as faz, as horas e o dia de cada uma.
import { useState } from "react";
import { CheckCircle2, ChevronDown, Clock, Hourglass, ListOrdered, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { TECS, nfmt, type Estado, type Plano, type Tarefa } from "../motor";
import { COR_FASE } from "../fasesObra";
import { rotuloDia } from "../preparacaoObra";
import { diasDasMicro, duracaoDaMicro, listaMicro, type Micro } from "../microtarefas";
import { nomeDaTarefa } from "../estudioObra/planoVivo";
import { divisaoNoNome } from "../divisoesNegocio";
import { tarefasDaArea } from "./areasDaTarefa";

const mesma = (a: string, b: string) => a.toLocaleLowerCase("pt-PT") === b.toLocaleLowerCase("pt-PT");
const primeiro = (id: string | null | undefined) => TECS.find((x) => x.id === id)?.n.split(" ")[0];

/** As microtarefas da tarefa que se fazem nesta área: as da divisão (repartidas) ou, numa tarefa só desta área, a lista toda. */
function microsDaArea(t: Tarefa, area: string, S?: Estado | null, p?: Plano): Micro[] {
  let L: Micro[] = [];
  try { L = S ? listaMicro(t, S, p) : [...(t.micro ?? [])]; } catch { L = [...(t.micro ?? [])]; }
  if (L.some((m) => m.area)) return L.filter((m) => m.area && mesma(m.area, area));
  const soEsta = (t.areas?.length ?? 0) <= 1 || !!divisaoNoNome(t.nome);
  return soEsta ? L : [];
}

export function TarefasDaArea({ p, area, S }: { p: Plano; area: string; S?: Estado | null }) {
  const L = tarefasDaArea(p, area);
  const [abertas, setAbertas] = useState<ReadonlySet<number>>(new Set());
  const trocar = (ti: number) => setAbertas((A) => { const n = new Set(A); if (n.has(ti)) n.delete(ti); else n.add(ti); return n; });
  return (
    <section aria-label={`O que se faz em ${area}, por ordem`} className="rounded-xl border border-border bg-card p-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold"><ListOrdered className="h-4 w-4 text-primary" aria-hidden="true" />O que se faz em {area}, por ordem</h3>
      {L.length ? (
        <ol className="mt-2 space-y-1.5">
          {L.map(({ t, ti }, i) => {
            const a = t.areas?.find((x) => mesma(x.nome, area));
            const feita = t.exec?.estado === "feita" || t.exec?.estado === "validada";
            const quem = TECS.find((x) => x.id === t.tec)?.n;
            const cor = COR_FASE[t.fase ?? 1], on = abertas.has(ti);
            const M = microsDaArea(t, area, S, p), dias = M.length ? diasDasMicro(t, M) : null;
            const hM = M.reduce((s, m) => s + (m.h ?? 0), 0);
            const gente = [...new Set([t.tec, ...M.flatMap((m) => m.tecs ?? [])].filter(Boolean))].map(primeiro).filter(Boolean);
            return (
              <li key={ti} className={cn("overflow-hidden rounded-lg bg-muted/40", on && "ring-1 ring-border")}>
                <button type="button" aria-expanded={on} onClick={() => trocar(ti)} className="flex w-full items-start gap-2.5 px-2.5 py-2 text-left hover:bg-muted/70">
                  <span aria-hidden="true" className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold text-white" style={{ background: cor }}>
                    {feita ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-snug" title={t.nome}>{nomeDaTarefa(t)}{feita && <span className="sr-only"> (feita)</span>}</span>
                    <span className="block text-xs tabular-nums text-muted-foreground">
                      {rotuloDia(p, t.dia)}{t.dur > 1 ? ` a ${rotuloDia(p, t.dia + t.dur - 1)}` : ""} · Fase {t.fase ?? 1}{quem ? ` · ${quem}` : ""}
                      {a?.h != null ? ` · ${nfmt(a.h)} h aqui` : ""}{a?.m2 != null ? ` · ${nfmt(a.m2)} m²` : ""}
                    </span>
                    {a?.nota && <span className="block text-xs text-muted-foreground">{a.nota}</span>}
                  </span>
                  <span className="mt-0.5 flex shrink-0 items-center gap-1 text-xs font-medium tabular-nums text-muted-foreground">
                    {M.length > 0 && <span>{M.length} microtarefas</span>}
                    <ChevronDown className={cn("h-4 w-4 transition-transform", !on && "-rotate-90")} aria-hidden="true" />
                  </span>
                </button>
                {on && (
                  <div className="space-y-2 border-t border-border bg-card px-3 py-2.5">
                    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{nfmt(t.h)} h na tarefa{hM > 0 ? `, ${nfmt(Math.round(hM * 10) / 10)} h em ${area}` : ""}</span>
                      {gente.length > 0 && <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" aria-hidden="true" />{gente.join(", ")}</span>}
                      {t.areas && t.areas.length > 1 && <span>Também em {t.areas.filter((x) => !mesma(x.nome, area)).map((x) => x.nome).join(", ")}</span>}
                    </p>
                    {M.length ? (
                      <ol className="divide-y divide-border/70 rounded-md border border-border/70">
                        {M.map((m, j) => {
                          const h = duracaoDaMicro(m), dia = dias?.get(m.id), por = (m.tecs ?? []).map(primeiro).filter(Boolean).join(", ");
                          return (
                            <li key={m.id} className="flex items-start gap-2 px-2.5 py-1.5">
                              <span aria-hidden="true" className="mt-0.5 w-5 shrink-0 text-right text-[11px] font-semibold tabular-nums text-muted-foreground">{j + 1}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[13px] leading-snug">{m.n}</span>
                                <span className="block text-[11px] tabular-nums text-muted-foreground">
                                  {dia != null ? rotuloDia(p, t.dia + dia) : ""}{h > 0 ? ` · ${nfmt(Math.round(h * 100) / 100)} h` : ""}{por ? ` · ${por}` : ""}
                                  {m.dias ? <> · <Hourglass className="inline h-3 w-3" aria-hidden="true" /> espera {m.dias} {m.dias === 1 ? "dia" : "dias"}</> : null}
                                </span>
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                    ) : <p className="text-xs text-muted-foreground">Sem microtarefas nesta área. No Gantt, abra a tarefa e escolha as divisões em «Onde se faz».</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      ) : <p className="mt-1 text-sm text-muted-foreground">Ainda nenhuma tarefa diz esta área. No Gantt, abra uma tarefa e escolha as áreas em «Onde se faz».</p>}
    </section>
  );
}
