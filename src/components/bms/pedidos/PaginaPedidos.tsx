// A área «Pedidos» do menu da BMG Services (especificação, secção 9): todos os pedidos dos clientes. Tratar um pedido
// faz-se na página do cliente, no separador Pedidos.
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
import { mensagemErro, useClientes, useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { LIMITE_PEDIDOS, useAtivosDosPedidos, usePedidos } from "@/hooks/bms/usePedidosBms";
import { ESTADOS_PEDIDO, TIPOS_PEDIDO, type TipoPedido } from "@/lib/bms/tiposOperacao";
import { BotaoPrincipal, Cabecalho, Carregando, Chip, ErroLeitura, Vazio } from "../pecas";
import { DialogoNovoPedido } from "./DialogoNovoPedido";
import { ChipEstadoPedido } from "./pecasPedidos";
import { contagensPedidos, filtrarPedidos, haQuantoTempo, type FiltroEstadoPedido } from "./regrasPedidos";

export function PaginaPedidos() {
  const { ehMae, pronto } = useEscopoBms();
  const navigate = useNavigate();
  const { data: pedidos, isLoading, error } = usePedidos();
  const { data: clientes, error: erroClientes } = useClientes();
  const { data: edificios, error: erroEdificios } = useEdificios();
  const { data: ativos, error: erroAtivos } = useAtivosDosPedidos((pedidos ?? []).map((p) => p.ativo_id).filter((x): x is string => !!x));
  const [estado, setEstado] = useState<FiltroEstadoPedido>("abertos");
  const [tipo, setTipo] = useState<TipoPedido | "todos">("todos");
  const [novo, setNovo] = useState(false);

  const cliente = useMemo(() => new Map((clientes ?? []).map((c) => [c.id, c.nome])), [clientes]);
  const edificio = useMemo(() => new Map((edificios ?? []).map((e) => [e.id, e.nome])), [edificios]);
  const contagens = useMemo(() => contagensPedidos(pedidos ?? []), [pedidos]);
  const visiveis = useMemo(() => filtrarPedidos(pedidos ?? [], estado, tipo), [pedidos, estado, tipo]);

  if (!pronto) return <Carregando />;
  if (!ehMae) {
    return (
      <div className="space-y-8">
        <Cabecalho etiqueta="Operação · Pedidos" titulo="Pedidos" />
        <Vazio titulo="Os pedidos são tratados na BMG Services." texto="Muda para a BMG Services no seletor de empresas para ver e tratar os pedidos dos clientes." />
      </div>
    );
  }

  const numeros = [
    { n: contagens.porTratar, t: "Por tratar" },
    { n: contagens.aOrcamentar, t: "A orçamentar" },
    { n: contagens.aEsperaDoCliente, t: "À espera do cliente" },
    { n: contagens.prontosParaTarefa, t: "Prontos para tarefa" },
  ];

  return (
    <div className="space-y-8">
      <Cabecalho
        etiqueta="Operação · Pedidos"
        titulo="Pedidos"
        descricao="Os pedidos e as avarias que chegam dos clientes. Toca num pedido para o tratar na página do cliente."
        acoes={<BotaoPrincipal onClick={() => setNovo(true)}>Novo pedido</BotaoPrincipal>}
      />

      {isLoading ? <Carregando /> : error ? <ErroLeitura erro={error} /> : (
        <>
          <dl className="grid grid-cols-2 border-l border-t border-border lg:grid-cols-4">
            {numeros.map((x) => (
              <div key={x.t} className="border-b border-r border-border p-4">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{x.t}</dt>
                <dd className="mt-1 text-3xl font-semibold">{x.n}</dd>
              </div>
            ))}
          </dl>

          {erroClientes || erroEdificios || erroAtivos ? (
            <p role="alert" className="border border-warning/60 p-3 text-sm">
              Não foi possível ler {[erroClientes && "os clientes", erroEdificios && "os edifícios", erroAtivos && "os ativos"].filter(Boolean).join(", ")}: os nomes podem faltar nesta lista. {mensagemErro(erroClientes ?? erroEdificios ?? erroAtivos)}
            </p>
          ) : null}
          {(pedidos ?? []).length >= LIMITE_PEDIDOS ? <p role="status" className="text-sm text-muted-foreground">A mostrar os primeiros {LIMITE_PEDIDOS} pedidos.</p> : null}
          {(pedidos ?? []).length === 0 ? (
            <Vazio titulo="Ainda não há pedidos." texto="Os pedidos do portal aparecem aqui. Se um cliente ligar, regista o pedido à mão." acao={<BotaoPrincipal onClick={() => setNovo(true)}>Novo pedido</BotaoPrincipal>} />
          ) : (
            <>
              <div className="grid gap-3 sm:max-w-xl sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="f-estado" className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Estado</label>
                  <NativeSelect
                    id="f-estado"
                    value={estado}
                    onValueChange={(v) => setEstado(v as FiltroEstadoPedido)}
                    options={[{ value: "abertos", label: "Abertos" }, { value: "todos", label: "Todos" }, ...ESTADOS_PEDIDO.map((e) => ({ value: e.id, label: e.nome }))]}
                    className="h-11 rounded-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="f-tipo" className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Tipo</label>
                  <NativeSelect
                    id="f-tipo"
                    value={tipo}
                    onValueChange={(v) => setTipo(v as TipoPedido | "todos")}
                    options={[{ value: "todos", label: "Todos os tipos" }, ...TIPOS_PEDIDO.map((t) => ({ value: t.id, label: t.nome }))]}
                    className="h-11 rounded-none"
                  />
                </div>
              </div>

              {visiveis.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum pedido com estes filtros.</p>
              ) : (
                <ul aria-label="Pedidos" className="border-t border-border">
                  {visiveis.map((p) => {
                    const ativo = p.ativo_id ? ativos?.get(p.ativo_id) : null;
                    const local = [p.edificio_id ? edificio.get(p.edificio_id) : null, ativo?.nome].filter(Boolean).join(" · ");
                    return (
                      <li key={p.id} className="border-b border-border">
                        <button
                          type="button"
                          onClick={() => navigate(`/bmg/clientes/${p.cliente_id}?sep=pedidos&pedido=${p.id}`)}
                          className="flex min-h-16 w-full items-center gap-3 px-1 py-4 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block break-words text-lg font-semibold">{p.titulo}</span>
                            <span className="block break-words text-sm text-muted-foreground">{cliente.get(p.cliente_id) ?? (erroClientes ? "Cliente por carregar" : "Cliente")}{local ? ` · ${local}` : ""}</span>
                            <span className="mt-2 flex flex-wrap items-center gap-2">
                              <Chip>{TIPOS_PEDIDO.find((t) => t.id === p.tipo)?.nome ?? p.tipo}</Chip>
                              <ChipEstadoPedido estado={p.estado} />
                              <span className="text-xs text-muted-foreground">{haQuantoTempo(p.created_at)} · {p.origem === "portal" ? "Portal" : "Registado pela equipa"}</span>
                            </span>
                          </span>
                          <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
      {novo ? <DialogoNovoPedido fechar={() => setNovo(false)} /> : null}
    </div>
  );
}
