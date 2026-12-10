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
  "transition-all duration-200 hover:-translate-y-px hover:bg-white/25 hover:text-white hover:shadow-[0_4px_16px_rgba(0,0,0,0.12)] motion-reduce:transition-none motion-reduce:hover:translate-y-0",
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

/* ---- Lote 2: a ficha da pessoa ---- */

/**
 * O fundo do herói escuro da ficha (o roxo profundo do protótipo, com um brilho rosa no canto): fixo nos dois modos, porque
 * o texto por cima é sempre branco. No escuro fica um pouco mais fundo e ganha uma borda ténue para se destacar do fundo.
 */
export const HERO_ESCURO =
  "relative overflow-hidden rounded-3xl bg-[#1F0B41] text-white shadow-[0_18px_40px_rgba(31,11,65,0.28)] dark:bg-[#170832] dark:ring-1 dark:ring-white/10";

/** Um botão de vidro pequeno (44 px) para cima do herói escuro: navegação e Fechar. */
export const BOTAO_VIDRO_ICONE = cn(
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/10 p-0 text-white",
  "transition-colors duration-150 hover:bg-white/20 hover:text-white disabled:pointer-events-none disabled:opacity-40 motion-reduce:transition-none",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#1F0B41]",
);

/** Pílulas em cima do herói escuro (estado do acesso, do contrato, arquivado). O texto diz sempre o estado. */
export const PILULA_HERO = "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold";
export const PILULA_HERO_TONS = {
  vidro: "border border-white/30 bg-white/10 text-white",
  cheia: "bg-white/15 text-white",
  acento: "bg-[hsl(340_82%_52%/0.28)] text-[#FFD3E3]",
} as const;

/**
 * O que vai dentro da parte que rola da ficha: os cartões dos separadores (`ui/card`, que não se altera) ganham o aspeto novo
 * por herança de classes, sem reescrever cada componente: cantos de 20 px e a sombra discreta, títulos de secção a roxo
 * profundo e a negrito, e os ícones dos títulos na cor da marca (só os que eram cinzentos; os verdes de «feito» ficam).
 * Os diálogos abrem num portal e não são apanhados.
 */
export const CONTEUDO_FICHA_RH = cn(
  "[&_.rounded-xl.border.bg-card]:rounded-[20px] [&_.rounded-xl.border.bg-card]:shadow-[0_1px_2px_hsl(var(--primary)/0.06)]",
  "[&_h3.tracking-tight]:font-bold [&_h3.tracking-tight]:text-violet-950 dark:[&_h3.tracking-tight]:text-violet-200",
  "[&_h2.tracking-tight]:font-bold [&_h2.tracking-tight]:text-violet-950 dark:[&_h2.tracking-tight]:text-violet-200",
  "[&_h3.tracking-tight>svg.text-muted-foreground]:text-primary dark:[&_h3.tracking-tight>svg.text-muted-foreground]:text-violet-300",
);

/**
 * Os ofícios de obra da pessoa (cartão do RH real, `hr/PessoaOficiosObraCard`, que se usa igual no /rh): cada ofício, que é
 * um `label` ligado à sua caixa, passa a pílula; o marcado fica com o tom da marca. Só classes por herança: a caixa, o
 * rótulo e a associação ficam exatamente iguais.
 */
export const OFICIOS_EM_PILULA = cn(
  "[&_.grid:has(>label[for^=hr-oficio-])]:flex [&_.grid:has(>label[for^=hr-oficio-])]:flex-wrap",
  "[&_label[for^=hr-oficio-]]:min-h-11 [&_label[for^=hr-oficio-]]:rounded-full [&_label[for^=hr-oficio-]]:border [&_label[for^=hr-oficio-]]:border-border",
  "[&_label[for^=hr-oficio-]]:bg-card [&_label[for^=hr-oficio-]]:px-3.5 [&_label[for^=hr-oficio-]]:py-1.5 [&_label[for^=hr-oficio-]]:font-medium",
  "[&_label[for^=hr-oficio-]]:transition-colors motion-reduce:[&_label[for^=hr-oficio-]]:transition-none",
  "[&_label[for^=hr-oficio-]:has([data-state=checked])]:border-primary/40 [&_label[for^=hr-oficio-]:has([data-state=checked])]:bg-primary/10",
  "[&_label[for^=hr-oficio-]:has([data-state=checked])]:text-violet-800 dark:[&_label[for^=hr-oficio-]:has([data-state=checked])]:bg-primary/20 dark:[&_label[for^=hr-oficio-]:has([data-state=checked])]:text-violet-200",
);

/**
 * O fundo da ficha: o fundo do tema com um véu ténue da primária por cima (o lilás claro do protótipo; no escuro, quase
 * nada). É uma imagem por cima da cor, por isso continua opaco (a barra colada dos separadores tapa o que rola por baixo).
 */
export const FUNDO_FICHA_RH =
  "bg-background bg-[image:linear-gradient(hsl(var(--primary)/0.035),hsl(var(--primary)/0.035))]";
