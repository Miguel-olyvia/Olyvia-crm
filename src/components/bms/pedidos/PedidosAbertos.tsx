// A lista de pedidos com o painel de cada um (na área Pedidos e na página do cliente). O pedido aberto vai no endereço (?pedido=).
// Quando um pedido passa a tarefa, o painel dá lugar à escolha do técnico.
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { mensagemErro } from "@/hooks/bms/useBms";
import { useAtivosDosPedidos } from "@/hooks/bms/usePedidosBms";
import type { Pedido } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { TOM } from "../pecas";
import { PainelTarefa } from "../tarefas/PainelTarefa";
import { PainelPedido } from "./FichaPedido";
import { ListaPedidos } from "./pecasPedidos";

export function PedidosAbertos({ todos, mostrar, nomeCliente, nomeEdificio, vazio, soPainel }: {
  /** Todos os pedidos lidos (o do endereço pode não estar na lista à vista). */ todos: readonly Pedido[];
  mostrar: readonly Pedido[]; nomeCliente?: ReadonlyMap<string, string>; nomeEdificio: ReadonlyMap<string, string>; vazio?: string;
  /** Sem a lista: só o painel do pedido do endereço (no «Hoje», que tem a lista dele). */ soPainel?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const { data: ativos, error } = useAtivosDosPedidos(todos.map((p) => p.ativo_id).filter((x): x is string => !!x));
  const [tarefa, setTarefa] = useState<string | null>(null);
  const aberto = todos.find((p) => p.id === params.get("pedido")) ?? null;
  const abrir = (id: string | null) => {
    const novo = new URLSearchParams(params);
    if (id) novo.set("pedido", id); else novo.delete("pedido");
    setParams(novo, { replace: true });
  };
  return (
    <>
      {error ? <p role="alert" className={cn("rounded-3xl p-4 text-sm", TOM.aviso)}>Não foi possível ler os ativos dos pedidos: falta saber se estão na avença. {mensagemErro(error)}</p> : null}
      {soPainel ? null : mostrar.length === 0 ? <p className="py-8 text-center text-muted-foreground">{vazio}</p> : (
        <ListaPedidos
          pedidos={mostrar}
          onde={(p) => [nomeCliente?.get(p.cliente_id), p.edificio_id ? nomeEdificio.get(p.edificio_id) : null, p.ativo_id ? ativos?.get(p.ativo_id)?.nome : null].filter(Boolean).join(" · ")}
          abrir={(p) => abrir(p.id)}
        />
      )}
      {aberto && !tarefa ? (
        <PainelPedido
          pedido={aberto}
          contexto={{ cliente: nomeCliente?.get(aberto.cliente_id), edificio: aberto.edificio_id ? nomeEdificio.get(aberto.edificio_id) : null, ativo: aberto.ativo_id ? ativos?.get(aberto.ativo_id) ?? null : null }}
          fechar={() => abrir(null)}
          aoCriarTarefa={(id) => { abrir(null); setTarefa(id); }}
        />
      ) : null}
      {tarefa ? <PainelTarefa id={tarefa} fechar={() => setTarefa(null)} irPara={setTarefa} /> : null}
    </>
  );
}
