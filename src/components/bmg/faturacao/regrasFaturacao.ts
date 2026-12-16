// BMG-Services (16/12): a regra dos extras por faturar, igual à do servidor. Em bmg_ler_ocorrencias (migração 20270160120000) o
// KPI conta, em `base` (o âmbito da sessão, sem filtro de estado nem de pesquisa):
//   count(*) FILTER (WHERE fora AND extra > 0)   — fora = o.fora_contrato, extra = o.orcamento_extra
// Os dois campos vêm em cada item (bmg_oc_json), por isso a lista reproduz-se no cliente lendo todas as ocorrências («todas»).
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";

export const ehExtraPorFaturar = (o: Pick<OcorrenciaResumo, "fora_contrato" | "orcamento_extra">): boolean =>
  o.fora_contrato === true && Number(o.orcamento_extra ?? 0) > 0;

/** Os extras por faturar, do mais recente para o mais antigo. */
export function extrasPorFaturar<T extends Pick<OcorrenciaResumo, "fora_contrato" | "orcamento_extra" | "criada_em">>(itens: readonly T[]): T[] {
  return itens.filter(ehExtraPorFaturar).sort((a, b) => (b.criada_em ?? "").localeCompare(a.criada_em ?? ""));
}
