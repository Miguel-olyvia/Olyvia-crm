import { Building, Building2, Dumbbell, Factory, GraduationCap, HeartPulse, Home, Hotel, ShoppingBag, Utensils, type LucideIcon } from "lucide-react";
import { TIPOS_EDIFICIO, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { TOM, type Tom } from "../pecas";

const ICONE_TIPO: Record<TipoEdificio, LucideIcon> = { escritorio: Building2, predio: Building, escola: GraduationCap, ginasio: Dumbbell, hotel: Hotel, saude: HeartPulse, comercio: ShoppingBag, restaurante: Utensils, industria: Factory, outro: Home };

const TONS: readonly Tom[] = ["azul", "pessego", "menta", "lilas", "aviso", "alerta"];

/** Que tipo de edifício é. Serve à chamada do comercial, ao portal do cliente e, em `grande`, à página de contacto. */
export function EscolhaTipoEdificio({ valor, aoMudar, grande }: { valor: TipoEdificio | null; aoMudar: (t: TipoEdificio) => void; grande?: boolean }) {
  if (grande) return (
    <div role="group" aria-label="Tipo de edifício" className="grid grid-cols-2 gap-2 sm:grid-cols-5 sm:gap-2.5">
      {TIPOS_EDIFICIO.map(({ id, nome }, i) => { const Icone = ICONE_TIPO[id], tom = TOM[TONS[i % TONS.length]!]; return (
        <button key={id} type="button" aria-pressed={valor === id} onClick={() => aoMudar(id)} className={cn("bms-mola flex min-h-[4.25rem] min-w-0 items-center gap-2 rounded-3xl px-2.5 text-left text-sm font-bold sm:min-h-28 sm:flex-col sm:justify-center sm:px-1 sm:text-center", valor === id ? cn(tom, "ring-[3px] ring-primary") : "bg-[hsl(var(--cartao-dentro))]")}>
          <span className={cn("grid h-9 w-9 shrink-0 sm:h-11 sm:w-11 place-items-center rounded-full", valor === id ? "bg-card" : tom)}><Icone className="h-5 w-5" aria-hidden="true" /></span><span className="min-w-0 break-words">{nome}</span>
        </button>); })}
    </div>
  );
  return (
    <div role="group" aria-label="Tipo de edifício" className="flex flex-wrap gap-2">
      {TIPOS_EDIFICIO.map(({ id, nome }) => { const Icone = ICONE_TIPO[id], sim = valor === id; return (
        <button key={id} type="button" aria-pressed={sim} onClick={() => aoMudar(id)} className={cn("bms-mola inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold", sim ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground hover:text-foreground")}>
          <Icone className="h-4 w-4" aria-hidden="true" />{nome}
        </button>); })}
    </div>
  );
}
