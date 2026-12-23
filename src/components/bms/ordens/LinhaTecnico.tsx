// Uma pessoa numa lista de escolher: quem é, o que já tem nesse dia e se pode. Nas ordens e na visita ao local.
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { textoCarga, textoIntervalo, type AvaliacaoTecnico } from "../tarefas/regrasTarefas";
import { Chip, TOM } from "./pecasOrdens";

/** `estado`: o que se diz à direita, quando não é só «livre ou ocupado». `outraArea`: avisa que não é o ofício dessa pessoa. */
export function LinhaTecnico({ a, escolhido, escolher, outraArea = true, pode = a.podeEscolher, estado }: { a: AvaliacaoTecnico; escolhido: boolean; escolher: () => void; outraArea?: boolean; pode?: boolean; estado?: ReactNode }) {
  const t = a.tecnico;
  return (
    <button type="button" role="radio" aria-checked={escolhido} disabled={!pode} onClick={escolher}
      className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl bg-card px-4 py-3 text-left shadow-cartao disabled:opacity-60", escolhido && "bg-secondary")}>
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold", escolhido ? "bg-primary text-primary-foreground" : TOM.neutro)} aria-hidden="true">{escolhido ? <Check className="h-5 w-5" /> : t.nome.split(/\s+/).map((x) => x[0]).slice(0, 2).join("")}</span>
      <span className="min-w-0 flex-1"><span className="block break-words font-bold">{t.nome}</span><span className="block break-words text-sm text-muted-foreground">{t.empresa_nome.replace(/\s*Beta$/, "")} · {textoCarga(a.carga)}</span></span>
      {estado ?? (a.ausencia === "dia" ? <Chip tom="alerta">Ausente</Chip> : a.conflitos.length ? <Chip tom="alerta">Ocupado {textoIntervalo(a.conflitos[0]!)}</Chip> : a.especialidade || !outraArea ? <Chip tom="ok">Livre</Chip> : <Chip>Livre, outra área</Chip>)}
    </button>
  );
}
