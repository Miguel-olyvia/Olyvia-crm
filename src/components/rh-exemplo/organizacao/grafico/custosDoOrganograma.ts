/**
 * O custo por equipa do organograma, em contas puras sobre as linhas do motor dos Custos (`useCustoDaOrganizacao`): o custo
 * de um CENTRO é o total das linhas desse centro, o mesmo número do ecrã «Custos» com o filtro Local = esse centro
 * (`filtrarLinhas` + `totaisDaOrganizacao`), e o total da organização é o do cabeçalho dos Custos. Nada se calcula de novo.
 *
 * Sem valor nunca é zero: um centro sem linhas, ou só com pessoas sem valor, fica de fora do mapa (não se mostra nada).
 * Não há custo por filial, grupo nem por chefia (não existe esse agregado).
 */
import { SEM_FILTRO, filtrarLinhas, totaisDaOrganizacao, type LinhaCusto } from "@/components/rh-exemplo/lib/custoOrganizacao";

export interface CustosDoOrganograma {
  /** Custo do mês por centro (só os centros com pelo menos uma pessoa com valor). */
  porCentro: Map<string, number>;
  /** O total da organização (o dos Custos); `null` se ninguém tem valor. */
  total: number | null;
}

const temValor = (linhas: readonly LinhaCusto[]): boolean => linhas.some((l) => l.total !== null);

export function custosDoOrganograma(linhas: readonly LinhaCusto[], centroIds: readonly string[]): CustosDoOrganograma {
  const porCentro = new Map<string, number>();
  for (const id of centroIds) {
    const doCentro = filtrarLinhas(linhas, { texto: "", contrato: SEM_FILTRO, local: `l:${id}` });
    if (temValor(doCentro)) porCentro.set(id, totaisDaOrganizacao(doCentro).total);
  }
  return { porCentro, total: temValor(linhas) ? totaisDaOrganizacao(linhas).total : null };
}
