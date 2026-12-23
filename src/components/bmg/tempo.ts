// BMG-Services (23/12): o tempo real das tarefas («Comecei» / «Terminei» no Hoje do técnico). O servidor manda os segundos já contados e,
// se está a contar, desde quando; aqui só se soma o que passou desde aí. Um troço de mais de 12 h é esquecimento: fica por confirmar.
import { useEffect, useState } from "react";
import type { TempoTarefa } from "@/hooks/bmg/tiposAreaTecnico";
import { textoDuracao } from "./duracao";

export const aContar = (t: TempoTarefa | null | undefined): boolean => !!t?.a_contar_desde;

export function segundosAgora(t: Pick<TempoTarefa, "segundos" | "a_contar_desde">, agora: number = Date.now()): number {
  const desde = t.a_contar_desde ? new Date(t.a_contar_desde).getTime() : NaN;
  return t.segundos + (Number.isFinite(desde) ? Math.max(0, Math.floor((agora - desde) / 1000)) : 0);
}
export const minutosAgora = (t: Pick<TempoTarefa, "segundos" | "a_contar_desde">, agora?: number): number => Math.round(segundosAgora(t, agora) / 60);

/** A tarefa em pausa neste momento (o que já contou fica guardado). */
export const emPausa = (t: TempoTarefa, agora: number = Date.now()): TempoTarefa => ({ ...t, segundos: segundosAgora(t, agora), a_contar_desde: null });

export const horaLisboa = (iso: string): string =>
  new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });

/** «25 min de 1h30», «25 min». */
export function textoContado(t: TempoTarefa, previsto: number | null | undefined, agora?: number): string {
  const m = textoDuracao(minutosAgora(t, agora));
  return previsto ? `${m} de ${textoDuracao(previsto)}` : m;
}

/** «Em curso desde as 10:05», «Em pausa», «Tempo por confirmar». */
export function textoEstadoTempo(t: TempoTarefa): string {
  if (t.a_contar_desde) return `Em curso desde as ${horaLisboa(t.segundos ? t.a_contar_desde : t.comecada_em)}`;
  return t.por_confirmar ? "Tempo por confirmar" : "Em pausa";
}

/** «Previsto 1h30 · real 2h10» (null = não há tempo real para mostrar). */
export function textoPrevistoReal(x: { previsto_min?: number | null; real_min?: number | null; tempo_por_confirmar?: boolean | null }): string | null {
  const real = x.real_min != null ? `real ${textoDuracao(x.real_min)}` : x.tempo_por_confirmar ? "tempo por confirmar" : null;
  if (!real) return null;
  const t = x.previsto_min ? `previsto ${textoDuracao(x.previsto_min)} · ${real}` : real;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Vale a pena sugerir o tempo habitual? Só se não houver previsto ou se diferir pelo menos 10 min e 15 %. */
export function sugereHabitual(habitual: number | null | undefined, previsto: number | null | undefined): habitual is number {
  if (!habitual) return false;
  if (!previsto) return true;
  return Math.abs(habitual - previsto) >= Math.max(10, previsto * 0.15);
}

/** A hora atual, a mexer de 20 em 20 segundos enquanto algo está a contar. */
export function useAgora(ativo: boolean): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (!ativo) return;
    setAgora(Date.now());
    const i = setInterval(() => setAgora(Date.now()), 20_000);
    return () => clearInterval(i);
  }, [ativo]);
  return agora;
}
