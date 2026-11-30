/**
 * As escritas das máquinas de serviço, só pelas RPC do desenho (migration 20270132000000): `rpc_maquina_armazem_definir`,
 * `rpc_maquina_requisitar` e `rpc_maquina_regresso`. A permissão (`ativos.edit`) e as regras ATV38 a ATV53 decidem-se na base. Cada escrita
 * devolve um RESULTADO (nunca lança): `{ok:true}` ou `{ok:false, codigo, campo, mensagem}`, com a mensagem já traduzida (os códigos ATV45,
 * ATV46, ATV47 e ATV51 mostram o motivo que a base manda). Um código ATV, uma recusa ou uma RPC por aplicar não vão para o registo de erros.
 * Depois de escrever, refazem-se a lista de ativos e as requisições.
 */
import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { ativosIndisponivel, ativosRecusado, campoDaRequisicao, chaveDoErro, codigoAtv, detalheDaBase, refazListaAposErro, type CampoDaRequisicao } from "@/components/ativos/lib/errosAtivo";
import type { Checklist, EstadoRegresso } from "@/components/ativos/lib/requisicao";
import { hrRpc } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getLocalizedFallback } from "@/utils/friendlyError";
import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_REQUISICOES_MAQUINA } from "./useRequisicoesMaquina";

export interface ResultadoMaquina {
  ok: boolean;
  id?: string;
  codigo?: string | null;
  /** O campo do diálogo a que o erro se refere; `null` se não é de um campo. */
  campo?: CampoDaRequisicao | null;
  mensagem?: string;
}

export interface DadosRequisicao {
  pessoaId: string;
  opsObraId: string | null;
  destinoTexto: string | null;
  /** ISO (o instante absoluto, a partir da hora local do browser). */
  saidaEm: string;
  regressoPrevistoEm: string;
  horimetroSaida: number | null;
  checklist: Checklist;
  acessorios: string | null;
  notas: string | null;
}

export interface DadosRegresso {
  devolvidaPorPessoaId: string;
  regressoEm: string;
  horimetroRegresso: number | null;
  checklist: Checklist;
  acessorios: string | null;
  estadoRegresso: EstadoRegresso;
  danosDescricao: string | null;
  notas: string | null;
}

export interface MaquinaMutacoes {
  /** `null` tira o armazém de casa (a base recusa se a máquina está requisitada). */
  definirArmazemCasa: (ativoId: string, armazemId: string | null) => Promise<ResultadoMaquina>;
  requisitar: (ativoId: string, d: DadosRequisicao) => Promise<ResultadoMaquina>;
  registarRegresso: (requisicaoId: string, d: DadosRegresso) => Promise<ResultadoMaquina>;
}

export function useMaquinaMutacoes(): MaquinaMutacoes {
  const { activeCompany } = useCompany();
  const organizationId = activeCompany?.id ?? null;
  const queryClient = useQueryClient();

  const chamar = useCallback(
    async (rpc: string, args: Record<string, unknown>): Promise<ResultadoMaquina> => {
      if (!organizationId) return { ok: false, codigo: null, mensagem: getLocalizedFallback("ativos.erro.semOrganizacao") };
      const refazer = () => Promise.all([queryClient.invalidateQueries({ queryKey: [CHAVE_ATIVOS] }), queryClient.invalidateQueries({ queryKey: [CHAVE_REQUISICOES_MAQUINA] })]);
      try {
        const { data, error } = await hrRpc(rpc, { ...args, p_organization_id: organizationId });
        if (error) {
          // Regras (ATVnn), recusas e RPC por aplicar não são defeitos: só o resto vai para o registo.
          if (!codigoAtv(error) && !ativosRecusado(error) && !ativosIndisponivel(error)) captureFlowError(error, "ativos-escrever");
          // A requisição ou a máquina mudou entretanto (ATV14, ATV15, ATV17, ATV18, ATV42, ATV50): as listas refazem-se sozinhas.
          if (refazListaAposErro(error)) await refazer();
          return { ok: false, codigo: codigoAtv(error), campo: campoDaRequisicao(error), mensagem: detalheDaBase(error) ?? getLocalizedFallback(chaveDoErro(error)) };
        }
        await refazer();
        const id = (data as { id?: unknown } | null)?.id;
        return { ok: true, ...(typeof id === "string" ? { id } : {}) };
      } catch (e) {
        captureFlowError(e, "ativos-escrever");
        return { ok: false, codigo: null, mensagem: getLocalizedFallback("ativos.erro.generico") };
      }
    },
    [organizationId, queryClient],
  );

  return useMemo<MaquinaMutacoes>(
    () => ({
      definirArmazemCasa: (ativoId, armazemId) => chamar("rpc_maquina_armazem_definir", { p_ativo_id: ativoId, p_armazem_id: armazemId }),
      requisitar: (ativoId, d) =>
        chamar("rpc_maquina_requisitar", {
          p_ativo_id: ativoId,
          p_pessoa_id: d.pessoaId,
          p_ops_obra_id: d.opsObraId,
          p_destino_texto: d.destinoTexto,
          p_saida_em: d.saidaEm,
          p_regresso_previsto_em: d.regressoPrevistoEm,
          p_horimetro_saida: d.horimetroSaida,
          p_checklist: d.checklist,
          p_acessorios: d.acessorios,
          p_notas: d.notas,
        }),
      registarRegresso: (requisicaoId, d) =>
        chamar("rpc_maquina_regresso", {
          p_requisicao_id: requisicaoId,
          p_devolvida_por_pessoa_id: d.devolvidaPorPessoaId,
          p_regresso_em: d.regressoEm,
          p_horimetro_regresso: d.horimetroRegresso,
          p_checklist: d.checklist,
          p_acessorios: d.acessorios,
          p_estado_regresso: d.estadoRegresso,
          p_danos_descricao: d.danosDescricao,
          p_notas: d.notas,
        }),
    }),
    [chamar],
  );
}
