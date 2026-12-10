/**
 * As classes partilhadas do novo aspeto do RH (lote 1: Pessoas). SÓ apresentação: nada aqui decide o que se mostra.
 * Tudo por tokens do tema (primary, accent, card, border, muted), para o modo escuro acertar sozinho. O gradiente da marca
 * é o `--gradient-primary` de `index.css` (primária 262 83% 58% → acento 340 82% 52%).
 */
import { cn } from "@/lib/utils";

/** O gradiente da marca como fundo (Tailwind lê a variável do tema). */
export const GRADIENTE = "bg-[image:var(--gradient-primary)]";

/** Entrada suave (sobe e aparece); desliga-se com «reduzir movimento». */
export const ENTRADA =
  "animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-out motion-reduce:animate-none";

/** Anel de foco visível (2 px), igual em todos os controlos do RH. */
export const FOCO_RH =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** Um cartão branco de cantos de 20 px, com a sombra discreta do protótipo. */
export const CARTAO = "rounded-[20px] border border-border bg-card text-card-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.06)]";

/** Um chip de filtro redondo: o ativo cheio de primária, com sombra; o inativo branco com borda. */
export function chipRh(ativo: boolean): string {
  return cn(
    "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-semibold",
    "transition-all duration-150 motion-reduce:transition-none",
    FOCO_RH,
    ativo
      ? "border-primary bg-primary text-primary-foreground shadow-[0_4px_14px_hsl(var(--primary)/0.3)]"
      : "border-border bg-card text-foreground/80 hover:border-primary/40 hover:text-foreground",
  );
}

/** O número dentro de um chip (mais leve que o rótulo). */
export function numeroDoChip(ativo: boolean): string {
  return cn("font-mono text-xs tabular-nums", ativo ? "opacity-85" : "opacity-60");
}

/** Botão secundário de vidro, para cima do gradiente. */
export const BOTAO_VIDRO = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/40 bg-white/15 px-[18px] text-sm font-semibold text-white backdrop-blur-sm",
  "transition-all duration-200 hover:-translate-y-px hover:bg-white/25 hover:shadow-[0_4px_16px_rgba(0,0,0,0.12)] motion-reduce:transition-none motion-reduce:hover:translate-y-0",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary",
);

/** Botão primário branco, para cima do gradiente (texto na cor da marca). */
export const BOTAO_BRANCO = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white bg-white px-[18px] text-sm font-bold text-violet-700",
  "transition-all duration-200 hover:-translate-y-px hover:shadow-[0_6px_20px_rgba(0,0,0,0.18)] motion-reduce:transition-none motion-reduce:hover:translate-y-0",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary",
);

/** Botão primário com o gradiente da marca (fora do herói). */
export const BOTAO_GRADIENTE = cn(
  GRADIENTE,
  "border-transparent text-white shadow-[0_6px_20px_hsl(var(--primary)/0.3)] hover:opacity-95",
);
