// BMG-Services (fase 1): o Responsável da ocorrência numa lista pesquisável (Popover + Command), com avatar e cargo. As pessoas são
// as ativas do RH da empresa responsável (bmg_pessoas_resumo), por isso a lista muda com a empresa. «Por atribuir» = sem responsável.
// Dentro do Dialog o Popover é `modal`: sem isso o focus trap do diálogo rouba o foco e a lista fecha-se sozinha.
import { useState } from "react";
import { Check, ChevronsUpDown, UserRoundX } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { PessoaResumo } from "@/hooks/bmg/tipos";
import { Avatar } from "../../pecas";
import type { PropsControlo } from "./SecaoForm";

export function SeletorResponsavel({ controlo, valor, pessoas, empresa, aCarregar, desativado, nomeAtual, aoMudar }: {
  controlo: PropsControlo;
  valor: string;
  pessoas: readonly PessoaResumo[];
  /** O nome curto da empresa (tom do avatar). */
  empresa: string | null;
  aCarregar: boolean;
  desativado: boolean;
  /** O nome gravado na ocorrência (editar), enquanto a lista ainda não chegou. */
  nomeAtual?: string | null;
  aoMudar: (id: string) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const escolhida = pessoas.find((p) => p.id === valor);
  const nome = escolhida?.nome ?? (valor ? nomeAtual ?? "Pessoa" : null);
  const escolher = (id: string) => { aoMudar(id); setAberto(false); };

  return (
    <Popover open={aberto} onOpenChange={setAberto} modal>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={aberto}
          aria-haspopup="listbox"
          disabled={desativado}
          {...controlo}
          className={cn(
            "flex min-h-[52px] w-full items-center gap-3 rounded-xl border border-input bg-background px-3 py-2 text-left text-sm transition-colors",
            "hover:border-[#4462ff]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4462ff] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "disabled:cursor-not-allowed disabled:opacity-60",
          )}
        >
          {nome ? <Avatar nome={nome} empresa={empresa} tamanho={34} /> : (
            <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full border border-dashed border-muted-foreground/40 text-muted-foreground" aria-hidden="true">
              <UserRoundX className="h-4 w-4" />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{nome ?? (aCarregar ? "A carregar…" : "Por atribuir")}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {escolhida?.cargo ?? (nome ? "Responsável" : "Ninguém atribuído ainda")}
            </span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[280px] p-0" align="start">
        <Command>
          <CommandInput placeholder="Procurar por nome ou cargo…" aria-label="Procurar responsável" />
          <CommandList>
            <CommandEmpty>{aCarregar ? "A carregar…" : "Ninguém com esse nome."}</CommandEmpty>
            <CommandGroup>
              <CommandItem value="Por atribuir __nenhum" onSelect={() => escolher("")} className="gap-3 py-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-dashed border-muted-foreground/40 text-muted-foreground" aria-hidden="true">
                  <UserRoundX className="h-3.5 w-3.5" />
                </span>
                <span className="flex-1 font-medium">Por atribuir</span>
                {!valor ? <Check className="h-4 w-4 text-[#4462ff]" aria-hidden="true" /> : null}
              </CommandItem>
            </CommandGroup>
            {pessoas.length ? (
              <CommandGroup heading={`Pessoas ativas${empresa ? ` da ${empresa}` : ""}`}>
                {pessoas.map((p) => (
                  <CommandItem key={p.id} value={`${p.nome} ${p.cargo ?? ""} __${p.id}`} onSelect={() => escolher(p.id)} className="gap-3 py-2">
                    <Avatar nome={p.nome} empresa={empresa} tamanho={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.nome}</span>
                      {p.cargo ? <span className="block truncate text-xs text-muted-foreground">{p.cargo}</span> : null}
                    </span>
                    {p.id === valor ? <Check className="h-4 w-4 text-[#4462ff]" aria-hidden="true" /> : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
