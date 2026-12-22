// Dar uma ordem em segundos (22/12/2026): o que se propõe logo, sem o supervisor ter de escrever nada. Regras puras, com testes.
import type { Ativo, Servico } from "@/lib/bms/tipos";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { diaLisboa, inicioDiaLisboa, somarDias } from "../tarefas/regrasTarefas";

export const SERVICO_DO_TIPO: Record<Ativo["tipo"], Servico> = { espaco: "limpeza", equipamento: "manutencao", posto: "concierge" };

/** O título que se propõe, pelo que está escolhido no 3D e pelo estado dele. */
export function tituloDaOrdem(a: Pick<Ativo, "nome" | "tipo" | "estado"> | null): string {
  if (!a) return "";
  if (a.tipo === "espaco") return `Limpar: ${a.nome}`;
  if (a.tipo === "posto") return `Passar por: ${a.nome}`;
  return a.estado === "avaria" || a.estado === "reparacao" ? `Reparar: ${a.nome}` : `Ver: ${a.nome}`;
}

export type QuandoOrdem = "agora" | "tarde" | "amanha" | "outra";
const HORA = 3_600_000;
const aHoras = (dia: string, h: number): Date => new Date(inicioDiaLisboa(dia).getTime() + h * HORA);

/** Os momentos que se oferecem: «Hoje à tarde» só aparece de manhã. */
export function momentos(agora: Date): { id: QuandoOrdem; nome: string }[] {
  const hoje = diaLisboa(agora);
  return [
    { id: "agora", nome: "Agora" },
    ...(agora.getTime() < aHoras(hoje, 13).getTime() ? [{ id: "tarde" as const, nome: "Hoje à tarde" }] : []),
    { id: "amanha", nome: "Amanhã cedo" },
    { id: "outra", nome: "Outra hora" },
  ];
}
/** O instante de início. «Agora» arredonda aos 5 minutos seguintes; «Outra hora» precisa do dia e da hora («YYYY-MM-DDTHH:MM», em Lisboa). */
export function inicioDaOrdem(q: QuandoOrdem, agora: Date, outra: string): string | null {
  const hoje = diaLisboa(agora), passo = 5 * 60_000;
  if (q === "agora") return new Date(Math.ceil(agora.getTime() / passo) * passo).toISOString();
  if (q === "tarde") return aHoras(hoje, 14).toISOString();
  if (q === "amanha") return aHoras(somarDias(hoje, 1), 9).toISOString();
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)$/.exec(outra);
  return m ? aHoras(m[1]!, Number(m[2]) + Number(m[3]) / 60).toISOString() : null;
}

/** Pode ser uma ordem repetida: já há outra por acabar para o mesmo sítio. */
export const ordemAberta = <T extends Pick<Tarefa, "ativo_id" | "estado" | "origem">>(tarefas: readonly T[], ativoId: string | null): T | null =>
  ativoId ? tarefas.find((t) => t.ativo_id === ativoId && t.origem !== "rotina" && ["por_atribuir", "atribuida", "em_curso"].includes(t.estado)) ?? null : null;

/** O que se passa num edifício agora: primeiro quem lá está, depois o que está por entregar, depois pela hora. */
export function ordenarAgora<T extends Pick<Tarefa, "estado" | "inicio_previsto">>(tarefas: readonly T[]): T[] {
  const p = (t: T) => (t.estado === "em_curso" ? 0 : t.estado === "por_atribuir" ? 1 : 2);
  return [...tarefas].sort((a, b) => p(a) - p(b) || Date.parse(a.inicio_previsto) - Date.parse(b.inicio_previsto));
}
