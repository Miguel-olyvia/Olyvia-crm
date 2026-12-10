/**
 * Os separadores em pílula do novo aspeto do RH, por cima de `ui/tabs` (que não se altera): só classes. A barra é um cartão
 * branco arredondado; o separador ativo leva o gradiente da marca. Setas, Home e End vêm do Radix, como antes.
 *
 * O contador segue o mesmo padrão das abas sublinhadas (`ficha-comum/AbasSublinhadas`): a pastilha é só para a vista
 * (`aria-hidden`) e o leitor de ecrã ouve o número em texto, por isso o nome acessível de cada separador não muda.
 */
import type { ComponentPropsWithoutRef } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export function ListaSeparadoresRh({ className, ...props }: ComponentPropsWithoutRef<typeof TabsList>) {
  return (
    <TabsList
      className={cn(
        "flex h-auto w-full max-w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-2xl border border-border bg-card p-[5px] text-foreground/80 shadow-[0_1px_2px_hsl(var(--primary)/0.06)] sm:w-fit",
        className,
      )}
      {...props}
    />
  );
}

interface SeparadorRhProps extends Omit<ComponentPropsWithoutRef<typeof TabsTrigger>, "children"> {
  rotulo: string;
  contador?: number;
  /** O que o leitor de ecrã ouve a seguir ao nome (por omissão, vírgula e o número); só com `contador`. */
  contadorLeitor?: string;
}

/** As classes de um separador em pílula (para quem precisa de um `TabsTrigger` com conteúdo próprio). */
export const CLASSE_SEPARADOR_RH = cn(
  "group min-h-[42px] shrink-0 gap-2 rounded-xl px-[18px] py-2 text-sm font-semibold text-foreground/75 shadow-none",
  "transition-all duration-200 hover:bg-muted hover:text-foreground motion-reduce:transition-none",
  "focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
  "data-[state=active]:bg-[image:var(--gradient-primary)]",
  "data-[state=active]:text-white data-[state=active]:shadow-[0_6px_18px_hsl(var(--primary)/0.3)]",
);

/** A pastilha do contador dentro de um separador em pílula. */
export const CLASSE_CONTADOR_RH =
  "rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-pink-700 group-data-[state=active]:bg-white/25 group-data-[state=active]:text-white dark:text-pink-300";

export function SeparadorRh({ rotulo, contador, contadorLeitor, className, ...props }: SeparadorRhProps) {
  return (
    <TabsTrigger
      className={cn(CLASSE_SEPARADOR_RH, className)}
      {...props}
    >
      {rotulo}
      {contador !== undefined && (
        <>
          <span
            aria-hidden="true"
            className={CLASSE_CONTADOR_RH}
          >
            {contador}
          </span>
          <span className="sr-only">{contadorLeitor ?? `, ${contador}`}</span>
        </>
      )}
    </TabsTrigger>
  );
}
