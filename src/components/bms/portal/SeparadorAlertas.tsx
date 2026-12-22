// Portal do cliente: o que precisa da atenção dele. Tocar leva ao sítio certo; se for um equipamento, o 3D abre já em cima dele.
import { BellRing, ChevronRight, CircleCheck, Hourglass, TriangleAlert, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";
import { Predio } from "../Predio";
import { CARTAO, TOM, ordem } from "../pecas";
import type { Alerta, TomAlerta } from "./regrasAlertas";

const ICONE: Record<TomAlerta, typeof BellRing> = { alerta: TriangleAlert, aviso: Hourglass, azul: BellRing, ok: Wrench };

export function ListaAlertas({ alertas, aoAbrir, max }: { alertas: readonly Alerta[]; aoAbrir: (a: Alerta) => void; max?: number }) {
  if (!alertas.length) {
    return (
      <div className={cn(CARTAO, "flex items-center gap-4 p-5")}>
        <Predio semente="tudo-bem" humor="feliz" className="h-16 shrink-0" />
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-lg font-bold"><CircleCheck className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />Está tudo em ordem</p>
          <p className="text-sm text-muted-foreground">Quando houver alguma coisa a tratar, aparece aqui.</p>
        </div>
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {alertas.slice(0, max).map((a, i) => {
        const Icone = ICONE[a.tom];
        return (
          <li key={a.id} style={ordem(i)} className="bms-entra">
            <button type="button" onClick={() => aoAbrir(a)} className={cn(CARTAO, "bms-mola bms-levanta flex min-h-11 w-full items-center gap-4 p-4 text-left")}>
              <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[a.tom])}><Icone className="h-6 w-6" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block break-words font-bold">{a.titulo}</span>
                {a.texto ? <span className="block break-words text-sm text-muted-foreground">{a.texto}</span> : null}
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
