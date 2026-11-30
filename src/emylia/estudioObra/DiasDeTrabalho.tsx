// 30/11 (Rúben: «no caso de obras que possamos trabalhar no feriado ou no fim de semana […] mete no plano de obra para permitir trabalhar
// em feriados e fins de semana»). O botão «Dias de trabalho» do plano da obra: sábados, domingos e feriados (de hoje em diante, com a obra
// em curso) e dias soltos a mais (trabalhar neste sábado) ou a menos (a ponte). Grava em Plano.trabalho pelo motor (A.diasDeTrabalho); as
// datas das tarefas, o fim, as agendas e o Hoje seguem a regra (planoObra.ts: diasDaObra).
import { useState } from "react";
import { CalendarDays, Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { dataCurta, deIso, temRegraDias, type RegraDias } from "../planoObra";

/** O resumo da regra, para o botão: «Só dias úteis», «+ sábados», «+ sábados e feriados · 2 dias soltos». */
export function resumoDias(r?: RegraDias | null): string {
  if (!temRegraDias(r)) return "Só dias úteis";
  const q = [r!.sabados && "sábados", r!.domingos && "domingos", r!.feriados && "feriados"].filter(Boolean) as string[];
  const soltos = (r!.extra?.length ?? 0) + (r!.fora?.length ?? 0);
  const base = q.length ? `+ ${q.length > 1 ? `${q.slice(0, -1).join(", ")} e ${q.at(-1)}` : q[0]}` : "Dias úteis";
  return soltos ? `${base} · ${soltos} ${soltos === 1 ? "dia solto" : "dias soltos"}` : base;
}

export function DiasDeTrabalho({ ctx, d, mexe, fazer }: { ctx: Ctx; d: Negocio; mexe: boolean; /** corre a mudança (o «mudar» do plano, com o desfazer) */ fazer?: (fn: () => void) => void }) {
  const { A, run } = ctx;
  const p = d.obra.plano!;
  const r: RegraDias = p.trabalho ?? {};
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState("");
  const gravar = (x: RegraDias) => (fazer ?? ((fn) => run(fn)))(() => A.diasDeTrabalho(d.id, x));
  const ligar = (k: "sabados" | "domingos" | "feriados") => gravar({ ...r, [k]: !r[k] });
  const solto = (k: "extra" | "fora") => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return;
    const outro = k === "extra" ? "fora" : "extra";
    gravar({ ...r, [k]: [...(r[k] ?? []), data], [outro]: (r[outro] ?? []).filter((x) => x !== data) });
    setData("");
  };
  const tirar = (k: "extra" | "fora", iso: string) => gravar({ ...r, [k]: (r[k] ?? []).filter((x) => x !== iso) });
  const chip = (on: boolean) => cn("inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
    on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card hover:border-foreground/40", !mexe && "pointer-events-none opacity-70");
  const ativo = temRegraDias(p.trabalho);

  return (
    <div className="relative">
      <Button type="button" variant={ativo ? "default" : "outline"} size="sm" className="min-h-9 rounded-full" aria-expanded={aberto} onClick={() => setAberto((x) => !x)}>
        <CalendarDays className="mr-1.5 h-4 w-4" aria-hidden="true" />Dias de trabalho<span className={cn("ml-1.5 font-normal", ativo ? "opacity-90" : "text-muted-foreground")}>· {resumoDias(p.trabalho)}</span>
      </Button>
      {aberto && (
        <div role="dialog" aria-label="Dias de trabalho da obra" className="absolute left-0 top-full z-40 mt-2 w-[min(92vw,26rem)] space-y-3 rounded-2xl border border-border bg-card p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[15px] font-semibold">Dias de trabalho desta obra</p>
              <p className="text-xs text-muted-foreground">Por omissão, só dias úteis. O que ligar entra nas datas das tarefas, no fim da obra, nas agendas e no Hoje.</p>
            </div>
            <button type="button" aria-label="Fechar" onClick={() => setAberto(false)} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-muted"><X className="h-4 w-4" /></button>
          </div>
          <div className="flex flex-wrap gap-2">
            {(["sabados", "domingos", "feriados"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={!!r[k]} disabled={!mexe} onClick={() => ligar(k)} className={chip(!!r[k])}>
                {r[k] && <Check className="h-4 w-4" aria-hidden="true" />}{k === "sabados" ? "Sábados" : k === "domingos" ? "Domingos" : "Feriados"}
              </button>
            ))}
          </div>
          {r.desde && (r.sabados || r.domingos || r.feriados) && <p className="text-xs text-muted-foreground">Vale desde {dataCurta(deIso(r.desde))}: os dias que já passaram não mudam.</p>}
          <div className="space-y-2 border-t border-border pt-3">
            <p className="text-sm font-medium">Dias soltos</p>
            {mexe && (
              <div className="flex flex-wrap gap-2">
                <input type="date" value={data} onChange={(e) => setData(e.target.value)} aria-label="O dia" className="h-10 rounded-xl border border-input bg-background px-3 text-sm" />
                <Button type="button" variant="outline" size="sm" className="min-h-10" disabled={!data} onClick={() => solto("extra")}><Plus className="mr-1 h-4 w-4" aria-hidden="true" />Trabalhar</Button>
                <Button type="button" variant="ghost" size="sm" className="min-h-10" disabled={!data} onClick={() => solto("fora")}>Não trabalhar</Button>
              </div>
            )}
            {!r.extra?.length && !r.fora?.length && <p className="text-xs text-muted-foreground">Ex.: trabalhar neste sábado, ou parar na ponte.</p>}
            <div className="flex flex-wrap gap-1.5">
              {(r.extra ?? []).map((x) => (
                <span key={"e" + x} className="inline-flex items-center gap-1 rounded-full bg-success/10 py-1 pl-2.5 pr-1 text-xs text-success">Trabalha {dataCurta(deIso(x))}
                  {mexe && <button type="button" aria-label={`Tirar ${x}`} onClick={() => tirar("extra", x)} className="grid h-6 w-6 place-items-center rounded-full hover:bg-success/20"><X className="h-3 w-3" /></button>}</span>
              ))}
              {(r.fora ?? []).map((x) => (
                <span key={"f" + x} className="inline-flex items-center gap-1 rounded-full bg-muted py-1 pl-2.5 pr-1 text-xs text-muted-foreground">Não trabalha {dataCurta(deIso(x))}
                  {mexe && <button type="button" aria-label={`Tirar ${x}`} onClick={() => tirar("fora", x)} className="grid h-6 w-6 place-items-center rounded-full hover:bg-muted-foreground/20"><X className="h-3 w-3" /></button>}</span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
