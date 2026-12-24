// BMLar Beta (18/12/2026): as regras puras da Agenda por técnico e por dia (especificação, secções 11.1 e 4.3). Testadas em
// regrasAgendaBms.test.ts. A semana começa à segunda-feira; os dias e as horas são os de Lisboa.
import type { EstadoTarefa, Tarefa } from "@/lib/bms/tiposOperacao";
import { diaLisboa, diaPorExtenso, intervaloTarefa, minutosLisboa, nomeDiaSemana, segundaDaSemana, somarDias } from "../tarefas/regrasTarefas";

/** A linha do tempo da vista dia: das 06:00 às 22:00. As limpezas dos escritórios começam às seis da manhã. */
export const HORA_INICIO = 6;
export const HORA_FIM = 22;

/** A chave da linha «Por atribuir». */
export const LINHA_POR_ATRIBUIR = "__por_atribuir";

/** Os 7 dias (segunda a domingo) da semana que começa na segunda de `dia`. */
export function diasDaSemana(dia: string): string[] {
  const seg = segundaDaSemana(dia);
  return Array.from({ length: 7 }, (_, i) => somarDias(seg, i));
}

/** «Seg. 21». */
export function cabecalhoCurto(dia: string): string {
  return `${nomeDiaSemana(dia).slice(0, 3)}. ${Number(dia.slice(8, 10))}`;
}

/** «21 a 27 de dezembro» ou «29 de dezembro a 4 de janeiro». */
export function tituloSemana(dias: readonly string[]): string {
  const a = dias[0];
  const b = dias[dias.length - 1];
  if (!a || !b) return "";
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8, 10))} a ${diaPorExtenso(b)}`;
  return `${diaPorExtenso(a)} a ${diaPorExtenso(b)}`;
}

type TarefaAgenda = Pick<Tarefa, "id" | "inicio_previsto" | "duracao_min" | "tecnico_pessoa_id" | "estado">;

/** A linha da tarefa: o técnico, ou «Por atribuir». */
export const linhaDaTarefa = (t: Pick<Tarefa, "tecnico_pessoa_id">): string => t.tecnico_pessoa_id ?? LINHA_POR_ATRIBUIR;

/** As tarefas por linha e por dia de Lisboa (`linha|dia`), por ordem de hora. Fora dos dias dados ficam de fora. */
export function porLinhaEDia<T extends TarefaAgenda>(tarefas: readonly T[], dias: readonly string[]): Map<string, T[]> {
  const ok = new Set(dias);
  const mapa = new Map<string, T[]>();
  const ordenadas = [...tarefas].sort((a, b) => new Date(a.inicio_previsto).getTime() - new Date(b.inicio_previsto).getTime());
  for (const t of ordenadas) {
    const dia = diaLisboa(t.inicio_previsto);
    if (!ok.has(dia)) continue;
    const k = `${linhaDaTarefa(t)}|${dia}`;
    const l = mapa.get(k);
    if (l) l.push(t);
    else mapa.set(k, [t]);
  }
  return mapa;
}

export interface Colocacao {
  /** Em % da largura da linha do tempo. */
  esquerda: number;
  largura: number;
  /** A tarefa começa antes de HORA_INICIO ou acaba depois de HORA_FIM. */
  cortadaAntes: boolean;
  cortadaDepois: boolean;
  /** A faixa (0, 1, …) quando há tarefas sobrepostas na mesma linha. */
  faixa: number;
}

/**
 * Onde fica o bloco na linha do tempo (HORA_INICIO a HORA_FIM) do dia de Lisboa `dia`. Null se fica todo fora.
 * Uma tarefa que passa a meia-noite é cortada no fim do dia.
 */
export function colocarBloco(t: Pick<Tarefa, "inicio_previsto" | "duracao_min">, dia: string): Omit<Colocacao, "faixa"> | null {
  if (diaLisboa(t.inicio_previsto) !== dia) return null;
  const ini = minutosLisboa(t.inicio_previsto);
  const fim = ini + Math.max(0, t.duracao_min);
  const a = HORA_INICIO * 60;
  const b = HORA_FIM * 60;
  const i = Math.max(ini, a);
  const f = Math.min(fim, b);
  if (f <= i && !(ini === fim && ini >= a && ini <= b)) return null;
  const total = b - a;
  // Uma tarefa de duração 0 (ou muito curta) fica com uma largura mínima para se poder tocar.
  const largura = Math.max(((f - i) / total) * 100, 1.5);
  const esquerda = Math.min(((i - a) / total) * 100, 100 - largura);
  return { esquerda, largura, cortadaAntes: ini < a, cortadaDepois: fim > b };
}

/** As faixas de uma linha: tarefas sobrepostas vão para faixas diferentes (a primeira livre). Devolve id → faixa e o n.º de faixas. */
export function faixas(tarefas: readonly Pick<Tarefa, "id" | "inicio_previsto" | "duracao_min">[]): { faixa: Map<string, number>; total: number } {
  const ordenadas = [...tarefas].sort((x, y) => intervaloTarefa(x).ini - intervaloTarefa(y).ini);
  const fins: number[] = [];
  const faixa = new Map<string, number>();
  for (const t of ordenadas) {
    const { ini, fim } = intervaloTarefa(t);
    let k = fins.findIndex((f) => f <= ini);
    if (k === -1) {
      k = fins.length;
      fins.push(fim);
    } else fins[k] = fim;
    faixa.set(t.id, k);
  }
  return { faixa, total: Math.max(1, fins.length) };
}

/** As horas da régua: 6, 8, 10, … 22. */
export const horasDaRegua = (passo = 2): number[] => {
  const out: number[] = [];
  for (let h = HORA_INICIO; h <= HORA_FIM; h += passo) out.push(h);
  return out;
};

/** As classes do tema por estado (com texto ao lado: nunca só a cor). */
export const CLASSES_ESTADO: Record<EstadoTarefa, string> = {
  por_atribuir: "bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))]",
  atribuida: "bg-secondary text-secondary-foreground",
  em_curso: "bg-primary text-primary-foreground",
  concluida: "bg-[hsl(var(--bms-menta))] text-[hsl(var(--bms-menta-t))]",
  cancelada: "bg-muted text-muted-foreground line-through",
};
