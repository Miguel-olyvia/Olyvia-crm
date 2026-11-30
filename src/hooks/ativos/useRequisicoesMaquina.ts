/**
 * As requisições de uma máquina de serviço, lidas por `rpc_maquina_requisicoes_listar(p_organization_id, p_ativo_id)` (`ativos.view`):
 * o histórico, a mais recente primeiro (200 no máximo). Cliente TOLERANTE: uma recusa ou a RPC por aplicar dão lista vazia (e
 * `indisponivel`), sem rebentar o detalhe; só um defeito vai para o registo de erros. Só se pede com o detalhe aberto (`ligado`).
 */
import { useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado } from "@/components/ativos/lib/errosAtivo";
import { requisicaoDaLinha, type Requisicao } from "@/components/ativos/lib/requisicao";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";

export const CHAVE_REQUISICOES_MAQUINA = "ativos-requisicoes";

export interface RequisicoesMaquinaHook {
  requisicoes: Requisicao[];
  aCarregar: boolean;
  /** Não se conseguiu ler (RPC por aplicar, sem acesso ou falha): a lista fica vazia e o ecrã diz que não leu. */
  indisponivel: boolean;
  /** A base cortou o histórico nas 200 mais recentes. */
  truncado: boolean;
}

interface Lida {
  requisicoes: Requisicao[];
  truncado: boolean;
  falhou: boolean;
}

export function useRequisicoesMaquina(ativoId: string | null, ligado: boolean): RequisicoesMaquinaHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    // Começa por uma chave própria (a das escritas invalida-a) e inclui a máquina.
    queryKey: [CHAVE_REQUISICOES_MAQUINA, organizationId, ativoId],
    enabled: ligado && organizationId !== null && ativoId !== null,
    retry: false,
    queryFn: async (): Promise<Lida> => {
      const { data, error } = await hrRpc("rpc_maquina_requisicoes_listar", { p_organization_id: organizationId, p_ativo_id: ativoId });
      if (error) {
        if (!ativosIndisponivel(error) && !ativosRecusado(error)) captureFlowError(error, "ativos-listar");
        return { requisicoes: [], truncado: false, falhou: true };
      }
      const raiz = data && typeof data === "object" ? (data as { requisicoes?: unknown; truncado?: unknown }) : {};
      const linhas = Array.isArray(raiz.requisicoes) ? raiz.requisicoes : [];
      return { requisicoes: linhas.flatMap((l) => requisicaoDaLinha(l) ?? []), truncado: raiz.truncado === true, falhou: false };
    },
  });
  const lida = consulta.data;
  return {
    requisicoes: lida?.requisicoes ?? [],
    aCarregar: consulta.isLoading,
    indisponivel: lida?.falhou === true || consulta.isError,
    truncado: lida?.truncado === true,
  };
}
