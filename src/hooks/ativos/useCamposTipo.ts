/**
 * A leitura dos campos por tipo de ativo (P3b), só por `rpc_patrimonio_campos_ler(p_organization_id)` (`ativos.view`): os subtipos e as definições da organização
 * (ativas e desativadas), as chaves fixas de cada tipo e, só para quem tem `ativos.campos.config`, quantos ativos têm valor em cada definição e opção. Cliente
 * TOLERANTE, como `useLicencas`: a RPC por aplicar é `indisponivel`, uma recusa (42501) é `recusado` (a resposta certa para quem não pode, nunca um defeito) e um
 * defeito é `erro`; só o defeito vai para o registo de erros. A chave começa por «ativos-campos»: qualquer escrita (que invalida esse prefixo) refaz a leitura.
 * O painel e o detalhe do ativo funcionam sem ela (sem definições não há campos por tipo).
 */
import { useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import type { CamposTipoLidos } from "@/components/ativos/lib/camposTipo";
import { camposTipoLidosDaResposta } from "@/components/ativos/lib/camposTipoLeitura";
import { hrRpc } from "@/lib/hr/hrDb";
import type { EstadoLeitura } from "@/lib/hr/resultadosFecho";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";

export const CHAVE_CAMPOS = "ativos-campos";

type Lida = CamposTipoLidos | "indisponivel" | "recusado";

export interface CamposTipoHook {
  estado: EstadoLeitura;
  /** `null` enquanto carrega, ou quando a leitura foi recusada, falhou ou a RPC ainda não existe. */
  dados: CamposTipoLidos | null;
  /** O texto traduzido de uma falha; `null` quando correu bem ou foi recusada. */
  mensagem: string | null;
  refazer: () => void;
}

export function useCamposTipo(ligado: boolean): CamposTipoHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_CAMPOS, organizationId],
    enabled: ligado && organizationId !== null,
    retry: false,
    queryFn: async (): Promise<Lida> => {
      try {
        const { data, error } = await hrRpc("rpc_patrimonio_campos_ler", { p_organization_id: organizationId });
        if (error) throw error;
        return camposTipoLidosDaResposta(data);
      } catch (e) {
        if (ativosIndisponivel(e)) return "indisponivel";
        if (ativosRecusado(e)) return "recusado";
        if (!codigoAtv(e)) captureFlowError(e, "ativos-listar");
        throw e;
      }
    },
  });
  const lida = consulta.data;
  const dados = lida && lida !== "indisponivel" && lida !== "recusado" ? lida : null;
  const estado: EstadoLeitura = lida === "indisponivel" ? "indisponivel" : lida === "recusado" ? "recusado" : dados ? "ok" : consulta.error ? "erro" : "a_carregar";
  return {
    estado,
    dados,
    mensagem: consulta.error && (estado === "erro" || estado === "ok") ? getLocalizedFallback("ativos.campos.cfg.erroLer") : null,
    refazer: () => { void consulta.refetch(); },
  };
}
