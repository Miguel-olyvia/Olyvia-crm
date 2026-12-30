// O levantamento, o orçamento e tudo o que se segue, abertos na ficha do cliente. São as mesmas janelas do Pipeline.
// Só se monta quando alguém o abre: ler as vendas todas sem ser preciso atrasava a ficha.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { mensagemErro, useCliente } from "@/hooks/bms/useBms";
import { useVendasBms } from "@/hooks/bms/useVendasBms";
import type { Edificio, Negocio } from "@/lib/bms/tipos";
import { BotaoSecundario, Carregando } from "../pecas";
import { AcoesVenda, abrirSeguinte, type Aberto } from "../percurso/AcoesVenda";
import { JanelaForm } from "./JanelaForm";
import { JanelaJuntarServico } from "./JanelaJuntarServico";

/** Um serviço novo, ou um negócio deste cliente que já está a andar. */
export type PedidoVenda = { que: "juntar" } | { que: "negocio"; id: string };

export function VendaNoCliente({ clienteId, edificios, pedido, fechar, festejar }: { clienteId: string; edificios: readonly Edificio[]; pedido: PedidoVenda; fechar: () => void; festejar: () => void }) {
  const v = useVendasBms(), cliente = useCliente(clienteId), navigate = useNavigate();
  const [aberto, setAberto] = useState<Aberto | null>(null), [novo, setNovo] = useState<{ n: Negocio; unico: boolean } | null>(null);
  const n = pedido.que === "negocio" ? v.negocios?.find((x) => x.id === pedido.id) : novo?.n, pronto = v.lido && !!n;
  useEffect(() => {
    if (aberto || !pronto || !n) return;
    if (novo) return setAberto(novo.unico ? { que: n.edificio_id ? "orcamento" : "onde", negocio: n, unico: true } as Aberto : { que: "levantamento", negocio: n });
    const a = abrirSeguinte(v, n);
    if (a && "ir" in a) navigate((a as { ir: string }).ir); else setAberto((a as Aberto | null) ?? { que: "ficha", negocio: n });
    // só a primeira vez: daqui para a frente são as janelas que mandam
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, pronto, novo]);

  if (aberto) return <AcoesVenda v={v} aberto={aberto} mudar={(a) => (a ? setAberto(a) : fechar())} podeEditar festejar={festejar} comecou={() => { fechar(); festejar(); }} />;
  if (pedido.que === "juntar" && !novo && cliente.data) return <JanelaJuntarServico cliente={cliente.data} edificios={edificios} fechar={fechar} criado={(x, unico) => setNovo({ n: x, unico })} />;
  const sumiu = pedido.que === "negocio" && !!v.negocios && !v.aReler && !n, erro = v.error ?? cliente.error ?? (n ? v.erroParcial : null);
  return (
    <JanelaForm semGravar titulo="A abrir" etiqueta={cliente.data?.nome} aGravar={false} aoSubmeter={() => undefined} fechar={fechar} erro={erro ? mensagemErro(erro) : sumiu ? "Este negócio já não está no Pipeline." : null}>
      {erro ? <BotaoSecundario type="button" onClick={() => { void v.refetch(); void cliente.refetch(); }}>Tentar outra vez</BotaoSecundario> : sumiu ? null : <Carregando texto="A juntar o que já sabemos…" />}
    </JanelaForm>
  );
}
