// Peças partilhadas dos ecrãs de Pedidos: o chip do estado e o caminho em passos.
import { Check } from "lucide-react";
import { Chip } from "../pecas";
import { cn } from "@/lib/utils";
import type { EstadoPedido } from "@/lib/bms/tiposOperacao";
import { caminhoDoPedido, nomeEstadoPedido } from "./regrasPedidos";

export function ChipEstadoPedido({ estado }: { estado: EstadoPedido }) {
  const tom = estado === "recusado" ? "alerta" : estado === "tarefa_criada" ? "ok" : estado === "incluido" || estado === "aceite" ? "azul" : "aviso";
  return <Chip tom={tom}>{nomeEstadoPedido(estado)}</Chip>;
}

export function CaminhoPedido({ pedido }: { pedido: Parameters<typeof caminhoDoPedido>[0] }) {
  const passos = caminhoDoPedido(pedido);
  return (
    <ol aria-label="Caminho do pedido" className="flex flex-wrap gap-x-1 gap-y-2">
      {passos.map((p, i) => (
        <li
          key={p.id}
          aria-current={p.situacao === "atual" ? "step" : undefined}
          className={cn(
            "flex items-center gap-1.5 border px-2 py-1 text-xs",
            p.situacao === "atual" && (p.id === "recusado" ? "border-destructive font-semibold text-destructive" : "border-primary font-semibold text-primary"),
            p.situacao === "feito" && "border-border text-foreground",
            p.situacao === "por_fazer" && "border-dashed border-border text-muted-foreground",
          )}
        >
          {p.situacao === "feito" ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
          {p.nome}
          <span className="sr-only">{p.situacao === "feito" ? " (feito)" : p.situacao === "atual" ? " (agora)" : " (por fazer)"}</span>
        </li>
      ))}
    </ol>
  );
}
