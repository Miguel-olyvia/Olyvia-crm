import type { ReactNode } from "react";
import { Phone } from "lucide-react";
import { cn } from "@/lib/utils";
import { Chip, TOM } from "../../pecas";
import { paraMarcar, type ContactoGuia } from "./regrasGuia";

/** Um contacto: toca-se no telefone e liga. */
export function Contacto({ c, forte, deServico, lado }: { c: ContactoGuia; forte?: boolean; deServico?: boolean; lado?: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 px-1"><p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-bold">{c.nome}</span>{deServico ? <Chip tom="ok">De serviço agora</Chip> : null}</p>{c.papel ? <p className="break-words text-sm text-muted-foreground">{c.papel}</p> : null}{c.nota ? <p className="break-words text-sm">{c.nota}</p> : null}</div>
        {lado}
      </div>
      {c.telefones.length ? <div className="flex flex-wrap gap-2">{c.telefones.map((n) => (
        <a key={n} href={paraMarcar(n)} aria-label={`Ligar a ${c.nome}, ${n}`} className={cn("bms-mola inline-flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] font-bold tabular-nums", forte ? "bg-primary text-primary-foreground" : TOM.azul)}><Phone className="h-4 w-4" aria-hidden="true" />{n}</a>
      ))}</div> : <p className="px-1 text-sm font-semibold text-muted-foreground">Falta o telefone</p>}
    </div>
  );
}
