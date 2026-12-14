/**
 * A comissão comercial de uma pessoa num mês, no custo do RH (módulo «Custos» e aba Custo da ficha), sem React.
 *
 * Os dados vêm de `cg_comissoes_rh` (Controlo de Gestão): por pessoa, o valor CALCULADO pela regra (linhas por negócio) e o
 * CONFIRMADO (a soma dos lançamentos manuais do processamento com o código da regra). Regra: NUNCA as duas.
 *  - Há confirmada → conta a confirmada; a calculada só aparece como informação («diferença a acertar») se for diferente.
 *  - Sem confirmada → conta a calculada; num mês FECHADO sem confirmada a calculada não entra no total («não confirmada no fecho»).
 *
 * O confirmado sai, quando se dão, dos MESMOS lançamentos do período que o custo lê (`lancamentos`): os lançamentos com o código
 * da comissão saem dos avulsos (`avulsosDaPessoa`) e entram aqui, por isso cada um conta uma vez e uma só, sem esperar por
 * outra leitura da RPC. Sem lista de lançamentos usa-se o confirmado que a RPC devolveu.
 */
import { arredondar } from "@/components/rh-exemplo/lib/custo";
import type { HrProcessamentoLancamento } from "@/components/rh-exemplo/tipos";

/** Uma linha de comissão de um negócio no mês. Os campos de margem só vêm com a permissão de ver custos. */
export interface LinhaComissaoRh {
  negocio_id: string;
  numero: number | null;
  /** `fecho`, `pagamento`, `fim_obra`, `estorno`, ou `null` com `pendente`. */
  evento: string | null;
  base_valor?: number | null;
  margem_eur?: number | null;
  margem_pct?: number | null;
  escalao?: { i: number; de: number; ate: number | null; taxa: number } | null;
  comissao_total: number | null;
  fracao_antes?: number | null;
  fracao_ate?: number | null;
  valor: number;
  /** `sem_regra`, `sem_data_fecho` ou `sem_margem_real`: a linha não tem valor até se resolver. */
  pendente?: string | null;
}

export interface ConfirmadaRh {
  valor: number;
  lancamento_ids: string[] | null;
  detalhe: Array<{ id: string; valor: number; descricao: string; criado_em: string }> | null;
}

export interface PessoaComissaoRh {
  pessoa_id: string;
  calculada: number;
  confirmada: ConfirmadaRh | null;
  estado: string;
  linhas: LinhaComissaoRh[];
}

/** A resposta de `cg_comissoes_rh`. */
export interface DadosComissoesRh {
  mes: string;
  codigo: { id: string; codigo: string; nome: string; activo: boolean } | null;
  periodo: { id: string; estado: string } | null;
  pessoas: PessoaComissaoRh[];
}

export type EstadoComissaoCusto = "calculada" | "confirmada" | "naoConfirmadaNoFecho";

export interface ComissaoDaPessoa {
  /** O valor que se mostra na linha «Comissão» (a confirmada, se existir; senão a calculada). */
  valor: number;
  estado: EstadoComissaoCusto;
  /** Só `naoConfirmadaNoFecho` fica fora do total. */
  entraNoTotal: boolean;
  calculada: number;
  /** A soma confirmada; `null` = nada lançado. */
  confirmada: number | null;
  /** Confirmada − calculada, quando há confirmada e as duas diferem («diferença a acertar»); senão `null`. */
  diferenca: number | null;
  linhas: LinhaComissaoRh[];
  lancamentoIds: string[];
}

/** O lançamento é da comissão: manual, não anulado ou anulado (sai sempre dos avulsos), com o código da regra. */
export function eLancamentoDeComissao(l: Pick<HrProcessamentoLancamento, "tipo" | "codigo_processamento_id">, codigoId: string | null | undefined): boolean {
  if (!codigoId) return false;
  return (l.tipo ?? "manual") === "manual" && l.codigo_processamento_id === codigoId;
}

const cent = (v: number): number => Math.round((v + Number.EPSILON) * 100);

/** O confirmado lido dos lançamentos do período: só os ativos com o código; `null` se nenhum. */
function confirmadaDosLancamentos(lista: readonly HrProcessamentoLancamento[], codigoId: string): { valor: number; ids: string[] } | null {
  const ativos = lista.filter((l) => l.anulado_em === null && eLancamentoDeComissao(l, codigoId));
  if (ativos.length === 0) return null;
  return { valor: arredondar(ativos.reduce((s, l) => s + Number(l.valor), 0)), ids: ativos.map((l) => l.id) };
}

/**
 * A comissão da pessoa no mês, ou `null` se não há nada a mostrar (sem dados, sem calculada, sem confirmada e sem linhas).
 * `lancamentos` = os lançamentos do período da pessoa (os mesmos que dão os avulsos); ausente = usa o confirmado da RPC.
 */
export function comissaoDaPessoa(
  dados: DadosComissoesRh | null | undefined,
  pessoaId: string,
  mesFechado: boolean,
  lancamentos?: readonly HrProcessamentoLancamento[],
): ComissaoDaPessoa | null {
  if (!dados) return null;
  const p = dados.pessoas.find((x) => x.pessoa_id === pessoaId);
  const codigoId = dados.codigo?.id ?? null;
  const daLista = lancamentos && codigoId ? confirmadaDosLancamentos(lancamentos, codigoId) : undefined;
  const confirmadaRpc = p?.confirmada ? { valor: Number(p.confirmada.valor), ids: p.confirmada.lancamento_ids ?? [] } : null;
  const conf = daLista === undefined ? confirmadaRpc : daLista;
  const calculada = arredondar(Number(p?.calculada ?? 0));
  const linhas = p?.linhas ?? [];
  if (conf === null && calculada === 0 && linhas.length === 0) return null;

  if (conf !== null) {
    return {
      valor: conf.valor,
      estado: "confirmada",
      entraNoTotal: true,
      calculada,
      confirmada: conf.valor,
      diferenca: cent(conf.valor) === cent(calculada) ? null : arredondar(conf.valor - calculada),
      linhas,
      lancamentoIds: conf.ids,
    };
  }
  return {
    valor: calculada,
    estado: mesFechado ? "naoConfirmadaNoFecho" : "calculada",
    entraNoTotal: !mesFechado,
    calculada,
    confirmada: null,
    diferenca: null,
    linhas,
    lancamentoIds: [],
  };
}

/** O que segue para as contas: só a comissão que entra no total e tem valor. */
export function comissaoParaContas(c: ComissaoDaPessoa | null | undefined): { valor: number; estado: "calculada" | "confirmada" } | null {
  if (!c || !c.entraNoTotal || c.valor === 0) return null;
  return { valor: c.valor, estado: c.estado === "confirmada" ? "confirmada" : "calculada" };
}
