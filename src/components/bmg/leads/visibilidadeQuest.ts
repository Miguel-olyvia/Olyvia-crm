// BMG-Services (F2b, 16/12): a visibilidade das perguntas configuráveis, avaliada AO VIVO no ecrã com as respostas locais (o
// espelho de bmg_quest_cond / bmg_quest_visivel do servidor, que continua a decidir o gate). Regras:
//  - {"servico":"S3"}: S1 está sempre; os outros conforme os serviços escolhidos;
//  - {"pergunta":"chave","op":"igual|diferente|preenchida|vazia|contem","valor":…}: compara com a resposta da outra pergunta;
//  - numa secção de linhas, uma pergunta da mesma secção lê-se na MESMA linha;
//  - transitiva: depender de uma pergunta escondida esconde (profundidade máxima 8, como no servidor).
import type { CondicaoQuest, ModoSeccao, PerguntaQuest, ValorQuest } from "@/hooks/bmg/tiposQuest";

export interface SeccaoVis { id: string; modo: ModoSeccao; visivel_se: CondicaoQuest | null; perguntas: readonly PerguntaQuest[] }

export interface CtxVisibilidade {
  /** chave da pergunta → a pergunta e a sua secção (na versão). */
  indice: ReadonlyMap<string, { p: PerguntaQuest; s: SeccaoVis }>;
  servicos: readonly string[];
  /** A resposta atual (local) de uma pergunta, na linha indicada (null = secção simples). */
  valor: (p: PerguntaQuest, linha: string | null) => ValorQuest;
}

export function indexar(seccoes: readonly SeccaoVis[]): Map<string, { p: PerguntaQuest; s: SeccaoVis }> {
  const m = new Map<string, { p: PerguntaQuest; s: SeccaoVis }>();
  for (const s of seccoes) for (const p of s.perguntas) m.set(p.chave, { p, s });
  return m;
}

const vaziaCond = (c: CondicaoQuest | null | undefined) => !c || Object.keys(c).length === 0;
export const igualValor = (a: ValorQuest | undefined, b: ValorQuest | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const temValor = (v: ValorQuest | undefined) => v != null && !(Array.isArray(v) && v.length === 0) && v !== "";

/** A condição cumpre-se? `seccaoId`/`linha`: de onde se avalia (para ler a mesma linha). */
export function condicaoCumpre(c: CondicaoQuest | null | undefined, ctx: CtxVisibilidade, seccaoId: string | null, linha: string | null, prof = 0): boolean {
  if (vaziaCond(c)) return true;
  if (prof > 8) return false;
  if ("servico" in c!) return c.servico === "S1" || ctx.servicos.includes(c.servico);
  const cond = c as { pergunta: string; op?: string; valor?: ValorQuest };
  const ref = ctx.indice.get(cond.pergunta);
  if (!ref) return false;
  const mesma = ref.s.id === seccaoId;
  const l = mesma ? linha : null;
  if (!perguntaVisivel(ref.p, ref.s, ctx, l, prof + 1)) return false;
  const v = ctx.valor(ref.p, l);
  switch (cond.op ?? "igual") {
    case "igual": return temValor(v) && igualValor(v, cond.valor);
    case "diferente": return !temValor(v) || !igualValor(v, cond.valor);
    case "preenchida": return temValor(v);
    case "vazia": return !temValor(v);
    case "contem": return Array.isArray(v) && v.some((x) => igualValor(x, cond.valor));
    default: return false;
  }
}

export const seccaoVisivel = (s: SeccaoVis, ctx: CtxVisibilidade, prof = 0) => condicaoCumpre(s.visivel_se, ctx, null, null, prof);

export const perguntaVisivel = (p: PerguntaQuest, s: SeccaoVis, ctx: CtxVisibilidade, linha: string | null, prof = 0): boolean =>
  seccaoVisivel(s, ctx, prof) && condicaoCumpre(p.visivel_se, ctx, s.id, linha, prof);

/** A condição em português («Só com S3 Limpeza», «Só se “Existe” = Sim»). */
export function textoCondicao(c: CondicaoQuest | null | undefined, indice: ReadonlyMap<string, { p: PerguntaQuest }>, servicos: Record<string, string>): string | null {
  if (vaziaCond(c)) return null;
  if ("servico" in c!) return `Só com ${c.servico}${servicos[c.servico] ? ` ${servicos[c.servico]}` : ""}`;
  const cond = c as { pergunta: string; op?: string; valor?: ValorQuest };
  const ref = indice.get(cond.pergunta)?.p;
  const nome = ref ? `«${ref.rotulo}»` : `«${cond.pergunta}»`;
  const val = (v: ValorQuest | undefined) => {
    if (typeof v === "boolean") return v ? "Sim" : "Não";
    const o = ref?.opcoes?.find((x) => igualValor(x.valor, v ?? null));
    return o ? o.rotulo : String(v ?? "—");
  };
  switch (cond.op ?? "igual") {
    case "igual": return `Só se ${nome} = ${val(cond.valor)}`;
    case "diferente": return `Só se ${nome} ≠ ${val(cond.valor)}`;
    case "preenchida": return `Só se ${nome} estiver preenchida`;
    case "vazia": return `Só se ${nome} estiver vazia`;
    case "contem": return `Só se ${nome} incluir ${val(cond.valor)}`;
    default: return null;
  }
}
