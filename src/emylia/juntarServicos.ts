// 2/12 (Rúben, 1050: «todas as tarefas que têm casa de banho, cozinha, etc., podem ser agrupadas, e usávamos a estrutura de divisões para
// organizar melhor as tarefas»; «reduzir ao máximo estas rows de serviços»; «a linha "Eletricista" veio do contrato, mas enquanto tarefa
// não existe»; «não assim: como na demolição»). Os serviços do mesmo ofício numa fase, quando há divisões no nome («Eletricidade · casa de
// banho comum», «Eletricidade · cozinha»), passam a uma tarefa só, como a Demolição: uma divisão da casa por serviço de divisão (com as
// horas, os dias e as microtarefas dele) e os serviços sem divisão do mesmo ofício (o quadro elétrico, as horas de eletricista do
// contrato, as tomadas) como microtarefas dela. Os serviços, as horas e os materiais do contrato ficam todos na tarefa (o orçamento não
// muda). As tarefas já começadas ficam como estão.
import type { AreaTarefa, Estado, Plano, Tarefa } from "./motor";
import { HORAS_DIA } from "./ganttOrcamento";
import { ID_AREA, listaMicro, type Micro } from "./microtarefas";
import { divisaoNoNome } from "./divisoesNegocio";
import { oficioDaTarefa } from "./preparacaoObra";
import { nomeCurtoTarefa } from "./estudioObra/planoVivo";
import { ePreparacao, eDemolicao } from "./preparacaoDemolicao";

const r2 = (n: number) => Math.round(n * 100) / 100;

/** O nome do ofício como família de serviços («Eletricista» → «Eletricidade»). */
export function familiaDe(sk: string): string {
  const x = sk.trim().toLowerCase();
  const M: [RegExp, string][] = [[/eletric/, "Eletricidade"], [/canaliz/, "Canalização"], [/pedreir|alvenar|constru/, "Construção civil"], [/pint/, "Pintura"],
    [/ladrilh|azulej|revest/, "Revestimentos"], [/carpint|marcen/, "Carpintaria"], [/serralh/, "Serralharia"], [/pladur|gesso|tet/, "Tetos e pladur"],
    [/demoli/, "Demolição"], [/climat|ar condic|avac/, "Climatização"], [/vidr/, "Vidros"], [/limpez/, "Limpeza"], [/mont/, "Montagem"]];
  const m = M.find(([r]) => r.test(x));
  return m ? m[1] : sk.charAt(0).toLocaleUpperCase("pt-PT") + sk.slice(1);
}
const maiuscula = (s: string) => s.charAt(0).toLocaleUpperCase("pt-PT") + s.slice(1);
/** A divisão da casa no nome do serviço («MO Modelo … - Cozinha · eletricidade» → «Cozinha»). */
export const divisaoDoServico = (t: Pick<Tarefa, "nome">): string | null => { const x = divisaoNoNome(t.nome); return x ? maiuscula(x.toLocaleLowerCase("pt-PT")) : null; };
// 8/12 (Rúben: «refaz como na Schroeder»): a demolição também se junta (na 1050 ficou UMA «Demolição e remoção» com as divisões e a
// demolição de parede lá dentro); a preparação continua à parte, antes dela
const juntavel = (t: Tarefa) => !t.exec && t.corrige == null && !t.interna && !t.separadaDe && !ePreparacao(t) && !t.areas?.length;

/** Os grupos que se podem juntar: por fase e ofício, com pelo menos dois serviços e um deles de uma divisão. As demolições de uma fase
 *  juntam-se sempre numa (8/12, 1050), com ou sem divisão no nome. Índices no plano. */
export function gruposParaJuntar(p: Pick<Plano, "tasks">): number[][] {
  const G = new Map<string, number[]>();
  p.tasks.forEach((t, ti) => {
    if (!juntavel(t)) return;
    const k = eDemolicao(t) ? `${t.fase ?? 1}|demolição` : `${t.fase ?? 1}|${oficioDaTarefa(t)}`;
    G.set(k, [...(G.get(k) ?? []), ti]);
  });
  return [...G.values()].filter((L) => L.length >= 2 && (L.some((ti) => !!divisaoDoServico(p.tasks[ti])) || L.every((ti) => eDemolicao(p.tasks[ti]))))
    .map((L) => [...L].sort((a, b) => p.tasks[a].dia - p.tasks[b].dia || a - b));
}
const normNome = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
/** 8/12 (1054: «Instalação de Ventaxia WC» e «Levantamento de Sanitários» duas vezes, uma por casa de banho): o mesmo serviço, sem
 *  divisão no nome, repetido na mesma fase. Índices no plano. */
export function repetidosParaJuntar(p: Pick<Plano, "tasks">): number[][] {
  const G = new Map<string, number[]>();
  p.tasks.forEach((t, ti) => {
    if (!juntavel(t) || eDemolicao(t) || divisaoDoServico(t)) return;
    const k = `${t.fase ?? 1}|${normNome(t.nome)}`;
    G.set(k, [...(G.get(k) ?? []), ti]);
  });
  return [...G.values()].filter((L) => L.length >= 2).map((L) => [...L].sort((a, b) => p.tasks[a].dia - p.tasks[b].dia || a - b));
}
/** As tarefas `sai` saem do plano; quem esperava por elas passa a esperar pela `bi`. Devolve o índice novo da `bi`. */
function tirarParaJunta(p: Plano, bi: number, sai: readonly number[], tirar: (p: Plano, ti: number) => boolean): number {
  for (const t of p.tasks) if (t.deps?.some((x) => sai.includes(x))) t.deps = [...new Set(t.deps.map((x) => (sai.includes(x) ? bi : x)))].filter((x) => x !== p.tasks.indexOf(t));
  let nb = bi;
  for (const ti of [...sai].sort((x, y) => y - x)) { if (tirar(p, ti) && ti < nb) nb--; }
  return nb;
}
/** Junta o mesmo serviço repetido (`repetidosParaJuntar`) numa tarefa: as horas e os dias somam-se, as microtarefas valem para todas
 *  as vezes (as horas multiplicadas) e o nome diz quantas são («Instalação de Ventaxia WC (×2)»). Devolve o índice da tarefa. */
export function juntarRepetidos(p: Plano, tis: readonly number[], S: Estado, tirar: (p: Plano, ti: number) => boolean): number | null {
  const L = [...new Set(tis)].filter((ti) => p.tasks[ti] && juntavel(p.tasks[ti]));
  if (L.length < 2) return null;
  const T = L.map((ti) => p.tasks[ti]);
  const bi = L[0], b = p.tasks[bi], n = T.length;
  let M: Micro[] = [];
  try { M = listaMicro(b, S, p); } catch { M = []; }
  const h0 = b.h ?? 0, h = r2(T.reduce((a, t) => a + (t.h ?? 0), 0)), f = h0 > 0 ? h / h0 : n;
  b.nomeObra = `${b.nomeObra || b.nome} (×${n})`;
  b.svcs = [...new Set(T.flatMap((t) => t.svcs ?? []))];
  b.h = h; b.dia = Math.min(...T.map((t) => t.dia));
  b.mats = T.flatMap((t) => t.mats ?? []);
  if (M.length) { b.micro = M.map(({ area: _a, dia: _d, apos: _p, hBase: _h, ...m }) => ({ ...m, ...(m.h != null ? { h: r2(m.h * f) } : {}) })); b.microFixa = true; b.microMao = true; }
  b.juntadas = T.map((t) => t.nomeObra && t !== b ? t.nomeObra : t.nome);
  // dura o que tem (as horas a 8 por dia), não a soma dos dias de cada vez: duas sanitas de 0,9 h são 1 dia, não 2 (como «Arrumar»)
  b.dur = M.length ? diasDaJunta(b) : Math.max(1, Math.ceil(h / HORAS_DIA - 1e-9));
  delete b.ini; delete b.dias;
  return tirarParaJunta(p, bi, L.slice(1), tirar);
}

/** As divisões umas a seguir às outras, pela ordem em que começavam. */
function seguidas(areas: AreaTarefa[]): void {
  let c = 0;
  for (const a of [...areas].sort((x, y) => (x.de ?? 0) - (y.de ?? 0))) { a.de = c; c += Math.max(1, a.dias ?? 1); }
}
/** Os dias de uma tarefa junta pelo que tem: as divisões seguidas e as horas das microtarefas sem divisão. */
function diasDaJunta(t: Tarefa): number {
  const areas = (t.areas ?? []).reduce((s, a) => s + Math.max(1, a.dias ?? 1), 0);
  const soltas = (t.micro ?? []).filter((m) => !m.area).reduce((s, m) => s + (m.h ?? 0), 0);
  return Math.max(1, areas + Math.ceil(soltas / HORAS_DIA - 1e-9));
}
/** As tarefas juntas antes de 2/12 (do primeiro ao último serviço) que duram mais do que o que têm, e ainda não começaram. */
export const juntasPorArrumar = (p: Pick<Plano, "tasks">): number[] =>
  p.tasks.map((t, ti) => ti).filter((ti) => { const t = p.tasks[ti]; return !!t.juntadas?.length && !t.exec && t.dur > diasDaJunta(t); });
/** Arruma as tarefas juntas de `juntasPorArrumar`: duram o que têm e as divisões seguem-se. Devolve os índices. */
export function arrumarJuntas(p: Plano): number[] {
  const L = juntasPorArrumar(p);
  for (const ti of L) { const t = p.tasks[ti]; if (t.areas?.length) seguidas(t.areas); t.dur = diasDaJunta(t); }
  return L;
}

/** O que fica de um grupo de `gruposParaJuntar`: o nome da tarefa junta e as divisões. */
export function resumoDoGrupo(p: Pick<Plano, "tasks">, g: readonly number[]): { nome: string; divisoes: string[] } {
  const T = g.map((ti) => p.tasks[ti]).filter(Boolean);
  return { nome: nomeJunto(T), divisoes: [...new Set(T.map((t) => divisaoDoServico(t)).filter((x): x is string => !!x))] };
}
/** O nome da tarefa junta: o do serviço, se as divisões têm todas o mesmo («Eletricidade»); senão, o do ofício («Canalização»). */
function nomeJunto(T: readonly Tarefa[]): string {
  // 8/12: as demolições juntas chamam-se como na 1050
  if (T.every((t) => eDemolicao(t))) return "Demolição e remoção";
  const comDiv = T.filter((t) => divisaoDoServico(t)).map((t) => nomeCurtoTarefa(t.nome));
  // 2/12 (Rúben, 1050: «aqui estás a dizer montagem, mas são móveis»): a montagem das divisões é a dos móveis (as louças e os toalheiros
  // são tarefas próprias)
  if (comDiv.some((n) => /m[óo]ve(l|is)/i.test(n)) || (comDiv.length && comDiv.every((n) => /^montagem$/i.test(n)))) return "Móveis";
  return comDiv.length && comDiv.every((n) => n === comDiv[0]) ? comDiv[0] : familiaDe(T[0].sk);
}

/**
 * Junta as tarefas `tis` (as de `gruposParaJuntar`) na primeira com divisão. Devolve o índice da tarefa junta, já com as outras tiradas
 * (os índices guardados no plano andam: dependências, correções). `tirar` tira uma tarefa do plano pelo índice (tarefasValidador.tirarTarefa).
 */
export function juntarServicos(p: Plano, tis: readonly number[], S: Estado, tirar: (p: Plano, ti: number) => boolean): number | null {
  const L = [...new Set(tis)].filter((ti) => p.tasks[ti] && juntavel(p.tasks[ti]));
  if (L.length < 2) return null;
  const T = L.map((ti) => p.tasks[ti]);
  const bi = L.find((ti) => !!divisaoDoServico(p.tasks[ti])) ?? L[0], b = p.tasks[bi];
  const dia = Math.min(...T.map((t) => t.dia));
  const lista = (t: Tarefa): Micro[] => { try { return listaMicro(t, S, p); } catch { return []; } };
  const areas: AreaTarefa[] = [], micro: Micro[] = [], soltas: Micro[] = [];
  let base: Micro[] | null = null;
  for (const t of T) {
    const div = divisaoDoServico(t), quem = t.tec && t.tec !== b.tec ? { tecs: [t.tec] } : {};
    const M = lista(t).map(({ area: _a, dia: _d, apos: _p, hBase: _h, ...m }) => ({ ...m, ...quem }));
    if (div) {
      // 8/12 (1054: duas «Casa de Banho Comum» iguais no contrato): o mesmo serviço outra vez na mesma divisão é outra divisão
      // («Casa de Banho Comum 2»), para as microtarefas não se misturarem
      // 9/12 (1057, com as divisões das plantas): só o «MO Modelo» repetido é outra divisão; dois serviços com o mesmo nome na mesma
      // divisão (o revestimento da parede e o do chão) são a mesma divisão
      const iguais = /^(mo|m[ãa]o de obra) modelo/i.test(t.nome.trim()) ? T.slice(0, T.indexOf(t)).filter((x) => normNome(x.nome) === normNome(t.nome)).length : 0;
      const nomeDiv = iguais ? `${div} ${iguais + 1}` : div;
      let a = areas.find((x) => x.nome === nomeDiv);
      if (!a) { a = { nome: nomeDiv, k: areas.length, h: 0, de: t.dia - dia, dias: Math.max(1, t.dur) }; areas.push(a); }
      else { const ini = Math.min(a.de!, t.dia - dia), f = Math.max(a.de! + a.dias!, t.dia - dia + Math.max(1, t.dur)); a.de = ini; a.dias = f - ini; }
      a.h = r2((a.h ?? 0) + (t.h ?? 0));
      const daqui = M.length ? M : [{ id: 1, n: nomeCurtoTarefa(t.nome), ...(t.h ? { h: r2(t.h) } : {}), ...quem }];
      const ja = micro.filter((m) => m.area === nomeDiv).length;
      daqui.forEach((m, i) => micro.push({ ...m, id: ja + i + 1 + ID_AREA * a!.k!, area: nomeDiv }));
      if (!base) base = daqui.map((m, i) => { const { tecs: _t, ...x } = m; return { ...x, id: i + 1 }; });
    } else {
      // um serviço sem divisão (o quadro, as horas do contrato) é uma microtarefa da tarefa, com os passos dele nos pontos
      const n = /\s(v|p)\/\s?hora$/i.test(t.nome) ? `Horas de ${nomeCurtoTarefa(t.nome).toLocaleLowerCase("pt-PT")} (do contrato)` : nomeCurtoTarefa(t.nome);
      soltas.push({ id: 0, n, ...(t.h ? { h: r2(t.h) } : {}), ...(M.length > 1 ? { det: M.map((m) => m.n).slice(0, 30) } : {}), ...quem });
    }
  }
  const maxB = Math.max(0, ...(base ?? []).map((m) => m.id));
  soltas.forEach((m, i) => { m.id = maxB + 1 + i; });
  const h = r2(T.reduce((a, t) => a + (t.h ?? 0), 0));
  // 2/12 (1050: juntar pôs a obra 21 dias úteis mais longa): a tarefa junta dura o que os serviços duravam com o mesmo técnico (somados),
  // não do primeiro ao último (o técnico ficava preso nos dias do meio e as outras tarefas dele iam para depois); as divisões seguem-se
  const porTec = new Map<string, number>();
  for (const t of T) porTec.set(t.tec ?? "", (porTec.get(t.tec ?? "") ?? 0) + Math.max(1, t.dur));
  seguidas(areas);
  const juntadas = T.map((t) => t.nomeObra || t.nome);
  // a tarefa junta (a da primeira divisão): os serviços, as horas e os materiais de todas
  b.nomeObra = nomeJunto(T);
  b.svcs = [...new Set(T.flatMap((t) => t.svcs ?? []))];
  b.h = h; b.dia = dia; b.dur = Math.max(1, ...porTec.values());
  b.mats = T.flatMap((t) => t.mats ?? []);
  b.areas = areas;
  b.micro = [...micro, ...soltas];
  if (base) b.microBase = [...base]; else delete b.microBase;
  b.microFixa = true; b.microMao = true;
  b.juntadas = juntadas;
  delete b.ini; delete b.dias;
  // as outras saem; quem esperava por elas passa a esperar pela junta
  return tirarParaJunta(p, bi, L.filter((ti) => ti !== bi), tirar);
}
