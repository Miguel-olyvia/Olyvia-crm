// 3/12 (Rúben: «o botão tirar do plano continua a fazer o mesmo, mete scroll para baixo e metade da tela fica cortada»). O scrollIntoView
// rola TODOS os contentores por cima do elemento, até os que escondem o que transborda (overflow: hidden) e a própria página: no Estúdio,
// o ecrã inteiro ficava deslocado e cortado a meio. Isto rola só o primeiro contentor que tem barra de rolar (o painel), e mais nada.
export function rolarNoPainel(el: HTMLElement | null | undefined, opc: { block?: "center" | "start" | "nearest"; suave?: boolean } = {}): void {
  if (!el) return;
  let pai = el.parentElement;
  while (pai) {
    const s = getComputedStyle(pai);
    if (/(auto|scroll|overlay)/.test(s.overflowY) && pai.scrollHeight > pai.clientHeight) break;
    pai = pai.parentElement;
  }
  if (!pai) return;
  const r = el.getBoundingClientRect(), rp = pai.getBoundingClientRect();
  const topo = r.top - rp.top + pai.scrollTop;
  const block = opc.block ?? "center";
  let alvo: number;
  if (block === "start") alvo = topo - 8;
  else if (block === "nearest") {
    if (r.top >= rp.top && r.bottom <= rp.bottom) return;
    alvo = r.top < rp.top ? topo - 8 : topo - pai.clientHeight + r.height + 8;
  } else alvo = topo - (pai.clientHeight - r.height) / 2;
  alvo = Math.max(0, Math.min(alvo, pai.scrollHeight - pai.clientHeight));
  if (typeof pai.scrollTo === "function") pai.scrollTo({ top: alvo, behavior: opc.suave ? "smooth" : "auto" });
  else pai.scrollTop = alvo;
}

/** Depois de um scrollIntoView (que é preciso para rolar também na horizontal), põe no sítio os contentores que escondem o que transborda
 *  e que ele deslocou: o ecrã não fica cortado. */
export function reporEscondidos(el: HTMLElement | null | undefined): void {
  let pai = el?.parentElement;
  while (pai) {
    if (pai.scrollTop) { const s = getComputedStyle(pai); if ((s.overflowY) === "hidden") pai.scrollTop = 0; }
    pai = pai.parentElement;
  }
}
