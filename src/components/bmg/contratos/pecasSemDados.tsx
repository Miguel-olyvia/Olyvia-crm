// BMG-Services (16/12): as peças dos ecrãs que chegam antes das tabelas (Agenda, Equipas, Portal, Contratos, Faturação). Regra
// única para as ações que precisam da base de dados: o botão aparece no sítio do protótipo, DESATIVADO, com a dica «Disponível
// na fase N» (no título, para o rato, e ligada ao botão por aria-describedby, para leitores de ecrã). Fica focável (aria-disabled
// em vez de disabled) para a dica se ler também com o teclado. Nenhum clique faz nada.
import { useId, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Tabela, VazioIlustrado } from "../pecas";

/** A fase em que cada parte chega (vault/olyvia-edificios/PENDENTE-continuar.md). */
export const FASE = { contratos: 3, faturacao: 3, agenda: 4, equipas: 4, portal: 5 } as const;

export const dicaFase = (fase: number) => `Disponível na fase ${fase}`;

/** O botão de uma ação que ainda não tem base de dados: visível, desativado, com a dica da fase. */
export function BotaoFase({ fase, icone: Icone, children, variante = "default", tamanho = "lg", className }: {
  fase: number;
  icone?: LucideIcon;
  children: ReactNode;
  variante?: "default" | "outline";
  tamanho?: "lg" | "sm" | "default";
  className?: string;
}) {
  const id = useId();
  const dica = dicaFase(fase);
  return (
    <>
      <Button type="button" size={tamanho} variant={variante} aria-disabled="true" aria-describedby={id} title={dica}
        data-fase={fase} onClick={(e) => e.preventDefault()}
        className={cn("cursor-not-allowed gap-1.5 opacity-55 hover:opacity-55", className)}>
        {Icone ? <Icone className="h-4 w-4" aria-hidden="true" /> : null}{children}
      </Button>
      <span id={id} className="sr-only">{dica}</span>
    </>
  );
}

/** A tabela do protótipo só com os cabeçalhos e, no corpo, o estado vazio (sem linhas inventadas). */
export function TabelaVazia({ colunas, titulo, texto, rotulo }: { colunas: readonly string[]; titulo: string; texto?: ReactNode; rotulo: string }) {
  return (
    <Tabela>
      <Table aria-label={rotulo}>
        <TableHeader>
          <TableRow>{colunas.map((c) => <TableHead key={c}>{c}</TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={colunas.length} className="p-0">
              <VazioIlustrado titulo={titulo} texto={texto} className="border-0 shadow-none" />
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Tabela>
  );
}

/** A nota de apoio por baixo do cabeçalho (o `nota-rh` do protótipo): ícone e texto. */
export function NotaApoio({ icone: Icone, children }: { icone: LucideIcon; children: ReactNode }) {
  return (
    <p className="bmg-vidro flex items-start gap-2.5 rounded-xl px-4 py-3 text-sm text-muted-foreground">
      <Icone className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--bmg-a-t)]" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
