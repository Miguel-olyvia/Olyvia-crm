// Escolher um de vários numa lista que abre (empresa, ordem, ano).
import { ChevronDown } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function Escolha<T extends string>({ rotulo, valor, opcoes, aoMudar }: { rotulo: string; valor: T; opcoes: readonly { id: T; nome: string }[]; aoMudar: (v: T) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><button type="button" aria-label={`${rotulo}: ${opcoes.find((o) => o.id === valor)?.nome ?? ""}`} className="bms-mola inline-flex min-h-12 items-center gap-2 rounded-full bg-card px-5 text-[15px] font-bold shadow-cartao">{opcoes.find((o) => o.id === valor)?.nome ?? opcoes[0]?.nome}<ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="rounded-3xl border-0 p-2 shadow-cartao"><DropdownMenuRadioGroup value={valor} onValueChange={(v) => aoMudar(v as T)}>{opcoes.map((o) => <DropdownMenuRadioItem key={o.id} value={o.id} className="min-h-11 rounded-2xl pr-4 text-[15px]">{o.nome}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup></DropdownMenuContent>
    </DropdownMenu>
  );
}
