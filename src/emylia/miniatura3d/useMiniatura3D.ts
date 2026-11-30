// 30/11: o gancho da miniatura 3D de uma linha: só quando o elemento entra no ecrã (IntersectionObserver, margem de 200 px) pede a imagem à cache (cacheMiniaturas.ts), e só nessa altura se
// carrega o renderizador (import() dinâmico: o three nunca vai no código da lista). Sem IntersectionObserver (jsdom, browsers antigos) não pede nada e fica o ícone. Uma resposta que chega
// depois de desmontar, ou de a chave mudar, ignora-se, e o pedido larga-se (se já ninguém o espera quando a fila lhe chega, salta-se).
import { useEffect, useState, type RefObject } from "react";
import { pedirMiniatura, type Renderizar } from "./cacheMiniaturas";
import type { PedidoMiniatura } from "./pedidoMiniatura";

const renderizar: Renderizar = (p, aindaPrecisa) => import("./renderizadorMiniaturas").then((m) => m.renderizarMiniatura(p, aindaPrecisa));

/** A imagem (data: URL) do pedido; null enquanto não chega, se falhou, se não há pedido ou se a linha ainda não entrou no ecrã. */
export function useMiniatura3D(ref: RefObject<Element | null>, pedido: PedidoMiniatura | null): string | null {
  const [visivel, setVisivel] = useState(false);
  const [resposta, setResposta] = useState<{ chave: string; url: string | null } | null>(null);
  const chave = pedido?.chave ?? null;
  const temPedido = pedido !== null;

  useEffect(() => {
    const el = ref.current;
    if (!temPedido || visivel || !el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((entradas) => { if (entradas.some((e) => e.isIntersecting)) { setVisivel(true); io.disconnect(); } }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, temPedido, visivel]);

  useEffect(() => {
    if (!pedido || !visivel) return undefined;
    let vivo = true;
    const { promessa, largar } = pedirMiniatura(pedido, renderizar);
    void promessa.then((url) => { if (vivo) setResposta({ chave: pedido.chave, url }); });
    return () => { vivo = false; largar(); };
  }, [visivel, chave]); // eslint-disable-line react-hooks/exhaustive-deps -- o pedido é identificado pela chave

  return resposta !== null && resposta.chave === chave ? resposta.url : null;
}
