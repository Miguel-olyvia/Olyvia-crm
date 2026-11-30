/**
 * As leituras das licenças e subscrições (P4), só pelas RPC do desenho: `rpc_licencas_listar(p_organization_id, p_incluir_canceladas)` (`ativos.licencas.view`),
 * `rpc_licenca_ler(p_id, p_organization_id)` (a licença com os lugares, a refaturação e os eventos) e `rpc_licencas_opcoes(p_organization_id)` (`ativos.licencas.edit`:
 * as pessoas, os dispositivos, os responsáveis e as empresas do grupo). Quem vê o quê decide-se na base: sem `ativos.custos.view` não vem custo nem moeda, sem
 * `hr.pessoas.view` nem `ativos.licencas.edit` não vêm os nomes de quem tem os lugares. Cliente TOLERANTE, como `useAtivos`: a RPC por aplicar é `indisponivel`, uma
 * recusa (42501) é `recusado` (a resposta certa para quem não pode, nunca um defeito) e um defeito é `erro`; só o defeito vai para o registo de erros. O ecrã recebe
 * sempre texto traduzido. Todas as chaves começam por «ativos-licencas»: qualquer escrita (que invalida esse prefixo) refaz as leituras.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import {
  licencaLidaDaResposta, licencasDaResposta, opcoesLicencasDaResposta, type LicencaLida, type LicencasLidas, type OpcoesLicencas,
} from "@/components/ativos/lib/licencas";
import { hrRpc } from "@/lib/hr/hrDb";
import type { EstadoLeitura } from "@/lib/hr/resultadosFecho";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";

export const CHAVE_LICENCAS = "ativos-licencas";

type Lida<T> = T | "indisponivel" | "recusado";

/** Uma regra do registo (ATVnn), uma recusa ou uma RPC por aplicar não são defeitos: só o resto vai para o registo de erros. */
const eDefeito = (e: unknown): boolean => !codigoAtv(e) && !ativosRecusado(e) && !ativosIndisponivel(e);

interface OpcoesLista {
  /** A organização; sem ela, a ativa. */
  organizationId?: string | null;
  incluirCanceladas: boolean;
  enabled?: boolean;
}

export interface LicencasHook {
  estado: EstadoLeitura;
  /** `null` enquanto carrega, ou quando a leitura foi recusada, falhou ou a RPC ainda não existe. */
  dados: LicencasLidas | null;
  /** O texto traduzido de uma falha (também de uma releitura que falhou com dados na mão); `null` quando correu bem ou foi recusada. */
  mensagem: string | null;
  aAtualizar: boolean;
  refazer: () => void;
}

export function useLicencas({ organizationId: organizacao, incluirCanceladas, enabled = true }: OpcoesLista): LicencasHook {
  const { activeCompany } = useCompany();
  const organizationId = organizacao ?? activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_LICENCAS, "lista", organizationId, incluirCanceladas],
    enabled: enabled && organizationId !== null,
    retry: false,
    // Mostrar ou esconder as canceladas muda a chave: a lista anterior fica à vista até chegar a nova (só na mesma organização).
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[2] === organizationId ? keepPreviousData(anterior) : undefined),
    queryFn: async (): Promise<Lida<LicencasLidas>> => {
      try {
        const { data, error } = await hrRpc("rpc_licencas_listar", { p_organization_id: organizationId, p_incluir_canceladas: incluirCanceladas });
        if (error) throw error;
        return licencasDaResposta(data);
      } catch (e) {
        if (ativosIndisponivel(e)) return "indisponivel";
        if (ativosRecusado(e)) return "recusado";
        if (eDefeito(e)) captureFlowError(e, "ativos-listar");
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
    mensagem: consulta.error && (estado === "erro" || estado === "ok") ? getLocalizedFallback("ativos.lic.erroLer") : null,
    aAtualizar: consulta.isFetching,
    refazer: () => { void consulta.refetch(); },
  };
}

export interface LicencaLidaHook {
  estado: EstadoLeitura;
  licenca: LicencaLida | null;
  mensagem: string | null;
  refazer: () => void;
}

/** Uma licença lida por inteiro (os lugares, a refaturação e os eventos). Sem id não pede nada. */
export function useLicencaLida(id: string | null): LicencaLidaHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_LICENCAS, "ler", organizationId, id],
    enabled: id !== null && organizationId !== null,
    retry: false,
    // Sempre fresca ao abrir: quem abre o detalhe quer o que está agora (um lugar acabado de libertar).
    staleTime: 0,
    queryFn: async (): Promise<Lida<LicencaLida>> => {
      try {
        const { data, error } = await hrRpc("rpc_licenca_ler", { p_id: id, p_organization_id: organizationId });
        if (error) throw error;
        const licenca = licencaLidaDaResposta(data);
        if (!licenca) throw new Error("rpc_licenca_ler devolveu uma resposta que não é uma licença");
        return licenca;
      } catch (e) {
        if (ativosIndisponivel(e)) return "indisponivel";
        if (ativosRecusado(e)) return "recusado";
        if (eDefeito(e)) captureFlowError(e, "ativos-listar");
        throw e;
      }
    },
  });
  const lida = consulta.data;
  const licenca = lida && lida !== "indisponivel" && lida !== "recusado" ? lida : null;
  const estado: EstadoLeitura = lida === "indisponivel" ? "indisponivel" : lida === "recusado" ? "recusado" : licenca ? "ok" : consulta.error ? "erro" : "a_carregar";
  return {
    estado,
    licenca,
    mensagem: consulta.error && (estado === "erro" || estado === "ok") ? getLocalizedFallback("ativos.lic.erroLerUma") : null,
    refazer: () => { void consulta.refetch(); },
  };
}

export interface LicencasOpcoesHook {
  /** `null` enquanto carrega, ou se a leitura falhou ou foi recusada (os diálogos dizem-no em vez de ficarem vazios sem explicação). */
  opcoes: OpcoesLicencas | null;
  aCarregar: boolean;
  /** A leitura terminou sem opções (defeito, recusa ou RPC por aplicar). */
  falhou: boolean;
}

/** As opções dos formulários e dos diálogos (só quem edita licenças). Só se pedem com `ligado`. */
export function useLicencasOpcoes(ligado: boolean): LicencasOpcoesHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_LICENCAS, "opcoes", organizationId],
    enabled: ligado && organizationId !== null,
    retry: false,
    queryFn: async (): Promise<OpcoesLicencas | null> => {
      const { data, error } = await hrRpc("rpc_licencas_opcoes", { p_organization_id: organizationId });
      if (error) {
        if (eDefeito(error)) captureFlowError(error, "ativos-listar");
        return null;
      }
      return opcoesLicencasDaResposta(data);
    },
  });
  return { opcoes: consulta.data ?? null, aCarregar: consulta.isLoading, falhou: consulta.isSuccess && consulta.data === null };
}
