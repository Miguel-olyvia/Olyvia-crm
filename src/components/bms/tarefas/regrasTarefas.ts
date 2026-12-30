// BMLar Beta (18/12/2026): as regras puras das Tarefas e do ecrã «Atribuir técnico» (especificação, secção 10.3). Testadas em
// regrasTarefas.test.ts. Datas e horas sempre no fuso de Lisboa (Europe/Lisbon), qualquer que seja o fuso do computador.
// O servidor é que decide (bmg_beta_atribuir_tarefa recusa ocupados e ausentes com BMS103): isto só ordena e explica no ecrã.
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import type { EstadoTarefa, OrigemTarefa, Tarefa, TecnicoBeta } from "@/lib/bms/tiposOperacao";

export const FUSO = "Europe/Lisbon";
const MIN_MS = 60_000;

/* ------------------------------------------------------------------ datas no fuso de Lisboa ------------------------------------------------------------------ */

const fmtPartes = new Intl.DateTimeFormat("en-GB", {
  timeZone: FUSO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function partesLisboa(d: Date): { a: number; m: number; d: number; h: number; min: number; s: number } {
  const p: Record<string, number> = {};
  for (const x of fmtPartes.formatToParts(d)) if (x.type !== "literal") p[x.type] = Number(x.value);
  return { a: p.year ?? 0, m: p.month ?? 1, d: p.day ?? 1, h: (p.hour ?? 0) % 24, min: p.minute ?? 0, s: p.second ?? 0 };
}

const dois = (n: number) => String(n).padStart(2, "0");
const paraData = (v: string | Date): Date => (v instanceof Date ? v : new Date(v));

/** O dia civil em Lisboa, «YYYY-MM-DD». */
export function diaLisboa(v: string | Date): string {
  const p = partesLisboa(paraData(v));
  return `${p.a}-${dois(p.m)}-${dois(p.d)}`;
}

/** A hora em Lisboa, «HH:MM». */
export function horaLisboa(v: string | Date): string {
  const p = partesLisboa(paraData(v));
  return `${dois(p.h)}:${dois(p.min)}`;
}

/** Minutos desde a meia-noite de Lisboa. */
export function minutosLisboa(v: string | Date): number {
  const p = partesLisboa(paraData(v));
  return p.h * 60 + p.min;
}

/** Diferença, em minutos, entre a hora de Lisboa e a UTC nesse instante (0 no inverno, 60 no verão). */
function desvioLisboaMin(d: Date): number {
  const p = partesLisboa(d);
  return Math.round((Date.UTC(p.a, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(d.getTime() / 1000) * 1000) / MIN_MS);
}

/** O instante da meia-noite de Lisboa do dia «YYYY-MM-DD». */
export function inicioDiaLisboa(dia: string): Date {
  const [a, m, d] = dia.split("-").map(Number);
  const utc = Date.UTC(a ?? 0, (m ?? 1) - 1, d ?? 1);
  let t = utc - desvioLisboaMin(new Date(utc)) * MIN_MS;
  // A mudança de hora em Portugal é à 01:00 UTC: a meia-noite nunca cai no salto, mas confirma-se com o desvio do próprio instante.
  t = utc - desvioLisboaMin(new Date(t)) * MIN_MS;
  return new Date(t);
}

/** «YYYY-MM-DD» mais n dias (o calendário, sem horas). */
export function somarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const t = new Date(Date.UTC(a ?? 0, (m ?? 1) - 1, (d ?? 1) + n));
  return `${t.getUTCFullYear()}-${dois(t.getUTCMonth() + 1)}-${dois(t.getUTCDate())}`;
}

/** 1 = segunda … 7 = domingo. */
export function diaDaSemanaIso(dia: string): number {
  const [a, m, d] = dia.split("-").map(Number);
  const w = new Date(Date.UTC(a ?? 0, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return w === 0 ? 7 : w;
}

/** A segunda-feira da semana do dia. */
export const segundaDaSemana = (dia: string): string => somarDias(dia, 1 - diaDaSemanaIso(dia));

const fmtDiaMes = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", timeZone: "UTC" });
const fmtDiaSemana = new Intl.DateTimeFormat("pt-PT", { weekday: "long", timeZone: "UTC" });
const meioDiaUtc = (dia: string) => {
  const [a, m, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(a ?? 0, (m ?? 1) - 1, d ?? 1, 12));
};
const maiuscula = (s: string) => (s ? s[0]!.toLocaleUpperCase("pt-PT") + s.slice(1) : s);

/** «18 de dezembro». */
export const diaPorExtenso = (dia: string): string => fmtDiaMes.format(meioDiaUtc(dia));

/** «Sexta-feira». */
export const nomeDiaSemana = (dia: string): string => maiuscula(fmtDiaSemana.format(meioDiaUtc(dia)));

/** «Hoje, 18 de dezembro», «Amanhã, 19 de dezembro», «Ontem, 17 de dezembro» ou «Segunda-feira, 21 de dezembro». */
export function tituloDia(dia: string, hoje: string): string {
  const rel = dia === hoje ? "Hoje" : dia === somarDias(hoje, 1) ? "Amanhã" : dia === somarDias(hoje, -1) ? "Ontem" : nomeDiaSemana(dia);
  return `${rel}, ${diaPorExtenso(dia)}`;
}

/** «45 min», «2 h», «1 h 30 min». */
export function duracaoTexto(min: number): string {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/* ------------------------------------------------------------------ intervalos e sobreposição ------------------------------------------------------------------ */

type Horario = Pick<Tarefa, "inicio_previsto" | "duracao_min">;

export interface Intervalo {
  ini: number; // ms
  fim: number; // ms
}

export function intervaloTarefa(t: Horario): Intervalo {
  const ini = new Date(t.inicio_previsto).getTime();
  return { ini, fim: ini + Math.max(0, t.duracao_min) * MIN_MS };
}

/** Sobrepõem-se? Duas tarefas que se tocam (uma acaba às 10:00 e a outra começa às 10:00) não se sobrepõem. */
export const sobrepoe = (a: Intervalo, b: Intervalo): boolean => a.ini < b.fim && b.ini < a.fim;

/** «das 10:00 às 11:30». */
export function textoIntervalo(t: Horario): string {
  const { ini, fim } = intervaloTarefa(t);
  return `das ${horaLisboa(new Date(ini))} às ${horaLisboa(new Date(fim))}`;
}

/** Os estados em que a tarefa ocupa o técnico (os mesmos que a base usa em bmg_beta_atribuir_tarefa). */
export const ESTADOS_QUE_OCUPAM: readonly EstadoTarefa[] = ["atribuida", "em_curso"];
/** Só nestes estados se atribui, tira o técnico ou cancela. */
export const ESTADOS_EDITAVEIS: readonly EstadoTarefa[] = ["por_atribuir", "atribuida"];
export const podeMudarTecnico = (t: Pick<Tarefa, "estado">): boolean => ESTADOS_EDITAVEIS.includes(t.estado);

type TarefaHorario = Pick<Tarefa, "id" | "titulo" | "inicio_previsto" | "duracao_min" | "estado" | "tecnico_pessoa_id">;

/** As tarefas do técnico que se sobrepõem a `alvo` (sem a própria). */
export function conflitosDoTecnico<T extends TarefaHorario>(alvo: Horario & { id: string }, pessoaId: string, tarefas: readonly T[]): T[] {
  const i = intervaloTarefa(alvo);
  return tarefas.filter(
    (t) => t.id !== alvo.id && t.tecnico_pessoa_id === pessoaId && ESTADOS_QUE_OCUPAM.includes(t.estado) && sobrepoe(i, intervaloTarefa(t)),
  );
}

/** A carga do técnico num dia de Lisboa: n.º de tarefas e minutos (atribuídas e em curso). */
export function cargaDoDia(pessoaId: string, dia: string, tarefas: readonly TarefaHorario[]): { n: number; minutos: number } {
  let n = 0;
  let minutos = 0;
  for (const t of tarefas) {
    if (t.tecnico_pessoa_id !== pessoaId || !ESTADOS_QUE_OCUPAM.includes(t.estado) || diaLisboa(t.inicio_previsto) !== dia) continue;
    n += 1;
    minutos += Math.max(0, t.duracao_min);
  }
  return { n, minutos };
}

/** «Sem tarefas», «1 tarefa · 2 h», «3 tarefas · 5 h 30 min». */
export const textoCarga = (c: { n: number; minutos: number }): string =>
  c.n === 0 ? "Sem tarefas nesse dia" : `${c.n} tarefa${c.n === 1 ? "" : "s"} · ${duracaoTexto(c.minutos)}`;

/* ------------------------------------------------------------------ ordenar os técnicos (secção 10.3) ------------------------------------------------------------------ */

export const normalizar = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt").replace(/\s+/g, " ").trim();

/** O técnico tem a especialidade? Com especialidade na tarefa: está nos ofícios. Sem especialidade: é da empresa do serviço. */
export function temEspecialidade(
  tecnico: Pick<TecnicoBeta, "oficios" | "empresa_id">,
  especialidade: string | null,
  empresaDoServicoId: string | null,
): boolean {
  const esp = especialidade ? normalizar(especialidade) : "";
  if (esp) return (tecnico.oficios ?? []).some((o) => normalizar(o) === esp);
  return !!empresaDoServicoId && tecnico.empresa_id === empresaDoServicoId;
}

/** Trabalha nessa zona? Comparação simples: a zona do técnico (ou uma das suas palavras com mais de 3 letras) aparece no nome ou na morada. */
export function naZona(zona: string | null, edificio: { nome?: string | null; morada?: string | null } | null): boolean {
  const z = zona ? normalizar(zona) : "";
  if (!z || !edificio) return false;
  const alvo = normalizar(`${edificio.nome ?? ""} ${edificio.morada ?? ""}`);
  if (!alvo) return false;
  if (alvo.includes(z)) return true;
  return z.split(/[^a-z0-9]+/).some((p) => p.length > 3 && alvo.includes(p));
}

/** Ausência aprovada num dia: dia inteiro (fração 1) ou parte do dia. */
export type Ausencia = "dia" | "parcial" | null;

export interface AvaliacaoTecnico {
  tecnico: TecnicoBeta;
  especialidade: boolean;
  livre: boolean;
  conflitos: TarefaHorario[];
  ausencia: Ausencia;
  zona: boolean;
  carga: { n: number; minutos: number };
  /** Já é o técnico da tarefa. */
  atual: boolean;
  /** Pode receber a tarefa (livre, sem ausência do dia inteiro e não é o atual). */
  podeEscolher: boolean;
  /** Porque não se pode escolher (ou null). */
  motivo: string | null;
}

export interface ContextoAtribuir {
  tarefa: Pick<Tarefa, "id" | "inicio_previsto" | "duracao_min" | "especialidade" | "tecnico_pessoa_id">;
  /** As tarefas à volta (pelo menos as do dia da tarefa, de todos os técnicos). */
  tarefas: readonly TarefaHorario[];
  empresaDoServicoId: string | null;
  edificio: { nome?: string | null; morada?: string | null } | null;
  /** pessoa_id → ausência nesse dia (só as que a RLS deixa ler). */
  ausencias?: ReadonlyMap<string, Exclude<Ausencia, null>>;
  /** As subempresas (filhas diretas): a base só aceita técnicos delas. Sem conjunto, não se filtra. */
  empresasFilhas?: ReadonlySet<string>;
}

export function avaliarTecnico(tecnico: TecnicoBeta, c: ContextoAtribuir): AvaliacaoTecnico {
  const dia = diaLisboa(c.tarefa.inicio_previsto);
  const conflitos = conflitosDoTecnico({ ...c.tarefa }, tecnico.pessoa_id, c.tarefas);
  const ausencia = c.ausencias?.get(tecnico.pessoa_id) ?? null;
  const livre = conflitos.length === 0 && ausencia !== "dia";
  const atual = c.tarefa.tecnico_pessoa_id === tecnico.pessoa_id;
  let motivo: string | null = null;
  if (atual) motivo = "Já é o técnico desta tarefa.";
  else if (ausencia === "dia") motivo = "Está ausente nesse dia.";
  else if (conflitos.length > 0) {
    const c0 = conflitos[0]!;
    motivo = `Ocupado ${textoIntervalo(c0)} com «${c0.titulo}»${conflitos.length > 1 ? ` e mais ${conflitos.length - 1}` : ""}.`;
  }
  return {
    tecnico,
    especialidade: temEspecialidade(tecnico, c.tarefa.especialidade, c.empresaDoServicoId),
    livre,
    conflitos,
    ausencia,
    zona: naZona(tecnico.zona, c.edificio),
    carga: cargaDoDia(tecnico.pessoa_id, dia, c.tarefas),
    atual,
    podeEscolher: livre && !atual,
    motivo,
  };
}

/** A ordem da secção 10.3: tem a especialidade, está livre, trabalha na zona; depois o menos carregado e o nome. */
export function compararAvaliacoes(a: AvaliacaoTecnico, b: AvaliacaoTecnico): number {
  return (
    Number(b.especialidade) - Number(a.especialidade) ||
    Number(b.livre) - Number(a.livre) ||
    Number(b.zona) - Number(a.zona) ||
    a.carga.minutos - b.carga.minutos ||
    a.tecnico.nome.localeCompare(b.tecnico.nome, "pt")
  );
}

/** Secção 10.3, ponto 5: os subcontratados só aparecem quando nenhum técnico interno com a especialidade está livre. */
export function mostrarSubcontratados(avaliacoes: readonly AvaliacaoTecnico[]): boolean {
  return !avaliacoes.some((a) => !a.tecnico.subcontratado && a.especialidade && a.livre);
}

export interface ListaAtribuir {
  internos: AvaliacaoTecnico[];
  subcontratados: AvaliacaoTecnico[];
  /** Há subcontratados, mas ficam escondidos (há um interno livre com a especialidade). */
  subcontratadosEscondidos: number;
  /** Todos, para quem os quiser ver mesmo havendo alguém da casa livre. */
  todosSubcontratados: AvaliacaoTecnico[];
}

/** Os técnicos para o ecrã «Atribuir técnico», avaliados e ordenados. O técnico atual aparece sempre, mesmo que subcontratado. */
export function listaAtribuir(tecnicos: readonly TecnicoBeta[], c: ContextoAtribuir): ListaAtribuir {
  const daqui = c.empresasFilhas ? tecnicos.filter((t) => c.empresasFilhas!.has(t.empresa_id)) : tecnicos;
  const todas = daqui.map((t) => avaliarTecnico(t, c)).sort(compararAvaliacoes);
  const internos = todas.filter((a) => !a.tecnico.subcontratado);
  const subs = todas.filter((a) => a.tecnico.subcontratado);
  const mostrar = mostrarSubcontratados(todas);
  const visiveis = mostrar ? subs : subs.filter((a) => a.atual);
  return { internos, subcontratados: visiveis, subcontratadosEscondidos: subs.length - visiveis.length, todosSubcontratados: subs };
}

/* ------------------------------------------------------------------ períodos, filtros e grupos ------------------------------------------------------------------ */

export type Periodo = "hoje" | "semana" | "28dias";
export const PERIODOS: readonly { id: Periodo; nome: string }[] = [
  { id: "hoje", nome: "Hoje" },
  { id: "semana", nome: "Esta semana" },
  { id: "28dias", nome: "Próximos 28 dias" },
];

/** Os dias [de, ate) do período, no calendário de Lisboa. «Esta semana» = de segunda a domingo. */
export function diasDoPeriodo(p: Periodo, hoje: string): { de: string; ate: string } {
  if (p === "hoje") return { de: hoje, ate: somarDias(hoje, 1) };
  if (p === "semana") {
    const seg = segundaDaSemana(hoje);
    return { de: seg, ate: somarDias(seg, 7) };
  }
  return { de: hoje, ate: somarDias(hoje, 28) };
}

/** Os instantes ISO [de, ate) de um intervalo de dias de Lisboa (para inicio_previsto). */
export const instantesDosDias = (de: string, ate: string): { de: string; ate: string } => ({
  de: inicioDiaLisboa(de).toISOString(),
  ate: inicioDiaLisboa(ate).toISOString(),
});

export interface FiltroLista {
  periodo: Periodo;
  servico: Servico | "";
  edificioId: string;
  estado: EstadoTarefa | "";
}

type TarefaFiltro = Pick<Tarefa, "inicio_previsto" | "servico" | "edificio_id" | "estado">;

export function filtrarTarefas<T extends TarefaFiltro>(tarefas: readonly T[], f: FiltroLista, hoje: string): T[] {
  const { de, ate } = diasDoPeriodo(f.periodo, hoje);
  return tarefas.filter((t) => {
    const dia = diaLisboa(t.inicio_previsto);
    if (dia < de || dia >= ate) return false;
    if (f.servico && t.servico !== f.servico) return false;
    if (f.edificioId && t.edificio_id !== f.edificioId) return false;
    if (f.estado && t.estado !== f.estado) return false;
    return true;
  });
}

/** Agrupa por dia de Lisboa, por ordem de dia e de hora. */
export function agruparPorDia<T extends Pick<Tarefa, "inicio_previsto">>(tarefas: readonly T[]): { dia: string; tarefas: T[] }[] {
  const mapa = new Map<string, T[]>();
  const ordenadas = [...tarefas].sort((a, b) => new Date(a.inicio_previsto).getTime() - new Date(b.inicio_previsto).getTime());
  for (const t of ordenadas) {
    const d = diaLisboa(t.inicio_previsto);
    const l = mapa.get(d);
    if (l) l.push(t);
    else mapa.set(d, [t]);
  }
  return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dia, l]) => ({ dia, tarefas: l }));
}

export interface NumerosTarefas {
  porAtribuir: number;
  /** Já têm técnico e ainda não começaram, de hoje para a frente. */
  atribuidas: number;
  hoje: number;
  emCursoAgora: number;
  concluidasSemana: number;
}

/** Os números do topo (independentes dos filtros). «Por atribuir» conta de hoje para a frente (o mesmo que «Próximos 28 dias»). */
export function numerosTarefas(tarefas: readonly Pick<Tarefa, "inicio_previsto" | "estado">[], hoje: string): NumerosTarefas {
  const seg = segundaDaSemana(hoje);
  const fimSemana = somarDias(seg, 7);
  const r: NumerosTarefas = { porAtribuir: 0, atribuidas: 0, hoje: 0, emCursoAgora: 0, concluidasSemana: 0 };
  for (const t of tarefas) {
    const dia = diaLisboa(t.inicio_previsto);
    if (t.estado === "por_atribuir" && dia >= hoje) r.porAtribuir += 1;
    if (t.estado === "atribuida" && dia >= hoje) r.atribuidas += 1;
    if (dia === hoje && t.estado !== "cancelada") r.hoje += 1;
    if (t.estado === "em_curso") r.emCursoAgora += 1;
    if (t.estado === "concluida" && dia >= seg && dia < fimSemana) r.concluidasSemana += 1;
  }
  return r;
}

/** O dia de hoje em Lisboa. */
export const hojeLisboa = (agora: Date = new Date()): string => diaLisboa(agora);

/* ------------------------------------------------------------------ nomes ------------------------------------------------------------------ */

export const NOME_ORIGEM: Record<OrigemTarefa, string> = { rotina: "Rotina", pedido: "Pedido", avaria: "Avaria", ordem: "Ordem" };
export const nomeServico = (s: string): string => SERVICOS.find((x) => x.id === s)?.nome ?? s;

/** «Cliente · Edifício» com o que se conhece. */
export function ondeTexto(
  t: Pick<Tarefa, "cliente_id" | "edificio_id">,
  nomes: { cliente: ReadonlyMap<string, string>; edificio: ReadonlyMap<string, { nome: string }> },
): string {
  const c = nomes.cliente.get(t.cliente_id);
  const e = nomes.edificio.get(t.edificio_id)?.nome;
  return [c, e].filter(Boolean).join(" · ") || "Edifício";
}
