// O que está a correr num cliente em serviço (23/12/2026): quem lá está agora, o dia de hoje e o que vem a seguir. Regras puras, com testes.
import type { Negocio, Servico } from "@/lib/bms/tipos";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import type { Tom } from "../pecas";
import { atrasada } from "../pulse/regrasPulse";
import { diaLisboa, horaLisboa, somarDias, tituloDia } from "../tarefas/regrasTarefas";

export type TarefaViva = Pick<Tarefa, "id" | "cliente_id" | "edificio_id" | "rotina_id" | "servico" | "titulo" | "estado" | "inicio_previsto" | "duracao_min" | "tecnico_pessoa_id" | "tecnico_nome" | "checkin_em" | "checkout_em">;
export interface ACorrer { agora: TarefaViva[]; /** Começaram há tanto tempo que alguém se esqueceu de dar a saída. */ porFechar: TarefaViva[]; hoje: TarefaViva[]; feitasHoje: number; atrasadas: TarefaViva[]; /** Nos próximos dias, sem técnico. */ semTecnico: TarefaViva[]; aSeguir: TarefaViva[]; temTrabalho: boolean }

/** Quatro horas para lá do previsto já não é trabalho a demorar: é uma saída por marcar. */
const FOLGA_MIN = 240;
export const esquecida = (t: Pick<TarefaViva, "checkin_em" | "duracao_min" | "inicio_previsto">, agora: Date): boolean => agora.getTime() - Date.parse(t.checkin_em ?? t.inicio_previsto) > (t.duracao_min + FOLGA_MIN) * 60_000;
const porHora = (a: TarefaViva, b: TarefaViva) => a.inicio_previsto.localeCompare(b.inicio_previsto);
/** As tarefas deste negócio: as do edifício dele; um negócio antigo, sem edifício, leva as do cliente todo. */
export const tarefasDoNegocio = (n: Pick<Negocio, "cliente_id" | "edificio_id">, l: readonly TarefaViva[]): TarefaViva[] => l.filter((t) => (n.edificio_id ? t.edificio_id === n.edificio_id : !!n.cliente_id && t.cliente_id === n.cliente_id));

export function aCorrer(tarefas: readonly TarefaViva[], agora: Date): ACorrer {
  const dia = diaLisboa(agora), l = tarefas.filter((t) => t.estado !== "cancelada").sort(porHora), hoje = l.filter((t) => diaLisboa(t.inicio_previsto) === dia), abertas = l.filter((t) => t.estado === "por_atribuir" || t.estado === "atribuida");
  const atrasadas = abertas.filter((t) => atrasada(t as Tarefa, agora)), fora = new Set(atrasadas.map((t) => t.id));
  const emCurso = l.filter((t) => t.estado === "em_curso");
  return {
    agora: emCurso.filter((t) => !esquecida(t, agora)), porFechar: emCurso.filter((t) => esquecida(t, agora)), hoje, feitasHoje: hoje.filter((t) => t.estado === "concluida").length, atrasadas,
    semTecnico: abertas.filter((t) => t.estado === "por_atribuir" && !fora.has(t.id)), aSeguir: abertas.filter((t) => !fora.has(t.id)), temTrabalho: l.length > 0,
  };
}

const NOME: Record<Servico, string> = { limpeza: "limpeza", manutencao: "manutenção", concierge: "front desk" };
const primeiro = (nome: string | null) => (nome ?? "").trim().split(/\s+/)[0] || "Um técnico";
export const quandoCurto = (iso: string, dia: string): string => { const d = diaLisboa(iso); return `${d === dia ? "hoje" : d === somarDias(dia, 1) ? "amanhã" : tituloDia(d, dia).replace(/^./, (c) => c.toLowerCase())} às ${horaLisboa(iso)}`; };

/** Uma linha para o cartão: o que importa primeiro. */
export function fraseDoServico(r: ACorrer, dia: string): { texto: string; tom: Tom; vivo?: boolean; urgente?: boolean } | null {
  if (!r.temTrabalho) return null;
  if (r.agora.length) return { texto: r.agora.length === 1 ? `${primeiro(r.agora[0]!.tecnico_nome)} está lá agora (${NOME[r.agora[0]!.servico]})` : `${r.agora.length} pessoas lá agora`, tom: "ok", vivo: true };
  if (r.atrasadas.length) return { texto: r.atrasadas.length === 1 ? "1 trabalho em atraso" : `${r.atrasadas.length} trabalhos em atraso`, tom: "alerta", urgente: true };
  if (r.porFechar.length) return { texto: r.porFechar.length === 1 ? "Falta marcar a saída de um trabalho" : `Falta marcar a saída de ${r.porFechar.length} trabalhos`, tom: "aviso" };
  if (r.hoje.length && r.feitasHoje === r.hoje.length) return { texto: r.hoje.length === 1 ? "O trabalho de hoje está feito" : `Hoje está tudo feito: ${r.hoje.length} trabalhos`, tom: "ok" };
  const s = r.aSeguir[0];
  return s ? { texto: `A seguir: ${NOME[s.servico]}, ${quandoCurto(s.inicio_previsto, dia)}`, tom: "neutro" } : null;
}
/** Há quanto tempo lá está, e que parte do trabalho já passou (0 a 1). */
export function andamento(t: Pick<TarefaViva, "checkin_em" | "duracao_min">, agora: Date): { min: number; parte: number; /** Minutos para lá do previsto. */ aMais: number } {
  const min = t.checkin_em ? Math.max(0, Math.floor((agora.getTime() - Date.parse(t.checkin_em)) / 60_000)) : 0;
  return { min, parte: t.duracao_min > 0 ? Math.min(1, min / t.duracao_min) : 0, aMais: t.duracao_min > 0 ? Math.max(0, min - t.duracao_min) : 0 };
}
/** O passo inteiro numa linha: gente no terreno e o dia de hoje. */
export function resumoDoPasso(l: readonly ACorrer[]): string {
  const la = l.reduce((s, r) => s + r.agora.length, 0), hoje = l.reduce((s, r) => s + r.hoje.length, 0), feitas = l.reduce((s, r) => s + r.feitasHoje, 0);
  return [la ? (la === 1 ? "1 pessoa no terreno" : `${la} pessoas no terreno`) : "", hoje ? `${feitas} de ${hoje} feitos hoje` : ""].filter(Boolean).join(" · ");
}
