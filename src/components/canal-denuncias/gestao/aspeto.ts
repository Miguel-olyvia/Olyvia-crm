// Aspeto da gestão de denúncias do RH (lote 5), o mesmo das outras páginas de Recursos Humanos. As classes vivem aqui porque o
// canal não importa do RH (ver semBase.test.ts); são só apresentação. O cabeçalho partilhado (`comum/CabecalhoPagina`, que não
// se altera) fica dentro de um herói com o gradiente da marca e ganha texto branco por herança: as migalhas, a ligação, o
// título, o subtítulo e a organização são os mesmos. Igual ao herói da «minha área» (`minhaArea/PaginaDenuncias`).
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export const HEROI = cn(
  "relative space-y-6 overflow-hidden rounded-3xl bg-[image:var(--gradient-primary)] px-6 py-7 text-white sm:px-9 sm:py-9",
  "shadow-[0_18px_40px_hsl(var(--primary)/0.28)] animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-out motion-reduce:animate-none",
  "[&_header]:relative [&_header]:z-[1] [&_header]:items-end [&_header]:gap-y-5",
  "[&_nav_ol]:text-white/90 [&_nav_li[aria-current]]:font-semibold [&_nav_li[aria-current]]:text-white",
  "[&_nav_a]:underline-offset-4 [&_nav_a:hover]:text-white [&_nav_a:hover]:underline",
  "[&_nav_a:focus-visible]:ring-white [&_nav_a:focus-visible]:ring-offset-primary",
  "[&_h1]:text-4xl [&_h1]:font-extrabold [&_h1]:leading-none [&_h1]:tracking-[-0.04em] [&_h1]:text-white sm:[&_h1]:text-[56px]",
  "[&_header_p]:text-[15px] [&_header_p]:text-white/90 [&_header_p>svg]:text-white",
);

/** A grelha ténue por cima do gradiente (decorativa), igual à do herói do RH. */
export const GRELHA: CSSProperties = {
  backgroundImage:
    "linear-gradient(rgba(255,255,255,.09) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.09) 1px, transparent 1px)",
  backgroundSize: "28px 28px",
  WebkitMaskImage: "linear-gradient(90deg, transparent 20%, #000)",
  maskImage: "linear-gradient(90deg, transparent 20%, #000)",
};

/** Um cartão branco de cantos de 20 px, com a sombra discreta do RH. */
export const CARTAO = "rounded-[20px] border border-border bg-card text-card-foreground shadow-[0_1px_2px_hsl(var(--primary)/0.06)]";

/** Os separadores em pílula do RH por cima das abas sublinhadas (só classes; o Radix trata das setas e do estado). */
export const LISTA_PILULA =
  "w-full max-w-full gap-1 rounded-2xl border border-border bg-card p-[5px] text-foreground/80 shadow-[0_1px_2px_hsl(var(--primary)/0.06)] sm:w-fit";
export const ABA_PILULA = cn(
  "min-h-[42px] rounded-xl border-0 px-[18px] font-semibold text-foreground/75 hover:bg-muted hover:text-foreground",
  "focus-visible:ring-0 focus-visible:outline-primary focus-visible:outline-offset-2 dark:focus-visible:outline-violet-300",
  "data-[state=active]:bg-[image:var(--gradient-primary)] data-[state=active]:font-semibold data-[state=active]:text-white dark:data-[state=active]:text-white",
  "data-[state=active]:shadow-[0_6px_18px_hsl(var(--primary)/0.3)]",
);

/** Um campo (pesquisa, seletor) de cantos de 12 px; a pesquisa num lilás ténue, como no protótipo. */
export const CAMPO = "rounded-xl border-border bg-card";
export const CAMPO_PESQUISA =
  "rounded-xl border-transparent bg-primary/[0.05] focus-visible:border-primary/40 focus-visible:bg-card dark:bg-primary/10";

/** Botão secundário: branco com borda, o texto nunca perde contraste ao passar. */
export const BOTAO_CONTORNO = cn(
  "rounded-xl border-border bg-card font-semibold text-foreground",
  "transition-colors duration-200 hover:border-primary/40 hover:bg-card hover:text-foreground motion-reduce:transition-none",
);
