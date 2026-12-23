// BMG-Services (23/12): o item pedido no endereço da ficha (?item=, vindo das Equipas): contorno na linha e scroll até ela, uma só vez,
// quando a linha existir (a Limpeza, o Concierge e o FM leem à parte). Um item que não existe não faz nada.
import { useEffect, useRef } from "react";

const semMovimento = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

/** Devolve as propriedades a pôr na linha com aquele id (vazias nas outras); a classe vai à parte, para se juntar à da linha. */
export function useItemDestacado(item: string | null | undefined) {
  const alvo = useRef<HTMLElement | null>(null);
  const feito = useRef<string | null>(null);
  // sem dependências de propósito: a linha pode aparecer em qualquer desenho seguinte, quando a leitura chegar
  useEffect(() => {
    if (!item || feito.current === item || !alvo.current) return;
    feito.current = item;
    alvo.current.scrollIntoView?.({ block: "center", behavior: semMovimento() ? "auto" : "smooth" });
  });
  return {
    classe: (id: string) => (item && id === item ? "bmg-item-destacado" : ""),
    linha: (id: string) => (item && id === item ? { ref: (el: HTMLElement | null) => { alvo.current = el; }, "aria-current": true as const } : {}),
  };
}
