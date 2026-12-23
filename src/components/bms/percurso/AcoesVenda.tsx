// A janela certa para cada passo de uma venda. O Pipeline e o «Hoje» abrem as mesmas, no sítio onde se está.
import { useClientes, useGravarNegocio } from "@/hooks/bms/useBms";
import type { SituacaoVenda } from "@/hooks/bms/usePercursoBms";
import type { VendasVivas } from "@/hooks/bms/useVendasBms";
import type { Negocio } from "@/lib/bms/tipos";
import { PASSOS_VENDA } from "../regrasFluxo";
import { JanelaEntradas } from "./JanelaEntradas";
import { JanelaLembrar } from "./JanelaLembrar";
import { JanelaLevantamento } from "./JanelaLevantamento";
import { JanelaAceitou, JanelaNegocio } from "./JanelasNegocio";
import { JanelaAssinar, JanelaLigar, JanelaPagamento, JanelaPartilhar } from "./JanelasVenda";
import { JanelaServico } from "../servico/JanelaServico";
import { JanelaPreparar } from "./contrato/JanelaPreparar";
import { JanelaOrcamento } from "./orcamento/JanelaOrcamento";
import { JanelaAcesso, JanelaValidar, JanelaVia, JanelaVisita } from "./JanelasVias";

export type Aberto =
  | { que: "novo" }
  | { que: "entradas" }
  | { que: "ficha" | "cliente" | "ligar" | "via" | "visita" | "acesso" | "validar" | "levantamento" | "orcamento" | "lembrar" | "acompanhar"; negocio: Negocio }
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

/** O que o cliente disse da última proposta, para o ter à vista enquanto se faz a próxima. */
function respostaDoCliente(v: SituacaoVenda | undefined): { ajuste: boolean; texto: string } | null {
  if (v?.proposta === "ajuste" && v.pedidoAjuste) return { ajuste: true, texto: v.pedidoAjuste };
  return v?.proposta === "recusada" && v.motivoRecusa ? { ajuste: false, texto: v.motivoRecusa } : null;
}

export function AcoesVenda({ v, aberto, mudar, podeEditar, festejar, comecou }: {
  v: VendasVivas; aberto: Aberto | null; mudar: (a: Aberto | null) => void; podeEditar: boolean; festejar: () => void;
  /** O pagamento entrou (ou o cliente ficou criado): o serviço começa. */ comecou: (clienteId: string) => void;
}) {
  const { data: clientes } = useClientes(), gravar = useGravarNegocio();
  const fechar = () => mudar(null), { vias, levantamento, vivo } = v;
  if (!aberto) return null;
  if (aberto.que === "novo") return <JanelaNegocio negocio={null} comVias={vias.tem} podeEditar={podeEditar} fechar={fechar} />;
  if (aberto.que === "entradas") {
    return <JanelaEntradas fechar={fechar} abrir={async (id) => { const n = (v.negocios ?? []).find((x) => x.id === id) ?? (await v.refetch()).data?.find((x) => x.id === id); if (n) mudar({ que: "ficha", negocio: n }); return !!n; }} />;
  }
  const n = aberto.negocio, x = v.situacao(n);
  /** Outra janela para o mesmo negócio. */
  const trocar = (que: "visita" | "acesso" | "levantamento" | "orcamento") => mudar({ que, negocio: vivo(n) });
  /** O que se segue a «Quer proposta»: escolher a via do levantamento, ou logo o orçamento se já se sabe o que há. */
  const orcamentar = (m: Negocio) => mudar({ que: !v.falta(m) ? "orcamento" : vias.tem && !m.edificio_id && !v.situacao(m) ? "via" : "levantamento", negocio: m });
  /** Do levantamento para o orçamento: fica dito que está visto, para o negócio sair desse passo. */
  function levantado(edificioId: string) {
    const abrir = () => mudar({ que: "orcamento", negocio: { ...vivo(n), edificio_id: edificioId } });
    if (!vias.tem || vivo(n).levantamento_validado_em) return abrir();
    gravar.mutate({ id: n.id, calado: true, dados: { levantamento_validado_em: new Date().toISOString() } }, { onSuccess: abrir });
  }
  switch (aberto.que) {
    case "ficha": return <JanelaNegocio negocio={n} passoAtual={PASSOS_VENDA.find((p) => p.id === v.passo(n))?.nome} comVias={vias.tem} venda={x} podeEditar={podeEditar} fechar={fechar} />;
    case "ligar": return <JanelaLigar negocio={n} fechar={fechar} querProposta={orcamentar} comVias={vias.tem} />;
    case "via": return <JanelaVia negocio={n} fechar={fechar} visita={() => trocar("visita")} cliente={() => trocar("acesso")} agora={() => trocar("levantamento")} />;
    case "visita": return <JanelaVisita negocio={vivo(n)} fechar={fechar} comecar={() => trocar("levantamento")} cliente={() => trocar("acesso")} />;
    case "acesso": return <JanelaAcesso negocio={vivo(n)} fechar={fechar} visita={() => trocar("visita")} fazer={() => trocar("levantamento")} />;
    case "validar": return <JanelaValidar negocio={vivo(n)} fechar={fechar} certo={() => trocar("orcamento")} completar={() => trocar("levantamento")} />;
    case "levantamento": return <JanelaLevantamento negocio={vivo(n)} fechar={fechar} orcamentar={levantado} />;
    case "orcamento": return (
      <JanelaOrcamento
        key={n.id} negocio={n} resposta={respostaDoCliente(x)} anterior={x?.propostaId ?? null} fechar={fechar}
        rever={levantamento.semSql ? undefined : () => mudar({ que: "levantamento", negocio: vivo(n) })}
        enviada={(propostaId) => mudar({ que: "partilhar", negocio: n, propostaId, nova: true })}
      />
    );
    case "lembrar": return x ? <JanelaLembrar negocio={vivo(n)} situacao={x} fechar={fechar} outraLigacao={() => mudar({ que: "partilhar", negocio: n, propostaId: x.propostaId, nova: false })} /> : null;
    case "partilhar": return (
      <JanelaPartilhar
        negocio={n} propostaId={aberto.propostaId} nova={aberto.nova} fechar={fechar} clienteId={vivo(n).cliente_id} assinar={x?.contrato === "por_assinar"} rever={x?.contrato === "por_assinar" && x.contratoId && x.preparado ? () => mudar({ que: "preparar", negocio: vivo(n), contratoId: x.contratoId! }) : undefined}
        refazer={!aberto.nova && x?.proposta === "enviada" ? () => orcamentar(vivo(n)) : undefined}
      />
    );
    case "acompanhar": return <JanelaServico negocio={vivo(n)} podeEditar={podeEditar} fechar={fechar} ficha={() => mudar({ que: "ficha", negocio: vivo(n) })} />;
    case "preparar": return <JanelaPreparar key={aberto.contratoId} negocio={vivo(n)} contratoId={aberto.contratoId} fechar={fechar} feito={() => (x ? mudar({ que: "partilhar", negocio: vivo(n), propostaId: x.propostaId, nova: false }) : fechar())} />;
    case "assinar": return <JanelaAssinar negocio={n} contratoId={aberto.contratoId} fechar={fechar} assinado={() => { fechar(); festejar(); }} />;
    case "pagamento": return <JanelaPagamento negocio={n} situacao={aberto.situacao} fechar={fechar} recebido={comecou} />;
    case "cliente": return <JanelaAceitou negocio={n} clientes={clientes ?? []} fechar={fechar} feito={comecou} />;
  }
}
