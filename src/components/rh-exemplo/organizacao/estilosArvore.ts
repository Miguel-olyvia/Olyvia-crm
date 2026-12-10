/** Constantes partilhadas pelas linhas da árvore da organização (à parte dos componentes, para o fast refresh). */

/** O identificador do cartão de um item: é o que dá o nome acessível ao `treeitem` (`aria-labelledby`). */
export const idRotuloNo = (id: string): string => `rhOrg-no-${id}`;

/**
 * O tom do mosaico do ícone de cada tipo de nó, a condizer com os chips (`Chips.tsx`): o grupo com o gradiente da marca,
 * empresa lilás, filial rosa, centro azul. Só aspeto; o ícone e a palavra continuam a dizer o tipo.
 */
export const TOM_MOSAICO_TIPO = {
  grupo: "bg-[image:var(--gradient-primary)] text-white shadow-[0_4px_12px_hsl(var(--primary)/0.3)]",
  empresa: "bg-primary/10 text-violet-700 dark:bg-primary/20 dark:text-violet-300",
  filial: "bg-accent/10 text-pink-700 dark:bg-accent/20 dark:text-pink-300",
  centro: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
} as const;

/** O cartão de uma linha da árvore (nó, pessoa ou «Sem centro»): cantos de 16 px e a sombra discreta do RH. */
export const CARTAO_LINHA =
  "flex min-h-11 min-w-0 flex-1 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-left shadow-[0_1px_2px_hsl(var(--primary)/0.06)] transition-all duration-150 hover:border-primary/40 hover:shadow-[0_4px_16px_hsl(var(--primary)/0.12)] motion-reduce:transition-none";

/** O anel de foco visível, no cartão do próprio item (não nos dos itens aninhados). */
export const ANEL_FOCO =
  "[&:focus-visible>div>div:last-child]:ring-2 [&:focus-visible>div>div:last-child]:ring-ring [&:focus-visible>div>div:last-child]:ring-offset-2 [&:focus-visible>div>div:last-child]:ring-offset-background";
