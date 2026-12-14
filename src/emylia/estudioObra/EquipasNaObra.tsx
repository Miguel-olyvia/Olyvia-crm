// 27/11 (Rúben: «precisamos de ter equipas já pré-customizadas, e não técnicos isolados; uma área dentro do estúdio para customizar equipas
// e associar à obra; e nas equipas permitir criar novos perfis, que gera novas contas logo, porque podemos ter subcontratados»).
// No separador Equipa do Estúdio da obra: as equipas da empresa (as mesmas da área «Equipas de obra»: neg_equipas_ler/guardar), quem está
// em cada uma e se está livre nos dias desta obra; «Trazer para esta obra» passa as tarefas por começar para os membros do ofício certo
// (A.associarEquipa, um só «anular»); criar e editar equipas aqui mesmo; e «Nova pessoa (subcontratado)» abre a ficha do RH, que cria a
// pessoa e, com «Criar e enviar convite», a conta dela.
import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { Check, CornerDownRight, KeyRound, Pencil, Plus, UserPlus, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { TECS, propostaDeEquipa, type Negocio } from "../motor";
import { podeNeg } from "../permissoes";
import { irPara } from "../urlNegocio";
import { orgDoModoReal } from "../acessosPortal";
import { ocupacaoDosTecnicos } from "../preparacaoObra";
import { arvoreDaEquipa, equipaDe, guardarEquipasObra, lerEquipasObra, porNaChefia, useEquipasObra, type EquipaObra } from "../equipa/equipasObra";
import { usarTecnicos, type FichaTecnico, funcaoNaObra } from "../equipa/tecnicos";
import { dataDoDia, estadoVivo, nomeNoPlano } from "./planoVivo";
import { isoDia } from "../planoObra";
import type { Ctx } from "../pecas";

// a ficha do RH só carrega quando se abre (é grande)
const NovaPessoaRh = lazy(() => import("./NovaPessoaNaObra"));
// 14/12 (Rúben: «ao clicar no pencil na equipa devia aparecer para criar novos users ou adicionar já existentes, mas num popup bonito»):
// o lápis da equipa e o lápis de cada pessoa abrem a janela da equipa (quem está, juntar quem já existe, criar novo, a ficha da pessoa)
const GerirEquipa = lazy(() => import("./GerirEquipa"));

const nomeDe = (id: string) => TECS.find((x) => x.id === id)?.n ?? id;
const oficioDe = (id: string) => TECS.find((x) => x.id === id)?.sk ?? "";
/** Todas as funções do técnico (as várias), para mostrar. */
const rotuloDe = (id: string) => funcaoNaObra(TECS.find((y) => y.id === id)); // 30/11: 3 ou mais ofícios = «Oficial de obra»

export function EquipasNaObra({ ctx, d, pedirEquipa = false, fecharPedido }: { ctx: Ctx; d: Negocio; pedirEquipa?: boolean; fecharPedido?: () => void }) {
  const { S, A, run } = ctx;
  const p = d.obra.plano!;
  const planeia = podeNeg(S.role, "obra.planear");
  const equipas = useEquipasObra();
  const ativas = equipas.filter((e) => e.ativa && e.membros.length);
  const [editar, setEditar] = useState<EquipaObra | "nova" | null>(null);
  // 30/11: a criação rápida também se abre de dentro de um responsável («técnico do Rafael»): a empresa e o responsável já vêm postos
  const [novaPessoa, setNovaPessoa] = useState<boolean | { empresa: string; chefe: string }>(false);
  // 30/11 (Rúben: «criar dentro do Rafael outros membros da sua equipa»): o responsável cujos técnicos se estão a escolher
  const [aChefia, setAChefia] = useState<{ equipa: string; chefe: string } | null>(null);
  const [erroChefia, setErroChefia] = useState<string | null>(null);
  const gravarChefia = async (e: EquipaObra, tec: string, chefe: string | null) => {
    setErroChefia(null);
    const org = orgDoModoReal();
    const erro = await guardarEquipasObra(org ? supabase : null, org, lerEquipasObra().map((x) => (x.id === e.id ? porNaChefia(x, tec, chefe) : x)));
    if (erro) setErroChefia(erro);
  };
  // 29/11 (Rúben: «poder editar novamente os técnicos (a ficha de skills)»); 14/12: a janela da equipa, aberta na equipa ou já na pessoa
  const [gerir, setGerir] = useState<{ equipa: string; pessoa?: string } | null>(null);
  // 28/11: a pessoa da criação rápida entra logo na lista dos técnicos (sem recarregar); a próxima leitura do Catálogo já a traz do RH
  const [, setNovos] = useState(0);
  const oficiosDoCatalogo = useMemo(() => (S.custos?.perfis ?? []).map((x) => ({ id: x.id, n: x.n })), [S.custos?.perfis]);
  const juntarTecnico = (t: FichaTecnico) => {
    const lista = [...(S.tecnicos ?? (TECS as FichaTecnico[])).filter((x) => x.id !== t.id), t];
    S.tecnicos = lista;
    usarTecnicos(lista);
    setNovos((n) => n + 1);
  };
  const fecharGerir = useCallback(() => setGerir(null), []);
  const criarOficio = (o: { id: string; n: string }) => { if (S.custos && !S.custos.perfis.some((x) => x.id === o.id)) S.custos.perfis.push({ id: o.id, n: o.n, salario: null }); };
  // a equipa escolhida para vir: mostra-se a proposta de distribuição antes de aplicar
  const [distribuir, setDistribuir] = useState<EquipaObra | null>(null);
  // os dias que faltam desta obra (de hoje ao fim), para dizer se a equipa está livre
  const diasObra = useMemo(() => {
    const hoje = p.estado === "em curso" ? p.dia : 0, fim = Math.max(hoje, ...p.tasks.map((t) => t.dia + t.dur));
    const out: string[] = [];
    for (let k = hoje; k < fim; k++) { const x = dataDoDia(p, k); if (x) out.push(isoDia(x)); }
    return out;
  }, [p]);
  const ocup = useMemo(() => ocupacaoDosTecnicos(S, d.id), [S, d.id, S.deals]); // eslint-disable-line react-hooks/exhaustive-deps
  const ocupados = (id: string) => diasObra.filter((iso) => ocup.get(id)?.has(iso) || TECS.find((x) => x.id === id)?.feriasDatas?.includes(iso)).length;
  const tarefasDe = (e: EquipaObra) => p.tasks.filter((t) => t.tec && e.membros.includes(t.tec) && estadoVivo(t, p) !== "validada").length;
  /** Um membro: o nome e a função; quem planeia toca e abre a pessoa na janela da equipa. */
  const chipMembro = (m: string, e: EquipaObra) => planeia ? (
    <button type="button" onClick={() => setGerir({ equipa: e.id, pessoa: m })} aria-label={`Editar o nome e as funções de ${nomeDe(m)}`}
      className="group inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs hover:border-primary/50 hover:bg-primary/[0.04]">
      {nomeDe(m)} <span className="text-muted-foreground">· {rotuloDe(m) || "sem ofício"}</span>
      <Pencil className="h-3 w-3 text-muted-foreground opacity-60 group-hover:opacity-100" aria-hidden="true" />
    </button>
  ) : <span className="inline-flex rounded-full border border-border px-2.5 py-1 text-xs">{nomeDe(m)} <span className="text-muted-foreground">· {rotuloDe(m) || "sem ofício"}</span></span>;

  return (
    <section aria-label="As equipas" className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><Users className="h-4 w-4 text-primary" aria-hidden="true" />As equipas</p>
          <p className="text-sm text-muted-foreground">Quem vai sempre junto. «Trazer para esta obra» passa as tarefas por começar para os membros do ofício certo.</p>
        </div>
        {planeia && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="min-h-10 rounded-full" onClick={() => setNovaPessoa(true)}><UserPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />Subcontratados</Button>
            {/* 4/12 (Rúben: «porque não temos a tab de equipas pronta a criar acessos à plataforma»): os acessos vivem em Equipas de obra */}
            <Button type="button" variant="outline" className="min-h-10 rounded-full" onClick={() => irPara("/equipas-obra#acessos")}><KeyRound className="mr-1.5 h-4 w-4" aria-hidden="true" />Acessos à Olyvia</Button>
            <Button type="button" className="min-h-10 rounded-full" onClick={() => setEditar("nova")}><Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Nova equipa</Button>
          </div>
        )}
      </div>

      {editar && <EditarEquipa equipa={editar === "nova" ? null : editar} fechar={() => setEditar(null)} />}

      {/* «Juntar uma equipa» (no cabeçalho do separador): escolher qual */}
      {pedirEquipa && !distribuir && (
        <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/[0.03] p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[15px] font-semibold">Que equipa vem para esta obra?</p>
            <button type="button" aria-label="Fechar" onClick={fecharPedido} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
          </div>
          {!ativas.length ? <p className="text-sm text-muted-foreground">Ainda não há equipas: crie uma com «Nova equipa».</p> : (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {ativas.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => setDistribuir(e)} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 text-left text-sm hover:border-primary">
                    <span className="min-w-0"><span className="block font-semibold">{e.nome}</span><span className="block truncate text-xs text-muted-foreground">{e.membros.map((m) => nomeDe(m).split(" ")[0]).join(", ")}</span></span>
                    <span className="text-xs text-primary">Ver a distribuição</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {distribuir && <DistribuirEquipa ctx={ctx} d={d} equipa={distribuir} fechar={() => { setDistribuir(null); fecharPedido?.(); }} />}

      {!ativas.length && !editar ? (
        <p className="rounded-xl bg-muted/40 px-4 py-3 text-sm text-muted-foreground">Ainda não há equipas. Crie a primeira com «Nova equipa»: um nome e quem vai sempre junto.</p>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {ativas.map((e) => {
            const n = tarefasDe(e), oc = e.membros.map((m) => ({ m, dias: ocupados(m) })), presos = oc.filter((x) => x.dias > 0);
            const reserva = !n && (d.obra.equipasReserva ?? []).includes(e.id);
            return (
              <li key={e.id} className={cn("rounded-xl border p-3", n || reserva ? "border-primary/40 bg-primary/[0.04]" : "border-border")}>
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold">{e.nome}{n > 0 && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">nesta obra · {n} {n === 1 ? "tarefa" : "tarefas"}</span>}{reserva && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">nesta obra · reserva</span>}</p>
                    <p className={cn("text-xs", presos.length ? "text-amber-800 dark:text-amber-300" : "text-success")}>
                      {presos.length ? presos.map((x) => `${nomeDe(x.m).split(" ")[0]} ocupado ${x.dias} ${x.dias === 1 ? "dia" : "dias"}`).join(", ") + " nos dias desta obra" : "Livres nos dias desta obra"}
                    </p>
                  </div>
                  {planeia && <Button type="button" size="sm" variant="ghost" className="min-h-11 min-w-11 rounded-full" aria-label={`Gerir a ${e.nome}: quem está, juntar ou criar`} onClick={() => setGerir({ equipa: e.id })}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>}
                </div>
                {/* 30/11 (Rúben: «a empresa, lá dentro a equipa, lá dentro o Rafael, e dentro do Rafael os técnicos dele»): os membros pela
                    hierarquia: cada responsável com os técnicos que lhe estão alocados por baixo */}
                <ul className="mt-2 space-y-1.5" aria-label={`Quem está na ${e.nome}`}>
                  {arvoreDaEquipa(e).map(({ id: m, tecnicos }) => {
                    const aberto = aChefia?.equipa === e.id && aChefia.chefe === m;
                    // quem pode passar para baixo deste: os outros de cima que não têm técnicos deles
                    const livres = arvoreDaEquipa(e).filter((x) => x.id !== m && !x.tecnicos.length).map((x) => x.id);
                    return (
                      <li key={m}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {chipMembro(m, e)}
                          {planeia && (
                            <button type="button" aria-expanded={aberto} onClick={() => { setErroChefia(null); setAChefia(aberto ? null : { equipa: e.id, chefe: m }); }}
                              aria-label={`Técnicos de ${nomeDe(m)}${tecnicos.length ? ` (${tecnicos.length})` : ""}: juntar ou tirar`} title={`Os técnicos de ${nomeDe(m).split(" ")[0]}`}
                              className={cn("inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-xs font-medium text-primary hover:bg-primary/10", aberto && "bg-primary/10")}>
                              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />{tecnicos.length ? "Técnicos" : "Técnicos dele"}
                            </button>
                          )}
                        </div>
                        {tecnicos.length > 0 && (
                          <ul className="ml-3 mt-1 flex flex-wrap items-center gap-1.5 border-l-2 border-primary/20 pl-2.5" aria-label={`Técnicos de ${nomeDe(m)}`}>
                            <li aria-hidden="true" className="text-muted-foreground"><CornerDownRight className="h-3.5 w-3.5" /></li>
                            {tecnicos.map((x) => (
                              <li key={x} className="inline-flex items-center">
                                {chipMembro(x, e)}
                                {planeia && aberto && (
                                  <button type="button" aria-label={`Tirar ${nomeDe(x)} dos técnicos de ${nomeDe(m)}`} onClick={() => void gravarChefia(e, x, null)}
                                    className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        {planeia && aberto && (
                          <div className="ml-3 mt-1.5 space-y-2 rounded-xl border border-primary/30 bg-primary/[0.03] p-2.5">
                            <p className="text-xs text-muted-foreground">Os técnicos de {nomeDe(m).split(" ")[0]} aparecem por baixo dele no plano «Por técnico» e podem ficar com as microtarefas das tarefas dele.</p>
                            {livres.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-medium">Da equipa:</span>
                                {livres.map((x) => (
                                  <button key={x} type="button" onClick={() => void gravarChefia(e, x, m)} aria-label={`Pôr ${nomeDe(x)} nos técnicos de ${nomeDe(m)}`}
                                    className="inline-flex min-h-8 items-center gap-1 rounded-full border border-dashed border-border px-2.5 text-xs hover:border-primary hover:text-primary"><Plus className="h-3 w-3" aria-hidden="true" />{nomeDe(x)}</button>
                                ))}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-2">
                              <Button type="button" size="sm" variant="outline" className="min-h-9 rounded-full" onClick={() => setNovaPessoa({ empresa: e.id, chefe: m })}><UserPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />Criar técnico de {nomeDe(m).split(" ")[0]}</Button>
                              <Button type="button" size="sm" variant="ghost" className="min-h-9 rounded-full" onClick={() => setAChefia(null)}>Feito</Button>
                            </div>
                            {erroChefia && <p role="alert" className="text-xs font-medium text-destructive">{erroChefia}</p>}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {planeia && p.estado !== "concluída" && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button type="button" size="sm" className="min-h-9 rounded-full" onClick={() => setDistribuir(e)}>{reserva ? "Dar-lhe tarefas" : "Trazer para esta obra"}</Button>
                    {reserva && <Button type="button" size="sm" variant="ghost" className="min-h-9 rounded-full" onClick={() => run(() => { A.equipaReserva(d.id, e, false); })}>Tirar da reserva</Button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {gerir && (
        <Suspense fallback={null}>
          <GerirEquipa key={`${gerir.equipa}:${gerir.pessoa ?? ""}`} equipaId={gerir.equipa} pessoa={gerir.pessoa} fechar={fecharGerir} oficios={oficiosDoCatalogo}
            diasOcupados={ocupados} aoMudarTecnico={juntarTecnico} aoCriarOficio={criarOficio} />
        </Suspense>
      )}
      {novaPessoa && (
        <Suspense fallback={null}>
          <NovaPessoaRh aberto fechar={() => setNovaPessoa(false)} oficios={oficiosDoCatalogo} aoCriarTecnico={juntarTecnico}
            dentroDe={typeof novaPessoa === "object" ? { ...novaPessoa, nome: nomeDe(novaPessoa.chefe) } : undefined}
            aoCriarOficio={(o) => { if (S.custos && !S.custos.perfis.some((x) => x.id === o.id)) S.custos.perfis.push({ id: o.id, n: o.n, salario: null }); }} />
        </Suspense>
      )}
    </section>
  );
}

/** A proposta de distribuição: cada tarefa por começar com o membro que a faz (pelo ofício; sem ninguém do ofício, um membro sem ofício,
 *  marcado; sem nenhum, a tarefa fica com quem tinha). O gestor troca o que quiser e aplica tudo de uma vez (um só «anular»). */
function DistribuirEquipa({ ctx, d, equipa, fechar }: { ctx: Ctx; d: Negocio; equipa: EquipaObra; fechar: () => void }) {
  const { A, run } = ctx;
  const p = d.obra.plano!;
  // 29/11 (Rúben): as tarefas que estão com outra equipa ficam com ela; só com a caixa marcada é que passam para esta
  const [tirarDeOutras, setTirarDeOutras] = useState(false);
  const proposta = useMemo(() => propostaDeEquipa(p, equipa.membros, { tirarDeOutras }), [p, equipa.membros, tirarDeOutras]);
  const deOutras = useMemo(() => {
    const ja = new Set(propostaDeEquipa(p, equipa.membros).map((x) => x.ti));
    const L = propostaDeEquipa(p, equipa.membros, { tirarDeOutras: true }).filter((x) => !ja.has(x.ti));
    return { n: L.length, equipas: [...new Set(L.map((x) => (x.de ? equipaDe(x.de)?.nome : null)).filter((x): x is string => !!x))] };
  }, [p, equipa.membros]);
  const [trocas, setEscolha] = useState<Record<number, string>>({});
  const escolha: Record<number, string> = Object.fromEntries(proposta.map((x) => [x.ti, trocas[x.ti] ?? x.para]));
  const reserva = (d.obra.equipasReserva ?? []).includes(equipa.id);
  const horas = equipa.membros.map((m) => ({ m, h: proposta.filter((x) => escolha[x.ti] === m).reduce((a, x) => a + x.h, 0) }));
  const muda = proposta.filter((x) => escolha[x.ti] !== x.de).length, fora = proposta.filter((x) => !x.doOficio).length;
  const aplicar = () => { run(() => { A.associarEquipa(d.id, equipa, proposta.map((x) => ({ ti: x.ti, para: escolha[x.ti] }))); if (reserva) A.equipaReserva(d.id, equipa, false); }); fechar(); };
  const entrarReserva = () => { run(() => { A.equipaReserva(d.id, equipa, true); }); fechar(); };
  return (
    <div aria-label={`Distribuir as tarefas pela ${equipa.nome}`} className="space-y-3 rounded-xl border border-primary/30 bg-primary/[0.03] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">A {equipa.nome} nesta obra: a distribuição proposta</p>
          <p className="text-sm text-muted-foreground">{proposta.length} {proposta.length === 1 ? "tarefa por começar" : "tarefas por começar"} · {muda} {muda === 1 ? "muda" : "mudam"} de pessoa{fora ? ` · ${fora} sem ninguém do ofício na equipa (vão para quem não tem ofício)` : ""}. Só as tarefas que a equipa faz; as outras ficam com quem as tinha. Troque o que quiser antes de aplicar.</p>
        </div>
        <button type="button" aria-label="Fechar" onClick={fechar} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label="Horas de cada um">
        {horas.map(({ m, h }) => <li key={m} className="rounded-full bg-card px-2.5 py-1 text-xs ring-1 ring-border">{nomeDe(m).split(" ")[0]} · {oficioDe(m) || "sem ofício"} · <span className="font-semibold tabular-nums">{Math.round(h * 10) / 10} h</span></li>)}
      </ul>
      {deOutras.n > 0 && (
        <label className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-1 text-sm">
          <input type="checkbox" checked={tirarDeOutras} onChange={(ev) => { setTirarDeOutras(ev.target.checked); setEscolha({}); }} className="h-4 w-4 accent-[hsl(var(--primary))]" />
          Passar também {deOutras.n === 1 ? "a tarefa que está" : `as ${deOutras.n} tarefas que estão`} com {deOutras.equipas.length ? deOutras.equipas.map((x) => `a ${x}`).join(", ") : "outras equipas"}
        </label>
      )}
      {!proposta.length ? <p className="text-sm text-muted-foreground">{deOutras.n && !tirarDeOutras
        ? `O que esta equipa faz já está com ${deOutras.equipas.length ? deOutras.equipas.map((x) => `a ${x}`).join(", ") : "outras equipas"}. Pode entrar na obra como reserva, sem tarefas.`
        : `Nesta obra não há tarefas por começar do que esta equipa faz (${[...new Set(equipa.membros.map(oficioDe).filter(Boolean))].join(", ") || "sem ofícios"}). Pode entrar como reserva.`}</p> : (
        <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card">
          {proposta.map((x) => (
            <li key={x.ti} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">{nomeNoPlano(p, p.tasks[x.ti])}<span className="text-xs text-muted-foreground"> · {Math.round(x.h * 10) / 10} h{x.de ? ` · era ${nomeDe(x.de).split(" ")[0]}` : ""}</span>
                {!x.doOficio && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">sem o ofício</span>}</span>
              <select aria-label={`Quem faz ${p.tasks[x.ti].nome}`} value={escolha[x.ti]} onChange={(e) => setEscolha((o) => ({ ...o, [x.ti]: e.target.value }))}
                className="min-h-9 rounded-lg border border-input bg-background px-2 text-sm">
                {equipa.membros.map((m) => <option key={m} value={m}>{nomeDe(m)}{oficioDe(m) ? ` · ${oficioDe(m)}` : ""}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" className="min-h-10" onClick={fechar}>Cancelar</Button>
        {!reserva && <Button type="button" variant="outline" className="min-h-10" onClick={entrarReserva}>Entrar como reserva (sem tarefas)</Button>}
        <Button type="button" className="min-h-10" disabled={!muda} onClick={aplicar}>Aplicar a distribuição{muda ? ` (${muda})` : ""}</Button>
      </div>
    </div>
  );
}

/** Criar ou editar uma equipa: o nome e os membros (quem já está noutra equipa ativa não aparece). Grava como a área «Equipas de obra». */
function EditarEquipa({ equipa, fechar }: { equipa: EquipaObra | null; fechar: () => void }) {
  const [nome, setNome] = useState(equipa?.nome ?? "");
  const [membros, setMembros] = useState<string[]>(equipa?.membros ?? []);
  const [erro, setErro] = useState<string | null>(null);
  const [aGravar, setAGravar] = useState(false);
  const noutras = new Set(lerEquipasObra().filter((e) => e.ativa && e.id !== equipa?.id).flatMap((e) => e.membros));
  const pessoas = TECS.filter((x) => !noutras.has(x.id)).sort((a, b) => (a.sk ?? "").localeCompare(b.sk ?? "") || a.n.localeCompare(b.n));
  const gravar = async (desativar = false) => {
    setAGravar(true); setErro(null);
    const org = orgDoModoReal();
    const esta: EquipaObra = { id: equipa?.id ?? `eq-${Date.now().toString(36)}`, nome: nome.trim(), membros, ativa: !desativar, ...(equipa?.chefias ? { chefias: equipa.chefias } : {}) };
    const L = equipa ? lerEquipasObra().map((e) => (e.id === equipa.id ? esta : e)) : [...lerEquipasObra(), esta];
    const e = await guardarEquipasObra(org ? supabase : null, org, L);
    setAGravar(false);
    if (e) setErro(e); else fechar();
  };
  return (
    <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/[0.03] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[15px] font-semibold">{equipa ? `Editar a ${equipa.nome}` : "Nova equipa"}</p>
        <button type="button" aria-label="Fechar" onClick={fechar} className="grid h-10 w-10 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome (ex.: Equipa do Laureano)" aria-label="Nome da equipa"
        className="h-11 w-full rounded-xl border border-input bg-background px-3 text-[15px] outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25" />
      <p className="text-sm text-muted-foreground">Quem vai sempre junto ({membros.length} {membros.length === 1 ? "escolhido" : "escolhidos"}):</p>
      <ul className="grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">
        {pessoas.map((x) => {
          const on = membros.includes(x.id);
          return (
            <li key={x.id}>
              <button type="button" aria-pressed={on} onClick={() => setMembros((m) => (on ? m.filter((y) => y !== x.id) : [...m, x.id]))}
                className={cn("flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 text-left text-sm", on ? "border-primary bg-primary/[0.06]" : "border-transparent hover:bg-muted")}>
                <span aria-hidden="true" className={cn("grid h-5 w-5 shrink-0 place-items-center rounded border", on ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{on && <Check className="h-3.5 w-3.5" />}</span>
                <span className="min-w-0 flex-1 truncate">{x.n} <span className="text-muted-foreground">· {funcaoNaObra(x) || "sem ofício"}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
      {erro && <p role="alert" className="text-sm font-medium text-destructive">{erro}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {equipa && <Button type="button" variant="ghost" className="min-h-10 text-destructive" disabled={aGravar} onClick={() => void gravar(true)}>Desfazer a equipa</Button>}
        <Button type="button" variant="ghost" className="min-h-10" onClick={fechar}>Cancelar</Button>
        <Button type="button" className="min-h-10" disabled={!nome.trim() || membros.length < 1 || aGravar} onClick={() => void gravar()}>{aGravar ? "A gravar…" : equipa ? "Guardar" : "Criar a equipa"}</Button>
      </div>
    </div>
  );
}
