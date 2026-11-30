/**
 * As leituras das linhas de comunicações (P5), só pelas RPC do desenho: `rpc_linhas_listar(p_organization_id, p_incluir_canceladas)` (`ativos.linhas.view`),
 * `rpc_linha_ler(p_id, p_organization_id)` (a linha com os utilizadores e os eventos) e `rpc_linhas_opcoes(p_organization_id)` (`ativos.linhas.edit`: as pessoas e os
 * telemóveis). Quem vê o quê decide-se na base: sem `ativos.custos.view` não vem a mensalidade nem a moeda, sem `suppliers.view` nem `ativos.edit` não vem o operador,
 * sem `hr.pessoas.view` nem `ativos.linhas.edit` não vêm os nomes de quem usa a linha, sem `ativos.view` não vem o aparelho. Cliente TOLERANTE, como `useLicencas`: a
 * RPC por aplicar é `indisponivel`, uma recusa (42501) é `recusado` (a resposta certa para quem não pode, nunca um defeito) e um defeito é `erro`; só o defeito vai para
 * o registo de erros. O ecrã recebe sempre texto traduzido. Todas as chaves começam por «ativos-linhas»: qualquer escrita (que invalida esse prefixo) refaz as leituras.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import { linhaLidaDaResposta, linhasDaResposta, opcoesLinhasDaResposta, type LinhaLida, type LinhasLidas, type OpcoesLinhas } from "@/components/ativos/lib/linhas";
import { hrRpc } from "@/lib/hr/hrDb";
import type { EstadoLeitura } from "@/lib/hr/resultadosFecho";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";

export const CHAVE_LINHAS = "ativos-linhas";

type Lida<T> = T | "indisponivel" | "recusado";

/** Uma regra do registo (ATVnn), uma recusa ou uma RPC por aplicar não são defeitos: só o resto vai para o registo de erros. */
const eDefeito = (e: unknown): boolean => !codigoAtv(e) && !ativosRecusado(e) && !ativosIndisponivel(e);

interface OpcoesLista {
  /** A organização; sem ela, a ativa. */
  organizationId?: string | null;
  incluirCanceladas: boolean;
  enabled?: boolean;
}

export interface LinhasHook {
  estado: EstadoLeitura;
  /** `null` enquanto carrega, ou quando a leitura foi recusada, falhou ou a RPC ainda não existe. */
  dados: LinhasLidas | null;
  /** O texto traduzido de uma falha (também de uma releitura que falhou com dados na mão); `null` quando correu bem ou foi recusada. */
  mensagem: string | null;
  aAtualizar: boolean;
  refazer: () => void;
}

export function useLinhas({ organizationId: organizacao, incluirCanceladas, enabled = true }: OpcoesLista): LinhasHook {
  const { activeCompany } = useCompany();
  const organizationId = organizacao ?? activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_LINHAS, "lista", organizationId, incluirCanceladas],
    enabled: enabled && organizationId !== null,
    retry: false,
    // Mostrar ou esconder as canceladas muda a chave: a lista anterior fica à vista até chegar a nova (só na mesma organização).
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[2] === organizationId ? keepPreviousData(anterior) : undefined),
    queryFn: async (): Promise<Lida<LinhasLidas>> => {
      try {
        const { data, error } = await hrRpc("rpc_linhas_listar", { p_organization_id: organizationId, p_incluir_canceladas: incluirCanceladas });
        if (error) throw error;
        return linhasDaResposta(data);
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
    mensagem: consulta.error && (estado === "erro" || estado === "ok") ? getLocalizedFallback("ativos.lin.erroLer") : null,
    aAtualizar: consulta.isFetching,
    refazer: () => { void consulta.refetch(); },
  };
}

export interface LinhaLidaHook {
  estado: EstadoLeitura;
  linha: LinhaLida | null;
  mensagem: string | null;
  refazer: () => void;
}

/** Uma linha lida por inteiro (os utilizadores e os eventos). Sem id não pede nada. */
export function useLinhaLida(id: string | null): LinhaLidaHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_LINHAS, "ler", organizationId, id],
    enabled: id !== null && organizationId !== null,
    retry: false,
    // Sempre fresca ao abrir: quem abre o detalhe quer o que está agora (uma atribuição acabada de fechar).
    staleTime: 0,
    queryFn: async (): Promise<Lida<LinhaLida>> => {
      try {
        const { data, error } = await hrRpc("rpc_linha_ler", { p_id: id, p_organization_id: organizationId });
        if (error) throw error;
        const linha = linhaLidaDaResposta(data);
        if (!linha) throw new Error("rpc_linha_ler devolveu uma resposta que não é uma linha");
        return linha;
      } catch (e) {
        if (ativosIndisponivel(e)) return "indisponivel";
        if (ativosRecusado(e)) return "recusado";
        if (eDefeito(e)) captureFlowError(e, "ativos-listar");
        throw e;
      }
    },
  });
  const lida = consulta.data;
  const linha = lida && lida !== "indisponivel" && lida !== "recusado" ? lida : null;
  const estado: EstadoLeitura = lida === "indisponivel" ? "indisponivel" : lida === "recusado" ? "recusado" : linha ? "ok" : consulta.error ? "erro" : "a_carregar";
  return {
    estado,
    linha,
    mensagem: consulta.error && (estado === "erro" || estado === "ok") ? getLocalizedFallback("ativos.lin.erroLerUma") : null,
    refazer: () => { void consulta.refetch(); },
  };
}

export interface LinhasOpcoesHook {
  /** `null` enquanto carrega, ou se a leitura falhou ou foi recusada (os diálogos dizem-no em vez de ficarem vazios sem explicação). */
  opcoes: OpcoesLinhas | null;
  aCarregar: boolean;
  /** A leitura terminou sem opções (defeito, recusa ou RPC por aplicar). */
  falhou: boolean;
}

/** As opções dos formulários e dos diálogos (só quem edita linhas). Só se pedem com `ligado`. */
export function useLinhasOpcoes(ligado: boolean): LinhasOpcoesHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_LINHAS, "opcoes", organizationId],
    enabled: ligado && organizationId !== null,
    retry: false,
    queryFn: async (): Promise<OpcoesLinhas | null> => {
      const { data, error } = await hrRpc("rpc_linhas_opcoes", { p_organization_id: organizationId });
      if (error) {
        if (eDefeito(error)) captureFlowError(error, "ativos-listar");
        return null;
      }
      return opcoesLinhasDaResposta(data);
    },
  });
  return { opcoes: consulta.data ?? null, aCarregar: consulta.isLoading, falhou: consulta.isSuccess && consulta.data === null };
}
