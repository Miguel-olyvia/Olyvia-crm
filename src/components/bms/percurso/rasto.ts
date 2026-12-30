// O «Voltar» das janelas da venda: de que janela se veio e, quando se abriu logo a meio, que passo vem antes. Sem ecrã.
import type { Negocio } from "@/lib/bms/tipos";
import type { Aberto } from "./AcoesVenda";

/** As janelas por onde se passou até `para`. Só vale enquanto `para` for a que está aberta: quem abre outra do quadro começa de novo. */
export interface Rasto { para: Aberto; atras: readonly Aberto[] }

/** Segue de `de` para `para`. Voltar a uma janela por onde já se passou encurta o caminho, em vez de andar à roda. */
export function seguir(rasto: Rasto | null, de: Aberto, para: Aberto): Rasto {
  const antes = [...(rasto?.para === de ? rasto.atras : []), de], ja = antes.findIndex((a) => a.que === para.que);
  return { para, atras: ja < 0 ? antes : antes.slice(0, ja) };
}

/** O passo antes deste, para quem abriu a janela diretamente do cartão. `null`: é a primeira, só se fecha. */
export function passoAntes(a: Aberto, n: Negocio | null, ha: { vias: boolean; levantamento: boolean; /** O orçamento é de um trabalho de uma só vez. */ unico?: boolean; /** Ou escrito à mão. */ livre?: boolean }): Aberto | null {
  if (!n) return null;
  switch (a.que) {
    case "via": return { que: "ficha", negocio: n };
    case "onde": case "visita": case "acesso": return ha.vias ? { que: "via", negocio: n } : { que: "ficha", negocio: n };
    case "validar": return { que: "acesso", negocio: n };
    case "levantamento":
      if (!ha.vias) return { que: "ficha", negocio: n };
      if (n.levantamento_via === "visita") return { que: "visita", negocio: n };
      if (n.levantamento_via === "cliente") return { que: n.levantamento_enviado_em && n.edificio_id ? "validar" : "acesso", negocio: n };
      return { que: "via", negocio: n };
    case "orcamento": return ha.livre ? { que: "ficha", negocio: n } : ha.unico && ha.levantamento ? { que: "onde", negocio: n } : { que: ha.levantamento ? "levantamento" : "ficha", negocio: n };
    default: return null;
  }
}

/** Para onde leva o «Voltar» de `a`, com o que fica para trás dela; `null` se não há para onde. */
export function voltarDe(rasto: Rasto | null, a: Aberto, n: Negocio | null, ha: { vias: boolean; levantamento: boolean; /** O orçamento é de um trabalho de uma só vez. */ unico?: boolean; /** Ou escrito à mão. */ livre?: boolean }): Rasto | null {
  const atras = rasto?.para === a ? rasto.atras : [], anterior = atras[atras.length - 1];
  if (anterior) {
    // a janela reabre com o negócio como está agora; a chamada não, que é por ela ser a mesma que não se conta duas vezes
    const fresca = "negocio" in anterior && anterior.que !== "ligar" && n ? { ...anterior, negocio: { ...n, edificio_id: n.edificio_id ?? anterior.negocio.edificio_id } } : anterior;
    return { para: fresca, atras: atras.slice(0, -1) };
  }
  const antes = passoAntes(a, n, ha);
  return antes ? { para: antes, atras: [] } : null;
}
