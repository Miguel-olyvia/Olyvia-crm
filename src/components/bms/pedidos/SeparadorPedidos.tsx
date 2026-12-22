// Os pedidos na página do cliente (especificação, secção 9): os que estão em curso e, por baixo, os fechados.
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { usePedidos } from "@/hooks/bms/usePedidosBms";
import { BotaoLigeiro, BotaoPrincipal, Carregando, ErroLeitura, Vazio } from "../pecas";
import { DialogoNovoPedido } from "./DialogoNovoPedido";
import { PedidosAbertos } from "./PedidosAbertos";
import { estaFechado } from "./regrasPedidos";

export function SeparadorPedidos({ clienteId }: { clienteId: string }) {
  const { ehMae, pronto } = useEscopoBms();
  const { data: pedidos, isLoading, error } = usePedidos({ clienteId });
  const { data: edificios } = useEdificios(clienteId);
  const nomeEdificio = useMemo(() => new Map((edificios ?? []).map((e) => [e.id, e.nome])), [edificios]);
  const [fechados, setFechados] = useState(false);
  const [novo, setNovo] = useState(false);

  if (!pronto || isLoading) return <Carregando />;
  if (!ehMae) return <Vazio titulo="Os pedidos tratam-se na BMG Services" />;
  if (error) return <ErroLeitura erro={error} />;
  const todos = pedidos ?? [];
  const nFechados = todos.filter((p) => estaFechado(p.estado)).length;
  const janela = novo ? <DialogoNovoPedido clienteId={clienteId} fechar={() => setNovo(false)} /> : null;
  const botaoNovo = <BotaoPrincipal onClick={() => setNovo(true)}><Plus className="h-5 w-5" aria-hidden="true" />Novo pedido</BotaoPrincipal>;
  if (todos.length === 0) return <><Vazio titulo="Sem pedidos" texto="Chegam do portal do cliente. Se o cliente ligar, regista tu." acao={botaoNovo} />{janela}</>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {botaoNovo}
        {nFechados > 0 ? <BotaoLigeiro type="button" aria-pressed={fechados} onClick={() => setFechados((v) => !v)}>{fechados ? "Ver os que estão em curso" : `Ver os fechados (${nFechados})`}</BotaoLigeiro> : null}
      </div>
      <PedidosAbertos todos={todos} mostrar={todos.filter((p) => estaFechado(p.estado) === fechados)} nomeEdificio={nomeEdificio} vazio="Nenhum pedido em curso." />
      {janela}
    </div>
  );
}
