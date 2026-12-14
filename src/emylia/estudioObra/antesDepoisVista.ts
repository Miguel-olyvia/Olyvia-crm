// 14/12 (Rúben: «O plano gerado e o validado» também numa secção que abre e fecha, e a tabela tem de caber). O que o ecrã precisa para
// mostrar as diferenças entre o plano gerado e o validado: um resumo curto para o título e as mudanças juntas por tarefa, com o nome
// curto do plano (o nome inteiro do orçamento fica na dica).
// 14/12 (Rúben: «bem formatado, como a Aprendizagem nova»): os números em cartões, cada mudança com a etiqueta do tipo e a diferença à
// vista («0,72 h → 1,5 h  +0,78 h»), números à portuguesa, o início em data, e nas microtarefas o que se acrescentou, tirou ou mudou.
import type { Diferenca, TipoDiferenca } from "../planoAntesDepois";
import type { Micro } from "../microtarefas";
import { divisaoDaTarefa, nomeCurtoTarefa } from "./planoVivo";

const CURTO: Record<TipoDiferenca, [string, string]> = {
  juntada: ["tarefa juntada", "tarefas juntadas"], tirada: ["tarefa tirada", "tarefas tiradas"], tecnico: ["técnico", "técnicos"],
  inicio: ["início", "inícios"], duracao: ["duração", "durações"], horas: ["horas", "horas"], ordem: ["lugar", "lugares"],
  fase: ["fase", "fases"], microtarefas: ["microtarefas", "microtarefas"],
};
/** A ordem dos números no topo. */
const ORDEM: TipoDiferenca[] = ["inicio", "duracao", "horas", "microtarefas", "tecnico", "fase", "ordem", "juntada", "tirada"];

/** «31 mudanças · 2 durações · 7 horas · 13 inícios · 9 microtarefas». */
export function resumoCurto(l: Diferenca[]): string {
  if (!l.length) return "sem mudanças ao plano gerado";
  return [`${l.length} ${l.length === 1 ? "mudança" : "mudanças"}`, ...numerosDe(l).slice(1).map((n) => `${n.v} ${n.rot}`)].join(" · ");
}

/** Os números do topo: o total e cada tipo que aparece. */
export function numerosDe(l: Diferenca[]): { v: number; rot: string }[] {
  const c = new Map<TipoDiferenca, number>();
  for (const x of l) c.set(x.tipo, (c.get(x.tipo) ?? 0) + 1);
  return [{ v: l.length, rot: l.length === 1 ? "mudança" : "mudanças" },
    ...ORDEM.filter((t) => c.has(t)).map((t) => ({ v: c.get(t)!, rot: CURTO[t][c.get(t) === 1 ? 0 : 1] }))];
}

export interface GrupoTarefa {
  /** o nome inteiro (do orçamento), para a dica */ nome: string;
  /** o nome curto, como no plano («Canalização», com a divisão quando há mais do que uma) */ curto: string;
  /** o nome curto repete-se noutra tarefa: o nome inteiro vai numa linha pequena por baixo */ repetido: boolean;
  mudancas: Diferenca[];
}

/** As mudanças juntas por tarefa, pela ordem em que aparecem. */
export function porTarefa(l: Diferenca[]): GrupoTarefa[] {
  const m = new Map<string, Diferenca[]>();
  for (const x of l) { const g = m.get(x.tarefa); if (g) g.push(x); else m.set(x.tarefa, [x]); }
  const divs = new Set<string>();
  for (const n of m.keys()) { const d = divisaoDaTarefa(n); if (d) divs.add(d.toLocaleLowerCase("pt-PT")); }
  const G = [...m].map(([nome, mudancas]) => {
    const c = nomeCurtoTarefa(nome), d = divisaoDaTarefa(nome);
    return { nome, curto: d && divs.size > 1 ? `${c} · ${d.toLocaleLowerCase("pt-PT")}` : c, repetido: false, mudancas };
  });
  const vezes = new Map<string, number>();
  for (const g of G) vezes.set(g.curto, (vezes.get(g.curto) ?? 0) + 1);
  for (const g of G) g.repetido = (vezes.get(g.curto) ?? 0) > 1;
  return G;
}

/* ------------------------------------------------------------------ números à portuguesa e a diferença à vista */
/** «0.72 h» → «0,72 h». */
export const ptNum = (s: string): string => s.replace(/(\d)\.(\d)/g, "$1,$2");
const numDe = (s?: string): number | null => { const m = /-?\d+(?:[.,]\d+)?/.exec(s ?? ""); return m ? Number(m[0].replace(",", ".")) : null; };
const fmt = (n: number) => n.toLocaleString("pt-PT", { maximumFractionDigits: 2 });
const comSinal = (n: number) => `${n > 0 ? "+" : "−"}${fmt(Math.abs(n))}`;
const diasTxt = (n: number) => `${fmt(n)} ${n === 1 ? "dia" : "dias"}`;

/** Uma mudança pronta a mostrar: a etiqueta, o gerado, o validado e a diferença. */
export interface LinhaMudanca { tipo: TipoDiferenca; antes?: string; depois?: string; dif?: string; tom?: "sobe" | "desce" }

/** `data`: o dia do plano (0 = o primeiro) por extenso («qui, 10 dez»); sem ela fica «dia 20». */
export function linhaDe(x: Diferenca, data?: (k: number) => string | null): LinhaMudanca {
  const a = numDe(x.antes), b = numDe(x.depois);
  const base: LinhaMudanca = { tipo: x.tipo, ...(x.antes != null ? { antes: ptNum(x.antes) } : {}), ...(x.depois != null ? { depois: ptNum(x.depois) } : {}) };
  if (a == null || b == null || a === b) return base;
  const d = Math.round((b - a) * 100) / 100, tom = d > 0 ? "sobe" as const : "desce" as const;
  if (x.tipo === "horas") return { ...base, dif: `${comSinal(d)} h`, tom };
  if (x.tipo === "duracao") return { ...base, dif: `${comSinal(d)} ${Math.abs(d) === 1 ? "dia" : "dias"}`, tom };
  if (x.tipo === "inicio") {
    const em = (k: number) => data?.(k - 1) ?? `dia ${k}`;
    // os dias do plano são de trabalho: com as datas à vista (e um feriado ou um fim de semana pelo meio), diz-se «útil»
    const n = Math.abs(d), uteis = data ? ` ${n === 1 ? "útil" : "úteis"}` : "";
    return { ...base, antes: em(a), depois: em(b), dif: `${fmt(n)} ${n === 1 ? "dia" : "dias"}${uteis} ${d > 0 ? "mais tarde" : "mais cedo"}`, tom };
  }
  if (x.tipo === "microtarefas") return { ...base, dif: comSinal(d), tom };
  return base;
}

/* ------------------------------------------------------------------ as microtarefas: o que se acrescentou, tirou ou mudou */
export interface DifMicro { juntadas: string[]; tiradas: string[]; mudadas: string[] }

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-PT");
/** Uma vez cada microtarefa (as das divisões são cópias da mesma). */
function umaVez(L: readonly Micro[]): Micro[] {
  const vistos = new Set<string>(), out: Micro[] = [];
  for (const m of L) { const k = m.ref ? `r:${m.ref}` : `n:${norm(m.n)}`; if (!vistos.has(k)) { vistos.add(k); out.push(m); } }
  return out;
}

/** A lista desta obra contra a de onde veio (o Catálogo): pela referência, mesmo com o nome mudado; senão pelo nome. As horas só contam
 *  como mudadas quando o gestor as mudou nesta obra (hBase): as do Catálogo repartem-se pelas horas da tarefa e mudam com elas. */
export function difMicro(base: readonly Micro[], obra: readonly Micro[]): DifMicro {
  const B = umaVez(base), O = umaVez(obra);
  const porRef = new Map(B.filter((m) => m.ref).map((m) => [m.ref!, m] as const)), porNome = new Map(B.map((m) => [norm(m.n), m] as const));
  const usados = new Set<Micro>(), out: DifMicro = { juntadas: [], tiradas: [], mudadas: [] };
  for (const m of O) {
    const c = (m.ref ? porRef.get(m.ref) : undefined) ?? porNome.get(norm(m.n));
    if (!c || usados.has(c)) { out.juntadas.push(m.n.trim()); continue; }
    usados.add(c);
    if (norm(c.n) !== norm(m.n)) out.mudadas.push(`«${c.n.trim()}» passa a «${m.n.trim()}»`);
    if (m.hBase != null && m.h != null && Math.abs(m.h - m.hBase) >= 0.01) out.mudadas.push(`«${m.n.trim()}»: ${fmt(m.hBase)} h → ${fmt(m.h)} h`);
    if ((c.dias ?? 0) !== (m.dias ?? 0)) out.mudadas.push(`«${m.n.trim()}»: espera de ${diasTxt(c.dias ?? 0)} → ${diasTxt(m.dias ?? 0)}`);
    else if (m.det && c.det && (m.det.length !== c.det.length || m.det.some((p, i) => norm(p) !== norm(c.det![i])))) out.mudadas.push(`«${m.n.trim()}»: pontos mudados`);
  }
  for (const c of B) if (!usados.has(c)) out.tiradas.push(c.n.trim());
  return out;
}

export const microVazia = (m: DifMicro): boolean => !m.juntadas.length && !m.tiradas.length && !m.mudadas.length;

/** «2 acrescentadas · 1 tirada · 3 mudadas». */
export function resumoMicro(m: DifMicro): string {
  const p: string[] = [];
  if (m.juntadas.length) p.push(`${m.juntadas.length} ${m.juntadas.length === 1 ? "acrescentada" : "acrescentadas"}`);
  if (m.tiradas.length) p.push(`${m.tiradas.length} ${m.tiradas.length === 1 ? "tirada" : "tiradas"}`);
  if (m.mudadas.length) p.push(`${m.mudadas.length} ${m.mudadas.length === 1 ? "mudada" : "mudadas"}`);
  return p.length ? p.join(" · ") : "as do Catálogo, sem mudanças";
}
