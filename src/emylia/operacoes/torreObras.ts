// 9/12/2026 (Rúben: «temos de aproveitar a tela grande de um pc para dar muito mais informação… inova»; as Operações «precisam de um
// grande rework»). As contas da torre de controlo das obras, sem React: o resumo de cada obra (fase, o que se faz hoje, progresso, fim
// e fim provável, atenção), os números que filtram, a ordem e o eixo do calendário comum a todas as obras.
import type { Plano } from "../motor";
import { fimDe } from "../ajustesPlano";
import { dataDoDia } from "../obraCliente";
import { estadoDe, porValidar, progresso } from "../obraOps";
import { previsao } from "../estudioObra/previsaoObra";
import { derrapagem } from "../estudioObra/planoVivo";

const DIA = 864e5;
const meiaNoite = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export type GrupoObra = "curso" | "arrancar" | "concluida";

/** O que já se sabe da obra fora do plano (a ListaObras junta-o: agentes, Inventário, pagamento, auto de receção). */
export interface ExtrasObra {
  /** as decisões que os agentes pedem e as que se aplicam sozinhas se ninguém recusar */
  pedem: number; comPrazo: number;
  conflitos: number;
  /** o material da encomenda ainda não está todo cá, e a data prevista mais tarde ("aaaa-mm-dd") */
  faltaMat: boolean; prevMat?: string | null;
  /** o sinal está pago (para o plano por aprovar) */
  pago: boolean;
  /** o que falta para arrancar, sem o plano (preparacaoObra: faltaParaArrancar) */
  faltaArrancar: string[];
  /** o auto de receção: assinado, por assinar ou nenhum */
  auto?: "assinado" | "por assinar" | null;
}

export interface ResumoObra {
  grupo: GrupoObra;
  /** a fase de hoje (ou a primeira, antes de arrancar) e a tarefa de hoje */
  fase: number | null; tarefaHoje: string | null;
  /** 0..1: o feito e o que o plano previa até hoje */
  progresso: number; esperado: number;
  /** índices de dia (exclusivos): o fim do plano e o provável; os dias de atraso */
  fimPlano: number; fimProvavel: number; atraso: number;
  /** as datas: início, fim do plano e fim provável (o dia a seguir ao último dia de trabalho) */
  inicio: Date; fim: Date; fimProv: Date;
  /** o dia de hoje no plano (−1 antes de arrancar) */
  hoje: number;
  corrigir: number; porValidar: number;
  pedem: number; comPrazo: number; conflitos: number; faltaMat: boolean; prevMat: string | null;
  /** o próximo marco e se a ação é de quem gere (fica em destaque) */
  marco: string; acao: boolean;
  /** quanto a obra precisa de atenção (maior primeiro) */
  urgencia: number;
}

/** A data do dia `k` do plano; nos planos sem calendário (os de exemplo), estima-se a partir de hoje (5 dias úteis por semana). */
export function dataDoDiaOuEstimada(p: Plano, k: number, hoje = new Date()): Date {
  const d = dataDoDia(p, k, hoje);
  if (d) return meiaNoite(d);
  const base = meiaNoite(hoje), dHoje = p.estado === "em curso" ? p.dia : 0;
  return new Date(base.getTime() + Math.round((k - dHoje) * 7 / 5) * DIA);
}

const grupoDe = (p: Plano): GrupoObra => (p.estado === "em curso" ? "curso" : p.estado === "concluída" ? "concluida" : "arrancar");
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
/** «4 jan» */
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const diaMes = (d: Date) => `${d.getDate()} ${MESES[d.getMonth()]}`;

/** O resumo de uma obra para a torre de controlo. */
export function resumoDaObra(p: Plano, x: ExtrasObra, agora = new Date()): ResumoObra {
  const grupo = grupoDe(p);
  const fimPlano = Math.max(1, fimDe(p.tasks));
  const pv = previsao(p);
  const fimProvavel = Math.max(fimPlano, pv.fimProvavel);
  const hoje = p.estado === "em curso" ? p.dia : p.estado === "concluída" ? fimPlano - 1 : -1;
  // 9/12 (obras do Infraspeak com o início real: o plano esticou até hoje e a lista dizia «no prazo»): o atraso conta também o que o
  // plano já andou face ao orçamento (a derrapagem do Estúdio), menos o que o gestor deu como certo («Está certo?» → OK)
  const atraso = grupo === "curso" ? Math.max(0, fimProvavel - fimPlano) + Math.max(0, derrapagem(p) - (p.fimAceite?.dias ?? 0)) : 0;
  const tHoje = grupo === "curso" ? p.tasks.find((t) => t.dia <= p.dia && p.dia < t.dia + t.dur) ?? null : null;
  const fase = (tHoje?.fase ?? [...p.tasks].sort((a, b) => a.dia - b.dia)[0]?.fase) ?? null;
  const total = p.tasks.reduce((a, t) => a + t.h, 0);
  const esperado = grupo === "concluida" ? 1 : hoje < 0 || !total ? 0
    : Math.min(1, p.tasks.reduce((a, t) => a + t.h * Math.max(0, Math.min(1, (hoje + 1 - t.dia) / Math.max(1, t.dur))), 0) / total);
  const corrigir = p.tasks.filter((t) => estadoDe(t) === "corrigir").length;
  const nPv = porValidar(p).length;
  const inicio = dataDoDiaOuEstimada(p, 0, agora);
  const fim = new Date(dataDoDiaOuEstimada(p, fimPlano - 1, agora).getTime() + DIA);
  const fimProv = fimProvavel > fimPlano ? new Date(dataDoDiaOuEstimada(p, fimProvavel - 1, agora).getTime() + DIA) : fim;
  const Fa = x.faltaArrancar.filter((f) => !/plano/.test(f));
  const rot = (k: number) => diaMes(dataDoDiaOuEstimada(p, k, agora));
  const [marco, acao]: [string, boolean] = p.estado === "por aprovar" ? (x.pago ? ["Aprovar o plano", true] : ["À espera do pagamento do sinal", false])
    : p.estado === "aprovado" ? (Fa.length ? [`Para arrancar falta ${Fa.join(", ")}`, false] : [`Arrancar a obra a ${rot(0)}`, true])
    : p.estado === "em curso" ? (nPv ? [`Validar ${plural(nPv, "tarefa", "tarefas")}`, true] : corrigir ? [`Ver ${plural(corrigir, "tarefa a corrigir", "tarefas a corrigir")}`, true] : [`Dia ${p.dia + 1} de ${fimPlano}`, false])
    : [x.auto === "assinado" ? "Recebida pelo cliente" : x.auto ? "Auto de receção por assinar" : `Acabou a ${rot(fimPlano - 1)}`, false];
  const ativa = grupo !== "concluida";
  const urgencia = !ativa ? 0
    : x.pedem * 3 + (atraso ? 2 + Math.min(atraso, 10) / 2 : 0) + corrigir * 2 + nPv * 2 + x.conflitos * 2 + (x.faltaMat ? 1.5 : 0) + (acao ? 1 : 0) + x.comPrazo * 0.5;
  return {
    grupo, fase, tarefaHoje: tHoje?.nomeObra ?? tHoje?.nome ?? null,
    progresso: progresso(p), esperado, fimPlano, fimProvavel, atraso, inicio, fim, fimProv, hoje,
    corrigir, porValidar: nPv, pedem: x.pedem, comPrazo: x.comPrazo, conflitos: x.conflitos,
    faltaMat: x.faltaMat && ativa, prevMat: x.prevMat ?? null, marco, acao, urgencia,
  };
}

/* ------------------------------------------------------------------ os números que filtram */
export type FiltroObras = "ativas" | "curso" | "decisao" | "atrasadas" | "material" | "arrancar" | "acabam" | "concluidas";
export const FILTROS_OBRAS: { id: Exclude<FiltroObras, "ativas">; nome: string }[] = [
  { id: "curso", nome: "Em curso" },
  { id: "decisao", nome: "Precisam de decisão" },
  { id: "atrasadas", nome: "Atrasadas" },
  { id: "material", nome: "Material por chegar" },
  { id: "arrancar", nome: "Por arrancar" },
  { id: "acabam", nome: "Acabam em 2 semanas" },
  { id: "concluidas", nome: "Concluídas" },
];

export function passaNoFiltro(r: ResumoObra, f: FiltroObras, agora = new Date()): boolean {
  switch (f) {
    case "ativas": return r.grupo !== "concluida";
    case "curso": return r.grupo === "curso";
    case "decisao": return r.grupo !== "concluida" && r.pedem > 0;
    case "atrasadas": return r.grupo === "curso" && r.atraso > 0;
    case "material": return r.grupo !== "concluida" && r.faltaMat;
    case "arrancar": return r.grupo === "arrancar";
    case "acabam": { const lim = meiaNoite(agora).getTime() + 15 * DIA; return r.grupo === "curso" && r.fimProv.getTime() <= lim; }
    case "concluidas": return r.grupo === "concluida";
  }
}

/** Quantas obras em cada número (e, nas decisões, quantas decisões ao todo). */
export function contarFiltros(rs: readonly ResumoObra[], agora = new Date()): Record<FiltroObras, number> & { decisoes: number } {
  const c = { ativas: 0, curso: 0, decisao: 0, atrasadas: 0, material: 0, arrancar: 0, acabam: 0, concluidas: 0, decisoes: 0 };
  for (const r of rs) {
    for (const k of Object.keys(c) as (keyof typeof c)[]) if (k !== "decisoes" && passaNoFiltro(r, k, agora)) c[k]++;
    if (r.grupo !== "concluida") c.decisoes += r.pedem;
  }
  return c;
}

/* ------------------------------------------------------------------ a ordem */
export type OrdemObras = "atencao" | "fim" | "progresso" | "nome";
export const ORDENS_OBRAS: [OrdemObras, string][] = [["atencao", "Precisam de atenção primeiro"], ["fim", "Acabam primeiro"], ["progresso", "Menos avançadas primeiro"], ["nome", "Nome do cliente"]];
export function ordenarObras<T extends { r: ResumoObra; nome: string }>(L: readonly T[], o: OrdemObras): T[] {
  const nome = (a: T, b: T) => a.nome.localeCompare(b.nome, "pt");
  const grupo = (a: T) => (a.r.grupo === "concluida" ? 1 : 0);
  return [...L].sort((a, b) => grupo(a) - grupo(b) || (
    o === "atencao" ? b.r.urgencia - a.r.urgencia || a.r.fimProv.getTime() - b.r.fimProv.getTime()
    : o === "fim" ? a.r.fimProv.getTime() - b.r.fimProv.getTime()
    : o === "progresso" ? a.r.progresso - b.r.progresso
    : 0) || nome(a, b));
}

/* ------------------------------------------------------------------ o eixo do calendário */
export interface Eixo {
  ini: Date; fim: Date; dias: number;
  hoje: number;
  meses: { rot: string; ano: number; x: number }[];
  /** as segundas-feiras (fração do eixo) e o dia do mês */
  semanas: { x: number; dia: number }[];
}
/** O eixo comum a todas as obras: de `antes` semanas antes de hoje a `depois` semanas depois. */
export function eixoDoCalendario(agora = new Date(), antes = 2, depois = 16): Eixo {
  const h = meiaNoite(agora);
  const ini = new Date(h.getTime() - antes * 7 * DIA), fim = new Date(h.getTime() + depois * 7 * DIA);
  const dias = Math.round((fim.getTime() - ini.getTime()) / DIA);
  const xDe = (d: Date) => (d.getTime() - ini.getTime()) / (fim.getTime() - ini.getTime());
  const meses: Eixo["meses"] = [], semanas: Eixo["semanas"] = [];
  for (let k = 0; k <= dias; k++) {
    const d = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + k);
    if (d.getDate() === 1 || k === 0) meses.push({ rot: MESES[d.getMonth()] + (d.getMonth() === 0 || k === 0 ? ` ${d.getFullYear()}` : ""), ano: d.getFullYear(), x: xDe(d) });
    if (d.getDay() === 1) semanas.push({ x: xDe(d), dia: d.getDate() });
  }
  return { ini, fim, dias, hoje: xDe(h), meses, semanas };
}
/** A posição de uma data no eixo (fração; pode sair de 0..1). */
export const posicaoNoEixo = (e: Eixo, d: Date) => (d.getTime() - e.ini.getTime()) / (e.fim.getTime() - e.ini.getTime());
/** O segmento [a, b] cortado ao eixo, com se continua antes ou depois. Null se fica todo fora. */
export function segmento(e: Eixo, a: Date, b: Date): { x: number; w: number; antes: boolean; depois: boolean } | null {
  const xa = posicaoNoEixo(e, a), xb = posicaoNoEixo(e, b);
  if (xb <= 0 || xa >= 1 || xb <= xa) return null;
  const x = Math.max(0, xa), x2 = Math.min(1, xb);
  return { x, w: x2 - x, antes: xa < 0, depois: xb > 1 };
}
