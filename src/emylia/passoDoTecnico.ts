// 7/12 (Rúben: «continua a melhorar especialmente a parte do técnico, o ecrã que ele vai ver»): o próximo passo do técnico, um só.
// No telemóvel, o Hoje do técnico mostra-o numa barra ao fundo (ao alcance do polegar) com o botão principal; tocar leva à tarefa.
// A ordem é a das tarefas de hoje (a do plano): a primeira que ainda pede alguma coisa ao técnico hoje.
import type { Estado, Negocio, Tarefa } from "./motor";
import { estadoDe } from "./obraOps";
import { listaMicro, microFeitas } from "./microtarefas";
import { diaDaTarefa, registouNoDia, trabalhoDoTecnico } from "./trabalhoObra";

export type TipoPasso = "comecar" | "corrigir" | "registar" | "terminar";
export interface PassoTecnico {
  d: Negocio; ti: number; t: Tarefa;
  k: TipoPasso;
  /** O texto do botão. */
  rot: string;
  /** O id do sítio da tarefa para onde o botão leva (HojeTecnico: alvoDoPasso). */
  alvo: string;
  /** Quantas tarefas de hoje ainda pedem alguma coisa depois desta. */
  depois: number;
}

export const alvoDoPasso = (k: TipoPasso, dId: number, ti: number): string => (k === "comecar" ? `ht-antes-${dId}-${ti}` : `ht-reg-${dId}-${ti}`);

const ROT: Record<TipoPasso, string> = { comecar: "Começar", corrigir: "Corrigir e enviar", registar: "Registar o dia", terminar: "Terminar a tarefa" };

/** O que a tarefa ainda pede hoje ao técnico (null: nada, está parada por um imprevisto, à espera de validação, ou o dia já está registado). */
export function passoDaTarefa(S: Pick<Estado, "deals"> | Estado, d: Negocio, ti: number): TipoPasso | null {
  const p = d.obra.plano;
  if (!p) return null;
  const t = p.tasks[ti], ex = estadoDe(t);
  if (t.bloqueio || ex === "feita" || ex === "validada") return null;
  if (ex === "por fazer") return "comecar";
  if (ex === "corrigir") return "corrigir";
  if (!registouNoDia(t, p.dia)) return "registar";
  // já registou hoje: só falta terminar quando as microtarefas estão todas feitas ou é o último dia
  const M = listaMicro(t, S as Estado, p), todos = M.length > 0 && microFeitas(t, M).size === M.length;
  // (a atrasada, já fora dos seus dias, conta como no último dia)
  return todos || (diaDaTarefa(t, p.dia) ?? t.dur) === t.dur ? "terminar" : null;
}

/** O próximo passo do técnico `tec` hoje, em todas as obras em curso (null: hoje já não há nada a pedir-lhe). */
export function proximoPassoDoTecnico(S: Estado, tec: string): PassoTecnico | null {
  const L = trabalhoDoTecnico(S.deals, tec)
    .map((x) => ({ ...x, k: passoDaTarefa(S, x.d, x.ti) }))
    .filter((x): x is typeof x & { k: TipoPasso } => x.k != null);
  if (!L.length) return null;
  const { d, ti, t, k } = L[0];
  return { d, ti, t, k, rot: ROT[k], alvo: alvoDoPasso(k, d.id, ti), depois: L.length - 1 };
}
