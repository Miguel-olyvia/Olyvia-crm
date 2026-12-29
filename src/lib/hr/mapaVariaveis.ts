/**
 * O «Mapa para processamento salarial» da contabilidade (separador «Variáveis do Mês»): uma linha por pessoa, com as 16 colunas
 * do modelo, pela ordem do modelo. Funções puras: recebem o que o cálculo do mês já leu e nunca voltam a fazer contas de valor.
 *
 * Regras do manual do RH: horas em decimal; o que não cabe numa coluna vai para as Observações (baixas, acidentes, saídas com
 * motivo e iniciativa, entradas e mudanças a meio do mês). Os recibos verdes não entram: não têm refeição, extra nem noturnas.
 */
import { TOLERANCIA_ATRASO_MINUTOS, type FaltaDoPeriodo } from "@/lib/hr/descontoFalta";

export const NOME_DO_SEPARADOR = "Variáveis do Mês";

export const COLUNAS_DO_MAPA = [
  "Nome do Colaborador",
  "Dias Subsídio Alimentação",
  "Faltas Justificadas (Horas)",
  "Faltas Injustificadas (Horas)",
  "Isenção de Horário (Sim/Não)",
  "Duodécimos (Sim/Não)",
  "Prémios/Bónus (€)",
  "Comissões (€)",
  "Gratificações de Balanço (€)",
  "Horas Extra a 50%",
  "Horas Extra a 75%",
  "Horas Extra a 100%",
  "Ajudas de Custo (N.º Dias)",
  "Ajudas de Custo (€)",
  "Quilómetros (N.º Km)",
  "Observações",
] as const;

/** A coluna do mapa a que pertence um valor acrescentado à mão. */
export type ColunaDoValor = "premios" | "comissoes" | "gratificacoes";

export interface ValorDoMes {
  tipo: "manual" | "km" | "ajudas";
  descricao: string;
  valor: number;
  quantidade: number | null;
  /** A coluna definida no código de processamento; `null` = por adivinhar pela descrição e pelo nome do código. */
  coluna: ColunaDoValor | null;
  nomeDoCodigo?: string | null;
}

export interface DiaDoMapa {
  iso: string;
  categoriaAusencia: string | null;
  ausenciaRemunerada?: boolean;
  planeadoMinutos: number;
  realizadoMinutos: number;
}

export interface PessoaDoMapa {
  id: string;
  nome: string;
  dias: readonly DiaDoMapa[];
  faltas: readonly FaltaDoPeriodo[];
  limiteFaltaPorDia?: Readonly<Record<string, number>>;
  diasDeRefeicao: number;
  /** Dias abaixo do mínimo de horas, pagos à hora. */
  diasDeRefeicaoAHora: number;
  valorDeRefeicaoAHora: number;
  isencaoHorario: boolean;
  duodecimosPct: 0 | 50 | 100 | null;
  minutosExtra50: number;
  minutosExtra75: number;
  minutosExtra100: number;
  /** As percentagens da regra em vigor; se não forem 50, 75 e 100, diz-se nas observações. */
  percentagens?: { base: number | null; seguintes: number | null; feriado: number | null };
  valores: readonly ValorDoMes[];
  /** Minutos de trabalho noturno: o modelo não tem coluna, vão nas observações. */
  minutosNoturnos: number;
  /** Entrada, saída, mudança de salário, acidentes: textos já prontos. */
  notas?: readonly string[];
}

export interface LinhaDoMapa {
  pessoaId: string;
  valores: readonly (string | number)[];
}

const horas = (minutos: number): number => Math.round((minutos / 60) * 100) / 100;
const centimos = (valor: number): number => Math.round((valor + Number.EPSILON) * 100) / 100;
const dataPt = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const numeroPt = (n: number): string => n.toLocaleString("pt-PT", { maximumFractionDigits: 2, useGrouping: false });
const simplificar = (texto: string): string => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** A coluna de um valor: a do código; sem ela, pelas palavras da descrição e do código. `null` = vai para as observações. */
export function colunaDoValor(valor: ValorDoMes): ColunaDoValor | null {
  if (valor.coluna) return valor.coluna;
  const texto = simplificar(`${valor.nomeDoCodigo ?? ""} ${valor.descricao}`);
  if (/\bcomiss/.test(texto)) return "comissoes";
  if (/\bgratifica/.test(texto) || /\bbalanco\b/.test(texto)) return "gratificacoes";
  if (/\bpremio/.test(texto) || /\bbonus\b/.test(texto) || /\bbonificac/.test(texto)) return "premios";
  return null;
}

export interface FaltasEmMinutos {
  justificadas: number;
  injustificadas: number;
  /** Das justificadas, as que a empresa paga (não descontam). */
  justificadasPagas: number;
  /** Ainda à espera do documento: contam como injustificadas até o RH decidir. */
  porDecidir: number;
}

/** As faltas do período por tipo, sem ultrapassar as horas do dia. As baixas e licenças não entram: vão nas observações. */
export function faltasDoMapa(pessoa: Pick<PessoaDoMapa, "faltas" | "limiteFaltaPorDia" | "dias">): FaltasEmMinutos {
  const total: FaltasEmMinutos = { justificadas: 0, injustificadas: 0, justificadasPagas: 0, porDecidir: 0 };
  const categoria = new Map(pessoa.dias.map((d) => [d.iso, d.categoriaAusencia]));
  const gasto = new Map<string, number>();
  for (const falta of pessoa.faltas) {
    if (falta.estado !== "activa") continue;
    const doDia = categoria.get(falta.data);
    let justificada = falta.justificacao_estado === "justificada";
    if (falta.ausenciaNaoPaga) {
      // Uma ausência aprovada sem pagamento: só é falta quando o tipo é de falta. Uma baixa ou licença diz-se por extenso.
      if (doDia === "falta_injustificada") justificada = false;
      else if (doDia === "falta_justificada" || doDia === "sem_retribuicao") justificada = true;
      else continue;
    } else if (falta.motivo_codigo === "atraso" && falta.minutos <= TOLERANCIA_ATRASO_MINUTOS) {
      continue;
    }
    const paga = justificada && falta.remunerada;
    const limite = pessoa.limiteFaltaPorDia?.[falta.data];
    const jaGasto = gasto.get(falta.data) ?? 0;
    const minutos = limite === undefined || paga ? falta.minutos : Math.min(falta.minutos, Math.max(limite - jaGasto, 0));
    if (minutos <= 0) continue;
    if (!paga) gasto.set(falta.data, jaGasto + minutos);
    if (justificada) {
      total.justificadas += minutos;
      if (paga) total.justificadasPagas += minutos;
    } else {
      total.injustificadas += minutos;
      if (falta.justificacao_estado === "pendente_documento") total.porDecidir += minutos;
    }
  }
  // Faltas justificadas e pagas pedidas como ausência (casamento, falecimento…): contam as horas planeadas do dia.
  for (const dia of pessoa.dias) {
    if (dia.categoriaAusencia !== "falta_justificada" || dia.ausenciaRemunerada === false) continue;
    const minutos = Math.max(dia.planeadoMinutos - dia.realizadoMinutos, 0);
    total.justificadas += minutos;
    total.justificadasPagas += minutos;
  }
  return total;
}

const NOME_DA_AUSENCIA: Record<string, string> = {
  ferias: "Férias",
  doenca: "Baixa médica",
  parentalidade: "Licença parental",
  sem_retribuicao: "Licença sem vencimento",
  compensacao: "Folga de compensação",
};

/** As ausências do período, juntando dias seguidos: «Baixa médica de 03/12/2026 a 10/12/2026». */
export function ausenciasPorExtenso(dias: readonly DiaDoMapa[]): string[] {
  const textos: string[] = [];
  let atual: { nome: string; de: string; ate: string } | null = null;
  const fechar = () => {
    if (!atual) return;
    textos.push(atual.de === atual.ate ? `${atual.nome} em ${dataPt(atual.de)}` : `${atual.nome} de ${dataPt(atual.de)} a ${dataPt(atual.ate)}`);
    atual = null;
  };
  for (const dia of [...dias].sort((a, b) => a.iso.localeCompare(b.iso))) {
    const nome = dia.categoriaAusencia ? NOME_DA_AUSENCIA[dia.categoriaAusencia] : undefined;
    if (nome) {
      if (atual && atual.nome === nome) atual.ate = dia.iso;
      else {
        fechar();
        atual = { nome, de: dia.iso, ate: dia.iso };
      }
    } else if (atual && (dia.planeadoMinutos > 0 || dia.realizadoMinutos > 0 || dia.categoriaAusencia)) {
      // Um fim de semana no meio de uma baixa não a parte; um dia de trabalho sim.
      fechar();
    }
  }
  fechar();
  return textos;
}

function notaDasPercentagens(pessoa: PessoaDoMapa): string | null {
  const p = pessoa.percentagens;
  if (!p) return null;
  const partes: string[] = [];
  if (pessoa.minutosExtra50 > 0 && p.base !== null && p.base !== 50) partes.push(`primeira hora a ${numeroPt(p.base)} %`);
  if (pessoa.minutosExtra75 > 0 && p.seguintes !== null && p.seguintes !== 75) partes.push(`horas seguintes a ${numeroPt(p.seguintes)} %`);
  if (pessoa.minutosExtra100 > 0 && p.feriado !== null && p.feriado !== 100) partes.push(`feriado e descanso a ${numeroPt(p.feriado)} %`);
  return partes.length > 0 ? `Horas extra: ${partes.join(", ")}` : null;
}

export function linhaDoMapa(pessoa: PessoaDoMapa): LinhaDoMapa {
  const faltas = faltasDoMapa(pessoa);
  const somas: Record<ColunaDoValor, number> = { premios: 0, comissoes: 0, gratificacoes: 0 };
  const outros: string[] = [];
  let ajudasDias = 0;
  let ajudasValor = 0;
  let km = 0;
  for (const v of pessoa.valores) {
    if (v.tipo === "km") km += v.quantidade ?? 0;
    else if (v.tipo === "ajudas") {
      ajudasDias += v.quantidade ?? 0;
      ajudasValor += v.valor;
    } else {
      const coluna = colunaDoValor(v);
      if (coluna) somas[coluna] += v.valor;
      else outros.push(`${v.descricao.trim()}: ${numeroPt(centimos(v.valor))} €`);
    }
  }
  const observacoes = [
    ...(pessoa.notas ?? []),
    ...ausenciasPorExtenso(pessoa.dias),
    ...(faltas.justificadasPagas > 0 ? [`${numeroPt(horas(faltas.justificadasPagas))} h de falta justificada são pagas`] : []),
    ...(faltas.porDecidir > 0 ? [`${numeroPt(horas(faltas.porDecidir))} h de falta à espera de justificação`] : []),
    ...(pessoa.duodecimosPct === 50 ? ["Duodécimos a 50 %"] : []),
    ...(pessoa.diasDeRefeicaoAHora > 0
      ? [`${pessoa.diasDeRefeicaoAHora} ${pessoa.diasDeRefeicaoAHora === 1 ? "dia" : "dias"} de refeição à hora: ${numeroPt(centimos(pessoa.valorDeRefeicaoAHora))} €`]
      : []),
    ...(pessoa.minutosNoturnos > 0 ? [`Trabalho noturno: ${numeroPt(horas(pessoa.minutosNoturnos))} h`] : []),
    ...[notaDasPercentagens(pessoa)].filter((n): n is string => n !== null),
    ...outros,
  ];
  return {
    pessoaId: pessoa.id,
    valores: [
      pessoa.nome,
      pessoa.diasDeRefeicao,
      horas(faltas.justificadas),
      horas(faltas.injustificadas),
      pessoa.isencaoHorario ? "Sim" : "Não",
      (pessoa.duodecimosPct ?? 0) > 0 ? "Sim" : "Não",
      centimos(somas.premios),
      centimos(somas.comissoes),
      centimos(somas.gratificacoes),
      horas(pessoa.minutosExtra50),
      horas(pessoa.minutosExtra75),
      horas(pessoa.minutosExtra100),
      ajudasDias,
      centimos(ajudasValor),
      km,
      observacoes.join("; "),
    ],
  };
}

/** O dia 5 do mês seguinte ao da folha: a data limite para a contabilidade receber o mapa. */
export function prazoDoMapa(ano: number, mes: number, dia = 5): string {
  const seguinte = mes === 12 ? { ano: ano + 1, mes: 1 } : { ano, mes: mes + 1 };
  return `${seguinte.ano}-${String(seguinte.mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/* ---- Cartão refeição ---- */

export interface LinhaDoCartao {
  pessoaId: string;
  nome: string;
  dias: number;
  valor: number;
}

/** Quem recebe a refeição em cartão, com os dias e o valor do mês. Quem não tem nada a receber não entra. */
export function linhasDoCartao(
  pessoas: readonly { id: string; nome: string; emCartao: boolean; dias: number; valor: number }[],
): LinhaDoCartao[] {
  return pessoas
    .filter((p) => p.emCartao && p.valor > 0)
    .map((p) => ({ pessoaId: p.id, nome: p.nome, dias: p.dias, valor: centimos(p.valor) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
}
