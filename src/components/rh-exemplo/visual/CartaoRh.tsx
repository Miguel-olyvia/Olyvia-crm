/**
 * O cartão do novo aspeto do RH: branco (card), cantos de 20 px, borda fina e sombra discreta, com entrada suave.
 * `CabecalhoCartaoRh` é a faixa de cima (título, ajuda e ações), separada do conteúdo por uma linha fina.
 */
import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CARTAO, ENTRADA } from "./estilos";

interface CartaoRhProps extends HTMLAttributes<HTMLDivElement> {
  /** Sem a animação de entrada (por exemplo, dentro de algo que já anima). */
  semEntrada?: boolean;
  /** Um cartão de aviso (borda e fundo âmbar suaves). */
  aviso?: boolean;
}

export function CartaoRh({ semEntrada, aviso, className, ...props }: CartaoRhProps) {
  return (
    <div
      className={cn(
        CARTAO,
        "overflow-hidden",
        aviso && "border-amber-300/70 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/5",
        !semEntrada && ENTRADA,
        className,
      )}
      {...props}
    />
  );
}

interface CabecalhoCartaoRhProps {
  children: ReactNode;
  /** As ações à direita (botões, interruptores). */
  acoes?: ReactNode;
  className?: string;
}

export function CabecalhoCartaoRh({ children, acoes, className }: CabecalhoCartaoRhProps) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3 border-b border-border/70 px-5 py-4 sm:px-6", className)}>
      <div className="min-w-0 space-y-1">{children}</div>
      {acoes && <div className="flex flex-wrap items-center gap-3">{acoes}</div>}
    </div>
  );
}
