/**
 * As leituras das viaturas nos Ativos (P7), só pelas RPC do desenho: `rpc_viaturas_patrimonio_listar(p_organization_id)` (`fleet.view`: as viaturas da Frota com o contrato, o código, o
 * seguro e a inspeção em vigor e a cedência; a renda só com `fleet.costs`, o cartão, a Via Verde e o GPS só com `fleet.manage`) e `rpc_patrimonio_cedidos_listar(p_organization_id)` (o que
 * uma empresa recebe por cedência: `fleet.view` para as viaturas e `ativos.view` para os ativos). Quem vê o quê decide-se na base. Cliente TOLERANTE, como `useLinhas`: a RPC por aplicar é
 * `indisponivel`, uma recusa (42501) é `recusado` (a resposta certa para quem não pode, nunca um defeito) e um defeito é `erro`; só o defeito vai para o registo de erros. O ecrã recebe
 * sempre texto traduzido. Todas as chaves começam por «ativos-viaturas»: qualquer escrita (que invalida esse prefixo) refaz as leituras.
 */
import { useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import { cedidosDaResposta, viaturasDaResposta, type CedidosLidos, type ViaturasLidas } from "@/components/ativos/lib/viaturas";
import { hrRpc } from "@/lib/hr/hrDb";
import type { EstadoLeitura } from "@/lib/hr/resultadosFecho";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";

export const CHAVE_VIATURAS = "ativos-viaturas";

/** O resultado de uma leitura: os dados, ou o motivo de não os haver (uma união etiquetada, para o TypeScript não confundir os dados com o motivo). */
type Lida<T> = { tipo: "ok"; dados: T } | { tipo: "indisponivel" } | { tipo: "recusado" };

/** Uma regra do registo (ATVnn), uma recusa ou uma RPC por aplicar não são defeitos: só o resto vai para o registo de erros. */
const eDefeito = (e: unknown): boolean => !codigoAtv(e) && !ativosRecusado(e) && !ativosIndisponivel(e);

interface OpcoesLeitura {
  /** A organização; sem ela, a ativa. */
  organizationId?: string | null;
  enabled?: boolean;
}

export interface LeituraDeViaturas<T> {
  estado: EstadoLeitura;
  /** `null` enquanto carrega, ou quando a leitura foi recusada, falhou ou a RPC ainda não existe. */
  dados: T | null;
  /** O texto traduzido de uma falha (também de uma releitura que falhou com dados na mão); `null` quando correu bem ou foi recusada. */
  mensagem: string | null;
  aAtualizar: boolean;
  refazer: () => void;
}

export type ViaturasHook = LeituraDeViaturas<ViaturasLidas>;
export type CedidosHook = LeituraDeViaturas<CedidosLidos>;

function useLeitura<T>(rpc: string, subchave: string, converter: (bruto: unknown) => T, { organizationId: organizacao, enabled = true }: OpcoesLeitura): LeituraDeViaturas<T> {
  const { activeCompany } = useCompany();
  const organizationId = organizacao ?? activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_VIATURAS, subchave, organizationId],
    enabled: enabled && organizationId !== null,
    retry: false,
    queryFn: async (): Promise<Lida<T>> => {
      try {
        const { data, error } = await hrRpc(rpc, { p_organization_id: organizationId });
        if (error) throw error;
        return { tipo: "ok", dados: converter(data) };
      } catch (e) {
        if (ativosIndisponivel(e)) return { tipo: "indisponivel" };
        if (ativosRecusado(e)) return { tipo: "recusado" };
        if (eDefeito(e)) captureFlowError(e, "ativos-listar");
        throw e;
      }
    },
  });
  const lida = consulta.data;
  const dados = lida?.tipo === "ok" ? lida.dados : null;
  const estado: EstadoLeitura = lida?.tipo === "indisponivel" ? "indisponivel" : lida?.tipo === "recusado" ? "recusado" : dados ? "ok" : consulta.error ? "erro" : "a_carregar";
  return {
    estado,
    dados,
    mensagem: consulta.error && (estado === "erro" || estado === "ok") ? getLocalizedFallback("ativos.via.erroLer") : null,
    aAtualizar: consulta.isFetching,
    refazer: () => { void consulta.refetch(); },
  };
}

/** As viaturas da organização com o contrato, o código e a cedência (e as viaturas que lhe foram cedidas). */
export function useViaturasPatrimonio(opcoes: OpcoesLeitura = {}): ViaturasHook {
  return useLeitura("rpc_viaturas_patrimonio_listar", "lista", viaturasDaResposta, opcoes);
}

/** O que a organização recebe por cedência: viaturas (`fleet.view`) e ativos (`ativos.view`), cada um só a quem tem a permissão. */
export function useCedidosPatrimonio(opcoes: OpcoesLeitura = {}): CedidosHook {
  return useLeitura("rpc_patrimonio_cedidos_listar", "cedidos", cedidosDaResposta, opcoes);
}
