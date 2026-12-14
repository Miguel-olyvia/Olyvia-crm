/**
 * Os lancamentos pontuais (premios, valores negociados -- `hr_processamento_
 * lancamentos`, 20261201230000) de UM periodo de processamento salarial.
 *
 * ESCRITA SO POR RPC, E SO ENQUANTO O PERIODO ESTIVER ABERTO
 * -------------------------------------------------------------
 * `rpc_hr_processamento_lancamento_criar` / `_anular` recusam qualquer
 * escrita se o periodo ja estiver `fechado` -- este hook nao repete essa
 * verificacao, so propaga o erro da base.
 *
 * NUNCA SE APAGA UM LANCAMENTO -- SO SE ANULA
 * -----------------------------------------------
 * Por isso nao ha `eliminar` nenhum exposto aqui, so `anular`.
 */
import { useCallback, useEffect, useState } from "react";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getFriendlyErrorMessage } from "@/utils/friendlyError";
import { hrFrom, hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { chaveDoErroDeLancamento } from "@/lib/hr/regrasSalariais";
import { lerTodasAsPaginas } from "@/lib/hr/lerTodasAsPaginas";
import type { HrProcessamentoLancamento } from "@/types/hr";

const COLUNAS =
  "id, periodo_id, pessoa_id, organization_id, descricao, valor, tipo, quantidade, codigo_processamento_id, " +
  "anulado_em, anulado_por, anulado_motivo, created_at, created_by, updated_at, updated_by";

export interface NovoLancamentoProcessamento {
  pessoaId: string;
  descricao: string;
  valor: number;
  codigoProcessamentoId: string | null;
}

/**
 * Km ou ajudas de custo: o RH diz so a QUANTIDADE (km, ou dias); o valor e calculado pela base
 * (quantidade x valor da regra salarial em vigor) e NUNCA se envia daqui. Recusa quem nao tem o direito.
 */
export interface NovoLancamentoPorQuantidade {
  pessoaId: string;
  tipo: "km" | "ajudas";
  quantidade: number;
  /** Opcional: sem texto a base escreve "Quilometros: N km" / "Ajudas de custo: N dia(s)". */
  descricao?: string;
}

export function useProcessamentoLancamentos(periodoId: string | undefined) {
  const [lancamentos, setLancamentos] = useState<HrProcessamentoLancamento[]>([]);
  const [loading, setLoading] = useState(true);
  const [recusado, setRecusado] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!periodoId) {
      setLancamentos([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    // PAGINADA: o periodo e da organizacao inteira e o PostgREST corta nas 1000 linhas em silencio -- uma folha com
    // lancamentos cortados calculava mal. `id` desempata `created_at` para as paginas nao repetirem nem saltarem linhas.
    const { data, error } = await lerTodasAsPaginas<HrProcessamentoLancamento>((de, ate) =>
      hrFrom("hr_processamento_lancamentos")
        .select(COLUNAS)
        .eq("periodo_id", periodoId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(de, ate),
    );
    if (error) {
      if (isPermissionError(error)) {
        setRecusado(true);
        setLancamentos([]);
      } else {
        captureFlowError(error, "hr-processamento-lancamentos-load");
      }
    } else {
      setRecusado(false);
      setLancamentos((data ?? []) as HrProcessamentoLancamento[]);
    }
    setLoading(false);
  }, [periodoId]);

  useEffect(() => {
    void load();
  }, [load]);

  const executar = useCallback(
    async (
      accao: () => Promise<{ data?: unknown; error: unknown }>,
      /** Traduz um erro conhecido da base numa CHAVE de traducao (quem mostra o erro traduz). */
      chaveDoErro?: (erro: unknown) => string | null,
    ): Promise<string | null> => {
      setSaving(true);
      try {
        const { error } = await accao();
        if (error) throw error;
        await load();
        return null;
      } catch (e) {
        const chave = chaveDoErro?.(e);
        if (chave) return chave;
        if (!isPermissionError(e)) captureFlowError(e, "hr-processamento-lancamentos-write");
        return await getFriendlyErrorMessage(e);
      } finally {
        setSaving(false);
      }
    },
    [load],
  );

  const criar = useCallback(
    (novo: NovoLancamentoProcessamento) =>
      executar(() => {
        if (!periodoId) return Promise.resolve({ error: new Error("Sem periodo activo") });
        return hrRpc("rpc_hr_processamento_lancamento_criar", {
          p_periodo_id: periodoId,
          p_pessoa_id: novo.pessoaId,
          p_descricao: novo.descricao,
          p_valor: novo.valor,
          p_codigo_processamento_id: novo.codigoProcessamentoId,
        });
      }),
    [executar, periodoId],
  );

  /**
   * Lanca km ou ajudas de custo por quantidade (`p_tipo` e `p_quantidade`, sem `p_valor`). Um erro conhecido da base
   * (sem direito, sem regra, quantidade invalida) volta como CHAVE de traducao `rhFluxosC.lanc.erro.*`.
   */
  const criarPorQuantidade = useCallback(
    (novo: NovoLancamentoPorQuantidade) =>
      executar(() => {
        if (!periodoId) return Promise.resolve({ error: new Error("Sem periodo activo") });
        return hrRpc("rpc_hr_processamento_lancamento_criar", {
          p_periodo_id: periodoId,
          p_pessoa_id: novo.pessoaId,
          p_descricao: novo.descricao?.trim() ?? "",
          p_tipo: novo.tipo,
          p_quantidade: novo.quantidade,
        });
      }, chaveDoErroDeLancamento),
    [executar, periodoId],
  );

  const anular = useCallback(
    (lancamentoId: string, motivo: string) =>
      executar(() =>
        hrRpc("rpc_hr_processamento_lancamento_anular", {
          p_lancamento_id: lancamentoId,
          p_motivo: motivo,
        }),
      ),
    [executar],
  );

  return {
    lancamentos,
    loading,
    saving,
    recusado,
    recarregar: load,
    criar,
    criarPorQuantidade,
    anular,
  };
}

export type ProcessamentoLancamentos = ReturnType<typeof useProcessamentoLancamentos>;
