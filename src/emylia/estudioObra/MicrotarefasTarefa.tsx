// 24/11 (Rúben: «cada tarefa do plano pode e deve ter microtarefas»). As microtarefas no painel da tarefa (Estúdio do plano e Estúdio da
// obra): a lista que o técnico marca no Hoje dele, com o que já marcou. O gestor junta, muda o texto, muda a ordem e tira, só nesta obra
// (a ficha do serviço no Catálogo não muda). As contas e as mudanças estão em microtarefas.ts; gravam pelo motor (A.microtarefas).
import { useMemo, useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowRightLeft, ArrowUp, Check, Clock, Hourglass, Library, Link2, ListChecks, Plus, Search, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TECS, nfmt, type Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { avancoPeloTempo, bibliotecaMicro, detalheMicro, diasDasMicro, duracaoDaMicro, horasCorridas, horasPorPessoa, microFeitas, microPorDia, microtarefasDe, pesosDasMicro, procurarNaLista, ritmoMicro, type MicroDaLista, type MudancaMicro } from "../microtarefas";
import { equipaDe, grupoDe, useEquipasObra } from "../equipa/equipasObra";
import { OpcoesTecnicos, nomeDaEquipa, quemPorEquipas, tecsDaOpcao } from "../equipa/OpcoesTecnicos";
import { funcaoNaObra } from "../equipa/tecnicos";
import { dataCurta } from "../planoObra";
import { destinosDaMicro } from "../separarPlano";
import { nomeCurtoTarefa } from "./planoVivo";

const ORIGEM = {
  obra: "Lista desta obra. A ficha do serviço no Catálogo não muda.",
  servico: "Vêm da ficha do serviço no Catálogo. Mudar aqui só muda esta obra.",
  infraspeak: "Vêm das tarefas da Mudelar no Infraspeak. Mudar aqui só muda esta obra.",
  catalogo: "Vêm da ficha do serviço no Catálogo. Mudar aqui só muda esta obra.",
  instrucoes: "Vêm das instruções do trabalho. Mudar aqui só muda esta obra.",
} as const;

export function MicrotarefasTarefa({ ctx, d, ti, mexe, cor, dias, area, compacto }: { ctx: Ctx; d: Negocio; ti: number; /** o gestor pode mudar a lista */ mexe: boolean; cor: string;
  /** 30/11: os dias da obra (as datas de cada dia da tarefa) */ dias?: Date[];
  /** 2/12 (Rúben: «cada uma das áreas fica com as microtarefas»): só as de uma divisão (null: as que não são de nenhuma) */ area?: string | null;
  /** 2/12: dentro do cartão da divisão (sem o título nem as notas de origem) */ compacto?: boolean }) {
  const { S, A, run } = ctx;
  const p = d.obra.plano!, t = p.tasks[ti];
  const { L: Lt, origem } = microtarefasDe(t, S, p);
  const L = area === undefined ? Lt : Lt.filter((m) => (m.area ?? null) === area);
  // o lugar na lista da tarefa (as setas sobem e descem dentro da divisão)
  const naTarefa = (id: number) => Lt.findIndex((x) => x.id === id);
  const feitas = t.exec?.estado === "validada" ? new Set(L.map((m) => m.id)) : microFeitas(t, L);
  const [nova, setNova] = useState("");
  const [aEditar, setAEditar] = useState<{ id: number; n: string } | null>(null);
  // 30/11 (Rúben: «alterar apenas nessa obra o valor base da duração dessa microtask»): as horas de uma microtarefa, só nesta obra
  const [aHoras, setAHoras] = useState<{ id: number; v: string } | null>(null);
  const gravarHoras = () => {
    if (aHoras) { const h = Number(aHoras.v.replace(",", ".")); if (Number.isFinite(h) && h >= 0) mudar({ k: "horas", id: aHoras.id, h }); }
    setAHoras(null);
  };
  const teclaHoras = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); gravarHoras(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAHoras(null); }
  };
  const somaH = L.reduce((a, m) => a + (m.h ?? 0), 0);
  // 2/12: os dias de espera de uma microtarefa, só nesta obra
  const [aEspera, setAEspera] = useState<{ id: number; v: string } | null>(null);
  const gravarEspera = () => {
    if (aEspera) { const n = Number(aEspera.v.replace(",", ".")); if (Number.isFinite(n) && n >= 0) mudar({ k: "espera", id: aEspera.id, dias: Math.round(n) }); }
    setAEspera(null);
  };
  const teclaEspera = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); gravarEspera(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAEspera(null); }
  };
  // 30/11 (Rúben: «em cada microtarefa o técnico que vai estar alocado; se levar 2 horas, com 2 técnicos leva só uma, e esse percentual
  // também deve ser ajustado»): quem pode fazê-las é o grupo do técnico da tarefa (o responsável e os técnicos dele, na equipa)
  useEquipasObra(); // a hierarquia das equipas mudou: volta a desenhar
  const grupo = grupoDe(t.tec);
  const nomeT = (id: string) => TECS.find((x) => x.id === id)?.n ?? "Pessoa que já não está na equipa";
  const curto = (id: string) => nomeT(id).split(" ")[0];
  const iniciaisT = (id: string) => nomeT(id).split(" ").map((x) => x[0]).slice(0, 2).join("").toUpperCase();
  const [aQuem, setAQuem] = useState<number | null>(null);
  // 2/12 (Rúben: «temos de ser super flexíveis»): mover a microtarefa para outra divisão, outra tarefa ou uma tarefa só dela
  const [aMover, setAMover] = useState<number | null>(null);
  const passar = (id: number, para: number | "nova") => { setAMover(null); run(() => { A.passarMicroPlano(d.id, ti, id, para); }); };
  const destinos = destinosDaMicro(p, ti);
  const corridas = horasCorridas(L, t.tec), comGente = L.some((m) => m.tecs?.length);
  // 2/12 (Rúben: «se um técnico A faz uma e o B faz outra, podem acontecer ao mesmo tempo se não houver dependência»)
  const paralelo = comGente && Lt.some((m) => m.tecs?.length && !m.tecs.includes(t.tec ?? ""));
  const pesos = pesosDasMicro(L);
  const pctDe = (id: number) => Math.round((pesos.get(id) ?? 0) * 100);
  const cadaUm = [...horasPorPessoa(L, t.tec)].sort((a, b) => b[1] - a[1]);
  const mudar = (m: MudancaMicro) => run(() => { A.microtarefas(d.id, ti, m); });
  const juntar = () => { if (!nova.trim()) return; mudar({ k: "juntar", n: nova, ...(area ? { area } : {}) }); setNova(""); };
  const gravarTexto = () => { if (aEditar) mudar({ k: "mudar", id: aEditar.id, n: aEditar.n }); setAEditar(null); };
  const teclaTexto = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); gravarTexto(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAEditar(null); }
  };
  // 30/11: com horas na lista, a barra anda pelo tempo (cada microtarefa pesa o que demora, já com quem a faz); sem horas, pelo número
  const pct = L.length ? (somaH > 0 ? avancoPeloTempo(L, feitas) : feitas.size / L.length) * 100 : 0;
  // 30/11 (Rúben: «as microtarefas divididas por dias»): com mais de um dia, a lista vai por dias da tarefa
  const nDias = Math.max(1, Math.round(t.dur || 1));
  const dentro = new Map(L.map((m, k) => [m.id, k]));
  const porDia = (nDias > 1 ? microPorDia(t, Lt) : [{ dia: 0, L: Lt.map((m, k) => ({ m, k })) }])
    .map((g) => ({ dia: g.dia, L: g.L.filter((x) => dentro.has(x.m.id)).map((x) => ({ m: x.m, k: dentro.get(x.m.id)! })) })).filter((g) => g.L.length);
  const diaDe = diasDasMicro(t, Lt);
  const hoje = p.estado === "em curso" ? p.dia - t.dia : -1;
  // os seletores do dia só no modo «Ajustar dias» (sem ele, 20 seletores à vista são ruído)
  const [ajustar, setAjustar] = useState(false);
  // o ritmo: com a tarefa a decorrer, as que deviam estar feitas até ontem contra as feitas
  const R = hoje > 0 && hoje < nDias && t.exec?.estado !== "validada" ? ritmoMicro(t, L, feitas, hoje) : null;
  const rotuloDia = (j: number) => { const x = dias?.[t.dia + j]; return `Dia ${j + 1}${x ? ` · ${dataCurta(x)}` : ""}`; };
  const iconeBtn = "grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <section aria-labelledby={`micro-${ti}${area ? `-${area}` : ""}`} className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={`micro-${ti}${area ? `-${area}` : ""}`} className={cn("flex items-center gap-1.5 text-sm font-medium", compacto && "sr-only")}><ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />{area === null ? "Outras microtarefas" : area ? `Microtarefas de ${area}` : "Microtarefas"}</h3>
        <span className="flex items-center gap-2">
          {mexe && nDias > 1 && L.length > 0 && (
            <button type="button" aria-pressed={ajustar} onClick={() => setAjustar((x) => !x)}
              className={cn("min-h-9 rounded-full px-2.5 text-xs font-medium transition-colors", ajustar ? "bg-primary text-primary-foreground" : "text-primary hover:bg-primary/10")}>
              {ajustar ? "Feito" : "Ajustar dias"}
            </button>
          )}
          {L.length > 0 && <span className="text-sm tabular-nums text-muted-foreground">{feitas.size} de {L.length} feitas</span>}
        </span>
      </div>
      {R && R.deviam > 0 && (
        <p className={cn("rounded-lg px-2.5 py-1.5 text-xs", R.atrasadas.length ? "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" : "bg-success/10 text-success")}>
          {R.atrasadas.length
            ? `${R.atrasadas.length} ${R.atrasadas.length === 1 ? "microtarefa ficou" : "microtarefas ficaram"} por fazer de dias anteriores (até ontem eram ${R.deviam}). O técnico vê-as em cima no Hoje.`
            : `Em dia: as ${R.deviam} microtarefas até ontem estão feitas.`}
        </p>
      )}
      {ajustar && <p className="text-xs text-muted-foreground">Escolha o dia de cada microtarefa. As que não mudar seguem as horas.</p>}
      {L.length > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Microtarefas feitas" aria-valuemin={0} aria-valuemax={L.length} aria-valuenow={feitas.size}>
          <div className="h-full rounded-full motion-safe:transition-[width] duration-500" style={{ width: `${pct}%`, background: cor }} />
        </div>
      )}
      {porDia.map((g) => (
        <div key={g.dia} className="space-y-1">
          {nDias > 1 && (
            <p className={cn("flex items-center gap-2 pt-1 text-xs font-semibold uppercase tracking-[0.1em]", g.dia === hoje ? "text-primary" : "text-muted-foreground")}>
              {rotuloDia(g.dia)}{g.dia === hoje && <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] normal-case tracking-normal">hoje</span>}
              <span className="font-normal normal-case tracking-normal">· {g.L.filter((x) => feitas.has(x.m.id)).length} de {g.L.length}</span>
            </p>
          )}
          <ol className="space-y-1">
            {g.L.map(({ m, k }) => {
              const on = feitas.has(m.id), editar = aEditar?.id === m.id, D = detalheMicro(m);
              return (
                <li key={m.id} className={cn("rounded-lg px-2 py-1", on ? "bg-success/[0.07]" : "bg-muted/50")}>
                <div className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span aria-hidden="true" className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md border-2", on ? "border-success bg-success text-white" : "border-input bg-card")}>{on && <Check className="h-3.5 w-3.5" />}</span>
                  <span className="sr-only">{on ? "Feita pelo técnico:" : "Por fazer:"}</span>
                  {editar ? (
                    <input autoFocus value={aEditar.n} aria-label="Texto da microtarefa" onChange={(e) => setAEditar({ id: m.id, n: e.target.value })} onBlur={gravarTexto} onKeyDown={teclaTexto}
                      className="h-9 min-w-0 flex-1 basis-[calc(100%-1.75rem)] rounded-lg border border-input bg-background px-2 text-sm" />
                  ) : mexe ? (
                    <button type="button" onClick={() => setAEditar({ id: m.id, n: m.n })} title="Mudar o texto"
                      className={cn("min-w-0 flex-1 basis-[calc(100%-1.75rem)] rounded-md py-1 text-left text-sm font-medium leading-snug hover:underline", on && "text-muted-foreground line-through")}>{k + 1}. {m.n}</button>
                  ) : (
                    <span className={cn("min-w-0 flex-1 basis-[calc(100%-1.75rem)] py-1 text-sm font-medium leading-snug", on && "text-muted-foreground")}>{k + 1}. {m.n}</span>
                  )}
                  {/* a segunda linha começa debaixo do nome (e não debaixo da caixa) */}
                  {!editar && <span aria-hidden="true" className="w-5 shrink-0" />}
                  {/* 30/11: quem faz esta microtarefa (o responsável da tarefa e os técnicos dele) */}
                  {!editar && (mexe && !on ? (
                    <button type="button" aria-expanded={aQuem === m.id} onClick={() => setAQuem(aQuem === m.id ? null : m.id)}
                      aria-label={`Quem faz «${m.n}»: ${m.tecs?.length ? m.tecs.map(nomeT).join(", ") : t.tec ? `${nomeT(t.tec)} (o técnico da tarefa)` : "por atribuir"}. Mudar`}
                      title={m.tecs?.length ? quemPorEquipas(m.tecs, nomeT) : "Escolher quem faz"}
                      className={cn("flex min-h-9 shrink-0 items-center gap-0.5 rounded-full px-1.5 text-xs transition-colors hover:bg-muted", aQuem === m.id && "bg-muted")}>
                      {m.tecs?.length ? m.tecs.slice(0, 3).map((x) => <span key={x} aria-hidden="true" className="-ml-1 grid h-6 w-6 place-items-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary ring-2 ring-card first:ml-0">{iniciaisT(x)}</span>)
                        : <UserPlus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
                      {(m.tecs?.length ?? 0) > 3 && <span className="pl-0.5 tabular-nums text-muted-foreground">+{m.tecs!.length - 3}</span>}
                    </button>
                  ) : (m.tecs?.length ?? 0) > 0 && <span className="shrink-0 text-xs text-muted-foreground" title={quemPorEquipas(m.tecs!, nomeT)}>{quemPorEquipas(m.tecs!, curto)}</span>)}
                  {aHoras?.id === m.id ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs">
                      <input autoFocus inputMode="decimal" value={aHoras.v} aria-label={`Horas de «${m.n}» nesta obra`} onChange={(e) => setAHoras({ id: m.id, v: e.target.value })}
                        onBlur={gravarHoras} onKeyDown={teclaHoras} className="h-9 w-16 rounded-lg border border-primary/50 bg-background px-2 text-right text-sm tabular-nums" />h
                    </span>
                  ) : mexe && !editar && !on ? (
                    // 2/12 (Rúben: «falta ter botão para determinar a duração e também o tempo de espera, que para uns aparece e outros não»):
                    // a duração e a espera aparecem sempre, as duas, em todas as microtarefas
                    <button type="button" onClick={() => setAHoras({ id: m.id, v: m.h != null ? String(m.h).replace(".", ",") : "" })} title="Duração: as horas de trabalho, só nesta obra"
                      aria-label={`Duração de «${m.n}»: ${m.h != null ? nfmt(m.h) : "sem"} h. Mudar só nesta obra`}
                      className={cn("inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-dashed px-1.5 text-xs tabular-nums hover:bg-muted", m.hBase != null ? "border-primary/50 font-medium text-primary" : "border-border text-muted-foreground")}>
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />{m.h != null ? `${nfmt(m.h)} h` : "duração"}{m.hBase != null && <span className="font-normal text-muted-foreground line-through">{nfmt(m.hBase)}</span>}
                    </button>
                  ) : m.h != null && !editar && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{nfmt(m.h)} h</span>}
                  {!editar && (m.tecs?.length ?? 0) > 1 && (m.h ?? 0) > 0 && aHoras?.id !== m.id && (
                    <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-xs font-medium tabular-nums text-primary" title={`${nfmt(m.h!)} h de trabalho a dividir por ${m.tecs!.length} pessoas`}>÷ {m.tecs!.length} = {nfmt(Math.round(duracaoDaMicro(m) * 100) / 100)} h</span>
                  )}
                  {/* 2/12 (Rúben: «permitir editar dias de espera»): tocar muda os dias de espera, só nesta obra; os dias da tarefa e as seguintes andam */}
                  {(m.dias != null || (mexe && !on)) && !editar && (aEspera?.id === m.id ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs">
                      <input autoFocus inputMode="numeric" value={aEspera.v} aria-label={`Dias de espera de «${m.n}» nesta obra`} onChange={(e) => setAEspera({ id: m.id, v: e.target.value })}
                        onBlur={gravarEspera} onKeyDown={teclaEspera} className="h-9 w-14 rounded-lg border border-primary/50 bg-background px-2 text-right text-sm tabular-nums" />dias de espera
                    </span>
                  ) : mexe && !on ? (
                    <button type="button" onClick={() => setAEspera({ id: m.id, v: String(m.dias ?? 0) })} title="Espera depois desta microtarefa (secagem, cura), em dias, só nesta obra (0 tira a espera)"
                      aria-label={`${m.dias ? `${m.dias} ${m.dias === 1 ? "dia" : "dias"} de espera` : "Sem espera"} em «${m.n}». Mudar só nesta obra`}
                      className={cn("inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-dashed px-1.5 text-xs tabular-nums hover:bg-muted", m.dias ? "border-primary/50 text-primary" : "border-border text-muted-foreground")}>
                      <Hourglass className="h-3.5 w-3.5" aria-hidden="true" />{m.dias ? `espera ${m.dias} ${m.dias === 1 ? "dia" : "dias"}` : "sem espera"}
                    </button>
                  ) : <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title={m.dias ? "Espera (secagem): conta nos dias, não nas horas" : "A espera foi tirada nesta obra"}>{m.dias ? `${m.dias} ${m.dias === 1 ? "dia" : "dias"} de espera` : "sem espera"}</span>)}
                  {/* 2/12: com pessoas diferentes, as microtarefas correm ao mesmo tempo; esta pode esperar pela anterior (dependência) */}
                  {!editar && k > 0 && (paralelo || (m.apos?.length ?? 0) > 0) && (() => {
                    const ant = L[k - 1], espera = !!m.apos?.includes(ant.id);
                    return mexe && !on ? (
                      <button type="button" aria-pressed={espera} onClick={() => mudar({ k: "apos", id: m.id, apos: espera ? (m.apos ?? []).filter((x) => x !== ant.id) : [...(m.apos ?? []), ant.id] })}
                        title={espera ? `Só começa quando «${ant.n}» acabar. Toque para poder ser ao mesmo tempo` : `Pode ser ao mesmo tempo que «${ant.n}» (outra pessoa). Toque para esperar por ela`}
                        aria-label={espera ? `«${m.n}» espera por «${ant.n}». Deixar ser ao mesmo tempo` : `«${m.n}» pode ser ao mesmo tempo que «${ant.n}». Esperar por ela`}
                        className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors", espera ? "bg-primary/10 text-primary" : "text-muted-foreground/70 hover:bg-muted hover:text-foreground")}>
                        <Link2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : espera ? <span className="shrink-0 text-xs text-muted-foreground" title={`Depois de «${ant.n}»`}><Link2 className="inline h-3.5 w-3.5" aria-hidden="true" /> depois</span> : null;
                  })()}
                  {mexe && !editar && nDias > 1 && ajustar && (
                    <select value={diaDe.get(m.id) ?? 0} aria-label={`Dia de «${m.n}»`} title={m.dia != null ? "Dia escolhido à mão" : "Dia pelas horas"}
                      onChange={(e) => mudar({ k: "dia", id: m.id, dia: +e.target.value })}
                      className={cn("h-9 shrink-0 rounded-lg border bg-background px-1.5 text-xs tabular-nums", m.dia != null ? "border-primary/50 text-primary" : "border-input text-muted-foreground")}>
                      {Array.from({ length: nDias }, (_, j) => <option key={j} value={j}>Dia {j + 1}</option>)}
                    </select>
                  )}
                  {mexe && !editar && (
                    <span className="ml-auto flex shrink-0 items-center">
                      <button type="button" className={iconeBtn} disabled={k === 0} aria-label={`Subir «${m.n}»`} onClick={() => mudar({ k: "mover", id: m.id, para: naTarefa(L[k - 1].id) })}><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" className={iconeBtn} disabled={k === L.length - 1} aria-label={`Descer «${m.n}»`} onClick={() => mudar({ k: "mover", id: m.id, para: naTarefa(L[k + 1].id) })}><ArrowDown className="h-4 w-4" /></button>
                      {!on && <button type="button" className={cn(iconeBtn, aMover === m.id && "bg-muted text-foreground")} aria-expanded={aMover === m.id} aria-label={`Mover «${m.n}» para outra divisão ou tarefa`} title="Mover para outra divisão ou tarefa" onClick={() => { setAMover(aMover === m.id ? null : m.id); setAQuem(null); }}><ArrowRightLeft className="h-4 w-4" /></button>}
                      <button type="button" className={cn(iconeBtn, "hover:text-destructive")} aria-label={`Tirar «${m.n}»`} onClick={() => mudar({ k: "tirar", id: m.id })}><X className="h-4 w-4" /></button>
                    </span>
                  )}
                </div>
                {mexe && !editar && aQuem === m.id && (() => {
                  // 2/12 (Rúben, 1050: «a eletricidade é do Pedro, mas há microtarefas que vai ser a equipa do Rafa a fazer: um ou vários
                  // técnicos da equipa do Rafa, e não só o Rafa»): a equipa do técnico da tarefa e, por baixo, a de cada pessoa de fora escolhida
                  const escolhidos = m.tecs ?? [];
                  const fora = escolhidos.filter((x) => !grupo.includes(x));
                  const outras: { k: string; titulo: string; L: string[] }[] = [];
                  for (const x of fora) {
                    if (outras.some((o) => o.L.includes(x))) continue;
                    const L = grupoDe(x), e = equipaDe(x);
                    outras.push({ k: x, titulo: e ? nomeDaEquipa(e) : "Sem equipa", L: [...L].sort((a, b) => TECS.findIndex((y) => y.id === a) - TECS.findIndex((y) => y.id === b)) });
                  }
                  const n = Math.max(1, escolhidos.length);
                  const chip = (x: string) => {
                    const sim = escolhidos.includes(x), tx = TECS.find((y) => y.id === x);
                    return (
                      <li key={x}>
                        <button type="button" aria-pressed={sim} onClick={() => mudar({ k: "tecs", id: m.id, tecs: sim ? escolhidos.filter((y) => y !== x) : [...escolhidos, x] })}
                          className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors", sim ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:border-primary/50")}>
                          {sim && <Check className="h-3.5 w-3.5" aria-hidden="true" />}{nomeT(x)}
                          <span className={cn("font-normal", sim ? "opacity-80" : "text-muted-foreground")}>{x === t.tec ? "· responsável" : funcaoNaObra(tx) ? `· ${funcaoNaObra(tx)}` : ""}</span>
                        </button>
                      </li>
                    );
                  };
                  const eq = t.tec ? equipaDe(t.tec) : null;
                  return (
                    <div role="group" aria-label={`Quem faz «${m.n}»`} className="mb-1 ml-7 space-y-2 rounded-lg border border-border bg-card p-2">
                      <div className="space-y-1">
                        {outras.length > 0 && <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{eq ? nomeDaEquipa(eq) : "A equipa da tarefa"}</p>}
                        <ul className="flex flex-wrap gap-1.5">{grupo.map(chip)}</ul>
                      </div>
                      {outras.map((o) => (
                        <div key={o.k} className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{o.titulo}</p>
                          <ul className="flex flex-wrap gap-1.5">{o.L.map(chip)}</ul>
                        </div>
                      ))}
                      {/* 2/12 (Rúben: «associar um técnico a tudo, opcionalmente»): qualquer técnico ou uma equipa inteira, arrumados pelas equipas */}
                      <select aria-label={`Outro técnico para «${m.n}»`} value="" onChange={(e) => { const v = tecsDaOpcao(e.target.value); if (v.length) mudar({ k: "tecs", id: m.id, tecs: [...new Set([...escolhidos, ...v])] }); }}
                        className="h-9 w-full rounded-lg border border-input bg-background px-2 text-sm">
                        <option value="">+ Outro técnico ou equipa…</option>
                        <OpcoesTecnicos fora={[...grupo, ...outras.flatMap((o) => o.L)]} />
                      </select>
                      <p className="text-xs text-muted-foreground">
                        {!escolhidos.length ? `Sem ninguém escolhido, faz ${t.tec ? curto(t.tec) : "quem ficar com a tarefa"}.`
                          : (m.h ?? 0) > 0 ? <>Demora <b className="font-medium tabular-nums text-foreground">{nfmt(Math.round(duracaoDaMicro(m) * 100) / 100)} h</b>{n > 1 ? ` (${nfmt(m.h!)} h de trabalho ÷ ${n} pessoas; ${nfmt(Math.round((m.h! / n) * 100) / 100)} h cada)` : ""} · {pctDe(m.id)} % do tempo da tarefa.</>
                            : "Sem horas: junte as horas para a duração se dividir por quem a faz."}
                      </p>
                    </div>
                  );
                })()}
                {mexe && !editar && aMover === m.id && (
                  <div role="group" aria-label={`Mover «${m.n}»`} className="mb-1 ml-7 space-y-2 rounded-lg border border-border bg-card p-2.5">
                    {(t.areas?.length ?? 0) > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-muted-foreground">Para outra divisão desta tarefa</p>
                        <div className="flex flex-wrap gap-1.5">
                          {[...t.areas!.map((x) => x.nome), null].filter((x) => x !== (m.area ?? null)).map((x) => (
                            <button key={x ?? "-"} type="button" onClick={() => { setAMover(null); mudar({ k: "area", id: m.id, area: x }); }}
                              className="inline-flex min-h-9 items-center rounded-full border border-border px-3 text-xs font-medium hover:border-primary/50 hover:bg-primary/5">{x ?? "Nenhuma (outras)"}</button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Para outra tarefa (as horas vão com ela)</p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select aria-label={`Tarefa para onde vai «${m.n}»`} defaultValue="" onChange={(e) => { if (e.target.value !== "") passar(m.id, +e.target.value); }}
                          className="h-9 min-w-0 max-w-full flex-1 rounded-lg border border-input bg-background px-2 text-sm">
                          <option value="" disabled>Escolher a tarefa…</option>
                          {destinos.map((k2) => <option key={k2} value={k2}>{nomeCurtoTarefa(p.tasks[k2].nomeObra || p.tasks[k2].nome)} · fase {p.tasks[k2].fase ?? 1}</option>)}
                        </select>
                        <button type="button" onClick={() => passar(m.id, "nova")} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border px-3 text-xs font-medium hover:border-primary/50 hover:bg-primary/5">
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Uma tarefa só para ela
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {/* 27/11 (Rúben: «ao editar as tasks também devemos poder editar os pontos»): quem planeia muda, tira e junta pontos */}
                {mexe && !editar && <PontosEditaveis key={`${m.id}-${D.det.join("|")}`} nome={m.n} det={D.det} gravar={(det) => mudar({ k: "pontos", id: m.id, det })} />}
                {/* 25/11: a checklist da tarefa no Infraspeak e quem a faz */}
                {!mexe && D.det.length > 0 && !editar && (
                  <details className="pb-1 pl-7 text-xs text-muted-foreground">
                    <summary className="cursor-pointer select-none py-0.5">{D.det.length} {D.det.length === 1 ? "ponto" : "pontos"}</summary>{/* 30/11 (Ricardo): sem a função (Empreiteiro Geral…): já está separado por funções */}
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">{D.det.map((x, j) => <li key={j}>{x}</li>)}</ul>
                  </details>
                )}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      {!L.length && <p className="text-sm text-muted-foreground">Sem microtarefas.{mexe ? " Junte a primeira em baixo." : ""}</p>}
      {mexe && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); juntar(); }}>
          <input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Ex.: Proteger a base com cartão" aria-label="Nova microtarefa"
            className="h-10 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-sm" />
          <Button type="submit" variant="outline" className="min-h-10" disabled={!nova.trim()}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Juntar</Button>
        </form>
      )}
      {mexe && <DaLista ctx={ctx} ja={L} juntar={(x) => mudar({ k: "juntar", n: x.n, ...(x.h != null ? { h: x.h } : {}), ...(x.ref ? { ref: x.ref } : {}), ...(x.det.length ? { det: x.det } : {}), ...(x.dias ? { dias: x.dias } : {}), ...(x.quem ? { quem: x.quem } : {}), ...(area ? { area } : {}) })} />}
      {somaH > 0 && (
        <p className="text-xs text-muted-foreground">
          Somam <b className="font-medium tabular-nums text-foreground">{nfmt(Math.round(somaH * 100) / 100)} h</b>; a tarefa tem <span className="tabular-nums">{nfmt(t.h)} h em {t.dur} {t.dur === 1 ? "dia" : "dias"}</span>.
          {comGente && Math.abs(corridas - somaH) > 0.005 && <> Com as pessoas alocadas{paralelo ? ", umas ao mesmo tempo que outras," : ""} demoram <b className="font-medium tabular-nums text-foreground">{nfmt(corridas)} h</b>.</>}
          {mexe && " Mudar as horas, quem faz, juntar ou tirar uma microtarefa acerta as horas e os dias da tarefa (só nesta obra); as seguintes andam com ela."}
        </p>
      )}
      {comGente && somaH > 0 && cadaUm.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Horas de cada pessoa nesta tarefa">
          {cadaUm.map(([x, h]) => <li key={x} className="rounded-full bg-muted px-2.5 py-1 text-xs">{curto(x)} · <span className="font-medium tabular-nums">{nfmt(h)} h</span><span className="tabular-nums text-muted-foreground"> · {Math.round((h / somaH) * 100)} %</span></li>)}
        </ul>
      )}
      {paralelo && mexe && <p className="text-xs text-muted-foreground">Quem é diferente trabalha ao mesmo tempo. Se uma tem de esperar pela anterior, toque no elo dela.</p>}
      {!compacto && <p className="text-xs text-muted-foreground">{ORIGEM[origem]}{t.microFixa ? " Ficou como estava quando o serviço mudou no Catálogo: o Catálogo não a muda." : ""} O técnico marca-as no Hoje dele.</p>}
    </section>
  );
}

/** 30/11 (Rúben: «ter na base de dados uma lista de microtarefas que nós podemos ou não adicionar e remover, mas também alocar aos nossos
 *  serviços dessa obra»): a lista de todas as microtarefas (as das fichas dos serviços, na base, e as da Mudelar no Infraspeak), com
 *  pesquisa; tocar numa junta-a a esta tarefa, com as horas de base. Só nesta obra: a ficha do serviço não muda. */
function DaLista({ ctx, ja, juntar }: { ctx: Ctx; ja: readonly { id: number; n: string; ref?: string }[]; juntar: (x: MicroDaLista) => void }) {
  const [aberta, setAberta] = useState(false);
  const [q, setQ] = useState("");
  const B = useMemo(() => (aberta ? bibliotecaMicro(ctx.S) : []), [aberta, ctx.S]);
  const R = aberta ? procurarNaLista(B, q, ja) : [];
  const grupos = new Map<string, MicroDaLista[]>();
  for (const x of R.slice(0, 60)) { const g = grupos.get(x.de) ?? []; g.push(x); grupos.set(x.de, g); }
  if (!aberta) return (
    <Button type="button" variant="ghost" className="min-h-10 px-2 text-primary" onClick={() => setAberta(true)}><Library className="mr-1.5 h-4 w-4" aria-hidden="true" />Juntar da lista de microtarefas</Button>
  );
  return (
    <div className="space-y-2 rounded-xl border border-border p-2.5" role="group" aria-label="Lista de microtarefas">
      <div className="flex items-center gap-2">
        <span className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar: demolição, roço, betonilha…" aria-label="Procurar na lista de microtarefas"
            className="h-10 w-full rounded-lg border border-input bg-background pl-8 pr-2 text-sm" />
        </span>
        <button type="button" aria-label="Fechar a lista" onClick={() => { setAberta(false); setQ(""); }} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      <div className="max-h-72 space-y-2 overflow-y-auto">
        {[...grupos].map(([g, xs]) => (
          <div key={g}>
            <p className="px-1 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{g}</p>
            <ul>
              {xs.map((x) => (
                <li key={x.chave}>
                  <button type="button" onClick={() => juntar(x)} className="flex min-h-10 w-full items-center gap-2 rounded-lg px-1.5 text-left text-sm hover:bg-muted">
                    <Plus className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{x.n}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{x.dias ? `${x.dias} ${x.dias === 1 ? "dia" : "dias"} de espera` : x.h != null ? `${nfmt(x.h)} h` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!R.length && <p className="px-1 py-2 text-sm text-muted-foreground">{q ? "Nada com essas palavras." : "Já tem todas."}</p>}
        {R.length > 60 && <p className="px-1 text-xs text-muted-foreground">Mais {R.length - 60}: escreva para filtrar.</p>}
      </div>
      <p className="px-1 text-xs text-muted-foreground">Junta-se só a esta tarefa, nesta obra, com as horas de base. Pode mudá-las a seguir.</p>
    </div>
  );
}

/** 27/11: os pontos (o detalhe por bullets) de uma microtarefa, editáveis: o texto de cada um (grava ao sair do campo ou com Enter),
 *  tirar um, juntar outro. Fechados por omissão, como antes. */
function PontosEditaveis({ nome, det, gravar }: { nome: string; det: string[]; gravar: (det: string[]) => void }) {
  const [L, setL] = useState<string[]>(det);
  const [novo, setNovo] = useState("");
  const guardar = (x: string[]) => { setL(x); gravar(x); };
  return (
    <details className="pb-1 pl-7 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none py-0.5">{L.length ? `${L.length} ${L.length === 1 ? "ponto" : "pontos"}` : "Juntar pontos"}</summary>
      <ul className="mt-1 space-y-1">
        {L.map((x, j) => (
          <li key={j} className="flex items-start gap-1.5">
            <span aria-hidden="true" className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-muted-foreground/70" />
            <textarea rows={Math.min(4, Math.max(1, Math.ceil(x.length / 60)))} value={x} aria-label={`Ponto ${j + 1} de «${nome}»`}
              onChange={(e) => setL((a) => a.map((y, k) => (k === j ? e.target.value : y)))}
              onBlur={() => guardar(L)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }}
              className="min-h-8 min-w-0 flex-1 resize-none rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs text-foreground hover:border-input focus:border-input focus:bg-background focus:outline-none" />
            <button type="button" aria-label={`Tirar o ponto ${j + 1}`} onClick={() => guardar(L.filter((_, k) => k !== j))}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md hover:bg-muted hover:text-destructive"><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ul>
      <form className="mt-1 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (!novo.trim()) return; guardar([...L, novo.trim()]); setNovo(""); }}>
        <input value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Novo ponto" aria-label={`Novo ponto de «${nome}»`}
          className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs" />
        <Button type="submit" size="sm" variant="outline" className="h-8 px-2 text-xs" disabled={!novo.trim()} aria-label={`Acrescentar o ponto a «${nome}»`}><Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Ponto</Button>
      </form>
    </details>
  );
}
