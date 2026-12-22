// Os Pedidos dos clientes (especificação, secção 9). 22/12/2026: separados pela vez (nossa, do cliente, fechados), e cada um
// trata-se aqui mesmo, num painel, sem ir à página do cliente. `?pedido=<id>` abre logo esse.
import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { mensagemErro, useClientes, useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { LIMITE_PEDIDOS, usePedidos } from "@/hooks/bms/usePedidosBms";
import { BotaoPrincipal, Cabecalho, Carregando, ErroLeitura, Pastilhas, TOM, Vazio } from "../pecas";
import { cn } from "@/lib/utils";
import { DialogoNovoPedido } from "./DialogoNovoPedido";
import { PedidosAbertos } from "./PedidosAbertos";
import { vezDoPedido } from "./regrasPedidos";

const VEZES = [{ id: "nossa", nome: "Para tratar" }, { id: "cliente", nome: "Com o cliente" }, { id: "fechado", nome: "Fechados" }] as const;
const NADA = { nossa: "Tudo tratado. Bom trabalho!", cliente: "Nenhuma proposta à espera do cliente.", fechado: "Ainda não há pedidos fechados." } as const;

export function PaginaPedidos() {
  const { ehMae, pronto } = useEscopoBms();
  const { data: pedidos, isLoading, error } = usePedidos();
  const { data: clientes, error: erroClientes } = useClientes();
  const { data: edificios, error: erroEdificios } = useEdificios();
  const [vez, setVez] = useState<(typeof VEZES)[number]["id"]>("nossa");
  const [novo, setNovo] = useState(false);
  const cliente = useMemo(() => new Map((clientes ?? []).map((c) => [c.id, c.nome])), [clientes]);
  const edificio = useMemo(() => new Map((edificios ?? []).map((e) => [e.id, e.nome])), [edificios]);
  const daVez = useMemo(() => (pedidos ?? []).filter((p) => vezDoPedido(p.estado) === vez), [pedidos, vez]);

  if (!pronto) return <Carregando />;
  if (!ehMae) {
    return (
      <div className="space-y-6">
        <Cabecalho titulo="Pedidos" />
        <Vazio titulo="Os pedidos tratam-se na BMG Services" texto="Muda para a BMG Services no seletor de empresas para ver e tratar os pedidos dos clientes." />
      </div>
    );
  }
  const botaoNovo = <BotaoPrincipal onClick={() => setNovo(true)}><Plus className="h-5 w-5" aria-hidden="true" />Novo pedido</BotaoPrincipal>;

  return (
    <div className="space-y-6">
      <Cabecalho titulo="Pedidos" descricao="O que os clientes pedem e as avarias que comunicam." acoes={botaoNovo} />
      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (pedidos ?? []).length === 0 ? (
        <Vazio titulo="Ainda não há pedidos" texto="Os pedidos do portal aparecem aqui sozinhos. Se um cliente ligar, regista tu." acao={botaoNovo} />
      ) : (
        <>
          <Pastilhas rotulo="De quem é a vez" valor={vez} aoMudar={setVez} opcoes={VEZES.map((v) => ({ ...v, n: v.id === "fechado" ? undefined : (pedidos ?? []).filter((p) => vezDoPedido(p.estado) === v.id).length }))} />
          {erroClientes || erroEdificios ? (
            <p role="alert" className={cn("rounded-3xl p-4 text-sm", TOM.aviso)}>Não foi possível ler {erroClientes ? "os clientes" : "os edifícios"}: podem faltar nomes. {mensagemErro(erroClientes ?? erroEdificios)}</p>
          ) : null}
          {(pedidos ?? []).length >= LIMITE_PEDIDOS ? <p role="status" className="text-sm text-muted-foreground">A mostrar os {LIMITE_PEDIDOS} pedidos mais recentes.</p> : null}
          <PedidosAbertos todos={pedidos ?? []} mostrar={daVez} nomeCliente={cliente} nomeEdificio={edificio} vazio={NADA[vez]} />
        </>
      )}
      {novo ? <DialogoNovoPedido fechar={() => setNovo(false)} /> : null}
    </div>
  );
}
