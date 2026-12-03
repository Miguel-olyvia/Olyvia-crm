// 2/12 (Rúben, Schroeder 1050: «a demolição e remoção é uma linha de serviço no Gantt e está certo, mas no detalhe deve permitir associar
// divisões da casa… a área da casa que se refere e a duração e medidas»; «e o mesmo para todas as outras tarefas da fase 1»; «no 3D, na
// planta da casa, um clique e ver os serviços por lista de ordem do que vai ocorrer naquela área»).
// As medidas de cada área (das plantas do negócio), as horas da tarefa em cada área (as escritas à mão; o resto reparte-se pelo chão) e as
// tarefas de uma área pela ordem do plano.
import type { AreaTarefa, Negocio, Plano, Tarefa } from "../motor";
import { areaChaoM2, areaParedesM2, lerPlanta, type Planta } from "../planta";
import { divisaoNoNome, divisoesDoNegocio, eDaDivisao, fDaDivisao } from "../divisoesNegocio";
import { diasDasMicro, diasDeTrabalhoDaMicro } from "../microtarefas";
import { partesDe, type ParteBarra } from "../partesBarra";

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

/** 2/12: onde fica cada área dentro da tarefa (no Gantt): o dia em que começa (0 = o primeiro da tarefa) e quantos dias leva. As que o
 *  gestor arrastou ficam onde as pôs (dentro da tarefa); as outras seguem-se pela ordem e pelas horas de cada uma. */
export function diasDasAreas(t: Pick<Tarefa, "h" | "dur" | "areas" | "micro">, medidas: readonly MedidasDaArea[]): { nome: string; de: number; dias: number; h: number; auto: boolean; mao: boolean; micro: number; partes: ParteBarra[] | null }[] {
  const D = Math.max(1, Math.round(t.dur || 1)), L = t.areas ?? [], H = horasNasAreas(t, medidas);
  // 2/12: com as microtarefas repartidas pelas áreas, cada área vai do dia da primeira ao da última dela
  const M = t.micro ?? [], dm = M.some((m) => m.area) ? diasDasMicro(t, M) : null;
  const total = H.reduce((a, x) => a + x.h, 0), n = Math.max(1, L.length);
  let cursor = 0;
  return L.map((a, i) => {
    const h = H[i]?.h ?? 0;
    const de0 = total > 0 ? Math.floor((cursor / total) * D + 1e-9) : Math.floor((i * D) / n);
    const fim0 = total > 0 ? Math.ceil(((cursor + h) / total) * D - 1e-9) : Math.floor(((i + 1) * D) / n);
    cursor += h;
    const minhas = dm ? M.filter((m) => m.area === a.nome) : [];
    const dd = minhas.map((m) => dm!.get(m.id) ?? 0);
    // 2/12: o fim de cada microtarefa conta com a espera dela (a divisão vai até ao fim da última espera)
    const mde = dd.length ? Math.min(...dd) : null;
    const mfim = dd.length ? Math.max(...minhas.map((m, j) => dd[j] + Math.max(1, diasDeTrabalhoDaMicro(m) + (m.dias ?? 0)))) : null;
    const de = Math.max(0, Math.min(D - 1, a.de ?? mde ?? de0));
    // com os dias da divisão postos (à mão, ou ao juntar serviços), estica se as microtarefas dela (com as esperas) passam do fim
    const dias = Math.max(1, Math.min(D - de, Math.max(a.dias ?? (mfim != null ? mfim - de : fim0 - de0), a.dias != null && mfim != null && mde != null && mde >= de ? mfim - de : 0)));
    // 3/12: as fases da divisão (com dias sem trabalho entre elas) ajustam-se aos dias que a divisão tem
    return { nome: a.nome, de, dias, h, auto: H[i]?.auto ?? true, mao: a.de != null || a.dias != null, micro: minhas.length, partes: partesDe(dias, a.partes) };
  });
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
