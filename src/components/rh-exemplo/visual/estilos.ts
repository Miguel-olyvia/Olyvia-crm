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

/** Um cartão branco de cantos redondos: separa-se do fundo pela sombra, nunca por um contorno (Rúben, 14/12). */
export const CARTAO = "rounded-[24px] bg-card text-card-foreground shadow-[0_2px_18px_hsl(var(--primary)/0.09)] dark:ring-1 dark:ring-white/5";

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

/* ---- Lote 3: Assiduidade e ausências, Custos ---- */

/** A barra dos separadores de vidro, por cima do herói em gradiente (o roxo profundo translúcido do protótipo). */
export const LISTA_SEPARADORES_VIDRO =
  "flex h-auto w-fit max-w-full flex-nowrap justify-start gap-1.5 overflow-x-auto rounded-2xl bg-[rgba(31,11,65,0.25)] p-[5px] text-white";

/** Um separador de vidro: o ativo fica branco com o texto na cor da marca; os outros, texto branco sobre o vidro. */
export const SEPARADOR_VIDRO = cn(
  "min-h-11 shrink-0 rounded-xl px-5 py-2 text-[15px] font-bold text-white/90 shadow-none",
  "transition-all duration-200 hover:bg-white/10 hover:text-white motion-reduce:transition-none",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-primary",
  "data-[state=active]:bg-white data-[state=active]:text-violet-700 data-[state=active]:shadow-[0_6px_18px_rgba(31,11,65,0.25)]",
  "dark:data-[state=active]:bg-white dark:data-[state=active]:text-violet-700",
);

/** Separadores de terceiro nível (dentro de um cartão): um segmentado lilás discreto, o ativo branco. */
export const LISTA_SEGMENTADA =
  "flex h-auto w-fit max-w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-xl bg-primary/[0.07] p-1 text-foreground/75 dark:bg-primary/15";

export const SEGMENTO = cn(
  "min-h-11 shrink-0 gap-2 rounded-lg px-4 py-1.5 text-sm font-semibold shadow-none",
  "transition-all duration-150 hover:text-foreground motion-reduce:transition-none",
  FOCO_RH,
  "data-[state=active]:bg-card data-[state=active]:text-violet-700 data-[state=active]:shadow-[0_2px_8px_hsl(var(--primary)/0.15)]",
  "dark:data-[state=active]:text-violet-300",
);

/** Um botão de alternância (Mês/Ano) no mesmo segmentado: o premido cheio de primária. */
export function segmentoAlternar(premido: boolean): string {
  return cn(
    "inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-bold",
    "transition-all duration-150 motion-reduce:transition-none",
    FOCO_RH,
    premido
      ? "bg-primary text-primary-foreground shadow-[0_4px_14px_hsl(var(--primary)/0.3)] hover:bg-primary hover:text-primary-foreground"
      : "bg-transparent text-foreground/70 hover:bg-card hover:text-foreground",
  );
}

/** Um campo (input/select) de cantos de 12 px, igual ao do protótipo. */
export const CAMPO_RH = "rounded-xl border-border bg-card";

/** Botão secundário fora do herói: branco com borda, que sobe ligeiramente ao passar (o texto nunca perde contraste). */
export const BOTAO_CONTORNO = cn(
  "rounded-xl border-border bg-card font-semibold text-foreground",
  "transition-all duration-200 hover:-translate-y-px hover:border-primary/40 hover:bg-card hover:text-foreground hover:shadow-[0_4px_16px_hsl(var(--primary)/0.15)]",
  "motion-reduce:transition-none motion-reduce:hover:translate-y-0",
);

/** Um aviso de erro (borda e fundo vermelhos suaves, cantos de 16 px). */
export const ALERTA_ERRO =
  "rounded-2xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive dark:border-destructive/40 dark:bg-destructive/10";

/** O título de secção dentro de um cartão (roxo profundo, negrito). */
export const TITULO_SECCAO = "text-lg font-extrabold tracking-[-0.02em] text-violet-950 dark:text-violet-100";

/**
 * Uma tabela (`ui/table`, que não se altera) dentro de um cartão: cabeçalho num lilás muito ténue, linhas que ganham o tom
 * da marca ao passar. Só classes por herança.
 */
export const TABELA_RH = cn(
  "[&_thead_tr]:bg-primary/[0.035] dark:[&_thead_tr]:bg-primary/10",
  "[&_thead_th]:text-xs [&_thead_th]:font-bold [&_thead_th]:tracking-[0.02em] [&_thead_th]:text-muted-foreground",
  "[&_tbody_tr:hover]:bg-primary/[0.05] dark:[&_tbody_tr:hover]:bg-primary/10",
);

/** A grelha de um mapa (dias × pessoas) num contorno arredondado, como no protótipo. */
export const MOLDURA_MAPA = "rounded-[18px] border border-border p-3 sm:p-3.5";

/* ---- Lote 4: A minha área (o meu ponto, ausências, documentos, equipamentos) ---- */

/** O título grande de uma página da minha área sem herói (o meu ponto: o gradiente é o cartão de picar). */
export const TITULO_PAGINA_RH =
  "text-4xl font-extrabold leading-none tracking-[-0.03em] text-violet-950 dark:text-violet-50 sm:text-[40px]";

/** Um herói compacto (só o título): menos altura que o herói das páginas de gestão. */
export const HERO_COMPACTO = "py-6 sm:py-8";

/** O estado vazio da minha área (sem ficha): cartão tracejado de cantos de 20 px, texto ao centro. */
export const VAZIO_RH =
  "rounded-[20px] border border-dashed border-primary/25 bg-card/70 px-6 py-14 text-center text-sm text-muted-foreground dark:border-primary/30";

/**
 * Separadores `ui/tabs` (que não se altera) dentro do conteúdo, por herança: o segmentado lilás do lote 3 (`LISTA_SEGMENTADA`
 * e `SEGMENTO`), o ativo branco com o texto na cor da marca. Só classes: o papel, as setas e o estado vêm do Radix.
 */
export const SEPARADORES_SEGMENTADOS_HERANCA = cn(
  "[&_[role=tablist]]:h-auto [&_[role=tablist]]:max-w-full [&_[role=tablist]]:overflow-x-auto [&_[role=tablist]]:rounded-xl [&_[role=tablist]]:p-1",
  "[&_[role=tablist]]:bg-primary/[0.07] [&_[role=tablist]]:text-foreground/75 dark:[&_[role=tablist]]:bg-primary/15",
  "[&_[role=tab]]:min-h-10 [&_[role=tab]]:rounded-lg [&_[role=tab]]:px-4 [&_[role=tab]]:font-semibold",
  "[&_[role=tab][data-state=active]]:bg-card [&_[role=tab][data-state=active]]:text-violet-700 [&_[role=tab][data-state=active]]:shadow-[0_2px_8px_hsl(var(--primary)/0.15)]",
  "dark:[&_[role=tab][data-state=active]]:text-violet-300",
);

/**
 * O contador de ausências (`ausencias/AusenciasContador`, partilhado com a ficha e que não se altera) na minha área: o número
 * de dias disponíveis maior e a roxo profundo, como no protótipo. Só classes por herança; o texto é o mesmo.
 */
export const NUMEROS_EM_DESTAQUE = cn(
  "[&_p.text-2xl]:text-[32px] [&_p.text-2xl]:font-extrabold [&_p.text-2xl]:leading-none [&_p.text-2xl]:tracking-[-0.03em]",
  "[&_p.text-2xl]:text-violet-950 dark:[&_p.text-2xl]:text-violet-100",
);

/** O conteúdo de uma página da minha área: o mesmo aspeto dos separadores da ficha, com as tabelas do RH. */
export const CONTEUDO_MINHA_AREA = cn(CONTEUDO_FICHA_RH, TABELA_RH);

/* ---- Lote 5: Organização, Centros, Modelos, Processamento, Denúncias, Portal e configurações ---- */

/**
 * O herói em gradiente POR HERANÇA, à volta de um cabeçalho que já existe e não se altera (`negocio-metas/CabecalhoPagina`,
 * com as migalhas, a ligação, o `h1` e o subtítulo): o texto passa a branco, o título a grande. Igual ao herói do lote 4
 * nas denúncias da minha área. Junta-se `GrelhaRh` (de `HeroRh`) como primeiro filho para a grelha ténue.
 */
export const HEROI_HERANCA = cn(
  "relative overflow-hidden rounded-3xl px-6 py-7 text-white shadow-[0_18px_40px_hsl(var(--primary)/0.28)] sm:px-9 sm:py-9",
  GRADIENTE,
  ENTRADA,
  "[&_header]:relative [&_header]:z-[1] [&_header]:items-end [&_header]:gap-y-5",
  "[&_nav_ol]:text-white/90 [&_nav_li[aria-current]]:font-semibold [&_nav_li[aria-current]]:text-white",
  "[&_nav_a]:underline-offset-4 [&_nav_a:hover]:text-white [&_nav_a:hover]:underline",
  "[&_nav_a:focus-visible]:ring-white [&_nav_a:focus-visible]:ring-offset-primary",
  "[&_h1]:text-4xl [&_h1]:font-extrabold [&_h1]:leading-none [&_h1]:tracking-[-0.04em] [&_h1]:text-white sm:[&_h1]:text-[56px]",
  "[&_header_p]:text-[15px] [&_header_p]:text-white/90",
);

/** Uma nota de ajuda (lilás muito ténue, cantos de 16 px): o texto é o mesmo de antes. */
export const NOTA_RH =
  "rounded-2xl border border-primary/15 bg-primary/[0.04] px-4 py-3 text-sm text-foreground/85 dark:border-primary/25 dark:bg-primary/10";

/** Um aviso âmbar (borda e fundo suaves, cantos de 16 px), para os avisos que já eram âmbar. */
export const NOTA_AVISO =
  "rounded-2xl border border-amber-300/70 bg-amber-50/70 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300";

/** O campo de pesquisa do protótipo: lilás ténue, sem borda até ganhar o foco; o ícone vai à esquerda (pl-10). */
export const CAMPO_PESQUISA =
  "min-h-11 rounded-xl border-transparent bg-primary/[0.05] pl-10 focus-visible:border-primary/40 focus-visible:bg-card dark:bg-primary/10";

/** O mosaico quadrado de um ícone (cantos de 12 px); a cor vem de quem o usa. */
export const MOSAICO_ICONE = "flex size-10 shrink-0 items-center justify-center rounded-xl";

/** Botão secundário de perigo (Desativar): branco com borda e texto vermelhos suaves; o texto nunca perde contraste. */
export const BOTAO_PERIGO = cn(
  "rounded-xl border-destructive/30 bg-card font-semibold text-destructive",
  "transition-colors duration-200 hover:border-destructive/50 hover:bg-destructive/5 hover:text-destructive motion-reduce:transition-none",
  "dark:border-destructive/40 dark:hover:bg-destructive/10",
);

/** Um botão secundário (contorno) que pode estar `aria-disabled`: nesse caso não sobe nem ganha sombra ao passar. */
export const BOTAO_CONTORNO_TRAVAVEL = cn(
  BOTAO_CONTORNO,
  "aria-disabled:hover:translate-y-0 aria-disabled:hover:border-border aria-disabled:hover:shadow-none",
);

/** O cartão de um formulário de configuração dentro do conteúdo (`ui/card`, que não se altera), por herança. */
export const CONTEUDO_CONFIG_RH = cn(CONTEUDO_FICHA_RH, TABELA_RH, "[&_button[role=combobox]]:rounded-xl");

/* ---- Telemóvel: «A minha área» ---- */

/**
 * A barra de ações de uma folha (Sheet) no telemóvel: fixa no fundo da folha enquanto se desliza (sticky), por cima da zona
 * segura do iPhone, com botões de 44 px que dividem a largura. A partir de `sm` volta a ser a fila simples de antes
 * (`flex gap-2 pt-2`). Só aspeto: os botões e as confirmações são os mesmos.
 */
export const BARRA_ACOES_FOLHA = cn(
  "sticky bottom-0 z-10 -mx-6 flex gap-2 border-t bg-background px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
  "[&>button]:min-h-11 [&>button]:flex-1",
  "sm:static sm:z-auto sm:mx-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:pb-0 sm:pt-2 sm:[&>button]:min-h-0 sm:[&>button]:flex-none",
);

/** O fundo de uma folha com `BARRA_ACOES_FOLHA` no fim: no telemóvel a barra encosta ao fundo (sem o padding de baixo). */
export const FOLHA_COM_BARRA = "max-sm:pb-0";
export const CORPO_COM_BARRA = "max-sm:pb-0";
