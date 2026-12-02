// 2/12 (Rúben, 1050: «valida se há pontos a melhorar, temos de ser super flexíveis: tarefas, divisões, microtarefas, técnicos»). O que se
// juntou também se separa, e o trabalho anda de um sítio para outro sem refazer nada:
//  · uma divisão sai da tarefa para uma tarefa própria (com as microtarefas, as horas e os dias dela);
//  · uma microtarefa passa para outra tarefa, ou para uma tarefa nova só com ela.
// As horas andam com o trabalho (a soma do plano fica igual); os serviços e o orçamento ficam na tarefa de origem (o contrato não muda).
import { HORAS_DIA } from "./ganttOrcamento";
import { r2, type Plano, type Tarefa } from "./motor";
import { ID_AREA, fixarMicro, type Micro } from "./microtarefas";
import type { Estado } from "./motor";
import { moverNaOrdem, tarefasDaFase } from "./ordemPlano";
import { nomeCurtoTarefa } from "./estudioObra/planoVivo";

const acabada = (t: Tarefa) => t.exec?.estado === "feita" || t.exec?.estado === "validada";
const marcadas = (t: Tarefa) => new Set(t.exec?.passos ?? []);
const diasPelasHoras = (h: number) => Math.max(1, Math.ceil(h / HORAS_DIA - 1e-9));

/** Põe a tarefa nova `np` logo a seguir a `ti` na lista da fase. */
function aSeguir(p: Plano, ti: number, np: number) {
  const k = tarefasDaFase(p, p.tasks[np].fase ?? 1).indexOf(ti);
  if (k >= 0) moverNaOrdem(p, np, k + 1);
}

/** Se a divisão `area` da tarefa `ti` pode sair para uma tarefa própria (e porque não). */
export function porqueNaoSepara(p: Pick<Plano, "tasks">, ti: number, area: string): string | null {
  const t = p.tasks[ti];
  if (!t) return "A tarefa já não existe.";
  if (acabada(t)) return "A tarefa já está feita.";
  if ((t.areas?.length ?? 0) < 2) return "Só tem esta divisão.";
  if (!t.areas!.some((a) => a.nome === area)) return "Esta divisão já não está na tarefa.";
  const M = marcadas(t);
  if ((t.micro ?? []).some((m) => m.area === area && M.has(m.id))) return "O técnico já marcou microtarefas desta divisão.";
  return null;
}

/** A divisão `area` sai da tarefa `ti` para uma tarefa própria, logo a seguir. Devolve o índice da tarefa nova (ou null). */
export function separarDivisao(p: Plano, ti: number, area: string): number | null {
  if (porqueNaoSepara(p, ti, area)) return null;
  const t = p.tasks[ti], a = t.areas!.find((x) => x.nome === area)!;
  const minhas = (t.micro ?? []).filter((m) => m.area === area);
  const hMicro = r2(minhas.reduce((s, m) => s + (m.h ?? 0), 0));
  const h = r2(Math.min(Math.max(0.5, t.h - 0.5), hMicro > 0 ? hMicro : a.h != null && a.h > 0 ? a.h : t.h / t.areas!.length));
  const dur = Math.max(1, Math.round(a.dias ?? diasPelasHoras(h)));
  const nome = nomeCurtoTarefa(t.nomeObra || t.nome);
  const P: Tarefa = {
    nome: t.nome, nomeObra: nome, svcs: [], sk: t.sk, ...(t.perfilId ? { perfilId: t.perfilId } : {}), tec: t.tec, fase: t.fase, mats: [],
    dia: t.dia + Math.max(0, Math.round(a.de ?? 0)), dur, h,
    areas: [{ ...a, de: 0, dias: dur }], micro: minhas.map((m) => ({ ...m })), microFixa: true, microMao: true,
    ...(t.microBase ? { microBase: t.microBase.map((m) => ({ ...m })) } : {}), ...(t.deps?.length ? { deps: [...t.deps] } : {}),
    separadaDe: nome,
  };
  // a tarefa de origem fica sem a divisão (as horas e os dias dela vão com ela)
  t.areas = t.areas!.filter((x) => x.nome !== area);
  t.micro = (t.micro ?? []).filter((m) => m.area !== area);
  t.h = r2(Math.max(0.5, t.h - h));
  if (!t.exec) t.dur = Math.max(1, t.dur - dur);
  p.tasks.push(P);
  const np = p.tasks.length - 1;
  aSeguir(p, ti, np);
  return np;
}

/** A microtarefa `id` da tarefa `de` passa para a tarefa `para` (ou, com «nova», para uma tarefa nova só com ela, logo a seguir).
 *  Devolve o índice da tarefa onde ficou (ou null). */
export function passarMicro(p: Plano, de: number, id: number, para: number | "nova", S?: Estado | null): number | null {
  const t = p.tasks[de];
  if (!t || acabada(t) || para === de) return null;
  const L = fixarMicro(t, S, p);
  const i = L.findIndex((m) => m.id === id);
  if (i < 0 || marcadas(t).has(id)) return null;
  const m = L[i];
  const { area: _a, dia: _d, apos: _p, ...limpa } = m;
  const h = m.h ?? 0;
  if (para === "nova") {
    const P: Tarefa = {
      nome: m.n, nomeObra: m.n, svcs: [], sk: t.sk, ...(t.perfilId ? { perfilId: t.perfilId } : {}), tec: m.tecs?.[0] ?? t.tec, fase: t.fase, mats: [],
      dia: t.dia, dur: diasPelasHoras(h || 1), h: r2(h || 1), micro: [{ ...limpa, id: 1 }], microFixa: true, microMao: true, separadaDe: nomeCurtoTarefa(t.nomeObra || t.nome),
    };
    L.splice(i, 1);
    t.micro = L; t.microMao = true;
    if (h > 0) t.h = r2(Math.max(0.5, t.h - h));
    for (const x of L) if (x.apos?.includes(id)) { x.apos = x.apos.filter((y) => y !== id); if (!x.apos.length) delete x.apos; }
    p.tasks.push(P);
    const np = p.tasks.length - 1;
    aSeguir(p, de, np);
    return np;
  }
  const u = p.tasks[para];
  if (!u || acabada(u)) return null;
  const Lu = fixarMicro(u, S, p);
  const novoId = Math.max(0, ...Lu.map((x) => x.id % ID_AREA), ...(u.exec?.passos ?? []).map((x) => x % ID_AREA)) + 1;
  Lu.push({ ...limpa, id: novoId });
  u.micro = Lu; u.microMao = true;
  L.splice(i, 1);
  t.micro = L; t.microMao = true;
  for (const x of L) if (x.apos?.includes(id)) { x.apos = x.apos.filter((y) => y !== id); if (!x.apos.length) delete x.apos; }
  if (h > 0) {
    t.h = r2(Math.max(0.5, t.h - h));
    u.h = r2(u.h + h);
    if (!u.exec) u.dur = Math.max(u.dur, diasPelasHoras(u.h));
  }
  return para;
}

/** As tarefas para onde uma microtarefa de `de` pode ir (as por acabar), as da mesma fase primeiro. */
export function destinosDaMicro(p: Pick<Plano, "tasks">, de: number): number[] {
  const f = p.tasks[de]?.fase ?? 1;
  return p.tasks.map((_, k) => k).filter((k) => k !== de && !acabada(p.tasks[k]))
    .sort((a, b) => Number((p.tasks[b].fase ?? 1) === f) - Number((p.tasks[a].fase ?? 1) === f) || (p.tasks[a].fase ?? 1) - (p.tasks[b].fase ?? 1) || p.tasks[a].dia - p.tasks[b].dia);
}

export type { Micro };
