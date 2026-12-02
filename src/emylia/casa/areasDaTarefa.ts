// 2/12 (Rúben, Schroeder 1050: «a demolição e remoção é uma linha de serviço no Gantt e está certo, mas no detalhe deve permitir associar
// divisões da casa… a área da casa que se refere e a duração e medidas»; «e o mesmo para todas as outras tarefas da fase 1»; «no 3D, na
// planta da casa, um clique e ver os serviços por lista de ordem do que vai ocorrer naquela área»).
// As medidas de cada área (das plantas do negócio), as horas da tarefa em cada área (as escritas à mão; o resto reparte-se pelo chão) e as
// tarefas de uma área pela ordem do plano.
import type { AreaTarefa, Negocio, Plano, Tarefa } from "../motor";
import { areaChaoM2, areaParedesM2, lerPlanta, type Planta } from "../planta";
import { divisaoNoNome, divisoesDoNegocio, eDaDivisao, fDaDivisao } from "../divisoesNegocio";

export interface MedidasDaArea { nome: string; chao: number | null; paredes: number | null }

const peDireito = (v: string | undefined) => { const m = (v ?? "").replace(",", ".").match(/(\d+(?:\.\d+)?)/); return m ? Number(m[1]) : 2.5; };
/** A planta de hoje de uma área: a corrigida no local, a da visita ou a de antes no projeto do Estúdio. */
function plantaDe(fx: Record<string, string>): Planta | null {
  const p = lerPlanta(fx.retif_planta) ?? lerPlanta(fx.planta);
  if (p) return p;
  try { const e = fx.estudio ? (JSON.parse(fx.estudio) as { antes?: unknown }) : null; return e?.antes ? lerPlanta(JSON.stringify(e.antes)) : null; } catch { return null; }
}

/** As áreas do negócio com o chão e as paredes (m²) pelas plantas; null quando a planta não existe ou não fecha. */
export function medidasDasAreas(d: Pick<Negocio, "f" | "linha">): MedidasDaArea[] {
  return divisoesDoNegocio(d.f, d.linha).map((div) => {
    const fx = fDaDivisao(d.f, div), pl = plantaDe(fx);
    return { nome: div.nome, chao: pl ? areaChaoM2(pl.paredes) : null, paredes: pl ? areaParedesM2(pl, peDireito(fx.diag_pe_direito_m)) : null };
  });
}

const mesmo = (a: string, b: string) => a.toLocaleLowerCase("pt-PT") === b.toLocaleLowerCase("pt-PT");
const r1 = (x: number) => Math.round(x * 10) / 10;

/** As horas da tarefa em cada uma das suas áreas: as escritas à mão ficam; as outras repartem o resto pelo chão (sem chão, por igual).
 *  `auto`: a hora foi repartida (não escrita). */
export function horasNasAreas(t: Pick<Tarefa, "h" | "areas">, medidas: readonly MedidasDaArea[]): { nome: string; h: number; auto: boolean }[] {
  const L = t.areas ?? [];
  const mao = L.reduce((a, x) => a + (x.h ?? 0), 0), livres = L.filter((x) => x.h == null);
  const resto = Math.max(0, t.h - mao);
  const pesoDe = (x: AreaTarefa) => x.m2 ?? medidas.find((m) => mesmo(m.nome, x.nome))?.chao ?? 0;
  const soma = livres.reduce((a, x) => a + pesoDe(x), 0);
  return L.map((x) => x.h != null ? { nome: x.nome, h: x.h, auto: false }
    : { nome: x.nome, h: r1(livres.length ? (soma > 0 ? (resto * pesoDe(x)) / soma : resto / livres.length) : 0), auto: true });
}

/** Se a tarefa se faz numa área: pelas divisões escolhidas no detalhe, ou pela divisão no nome (as tarefas dos modelos de obra). */
export function tarefaNaArea(t: Pick<Tarefa, "nome" | "areas">, area: string): boolean {
  if (t.areas?.some((a) => mesmo(a.nome, area))) return true;
  const x = divisaoNoNome(t.nome);
  return !!x && eDaDivisao(x, area);
}

/** As tarefas de uma área pela ordem do plano (o início, depois a fase), com o índice da tarefa no plano. */
export function tarefasDaArea(p: Pick<Plano, "tasks">, area: string): { t: Tarefa; ti: number }[] {
  return p.tasks.map((t, ti) => ({ t, ti })).filter((x) => tarefaNaArea(x.t, area))
    .sort((a, b) => a.t.dia - b.t.dia || (a.t.fase ?? 1) - (b.t.fase ?? 1) || a.ti - b.ti);
}
