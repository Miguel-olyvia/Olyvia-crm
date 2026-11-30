/**
 * As escritas dos campos por tipo (P3b), só pelas RPC do desenho: `rpc_ativo_campos_gravar` (os valores de um ativo, `ativos.edit`) e, só com
 * `ativos.campos.config`, `rpc_ativo_campo_def_gravar`, `rpc_ativo_campo_def_apagar`, `rpc_ativo_campo_def_ordenar`, `rpc_ativo_subtipo_gravar`,
 * `rpc_ativo_subtipo_apagar` e `rpc_patrimonio_campos_sugeridos_aplicar`. As regras ATV85 a ATV90 e as permissões decidem-se na base. Cada escrita devolve um
 * RESULTADO (nunca lança): `{ok:true, ...}` ou `{ok:false, codigo, chave, mensagem}`, com a mensagem já traduzida e, nos ATV86 a ATV89, a `chave` do campo (do
 * DETAIL) para o ecrã pôr o erro no campo certo. Depois de escrever refazem-se as definições e a lista de ativos.
 */
import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, chaveDoCampoTipo, chaveDoErro, codigoAtv, detalheDaBase, refazListaAposErro } from "@/components/ativos/lib/errosAtivo";
import type { ValorCampo } from "@/components/ativos/lib/camposTipo";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";
import { CHAVE_CAMPOS } from "./useCamposTipo";
import { CHAVE_ATIVOS } from "./useAtivos";

/** `ok` verdadeiro: gravou (e o que a RPC devolve). Falso: `mensagem` já traduzida, o `codigo` ATVnn e, se é de um campo por tipo, a `chave` dele. */
export interface ResultadoCampos {
  ok: boolean;
  id?: string;
  /** Ao ligar o obrigatório: quantos ativos ficam sem o campo preenchido. */
  incompletos?: number;
  /** Ao aplicar os campos sugeridos: quantos se inseriram. */
  inseridos?: { subtipos: number; campos: number };
  codigo?: string | null;
  chave?: string | null;
  mensagem?: string;
}

export interface CamposTipoMutacoes {
  /** Grava o subtipo (vazio = nenhum) e os valores mudados (`null` apaga) de um ativo. */
  gravarValores: (ativoId: string, subtipoId: string | null, campos: Record<string, ValorCampo | null>) => Promise<ResultadoCampos>;
  /** `id` nulo cria; `dados` são as chaves de `p_dados` (lista fechada da base). */
  gravarDefinicao: (id: string | null, dados: Record<string, unknown>) => Promise<ResultadoCampos>;
  apagarDefinicao: (id: string) => Promise<ResultadoCampos>;
  /** A lista inteira dos campos do tipo, por ordem. */
  ordenar: (grupo: string, tipo: string | null, ids: readonly string[]) => Promise<ResultadoCampos>;
  gravarSubtipo: (id: string | null, dados: Record<string, unknown>) => Promise<ResultadoCampos>;
  apagarSubtipo: (id: string) => Promise<ResultadoCampos>;
  aplicarSugeridos: () => Promise<ResultadoCampos>;
}

export function useCamposTipoMutacoes(): CamposTipoMutacoes {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const queryClient = useQueryClient();

  const chamar = useCallback(
    async (rpc: string, args: Record<string, unknown>): Promise<ResultadoCampos> => {
      if (!organizationId) return { ok: false, codigo: null, mensagem: getLocalizedFallback("ativos.erro.semOrganizacao") };
      try {
        const { data, error } = await hrRpc(rpc, { ...args, p_organization_id: organizationId });
        if (error) {
          // Regras (ATVnn), recusas e RPC por aplicar não são defeitos: só o resto vai para o registo.
          if (!codigoAtv(error) && !ativosRecusado(error) && !ativosIndisponivel(error)) captureFlowError(error, "ativos-escrever");
          if (refazListaAposErro(error)) await queryClient.invalidateQueries({ queryKey: [CHAVE_ATIVOS] });
          return { ok: false, codigo: codigoAtv(error), chave: chaveDoCampoTipo(error), mensagem: detalheDaBase(error) ?? getLocalizedFallback(chaveDoErro(error)) };
        }
        await Promise.all([queryClient.invalidateQueries({ queryKey: [CHAVE_CAMPOS] }), queryClient.invalidateQueries({ queryKey: [CHAVE_ATIVOS] })]);
        const r = (data ?? {}) as { id?: unknown; incompletos?: unknown; subtipos?: unknown; campos?: unknown };
        return {
          ok: true,
          ...(typeof r.id === "string" ? { id: r.id } : {}),
          ...(typeof r.incompletos === "number" ? { incompletos: r.incompletos } : {}),
          ...(typeof r.subtipos === "number" && typeof r.campos === "number" ? { inseridos: { subtipos: r.subtipos, campos: r.campos } } : {}),
        };
      } catch (e) {
        captureFlowError(e, "ativos-escrever");
        return { ok: false, codigo: null, mensagem: getLocalizedFallback("ativos.erro.generico") };
      }
    },
    [organizationId, queryClient],
  );

  return useMemo<CamposTipoMutacoes>(
    () => ({
      gravarValores: (ativoId, subtipoId, campos) => chamar("rpc_ativo_campos_gravar", { p_ativo_id: ativoId, p_subtipo_id: subtipoId, p_campos: campos }),
      gravarDefinicao: (id, dados) => chamar("rpc_ativo_campo_def_gravar", { p_id: id, p_dados: dados }),
      apagarDefinicao: (id) => chamar("rpc_ativo_campo_def_apagar", { p_id: id }),
      ordenar: (grupo, tipo, ids) => chamar("rpc_ativo_campo_def_ordenar", { p_grupo: grupo, p_tipo: tipo, p_ids: ids }),
      gravarSubtipo: (id, dados) => chamar("rpc_ativo_subtipo_gravar", { p_id: id, p_dados: dados }),
      apagarSubtipo: (id) => chamar("rpc_ativo_subtipo_apagar", { p_id: id }),
      aplicarSugeridos: () => chamar("rpc_patrimonio_campos_sugeridos_aplicar", {}),
    }),
    [chamar],
  );
}
