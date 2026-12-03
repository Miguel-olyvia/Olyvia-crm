// 3/12 (Rúben: «o botão tirar do plano … mete scroll para baixo e metade da tela fica cortada»): só o painel rola.
import { describe, expect, it } from "vitest";
import { reporEscondidos, rolarNoPainel } from "./rolarNoPainel";

function caixa(estilo: string, alt: number, conteudo: number) {
  const el = document.createElement("div");
  el.setAttribute("style", estilo);
  Object.defineProperty(el, "clientHeight", { value: alt, configurable: true });
  Object.defineProperty(el, "scrollHeight", { value: conteudo, configurable: true });
  return el;
}

describe("rolarNoPainel", () => {
  it("rola o painel até ao elemento e não mexe na caixa fixa que esconde o resto", () => {
    const fixa = caixa("overflow-y: hidden", 768, 2260);
    const painel = caixa("overflow-y: auto", 600, 2700);
    const alvo = document.createElement("div");
    painel.appendChild(alvo); fixa.appendChild(painel); document.body.appendChild(fixa);
    painel.getBoundingClientRect = () => ({ top: 100, bottom: 700, height: 600 }) as DOMRect;
    alvo.getBoundingClientRect = () => ({ top: 1900, bottom: 1980, height: 80 }) as DOMRect;
    let pedido = -1;
    painel.scrollTo = ((o: ScrollToOptions) => { pedido = o.top!; }) as typeof painel.scrollTo;
    rolarNoPainel(alvo);
    expect(pedido).toBe(1800 - (600 - 80) / 2);
    expect(fixa.scrollTop).toBe(0);
    fixa.remove();
  });
  it("reporEscondidos volta a pôr no sítio a caixa que esconde o que transborda", () => {
    const fixa = caixa("overflow-y: hidden", 768, 2260);
    const alvo = document.createElement("div");
    fixa.appendChild(alvo); document.body.appendChild(fixa);
    fixa.scrollTop = 87;
    reporEscondidos(alvo);
    expect(fixa.scrollTop).toBe(0);
    fixa.remove();
  });
});
