/**
 * Uma pílula de estado (acesso, contrato, admissão): o texto é sempre o mesmo de antes, aqui só muda o aspeto. Cores suaves
 * com par para o modo escuro; o tom nunca é a única pista (o texto diz o estado).
 */
import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export type TomPilula = "primario" | "contorno" | "neutro" | "sucesso" | "info" | "aviso" | "perigo" | "acento" | "suave";

const TONS: Record<TomPilula, string> = {
  primario: "border-transparent bg-primary text-primary-foreground",
  contorno: "border-primary/40 bg-card text-violet-700 dark:text-violet-300",
  neutro: "border-border bg-card text-muted-foreground",
  sucesso: "border-transparent bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  info: "border-transparent bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  aviso: "border-transparent bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  perigo: "border-transparent bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  acento: "border-transparent bg-accent/10 text-pink-700 dark:bg-accent/20 dark:text-pink-300",
  suave: "border-transparent bg-primary/10 text-violet-700 dark:bg-primary/20 dark:text-violet-300",
};

interface PilulaRhProps extends HTMLAttributes<HTMLSpanElement> {
  tom: TomPilula;
}

export function PilulaRh({ tom, className, ...props }: PilulaRhProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        TONS[tom],
        className,
      )}
      {...props}
    />
  );
}

/** O tom de uma variante antiga do `Badge` (para os selos que já decidem a variante noutro sítio). */
export function tomDaVariante(variante: "default" | "secondary" | "outline" | "destructive"): TomPilula {
  if (variante === "default") return "primario";
  if (variante === "destructive") return "perigo";
  if (variante === "secondary") return "neutro";
  return "contorno";
}
