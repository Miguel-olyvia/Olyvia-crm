// 24/11 (Rúben: «cada tarefa do plano pode e deve ter microtarefas»). As microtarefas no painel da tarefa (Estúdio do plano e Estúdio da
// obra): a lista que o técnico marca no Hoje dele, com o que já marcou. O gestor junta, muda o texto, muda a ordem e tira, só nesta obra
// (a ficha do serviço no Catálogo não muda). As contas e as mudanças estão em microtarefas.ts; gravam pelo motor (A.microtarefas).
import { useState, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, Check, ListChecks, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { nfmt, type Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { detalheMicro, diasDasMicro, microFeitas, microPorDia, microtarefasDe, ritmoMicro, type MudancaMicro } from "../microtarefas";
import { dataCurta } from "../planoObra";

const ORIGEM = {
  obra: "Lista desta obra. A ficha do serviço no Catálogo não muda.",
  servico: "Vêm da ficha do serviço no Catálogo. Mudar aqui só muda esta obra.",
  infraspeak: "Vêm das tarefas da Mudelar no Infraspeak. Mudar aqui só muda esta obra.",
  catalogo: "Vêm da ficha do serviço no Catálogo. Mudar aqui só muda esta obra.",
  instrucoes: "Vêm das instruções do trabalho. Mudar aqui só muda esta obra.",
} as const;

export function MicrotarefasTarefa({ ctx, d, ti, mexe, cor, dias }: { ctx: Ctx; d: Negocio; ti: number; /** o gestor pode mudar a lista */ mexe: boolean; cor: string;
  /** 30/11: os dias da obra (as datas de cada dia da tarefa) */ dias?: Date[] }) {
  const { S, A, run } = ctx;
  const p = d.obra.plano!, t = p.tasks[ti];
  const { L, origem } = microtarefasDe(t, S, p);
  const feitas = t.exec?.estado === "validada" ? new Set(L.map((m) => m.id)) : microFeitas(t, L);
  const [nova, setNova] = useState("");
  const [aEditar, setAEditar] = useState<{ id: number; n: string } | null>(null);
  const mudar = (m: MudancaMicro) => run(() => { A.microtarefas(d.id, ti, m); });
  const juntar = () => { if (!nova.trim()) return; mudar({ k: "juntar", n: nova }); setNova(""); };
  const gravarTexto = () => { if (aEditar) mudar({ k: "mudar", id: aEditar.id, n: aEditar.n }); setAEditar(null); };
  const teclaTexto = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") { e.preventDefault(); gravarTexto(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAEditar(null); }
  };
  const pct = L.length ? (feitas.size / L.length) * 100 : 0;
  // 30/11 (Rúben: «as microtarefas divididas por dias»): com mais de um dia, a lista vai por dias da tarefa
  const nDias = Math.max(1, Math.round(t.dur || 1));
  const porDia = nDias > 1 ? microPorDia(t, L) : [{ dia: 0, L: L.map((m, k) => ({ m, k })) }];
  const diaDe = diasDasMicro(t, L);
  const hoje = p.estado === "em curso" ? p.dia - t.dia : -1;
  // os seletores do dia só no modo «Ajustar dias» (sem ele, 20 seletores à vista são ruído)
  const [ajustar, setAjustar] = useState(false);
  // o ritmo: com a tarefa a decorrer, as que deviam estar feitas até ontem contra as feitas
  const R = hoje > 0 && hoje < nDias && t.exec?.estado !== "validada" ? ritmoMicro(t, L, feitas, hoje) : null;
  const rotuloDia = (j: number) => { const x = dias?.[t.dia + j]; return `Dia ${j + 1}${x ? ` · ${dataCurta(x)}` : ""}`; };
  const iconeBtn = "grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <section aria-labelledby={`micro-${ti}`} className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={`micro-${ti}`} className="flex items-center gap-1.5 text-sm font-medium"><ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />Microtarefas</h3>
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
                <div className="flex min-h-11 items-center gap-2">
                  <span aria-hidden="true" className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md border-2", on ? "border-success bg-success text-white" : "border-input bg-card")}>{on && <Check className="h-3.5 w-3.5" />}</span>
                  <span className="sr-only">{on ? "Feita pelo técnico:" : "Por fazer:"}</span>
                  {editar ? (
                    <input autoFocus value={aEditar.n} aria-label="Texto da microtarefa" onChange={(e) => setAEditar({ id: m.id, n: e.target.value })} onBlur={gravarTexto} onKeyDown={teclaTexto}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm" />
                  ) : mexe ? (
                    <button type="button" onClick={() => setAEditar({ id: m.id, n: m.n })} title="Mudar o texto"
                      className={cn("min-w-0 flex-1 rounded-md py-1 text-left text-sm hover:underline", on && "text-muted-foreground")}>{k + 1}. {m.n}</button>
                  ) : (
                    <span className={cn("min-w-0 flex-1 text-sm", on && "text-muted-foreground")}>{k + 1}. {m.n}</span>
                  )}
                  {m.h != null && !editar && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{nfmt(m.h)} h</span>}
                  {m.dias != null && !editar && <span className="shrink-0 text-xs tabular-nums text-muted-foreground" title="Espera (secagem): conta nos dias, não nas horas">{m.dias} {m.dias === 1 ? "dia" : "dias"} de espera</span>}
                  {mexe && !editar && nDias > 1 && ajustar && (
                    <select value={diaDe.get(m.id) ?? 0} aria-label={`Dia de «${m.n}»`} title={m.dia != null ? "Dia escolhido à mão" : "Dia pelas horas"}
                      onChange={(e) => mudar({ k: "dia", id: m.id, dia: +e.target.value })}
                      className={cn("h-9 shrink-0 rounded-lg border bg-background px-1.5 text-xs tabular-nums", m.dia != null ? "border-primary/50 text-primary" : "border-input text-muted-foreground")}>
                      {Array.from({ length: nDias }, (_, j) => <option key={j} value={j}>Dia {j + 1}</option>)}
                    </select>
                  )}
                  {mexe && !editar && (
                    <span className="flex shrink-0 items-center">
                      <button type="button" className={iconeBtn} disabled={k === 0} aria-label={`Subir «${m.n}»`} onClick={() => mudar({ k: "mover", id: m.id, para: k - 1 })}><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" className={iconeBtn} disabled={k === L.length - 1} aria-label={`Descer «${m.n}»`} onClick={() => mudar({ k: "mover", id: m.id, para: k + 1 })}><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" className={cn(iconeBtn, "hover:text-destructive")} aria-label={`Tirar «${m.n}»`} onClick={() => mudar({ k: "tirar", id: m.id })}><X className="h-4 w-4" /></button>
                    </span>
                  )}
                </div>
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
      <p className="text-xs text-muted-foreground">{ORIGEM[origem]} O técnico marca-as no Hoje dele.</p>
    </section>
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
