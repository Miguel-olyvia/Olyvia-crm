// 2/12 (Rúben, 1050: «as demolições só acontecem quando existe o serviço de preparação, por isso tens de adicionar um serviço antes da
// demolição com a preparação, etc.»). A preparação da obra (delimitar a zona, proteger o chão, as paredes e as instalações, isolar o pó)
// é uma tarefa própria, logo antes da demolição: as microtarefas de preparação saem da demolição e vão para ela, com as horas delas (o
// valor do contrato não muda). Sem microtarefas de preparação na lista, vai uma preparação de base (15% das horas da demolição).
// O plano gerado do contrato já nasce assim (preparacaoObra.ts: planoDoOrcamento); num plano antigo, o gestor junta-a no painel da tarefa.
import { HORAS_DIA } from "./ganttOrcamento";
import { r2, type Plano, type Tarefa } from "./motor";
import type { ExecTarefa } from "./obraOps";
import { ID_AREA, type Micro } from "./microtarefas";
import { moverNaOrdem, tarefasDaFase } from "./ordemPlano";

export const NOME_PREPARACAO = "Preparação da obra";
export const PREPARACAO_PADRAO = ["Delimitação da zona de intervenção", "Proteção do pavimento existente", "Proteção de paredes, rodapés e portas",
  "Isolamento contra poeiras e ruído", "Proteção de instalações e equipamentos existentes"];
/** A parte das horas da demolição que vai para a preparação, quando a lista não diz as horas dela. */
const PARTE_PADRAO = 0.15;

const nomeDe = (t: Pick<Tarefa, "nome" | "nomeObra">) => (t.nomeObra || t.nome).trim();
export const ePreparacao = (t: Pick<Tarefa, "nome" | "nomeObra">): boolean => /^prepara[cç][ãa]o\b/i.test(nomeDe(t)) || /·\s*prepara[cç][ãa]o\b/i.test(nomeDe(t));
export const eDemolicao = (t: Pick<Tarefa, "nome" | "nomeObra">): boolean => /demoli/i.test(nomeDe(t)) && !ePreparacao(t);
/** Uma microtarefa de preparação (proteger, delimitar, isolar, preparar a área). */
export const eDaPreparacao = (m: Pick<Micro, "n">): boolean => /^(delimita|prote[cç]|isolamento|prepara[cç]|sinaliza)/i.test(m.n.trim());

/** Se a demolição `ti` já tem uma preparação na mesma fase. */
export function temPreparacao(p: Pick<Plano, "tasks">, ti: number): boolean {
  const t = p.tasks[ti];
  return !!t && p.tasks.some((x, j) => j !== ti && ePreparacao(x) && (x.fase ?? 1) === (t.fase ?? 1));
}
/** As demolições do plano sem a preparação antes. */
export const demolicoesSemPreparacao = (p: Pick<Plano, "tasks">): number[] => p.tasks.map((t, ti) => ti).filter((ti) => eDemolicao(p.tasks[ti]) && !temPreparacao(p, ti));

/**
 * Junta a preparação antes da demolição `ti` (devolve o índice dela; null se não há nada a fazer). `lista`: as microtarefas da demolição
 * (as que o Estúdio mostra). Numa demolição por começar, a demolição passa a começar quando a preparação acaba (e fica com os dias que
 * sobram, para o fim não mudar); numa já começada, as datas ficam e a preparação ocupa os primeiros dias.
 * 2/12 (1050: a preparação de uma demolição já começada ia para depois dela, porque o replaneamento a punha a seguir, com o mesmo técnico
 * ocupado): numa já começada, a preparação fez-se com ela (as microtarefas estavam lá), por isso fica no início dela e com o mesmo estado.
 */
export function separarPreparacao(p: Plano, ti: number, lista: readonly Micro[], opc?: { /** ao gerar o plano: entra no lugar da demolição (ainda não há índices guardados) */ gerar?: boolean }): number | null {
  const t = p.tasks[ti];
  if (!t || !eDemolicao(t) || temPreparacao(p, ti)) return null;
  const prep = lista.filter(eDaPreparacao), resto = lista.filter((m) => !eDaPreparacao(m));
  // a mesma preparação em várias divisões conta uma vez, com as horas somadas
  const porBase = new Map<number, Micro>();
  for (const m of prep) {
    const b = m.id % ID_AREA, x = porBase.get(b);
    if (x) { if (m.h != null) x.h = r2((x.h ?? 0) + m.h); continue; }
    const { area: _a, dia: _d, apos: _p, hBase: _h, ...limpa } = m;
    porBase.set(b, { ...limpa, id: b });
  }
  let micro = [...porBase.values()];
  let h = r2(micro.reduce((s, m) => s + (m.h ?? 0), 0));
  if (!(h > 0)) h = r2(Math.max(1, t.h * PARTE_PADRAO));
  if (!micro.length) micro = PREPARACAO_PADRAO.map((n, i) => ({ id: i + 1, n, h: r2(h / PREPARACAO_PADRAO.length) }));
  h = Math.min(h, Math.max(0.5, t.h - 0.5));
  const dur = Math.max(1, Math.ceil(h / HORAS_DIA - 1e-9));
  const P: Tarefa = { nome: NOME_PREPARACAO, svcs: [], dia: t.dia, dur, sk: t.sk, ...(t.perfilId ? { perfilId: t.perfilId } : {}), h: r2(h), tec: t.tec,
    fase: t.fase, mats: [], micro, microFixa: true, microMao: true, ...(t.ini != null ? { ini: t.ini, dias: dur } : {}) };
  if (t.exec) P.exec = execComADemolicao(t, micro);
  // a demolição fica sem a preparação (as horas dela passam para a tarefa nova)
  t.h = r2(Math.max(0.5, t.h - h));
  if (lista.length) { t.micro = resto; t.microFixa = true; t.microMao = true; }
  if (t.microBase) t.microBase = t.microBase.filter((m) => !eDaPreparacao(m));
  let np: number;
  if (opc?.gerar) { p.tasks.splice(ti, 0, P); np = ti; }
  else {
    p.tasks.push(P);
    np = p.tasks.length - 1;
    // na lista, logo antes da demolição
    const k = tarefasDaFase(p, P.fase ?? 1).indexOf(ti);
    if (k >= 0) moverNaOrdem(p, np, k);
  }
  if (!t.exec) {
    t.dia = P.dia + P.dur;
    t.dur = Math.max(1, t.dur - P.dur);
    if (t.ini != null) t.ini = r2(t.ini + P.dur);
    // ao gerar, a ordem vem pelas datas (as ligações à mão são só as do gestor)
    if (!opc?.gerar) t.deps = [...new Set([...(t.deps ?? []), np])];
  }
  return np;
}

/** A preparação de uma demolição já começada está feita (não se demole sem ela): por validar, ou validada com a demolição. */
function execComADemolicao(t: Tarefa, micro: readonly Micro[]): ExecTarefa {
  const e = t.exec!, ids = new Set(micro.map((m) => m.id));
  const passos = (e.passos ?? []).map((x) => x % ID_AREA).filter((x) => ids.has(x));
  return { estado: e.estado === "validada" ? "validada" : "feita", horas: 0, fotos: [], nota: "Feita com a demolição (as microtarefas estavam nela).",
    ...(e.feita ? { feita: e.feita } : {}), ...(e.validada ? { validada: e.validada } : {}), ...(passos.length ? { passos: [...new Set(passos)] } : {}) };
}

/** A preparação por começar que ficou depois de uma demolição já começada (o índice dela), para voltar ao início da demolição. */
export function preparacaoForaDoSitio(p: Pick<Plano, "tasks">, ti: number): number | null {
  const t = p.tasks[ti];
  if (!t || !eDemolicao(t) || !t.exec) return null;
  const k = p.tasks.findIndex((x, j) => j !== ti && ePreparacao(x) && (x.fase ?? 1) === (t.fase ?? 1) && !x.exec && x.dia > t.dia);
  return k >= 0 ? k : null;
}

/** Põe a preparação `k` no início da demolição já começada `ti`, com o estado dela. Devolve se mudou. */
export function alinharPreparacao(p: Plano, ti: number): boolean {
  const k = preparacaoForaDoSitio(p, ti);
  if (k == null) return false;
  const t = p.tasks[ti], P = p.tasks[k];
  P.dia = t.dia;
  if (P.ini != null || t.ini != null) { P.ini = t.ini; P.dias = P.dur; }
  delete P.antecipada;
  P.deps = (P.deps ?? []).filter((x) => x !== ti);
  if (!P.deps.length) delete P.deps;
  P.exec = execComADemolicao(t, P.micro ?? []);
  return true;
}
