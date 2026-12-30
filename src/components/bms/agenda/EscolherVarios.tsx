// Um filtro com caixas para marcar várias de uma vez (empresas, clientes). Cada marca conta logo, sem botão de aplicar.
import { useId, useState } from "react";
import { ChevronDown, Search, X, type LucideIcon } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { casaCom } from "../clientes/regrasClientes";
import { resumoEscolha, type Opcao } from "./regrasTrabalhos";

export function EscolherVarios({ todos, muitos, Icone, opcoes, escolhidos, aoMudar, nota, className }: {
  /** Como se chama sem nada escolhido («Clientes») e com vários («clientes»). */
  todos: string; muitos: string; Icone: LucideIcon; opcoes: readonly Opcao[]; escolhidos: readonly string[]; aoMudar: (ids: string[]) => void; nota?: string; className?: string;
}) {
  const id = useId(), [aberto, setAberto] = useState(false), [texto, setTexto] = useState(""), [topo, setTopo] = useState<ReadonlySet<string>>(new Set());
  const vistas = opcoes.filter((o) => casaCom(texto, [o.nome])), ordenadas = [...vistas.filter((o) => topo.has(o.id)), ...vistas.filter((o) => !topo.has(o.id))];
  const marcar = (x: string) => aoMudar(escolhidos.includes(x) ? escolhidos.filter((y) => y !== x) : [...escolhidos, x]), ha = escolhidos.length > 0;
  return (
    // os já escolhidos vêm primeiro ao abrir, e não mudam de sítio enquanto se marca
    <Popover open={aberto} onOpenChange={(o) => { setAberto(o); if (o) { setTopo(new Set(escolhidos)); setTexto(""); } }}>
      <div className={cn("relative inline-flex min-w-0 max-w-full", className)}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={ha ? `${todos}: ${resumoEscolha(escolhidos, opcoes, todos, muitos)}` : `Filtrar por ${muitos}`}
            className={cn("bms-mola flex h-12 min-w-0 max-w-full items-center gap-2 rounded-full pl-4 text-[15px] font-bold shadow-cartao focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", ha ? "bg-primary pr-12 text-primary-foreground" : "bg-card pr-4")}>
            <Icone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{resumoEscolha(escolhidos, opcoes, todos, muitos)}</span>
            {ha ? null : <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-180")} aria-hidden="true" />}
          </button>
        </PopoverTrigger>
        {ha ? <button type="button" onClick={() => aoMudar([])} aria-label={`Limpar ${muitos}`} className="bms-mola absolute right-0.5 top-0.5 grid h-11 w-11 place-items-center rounded-full text-primary-foreground hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="h-4 w-4" aria-hidden="true" /></button> : null}
      </div>
      <PopoverContent align="start" sideOffset={8} collisionPadding={12} className="flex max-h-[min(28rem,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-2 rounded-[1.75rem] border-0 p-3 shadow-lg">
        {opcoes.length > 7 ? (
          <div className="relative shrink-0">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" aria-label={`Procurar ${muitos}`} placeholder="Procurar" value={texto} onChange={(e) => setTexto(e.target.value)} className="h-11 rounded-full border-0 bg-muted pl-10" />
          </div>
        ) : null}
        <ul className="min-h-0 flex-1 overflow-y-auto" aria-label={todos}>
          {ordenadas.map((o) => (
            <li key={o.id}>
              <label htmlFor={`${id}-${o.id}`} className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 text-[15px] hover:bg-muted", escolhidos.includes(o.id) && "font-bold")}>
                <Checkbox id={`${id}-${o.id}`} checked={escolhidos.includes(o.id)} onCheckedChange={() => marcar(o.id)} className="h-6 w-6 shrink-0 rounded-lg" />
                <span className="min-w-0 flex-1 break-words">{o.nome}</span>
                {o.n != null ? <span className="shrink-0 text-sm font-normal tabular-nums text-muted-foreground">{o.n}</span> : null}
              </label>
            </li>
          ))}
          {ordenadas.length ? null : <li className="px-3 py-4 text-sm text-muted-foreground">{opcoes.length ? "Nenhum com esse nome." : "Nada para escolher aqui."}</li>}
        </ul>
        {nota ? <p className="shrink-0 px-3 pb-1 text-xs text-muted-foreground">{nota}</p> : null}
      </PopoverContent>
    </Popover>
  );
}
