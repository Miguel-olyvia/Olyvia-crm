// Os edifícios de demonstração, sempre à vista no topo de Clientes e de Edifícios (29/12/2026: estavam só atrás de um filtro e não se davam por eles).
// Continuam a não contar com os clientes verdadeiros. Cada um abre logo o edifício em 3D.
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import type { Edificio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { CARTAO, ordem } from "../pecas";
import { Predio } from "../Predio";
import { nomeSemDemonstracao } from "./regrasLista";

export function ParaMostrar({ edificios, clienteId }: { edificios: readonly Edificio[]; /** Para abrir a ficha com todos. */ clienteId: string }) {
  if (!edificios.length) return null;
  return (
    <section aria-label="Edifícios de demonstração" className="space-y-3">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 className="min-w-0 text-lg font-semibold">Para mostrar<span className="block text-sm font-normal text-muted-foreground">não contam como clientes</span></h2>
        <Link to={`/bmg/clientes/${clienteId}`} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-bold text-primary hover:underline">Abrir a ficha<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {edificios.map((e, i) => (
          <li key={e.id} className="bms-entra" style={ordem(i)}>
            <Link to={`/bmg/edificios/${e.id}?ver=3d`} className={cn(CARTAO, "bms-mola bms-levanta flex h-full min-h-16 items-center gap-4 px-4 py-2.5 sm:min-h-20 sm:py-4")}>
              <Predio semente={e.id} humor="feliz" className="h-12 shrink-0 sm:h-16" />
              <span className="min-w-0 flex-1"><span className="block break-words font-bold leading-snug">{nomeSemDemonstracao(e.nome)}</span><span className="mt-0.5 hidden text-sm sm:block text-muted-foreground">Ver em 3D</span></span>
              <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
