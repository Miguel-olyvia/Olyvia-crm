// BMLar Beta (18/12/2026, especificação 20.2): os pedidos do cliente para juntar ou tirar um equipamento, para a equipa da BMG
// decidir na ficha do edifício. Este ficheiro é a ligação à base (ler os pedidos, gravar a decisão); a lista em si é
// tresd/visorPedidos.tsx. Os avisos de «gravado» e de erro saem do hook: aqui não se repetem.
//  - a tabela ainda não existe nesta base (falta correr o SQL): não aparece nada;
//  - sem pedidos pendentes e sem histórico: não ocupa espaço.
import { useMemo } from "react";
import { useAlteracoesAtivos, useDecidirAlteracaoAtivo } from "@/hooks/bms/useAlteracoesAtivosBms";
import { mensagemErro } from "@/hooks/bms/useBms";
import type { Ativo } from "@/lib/bms/tipos";
import { ListaPedidos } from "../tresd/visorPedidos";
import type { AlteracaoAtivo } from "./regrasAlteracoes";
import { tocar } from "./som";

export interface PedidosEquipamentoProps {
  edificioId: string;
  /** Os ativos do edifício (para o nome do equipamento que se pediu para tirar). */
  ativos: readonly Pick<Ativo, "id" | "nome">[];
  /** Tocar num pedido: mostrar o sítio no 3D (o ativo a tirar, ou onde fica o equipamento pedido). */
  aoMostrar?: (pedido: AlteracaoAtivo) => void;
  /** O pedido que está à vista no 3D. */
  emFocoId?: string | null;
}

export function PedidosEquipamento({ edificioId, ativos, aoMostrar, emFocoId = null }: PedidosEquipamentoProps) {
  const pedidos = useAlteracoesAtivos(edificioId);
  const decidir = useDecidirAlteracaoAtivo();
  const nomes = useMemo(() => {
    const m: Record<string, string> = {};
    for (const a of ativos) m[a.id] = a.nome;
    return m;
  }, [ativos]);

  if (pedidos.error) {
    return (
      <p role="status" className="rounded-2xl bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))] bg-card px-4 py-3 text-sm">
        Não foi possível ler os pedidos de equipamentos ({mensagemErro(pedidos.error)}).
      </p>
    );
  }
  if (!pedidos.data || pedidos.data.semTabela) return null;
  return (
    <ListaPedidos
      lista={pedidos.data.lista}
      nomes={nomes}
      ilegiveis={pedidos.data.ilegiveis}
      haMais={pedidos.data.haMais}
      aDecidirId={decidir.isPending ? decidir.variables?.pedido.id ?? null : null}
      aoDecidir={(pedido, aceitar, motivo) => decidir.mutate({ pedido, aceitar, motivo }, { onSuccess: () => tocar(aceitar ? "guardar" : "escolher") })}
      aoMostrar={aoMostrar}
      emFocoId={emFocoId}
    />
  );
}
