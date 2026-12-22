// As peças partilhadas dos ecrãs de Pedidos: o ícone do tipo, a etiqueta do estado, os três passos e a lista que abre o painel.
import { Check, ChevronRight, Repeat, Sparkles, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { EstadoPedido, Pedido, TipoPedido } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { CARTAO, Chip, TOM, ordem, type Tom } from "../pecas";
import { caminhoDoPedido, haQuantoTempo, nomeEstadoPedido, textoOrigemPedido } from "./regrasPedidos";

// eslint-disable-next-line react-refresh/only-export-components
export const ASPETO_PEDIDO: Record<TipoPedido, { nome: string; Icone: LucideIcon; tom: Tom }> = {
  avaria: { nome: "Avaria", Icone: TriangleAlert, tom: "pessego" },
  servico_pontual: { nome: "Serviço", Icone: Sparkles, tom: "menta" },
  rotina_nova: { nome: "Rotina", Icone: Repeat, tom: "lilas" },
};

export function ChipEstadoPedido({ estado }: { estado: EstadoPedido }) {
  const tom = estado === "recusado" ? "alerta" : estado === "tarefa_criada" ? "ok" : estado === "proposta_enviada" ? "neutro" : estado === "recebido" ? "azul" : "aviso";
  return <Chip tom={tom}>{estado === "recebido" ? "Novo" : nomeEstadoPedido(estado)}</Chip>;
}

export function CaminhoPedido({ pedido }: { pedido: Parameters<typeof caminhoDoPedido>[0] }) {
  const passos = caminhoDoPedido(pedido);
  return (
    <ol aria-label="Passos do pedido" className="flex items-center">
      {passos.map((p, i) => (
        <li key={p.id} aria-current={p.situacao === "atual" ? "step" : undefined} className={cn("flex items-center gap-2 text-sm font-bold", i > 0 && "flex-1", p.situacao === "por_fazer" && "text-muted-foreground")}>
          {i > 0 ? <span aria-hidden="true" className={cn("mx-2 h-1 min-w-4 flex-1 rounded-full", p.situacao === "por_fazer" ? "bg-muted" : "bg-primary/40")} /> : null}
          <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", p.id === "recusado" ? TOM.alerta : p.situacao === "feito" ? TOM.ok : p.situacao === "atual" ? "bg-primary text-primary-foreground" : "bg-muted")}>
            {p.id === "recusado" ? <X className="h-4 w-4" aria-hidden="true" /> : p.situacao === "feito" ? <Check className="h-4 w-4" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
          </span>
          {p.nome}
          <span className="sr-only">{p.situacao === "feito" ? " (feito)" : p.situacao === "atual" ? " (agora)" : " (por fazer)"}</span>
        </li>
      ))}
    </ol>
  );
}

/** A lista de pedidos em cartões. `onde` diz o sítio de cada um (cliente, edifício, ativo). */
export function ListaPedidos({ pedidos, onde, abrir }: { pedidos: readonly Pedido[]; onde: (p: Pedido) => string; abrir: (p: Pedido) => void }) {
  return (
    <ul aria-label="Pedidos" className="grid gap-3 xl:grid-cols-2">
      {pedidos.map((p, i) => {
        const { Icone, tom, nome } = ASPETO_PEDIDO[p.tipo];
        return (
          <li key={p.id} className="bms-entra" style={ordem(i)}>
            <button type="button" onClick={() => abrir(p)} className={cn(CARTAO, "bms-mola bms-levanta flex h-full w-full items-center gap-4 p-4 text-left")}>
              <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{nome}</span></span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-base font-bold leading-snug">{p.titulo}</span>
                <span className="block break-words text-sm text-muted-foreground">{onde(p)}</span>
                <span className="mt-2 flex flex-wrap items-center gap-2">
                  <ChipEstadoPedido estado={p.estado} />
                  <span className="text-xs text-muted-foreground">{haQuantoTempo(p.created_at)} · {textoOrigemPedido(p, true)}</span>
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
