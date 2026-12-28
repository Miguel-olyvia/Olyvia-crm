// Uma cobrança numa linha: quem, o quê, quanto e o que se passa. O cartão todo abre a janela onde se trata dela.
import { BadgeCheck, CircleSlash, Clock, Hourglass, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARTAO, Chip, TOM, ordem } from "../pecas";
import { dinheiro } from "../percurso/regrasPercurso";
import { estadoDaCobranca, periodoDaCobranca, situacaoDaCobranca, type Cobranca, type SituacaoCobranca } from "./regrasCobrancas";

const ICONE: Record<SituacaoCobranca, LucideIcon> = { avisada: Hourglass, atraso: TriangleAlert, a_receber: Clock, paga: BadgeCheck, anulada: CircleSlash };

/** `nome` em falta: já se está na ficha do cliente, e a linha começa pelo que se cobra. */
export function LinhaCobranca({ cobranca: c, nome, dia, i, abrir, ver }: { /** A fatura do TOConline pede que alguém a veja. */ ver?: boolean; cobranca: Cobranca; nome?: string; dia: string; i: number; abrir: () => void }) {
  const Icone = ICONE[situacaoDaCobranca(c, dia)], e = estadoDaCobranca(c, dia);
  return (
    <li style={ordem(i)} className="bms-entra">
      <button type="button" onClick={abrir} className={cn(CARTAO, "bms-mola bms-levanta flex w-full items-center gap-3 p-4 text-left sm:gap-4")}>
        <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[e.tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="min-w-0 flex-1 basis-40">
            <span className="block break-words font-bold leading-snug">{nome ?? c.descricao}</span>
            <span className="mt-0.5 line-clamp-2 break-words text-sm text-muted-foreground">{[nome ? c.descricao : null, periodoDaCobranca(c), c.documento ? `Fatura ${c.documento}` : null].filter(Boolean).join(" · ")}</span>
          </span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className={cn("text-lg font-bold tabular-nums", c.estado === "anulada" && "line-through")}>{dinheiro(Number(c.total))}</span><Chip tom={e.tom}>{e.texto}</Chip>{ver ? <Chip tom="aviso">Ver a fatura</Chip> : null}</span>
        </span>
      </button>
    </li>
  );
}
