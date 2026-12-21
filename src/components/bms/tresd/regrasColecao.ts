/**
 * A coleção do edifício (fase D do plano 2.0): enfeites só de ver que se ganham com o edifício bem tratado. Prémios sem valor em
 * dinheiro (a especificação permite-os, secção 20.5). Nada do que já existia fica fechado: só as peças novas se ganham.
 *
 * As regras olham para as conquistas e para as estrelas da saúde (regrasSaude). Sem saúde (ainda a ler, sem ativos), só as
 * peças livres estão abertas.
 */
import type { IdTema } from "./regrasConstrucao";

export type TipoPeca = "padrao" | "telha" | "tema" | "moldura";
export type IdMoldura = "bmg" | "estrelas" | "dourada";

export interface ContextoColecao {
  /** As conquistas da saúde (id, nome, ganha, progresso 0 a 1). */
  conquistas: readonly { id: string; nome: string; ganha: boolean; progresso: number }[];
  /** As estrelas da saúde (1 a 5); 0 sem saúde. */
  estrelas: number;
  /** O dia de Lisboa (AAAA-MM-DD), para os temas da época. */
  hoje: string;
}

interface Regra {
  /** Uma conquista que abre a peça (pelo id de regrasSaude.IDS_CONQUISTAS). */
  conquista?: string;
  /** Ou um mínimo de estrelas. */
  estrelas?: number;
  /** Ou ter alguma conquista ganha. */
  algumaConquista?: boolean;
}

interface DefPeca {
  /** `tipo:id`, único na coleção. */
  chave: string;
  tipo: TipoPeca;
  id: string;
  nome: string;
  /** A cor da amostra (ou o desenho, na UI). */
  cor: string;
  regra: Regra | null;
  /** Só na época: [mês, dia] de início e de fim (o fim pode ser no ano seguinte). */
  epoca?: readonly [readonly [number, number], readonly [number, number]];
}

export const PECAS: readonly DefPeca[] = [
  { chave: "moldura:bmg", tipo: "moldura", id: "bmg", nome: "Moldura BMG", cor: "#0B1F3A", regra: null },
  { chave: "padrao:azulejo_pt", tipo: "padrao", id: "azulejo_pt", nome: "Azulejo português", cor: "#2F5DA8", regra: { conquista: "casa_arrumada" } },
  { chave: "padrao:marmore", tipo: "padrao", id: "marmore", nome: "Mármore", cor: "#ECE9E3", regra: { conquista: "primeira_semana_90" } },
  { chave: "telha:cobre", tipo: "telha", id: "cobre", nome: "Telhado de cobre", cor: "#D9894A", regra: { conquista: "sem_avarias_criticas" } },
  { chave: "moldura:estrelas", tipo: "moldura", id: "estrelas", nome: "Moldura das estrelas", cor: "#F5B301", regra: { estrelas: 4 } },
  { chave: "moldura:dourada", tipo: "moldura", id: "dourada", nome: "Moldura dourada", cor: "#C9A227", regra: { estrelas: 5 } },
  { chave: "tema:natal", tipo: "tema", id: "natal", nome: "Natal: luzes e árvore", cor: "#C0392B", regra: { algumaConquista: true }, epoca: [[12, 1], [1, 6]] },
];

export interface PecaColecao extends DefPeca {
  ganha: boolean;
  /** 0 a 1: quanto falta para a ganhar. */
  progresso: number;
  /** «Ganha-se com a conquista Casa arrumada». */
  comoGanhar: string;
  /** Um tema fora da sua época: ganho ou não, não se pode ligar agora. */
  foraDeEpoca: boolean;
}

/** O dia está dentro da época [início, fim] (pelo mês e o dia; atravessa o fim do ano). */
export function naEpoca(hoje: string, epoca: DefPeca["epoca"]): boolean {
  if (!epoca) return true;
  const [, m, d] = hoje.split("-").map(Number);
  const k = (m ?? 1) * 100 + (d ?? 1), ini = epoca[0][0] * 100 + epoca[0][1], fim = epoca[1][0] * 100 + epoca[1][1];
  return ini <= fim ? k >= ini && k <= fim : k >= ini || k <= fim;
}

/** O nome de cada conquista que abre peças (o mesmo de regrasSaude), para quando a saúde ainda não a traz. */
const NOME_CONQUISTA: Record<string, string> = {
  casa_arrumada: "Casa arrumada",
  primeira_semana_90: "Primeira semana a 90",
  sem_avarias_criticas: "30 dias sem avarias críticas",
};

function avaliar(r: Regra | null, ctx: ContextoColecao): { ganha: boolean; progresso: number; comoGanhar: string } {
  if (!r) return { ganha: true, progresso: 1, comoGanhar: "Livre" };
  if (r.conquista) {
    const q = ctx.conquistas.find((c) => c.id === r.conquista);
    const nome = q?.nome ?? NOME_CONQUISTA[r.conquista] ?? "uma conquista";
    return { ganha: !!q?.ganha, progresso: q?.ganha ? 1 : Math.max(0, Math.min(1, q?.progresso ?? 0)), comoGanhar: `Ganha-se com a conquista «${nome}»` };
  }
  if (r.estrelas) {
    const ok = ctx.estrelas >= r.estrelas;
    return { ganha: ok, progresso: ok ? 1 : Math.max(0, ctx.estrelas / r.estrelas), comoGanhar: `Ganha-se com ${r.estrelas} estrelas de saúde` };
  }
  const alguma = ctx.conquistas.some((c) => c.ganha);
  return { ganha: alguma, progresso: alguma ? 1 : Math.max(0, ...ctx.conquistas.map((c) => c.progresso), 0), comoGanhar: "Ganha-se com a primeira conquista" };
}

/** A coleção toda, com o que está ganho. */
export function colecao(ctx: ContextoColecao): { pecas: PecaColecao[]; ganhas: number; total: number } {
  const pecas = PECAS.map((p) => ({ ...p, ...avaliar(p.regra, ctx), foraDeEpoca: !naEpoca(ctx.hoje, p.epoca) }));
  return { pecas, ganhas: pecas.filter((p) => p.ganha).length, total: pecas.length };
}

/** As peças fechadas de um tipo, com a frase de como se ganham (para as amostras mostrarem o cadeado). */
export function fechadas(pecas: readonly PecaColecao[], tipo: "padrao" | "telha"): ReadonlyMap<string, string> {
  return new Map(pecas.filter((p) => p.tipo === tipo && !p.ganha).map((p) => [p.id, p.comoGanhar]));
}

/** O tema que se vê agora: o ligado na construção, se estiver na época (fora dela desliga-se sozinho, sem mexer no que se gravou). */
export function temaVisivel(tema: IdTema | null | undefined, hoje: string): IdTema | null {
  if (!tema) return null;
  const p = PECAS.find((x) => x.tipo === "tema" && x.id === tema);
  return p && naEpoca(hoje, p.epoca) ? tema : null;
}

/** As peças que acabaram de ser ganhas (para festejar): as ganhas agora que não estavam na lista guardada. */
export function pecasNovas(guardadas: readonly string[] | null, pecas: readonly PecaColecao[]): { novas: PecaColecao[]; guardar: string[] } {
  const ganhas = pecas.filter((p) => p.ganha && p.regra).map((p) => p.chave);
  // na primeira vez só se guarda: não se festeja o que já estava ganho antes de haver coleção
  if (!guardadas) return { novas: [], guardar: ganhas };
  const s = new Set(guardadas);
  return { novas: pecas.filter((p) => p.ganha && p.regra && !s.has(p.chave)), guardar: [...new Set([...guardadas, ...ganhas])] };
}

