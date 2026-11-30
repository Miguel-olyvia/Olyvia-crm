/**
 * As opções dos diálogos das máquinas (armazéns utilizáveis, pessoas que podem levantar, obras planeadas ou em curso, itens da checklist),
 * lidas por `rpc_maquinas_opcoes(p_organization_id)`: exige `ativos.edit`. Só se pede com um diálogo aberto (`ligado`).
 */
import { useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado } from "@/components/ativos/lib/errosAtivo";
import { opcoesMaquinaDaResposta, type OpcoesMaquina } from "@/components/ativos/lib/requisicao";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";

export const CHAVE_MAQUINAS_OPCOES = "ativos-maquinas-opcoes";

export interface MaquinasOpcoesHook {
  opcoes: OpcoesMaquina | null;
  aCarregar: boolean;
  /** O texto traduzido da falha; `null` quando correu bem. */
  erro: string | null;
}

export function useMaquinasOpcoes(ligado: boolean): MaquinasOpcoesHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_MAQUINAS_OPCOES, organizationId],
    enabled: ligado && organizationId !== null,
    retry: false,
    queryFn: async (): Promise<OpcoesMaquina> => {
      try {
        const { data, error } = await hrRpc("rpc_maquinas_opcoes", { p_organization_id: organizationId });
        if (error) throw error;
        return opcoesMaquinaDaResposta(data);
      } catch (e) {
        if (!ativosIndisponivel(e) && !ativosRecusado(e)) captureFlowError(e, "ativos-listar");
        throw e;
      }
    },
  });
  return {
    opcoes: consulta.data ?? null,
    aCarregar: consulta.isLoading,
    erro: consulta.error ? getLocalizedFallback("ativos.requisicao.opcoesErro") : null,
  };
}
