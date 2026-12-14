// 9/12/2026 (Rúben: «uma tab de observações das obras no Estúdio da gestão da obra… em vez de ter tudo corrido temos secções com problemas
// etc»). O separador Observações: as observações da obra (as da equipa e as que vieram do Infraspeak) arrumadas por secções, com a
// procura, o filtro pela secção e, para quem gere a obra, «Nova observação». As contas estão em observacoesDados.ts.
import { useId, useMemo, useState, type ComponentType } from "react";
import { AlertTriangle, CalendarClock, Hammer, MessageSquareText, Package, Plus, Search, StickyNote, Timer, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { podeNeg } from "../permissoes";
import { souSupervisorDe } from "../supervisorObra";
import { NOME_SEC, SECOES_OBS, contarPorSecao, observacoesDaObra, type ObservacaoObra, type SecObs } from "./observacoesDados";

const ICONE: Record<SecObs, ComponentType<{ className?: string }>> = {
  problemas: AlertTriangle, retificacoes: Hammer, material: Package, atrasos: Timer, cliente: UserRound, calendario: CalendarClock, notas: StickyNote,
};
/** Só a secção dos problemas tem cor de alerta; as outras ficam calmas. */
const TOM: Record<SecObs, string> = {
  problemas: "bg-destructive/10 text-destructive", retificacoes: "bg-amber-500/10 text-amber-700 dark:text-amber-300", material: "bg-primary/10 text-primary",
  atrasos: "bg-amber-500/10 text-amber-700 dark:text-amber-300", cliente: "bg-primary/10 text-primary", calendario: "bg-muted text-foreground", notas: "bg-muted text-foreground",
};
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const quando = (o: ObservacaoObra) => {
  if (!o.data) return o.q && o.q !== "sem data" ? o.q : "Sem data";
  const d = o.data, h = d.getHours() || d.getMinutes() ? `, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}${h}`;
};
const VER = 4;

export function ObservacoesObra({ ctx, d }: { ctx: Ctx; d: Negocio }) {
  const { S, A, run } = ctx;
  const todas = useMemo(() => observacoesDaObra(d), [d, d.obra.diario?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = useMemo(() => contarPorSecao(todas), [todas]);
  const [filtro, setFiltro] = useState<SecObs | null>(null);
  const [procura, setProcura] = useState("");
  const [abertas, setAbertas] = useState<Partial<Record<SecObs, boolean>>>({});
  const [nova, setNova] = useState<{ sec: SecObs; t: string } | null>(null);
  const escreve = podeNeg(S.role, "obra.planear") || souSupervisorDe(d);
  const idProc = useId(), idSec = useId(), idTxt = useId();
  const q = procura.trim().toLowerCase();
  const passa = (o: ObservacaoObra) => !q || `${o.t} ${o.quem} ${o.pedido ?? ""}`.toLowerCase().includes(q);
  const secoes = SECOES_OBS.filter((s) => (filtro ? s.id === filtro : n[s.id] > 0));
  const daInfraspeak = todas.filter((o) => o.fonte === "infraspeak").length;
  const gravar = () => {
    if (!nova) return;
    let ok = false;
    run(() => { ok = A.observacaoObra(d.id, nova.sec, nova.t); });
    if (ok) { setNova(null); setFiltro(null); }
  };

  return (
    <div className="space-y-4">
      <section aria-label="Observações da obra" className="rounded-3xl cartao p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight"><MessageSquareText className="h-5 w-5 text-primary" aria-hidden="true" />Observações</h2>
            <p className="text-sm text-muted-foreground">
              {todas.length ? `${todas.length} ${todas.length === 1 ? "observação" : "observações"}${daInfraspeak ? `, ${daInfraspeak} do Infraspeak` : ""}. ` : ""}Só a equipa as vê; o cliente não.
            </p>
          </div>
          {escreve && !nova && (
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setNova({ sec: filtro ?? "problemas", t: "" })}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />Nova observação
            </Button>
          )}
        </div>

        {nova && (
          <form className="mt-4 space-y-3 rounded-2xl cartao bg-muted/30 p-3" onSubmit={(e) => { e.preventDefault(); gravar(); }}>
            <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
              <div className="space-y-1">
                <label htmlFor={idSec} className="text-sm font-medium">Secção</label>
                <select id={idSec} value={nova.sec} onChange={(e) => setNova({ ...nova, sec: e.target.value as SecObs })} className="h-11 w-full rounded-lg border border-input bg-background px-3 text-[15px]">
                  {SECOES_OBS.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor={idTxt} className="text-sm font-medium">O que aconteceu</label>
                <textarea id={idTxt} value={nova.t} onChange={(e) => setNova({ ...nova, t: e.target.value })} rows={3} maxLength={4000} autoFocus
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-[15px]" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => setNova(null)}>Cancelar</Button>
              <Button type="submit" className="min-h-11" disabled={!nova.t.trim()}>Gravar</Button>
            </div>
          </form>
        )}

        {todas.length > 0 && (
          <>
            <div className="relative mt-4">
              <label htmlFor={idProc} className="sr-only">Procurar nas observações</label>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input id={idProc} type="search" value={procura} onChange={(e) => setProcura(e.target.value)} placeholder="Procurar (texto, pessoa ou n.º do pedido)"
                className="h-11 w-full rounded-full border border-input bg-background pl-9 pr-4 text-[15px]" />
            </div>
            <div role="group" aria-label="Mostrar a secção" className="mt-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]">
              <button type="button" aria-pressed={!filtro} onClick={() => setFiltro(null)}
                className={cn("min-h-11 shrink-0 rounded-full border px-3.5 text-sm font-medium", !filtro ? "border-foreground bg-foreground text-background" : "border-transparent hover:bg-botao-suave-hover bg-botao-suave")}>
                Todas
              </button>
              {SECOES_OBS.filter((s) => n[s.id] > 0).map((s) => {
                const I = ICONE[s.id], on = filtro === s.id;
                return (
                  <button key={s.id} type="button" aria-pressed={on} onClick={() => setFiltro(on ? null : s.id)}
                    className={cn("inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium", on ? "border-foreground bg-foreground text-background" : "border-transparent hover:bg-botao-suave-hover bg-botao-suave")}>
                    <I className="h-4 w-4" aria-hidden="true" />{s.nome}<span className={cn("tabular-nums", on ? "opacity-80" : "text-muted-foreground")}>{n[s.id]}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {!todas.length && !nova && <p className="mt-4 rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">Ainda sem observações nesta obra.</p>}
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {secoes.map((s) => {
          const L = todas.filter((o) => o.secs.includes(s.id) && passa(o));
          if (!L.length) return null;
          const I = ICONE[s.id], tudo = !!abertas[s.id] || !!filtro || !!q, vis = tudo ? L : L.slice(0, VER);
          return (
            <section key={s.id} aria-label={s.nome} className="min-w-0 rounded-3xl cartao">
              <header className="flex items-center gap-3 border-b border-border px-4 py-3">
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", TOM[s.id])}><I className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold">{s.nome}</h3>
                  <p className="truncate text-xs text-muted-foreground">{s.desc}</p>
                </div>
                <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{L.length}</span>
              </header>
              <ol className="divide-y divide-border">
                {vis.map((o) => (
                  <li key={o.i} className="px-4 py-3">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      <time className="font-medium tabular-nums text-foreground">{quando(o)}</time>
                      {o.quem && <span>{o.quem}</span>}
                      {o.fonte === "infraspeak" && <span className="rounded-full bg-muted px-2 py-0.5">Infraspeak{o.pedido ? ` · pedido ${o.pedido}` : ""}</span>}
                    </div>
                    <p className="mt-1 whitespace-pre-line break-words text-[15px] leading-relaxed">{o.t}</p>
                    {o.secs.length > 1 && (
                      <p className="mt-1.5 flex flex-wrap gap-1">
                        {o.secs.filter((x) => x !== s.id).map((x) => <span key={x} className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">Também em {NOME_SEC[x]}</span>)}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
              {L.length > VER && !filtro && !q && (
                <div className="border-t border-border px-2 py-1">
                  <Button type="button" variant="ghost" className="min-h-11 w-full" aria-expanded={tudo} onClick={() => setAbertas({ ...abertas, [s.id]: !tudo })}>
                    {tudo ? <><X className="mr-1.5 h-4 w-4" aria-hidden="true" />Mostrar menos</> : `Ver todas (${L.length})`}
                  </Button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      {q && !secoes.some((s) => todas.some((o) => o.secs.includes(s.id) && passa(o))) && (
        <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">Nada encontrado para «{procura.trim()}».</p>
      )}
    </div>
  );
}
