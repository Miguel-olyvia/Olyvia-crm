// 26/11 (plano «Obra Viva», etapa 5; Rúben: «a plataforma tem de aprender com tudo, e crescer»). O que a Olyvia aprendeu com as obras
// da empresa (aprendizagemMotor.ts): as lições que já entram sozinhas nos planos novos, as que ainda estão a aprender, o que muda neste
// plano por causa delas, as horas que o Catálogo devia ter (proposta: mudam o preço) e o erro do motor obra a obra.
// 14/12 (Rúben: «tudo o que vir a partir daqui devia estar numa dropdown que diz aprendizagem, e o conteúdo estar muito melhor formatado e
// bonito»): uma secção «Aprendizagem» fechada por omissão (lembrada no browser, como as do painel da tarefa), com o resumo numa linha; lá
// dentro, os números em cartões, a forma do plano por tarefa com etiquetas e o estado de cada lição. O conteúdo só se calcula aberto.
import { useMemo, type ReactNode } from "react";
import { Brain, Check, ChevronDown, Hourglass, UserCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Estado, Negocio, Tarefa } from "../motor";
import { MIN_OBRAS, aprender, tendenciaDoErro, type Aprendizagem, type Licao } from "../aprendizagemMotor";
import { aprenderPlanos, type LicaoPlano } from "../aprendizagemPlano";
import { SecaoTarefa } from "../estudioPlano/SecaoTarefa";
import { detalheMicro } from "../microtarefas";
import { lerLicao, resumoAprendizagem, type EtiquetaLicao } from "./aprendizagemVista";

const pct = (n: number) => `${Math.round(n * 100)}%`;
const vezes = (n: number) => `${n.toLocaleString("pt-PT", { maximumFractionDigits: 2 })}×`;
const dias = (n: number) => `${n.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} ${n === 1 ? "dia" : "dias"}`;
const obras = (n: number) => `${n} ${n === 1 ? "obra" : "obras"}`;

function estadoLicao(l: Licao): string {
  if (l.aplica) return "entra sozinha nos planos novos";
  if (l.obras < MIN_OBRAS) return `a aprender (${l.obras} de ${MIN_OBRAS} obras)`;
  return "o motor já acerta";
}

type Estado3 = "entra" | "aprender" | "aprendido" | "registado" | "gestora";
const ESTADO: Record<Estado3, { rot: string; cls: string; Icone: typeof Check }> = {
  entra: { rot: "entra nos planos novos", cls: "bg-success/10 text-success", Icone: Check },
  aprendido: { rot: "aprendido", cls: "bg-success/10 text-success", Icone: Check },
  aprender: { rot: "a aprender", cls: "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200", Icone: Hourglass },
  registado: { rot: "fica registado", cls: "bg-muted text-muted-foreground", Icone: Check },
  gestora: { rot: "da gestora, a confirmar", cls: "bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200", Icone: UserCheck },
};
function EtiquetaEstado({ e }: { e: Estado3 }) {
  const x = ESTADO[e];
  return <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", x.cls)}><x.Icone className="h-3 w-3" aria-hidden="true" />{x.rot}</span>;
}
const Etiqueta = ({ children }: { children: ReactNode }) => <span className="inline-flex items-center rounded-full bg-card px-2 py-0.5 text-xs text-foreground">{children}</span>;

const estadoDoPlano = (x: LicaoPlano): Estado3 => (x.aplica ? "entra" : x.tipo === "divisoes" || x.tipo === "divisaoMicro" ? "registado" : "aprender");

export function AprendizagemOlyvia({ S, d }: { S: Estado; d: Negocio }) {
  // as obras todas da empresa (menos esta): é o que o motor usa quando gera um plano novo
  const A = useMemo(() => { try { return aprender(S.deals ?? [], d.id); } catch { return null; } }, [S.deals, d.id, S.deals?.length]);
  if (!A) return null;
  const L = [...A.licoes.values()];
  const valem = L.filter((x) => x.aplica).length;
  const ultimo = A.erros[A.erros.length - 1];
  const resumo = resumoAprendizagem({ observacoes: A.observacoes, licoes: L.length, valem, erro: ultimo ? ultimo.erroDias : null });
  return (
    <SecaoTarefa id="aprendizagem" grande preguicosa titulo="Aprendizagem" icone={<Brain />} resumo={resumo} className="rounded-3xl cartao px-4 sm:px-5">
      <ConteudoAprendizagem S={S} d={d} A={A} />
    </SecaoTarefa>
  );
}

function ConteudoAprendizagem({ S, d, A }: { S: Estado; d: Negocio; A: Aprendizagem }) {
  // 2/12 (Rúben: «tudo o que se altera no plano tem de ser aprendido»): a forma do plano (microtarefas, preparação, serviços juntos)
  const LP = useMemo(() => { try { return aprenderPlanos(S.deals ?? [], S, d.id); } catch { return []; } }, [S, S.deals, d.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const comLicoes = (d.obra.plano?.tasks ?? []).filter((t) => t.licoes?.length);
  const L = [...A.licoes.values()].sort((a, b) => Number(b.aplica) - Number(a.aplica) || b.obras - a.obras || Math.abs(b.razao - 1) - Math.abs(a.razao - 1));
  const valem = L.filter((x) => x.aplica).length;
  const neste = (d.obra.plano?.tasks ?? []).filter((t) => t.aprendido);
  const ultimo = A.erros[A.erros.length - 1], tend = tendenciaDoErro(A.erros);
  const nObras = new Set(A.erros.map((e) => e.negocio)).size;
  const numeros: { v: string; rot: string }[] = [
    { v: String(A.observacoes), rot: A.observacoes === 1 ? "tarefa aprendida" : "tarefas aprendidas" },
    { v: String(valem), rot: valem === 1 ? "lição já entra sozinha" : "lições já entram sozinhas" },
    { v: String(L.length - valem), rot: "ainda a aprender" },
    { v: ultimo ? pct(ultimo.erroDias) : "—", rot: "erro nos dias, última obra" },
  ];
  const gerais = LP.filter((x) => !x.tarefa), porTarefa = [...new Set(LP.filter((x) => x.tarefa).map((x) => x.tarefa!))];
  return (
    <div className="space-y-5">
      {/* os números, em cartões */}
      <ul aria-label="A aprendizagem em números" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {numeros.map((n) => (
          <li key={n.rot} className="rounded-2xl bg-muted/40 p-3">
            <span className="block text-2xl font-semibold tabular-nums">{n.v}</span>
            <span className="block text-xs text-muted-foreground">{n.rot}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">
        {L.length ? "Só muda os dias do calendário. As horas e o preço ficam os do orçamento, e o gestor valida o plano antes da obra." : "Ainda sem obras acabadas. Cada tarefa feita e cada plano validado ensinam o plano seguinte."}
        {tend ? ` O erro desceu de ${pct(tend.antes)} nas primeiras obras para ${pct(tend.agora)} nas últimas.` : ""}
      </p>

      {neste.length > 0 && (
        <Bloco titulo="Neste plano">
          <ul className="space-y-1.5">
            {neste.map((t, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-muted/40 px-3 py-2">
                <span className="min-w-0 flex-1 basis-40 text-[15px] font-medium">{t.nome}</span>
                <Etiqueta>{dias(t.dias ?? t.dur)} em vez de {dias(t.aprendido!.base)}</Etiqueta>
                <Etiqueta>{obras(t.aprendido!.obras)}</Etiqueta>
              </li>
            ))}
          </ul>
        </Bloco>
      )}

      {comLicoes.length > 0 && (
        <Bloco titulo="A forma deste plano" sub="O que este plano já trouxe das outras obras, tarefa a tarefa.">
          <ul className="space-y-1.5">
            {comLicoes.map((t, i) => <TarefaComLicoes key={i} t={t} />)}
          </ul>
        </Bloco>
      )}

      {LP.length > 0 && (
        <Bloco titulo="Como o plano se monta" sub="O que os gestores mudam nos planos. O que vale entra sozinho nos planos novos; nas obras já planeadas, propõe-se no painel da tarefa.">
          {gerais.length > 0 && (
            <ul className="space-y-1.5">
              {gerais.map((x) => <LicaoDoPlano key={x.k} x={x} />)}
            </ul>
          )}
          {porTarefa.length > 0 && (
            <ul className="space-y-1.5">
              {porTarefa.map((nome) => {
                const G = LP.filter((x) => x.tarefa === nome), v = G.filter((x) => x.aplica).length;
                return (
                  <li key={nome}>
                    <details className="group rounded-xl bg-muted/40">
                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-1.5 text-[15px]">
                        <span className="min-w-0 flex-1 font-medium">{nome}</span>
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums", v ? "bg-success/10 text-success" : "bg-muted text-muted-foreground")}>{v} de {G.length} {G.length === 1 ? "entra" : "entram"}</span>
                        <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                      </summary>
                      <ul className="space-y-1.5 px-3 pb-3">
                        {G.map((x) => <LicaoDoPlano key={x.k} x={x} dentro />)}
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </Bloco>
      )}

      {(L.length > 0 || A.catalogo.length > 0 || A.erros.length > 0) && (
        <details className="group rounded-2xl bg-muted/40">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-[15px] font-medium">
            As lições, o Catálogo e o erro do motor
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="space-y-4 px-3 pb-3">
            {L.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] border-collapse text-left text-[14px]">
                  <caption className="sr-only">As lições por tarefa</caption>
                  <thead><tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="py-1.5 pr-3 font-medium">Tarefa</th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">Dias reais face ao previsto</th>
                    <th scope="col" className="py-1.5 pr-3 font-medium">Obras</th>
                    <th scope="col" className="py-1.5 font-medium">Estado</th>
                  </tr></thead>
                  <tbody>
                    {L.slice(0, 12).map((l) => (
                      <tr key={l.chave} className="border-b border-border/60 last:border-0">
                        <td className="py-1.5 pr-3">{l.nome}</td>
                        <td className="py-1.5 pr-3 tabular-nums">{vezes(l.razao)}</td>
                        <td className="py-1.5 pr-3 tabular-nums">{l.obras}</td>
                        <td className={l.aplica ? "py-1.5 font-medium text-success" : "py-1.5 text-muted-foreground"}>{estadoLicao(l)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {A.catalogo.length > 0 && (
              <div className="space-y-1">
                <h4 className="text-[15px] font-semibold">Para o Catálogo</h4>
                <p className="text-sm text-muted-foreground">As horas mudam o preço dos próximos orçamentos: decide quem gere o Catálogo.</p>
                <ul className="space-y-1 text-[15px]">
                  {A.catalogo.slice(0, 8).map((c) => (
                    <li key={c.chave}><b className="font-medium">{c.nome}</b>: {c.reais} h feitas para {c.previstas} h previstas <span className="text-muted-foreground">({vezes(c.razao)}, {obras(c.obras)})</span></li>
                  ))}
                </ul>
              </div>
            )}
            {A.erros.length > 0 && (
              <div className="space-y-1">
                <h4 className="text-[15px] font-semibold">O erro do motor, obra a obra</h4>
                <ul className="space-y-1 text-[15px]">
                  {A.erros.slice(-8).map((e) => (
                    <li key={e.negocio}>{e.nome}{e.inicio ? ` · ${e.inicio.split("-").reverse().join("/")}` : ""}: {pct(e.erroDias)} nos dias{e.erroHoras != null ? `, ${pct(e.erroHoras)} nas horas` : ""} <span className="text-muted-foreground">({e.tarefas} {e.tarefas === 1 ? "tarefa" : "tarefas"}{e.comLicoes ? ", plano com lições" : ""})</span></li>
                  ))}
                </ul>
                <p className="text-sm text-muted-foreground">Medido em {obras(nObras)} com tarefas acabadas.</p>
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

function Bloco({ titulo, sub, children }: { titulo: string; sub?: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div>
        <h3 className="text-[15px] font-semibold">{titulo}</h3>
        {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

/** Uma tarefa deste plano com as lições que trouxe: o nome, as etiquetas e o estado; os pontos abrem-se. */
function TarefaComLicoes({ t }: { t: Tarefa }) {
  const nome = t.nomeObra ?? t.nome;
  const E: EtiquetaLicao[] = (t.licoes ?? []).map((s) => lerLicao(s, nome));
  const gestora = E.some((x) => x.estado === "gestora");
  const comPontos = E.filter((x) => x.pontos);
  const pontosDe = (micro: string) => { const m = (t.micro ?? []).find((x) => x.n === micro); return m ? detalheMicro(m).det : []; };
  return (
    <li className="rounded-xl bg-muted/40 px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 flex-1 basis-40 text-[15px] font-medium">{nome}</span>
        <EtiquetaEstado e={gestora ? "gestora" : "aprendido"} />
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {E.filter((x) => !x.pontos).map((x, i) => <Etiqueta key={i}>{x.texto}{x.obras ? ` · ${obras(x.obras)}` : ""}</Etiqueta>)}
      </div>
      {comPontos.length > 0 && (
        <details className="group mt-1.5">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-primary">
            {comPontos.reduce((a, x) => a + x.pontos!.n, 0)} pontos aprendidos<ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="space-y-2 pb-1">
            {comPontos.map((x) => {
              const P = pontosDe(x.pontos!.micro);
              return (
                <div key={x.pontos!.micro}>
                  <p className="text-sm font-medium">{x.pontos!.micro}</p>
                  {P.length ? <ul className="ml-4 list-disc text-sm text-muted-foreground">{P.map((p, k) => <li key={k}>{p}</li>)}</ul>
                    : <p className="text-sm text-muted-foreground">{x.texto}</p>}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </li>
  );
}

/** Uma lição da montagem do plano: o texto, de quantas obras veio e o estado. */
function LicaoDoPlano({ x, dentro = false }: { x: LicaoPlano; dentro?: boolean }) {
  return (
    <li className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", !dentro && "rounded-xl bg-muted/40 px-3 py-2")}>
      <span className="min-w-0 flex-1 basis-48 text-sm">{x.texto}</span>
      <span className="flex shrink-0 flex-wrap gap-1.5">
        <Etiqueta>{obras(x.obras.length)}{x.contra > 0 ? ` · ${x.contra} contra` : ""}</Etiqueta>
        <EtiquetaEstado e={estadoDoPlano(x)} />
      </span>
    </li>
  );
}
