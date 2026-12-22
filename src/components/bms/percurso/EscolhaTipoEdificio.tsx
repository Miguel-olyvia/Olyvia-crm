import { Building, Building2, Dumbbell, Factory, GraduationCap, HeartPulse, Home, Hotel, ShoppingBag, Utensils, type LucideIcon } from "lucide-react";
import { TIPOS_EDIFICIO, type TipoEdificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";

const ICONE_TIPO: Record<TipoEdificio, LucideIcon> = { escritorio: Building2, predio: Building, escola: GraduationCap, ginasio: Dumbbell, hotel: Hotel, saude: HeartPulse, comercio: ShoppingBag, restaurante: Utensils, industria: Factory, outro: Home };

/** Que tipo de edifício é. Serve à chamada do comercial e ao portal do cliente. */
export function EscolhaTipoEdificio({ valor, aoMudar }: { valor: TipoEdificio | null; aoMudar: (t: TipoEdificio) => void }) {
  return (
    <div role="group" aria-label="Tipo de edifício" className="flex flex-wrap gap-2">
      {TIPOS_EDIFICIO.map(({ id, nome }) => { const Icone = ICONE_TIPO[id], sim = valor === id; return (
        <button key={id} type="button" aria-pressed={sim} onClick={() => aoMudar(id)} className={cn("bms-mola inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold", sim ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground hover:text-foreground")}>
          <Icone className="h-4 w-4" aria-hidden="true" />{nome}
        </button>); })}
    </div>
  );
}
