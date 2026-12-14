// 14/12 (Rúben, sobre «O que a Olyvia aprendeu»: «tudo o que vir a partir daqui devia estar numa dropdown que diz aprendizagem, e o
// conteúdo estar muito melhor formatado e bonito»). A parte pura: cada lição de uma tarefa (Tarefa.licoes, texto corrido como «Antes da
// demolição (18 obras)», «Chama-se «…» (aprendido)», «Pontos de «…» (2) (aprendido)») passa a uma etiqueta curta, com as obras e o estado
// à parte. O nome repetido sai: «Chama-se «<o nome da tarefa>»» é só «Nome aprendido».
import { ORIGEM_GESTORA } from "../rendimentos";

export type EstadoEtiqueta = "aprendido" | "gestora";
export interface EtiquetaLicao {
  texto: string;
  /** de quantas obras veio (quando o texto o diz) */ obras?: number;
  estado: EstadoEtiqueta;
  /** os pontos de uma microtarefa (a abrir na lista) */ pontos?: { micro: string; n: number };
}

const SUF_APRENDIDO = " (aprendido)";
const SUF_GESTORA = ` (${ORIGEM_GESTORA})`;

/** Uma lição da tarefa em etiqueta. `nome` é o nome da tarefa como se mostra (para tirar a repetição). */
export function lerLicao(s: string, nome: string): EtiquetaLicao {
  let t = s.trim(), estado: EstadoEtiqueta = "aprendido", obras: number | undefined;
  if (t.endsWith(SUF_GESTORA)) { t = t.slice(0, -SUF_GESTORA.length); estado = "gestora"; }
  else if (t.endsWith(SUF_APRENDIDO)) t = t.slice(0, -SUF_APRENDIDO.length);
  const mo = /\s*\((\d+) obras?\)$/.exec(t);
  if (mo) { obras = Number(mo[1]); t = t.slice(0, mo.index); }
  t = t.replace(/^Rendimento · /, "Rendimento: ");
  const ch = /^Chama-se «(.+)»$/.exec(t);
  if (ch) return { texto: ch[1].trim() === nome.trim() ? "Nome aprendido" : `Nome: «${ch[1]}»`, estado, ...(obras ? { obras } : {}) };
  const pt = /^Pontos de «(.+)» \((\d+)\)$/.exec(t);
  if (pt) { const n = Number(pt[2]); return { texto: `${n} ${n === 1 ? "ponto" : "pontos"} em «${pt[1]}»`, estado, pontos: { micro: pt[1], n }, ...(obras ? { obras } : {}) }; }
  return { texto: t, estado, ...(obras ? { obras } : {}) };
}

/** O resumo da Aprendizagem fechada: «33 tarefas · 27 a aprender · erro 0%». */
export function resumoAprendizagem(o: { observacoes: number; licoes: number; valem: number; erro: number | null }): string {
  if (!o.licoes && o.erro == null) return "ainda sem obras acabadas para aprender";
  const p: string[] = [`${o.observacoes} ${o.observacoes === 1 ? "tarefa" : "tarefas"}`];
  if (o.valem) p.push(`${o.valem} ${o.valem === 1 ? "entra" : "entram"} nos planos`);
  if (o.licoes > o.valem) p.push(`${o.licoes - o.valem} a aprender`);
  if (o.erro != null) p.push(`erro ${Math.round(o.erro * 100)}%`);
  return p.join(" · ");
}
