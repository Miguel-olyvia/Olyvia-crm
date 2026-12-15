/**
 * A comparação do total bruto de cada pessoa com o mês ANTERIOR (só se esse período estiver fechado). Aritmética de ecrã sobre o
 * que já existe: o mês anterior são os resultados gravados ao fechar (`resultadoDeLinhaGravada`), este mês é o cálculo de agora
 * (ou o gravado, se já fechou). Nada se grava: o limiar e a escolha dos subsídios vivem só no ecrã. Só realce, nunca bloqueia.
 */
import type { ResultadoProcessamentoPessoa } from "@/components/rh-exemplo/lib/processamentoTotais";

/** O que a comparação lê de um resultado (o de agora ou o gravado). */
export type ResultadoComparado = Pick<
  ResultadoProcessamentoPessoa,
  | "baseMes"
  | "totalCodigosAutomaticos"
  | "descontoFaltas"
  | "subsidioAlimentacao"
  | "subsidioFerias"
  | "subsidioNatal"
  | "totalRegras"
  | "lancamentosPontuais"
  | "totalBrutoEstimado"
>;

export const LIMIAR_OMISSAO = 10;
export const LIMIAR_MINIMO = 5;
export const LIMIAR_MAXIMO = 30;

/** O limiar escolhido no ecrã, sempre inteiro entre 5 e 30 (%). */
export function limiarValido(valor: number): number {
  if (!Number.isFinite(valor)) return LIMIAR_OMISSAO;
  return Math.min(LIMIAR_MAXIMO, Math.max(LIMIAR_MINIMO, Math.round(valor)));
}

/** O mês imediatamente anterior (o de janeiro é dezembro do ano antes). */
export function mesAnterior(ano: number, mes: number): { ano: number; mes: number } {
  return mes <= 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
}

const arredondar = (v: number): number => Math.round(v * 100) / 100;

/** Os subsídios de férias e de Natal do resultado (0 quando não se pagam). O de alimentação NUNCA conta aqui. */
const feriasENatal = (r: ResultadoComparado): number => (r.subsidioFerias ?? 0) + (r.subsidioNatal ?? 0);

/** O total bruto que se compara: sem os subsídios de férias e de Natal quando se escolhe ignorá-los (alimentação fica). */
export function brutoComparavel(r: ResultadoComparado, ignorarSubsidios: boolean): number | null {
  if (r.totalBrutoEstimado === null || r.totalBrutoEstimado === undefined) return null;
  return arredondar(r.totalBrutoEstimado - (ignorarSubsidios ? feriasENatal(r) : 0));
}

export type ColunaComparada = "base" | "codigos" | "faltas" | "subsidios" | "regras" | "pontuais";

/** As parcelas da tabela do mês (as mesmas colunas), para dizer «onde mudou». */
export function parcelas(r: ResultadoComparado, ignorarSubsidios: boolean): Record<ColunaComparada, number> {
  return {
    base: r.baseMes ?? 0,
    codigos: r.totalCodigosAutomaticos,
    faltas: -r.descontoFaltas,
    subsidios: r.subsidioAlimentacao + (ignorarSubsidios ? 0 : feriasENatal(r)),
    regras: r.totalRegras,
    pontuais: r.lancamentosPontuais,
  };
}

/** A coluna com a maior diferença (em valor absoluto); `null` se nenhuma mudou. */
export function ondeMudou(anterior: ResultadoComparado, atual: ResultadoComparado, ignorarSubsidios: boolean): ColunaComparada | null {
  const a = parcelas(anterior, ignorarSubsidios);
  const b = parcelas(atual, ignorarSubsidios);
  let melhor: ColunaComparada | null = null;
  let maior = 0.005;
  for (const coluna of Object.keys(a) as ColunaComparada[]) {
    const d = Math.abs(b[coluna] - a[coluna]);
    if (d > maior) {
      maior = d;
      melhor = coluna;
    }
  }
  return melhor;
}

export interface LinhaComparada {
  pessoaId: string;
  /** `null` = a pessoa não tem valor nesse mês (ou não estava lá: ver `presenca`). */
  anterior: number | null;
  atual: number | null;
  presenca: "ambos" | "so_atual" | "so_anterior";
  diferenca: number | null;
  /** Em %, sobre o total do mês anterior; `null` sem base de comparação. */
  variacaoPct: number | null;
  /** A variação chega ao limiar (só realce). */
  destaque: boolean;
  ondeMudou: ColunaComparada | null;
}

export interface ArgsComparacao {
  anterior: ReadonlyMap<string, ResultadoComparado>;
  atual: ReadonlyMap<string, ResultadoComparado>;
  ignorarSubsidios: boolean;
  /** %; passa por `limiarValido`. */
  limiar: number;
}

/** Uma linha por pessoa presente em qualquer dos meses; a exclusão dos subsídios aplica-se aos DOIS meses. */
export function compararMeses({ anterior, atual, ignorarSubsidios, limiar }: ArgsComparacao): LinhaComparada[] {
  const pct = limiarValido(limiar);
  const ids = new Set<string>([...anterior.keys(), ...atual.keys()]);
  const linhas: LinhaComparada[] = [];
  for (const pessoaId of ids) {
    const ra = anterior.get(pessoaId);
    const rb = atual.get(pessoaId);
    const a = ra ? brutoComparavel(ra, ignorarSubsidios) : null;
    const b = rb ? brutoComparavel(rb, ignorarSubsidios) : null;
    const diferenca = a !== null && b !== null ? arredondar(b - a) : null;
    const variacaoPct = diferenca !== null && a !== null && a !== 0 ? (diferenca / Math.abs(a)) * 100 : null;
    linhas.push({
      pessoaId,
      anterior: a,
      atual: b,
      presenca: ra && rb ? "ambos" : rb ? "so_atual" : "so_anterior",
      diferenca,
      variacaoPct,
      // Uma pequena folga para os arredondamentos: 10,0 % conta como 10 %.
      destaque: variacaoPct !== null && Math.abs(variacaoPct) >= pct - 1e-9,
      ondeMudou: ra && rb ? ondeMudou(ra, rb, ignorarSubsidios) : null,
    });
  }
  return linhas;
}

/** Primeiro as fora do normal, depois pela maior variação, depois pelo nome. */
export function ordenarComparacao(linhas: readonly LinhaComparada[], nomeDe: (id: string) => string): LinhaComparada[] {
  return [...linhas].sort((x, y) => {
    if (x.destaque !== y.destaque) return x.destaque ? -1 : 1;
    const vx = x.variacaoPct === null ? -1 : Math.abs(x.variacaoPct);
    const vy = y.variacaoPct === null ? -1 : Math.abs(y.variacaoPct);
    if (vx !== vy) return vy - vx;
    return nomeDe(x.pessoaId).localeCompare(nomeDe(y.pessoaId));
  });
}

/** Soma dos totais com valor (para «Total antes → depois»). */
export function totalComparavel(resultados: Iterable<ResultadoComparado>, ignorarSubsidios: boolean): number {
  let soma = 0;
  for (const r of resultados) soma += brutoComparavel(r, ignorarSubsidios) ?? 0;
  return arredondar(soma);
}

/** Alguém recebeu subsídio de férias ou de Natal nesse mês (nos valores gravados ou calculados). */
export function temSubsidiosFeriasNatal(resultados: Iterable<ResultadoComparado>): boolean {
  for (const r of resultados) if (feriasENatal(r) > 0) return true;
  return false;
}

/**
 * O mês paga os subsídios de férias ou de Natal segundo a configuração EXISTENTE: com período, a decisão da base
 * (`useSubsidiosAssinatura` → `pagaFerias` / `pagaNatal`); sem período, o mês da configuração (`useSubsidiosConfig`), se ligada.
 */
export function mesPagaSubsidios(
  mes: number,
  assinatura: { pagaFerias: boolean; pagaNatal: boolean } | null,
  config: { ativoDesde: string | null; feriasMes: number; natalMes: number } | null,
): boolean {
  if (assinatura) return assinatura.pagaFerias || assinatura.pagaNatal;
  if (config && config.ativoDesde) return mes === config.feriasMes || mes === config.natalMes;
  return false;
}

/**
 * A comparação abre com os subsídios de férias e de Natal IGNORADOS quando este mês os paga (configuração) ou quando o mês
 * anterior os pagou (o que ficou gravado): senão a variação seria só o subsídio. A pessoa pode voltar a incluí-los.
 */
export function abreSemSubsidios(mesAtualPaga: boolean, anterior: Iterable<ResultadoComparado>): boolean {
  return mesAtualPaga || temSubsidiosFeriasNatal(anterior);
}

export type EstadoDaComparacao = "recusado" | "a_carregar" | "sem_anterior" | "erro" | "antes_do_registo" | "sem_valores" | "ok";

/**
 * Se há comparação e porquê não. Só se compara com o mês anterior FECHADO; sem permissão não se mostram valores (nunca zeros);
 * fechado antes do registo dos resultados não tem valores gravados.
 */
export function estadoDaComparacao(args: {
  atualRecusado: boolean;
  atualSemValores: boolean;
  periodoAnterior: { loading: boolean; recusado: boolean; periodo: { estado: string } | null };
  leituraAnterior: { estado: "inactivo" | "a_carregar" | "ok" | "recusado" | "erro"; antesDoRegisto: boolean };
}): EstadoDaComparacao {
  const { atualRecusado, atualSemValores, periodoAnterior, leituraAnterior } = args;
  if (atualRecusado || periodoAnterior.recusado || leituraAnterior.estado === "recusado") return "recusado";
  if (periodoAnterior.loading) return "a_carregar";
  if (periodoAnterior.periodo?.estado !== "fechado") return "sem_anterior";
  if (leituraAnterior.estado === "erro") return "erro";
  if (leituraAnterior.estado !== "ok") return "a_carregar";
  if (leituraAnterior.antesDoRegisto) return "antes_do_registo";
  if (atualSemValores) return "sem_valores";
  return "ok";
}
