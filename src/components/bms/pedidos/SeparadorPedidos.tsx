// O funil de pedidos na página do cliente (especificação, secção 9). Abre o pedido de `?pedido=<id>`.
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { LIMITE_PEDIDOS } from "@/hooks/bms/usePedidosBms";
import { mensagemErro, useEdificios, useEscopoBms } from "@/hooks/bms/useBms";
import { useAtivosDosPedidos, usePedidos } from "@/hooks/bms/usePedidosBms";
import { TIPOS_PEDIDO } from "@/lib/bms/tiposOperacao";
import { Carregando, Chip, ErroLeitura, Vazio } from "../pecas";
import { FichaPedido } from "./FichaPedido";
import { ChipEstadoPedido } from "./pecasPedidos";
import { estaFechado, haQuantoTempo, textoOrigemPedido } from "./regrasPedidos";

export function SeparadorPedidos({ clienteId }: { clienteId: string }) {
  const { ehMae, pronto } = useEscopoBms();
  const [params, setParams] = useSearchParams();
  const aberto = params.get("pedido");
  const { data: pedidos, isLoading, error } = usePedidos({ clienteId });
  const { data: edificios, error: erroEdificios } = useEdificios(clienteId);
  const { data: ativos, error: erroAtivos } = useAtivosDosPedidos((pedidos ?? []).map((p) => p.ativo_id).filter((x): x is string => !!x));
  const nomeEdificio = useMemo(() => new Map((edificios ?? []).map((e) => [e.id, e.nome])), [edificios]);

  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="Os pedidos são tratados na BMG Services." texto="Muda para a BMG Services para ver e tratar os pedidos deste cliente." />;
  if (isLoading) return <Carregando />;
  if (error) return <ErroLeitura erro={error} />;
  if (!pedidos || pedidos.length === 0) {
    return <Vazio titulo="Este cliente ainda não tem pedidos." texto="Os pedidos chegam do portal do cliente. Também podes registar um na área Pedidos do menu." />;
  }

  const abertos = pedidos.filter((p) => !estaFechado(p.estado));
  const fechados = pedidos.filter((p) => estaFechado(p.estado));

  function alternar(id: string) {
    const novo = new URLSearchParams(params);
    if (aberto === id) novo.delete("pedido");
    else novo.set("pedido", id);
    setParams(novo, { replace: true });
  }

  const lista = (titulo: string, itens: typeof pedidos) =>
    itens.length === 0 ? null : (
      <section aria-label={titulo} className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">{titulo} ({itens.length})</h3>
        <ul className="border-t border-border">
          {itens.map((p) => {
            const expandido = aberto === p.id;
            const ativo = p.ativo_id ? ativos?.get(p.ativo_id) ?? null : null;
            return (
              <li key={p.id} className={cn("border-b border-border", expandido && "bg-accent/40")}>
                <button
                  type="button"
                  aria-expanded={expandido}
                  aria-controls={`pedido-${p.id}`}
                  onClick={() => alternar(p.id)}
                  className="flex min-h-14 w-full items-center gap-3 px-1 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold">{p.titulo}</span>
                    <span className="block text-sm text-muted-foreground">
                      {[TIPOS_PEDIDO.find((t) => t.id === p.tipo)?.nome, p.edificio_id ? nomeEdificio.get(p.edificio_id) : null, haQuantoTempo(p.created_at)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {p.origem === "portal" ? <Chip tom={p.pre_visualizacao ? "aviso" : "neutro"}>{textoOrigemPedido(p, true)}</Chip> : null}
                  <ChipEstadoPedido estado={p.estado} />
                  <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", expandido && "rotate-180")} aria-hidden="true" />
                </button>
                {expandido ? (
                  <div id={`pedido-${p.id}`}>
                    <FichaPedido pedido={p} contexto={{ edificio: p.edificio_id ? nomeEdificio.get(p.edificio_id) : null, ativo }} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <div className="space-y-8">
      {erroEdificios || erroAtivos ? (
        <p role="alert" className="border border-warning/60 p-3 text-sm">
          Não foi possível ler {erroEdificios ? "os edifícios" : "os ativos"}: faltam nomes e a sugestão do contrato. {mensagemErro(erroEdificios ?? erroAtivos)}
        </p>
      ) : null}
      {pedidos.length >= LIMITE_PEDIDOS ? <p role="status" className="text-sm text-muted-foreground">A mostrar os primeiros {LIMITE_PEDIDOS} pedidos.</p> : null}
      {lista("Em curso", abertos)}
      {lista("Fechados", fechados)}
    </div>
  );
}
