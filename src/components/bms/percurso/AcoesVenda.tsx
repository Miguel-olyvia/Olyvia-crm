// A janela certa para cada passo de uma venda. O Pipeline e o «Hoje» abrem as mesmas, no sítio onde se está.
import { useState } from "react";
import { useClientes, useGravarNegocio } from "@/hooks/bms/useBms";
import type { SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import type { VendasVivas } from "@/hooks/bms/useVendasBms";
import type { Negocio } from "@/lib/bms/tipos";
import { PASSOS_VENDA, passoDaFase } from "../regrasFluxo";
import { JanelaEntradas } from "./JanelaEntradas";
import { JanelaLembrar } from "./JanelaLembrar";
import { JanelaLevantamento, JanelaOnde } from "./JanelaLevantamento";
import { JanelaAceitou, JanelaNegocio } from "./JanelasNegocio";
import { JanelaAssinar, JanelaLigar, JanelaPagamento, JanelaPartilhar } from "./JanelasVenda";
import { JanelaServico } from "../servico/JanelaServico";
import { JanelaPreparar } from "./contrato/JanelaPreparar";
import { JanelaOrcamento } from "./orcamento/JanelaOrcamento";
import { JanelaAcesso, JanelaValidar, JanelaVia, JanelaVisita } from "./JanelasVias";
import { seguir, voltarDe, type Rasto } from "./rasto";

export type Aberto =
  | { que: "novo" }
  | { que: "entradas" }
  | { que: "ficha" | "cliente" | "via" | "visita" | "acesso" | "validar" | "levantamento" | "onde" | "lembrar" | "acompanhar"; negocio: Negocio }
  /** `unico`: um trabalho que se faz uma só vez. */
  | { que: "orcamento"; negocio: Negocio; unico?: boolean; /** Escrito à mão, sem levantamento. */ livre?: boolean }
  /** `dito`: a chamada já se gravou e voltou-se atrás para a corrigir. */
  | { que: "ligar"; negocio: Negocio; dito?: Negocio }
  | { que: "partilhar"; negocio: Negocio; propostaId: string; nova: boolean }
  | { que: "assinar" | "preparar"; negocio: Negocio; contratoId: string }
  | { que: "pagamento"; negocio: Negocio; situacao: SituacaoVenda };

/** O que abrir para dar o passo seguinte: uma janela, ou um endereço para onde ir. */
// eslint-disable-next-line react-refresh/only-export-components
export function abrirSeguinte(v: VendasVivas, n: Negocio): Aberto | { ir: string } | null {
  const s = v.seguinte(n), x = v.situacao(n);
  if (!s) return null;
  // sem o SQL, a chamada e a proposta não têm onde ficar: o negócio trata-se na ficha, como antes
  if (v.vendas.semSql && (s.tipo === "ligar" || s.tipo === "orcamento")) return { que: "ficha", negocio: n };
  switch (s.tipo) {
    case "partilhar": return x ? { que: "partilhar", negocio: n, propostaId: x.propostaId, nova: false } : null;
    case "assinar": return x?.contratoId ? { que: "assinar", negocio: n, contratoId: x.contratoId } : null;
    case "preparar": return x?.contratoId ? { que: "preparar", negocio: n, contratoId: x.contratoId } : null;
    case "pagamento": return x ? { que: "pagamento", negocio: n, situacao: x } : null;
    default: return { que: s.tipo, negocio: n };
  }
}

/** «Orçamentar já»: do cartão ou da ficha para o orçamento, num toque. Uma lead passa a estar em orçamento; o que ainda não foi visto escreve-se à mão. */
// eslint-disable-next-line react-refresh/only-export-components
export function useOrcamentarJa(v: VendasVivas, abrir: (a: Aberto) => void) {
  const gravar = useGravarNegocio();
  return {
    aAbrir: gravar.isPending ? gravar.variables?.id ?? null : null,
    orcamentar: (n: Negocio) => {
      const seguir = (m: Negocio) => abrir({ que: "orcamento", negocio: m, livre: v.falta(m) || undefined }), p = passoDaFase(n.fase);
      if (p !== "ligar" && n.fase !== "perdido") return seguir(n);
      gravar.mutate({ id: n.id, dados: { fase: "orcamento", proximo_contacto: null }, calado: true }, { onSuccess: (m) => seguir({ ...n, ...m }) });
    },
  };
}
/** Só antes da primeira proposta, e enquanto a base o deixa enviar. */
// eslint-disable-next-line react-refresh/only-export-components
export const podeOrcamentarJa = (v: VendasVivas, n: Negocio): boolean => !v.vendas.semSql && v.lido && n.fecha_pessoa_id !== undefined && n.fase !== "perdido" && !v.situacao(n) && v.seguinte(n)?.tipo !== "orcamento" && ["ligar", "levantamento", "orcamento"].includes(v.passo(n) ?? "");

/** O que o cliente disse da última proposta, para o ter à vista enquanto se faz a próxima. */
function respostaDoCliente(v: SituacaoVenda | undefined): { ajuste: boolean; texto: string } | null {
  if (v?.proposta === "ajuste" && v.pedidoAjuste) return { ajuste: true, texto: v.pedidoAjuste };
  return v?.proposta === "recusada" && v.motivoRecusa ? { ajuste: false, texto: v.motivoRecusa } : null;
}

export function AcoesVenda({ v, aberto, mudar, podeEditar, festejar, comecou }: {
  v: VendasVivas; aberto: Aberto | null; mudar: (a: Aberto | null) => void; podeEditar: boolean; festejar: () => void;
  /** O pagamento entrou (ou o cliente ficou criado): o serviço começa. */ comecou: (clienteId: string) => void;
}) {
  const { data: clientes } = useClientes(), gravar = useGravarNegocio(), ja = useOrcamentarJa(v, (a) => seguirPara(a));
  const [rasto, setRasto] = useState<Rasto | null>(null), fechar = () => mudar(null), { vias, levantamento, vivo } = v;
  if (!aberto) return null;
  /** Segue para outra janela, a lembrar esta para o «Voltar». */
  function seguirPara(a: Aberto, de: Aberto = aberto!) { const r = seguir(rasto?.para === aberto ? { ...rasto, para: de } : null, de, a); setRasto(r); mudar(a); }
  const atras = voltarDe(rasto, aberto, "negocio" in aberto ? vivo(aberto.negocio) : null, { vias: vias.tem, levantamento: !levantamento.semSql, unico: "negocio" in aberto && v.unico(aberto.negocio), livre: "negocio" in aberto && (v.livre(aberto.negocio) || (aberto.que === "orcamento" && !!aberto.livre)) });
  const voltar = atras ? () => { setRasto(atras); mudar(atras.para); } : undefined;
  if (aberto.que === "novo") return <JanelaNegocio negocio={null} comVias={vias.tem} podeEditar={podeEditar} fechar={fechar} orcamentar={v.vendas.semSql || !v.temLivre ? undefined : (n) => mudar({ que: "orcamento", negocio: n, livre: true })} />;
  if (aberto.que === "entradas") {
    return <JanelaEntradas fechar={fechar} abrir={async (id) => { const n = (v.negocios ?? []).find((x) => x.id === id) ?? (await v.refetch()).data?.find((x) => x.id === id); if (n) seguirPara({ que: "ficha", negocio: n }); return !!n; }} />;
  }
  const n = aberto.negocio, x = v.situacao(n);
  /** Outra janela para o mesmo negócio. */
  const trocar = (que: "visita" | "acesso" | "levantamento" | "onde" | "orcamento") => seguirPara({ que, negocio: vivo(n) });
  /** O que se segue a «Quer proposta»: escolher a via do levantamento, ou logo o orçamento se já se sabe o que há. */
  const orcamentar = (m: Negocio, de?: Aberto) => seguirPara({ que: !v.falta(m) ? "orcamento" : vias.tem && !m.edificio_id && !v.situacao(m) ? "via" : "levantamento", negocio: m }, de);
  /** Do levantamento para o orçamento: fica dito que está visto, para o negócio sair desse passo. */
  function levantado(edificioId: string) {
    const abrir = () => seguirPara({ que: "orcamento", negocio: { ...vivo(n), edificio_id: edificioId } });
    if (!vias.tem || vivo(n).levantamento_validado_em) return abrir();
    gravar.mutate({ id: n.id, calado: true, dados: { levantamento_validado_em: new Date().toISOString() } }, { onSuccess: abrir });
  }
  switch (aberto.que) {
    case "ficha": return <JanelaNegocio negocio={n} passoAtual={PASSOS_VENDA.find((p) => p.id === v.passo(n))?.nome} comVias={vias.tem} venda={x} podeEditar={podeEditar} fechar={fechar} voltar={voltar} orcamentar={podeEditar && podeOrcamentarJa(v, n) ? ja.orcamentar : undefined} />;
    case "ligar": return <JanelaLigar negocio={n} dito={aberto.dito} fechar={fechar} voltar={voltar} querProposta={(m) => orcamentar(m, { que: "ligar", negocio: n, dito: m })} comVias={vias.tem} />;
    case "via": return <JanelaVia negocio={n} fechar={fechar} voltar={voltar} visita={() => trocar("visita")} cliente={() => trocar("acesso")} agora={() => trocar("levantamento")} livre={v.temLivre ? () => ja.orcamentar(vivo(n)) : undefined} unico={levantamento.semSql ? undefined : () => trocar("onde")} />;
    case "onde": return <JanelaOnde negocio={vivo(n)} fechar={fechar} voltar={voltar} feito={(id) => seguirPara({ que: "orcamento", unico: true, negocio: { ...vivo(n), edificio_id: id } })} />;
    case "visita": return <JanelaVisita negocio={vivo(n)} fechar={fechar} voltar={voltar} comecar={() => trocar("levantamento")} cliente={() => trocar("acesso")} />;
    case "acesso": return <JanelaAcesso negocio={vivo(n)} fechar={fechar} voltar={voltar} visita={() => trocar("visita")} fazer={() => trocar("levantamento")} />;
    case "validar": return <JanelaValidar negocio={vivo(n)} fechar={fechar} voltar={voltar} certo={() => trocar("orcamento")} completar={() => trocar("levantamento")} />;
    case "levantamento": return <JanelaLevantamento negocio={vivo(n)} fechar={fechar} voltar={voltar} orcamentar={levantado} unico={vivo(n).renova_contrato_id ? undefined : (id) => seguirPara({ que: "orcamento", unico: true, negocio: { ...vivo(n), edificio_id: id } })} />;
    case "orcamento": return (
      <JanelaOrcamento
        key={n.id} negocio={n} resposta={respostaDoCliente(x)} anterior={x?.propostaId ?? null} fechar={fechar} voltar={voltar}
        unico={aberto.unico} livre={aberto.livre} onde={levantamento.semSql ? undefined : () => trocar("onde")}
        rever={levantamento.semSql ? undefined : () => trocar("levantamento")}
        combinada={comecou}
        // depois de enviada já não se volta ao orçamento: para emendar, há «Corrigir a proposta»
        enviada={(propostaId) => mudar({ que: "partilhar", negocio: n, propostaId, nova: true })}
      />
    );
    case "lembrar": return x ? <JanelaLembrar negocio={vivo(n)} situacao={x} fechar={fechar} outraLigacao={() => seguirPara({ que: "partilhar", negocio: n, propostaId: x.propostaId, nova: false })} /> : null;
    case "partilhar": return (
      <JanelaPartilhar
        negocio={n} propostaId={aberto.propostaId} nova={aberto.nova} fechar={fechar} voltar={voltar} clienteId={vivo(n).cliente_id} assinar={x?.contrato === "por_assinar"} rever={x?.contrato === "por_assinar" && x.contratoId && x.preparado ? () => seguirPara({ que: "preparar", negocio: vivo(n), contratoId: x.contratoId! }) : undefined}
        refazer={!aberto.nova && x?.proposta === "enviada" ? () => orcamentar(vivo(n)) : undefined}
      />
    );
    case "acompanhar": return <JanelaServico negocio={vivo(n)} podeEditar={podeEditar} fechar={fechar} ficha={() => seguirPara({ que: "ficha", negocio: vivo(n) })} />;
    case "preparar": return <JanelaPreparar key={aberto.contratoId} negocio={vivo(n)} contratoId={aberto.contratoId} fechar={fechar} voltar={voltar} feito={() => (x ? mudar({ que: "partilhar", negocio: vivo(n), propostaId: x.propostaId, nova: false }) : fechar())} />;
    case "assinar": return <JanelaAssinar negocio={n} contratoId={aberto.contratoId} fechar={fechar} assinado={() => { fechar(); festejar(); }} />;
    case "pagamento": return <JanelaPagamento negocio={n} situacao={aberto.situacao} fechar={fechar} recebido={comecou} />;
    case "cliente": return <JanelaAceitou negocio={n} clientes={clientes ?? []} fechar={fechar} feito={comecou} />;
  }
}
