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
const juntavel = (t: Tarefa) => !t.exec && t.corrige == null && !t.interna && !ePreparacao(t) && !eDemolicao(t) && !t.areas?.length;

/** Os grupos que se podem juntar: por fase e ofício, com pelo menos dois serviços e um deles de uma divisão. Índices no plano. */
export function gruposParaJuntar(p: Pick<Plano, "tasks">): number[][] {
  const G = new Map<string, number[]>();
  p.tasks.forEach((t, ti) => {
    if (!juntavel(t)) return;
    const k = `${t.fase ?? 1}|${oficioDaTarefa(t)}`;
    G.set(k, [...(G.get(k) ?? []), ti]);
  });
  return [...G.values()].filter((L) => L.length >= 2 && L.some((ti) => !!divisaoDoServico(p.tasks[ti])))
    .map((L) => [...L].sort((a, b) => p.tasks[a].dia - p.tasks[b].dia || a - b));
}

/** O nome da tarefa junta: o do serviço, se as divisões têm todas o mesmo («Eletricidade»); senão, o do ofício («Canalização»). */
function nomeJunto(T: readonly Tarefa[]): string {
  const comDiv = T.filter((t) => divisaoDoServico(t)).map((t) => nomeCurtoTarefa(t.nome));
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
  const dia = Math.min(...T.map((t) => t.dia)), fim = Math.max(...T.map((t) => t.dia + Math.max(1, t.dur)));
  const lista = (t: Tarefa): Micro[] => { try { return listaMicro(t, S, p); } catch { return []; } };
  const areas: AreaTarefa[] = [], micro: Micro[] = [], soltas: Micro[] = [];
  let base: Micro[] | null = null;
  for (const t of T) {
    const div = divisaoDoServico(t), quem = t.tec && t.tec !== b.tec ? { tecs: [t.tec] } : {};
    const M = lista(t).map(({ area: _a, dia: _d, apos: _p, hBase: _h, ...m }) => ({ ...m, ...quem }));
    if (div) {
      let a = areas.find((x) => x.nome === div);
      if (!a) { a = { nome: div, k: areas.length, h: 0, de: t.dia - dia, dias: Math.max(1, t.dur) }; areas.push(a); }
      else { const ini = Math.min(a.de!, t.dia - dia), f = Math.max(a.de! + a.dias!, t.dia - dia + Math.max(1, t.dur)); a.de = ini; a.dias = f - ini; }
      a.h = r2((a.h ?? 0) + (t.h ?? 0));
      const daqui = M.length ? M : [{ id: 1, n: nomeCurtoTarefa(t.nome), ...(t.h ? { h: r2(t.h) } : {}), ...quem }];
      const ja = micro.filter((m) => m.area === div).length;
      daqui.forEach((m, i) => micro.push({ ...m, id: ja + i + 1 + ID_AREA * a!.k!, area: div }));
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
  const juntadas = T.map((t) => t.nomeObra || t.nome);
  // a tarefa junta (a da primeira divisão): os serviços, as horas e os materiais de todas
  b.nomeObra = nomeJunto(T);
  b.svcs = [...new Set(T.flatMap((t) => t.svcs ?? []))];
  b.h = h; b.dia = dia; b.dur = Math.max(1, fim - dia, Math.ceil(h / HORAS_DIA / Math.max(1, new Set(T.map((t) => t.tec).filter(Boolean)).size) - 1e-9));
  b.mats = T.flatMap((t) => t.mats ?? []);
  b.areas = areas;
  b.micro = [...micro, ...soltas];
  if (base) b.microBase = [...base]; else delete b.microBase;
  b.microFixa = true; b.microMao = true;
  b.juntadas = juntadas;
  delete b.ini; delete b.dias;
  // as outras saem; quem esperava por elas passa a esperar pela junta
  const sai = L.filter((ti) => ti !== bi);
  for (const t of p.tasks) if (t.deps?.some((x) => sai.includes(x))) t.deps = [...new Set(t.deps.map((x) => (sai.includes(x) ? bi : x)))].filter((x) => x !== p.tasks.indexOf(t));
  let nb = bi;
  for (const ti of [...sai].sort((x, y) => y - x)) { if (tirar(p, ti) && ti < nb) nb--; }
  return nb;
}
