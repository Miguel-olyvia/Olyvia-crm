// BMLar Beta (21/12/2026, fase E do plano 2.0): vários edifícios (especificação, secção 20.5 I e J).
// O cliente com mais de um edifício vê «a sua rua»: os seus edifícios lado a lado, cada um com o anel da saúde, e a comparação
// entre eles (o melhor, o que pede atenção e o que mais sobe a saúde). Nunca vê os de outros clientes: só entram os da lista dele.
// A liga da BMG ganha o resumo por faixa, o filtro por cliente e a sugestão de cada edifício (para agir).
// Sem React e sem base de dados. Testadas em regrasBairro.test.ts.
import { faixaSaude, type FaixaSaude } from "./regrasLiga";
import type { LinhaLiga, SaudeEdificio, Sugestao } from "./regrasSaude";

/** O maior número de andares que se desenha (um prédio de 30 pisos não cabe na rua: fica com 8 e o número escrito). */
export const MAX_ANDARES_DESENHO = 8;

/** Quantos andares tem cada edifício, pelos pisos dos seus ativos (sem pisos conhecidos: 1). */
export function andaresDosEdificios(ativos: readonly { edificio_id: string; piso: string | null }[]): Map<string, number> {
  const pisos = new Map<string, Set<string>>();
  for (const a of ativos) {
    const p = (a.piso ?? "").trim().toLowerCase();
    if (!p) continue;
    const s = pisos.get(a.edificio_id) ?? new Set<string>();
    s.add(p);
    pisos.set(a.edificio_id, s);
  }
  return new Map([...pisos].map(([id, s]) => [id, Math.max(1, s.size)]));
}

export interface CasaDaRua {
  id: string;
  nome: string;
  andares: number;
  /** null: ainda sem saúde (sem ativos, ou a conta não deu). */
  valor: number | null;
  estrelas: number;
  faixa: FaixaSaude | null;
  problemas: number;
  partes: SaudeEdificio["partes"] | null;
  sugestao: Sugestao | null;
  /** O melhor e o que pede mais atenção (só com 2 ou mais com saúde, e valores diferentes). */
  destaque: "melhor" | "atencao" | null;
}

/**
 * Os edifícios na rua: de oeste para este quando todos têm longitude (a rua lembra o mapa), senão pelo nome.
 * Só entram os edifícios dados (os do cliente).
 */
export function casasDaRua(
  edificios: readonly { id: string; nome: string; longitude?: number | null }[],
  saudes: ReadonlyMap<string, SaudeEdificio>,
  andares: ReadonlyMap<string, number>,
): CasaDaRua[] {
  const porMapa = edificios.length > 1 && edificios.every((e) => typeof e.longitude === "number" && Number.isFinite(e.longitude));
  const ordem = [...edificios].sort((a, b) => (porMapa ? a.longitude! - b.longitude! : 0) || a.nome.localeCompare(b.nome, "pt-PT"));
  const casas: CasaDaRua[] = ordem.map((e) => {
    const s = saudes.get(e.id) ?? null;
    const valor = s && s.contagens.ativos > 0 ? Math.round(s.valor) : null;
    return {
      id: e.id,
      nome: e.nome,
      andares: andares.get(e.id) ?? 1,
      valor,
      estrelas: valor == null ? 0 : s!.estrelas,
      faixa: valor == null ? null : faixaSaude(valor),
      problemas: s?.contagens.problemasAbertos ?? 0,
      partes: valor == null ? null : s!.partes,
      sugestao: valor == null ? null : s!.sugestoes.find((x) => x.pontos > 0) ?? null,
      destaque: null,
    };
  });
  const c = compararCasas(casas);
  if (c) for (const x of casas) x.destaque = x.id === c.melhor.id ? "melhor" : x.id === c.pior.id ? "atencao" : null;
  return casas;
}

export interface Comparacao {
  melhor: CasaDaRua;
  pior: CasaDaRua;
  /** A média dos que têm saúde (arredondada). */
  media: number;
  /** Quantos pontos o pior está abaixo do melhor. */
  diferenca: number;
  /** O texto de cima: «A Sede está 23 pontos abaixo do Armazém.» */
  texto: string;
}

/** O melhor e o pior dos edifícios com saúde. Com menos de 2, ou todos iguais, não há comparação. */
export function compararCasas(casas: readonly CasaDaRua[]): Comparacao | null {
  const com = casas.filter((c) => c.valor != null);
  if (com.length < 2) return null;
  // o pior: o mais baixo; em empate, o com mais problemas. O melhor: o mais alto; em empate, o com menos problemas.
  const pior = [...com].sort((a, b) => a.valor! - b.valor! || b.problemas - a.problemas)[0]!;
  const melhor = [...com].sort((a, b) => b.valor! - a.valor! || a.problemas - b.problemas)[0]!;
  if (melhor.valor === pior.valor) return null;
  const media = Math.round(com.reduce((t, c) => t + c.valor!, 0) / com.length);
  const diferenca = melhor.valor! - pior.valor!;
  return { melhor, pior, media, diferenca, texto: `${pior.nome} está ${diferenca} ${diferenca === 1 ? "ponto" : "pontos"} abaixo de ${melhor.nome}.` };
}

/** «3 edifícios, média 74». */
export function textoDaRua(casas: readonly CasaDaRua[]): string {
  const com = casas.filter((c) => c.valor != null);
  const n = `${casas.length} ${casas.length === 1 ? "edifício" : "edifícios"}`;
  return com.length ? `${n}, saúde média ${Math.round(com.reduce((t, c) => t + c.valor!, 0) / com.length)}` : n;
}

/* ================================================================== a liga da BMG ================================================================== */

/** Quantos edifícios em cada faixa (para o resumo por cima da liga, que também filtra). */
export function resumoDaLiga(linhas: readonly Pick<LinhaLiga, "valor">[]): Record<FaixaSaude, number> {
  const r: Record<FaixaSaude, number> = { fraca: 0, atencao: 0, boa: 0 };
  for (const l of linhas) r[faixaSaude(l.valor)] += 1;
  return r;
}

/** Os clientes da liga, sem repetir, pelo nome. */
export function clientesDaLiga(linhas: readonly Pick<LinhaLiga, "cliente">[]): string[] {
  return [...new Set(linhas.map((l) => l.cliente).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-PT"));
}

/** A liga filtrada por faixa e por cliente (null = todos). As posições ficam as da liga toda: o 1.º continua a ser o pior de todos. */
export function filtrarLiga<T extends Pick<LinhaLiga, "valor" | "cliente">>(linhas: readonly T[], faixa: FaixaSaude | null, cliente: string | null): T[] {
  return linhas.filter((l) => (!faixa || faixaSaude(l.valor) === faixa) && (!cliente || l.cliente === cliente));
}
