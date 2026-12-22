// Um técnico para cada rotina (22/12/2026): quem está livre nas quatro semanas seguintes e quem se propõe. Regras puras, com testes.
// As datas são as mesmas que a base usa (bmg_beta_datas_rotina); quem decide no fim é a base, tarefa a tarefa.
import type { Edificio, Servico } from "@/lib/bms/tipos";
import type { Rotina, Tarefa, TecnicoBeta } from "@/lib/bms/tiposOperacao";
import { diaDaSemanaIso, diaLisboa, intervaloTarefa, minutosLisboa, naZona, segundaDaSemana, sobrepoe, somarDias, temEspecialidade, type Intervalo } from "../tarefas/regrasTarefas";

/** Até onde a base cria tarefas: hoje e mais 28 dias. */
export const DIAS_A_FRENTE = 28;

export type RotinaAgenda = Pick<Rotina, "servico" | "frequencia" | "dias_semana" | "hora_inicio" | "duracao_min" | "data_inicio"> & { id?: string; especialidade?: string | null; data_fim?: string | null };
export type TarefaOcupa = Pick<Tarefa, "id" | "inicio_previsto" | "duracao_min" | "tecnico_pessoa_id" | "rotina_id">;

const MESES: Partial<Record<Rotina["frequencia"], number>> = { mensal: 1, trimestral: 3, semestral: 6, anual: 12 };
/** O mesmo dia, `n` meses depois; se o mês não o tem, o último dia dele. */
function somarMeses(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number) as [number, number, number];
  const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** Os dias em que a rotina se faz, entre `de` e `ate` (inclusive). */
export function diasDaRotina(r: Pick<RotinaAgenda, "frequencia" | "dias_semana" | "data_inicio" | "data_fim">, de: string, ate: string): string[] {
  const ini = de > r.data_inicio ? de : r.data_inicio, fim = r.data_fim && r.data_fim < ate ? r.data_fim : ate, out: string[] = [], passo = MESES[r.frequencia];
  if (passo) {
    for (let k = 0; ; k++) { const d = somarMeses(r.data_inicio, k * passo); if (d > fim) return out; if (d >= ini) out.push(d); }
  }
  const dias = r.dias_semana.length ? r.dias_semana : r.frequencia === "diaria" ? [1, 2, 3, 4, 5] : [diaDaSemanaIso(r.data_inicio)];
  const semana0 = Date.parse(segundaDaSemana(r.data_inicio));
  for (let d = ini; d <= fim; d = somarDias(d, 1)) {
    if (!dias.includes(diaDaSemanaIso(d))) continue;
    if (r.frequencia === "quinzenal" && Math.floor((Date.parse(d) - semana0) / (7 * 86_400_000)) % 2 !== 0) continue;
    out.push(d);
  }
  return out;
}

/** O instante de uma hora de Lisboa, certo também nos dias em que a hora muda. */
export function instanteLisboa(dia: string, hora: string): number {
  const utc = Date.parse(`${dia}T${hora.slice(0, 5)}:00Z`), querido = Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
  const avanco = (minutosLisboa(new Date(utc)) - querido + 1440) % 1440;
  return utc - avanco * 60_000;
}

/** As vezes que a rotina se faz desde agora até `DIAS_A_FRENTE`. */
export function vezesDaRotina(r: RotinaAgenda, agora: Date, contrato?: { data_inicio: string; data_fim: string | null }): Intervalo[] {
  const hoje = diaLisboa(agora), limite = somarDias(hoje, DIAS_A_FRENTE);
  const de = contrato && contrato.data_inicio > hoje ? contrato.data_inicio : hoje, ate = contrato?.data_fim && contrato.data_fim < limite ? contrato.data_fim : limite;
  return diasDaRotina(r, de, ate).map((d) => { const ini = instanteLisboa(d, r.hora_inicio); return { ini, fim: ini + r.duracao_min * 60_000 }; }).filter((i) => i.ini > agora.getTime());
}

export interface AgendaTecnicos {
  tecnicos: readonly TecnicoBeta[];
  /** As tarefas atribuídas ou em curso das próximas semanas, de todos. */
  tarefas: readonly TarefaOcupa[];
  /** `pessoa|dia` → ausência aprovada (só as que se podem ler). */
  ausencias: ReadonlyMap<string, "dia" | "parcial">;
  /** O tipo de negócio de cada subempresa diz a quem é que o serviço pertence. */
  empresaDoServico: (s: Servico) => string | null;
}

export interface TecnicoFixo {
  tecnico: TecnicoBeta;
  /** Tem a especialidade das rotinas (ou é da empresa do serviço). */
  especialidade: boolean;
  zona: boolean;
  /** Quantas vezes se faz nas quatro semanas, e em quantas ele pode. */
  vezes: number;
  livre: number;
  /** O trabalho que já tem nessas semanas, em minutos. */
  carga: number;
}

export interface PedidoTecnico { rotinas: readonly RotinaAgenda[]; edificio: Pick<Edificio, "nome" | "morada"> | null; contrato?: { data_inicio: string; data_fim: string | null } }

/** Todos os técnicos para estas rotinas, do melhor para o pior. `extra` é o que já se combinou no mesmo plano e a base ainda não sabe. */
export function avaliarFixos(p: PedidoTecnico, a: AgendaTecnicos, agora: Date, extra: ReadonlyMap<string, readonly Intervalo[]> = new Map()): TecnicoFixo[] {
  const minhas = new Set(p.rotinas.flatMap((r) => (r.id ? [r.id] : [])));
  const vezes = p.rotinas.flatMap((r) => vezesDaRotina(r, agora, p.contrato)).sort((x, y) => x.ini - y.ini);
  const deles = new Map<string, Intervalo[]>();
  for (const t of a.tarefas) {
    if (!t.tecnico_pessoa_id || (t.rotina_id && minhas.has(t.rotina_id))) continue; // as destas rotinas é que se estão a entregar
    const l = deles.get(t.tecnico_pessoa_id); if (l) l.push(intervaloTarefa(t)); else deles.set(t.tecnico_pessoa_id, [intervaloTarefa(t)]);
  }
  return a.tecnicos.map((tecnico): TecnicoFixo => {
    const ocupado = [...(deles.get(tecnico.pessoa_id) ?? []), ...(extra.get(tecnico.pessoa_id) ?? [])], carga = ocupado.reduce((s, i) => s + (i.fim - i.ini) / 60_000, 0);
    let livre = 0;
    for (const v of vezes) {
      const fora = a.ausencias.get(`${tecnico.pessoa_id}|${diaLisboa(new Date(v.ini))}`) === "dia" || a.ausencias.get(`${tecnico.pessoa_id}|${diaLisboa(new Date(v.fim - 1000))}`) === "dia";
      if (fora || ocupado.some((o) => sobrepoe(o, v))) continue;
      ocupado.push(v); livre++;
    }
    return { tecnico, vezes: vezes.length, livre, carga, zona: naZona(tecnico.zona, p.edificio), especialidade: p.rotinas.length > 0 && p.rotinas.every((r) => temEspecialidade(tecnico, r.especialidade ?? null, a.empresaDoServico(r.servico))) };
  }).sort((x, y) =>
    Number(y.especialidade) - Number(x.especialidade) || Number(x.tecnico.subcontratado) - Number(y.tecnico.subcontratado) || y.livre - x.livre ||
    Number(y.zona) - Number(x.zona) || x.carga - y.carga || x.tecnico.nome.localeCompare(y.tecnico.nome, "pt"));
}

/** Quem se propõe: alguém da área que possa em pelo menos metade das vezes. Sem ninguém assim, não se propõe ninguém. */
export const melhorFixo = (l: readonly TecnicoFixo[]): TecnicoFixo | null => l.find((t) => t.especialidade && (t.vezes === 0 || t.livre * 2 >= t.vezes)) ?? null;

/**
 * Um técnico para cada grupo do plano, contando com o que os grupos anteriores já lhe deram. `escolhas` são as da equipa (null = ninguém)
 * e valem sempre; os outros grupos levam a proposta.
 */
export function repartirPlano<G extends PedidoTecnico & { chave: string }>(grupos: readonly G[], escolhas: ReadonlyMap<string, string | null>, a: AgendaTecnicos, agora: Date): Map<string, { escolhido: TecnicoFixo | null; lista: TecnicoFixo[] }> {
  const extra = new Map<string, Intervalo[]>(), out = new Map<string, { escolhido: TecnicoFixo | null; lista: TecnicoFixo[] }>();
  for (const g of grupos) {
    const lista = avaliarFixos(g, a, agora, extra), id = escolhas.get(g.chave);
    const escolhido = id === null ? null : id ? lista.find((t) => t.tecnico.pessoa_id === id) ?? null : melhorFixo(lista);
    if (escolhido) {
      const k = escolhido.tecnico.pessoa_id;
      extra.set(k, [...(extra.get(k) ?? []), ...g.rotinas.flatMap((r) => vezesDaRotina(r, agora, g.contrato))]);
    }
    out.set(g.chave, { escolhido, lista });
  }
  return out;
}

/** «Pode nas 20 vezes», «Pode em 18 de 20 vezes», «Está ocupado a essa hora». */
export function textoLivre(t: Pick<TecnicoFixo, "vezes" | "livre">): string {
  if (t.vezes === 0) return "Sem trabalho marcado nas próximas quatro semanas";
  if (t.livre === 0) return t.vezes === 1 ? "Ocupado a essa hora" : "Ocupado em todas as vezes";
  if (t.livre === t.vezes) return t.vezes === 1 ? "Pode a essa hora" : `Pode nas ${t.vezes} vezes`;
  return `Pode em ${t.livre} de ${t.vezes} vezes`;
}

/** O que aconteceu às tarefas, para o aviso no fim. */
export function textoEntrega(nome: string | null, r: { tarefas: number; entregues: number; falta?: number }): string {
  if (r.falta) return `Só mudou uma parte: ${r.falta === 1 ? "falta 1 rotina" : `faltam ${r.falta} rotinas`}. Volta a escolher para acabar.`;
  if (!nome) return r.tarefas === 0 ? "A rotina ficou sem técnico fixo" : `Sem técnico fixo: ${r.tarefas === 1 ? "1 tarefa ficou" : `${r.tarefas} tarefas ficaram`} por atribuir`;
  const falta = r.tarefas - r.entregues, na = r.entregues === 1 ? "1 tarefa na agenda" : `${r.entregues} tarefas na agenda`;
  if (r.tarefas === 0) return `${nome} fica com este trabalho a partir de agora`;
  if (falta === 0) return `${nome}: ${na}`;
  return `${nome}: ${na}. ${falta === 1 ? "1 ficou por atribuir" : `${falta} ficaram por atribuir`}, porque nessa hora não pode`;
}

/** O técnico que estas rotinas têm em comum: um, nenhum, ou vários. */
export function tecnicoComum(rotinas: readonly Pick<Rotina, "tecnico_pessoa_id" | "tecnico_nome">[]): { id: string | null; nome: string | null; varios: boolean } {
  const ids = new Set(rotinas.map((r) => r.tecnico_pessoa_id ?? null));
  if (ids.size > 1) return { id: null, nome: null, varios: true };
  return { id: rotinas[0]?.tecnico_pessoa_id ?? null, nome: rotinas[0]?.tecnico_nome ?? null, varios: false };
}
