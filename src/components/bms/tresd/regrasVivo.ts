// BMLar Beta (21/12/2026): o edifício vivo (plano 2.0, fase C). O «Ver a viver» deixa de ser só enfeite e passa a mostrar o estado
// real: as pessoas de uma sala com um equipamento avariado queixam-se (calor, se for a climatização), com tudo em dia mostram
// corações, o técnico com check-in entra pela porta e vai ao equipamento, e o dia segue a hora de Lisboa e o horário do edifício
// (fora de horas fica vazio e de noite). Puro: não importa three nem React.
import { naParede } from "./regrasAmbiente";
import type { PisoC, SalaC } from "./regrasConstrucao";
import type { Forma } from "./regrasPlanta";
import type { Ponto2 } from "./regrasVida";

// ------------------------------------------------------------------------------------------------ a hora real

/** O horário de funcionamento: dias da semana (0 = domingo) e horas (decimais, hora de Lisboa). */
export interface Horario { dias: readonly number[]; abre: number; fecha: number; almoco?: readonly [number, number] }
/** Sem horário gravado no edifício: dias úteis, das 8h às 19h, com o almoço da uma às duas. */
export const HORARIO_POR_OMISSAO: Horario = { dias: [1, 2, 3, 4, 5], abre: 8, fecha: 19, almoco: [13, 14] };

/** O nascer e o pôr do sol em Lisboa, por mês (hora local, aproximada ao quarto de hora): chega para dia ou noite no 3D. */
const SOL_LISBOA: readonly (readonly [number, number])[] = [
  [7.9, 17.7], [7.6, 18.2], [7.0, 18.7], [7.2, 20.2], [6.6, 20.7], [6.2, 21.1],
  [6.4, 21.0], [6.9, 20.5], [7.3, 19.7], [7.8, 19.0], [7.3, 17.5], [7.8, 17.3],
];

export interface HoraLisboa { h: number; dia: number; mes: number; texto: string }
/** A hora, o dia da semana (0 = domingo) e o mês (1 a 12) em Lisboa, seja qual for o fuso do computador. */
export function horaDeLisboa(agora: Date): HoraLisboa {
  const partes = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit", weekday: "short", month: "numeric", hourCycle: "h23" })
    .formatToParts(agora);
  const de = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  const hh = Number(de("hour")) % 24, mm = Number(de("minute"));
  const dia = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(de("weekday"));
  return { h: hh + mm / 60, dia: Math.max(0, dia), mes: Number(de("month")) || 1, texto: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` };
}

export type Ocupacao = "cheio" | "almoco" | "vazio";
export interface Momento {
  /** A hora de Lisboa, «14:32». */
  hora: string;
  aberto: boolean;
  noite: boolean;
  ocupacao: Ocupacao;
  /** Uma frase curta: «Aberto», «Hora de almoço», «Fechado: abre às 8:00». */
  texto: string;
}

const horaEmTexto = (h: number) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

/** O momento do edifício: aberto ou fechado (pelo horário), de dia ou de noite (pelo sol de Lisboa), e quanta gente há. */
export function momentoDoEdificio(agora: Date, horario: Horario = HORARIO_POR_OMISSAO): Momento {
  const l = horaDeLisboa(agora);
  const [nasce, poe] = SOL_LISBOA[l.mes - 1] ?? SOL_LISBOA[0]!;
  const noite = l.h < nasce || l.h >= poe;
  const diaAberto = horario.dias.includes(l.dia);
  const aberto = diaAberto && l.h >= horario.abre && l.h < horario.fecha;
  if (!aberto) {
    const hoje = diaAberto && l.h < horario.abre;
    return { hora: l.texto, aberto, noite, ocupacao: "vazio", texto: hoje ? `Fechado: abre às ${horaEmTexto(horario.abre)}` : "Fechado" };
  }
  const almoco = !!horario.almoco && l.h >= horario.almoco[0] && l.h < horario.almoco[1];
  return { hora: l.texto, aberto, noite, ocupacao: almoco ? "almoco" : "cheio", texto: almoco ? "Hora de almoço" : "Aberto" };
}

/** Quantas pessoas de cada sala ficam com esta ocupação (as pessoas de uma sala são 0, 1, 2…; ficam as primeiras). */
export function ficaNaSala(indice: number, ocupacao: Ocupacao): boolean {
  return ocupacao === "cheio" ? true : ocupacao === "almoco" ? indice === 0 : false;
}

// ------------------------------------------------------------------------------------------------ o estado real das salas

/** Um equipamento do piso com o seu estado real (para os balões). */
export interface EquipamentoComEstado { id: string; forma: Forma; espacoId: string | null; x?: number | null; z?: number | null; problema: boolean }
/** O que as pessoas de uma sala sentem por causa de um equipamento com problema: calor (climatização) ou só a avaria. */
export type Queixa = "calor" | "avaria";

/** A sala onde fica um ponto (ou ligada a um espaço). */
export function salaDoEquipamento(p: PisoC, e: Pick<EquipamentoComEstado, "espacoId" | "x" | "z">): SalaC | undefined {
  return p.salas.find((s) => !!s.ativoId && e.espacoId === s.ativoId)
    ?? (e.x != null && e.z != null ? p.salas.find((s) => e.x! >= s.x && e.x! <= s.x + s.larg && e.z! >= s.z && e.z! <= s.z + s.prof) : undefined);
}

/** As queixas de cada sala do piso (por id): só as salas com um equipamento com problema. A climatização pesa mais (calor). */
export function queixasDoPiso(p: PisoC, equipamentos: readonly EquipamentoComEstado[]): Map<string, Queixa> {
  const m = new Map<string, Queixa>();
  for (const e of equipamentos) {
    if (!e.problema) continue;
    const s = salaDoEquipamento(p, e);
    if (!s) continue;
    if (e.forma === "avac") m.set(s.id, "calor");
    else if (!m.has(s.id)) m.set(s.id, "avaria");
  }
  return m;
}

/** O edifício está todo em dia (as pessoas mostram corações): há ativos e nenhum está atrasado, a aproximar-se ou com problema. */
export function tudoEmDia(c: { ativos: number; amarelos: number; vermelhos: number; problemasAbertos: number } | null | undefined): boolean {
  return !!c && c.ativos > 0 && c.amarelos === 0 && c.vermelhos === 0 && c.problemasAbertos === 0;
}

// ------------------------------------------------------------------------------------------------ o técnico

/** A distância (m) a que o técnico fica do equipamento, virado para ele. */
const FRENTE = 0.75;
/** Quanto fora da porta o técnico aparece (m). */
const FORA = 1.2;

/**
 * O caminho do técnico: aparece do lado de fora da porta da sala (a mais perto do equipamento), entra e para à frente do
 * equipamento. Sem sala ou sem porta, vem do lado de fora da parede mais perto. O último ponto é onde fica a trabalhar.
 */
export function percursoDoTecnico(p: PisoC, alvo: Ponto2): { caminho: Ponto2[]; olhar: number } {
  const s = p.salas.find((q) => alvo.x >= q.x && alvo.x <= q.x + q.larg && alvo.z >= q.z && alvo.z <= q.z + q.prof);
  if (!s) {
    const inicio = { x: alvo.x, z: alvo.z - 3 };
    return { caminho: [inicio, frenteDe(alvo, inicio)], olhar: angulo(frenteDe(alvo, inicio), alvo) };
  }
  const cx = s.x + s.larg / 2, cz = s.z + s.prof / 2;
  // à frente do equipamento: do lado do centro da sala (os equipamentos encostam-se às paredes)
  const frente = frenteDe(alvo, { x: cx, z: cz }, s);
  const portas = p.aberturas.filter((a) => a.tipo === "porta" && naParede(s, a.x, a.z));
  const porta = portas.sort((a, b) => Math.hypot(a.x - alvo.x, a.z - alvo.z) - Math.hypot(b.x - alvo.x, b.z - alvo.z))[0];
  const ref = porta ?? paredeMaisPerto(s, alvo);
  const fora = paraFora(s, ref, FORA), dentro = paraFora(s, ref, -0.6);
  return { caminho: [fora, { x: ref.x, z: ref.z }, dentro, frente], olhar: angulo(frente, alvo) };
}

function frenteDe(alvo: Ponto2, para: Ponto2, s?: SalaC): Ponto2 {
  const dx = para.x - alvo.x, dz = para.z - alvo.z, d = Math.hypot(dx, dz) || 1;
  const f = { x: alvo.x + (dx / d) * FRENTE, z: alvo.z + (dz / d) * FRENTE };
  if (!s) return f;
  return { x: Math.min(s.x + s.larg - 0.3, Math.max(s.x + 0.3, f.x)), z: Math.min(s.z + s.prof - 0.3, Math.max(s.z + 0.3, f.z)) };
}
const angulo = (de: Ponto2, para: Ponto2) => Math.atan2(para.x - de.x, para.z - de.z);

/** O ponto da parede da sala mais perto do equipamento. */
function paredeMaisPerto(s: SalaC, a: Ponto2): Ponto2 {
  const op: Ponto2[] = [{ x: a.x, z: s.z }, { x: a.x, z: s.z + s.prof }, { x: s.x, z: a.z }, { x: s.x + s.larg, z: a.z }];
  return op.sort((u, v) => Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(v.x - a.x, v.z - a.z))[0]!;
}

/** Afasta um ponto da parede para fora da sala (d > 0) ou para dentro (d < 0), perpendicular à parede onde está. */
function paraFora(s: SalaC, q: Ponto2, d: number): Ponto2 {
  const dist = [Math.abs(q.z - s.z), Math.abs(q.z - (s.z + s.prof)), Math.abs(q.x - s.x), Math.abs(q.x - (s.x + s.larg))];
  const k = dist.indexOf(Math.min(...dist));
  return k === 0 ? { x: q.x, z: s.z - d } : k === 1 ? { x: q.x, z: s.z + s.prof + d } : k === 2 ? { x: s.x - d, z: q.z } : { x: s.x + s.larg + d, z: q.z };
}

/** Quanto da tarefa já vai (0 a 1): pelo tempo desde o check-in sobre a duração prevista, sem nunca chegar ao fim antes de concluída. */
export function progressoDaTarefa(checkin: string | null, duracaoMin: number, agora: Date, concluida: boolean): number {
  if (concluida) return 1;
  if (!checkin) return 0;
  const passou = (agora.getTime() - new Date(checkin).getTime()) / 60_000;
  if (!Number.isFinite(passou) || passou <= 0) return 0;
  return Math.min(0.95, passou / Math.max(5, duracaoMin || 60));
}
