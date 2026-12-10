/**
 * Controlo de Gestão · atualização ao vivo sem interromper quem está a usar o painel (10/12).
 *
 * Queixa: «a atualização da página não pode estar sempre a piscar e depois estou a fazer uma coisa e volta ao início da página».
 * Regras:
 * - só se redesenha quando os dados mudam mesmo (a página compara `dados.impressao`);
 * - dados novos só entram com o utilizador parado há CG_PARADO_MS (sem mexer o rato, tocar, teclar, rodar a roda ou fazer scroll) e
 *   sem nada a meio (ver `ocupado`); até lá ficam à espera e a página verifica de CG_VERIFICAR_MS em CG_VERIFICAR_MS;
 * - o redesenho troca o painel de uma só vez (a raiz nunca fica vazia), sem animação de entrada, e repõe o scroll, os <details>
 *   abertos, o scroll da gaveta e o foco (por id) — ver `capturarEstado` / `reporEstado`.
 */

/** Tempo sem interação a partir do qual se aplicam dados novos. */
export const CG_PARADO_MS = 30_000;
/** De quanto em quanto tempo se volta a ver se já se podem aplicar os dados que estão à espera. */
export const CG_VERIFICAR_MS = 1_000;
/** O que conta como «a mexer» na página. O scroll não sobe na árvore: ouve-se em captura no documento. */
export const CG_EVENTOS_ATIVIDADE = ["pointermove", "pointerdown", "keydown", "wheel", "scroll", "touchstart", "touchmove"] as const;

const CAMPO = "input,textarea,select,[contenteditable]:not([contenteditable='false'])";

/** O utilizador está a meio de alguma coisa que um redesenho apagaria? */
export function ocupado(raiz: HTMLElement): boolean {
  const aberto = (sel: string) => { const el = raiz.querySelector<HTMLElement>(sel); return !!el && !el.hidden; };
  // simulação, Modo reunião (Apresentar), ⌘K (Pergunta) e o Analista (um redesenho apagava a conversa)
  if (raiz.querySelector("#simbar.on") || raiz.querySelector("#simBtn")?.getAttribute("aria-expanded") === "true" || aberto("#meet") || aberto("#ask") || aberto("#an")) return true;
  // gaveta aberta
  if (raiz.querySelector("#drawer.on")) return true;
  // a escrever num campo (em qualquer sítio da página)
  const ae = document.activeElement;
  if (ae && ae !== document.body && typeof (ae as Element).matches === "function" && (ae as Element).matches(CAMPO)) return true;
  // texto selecionado no painel (a copiar um número, por exemplo)
  const sel = typeof document.getSelection === "function" ? document.getSelection() : null;
  if (sel && !sel.isCollapsed && sel.rangeCount > 0 && sel.toString().trim() !== "" && sel.anchorNode && raiz.contains(sel.anchorNode)) return true;
  return false;
}

/** O elemento que faz scroll à volta do painel (o conteúdo da app), ou o documento. Tem de ser lido com o painel ainda montado. */
export function contentorScroll(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement) || document.documentElement;
}

export type EstadoPainel = {
  sc: HTMLElement;
  topo: number;
  altura: number;
  /** <details> abertos dentro de #view: posição e texto do <summary> */
  details: { i: number; s: string }[];
  /** scroll da gaveta (#dB), se estiver aberta */
  gaveta: number | null;
  /** id do elemento com o foco dentro do painel */
  foco: string | null;
};

const resumo = (d: HTMLDetailsElement) => (d.querySelector("summary")?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Fotografia do que um redesenho apagaria. Chamar ANTES de mexer no DOM (com o painel antigo ainda com a altura toda). */
export function capturarEstado(raiz: HTMLElement): EstadoPainel {
  const sc = contentorScroll(raiz);
  const view = raiz.querySelector("#view");
  const details = view ? [...view.querySelectorAll("details")].flatMap((d, i) => (d.open ? [{ i, s: resumo(d) }] : [])) : [];
  const dB = raiz.querySelector<HTMLElement>("#dB");
  const ae = document.activeElement as HTMLElement | null;
  return {
    sc, topo: sc.scrollTop, altura: raiz.offsetHeight, details,
    gaveta: dB && raiz.querySelector("#drawer.on") ? dB.scrollTop : null,
    foco: ae && ae !== document.body && raiz.contains(ae) && ae.id ? ae.id : null,
  };
}

/** Volta a abrir os <details>, o scroll da gaveta e o foco no painel novo (o scroll principal repõe-se em `reporScroll`). */
export function reporEstado(raiz: HTMLElement, e: EstadoPainel) {
  const view = raiz.querySelector("#view");
  if (view && e.details.length) {
    const ds = [...view.querySelectorAll("details")];
    for (const x of e.details) {
      // a mesma posição com o mesmo título; senão o primeiro fechado com esse título (a lista pode ter mudado)
      const alvo = ds[x.i] && resumo(ds[x.i]) === x.s ? ds[x.i] : ds.find((d) => !d.open && resumo(d) === x.s);
      if (alvo) alvo.open = true;
    }
  }
  if (e.gaveta !== null && raiz.querySelector("#drawer.on")) { const dB = raiz.querySelector<HTMLElement>("#dB"); if (dB) dB.scrollTop = e.gaveta; }
  if (e.foco) {
    const el = document.getElementById(e.foco);
    if (el && raiz.contains(el) && typeof el.focus === "function") el.focus({ preventScroll: true });
  }
}
