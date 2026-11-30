/**
 * As opções da ficha dos ativos (P3), lidas por `rpc_patrimonio_opcoes(p_organization_id)` (`ativos.view`): os fornecedores ativos da organização
 * (só id e nome), as marcas e os modelos já usados e o valor de corte do kit. Só se pede com o painel ou o detalhe aberto (`ligado`). Cliente
 * tolerante: uma RPC por aplicar ou uma recusa deixam as opções por preencher (`opcoes` nulo) e o formulário funciona sem elas; só um defeito vai
 * para o registo de erros.
 */
import { useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado } from "@/components/ativos/lib/errosAtivo";
import { opcoesPatrimonioDaResposta, type OpcoesPatrimonio } from "@/components/ativos/lib/tipos";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";

export const CHAVE_PATRIMONIO_OPCOES = "ativos-patrimonio-opcoes";

export interface PatrimonioOpcoesHook {
  /** `null` enquanto carrega, ou se a leitura falhou ou foi recusada (o formulário funciona sem fornecedores). */
  opcoes: OpcoesPatrimonio | null;
  aCarregar: boolean;
  /** A leitura terminou sem opções (defeito, recusa ou RPC por aplicar): o seletor de fornecedor di-lo em vez de ficar vazio sem explicação. */
  falhou: boolean;
  /** A leitura foi recusada por permissão (falta `ativos.view`): a razão é essa, não um defeito (`falhou` fica verdadeiro também). */
  recusado: boolean;
}

export function usePatrimonioOpcoes(ligado: boolean): PatrimonioOpcoesHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_PATRIMONIO_OPCOES, organizationId],
    enabled: ligado && organizationId !== null,
    retry: false,
    queryFn: async (): Promise<OpcoesPatrimonio | "recusado" | null> => {
      const { data, error } = await hrRpc("rpc_patrimonio_opcoes", { p_organization_id: organizationId });
      if (error) {
        if (ativosRecusado(error)) return "recusado";
        if (!ativosIndisponivel(error)) captureFlowError(error, "ativos-listar");
        return null;
      }
      return opcoesPatrimonioDaResposta(data);
    },
  });
  const lida = consulta.data ?? null;
  const opcoes = lida === "recusado" ? null : lida;
  const recusado = lida === "recusado";
  return { opcoes, aCarregar: consulta.isLoading, falhou: consulta.isSuccess && opcoes === null, recusado };
}
