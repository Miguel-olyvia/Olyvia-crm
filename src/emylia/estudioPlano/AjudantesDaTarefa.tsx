// 2/12 (Rúben: «caso tenha técnicos dentro do técnico deve aparecer aqui a checkbox bonita para selecionar um ou vários dos seus técnicos
// para esta função, o que diminui o tempo da tarefa»). Por baixo de «Quem faz»: quando o técnico da tarefa é responsável de outros (as
// chefias da equipa, equipasObra.ts), escolhem-se os que o ajudam. Ficam em todas as microtarefas (Micro.tecs) e a tarefa encurta: as horas
// de trabalho dividem-se pelas pessoas (A.microtarefas, «ajudantes»). As tarefas seguintes andam com ela.
import { Check, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { TECS, type Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { ajudantesDaLista, listaMicro } from "../microtarefas";
import { tecnicosDe, useEquipasObra } from "../equipa/equipasObra";
import { funcaoNaObra } from "../equipa/tecnicos";

const iniciais = (n: string) => n.split(" ").map((x) => x[0]).slice(0, 2).join("").toUpperCase();
const diasTxt = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

export function AjudantesDaTarefa({ ctx, d, ti, mexe, ocupado }: {
  ctx: Ctx; d: Negocio; ti: number; mexe: boolean; ocupado: (tec: string) => string | null;
}) {
  useEquipasObra(); // a hierarquia das equipas mudou: volta a desenhar
  const p = d.obra.plano, t = p?.tasks[ti];
  const meus = tecnicosDe(t?.tec);
  if (!p || !t?.tec || !meus.length) return null;
  const L = listaMicro(t, ctx.S, p);
  const { todos, alguns } = ajudantesDaLista(L, t.tec);
  const chefe = TECS.find((x) => x.id === t.tec);
  const primeiro = (chefe?.n ?? "").split(" ")[0] || "o responsável";
  const pode = mexe && L.length > 0;
  const trocar = (x: string) => {
    const novos = todos.includes(x) ? todos.filter((y) => y !== x) : [...todos.filter((y) => meus.includes(y)), x];
    ctx.run(() => { ctx.A.microtarefas(d.id, ti, { k: "ajudantes", tecs: novos }); });
  };
  const n = 1 + todos.length;
  return (
    <fieldset className="mt-2 rounded-2xl border border-border bg-muted/25 p-3">
      <legend className="sr-only">Os técnicos de {chefe?.n ?? "o responsável"} nesta tarefa</legend>
      <p className="flex items-center gap-1.5 text-sm font-medium" aria-hidden="true">
        <Users className="h-4 w-4 text-primary" />Com os técnicos de {primeiro}
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {meus.map((x) => {
          const tec = TECS.find((y) => y.id === x);
          const nome = tec?.n ?? x, sim = todos.includes(x), parte = !sim && alguns.includes(x), oc = ocupado(x);
          return (
            <label key={x} className={cn("group relative flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border bg-card px-3 py-2 transition-all",
              sim ? "border-primary bg-primary/[0.06] shadow-sm" : "border-border hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm",
              !pode && "cursor-default opacity-70 hover:translate-y-0 hover:shadow-none")}>
              <input type="checkbox" className="peer sr-only" checked={sim} disabled={!pode} onChange={() => trocar(x)}
                aria-label={`${nome}${oc ? ` (${oc})` : ""}: ajuda ${primeiro} nesta tarefa`}
                ref={(el) => { if (el) el.indeterminate = parte; }} />
              <span aria-hidden="true" className={cn("relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-semibold transition-colors",
                sim ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary")}>
                {sim ? <Check className="h-4 w-4" strokeWidth={3} /> : iniciais(nome)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium">{nome}</span>
                <span className={cn("block truncate text-xs", oc ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>
                  {oc ? `Ocupado: ${oc}` : parte ? "Só nalgumas microtarefas" : tec ? funcaoNaObra(tec) : "Técnico"}
                </span>
              </span>
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-xl ring-primary/40 peer-focus-visible:ring-2" />
            </label>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted-foreground" role="status">
        {!L.length ? "Esta tarefa não tem microtarefas: junte-as primeiro, em baixo."
          : n > 1 ? `${n} pessoas em todas as microtarefas: as horas dividem-se e a tarefa dura ${diasTxt(t.dur)}. As seguintes andam com ela.`
            : `Só ${primeiro}: a tarefa dura ${diasTxt(t.dur)}. Escolher técnicos dele encurta-a.`}
      </p>
    </fieldset>
  );
}
