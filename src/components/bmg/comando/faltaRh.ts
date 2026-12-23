// Registar no RH uma falta dita no Comando: que períodos se propõem, o que se verifica antes e o que quer dizer cada recusa do RH.
//  - Um registo por cada período do horário da pessoa, só nos dias em que trabalha e que o RH ainda não tem.
//  - Sem horário no RH, as horas são escritas à mão (dias de semana, ou o próprio dia se for só um).
//  - O RH não aceita uma falta que passe da meia-noite: divide-se em duas, uma em cada dia.
import { ausente, diaSemana, entre, horarioNoDia, somar, type DiaAusente, type FaltaDita, type PessoaComando } from "./regrasComando";

export interface PeriodoFalta { dia: string; inicio: string; fim: string }

/** Os motivos do RH (pessoas_faltas.motivo_codigo). */
export const MOTIVOS_FALTA = [
  ["doenca", "Doença"], ["assuntos_pessoais", "Assuntos pessoais"], ["ausencia_nao_comunicada", "Não avisou"], ["atraso", "Atraso"], ["saida_antecipada", "Saída antecipada"],
  ["luto", "Luto"], ["greve", "Greve"], ["formacao", "Formação"], ["outro", "Outro"],
] as const;

const hora = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Um período que passa da meia-noite fica em dois. */
export function dividir(p: PeriodoFalta): PeriodoFalta[] {
  if (p.fim > p.inicio) return [p];
  const noite = { ...p, fim: "23:59" };
  return p.fim === "00:00" ? [noite] : [noite, { dia: somar(p.dia, 1), inicio: "00:00", fim: p.fim }];
}

/** Os períodos a propor. `semHorario`: a pessoa não tem horário no RH e as horas ficam por escrever. */
export function periodosParaRh(p: Pick<PessoaComando, "pessoa_id" | "horario">, f: FaltaDita, rh: readonly DiaAusente[]): { linhas: PeriodoFalta[]; semHorario: boolean } {
  const dias = Array.from({ length: Math.max(0, entre(f.de, f.ate)) + 1 }, (_, i) => somar(f.de, i)).filter((x) => !ausente({ ausencias: [...rh] }, p.pessoa_id, x));
  const semHorario = !(p.horario ?? []).length;
  if (semHorario) return { semHorario, linhas: dias.filter((x) => diaSemana(x) <= 5 || f.de === f.ate).map((dia) => ({ dia, inicio: "", fim: "" })) };
  return { semHorario, linhas: dias.flatMap((dia) => { const h = horarioNoDia(p, dia); return Array.isArray(h) ? h.map(([a, b]) => ({ dia, inicio: hora(a), fim: hora(b % 1440) })) : []; }) };
}

export function erroDosPeriodos(l: readonly PeriodoFalta[], motivo: string): string | null {
  if (!l.length) return "Escolha pelo menos um dia.";
  if (l.some((x) => !x.inicio || !x.fim)) return "Falta escrever as horas de início e de fim.";
  if (l.some((x) => x.inicio === x.fim)) return "A hora de fim tem de ser diferente da de início.";
  return motivo ? null : "Escolha o motivo da falta.";
}

const RECUSAS: Record<string, string> = {
  falta_sem_permissao: "não tem permissão para marcar faltas nesta empresa",
  falta_coberta_por_ausencia: "já tem ausência aprovada no RH nesse dia",
  falta_cruza_realizado: "há horas trabalhadas registadas nesse período",
  falta_sobreposta: "já há uma falta registada nessas horas",
  falta_pessoa_invalida: "a pessoa já não está nesta empresa",
  falta_horas_invalidas: "as horas não estão certas",
};
/** A recusa do RH em linguagem de quem usa o ecrã. */
export function recusaDoRh(mensagem: string): string {
  const c = /\bfalta_[a-z_]+/.exec(mensagem)?.[0];
  return (c && RECUSAS[c]) || "o RH não aceitou o registo";
}
