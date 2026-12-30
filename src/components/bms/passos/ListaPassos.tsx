// Os passos, por ordem. Com `marcar`, cada um é um botão que se toca quando está feito; um passo feito encolhe, para se ver logo o próximo.
import { Check, Package, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { TOM } from "../pecas";
import { horaLisboa } from "../pulse/regrasPulse";
import { Miniaturas } from "./Fotos";
import { progresso, type Feitos, type Passo } from "./regrasPassos";

const NADA: Feitos = {};

export function ListaPassos({ passos, feitos = NADA, marcar }: { passos: readonly Passo[]; feitos?: Feitos; marcar?: (id: string, feito: boolean) => void }) {
  return (
    <ol className="space-y-2.5">
      {passos.map((p, i) => {
        const f = feitos[p.id], corpo = (
          <>
            <span aria-hidden="true" className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full text-[15px] font-bold transition-colors duration-300", f ? "bg-[hsl(var(--bms-verde))] text-white" : marcar ? "bg-card text-primary shadow-cartao" : TOM.azul)}>
              {f ? <Check className="h-5 w-5 motion-safe:animate-in motion-safe:zoom-in-50" strokeWidth={3} /> : i + 1}
            </span>
            <span className="min-w-0 flex-1 space-y-2 pt-1.5">
              <span className={cn("block whitespace-pre-line break-words text-base leading-snug", f ? "text-muted-foreground" : "font-medium", f && marcar && "line-clamp-1")}>{p.texto}</span>
              {f?.em ? <span className="!mt-0.5 block text-sm font-semibold text-[hsl(var(--bms-menta-t))]">Feito às {horaLisboa(f.em)}</span> : null}
              {p.aviso && !(f && marcar) ? <span className={cn("flex items-start gap-2 rounded-2xl px-3 py-2 text-[15px]", TOM.aviso)}><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words"><span className="sr-only">Atenção: </span>{p.aviso}</span></span> : null}
              {p.material && !(f && marcar) ? <span className="flex items-start gap-2 text-[15px] text-muted-foreground"><Package className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words"><span className="sr-only">Material: </span>{p.material}</span></span> : null}
            </span>
          </>
        );
        return (
          <li key={p.id} className={cn("rounded-3xl transition-colors duration-300", marcar ? cn("p-3", f ? "bg-[hsl(var(--bms-menta)/0.45)]" : "bg-[hsl(var(--cartao-dentro))]") : "py-1")}>
            {marcar ? <button type="button" role="checkbox" aria-checked={!!f} onClick={() => marcar(p.id, !f)} className="flex min-h-11 w-full items-start gap-3 rounded-2xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"><span className="sr-only">Passo {i + 1}. </span>{corpo}</button> : <div className="flex items-start gap-3">{corpo}</div>}
            {p.fotos?.length && !(f && marcar) ? <Miniaturas fotos={p.fotos} className="mt-3 pl-12" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** «3 de 8» com a barra. */
export function BarraPassos({ passos, feitos }: { passos: readonly Passo[]; feitos: Feitos }) {
  const p = progresso(passos, feitos);
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold tabular-nums text-muted-foreground" aria-live="polite">{p.faltam ? `${p.feitos} de ${p.total} feitos` : `Os ${p.total} passos estão feitos`}</p>
      <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[hsl(var(--bms-verde))] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${(100 * p.feitos) / Math.max(1, p.total)}%` }} /></div>
    </div>
  );
}
