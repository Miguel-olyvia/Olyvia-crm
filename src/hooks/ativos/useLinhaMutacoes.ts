/**
 * As escritas das linhas de comunicações (P5), só pelas RPC do desenho: `rpc_linha_gravar`, `rpc_linha_cancelar`, `rpc_linha_atribuir`, `rpc_linha_devolver` e
 * `rpc_linha_aparelho_definir`. A permissão (`ativos.linhas.edit`, `ativos.custos.view` na mensalidade, `ativos.view` para escolher o aparelho) e as regras ATV74 a
 * ATV78 decidem-se na base. Cada escrita devolve um RESULTADO (nunca lança): `{ok:true}` ou `{ok:false, codigo, campo, mensagem}`, com a mensagem já traduzida (os
 * ATV75 a ATV78 dizem o motivo da base sem a chave que o abre, e o campo do formulário a que se refere). Depois de escrever refazem-se as linhas, o detalhe do ativo
 * (as linhas de um telemóvel) e as saídas por devolver (uma linha devolvida deixa de bloquear a saída).
 */
import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, chaveDoErro, codigoAtv } from "@/components/ativos/lib/errosAtivo";
import { campoDoErroLinha, motivoDaLinha, type CampoLinha, type MotivoFechoLinha } from "@/components/ativos/lib/linhas";
import { CHAVE_POR_DEVOLVER } from "@/hooks/hr/chavesEquipamentos";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";
import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_LINHAS } from "./useLinhas";
import { refazAlertasPatrimonio } from "./usePatrimonioAlertas";

/** `ok` verdadeiro: gravou (e `id` quando a RPC o devolve). Falso: `mensagem` já traduzida e, se a regra é de um campo, o `campo` do formulário. */
export interface ResultadoLinha {
  ok: boolean;
  id?: string;
  codigo?: string | null;
  campo?: CampoLinha | null;
  mensagem?: string;
}

export interface FechoDeLinha {
  /** Nulo = hoje (a base põe a data). */
  data: string | null;
  motivo: MotivoFechoLinha;
  /** Só ao reatribuir. */
  novaPessoaId: string | null;
}

export interface LinhaMutacoes {
  /** `id` nulo cria; `dados` são as chaves de `p_dados` (formato de `argumentosDaLinha`). */
  gravar: (id: string | null, dados: Record<string, unknown>) => Promise<ResultadoLinha>;
  cancelar: (id: string, data: string | null) => Promise<ResultadoLinha>;
  atribuir: (linhaId: string, pessoaId: string, desde: string | null) => Promise<ResultadoLinha>;
  devolver: (atribuicaoId: string, fecho: FechoDeLinha) => Promise<ResultadoLinha>;
  definirAparelho: (linhaId: string, ativoId: string | null) => Promise<ResultadoLinha>;
}

/** A linha ou a atribuição mudou entretanto (já não existe, já tem utilizador, a atribuição já estava fechada): as leituras refazem-se sozinhas. */
const MUDOU_ENTRETANTO: readonly string[] = ["ATV74", "ATV78"];

export function useLinhaMutacoes(): LinhaMutacoes {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const queryClient = useQueryClient();

  const chamar = useCallback(
    async (rpc: string, args: Record<string, unknown>): Promise<ResultadoLinha> => {
      if (!organizationId) return { ok: false, codigo: null, campo: null, mensagem: getLocalizedFallback("ativos.erro.semOrganizacao") };
      try {
        const { data, error } = await hrRpc(rpc, { ...args, p_organization_id: organizationId });
        if (error) {
          const codigo = codigoAtv(error);
          // Regras (ATVnn), recusas e RPC por aplicar não são defeitos: só o resto vai para o registo.
          if (!codigo && !ativosRecusado(error) && !ativosIndisponivel(error)) captureFlowError(error, "ativos-escrever");
          if (codigo && MUDOU_ENTRETANTO.includes(codigo)) await queryClient.invalidateQueries({ queryKey: [CHAVE_LINHAS] });
          return { ok: false, codigo, campo: campoDoErroLinha(error), mensagem: motivoDaLinha(error) ?? getLocalizedFallback(chaveDoErro(error)) };
        }
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: [CHAVE_LINHAS] }),
          queryClient.invalidateQueries({ queryKey: [CHAVE_ATIVOS] }),
          queryClient.invalidateQueries({ queryKey: [CHAVE_POR_DEVOLVER, organizationId] }),
        ]);
        refazAlertasPatrimonio(queryClient);
        const id = (data as { id?: unknown } | null)?.id;
        return { ok: true, ...(typeof id === "string" ? { id } : {}) };
      } catch (e) {
        captureFlowError(e, "ativos-escrever");
        return { ok: false, codigo: null, campo: null, mensagem: getLocalizedFallback("ativos.erro.generico") };
      }
    },
    [organizationId, queryClient],
  );

  return useMemo<LinhaMutacoes>(
    () => ({
      gravar: (id, dados) => chamar("rpc_linha_gravar", { p_id: id, p_dados: dados }),
      cancelar: (id, data) => chamar("rpc_linha_cancelar", { p_id: id, p_data: data }),
      atribuir: (linhaId, pessoaId, desde) => chamar("rpc_linha_atribuir", { p_linha_id: linhaId, p_pessoa_id: pessoaId, p_desde: desde }),
      devolver: (atribuicaoId, f) => chamar("rpc_linha_devolver", { p_atribuicao_id: atribuicaoId, p_data: f.data, p_motivo: f.motivo, p_nova_pessoa_id: f.novaPessoaId }),
      definirAparelho: (linhaId, ativoId) => chamar("rpc_linha_aparelho_definir", { p_linha_id: linhaId, p_ativo_id: ativoId }),
    }),
    [chamar],
  );
}
