// O que o mapa da contabilidade e o cartão refeição precisam, tirado do cálculo do mês (o mesmo do «Cálculo do mês»): nenhuma
// conta nova. Puro, para se testar sem base.
import type { ResultadoProcessamentoPessoa } from "@/lib/hr/processamentoTotais";
import type { DiaDoMapa, PessoaDoMapa, ValorDoMes } from "@/lib/hr/mapaVariaveis";
import type { VinculoLido } from "@/lib/hr/vinculosDoMes";
import type { FaltaDoPeriodo } from "@/lib/hr/descontoFalta";

export interface TotaisUsados {
  faltasParaDesconto?: readonly FaltaDoPeriodo[];
  limiteFaltaPorDia?: Record<string, number>;
  minutosExtraNormal?: number;
  minutosExtraNormalSeguintes?: number;
  minutosFeriadoTrabalhado?: number;
  minutosDescansoTrabalhado?: number;
  minutosNoturnosPorFaixa?: readonly number[];
}

export interface EntradaDaPessoa {
  id: string;
  nome: string;
  resultado: Pick<ResultadoProcessamentoPessoa, "subsidioDetalhe">;
  totais: TotaisUsados;
  dias: readonly DiaDoMapa[];
  vinculos: readonly VinculoLido[];
  isencaoHorario: boolean;
  duodecimosPct: 0 | 50 | 100 | null;
  lancamentos: readonly { tipo?: string; descricao: string; valor: number; quantidade?: number | null; anulado_em?: string | null; codigo_processamento_id?: string | null }[];
  nomeDoCodigo: (id: string) => string | null;
  percentagens: PessoaDoMapa["percentagens"];
  mudouDeSalario: boolean;
  /** O que o registo de saída diz (motivo, iniciativa e aviso prévio), quando existe. */
  notaDaSaida?: string | null;
  /** O Ticket Infância do mês: o modelo não tem coluna, vai nas observações. */
  ticketInfancia?: number | null;
}

const dataPt = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Quem entrou e quem saiu dentro do período. Um contrato que começa no dia a seguir ao anterior é uma renovação, não uma entrada. */
export function entradasESaidas(vinculos: readonly VinculoLido[], de: string, ate: string): { entrada: string | null; saida: string | null } {
  const diaAntes = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const diaDepois = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const cobre = (iso: string) => vinculos.some((v) => v.dataInicio <= iso && (v.dataFim === null || v.dataFim >= iso));
  const entrada = vinculos.find((v) => v.dataInicio >= de && v.dataInicio <= ate && !cobre(diaAntes(v.dataInicio)));
  const saida = vinculos.find((v) => v.dataFim !== null && v.dataFim >= de && v.dataFim <= ate && !cobre(diaDepois(v.dataFim)));
  return { entrada: entrada?.dataInicio ?? null, saida: saida?.dataFim ?? null };
}

/** Passa recibos verdes no fim do período: não entra no mapa da contabilidade. */
export function passaRecibosVerdes(vinculos: readonly VinculoLido[], de: string, ate: string): boolean {
  const noPeriodo = vinculos
    .filter((v) => v.dataInicio <= ate && (v.dataFim === null || v.dataFim >= de))
    .sort((a, b) => a.dataInicio.localeCompare(b.dataInicio));
  return noPeriodo[noPeriodo.length - 1]?.tipoContrato === "prestacao_servicos";
}

/** Esteve ao serviço em algum dia do período. Quem não tem contrato nenhum registado fica, para não desaparecer em silêncio. */
export function comContratoNoPeriodo(vinculos: readonly VinculoLido[], de: string, ate: string): boolean {
  if (vinculos.length === 0) return true;
  return vinculos.some((v) => v.dataInicio <= ate && (v.dataFim === null || v.dataFim >= de));
}

const TIPOS: readonly ValorDoMes["tipo"][] = ["manual", "km", "ajudas"];

export function pessoaDoMapa(e: EntradaDaPessoa, periodo: { de: string; ate: string }): PessoaDoMapa {
  const { entrada, saida } = entradasESaidas(e.vinculos, periodo.de, periodo.ate);
  const detalhe = e.resultado.subsidioDetalhe;
  const extra = e.totais.minutosExtraNormal ?? 0;
  const seguintes = Math.min(e.totais.minutosExtraNormalSeguintes ?? 0, extra);
  return {
    id: e.id,
    nome: e.nome,
    dias: e.dias,
    faltas: e.totais.faltasParaDesconto ?? [],
    limiteFaltaPorDia: e.totais.limiteFaltaPorDia,
    diasDeRefeicao: detalhe?.diasPeloDia.length ?? 0,
    diasDeRefeicaoAHora: detalhe && detalhe.totalPelaHora > 0 ? detalhe.diasPelaHora.length : 0,
    valorDeRefeicaoAHora: detalhe?.totalPelaHora ?? 0,
    isencaoHorario: e.isencaoHorario,
    duodecimosPct: e.duodecimosPct,
    minutosExtra50: extra - seguintes,
    minutosExtra75: seguintes,
    minutosExtra100: (e.totais.minutosFeriadoTrabalhado ?? 0) + (e.totais.minutosDescansoTrabalhado ?? 0),
    percentagens: e.percentagens,
    minutosNoturnos: (e.totais.minutosNoturnosPorFaixa ?? []).reduce((soma, m) => soma + m, 0),
    valores: e.lancamentos
      .filter((l) => !l.anulado_em && (TIPOS as readonly string[]).includes(l.tipo ?? "manual"))
      .map((l) => ({
        tipo: (l.tipo ?? "manual") as ValorDoMes["tipo"],
        descricao: l.descricao,
        valor: Number(l.valor),
        quantidade: l.quantidade === null || l.quantidade === undefined ? null : Number(l.quantidade),
        coluna: null,
        nomeDoCodigo: l.codigo_processamento_id ? e.nomeDoCodigo(l.codigo_processamento_id) : null,
      })),
    notas: [
      ...(entrada ? [`Entrou a ${dataPt(entrada)}`] : []),
      ...(saida ? [e.notaDaSaida ? `Saiu a ${dataPt(saida)} (${e.notaDaSaida})` : `Saiu a ${dataPt(saida)}`] : []),
      ...(e.mudouDeSalario ? ["O salário mudou a meio do mês"] : []),
      ...(e.ticketInfancia ? [`Ticket Infância: ${e.ticketInfancia.toLocaleString("pt-PT", { minimumFractionDigits: 2, useGrouping: false })} €`] : []),
    ],
  };
}
