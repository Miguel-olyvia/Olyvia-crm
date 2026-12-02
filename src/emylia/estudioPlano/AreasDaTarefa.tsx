// 2/12 (Rúben, Schroeder 1050: «a demolição e remoção é uma linha de serviço no Gantt e está certo, mas no detalhe deve permitir associar
// divisões da casa, porque temos casas de banho, quartos etc., e queremos ter detalhado a área da casa que se refere e a duração e
// medidas»; «e o mesmo para todas as outras tarefas da fase 1»). No painel da tarefa: as áreas da casa onde ela se faz (tocar junta ou
// tira), e em cada uma as horas (sem elas, repartem-se pelo chão) e a medida (o chão e as paredes vêm da planta). Só nesta obra.
import { useMemo, useState } from "react";
import { Check, Home } from "lucide-react";
import { cn } from "@/lib/utils";
import { nfmt, type AreaTarefa, type Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { horasNasAreas, medidasDasAreas } from "../casa/areasDaTarefa";

const num = (s: string): number | null => { const v = Number(s.replace(",", ".").trim()); return s.trim() && Number.isFinite(v) && v >= 0 ? v : null; };
const m2 = (x: number | null) => (x == null ? "—" : `${nfmt(Math.round(x * 10) / 10)} m²`);

export function AreasDaTarefa({ ctx, d, ti, mexe }: { ctx: Ctx; d: Negocio; ti: number; mexe: boolean }) {
  const p = d.obra.plano, t = p?.tasks[ti];
  const medidas = useMemo(() => medidasDasAreas(d), [d.f, d.linha]); // eslint-disable-line react-hooks/exhaustive-deps
  const [aEditar, setAEditar] = useState<{ nome: string; campo: "h" | "m2" | "nota"; v: string } | null>(null);
  if (!p || !t) return null;
  const L = t.areas ?? [];
  // só nas tarefas da fase 1 ou nas que já têm áreas; e só numa casa com mais de uma área (com uma, é essa)
  if (medidas.length < 2 && !L.length) return null;
  if ((t.fase ?? 1) !== 1 && !L.length) return null;
  const tem = (n: string) => L.some((a) => a.nome === n);
  const gravar = (novas: AreaTarefa[]) => ctx.run(() => { ctx.A.areasDaTarefa(d.id, ti, novas); });
  const trocar = (n: string) => gravar(tem(n) ? L.filter((a) => a.nome !== n) : [...L, { nome: n }].sort((a, b) => medidas.findIndex((m) => m.nome === a.nome) - medidas.findIndex((m) => m.nome === b.nome)));
  const horas = horasNasAreas(t, medidas);
  const somaMao = L.reduce((a, x) => a + (x.h ?? 0), 0);
  const fechar = () => {
    if (!aEditar) return;
    const { nome, campo, v } = aEditar;
    setAEditar(null);
    gravar(L.map((a) => {
      if (a.nome !== nome) return a;
      const { [campo]: _x, ...resto } = a;
      if (campo === "nota") return v.trim() ? { ...resto, nota: v.trim() } : resto;
      const n = num(v);
      return n == null ? resto : { ...resto, [campo]: n };
    }));
  };
  const campo = (a: AreaTarefa, k: "h" | "m2", auto: string, rotulo: string, un: string) => {
    const on = aEditar?.nome === a.nome && aEditar.campo === k, val = a[k];
    return (
      <label className="grid gap-0.5 text-xs text-muted-foreground">{rotulo}
        <span className="flex items-center gap-1">
          <input inputMode="decimal" disabled={!mexe} value={on ? aEditar!.v : val != null ? String(val).replace(".", ",") : ""} placeholder={auto}
            aria-label={`${rotulo} em ${a.nome}`} onFocus={() => setAEditar({ nome: a.nome, campo: k, v: val != null ? String(val).replace(".", ",") : "" })}
            onChange={(e) => setAEditar({ nome: a.nome, campo: k, v: e.target.value })} onBlur={fechar}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAEditar(null); (e.target as HTMLInputElement).blur(); } }}
            className="h-10 w-20 rounded-lg border border-input bg-background px-2 text-right text-sm tabular-nums text-foreground placeholder:text-muted-foreground/70" />
          <span>{un}</span>
        </span>
      </label>
    );
  };
  return (
    <section aria-labelledby={`areas-${ti}`} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id={`areas-${ti}`} className="flex items-center gap-1.5 text-sm font-medium"><Home className="h-4 w-4 text-primary" aria-hidden="true" />Onde se faz</h3>
        {mexe && medidas.length > 1 && L.length < medidas.length && (
          <button type="button" onClick={() => gravar([...L, ...medidas.filter((m) => !tem(m.nome)).map((m) => ({ nome: m.nome }))])}
            className="min-h-9 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary/10">Casa toda</button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="As áreas da casa">
        {medidas.map((m) => {
          const on = tem(m.nome);
          return (
            <button key={m.nome} type="button" aria-pressed={on} disabled={!mexe} onClick={() => trocar(m.nome)}
              className={cn("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-all",
                on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card text-foreground hover:-translate-y-0.5 hover:border-primary/40",
                !mexe && "hover:translate-y-0")}>
              {on && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />}{m.nome}
            </button>
          );
        })}
        {L.filter((a) => !medidas.some((m) => m.nome === a.nome)).map((a) => (
          <button key={a.nome} type="button" aria-pressed disabled={!mexe} onClick={() => trocar(a.nome)} title="Esta área já não está no negócio"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-dashed border-primary px-3 text-sm font-medium text-primary">{a.nome}</button>
        ))}
      </div>
      {L.length > 0 ? (
        <ul className="space-y-2">
          {L.map((a) => {
            const md = medidas.find((m) => m.nome === a.nome), hh = horas.find((x) => x.nome === a.nome);
            const notaOn = aEditar?.nome === a.nome && aEditar.campo === "nota";
            return (
              <li key={a.nome} className="rounded-xl border border-border bg-card p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="text-[15px] font-medium">{a.nome}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">Chão {m2(md?.chao ?? null)} · Paredes {m2(md?.paredes ?? null)}</p>
                </div>
                <div className="mt-2 flex flex-wrap items-end gap-3">
                  {campo(a, "h", hh ? nfmt(hh.h) : "", "Duração", "h")}
                  {campo(a, "m2", md?.chao != null ? nfmt(Math.round(md.chao * 10) / 10) : "", "Medida", "m²")}
                  {hh && (hh.h > 0) && <p className="pb-2.5 text-xs tabular-nums text-muted-foreground">≈ {nfmt(Math.round((hh.h / 8) * 10) / 10)} {hh.h / 8 === 1 ? "dia" : "dias"} de uma pessoa{hh.auto ? " (repartido pelo chão)" : ""}</p>}
                </div>
                <input disabled={!mexe} value={notaOn ? aEditar!.v : a.nota ?? ""} placeholder="O que se faz aqui (ex.: só o pavimento)" aria-label={`O que se faz em ${a.nome}`} maxLength={200}
                  onFocus={() => setAEditar({ nome: a.nome, campo: "nota", v: a.nota ?? "" })} onChange={(e) => setAEditar({ nome: a.nome, campo: "nota", v: e.target.value })} onBlur={fechar}
                  onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                  className="mt-2 h-10 w-full rounded-lg border border-input bg-background px-2 text-sm" />
              </li>
            );
          })}
        </ul>
      ) : <p className="text-xs text-muted-foreground">Toque nas áreas onde esta tarefa se faz. Cada uma fica com a sua duração e medida.</p>}
      {L.length > 0 && (
        <p className={cn("text-xs tabular-nums", somaMao > t.h + 0.01 ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")} role="status">
          {somaMao > t.h + 0.01 ? `As áreas somam ${nfmt(somaMao)} h e a tarefa tem ${nfmt(t.h)} h. Acerte as horas da tarefa nas microtarefas.`
            : `${nfmt(t.h)} h da tarefa por ${L.length} ${L.length === 1 ? "área" : "áreas"}. As que não têm horas escritas repartem-se pelo chão.`}
        </p>
      )}
    </section>
  );
}
