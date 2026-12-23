// BMLar Beta (18/12/2026): leituras e escritas dos Pedidos do cliente (tabela bmg_beta_pedidos, secção 9 da especificação).
// Só a mãe (BMG Services) vê e trata pedidos. Contrato de dados: lib/bms/tiposOperacao.ts.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { Ativo } from "@/lib/bms/tipos";
import type { EstadoPedido, Pedido, TipoPedido } from "@/lib/bms/tiposOperacao";
import type { Servico } from "@/lib/bms/tipos";

export interface FiltroPedidos {
  clienteId?: string;
  /** Só os que ainda não estão fechados (nem recusados nem com tarefa criada). */
  abertos?: boolean;
  /** De quanto em quanto tempo se volta a ler sozinho. */
  refazerMs?: number;
}

/** O máximo de pedidos que a consulta traz. */
export const LIMITE_PEDIDOS = 1000;

export function usePedidos({ clienteId, abertos, refazerMs }: FiltroPedidos = {}) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "pedidos", clienteId ?? null, abertos ?? false],
    enabled: pronto && ehMae,
    refetchInterval: refazerMs,
    queryFn: () => {
      let q = dbBms.from("bmg_beta_pedidos").select("*").is("deleted_at", null).eq("organization_id", org);
      if (clienteId) q = q.eq("cliente_id", clienteId);
      if (abertos) q = q.not("estado", "in", "(recusado,tarefa_criada)");
      return lerBms<Pedido[]>(q.order("created_at", { ascending: false }).limit(LIMITE_PEDIDOS));
    },
  });
}

/** Os ativos (nome, código, se está incluído no contrato) a que os pedidos se referem. */
export function useAtivosDosPedidos(ids: readonly string[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  const chave = [...new Set(ids)].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "pedidos-ativos", chave.join(",")],
    enabled: pronto && ehMae && chave.length > 0,
    queryFn: async () => {
      const linhas = await lerBms<Pick<Ativo, "id" | "nome" | "codigo" | "incluido_contrato">[]>(
        dbBms.from("bmg_beta_ativos").select("id, nome, codigo, incluido_contrato").in("id", chave).eq("organization_id", org),
      );
      return new Map(linhas.map((a) => [a.id, a]));
    },
  });
}

export interface NovoPedido {
  cliente_id: string;
  edificio_id: string;
  ativo_id: string | null;
  tipo: TipoPedido;
  servico: Servico;
  titulo: string;
  descricao: string | null;
}

/** Um pedido registado pela equipa (chegou por telefone): origem «interno», estado «recebido». */
export function useCriarPedido() {
  return useEscreverBms<NovoPedido, void>(async (v, org) => {
    const { error } = await dbBms.from("bmg_beta_pedidos").insert({ ...v, organization_id: org, origem: "interno", estado: "recebido", fotos: [] });
    if (error) throw error;
  }, "Pedido registado.");
}

export interface MudarEstadoPedido {
  pedidoId: string;
  estado: EstadoPedido;
  /** Ao enviar a proposta. */
  valor_proposto?: number;
  /** Ao aceitar: entra na avença ou fatura-se. */
  destino?: "avenca" | "fatura";
  /** Ao recusar. */
  motivo_recusa?: string;
  /** A resposta à proposta foi dada pela equipa na pré-visualização do portal (fica marcada no pedido). */
  resposta_pre_visualizacao?: boolean;
  /** Só muda se o pedido ainda estiver neste estado (a resposta do cliente a uma proposta que pode ter mudado entretanto). */
  seEstado?: EstadoPedido;
  /** Só muda se o valor proposto ainda for este. */
  seValor?: number | null;
}

/** O aviso quando o pedido mudou entre o que se viu e o clique. */
export const TEXTO_PEDIDO_MUDOU = "Este pedido mudou entretanto. A lista foi atualizada: veja o estado e o valor antes de responder.";

export function useMudarEstadoPedido() {
  const qc = useQueryClient();
  return useEscreverBms<MudarEstadoPedido, void>(async ({ pedidoId, estado, valor_proposto, destino, motivo_recusa, resposta_pre_visualizacao, seEstado, seValor }, org) => {
    const campos: Record<string, unknown> = { estado };
    if (valor_proposto !== undefined) campos.valor_proposto = valor_proposto;
    if (destino !== undefined) campos.destino = destino;
    if (motivo_recusa !== undefined) campos.motivo_recusa = motivo_recusa;
    if (resposta_pre_visualizacao !== undefined) campos.resposta_pre_visualizacao = resposta_pre_visualizacao;
    if (seEstado === undefined && seValor === undefined) {
      const { error } = await dbBms.from("bmg_beta_pedidos").update(campos).eq("id", pedidoId).eq("organization_id", org).select("id").single();
      if (error) throw error; // sem .single() a RLS filtraria a linha sem erro e o aviso seria falso
      return;
    }
    // Com condição: zero linhas quer dizer que o pedido já não está como foi visto (ou que a conta não o pode mudar). Não se grava por cima.
    let q = dbBms.from("bmg_beta_pedidos").update(campos).eq("id", pedidoId).eq("organization_id", org);
    if (seEstado !== undefined) q = q.eq("estado", seEstado);
    if (seValor !== undefined) q = seValor === null ? q.is("valor_proposto", null) : q.eq("valor_proposto", seValor);
    const { data, error } = await q.select("id").maybeSingle();
    if (error) throw error;
    if (!data) {
      await qc.invalidateQueries({ queryKey: [CHAVE_BMS, org] });
      throw new Error(TEXTO_PEDIDO_MUDOU);
    }
  }, "Pedido atualizado.");
}

export interface SeguirPedido {
  pedidoId: string;
  /** O estado que a pessoa viu: se entretanto mudou, nada se grava por cima. */
  de: EstadoPedido;
  caminho: readonly EstadoPedido[];
  valor?: number;
  destino?: "avenca" | "fatura";
  motivo?: string;
  tarefa?: { inicio: string; duracaoMin: number };
}

/**
 * Leva um pedido por vários estados de seguida (a base exige-os um a um) e, se o caminho acabar em «tarefa_criada», cria a tarefa.
 * Se falhar a meio, o pedido fica no último estado gravado e as opções continuam a partir daí. Devolve o id da tarefa, se a criou.
 */
export function useSeguirPedido() {
  const qc = useQueryClient();
  return useEscreverBms<SeguirPedido, string | null>(async ({ pedidoId, de, caminho, valor, destino, motivo, tarefa }, org) => {
    try {
      let atual = de;
      for (const estado of caminho) {
        if (estado === "tarefa_criada") {
          if (!tarefa) throw new Error("Falta o dia e a hora da tarefa.");
          const { data, error } = await dbBms.rpc("bmg_beta_pedido_criar_tarefa", { p_pedido: pedidoId, p_inicio: tarefa.inicio, p_duracao_min: tarefa.duracaoMin });
          if (error) throw error;
          return data as string;
        }
        const campos: Record<string, unknown> = { estado };
        if (estado === "proposta_enviada") campos.valor_proposto = valor;
        if (estado === "aceite") campos.destino = destino;
        if (estado === "recusado") campos.motivo_recusa = motivo;
        const { data, error } = await dbBms.from("bmg_beta_pedidos").update(campos).eq("id", pedidoId).eq("organization_id", org).eq("estado", atual).select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw new Error(TEXTO_PEDIDO_MUDOU);
        atual = estado;
      }
      return null;
    } catch (e) {
      await qc.invalidateQueries({ queryKey: [CHAVE_BMS, org] });
      throw e;
    }
  }, (tarefaId) => (tarefaId ? "Tarefa marcada. Falta escolher o técnico." : "Pedido atualizado."));
}
