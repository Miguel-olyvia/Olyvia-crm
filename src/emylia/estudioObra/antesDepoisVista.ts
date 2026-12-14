// 14/12 (Rúben: «O plano gerado e o validado» também numa secção que abre e fecha, e a tabela tem de caber). O que o ecrã precisa para
// mostrar as diferenças entre o plano gerado e o validado: um resumo curto para o título e as mudanças juntas por tarefa, com o nome
// curto do plano (o nome inteiro do orçamento fica na dica).
import type { Diferenca, TipoDiferenca } from "../planoAntesDepois";
import { divisaoDaTarefa, nomeCurtoTarefa } from "./planoVivo";

const CURTO: Record<TipoDiferenca, [string, string]> = {
  juntada: ["tarefa juntada", "tarefas juntadas"], tirada: ["tarefa tirada", "tarefas tiradas"], tecnico: ["técnico", "técnicos"],
  inicio: ["início", "inícios"], duracao: ["duração", "durações"], horas: ["horas", "horas"], ordem: ["lugar", "lugares"],
  fase: ["fase", "fases"], microtarefas: ["microtarefas", "microtarefas"],
};

/** «31 mudanças · 2 durações · 7 horas · 13 inícios · 9 microtarefas». */
export function resumoCurto(l: Diferenca[]): string {
  if (!l.length) return "sem mudanças ao plano gerado";
  const c = new Map<TipoDiferenca, number>();
  for (const x of l) c.set(x.tipo, (c.get(x.tipo) ?? 0) + 1);
  return [`${l.length} ${l.length === 1 ? "mudança" : "mudanças"}`, ...[...c].map(([t, n]) => `${n} ${CURTO[t][n === 1 ? 0 : 1]}`)].join(" · ");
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
