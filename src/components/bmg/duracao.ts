// BMG-Services (23/12): a duração prevista das tarefas (regras puras, usadas nos formulários, na Agenda, nas Equipas e no Comando).
//  - O servidor guarda minutos (5 a 1435). null = por preencher: nunca se inventa um valor.
//  - Sem duração não há hora marcada (bmg_*.hora_prevista).
//  - Carga: horas marcadas ÷ horas semanais no RH (40 h se não houver); uma tarefa ainda sem duração pesa 5 % (= 2 h de 40 h).
export const DURACAO_MIN = 5;
export const DURACAO_MAX = 1435;
/** As horas semanais usadas quando a pessoa não as tem no RH. */
export const SEMANA_PADRAO_MIN = 40 * 60;
/** Quanto pesa na carga da semana uma tarefa sem duração (em %). */
export const PESO_SEM_DURACAO = 5;
export const DURACOES_RAPIDAS = [30, 60, 90, 120, 240] as const;
export const TEXTO_DURACAO_OBRIGATORIA = "Indique quanto tempo demora.";
export const TEXTO_DURACAO_LIMITES = "A duração vai de 5 minutos a 23h55.";

/** «45 min», «8h», «1h30». */
export function textoDuracao(min: number): string {
  const t = Math.round(min), h = Math.floor(t / 60), m = t % 60;
  if (!h) return `${m} min`;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

export const duracaoValida = (min: number | null | undefined): min is number => min != null && Number.isFinite(min) && min >= DURACAO_MIN && min <= DURACAO_MAX;

/** O erro do campo (undefined = está bem). */
export function erroDuracao(min: number | null, obrigatoria: boolean): string | undefined {
  if (min === null) return obrigatoria ? TEXTO_DURACAO_OBRIGATORIA : undefined;
  return duracaoValida(min) ? undefined : TEXTO_DURACAO_LIMITES;
}

/** «32h de 40h», «32h» (sem horário no RH). */
export const textoHorasDe = (min: number, cap: number | null | undefined): string => (cap ? `${min ? textoDuracao(min) : "0h"} de ${textoDuracao(cap)}` : min ? textoDuracao(min) : "0h");

/** A carga em % (a mesma regra do servidor, bmg_carga_semana). `cap` = os minutos por semana (null = 40 h). */
export const cargaPctSemana = (min: number, semDuracao: number, cap: number | null | undefined): number =>
  Math.min(100, Math.round((min * 100) / (cap || SEMANA_PADRAO_MIN) + semDuracao * PESO_SEM_DURACAO));

/** O que uma tarefa acrescenta à carga da semana de alguém, em %. */
export const pesoTarefa = (duracao: number | null | undefined, cap: number | null | undefined): number =>
  duracao ? (duracao * 100) / (cap || SEMANA_PADRAO_MIN) : PESO_SEM_DURACAO;

/** «3 tarefas sem duração». */
export const textoSemDuracao = (n: number): string => `${n} ${n === 1 ? "tarefa sem duração" : "tarefas sem duração"}`;
