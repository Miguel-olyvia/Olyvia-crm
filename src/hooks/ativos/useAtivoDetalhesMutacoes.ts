/**
 * As escritas do kit de peças e dos prazos de um ativo (P3), só pelas RPC do desenho: `rpc_ativo_kit_pecas_gravar` (substitui a lista inteira) e
 * `rpc_ativo_prazo_registar` (acrescenta um prazo). A permissão (`ativos.edit`, e `ativos.custos.view` no kit) e as regras (ATV60 a ATV65) decidem-se
 * na base. Cada escrita devolve um RESULTADO (nunca lança): `{ok:true}` ou `{ok:false, codigo, mensagem}`, com a mensagem já traduzida. Depois de
 * escrever, a lista e a leitura refazem-se (invalida «ativos»).
 */
import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, campoDoErro, chaveDoErro, codigoAtv, detalheDaBase, refazListaAposErro } from "@/components/ativos/lib/errosAtivo";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";
import type { ResultadoAtivo } from "./useAtivoMutacoes";
import { CHAVE_ATIVOS } from "./useAtivos";
import { refazAlertasPatrimonio } from "./usePatrimonioAlertas";

export interface AtivoDetalhesMutacoes {
  /** Substitui a lista de peças do kit (formato de `pecasParaEnviar`). */
  gravarKit: (ativoId: string, pecas: readonly Record<string, unknown>[]) => Promise<ResultadoAtivo>;
  /** Acrescenta um prazo; `args` são os `p_*` de `argumentosDoPrazo` (sem organização nem ativo). */
  registarPrazo: (ativoId: string, args: Record<string, unknown>) => Promise<ResultadoAtivo>;
}

export function useAtivoDetalhesMutacoes(): AtivoDetalhesMutacoes {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const queryClient = useQueryClient();

  const chamar = useCallback(
    async (rpc: string, args: Record<string, unknown>): Promise<ResultadoAtivo> => {
      if (!organizationId) return { ok: false, codigo: null, mensagem: getLocalizedFallback("ativos.erro.semOrganizacao") };
      try {
        const { data, error } = await hrRpc(rpc, { ...args, p_organization_id: organizationId });
        if (error) {
          // Regras (ATVnn), recusas e RPC por aplicar não são defeitos: só o resto vai para o registo.
          if (!codigoAtv(error) && !ativosRecusado(error) && !ativosIndisponivel(error)) captureFlowError(error, "ativos-escrever");
          // O ativo mudou entretanto (apagado, desativado): a lista refaz-se sozinha.
          if (refazListaAposErro(error)) await queryClient.invalidateQueries({ queryKey: [CHAVE_ATIVOS] });
          return { ok: false, codigo: codigoAtv(error), campo: campoDoErro(error), mensagem: detalheDaBase(error) ?? getLocalizedFallback(chaveDoErro(error)) };
        }
        await queryClient.invalidateQueries({ queryKey: [CHAVE_ATIVOS] });
        refazAlertasPatrimonio(queryClient);
        const id = (data as { id?: unknown } | null)?.id;
        return { ok: true, ...(typeof id === "string" ? { id } : {}) };
      } catch (e) {
        captureFlowError(e, "ativos-escrever");
        return { ok: false, codigo: null, mensagem: getLocalizedFallback("ativos.erro.generico") };
      }
    },
    [organizationId, queryClient],
  );

  return useMemo<AtivoDetalhesMutacoes>(
    () => ({
      gravarKit: (ativoId, pecas) => chamar("rpc_ativo_kit_pecas_gravar", { p_ativo_id: ativoId, p_pecas: pecas }),
      registarPrazo: (ativoId, args) => chamar("rpc_ativo_prazo_registar", { p_ativo_id: ativoId, ...args }),
    }),
    [chamar],
  );
}
