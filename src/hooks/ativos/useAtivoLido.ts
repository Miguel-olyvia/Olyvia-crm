/**
 * Um ativo lido por `rpc_ativo_ler(p_id, p_organization_id)` (`ativos.view`): o mesmo ativo da lista, mas com a leitura completa. O detalhe pede-o
 * SEMPRE, em todos os grupos, porque é só por aqui que vêm o nome do fornecedor (só com `suppliers.view` ou `ativos.edit`), o kit de peças e os
 * prazos; e, no grupo Pessoas, as ocupações com o nome da pessoa (só com `hr.pessoas.retribuicao.view`; a lista só traz o id, e é o que diz QUEM
 * pagou cada período) e o armazém ligado (só com `inventory.view`). Cliente tolerante: qualquer recusa ou RPC por aplicar devolve `null`, sem
 * rebentar; só um defeito vai para o registo de erros e marca `falhou`. O detalhe mostra o estado em todos os grupos (a carregar, falhada ou sem
 * resposta): nunca esconde o fornecedor, o kit e os prazos sem aviso, e a ficha fica com os dados da lista (sem nomes).
 */
import { useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado } from "@/components/ativos/lib/errosAtivo";
import { ativoLidoDaResposta, type Ativo } from "@/components/ativos/lib/tipos";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { CHAVE_ATIVOS } from "./useAtivos";

export interface AtivoLidoHook {
  /** `null` enquanto carrega, ou se a leitura falhou ou foi recusada. */
  ativo: Ativo | null;
  aCarregar: boolean;
  /** A leitura falhou por um defeito (uma recusa por permissão ou uma RPC por aplicar não contam: aí a ficha fica como a lista). */
  falhou: boolean;
}

export function useAtivoLido(id: string | null, ligado: boolean): AtivoLidoHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    // Começa por «ativos»: qualquer escrita (que invalida «ativos») refaz também esta leitura.
    queryKey: [CHAVE_ATIVOS, "ler", organizationId, id],
    enabled: ligado && organizationId !== null && id !== null,
    retry: false,
    queryFn: async (): Promise<Ativo | null> => {
      const { data, error } = await hrRpc("rpc_ativo_ler", { p_id: id, p_organization_id: organizationId });
      if (error) {
        if (ativosIndisponivel(error) || ativosRecusado(error)) return null;
        captureFlowError(error, "ativos-listar");
        // Um defeito (e não uma recusa): a consulta falha, para a ficha poder dizer que não leu os nomes.
        throw new Error("ativos-ler");
      }
      return ativoLidoDaResposta(data);
    },
  });
  return { ativo: consulta.data ?? null, aCarregar: consulta.isLoading, falhou: consulta.isError };
}
