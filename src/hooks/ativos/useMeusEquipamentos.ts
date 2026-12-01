/**
 * «Os meus equipamentos» (P9): a leitura só por `rpc_patrimonio_meus(p_organization_id)` (o que a empresa entregou a quem está a usar a aplicação; a pessoa vem da conta, nunca do pedido,
 * e nunca há custos) e a escrita só por `rpc_patrimonio_avaria_reportar(p_organization_id, p_ativo_id, p_descricao)` (um aviso de avaria de um equipamento que a pessoa tem consigo).
 * Quem pode o quê decide-se na base (`hr.pessoas.view.own`). Cliente TOLERANTE, como os outros dos Ativos: a RPC por aplicar é `indisponivel`, uma recusa (42501) é `recusado` (a resposta
 * certa para quem não pode, nunca um defeito) e um defeito é `erro`; só o defeito vai para o registo de erros. O ecrã recebe sempre texto traduzido. A escrita nunca lança: devolve um
 * resultado (`ok` ou a mensagem já traduzida).
 */
import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, chaveDoErro, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import { meusDaResposta, type MeusEquipamentos } from "@/components/ativos/lib/meusEquipamentos";
import { useTranslation } from "@/hooks/useTranslation";
import { hrRpc } from "@/lib/hr/hrDb";
import type { EstadoLeitura } from "@/lib/hr/resultadosFecho";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";

export const CHAVE_MEUS_EQUIPAMENTOS = "ativos-meus";

/** O resultado de uma leitura: os dados, ou o motivo de não os haver (uma união etiquetada, para o TypeScript não confundir os dados com o motivo). */
type Lida = { tipo: "ok"; dados: MeusEquipamentos } | { tipo: "indisponivel" } | { tipo: "recusado" };

/** Uma regra do registo (ATVnn), uma recusa ou uma RPC por aplicar não são defeitos: só o resto vai para o registo de erros. */
const eDefeito = (e: unknown): boolean => !codigoAtv(e) && !ativosRecusado(e) && !ativosIndisponivel(e);

interface Opcoes {
  /** Falso: não pede nada. */
  enabled?: boolean;
}

export interface MeusEquipamentosHook {
  estado: EstadoLeitura;
  /** `null` enquanto carrega, ou quando a leitura foi recusada, falhou ou a RPC ainda não existe. */
  dados: MeusEquipamentos | null;
  /** O texto traduzido de uma falha; `null` quando correu bem ou foi recusada. */
  mensagem: string | null;
  aAtualizar: boolean;
  refazer: () => void;
}

export function useMeusEquipamentos({ enabled = true }: Opcoes = {}): MeusEquipamentosHook {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: [CHAVE_MEUS_EQUIPAMENTOS, organizationId],
    enabled: enabled && organizationId !== null,
    retry: false,
    queryFn: async (): Promise<Lida> => {
      try {
        const { data, error } = await hrRpc("rpc_patrimonio_meus", { p_organization_id: organizationId });
        if (error) throw error;
        return { tipo: "ok", dados: meusDaResposta(data) };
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
    mensagem: consulta.error && (estado === "erro" || estado === "ok") ? getLocalizedFallback("ativos.meus.erro") : null,
    aAtualizar: consulta.isFetching,
    refazer: () => { void consulta.refetch(); },
  };
}

/** `ok` verdadeiro: o aviso ficou registado e `avisados` diz quantas pessoas o receberam no sino. Falso: `mensagem` já traduzida (e o `codigo` ATVnn, se foi uma regra). */
export interface ResultadoAvaria {
  ok: boolean;
  avisados?: number;
  codigo?: string | null;
  mensagem?: string;
}

export interface AvariaMutacoes {
  reportar: (ativoId: string, descricao: string) => Promise<ResultadoAvaria>;
}

/** O limite de ritmo da base (ATV33) tem texto próprio das avarias: o geral fala de correções. */
const CHAVE_DEMASIADAS = "ativos.avaria.erro.demasiadas";

export function useReportarAvaria(): AvariaMutacoes {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const { t } = useTranslation();
  const cliente = useQueryClient();

  const reportar = useCallback(
    async (ativoId: string, descricao: string): Promise<ResultadoAvaria> => {
      if (!organizationId) return { ok: false, codigo: null, mensagem: t("ativos.erro.semOrganizacao") };
      try {
        const { data, error } = await hrRpc("rpc_patrimonio_avaria_reportar", { p_organization_id: organizationId, p_ativo_id: ativoId, p_descricao: descricao });
        if (error) {
          const codigo = codigoAtv(error);
          if (eDefeito(error)) captureFlowError(error, "ativos-escrever");
          // O equipamento já não está com a pessoa (devolvido entretanto): a lista que ela vê está velha. Refaz-se sem esperar (o resultado não depende dela).
          if (codigo === "ATV84") void cliente.invalidateQueries({ queryKey: [CHAVE_MEUS_EQUIPAMENTOS] });
          return { ok: false, codigo, mensagem: t(codigo === "ATV33" ? CHAVE_DEMASIADAS : chaveDoErro(error)) };
        }
        // O aviso fica no histórico do equipamento, mas a lista também se refaz (sem esperar) para o que a base entretanto mudou.
        void cliente.invalidateQueries({ queryKey: [CHAVE_MEUS_EQUIPAMENTOS] });
        const avisados = (data as { avisados?: unknown } | null)?.avisados;
        return { ok: true, avisados: typeof avisados === "number" && Number.isFinite(avisados) ? avisados : 0 };
      } catch (e) {
        captureFlowError(e, "ativos-escrever");
        return { ok: false, codigo: null, mensagem: t("ativos.erro.generico") };
      }
    },
    [organizationId, t, cliente],
  );

  return useMemo<AvariaMutacoes>(() => ({ reportar }), [reportar]);
}
