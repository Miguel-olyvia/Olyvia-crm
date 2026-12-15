// 15/12: a marca Interno, Subcontratado ou Por definir (vinculoTecnicos.ts). Cor e ícone diferentes (um crachá para Interno, um aperto
// de mão para Subcontratado, um ponto de interrogação para Por definir), sempre com o texto ou, na forma curta, com o texto para o leitor
// de ecrã e no title: nunca só a cor.
import { CircleHelp, Handshake, IdCard, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { textoVinculo, type TipoVinculo } from "./vinculoTecnicos";

const ESTILO: Record<TipoVinculo | "mista", { icone: typeof IdCard; cor: string }> = {
  interno: { icone: IdCard, cor: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200" },
  sub: { icone: Handshake, cor: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200" },
  mista: { icone: Users, cor: "bg-muted text-foreground/80" },
  indefinido: { icone: CircleHelp, cor: "bg-muted text-muted-foreground" },
};

/** A marca. `curta`: só o ícone (o texto fica no title e para o leitor de ecrã), para os sítios apertados. */
export function MarcaVinculo({ tipo, empresa, curta = false, className }: { tipo: TipoVinculo | "mista"; empresa?: string | null; curta?: boolean; className?: string }) {
  const { icone: I, cor } = ESTILO[tipo];
  const texto = textoVinculo(tipo, empresa);
  return (
    <span title={texto} className={cn("inline-flex min-w-0 shrink-0 items-center gap-1 rounded-full text-[11px] font-medium", curta ? "h-5 w-5 justify-center" : "max-w-[16rem] px-2 py-0.5", cor, className)}>
      <I className="h-3 w-3 shrink-0" aria-hidden="true" />
      {curta ? <span className="sr-only">{texto}</span> : <span className="truncate">{texto}</span>}
    </span>
  );
}
