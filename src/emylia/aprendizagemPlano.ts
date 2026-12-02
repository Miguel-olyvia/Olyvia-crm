// 2/12 (Rúben, 1050: «tudo o que está a ser alterado no plano tem de ser aprendido pela IA, para no futuro a IA fazer planos a partir do
// contrato bem feitos»). Além dos dias (aprendizagemMotor.ts), o motor aprende a forma do plano com o que os gestores mudam em cada obra:
//  · as microtarefas que juntam ou tiram de cada serviço (a lista da obra contra a do Catálogo);
//  · a preparação antes da demolição (preparacaoDemolicao.ts);
//  · os serviços que se repartem pelas divisões da casa (fica registado; ainda não se escolhem as divisões sozinho).
// Uma mudança de estrutura é uma decisão do gestor, não uma medida: vale logo com uma obra, desde que haja mais obras a favor do que contra
// (as obras em que o gestor mexeu na lista desse serviço e não fez o mesmo). O plano gerado do contrato nasce com as que valem
// (preparacaoObra.ts: planoDoOrcamento) e cada tarefa diz o que trouxe (Tarefa.licoes). Sem SQL: calcula-se dos negócios carregados.
import type { Estado, Negocio, Plano, Tarefa } from "./motor";
import { chaveDaTarefa } from "./aprendizagemMotor";
import { ID_AREA, listaMicro, type Micro } from "./microtarefas";
import { gruposParaJuntar, juntarServicos } from "./juntarServicos";
import { NOME_PREPARACAO, demolicoesSemPreparacao, eDaPreparacao, eDemolicao, ePreparacao, separarPreparacao } from "./preparacaoDemolicao";

export type TipoLicaoPlano = "preparacao" | "juntaMicro" | "tiraMicro" | "divisoes" | "juntaServicos";
export interface LicaoPlano {
  k: string; tipo: TipoLicaoPlano;
  /** o serviço (a chave da lição: aprendizagemMotor.chaveDaTarefa) e o nome dele */
  chave?: string; tarefa?: string;
  /** a microtarefa juntada ou tirada, com as horas (a média das obras) */
  micro?: string; h?: number;
  /** as obras que o ensinaram e as que fizeram o contrário */
  obras: number[]; contra: number;
  aplica: boolean;
  texto: string;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-PT");
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A lista do Catálogo para a tarefa (sem o que se mudou nesta obra). */
function listaDoCatalogo(t: Tarefa, S: Estado, p: Plano): Micro[] {
  const limpa: Tarefa = { ...t, micro: undefined, microMao: undefined, microFixa: undefined, microBase: undefined, areas: undefined, exec: undefined };
  try { return listaMicro(limpa, S, p); } catch { return []; }
}
/** A lista da obra, uma vez cada microtarefa (as das divisões são cópias da mesma). */
function listaDaObra(t: Tarefa): Micro[] {
  if (t.microBase?.length) return t.microBase;
  const vistos = new Set<number>(), L: Micro[] = [];
  for (const m of t.micro ?? []) { const b = m.id % ID_AREA; if (!vistos.has(b)) { vistos.add(b); L.push(m); } }
  return L;
}

/** O que os planos das obras ensinam sobre a forma do plano (menos `exceto`, a obra que se está a planear). */
export function aprenderPlanos(deals: readonly Negocio[], S: Estado, exceto?: number): LicaoPlano[] {
  const prep = { a: new Set<number>(), nome: NOME_PREPARACAO };
  const juntou = new Set<number>();
  const div = new Map<string, { tarefa: string; obras: Set<number> }>();
  // por serviço: as obras em que o gestor mexeu na lista e, por microtarefa, as que a juntaram ou tiraram
  const mexidas = new Map<string, Set<number>>();
  const juntas = new Map<string, { chave: string; tarefa: string; micro: string; obras: Set<number>; h: number[] }>();
  const tiradas = new Map<string, { chave: string; tarefa: string; micro: string; obras: Set<number> }>();
  for (const d of deals) {
    const p = d.obra?.plano;
    if (!p || d.id === exceto || d.perdido) continue;
    try {
      if (p.tasks.some(eDemolicao) && p.tasks.some(ePreparacao)) prep.a.add(d.id);
      if (p.tasks.some((t) => t.juntadas?.length)) juntou.add(d.id);
      for (const t of p.tasks) {
        if (t.corrige != null || ePreparacao(t)) continue;
        const chave = chaveDaTarefa(t);
        if (t.areas?.length) { const x = div.get(chave) ?? { tarefa: t.nome, obras: new Set<number>() }; x.obras.add(d.id); div.set(chave, x); }
        if (!t.microMao || t.interna) continue;
        const cat = listaDoCatalogo(t, S, p), obra = listaDaObra(t);
        if (!cat.length && !obra.length) continue;
        (mexidas.get(chave) ?? mexidas.set(chave, new Set()).get(chave)!).add(d.id);
        const C = new Set(cat.map((m) => norm(m.n))), O = new Set(obra.map((m) => norm(m.n)));
        for (const m of obra) if (!C.has(norm(m.n))) {
          const k = `${chave}|${norm(m.n)}`, x = juntas.get(k) ?? { chave, tarefa: t.nome, micro: m.n.trim(), obras: new Set<number>(), h: [] };
          x.obras.add(d.id); if ((m.h ?? 0) > 0) x.h.push(m.h!); juntas.set(k, x);
        }
        // as de preparação que saíram da demolição foram para a tarefa da preparação: não se tiraram
        for (const m of cat) if (!O.has(norm(m.n)) && !(eDemolicao(t) && eDaPreparacao(m))) {
          const k = `${chave}|${norm(m.n)}`, x = tiradas.get(k) ?? { chave, tarefa: t.nome, micro: m.n.trim(), obras: new Set<number>() };
          x.obras.add(d.id); tiradas.set(k, x);
        }
      }
    } catch { /* um plano estragado não para a aprendizagem */ }
  }
  const L: LicaoPlano[] = [];
  if (prep.a.size) L.push({ k: "preparacao", tipo: "preparacao", obras: [...prep.a], contra: 0, aplica: true,
    texto: "A demolição leva antes a «Preparação da obra» (delimitar a zona, proteger o chão, as paredes e as instalações)." });
  if (juntou.size) L.push({ k: "juntaServicos", tipo: "juntaServicos", obras: [...juntou], contra: 0, aplica: true,
    texto: "Os serviços do mesmo ofício com divisões («Eletricidade · cozinha», «Eletricidade · casa de banho») ficam numa tarefa com as divisões; o quadro, as horas do contrato e os outros serviços sem divisão vão como microtarefas." });
  for (const x of juntas.values()) {
    const contra = (mexidas.get(x.chave)?.size ?? 0) - x.obras.size;
    const h = x.h.length ? r2(x.h.reduce((a, b) => a + b, 0) / x.h.length) : undefined;
    L.push({ k: `j:${x.chave}|${norm(x.micro)}`, tipo: "juntaMicro", chave: x.chave, tarefa: x.tarefa, micro: x.micro, ...(h ? { h } : {}), obras: [...x.obras], contra,
      aplica: x.obras.size > contra, texto: `Em «${x.tarefa}» junta-se «${x.micro}».` });
  }
  for (const x of tiradas.values()) {
    const contra = (mexidas.get(x.chave)?.size ?? 0) - x.obras.size;
    L.push({ k: `t:${x.chave}|${norm(x.micro)}`, tipo: "tiraMicro", chave: x.chave, tarefa: x.tarefa, micro: x.micro, obras: [...x.obras], contra,
      aplica: x.obras.size > contra, texto: `Em «${x.tarefa}» tira-se «${x.micro}».` });
  }
  for (const [chave, x] of div) L.push({ k: `d:${chave}`, tipo: "divisoes", chave, tarefa: x.tarefa, obras: [...x.obras], contra: 0, aplica: false,
    texto: `«${x.tarefa}» reparte-se pelas divisões da casa (por agora escolhem-se no Gantt).` });
  return L.sort((a, b) => Number(b.aplica) - Number(a.aplica) || b.obras.length - a.obras.length);
}

const obrasTxt = (n: number) => `${n} ${n === 1 ? "obra" : "obras"}`;

/** O plano gerado com o que os planos anteriores ensinaram: as microtarefas de cada serviço e a preparação antes da demolição. */
export function aplicarLicoesPlano(p: Plano, S: Estado, L: readonly LicaoPlano[]): number {
  const valem = L.filter((x) => x.aplica);
  if (!valem.length) return 0;
  let n = 0;
  for (const t of p.tasks) {
    const chave = chaveDaTarefa(t);
    const J = valem.filter((x) => x.tipo === "juntaMicro" && x.chave === chave), T = valem.filter((x) => x.tipo === "tiraMicro" && x.chave === chave);
    if (!J.length && !T.length) continue;
    const base = listaMicro(t, S, p);
    const tira = new Set(T.map((x) => norm(x.micro!)));
    let lista = base.filter((m) => !tira.has(norm(m.n)));
    const tem = new Set(lista.map((m) => norm(m.n)));
    let id = Math.max(0, ...base.map((m) => m.id % ID_AREA));
    const novas = J.filter((x) => !tem.has(norm(x.micro!))).map((x): Micro => ({ id: ++id, n: x.micro!, ...(x.h ? { h: x.h } : {}) }));
    lista = [...lista, ...novas];
    const mudou = lista.length !== base.length || novas.length > 0;
    if (!mudou) continue;
    t.micro = lista; t.microFixa = true; t.microMao = true;
    const ditas = [...J.filter((x) => novas.some((m) => m.n === x.micro)), ...T.filter((x) => base.some((m) => norm(m.n) === norm(x.micro!)))];
    t.licoes = [...(t.licoes ?? []), ...ditas.map((x) => `${x.tipo === "juntaMicro" ? "Junta" : "Tira"} «${x.micro}» (${obrasTxt(x.obras.length)})`)];
    n++;
  }
  if (valem.some((x) => x.tipo === "juntaServicos")) {
    const ensinou = valem.find((x) => x.tipo === "juntaServicos")!;
    for (let k = 0; k < 40; k++) {
      const g = gruposParaJuntar(p)[0];
      if (!g) break;
      // ao gerar ainda não há índices guardados no plano: tirar é só tirar da lista
      const ti = juntarServicos(p, g, S, (q, i) => { q.tasks.splice(i, 1); return true; });
      if (ti == null) break;
      p.tasks[ti].licoes = [...(p.tasks[ti].licoes ?? []), `Serviços juntos por divisões (${obrasTxt(ensinou.obras.length)})`];
      n++;
    }
  }
  const prep = valem.find((x) => x.tipo === "preparacao");
  if (prep) {
    for (let k = 0; k < 20; k++) {
      const ti = demolicoesSemPreparacao(p)[0];
      if (ti == null) break;
      let lista: Micro[] = [];
      try { lista = listaMicro(p.tasks[ti], S, p); } catch { lista = []; }
      const np = separarPreparacao(p, ti, lista, { gerar: true });
      if (np == null) break;
      p.tasks[np].licoes = [`Antes da demolição (${obrasTxt(prep.obras.length)})`];
      n++;
    }
  }
  return n;
}
