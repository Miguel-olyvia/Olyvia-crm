/**
 * Os alertas do património (renovações de licenças, lugares por usar, contratos de viaturas, inspeções, seguros, revisões e garantias), só por
 * `rpc_patrimonio_alertas(p_organization_id)`. Quem vê o quê decide-se na base: licenças com `ativos.licencas.view`, viaturas com `fleet.view`, ativos com `ativos.view`, e nunca
 * custos. Cliente TOLERANTE, como os outros dos Ativos: a RPC por aplicar é «indisponivel» e uma recusa (42501) é «recusado»; nos dois a lista fica vazia e nada se regista como
 * defeito. Só um defeito vai para o registo de erros. Os alertas são um aviso: uma falha na leitura nunca tira o ecrã (a lista fica vazia). A chave começa por «ativos-alertas».
 */
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { ativosIndisponivel, ativosRecusado } from "@/components/ativos/lib/errosAtivo";
import { alertasDaResposta, type AlertaPatrimonio } from "@/components/ativos/lib/alertasPatrimonio";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";

export const CHAVE_ALERTAS_PATRIMONIO = "ativos-alertas";

/**
 * Uma escrita que mexe num prazo (fim de licença, contrato, garantia, lugares, linhas, viaturas) refaz os alertas, SEM esperar: a gravação já acabou e uma falha ao relê-los
 * só deixa a faixa como estava. Invalida o prefixo, por isso vale para qualquer organização.
 */
export function refazAlertasPatrimonio(queryClient: QueryClient): void {
  void Promise.resolve(queryClient.invalidateQueries({ queryKey: [CHAVE_ALERTAS_PATRIMONIO] })).catch(() => undefined);
}

/** Os alertas mudam devagar (uma rotina diária): cinco minutos chegam. */
const FRESCO_MS = 5 * 60 * 1000;

interface Opcoes {
  /** A organização (a ativa). Sem ela não se pede nada. */
  organizationId: string | null;
  /** Falso: não pede nada (por exemplo, sem nenhuma das três permissões de leitura). */
  enabled?: boolean;
}

export interface PatrimonioAlertasHook {
  /** Vazia enquanto carrega, quando a leitura foi recusada, falhou ou a RPC ainda não existe. */
  alertas: AlertaPatrimonio[];
  aCarregar: boolean;
}

const SEM_ALERTAS: AlertaPatrimonio[] = [];

export function usePatrimonioAlertas({ organizationId, enabled = true }: Opcoes): PatrimonioAlertasHook {
  const consulta = useQuery({
    queryKey: [CHAVE_ALERTAS_PATRIMONIO, organizationId],
    enabled: enabled && organizationId !== null,
    retry: false,
    staleTime: FRESCO_MS,
    queryFn: async (): Promise<AlertaPatrimonio[]> => {
      try {
        const { data, error } = await hrRpc("rpc_patrimonio_alertas", { p_organization_id: organizationId });
        if (error) throw error;
        return alertasDaResposta(data);
      } catch (e) {
        // A RPC por aplicar e uma recusa são respostas, não defeitos: a faixa simplesmente não aparece.
        if (ativosIndisponivel(e) || ativosRecusado(e)) return SEM_ALERTAS;
        captureFlowError(e, "ativos-listar");
        throw e;
      }
    },
  });
  return { alertas: consulta.data ?? SEM_ALERTAS, aCarregar: consulta.isLoading };
}
