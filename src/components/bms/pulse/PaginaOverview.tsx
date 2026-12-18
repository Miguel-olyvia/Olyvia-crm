// BMLar Beta (18/12/2026): o Overview (especificação, secção 11.4). Substitui o ecrã «Técnicos» da Mudelar.
// Os técnicos (a mãe vê os das três filhas, por empresa; uma filha os seus): o que está a fazer agora e onde fez check-in. Refaz de
// 30 em 30 segundos. Escolher um técnico (`?tec=`) mostra o Pulse dele: no computador numa moldura de telemóvel ao lado da lista,
// no telemóvel em ecrã inteiro com «Voltar».
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, MapPin, X } from "lucide-react";
import { useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useAgora, useEdificiosPorId } from "@/hooks/bms/usePulseBms";
import type { EstadoTarefa, Tarefa, TecnicoBeta } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { Cabecalho, Carregando, Chip, ErroLeitura, Etiqueta, Vazio } from "../pecas";
import { Pulse } from "./Pulse";
import { FUSO, chaveDia, horaLisboa, intervaloDias, noIntervalo, oQueEstaAFazer, textoDistanciaCheckin, ultimoCheckin } from "./regrasPulse";

/** «17 de dezembro» (Lisboa). */
const dataSemDiaSemana = (iso: string) => new Intl.DateTimeFormat("pt-PT", { timeZone: FUSO, day: "numeric", month: "long" }).format(new Date(iso));

const ESTADOS_EM_CURSO: readonly EstadoTarefa[] = ["em_curso"];
const ESTADOS_ATRASADAS: readonly EstadoTarefa[] = ["atribuida"];
const REFAZER_MS = 30_000;

export function PaginaOverview() {
  const [params, setParams] = useSearchParams();
  const tec = params.get("tec");
  const agora = useAgora(REFAZER_MS);
  const dia = chaveDia(agora);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hoje = useMemo(() => intervaloDias(agora), [dia]);

  const tecnicos = useTecnicosBeta();
  const qHoje = useTarefas({ de: hoje.de, ate: hoje.ate }, { refazerMs: REFAZER_MS });
  const qAbertas = useTarefas({ estados: ESTADOS_EM_CURSO }, { refazerMs: REFAZER_MS });
  // as atribuídas de dias anteriores que ficaram sem check-in: sem elas o técnico aparecia como «sem tarefas» (igual ao Pulse)
  const qAtrasadas = useTarefas({ ate: hoje.de, estados: ESTADOS_ATRASADAS }, { refazerMs: REFAZER_MS });

  const porTecnico = useMemo(() => {
    const unicas = new Map<string, Tarefa>();
    for (const t of [...(qHoje.data ?? []), ...(qAbertas.data ?? []), ...(qAtrasadas.data ?? [])]) if (t.tecnico_pessoa_id) unicas.set(t.id, t);
    const mapa = new Map<string, Tarefa[]>();
    for (const t of unicas.values()) mapa.set(t.tecnico_pessoa_id!, [...(mapa.get(t.tecnico_pessoa_id!) ?? []), t]);
    return mapa;
  }, [qHoje.data, qAbertas.data, qAtrasadas.data]);
  const edificios = useEdificiosPorId([...porTecnico.values()].flat().map((t) => t.edificio_id));

  const grupos = useMemo(() => {
    const g = new Map<string, TecnicoBeta[]>();
    for (const t of tecnicos.data ?? []) g.set(t.empresa_nome, [...(g.get(t.empresa_nome) ?? []), t]);
    return [...g.entries()];
  }, [tecnicos.data]);
  const escolhido = tecnicos.data?.find((t) => t.pessoa_id === tec) ?? null;

  const escolher = (id: string | null) => {
    const p = new URLSearchParams(params);
    p.delete("tarefa");
    if (id) p.set("tec", id);
    else p.delete("tec");
    setParams(p);
  };

  const nomeEdificio = (id: string) => edificios.data?.get(id)?.nome ?? "Edifício";
  const erro = tecnicos.error ?? qHoje.error ?? qAbertas.error ?? qAtrasadas.error;

  return (
    <div className="lg:flex lg:items-start lg:gap-6">
      <div className={cn("min-w-0 flex-1 space-y-8", tec && "hidden lg:block")}>
        <Cabecalho
          etiqueta="Overview · técnicos"
          titulo="Overview"
          descricao="O que cada técnico está a fazer agora e onde fez check-in. Atualiza sozinho de 30 em 30 segundos. Escolha um técnico para ver o ecrã desse técnico."
        />
        {tecnicos.isLoading || qHoje.isLoading || qAbertas.isLoading || qAtrasadas.isLoading ? <Carregando /> : erro ? <ErroLeitura erro={erro} /> : grupos.length === 0 ? (
          <Vazio titulo="Sem técnicos." texto="Não há técnicos com a função de técnico nas empresas que esta conta vê." />
        ) : (
          grupos.map(([empresa, lista]) => (
            <section key={empresa} aria-label={empresa} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-foreground pb-2">
                <h2 className="text-2xl font-semibold">{empresa}</h2>
                <Etiqueta>{`${lista.length} técnico${lista.length === 1 ? "" : "s"}`}</Etiqueta>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {lista.map((t) => {
                  const tarefas = porTecnico.get(t.pessoa_id) ?? [];
                  const ag = oQueEstaAFazer(tarefas, agora);
                  const ci = ultimoCheckin(tarefas);
                  const deHoje = tarefas.filter((x) => noIntervalo(x, hoje.de, hoje.ate));
                  const feitas = deHoje.filter((x) => x.estado === "concluida").length;
                  const ativo = t.pessoa_id === tec;
                  return (
                    <li key={t.pessoa_id}>
                      <button
                        type="button"
                        aria-pressed={ativo}
                        onClick={() => escolher(t.pessoa_id)}
                        className={cn(
                          "flex h-full min-h-11 w-full flex-col items-start gap-2 border bg-card p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary",
                          ativo ? "border-primary" : "border-border hover:border-foreground/40",
                        )}
                      >
                        <span className="w-full">
                          <span className="block break-words font-semibold">{t.nome}</span>
                          <span className="block break-words text-sm text-muted-foreground">
                            {[t.empresa_nome, t.oficios.length ? t.oficios.join(", ") : null].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="block w-full text-sm">
                          {ag.tipo === "em_curso" ? (
                            <>
                              <Chip tom="azul">Em curso</Chip>{" "}
                              <span className="break-words font-medium">{ag.tarefa.titulo}</span>
                              <span className="block break-words text-muted-foreground">
                                {nomeEdificio(ag.tarefa.edificio_id)}
                                {ag.tarefa.checkin_em ? `, desde as ${horaLisboa(ag.tarefa.checkin_em)}` : ""}
                              </span>
                            </>
                          ) : ag.tipo === "atrasada" ? (
                            <>
                              <Chip tom="alerta">
                                {chaveDia(ag.tarefa.inicio_previsto) === dia ? `Atrasada desde as ${horaLisboa(ag.tarefa.inicio_previsto)}` : `Atrasada desde ${dataSemDiaSemana(ag.tarefa.inicio_previsto)}`}
                              </Chip>{" "}
                              <span className="break-words font-medium">{ag.tarefa.titulo}</span>
                              <span className="block break-words text-muted-foreground">{nomeEdificio(ag.tarefa.edificio_id)}</span>
                            </>
                          ) : ag.tipo === "proxima" ? (
                            <>
                              <Chip>Próxima às {horaLisboa(ag.tarefa.inicio_previsto)}</Chip>{" "}
                              <span className="break-words font-medium">{ag.tarefa.titulo}</span>
                              <span className="block break-words text-muted-foreground">{nomeEdificio(ag.tarefa.edificio_id)}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">{deHoje.length ? "Sem mais tarefas hoje." : "Sem tarefas hoje."}</span>
                          )}
                        </span>
                        <span className="flex w-full items-start gap-1.5 border-t border-border pt-2 text-sm text-muted-foreground">
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="break-words">
                            {ci?.checkin_em
                              ? `Check-in em ${nomeEdificio(ci.edificio_id)} às ${horaLisboa(ci.checkin_em)}${textoDistanciaCheckin(ci.checkin_distancia_m) ? `, ${textoDistanciaCheckin(ci.checkin_distancia_m)}` : ""}`
                              : "Sem check-in hoje."}
                          </span>
                        </span>
                        {deHoje.length ? <span className="text-xs text-muted-foreground">{`Hoje: ${feitas} de ${deHoje.length} concluída${deHoje.length === 1 ? "" : "s"}`}</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      {tec ? (
        <aside aria-label={`Ecrã de ${escolhido?.nome ?? "técnico"}`} className="lg:sticky lg:top-4 lg:w-[395px] lg:shrink-0">
          <div className="flex items-center justify-between gap-2 pb-2">
            <button type="button" onClick={() => escolher(null)} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary lg:hidden">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Voltar
            </button>
            <p className="hidden min-w-0 truncate text-sm text-muted-foreground lg:block">Ecrã de {escolhido?.nome ?? "técnico"}</p>
            <button
              type="button"
              aria-label="Fechar o ecrã do técnico"
              onClick={() => escolher(null)}
              className="hidden h-11 w-11 items-center justify-center text-muted-foreground hover:text-foreground lg:inline-flex"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          {/* no computador: moldura de telemóvel com 375 px úteis; a barra de ação do Pulse fica presa ao fundo da moldura */}
          <div className="-mx-4 bg-background lg:mx-0 lg:h-[780px] lg:max-h-[calc(100dvh-5rem)] lg:overflow-y-auto lg:overscroll-contain lg:rounded-[2rem] lg:border-[10px] lg:border-foreground">
            <Pulse key={tec} pessoaId={tec} emMoldura />
          </div>
        </aside>
      ) : null}
    </div>
  );
}
