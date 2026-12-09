// 9/12/2026 (Rúben: «já começamos a ter muitas deals… uma lista muito grande corrida e não se percebe nada do que está a acontecer e
// os status»). As contas do funil por cima da Lista de Negócios, sem React: quantos negócios em cada fase, o valor e os parados; o que
// precisa de alguém (parados há 7 dias ou mais, prontos para marcar a visita, sem valor); e a cor da idade do último acontecimento.
import { FASES } from "./motor";
import { contactoConcluido } from "./permissoes";
import type { LinhaH } from "./historicoNegocios";

export interface DegrauFunil { fase: number; nome: string; n: number; valor: number; parados: number }

/** Uma entrada por fase (FASES), pela ordem do negócio. */
export function funilDe(ls: readonly LinhaH[]): DegrauFunil[] {
  return FASES.map((nome, fase) => {
    const L = ls.filter((l) => l.fase === fase);
    return { fase, nome, n: L.length, valor: L.reduce((a, l) => a + (l.valor ?? 0), 0), parados: L.filter(parado).length };
  });
}

/** Aberto e sem nada há 7 dias ou mais. */
export const parado = (l: LinhaH): boolean => l.estado === "aberto" && (l.parado ?? 0) >= 7;
/** A assistente acabou o contacto: o comercial tem de marcar a visita. */
export const prontoParaVisita = (l: LinhaH): boolean => l.estado === "aberto" && contactoConcluido(l.d);
/** Aberto, já com proposta a caminho (fase Negócio ou depois) e ainda sem valor. */
export const semValor = (l: LinhaH): boolean => l.estado === "aberto" && l.fase >= 3 && l.valor === null;

export type Atencao = "parados" | "prontos" | "semValor";
export const ATENCAO: { id: Atencao; nome: string; nota: string; teste: (l: LinhaH) => boolean }[] = [
  { id: "parados", nome: "Parados há 7 dias ou mais", nota: "Sem nada de novo há uma semana", teste: parado },
  { id: "prontos", nome: "Prontos para marcar a visita", nota: "O contacto está feito", teste: prontoParaVisita },
  { id: "semValor", nome: "Sem valor", nota: "Na fase Negócio ou depois, sem proposta", teste: semValor },
];
export const contarAtencao = (ls: readonly LinhaH[]): Record<Atencao, number> =>
  Object.fromEntries(ATENCAO.map((a) => [a.id, ls.filter(a.teste).length])) as Record<Atencao, number>;

/** A idade do último acontecimento: recente (menos de 3 dias), morno (3 a 6) ou parado (7 ou mais). Só nos abertos. */
export type Idade = "recente" | "morno" | "parado";
export const idadeDe = (dias: number | null): Idade | null => (dias === null ? null : dias < 3 ? "recente" : dias < 7 ? "morno" : "parado");
