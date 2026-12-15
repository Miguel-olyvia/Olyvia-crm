/**
 * Os blocos do mapa de férias anual: os dias marcados de uma pessoa juntam-se num só bloco por pedido, em vez de um
 * quadrado por dia (365 colunas × pessoas era demasiado DOM e demasiado pequeno para clicar).
 *
 * A REGRA
 * -------
 * Juntam-se os dias do MESMO pedido e do MESMO estado (aprovado / por decidir) que estão seguidos no calendário. Os
 * dias não úteis (fins de semana, feriados) entre dois dias do pedido não partem o bloco: as férias de segunda a sexta
 * e da segunda seguinte são um só bloco, com o fim de semana lá dentro. Um dia útil em falta parte-o (o pedido tem um
 * buraco de verdade). Os blocos só começam e acabam em dias marcados; a contagem de dias úteis soma a `fraccao_dia`.
 *
 * Só funções puras sobre os dias que a página já leu: nada se calcula na base.
 */
import type { AusenciaDia } from "@/components/rh-exemplo/tiposAusencias";

export type EstadoDoBloco = "aprovado" | "pendente";

export interface BlocoDoMapa {
  /** Chave estável no mapa: pessoa, pedido, estado e início. */
  chave: string;
  pessoaId: string;
  pedidoId: string;
  tipoId: string;
  estado: EstadoDoBloco;
  /** Primeiro e último dia marcados (`YYYY-MM-DD`). */
  inicio: string;
  fim: string;
  /** Os dias marcados do bloco (por ordem). */
  datas: string[];
  /** Dias úteis do bloco (soma das frações). */
  diasUteis: number;
}

const UM_DIA = 86_400_000;
const msDe = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const isoDe = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** O dia do ano (0 = 1 de janeiro) de uma data `YYYY-MM-DD`. */
export function diaDoAno(iso: string): number {
  return Math.round((msDe(iso) - Date.UTC(Number(iso.slice(0, 4)), 0, 1)) / UM_DIA);
}

/** Entre `a` e `b` (exclusive) só há dias não úteis? */
function soNaoUteisEntre(a: string, b: string, naoUtil: (data: string) => boolean): boolean {
  for (let ms = msDe(a) + UM_DIA; ms < msDe(b); ms += UM_DIA) {
    if (!naoUtil(isoDe(ms))) return false;
  }
  return true;
}

/**
 * Junta os dias marcados de UMA pessoa em blocos. Espera um dia por data (o aprovado ganha ao por decidir, como no
 * mapa do mês); ignora os dias não úteis e os estados que não se veem (recusado, cancelado).
 */
export function juntarEmBlocos(
  dias: readonly Pick<AusenciaDia, "pessoa_id" | "pedido_id" | "tipo_id" | "data" | "estado" | "fraccao_dia">[],
  naoUtil: (data: string) => boolean,
): BlocoDoMapa[] {
  const porPedido = new Map<string, typeof dias[number][]>();
  for (const d of dias) {
    if (d.estado !== "aprovado" && d.estado !== "pendente") continue;
    // Os dias não úteis não contam nem pintam: só ficam dentro do bloco quando estão entre dois dias úteis dele.
    if (naoUtil(d.data)) continue;
    const chave = `${d.pedido_id}|${d.estado}`;
    const lista = porPedido.get(chave);
    if (lista) lista.push(d);
    else porPedido.set(chave, [d]);
  }
  const blocos: BlocoDoMapa[] = [];
  for (const lista of porPedido.values()) {
    const ordenados = [...lista].sort((a, b) => a.data.localeCompare(b.data));
    let actual: BlocoDoMapa | null = null;
    for (const d of ordenados) {
      if (actual && (d.data === actual.fim || soNaoUteisEntre(actual.fim, d.data, naoUtil))) {
        if (d.data !== actual.fim) {
          actual.fim = d.data;
          actual.datas.push(d.data);
        }
        actual.diasUteis += d.fraccao_dia ?? 1;
        continue;
      }
      actual = {
        chave: `${d.pessoa_id}|${d.pedido_id}|${d.estado}|${d.data}`,
        pessoaId: d.pessoa_id,
        pedidoId: d.pedido_id,
        tipoId: d.tipo_id,
        estado: d.estado as EstadoDoBloco,
        inicio: d.data,
        fim: d.data,
        datas: [d.data],
        diasUteis: d.fraccao_dia ?? 1,
      };
      blocos.push(actual);
    }
  }
  return blocos.sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fim.localeCompare(b.fim));
}

/** Sequências de dias seguidos com o mesmo valor (ex.: a linha «Fora no dia»), para desenhar poucos elementos. */
export interface Troco<V> {
  inicio: string;
  fim: string;
  valor: V;
}

export function juntarIguais<V>(
  datas: readonly string[],
  valorDe: (data: string) => V | undefined,
  igual: (a: V, b: V) => boolean,
): Troco<V>[] {
  const trocos: Troco<V>[] = [];
  let actual: Troco<V> | null = null;
  for (const data of datas) {
    const valor = valorDe(data);
    if (valor === undefined) {
      actual = null;
      continue;
    }
    if (actual && igual(actual.valor, valor)) {
      actual.fim = data;
      continue;
    }
    actual = { inicio: data, fim: data, valor };
    trocos.push(actual);
  }
  return trocos;
}

/** Navegação entre blocos: o bloco de uma linha vizinha mais perto (pelo centro) de um bloco. */
export function maisPerto(blocos: readonly BlocoDoMapa[], de: BlocoDoMapa): BlocoDoMapa | undefined {
  const centro = (b: BlocoDoMapa) => (diaDoAno(b.inicio) + diaDoAno(b.fim)) / 2;
  const alvo = centro(de);
  let melhor: BlocoDoMapa | undefined;
  let distancia = Infinity;
  for (const b of blocos) {
    const d = Math.abs(centro(b) - alvo);
    if (d < distancia) {
      melhor = b;
      distancia = d;
    }
  }
  return melhor;
}
