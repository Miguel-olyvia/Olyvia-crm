// 2/12 (Rúben: «vamos estar a refazer muitos serviços. Quando ajustar um serviço que esteja associado a uma obra deve perguntar se quero
// manter na obra como estava ou alterar»). As obras por acabar que usam um serviço (as tarefas do plano com esse serviço) e o que se faz
// nelas quando as microtarefas do serviço mudam no Catálogo:
//  · manter: cada tarefa fica com a lista que tinha (gravada na obra) e com `microFixa`: o Catálogo deixa de a mudar (microtarefas.ts:
//    porFixar), também na «Atualizar as microtarefas das obras» e ao abrir o Estúdio;
//  · atualizar: a tarefa passa à lista nova; o que o técnico já marcou fica (porFixar), as horas seguem a regra de sempre ao abrir o Estúdio.
// Fica no histórico do plano de cada obra (obra.mudancasPlano). Os preços não entram aqui: o custo e o preço de uma proposta enviada ficam
// congelados no envio.
import type { SupabaseClient } from "@supabase/supabase-js";
import { TECS, type Estado, type Negocio, type Plano, type Tarefa } from "./motor";
import { listaMicro, porFixar, propostaMicro } from "./microtarefas";
import { fotoPlano, guardarAlteracao, mudancasEntre } from "./historicoPlano";
import { lerQuemAssina } from "./estudioObra/quemAssina";

/** Uma obra com o serviço: o código (OB-…), a obra inteira (como a base a guarda) e as tarefas (índices) que o usam. */
export interface ObraComServico { negocioId: string; codigo: string; obra: Negocio["obra"]; tarefas: number[] }
export type EscolhaObras = "manter" | "atualizar";

/** As tarefas de um plano com o serviço, onde a lista do serviço conta: não as de um «MO Modelo» (várias tarefas do mesmo serviço, uma
 *  por ofício: cada uma tem as tarefas do seu trabalho), nem as validadas, nem as correções. */
export function tarefasComServico(p: Plano | null | undefined, sid: string): number[] {
  if (!p || p.estado === "concluída") return [];
  const com = p.tasks.map((t, i) => [t, i] as const).filter(([t]) => t.svcs[0] === sid);
  if (com.length !== 1) return [];
  return com.filter(([t]) => t.corrige == null && t.exec?.estado !== "validada").map(([, i]) => i);
}

const marcadas = (t: Tarefa) => t.exec?.passos?.length ?? 0;
/** Quantas microtarefas o técnico já marcou nas tarefas com o serviço (para o aviso). */
export const marcadasNaObra = (o: ObraComServico): number => o.tarefas.reduce((a, i) => a + marcadas(o.obra.plano!.tasks[i]), 0);

/** Manter: cada tarefa guarda a lista que mostra hoje (lida ANTES de gravar a lista nova do serviço) e fica presa a ela. */
export function manterNaObra(o: ObraComServico, S: Estado | null): number {
  const p = o.obra.plano;
  if (!p) return 0;
  let n = 0;
  for (const i of o.tarefas) {
    const t = p.tasks[i];
    if (!t) continue;
    if (!t.micro) t.micro = listaMicro(t, S, p).map((m) => ({ ...m }));
    if (!t.microFixa) { t.microFixa = true; n++; }
  }
  return n;
}

/** Atualizar: cada tarefa passa à lista nova do serviço (depois de gravada). Sem marcas do técnico, a lista é trocada por inteiro; com
 *  marcas, as marcadas ficam e as novas juntam-se (porFixar). */
export function atualizarNaObra(o: ObraComServico, S: Estado | null): number {
  const p = o.obra.plano;
  if (!p) return 0;
  let n = 0;
  for (const i of o.tarefas) {
    const t = p.tasks[i];
    if (!t) continue;
    const antes = JSON.stringify(t.micro ?? null) + (t.microFixa ? "F" : "");
    delete t.microFixa;
    if (!t.exec && !marcadas(t)) {
      const nova = propostaMicro(t, p)?.L;
      if (nova?.length) { t.micro = nova.map((m) => ({ ...m })); delete t.microMao; delete t.microTiradas; }
      else delete t.micro; // sem lista no serviço: volta ao que se mostra sem ela (o Catálogo ou as instruções)
    } else {
      const L = porFixar(t, S, p);
      if (L?.length) t.micro = L;
    }
    if (JSON.stringify(t.micro ?? null) + (t.microFixa ? "F" : "") !== antes) n++;
  }
  return n;
}

/** Aplica a escolha numa obra e regista no histórico do plano. Devolve quantas tarefas mudaram. */
export function aplicarNaObra(o: ObraComServico, escolha: EscolhaObras, nomeServico: string, S: Estado | null): number {
  const p = o.obra.plano;
  if (!p) return 0;
  const a = fotoPlano(p);
  const n = escolha === "manter" ? manterNaObra(o, S) : atualizarNaObra(o, S);
  if (!n) return 0;
  const b = fotoPlano(p);
  const nomeTec = (id: string | null) => TECS.find((x) => x.id === id)?.n ?? "por atribuir";
  const mudancas = a.json === b.json ? [] : mudancasEntre(a, b, nomeTec, p, S);
  const nomes = o.tarefas.map((i) => p.tasks[i]?.nome).filter(Boolean).join(", ");
  guardarAlteracao(o.obra, {
    q: new Date().toISOString(), quem: lerQuemAssina() || "Catálogo", acao: escolha === "manter" ? "servicoManter" : "servicoAtualizar",
    estado: p.estado, dia: p.dia ?? 0,
    mudancas: mudancas.length ? mudancas : [{ tipo: "microtarefas", tarefa: nomes, detalhe: escolha === "manter" ? `Fica com a lista que tinha (o Catálogo de «${nomeServico}» mudou)` : `Passou à lista nova de «${nomeServico}»` }],
  });
  return n;
}

/* ------------------------------------------------------------------ a base */
interface LinhaObra { negocio_id: string; codigo?: string | null; emylia: unknown }

/** As obras por acabar da organização com o serviço (obra_ler_negocios). null: não deu para ler. */
// 2/12 (verificação da lentidão: «obra_ler_negocios, 2,6 MB, lido cada vez que se abre uma ficha de serviço»): para mostrar o aviso, as obras
// lêem-se uma vez e guardam-se 2 minutos por organização (passar de serviço em serviço não volta a ler). Para gravar, lêem-se sempre de novo
// (`frescas`), e gravar limpa a memória.
const MEMORIA_MS = 120_000;
const memoria = new Map<string, { quando: number; p: Promise<LinhaObra[] | null> }>();
export const esquecerObrasLidas = () => memoria.clear();
async function linhasObras(sb: Pick<SupabaseClient, "rpc">, org: string, frescas: boolean): Promise<LinhaObra[] | null> {
  const m = memoria.get(org);
  if (!frescas && m && Date.now() - m.quando < MEMORIA_MS) return m.p;
  const p = (async () => {
    const { data, error } = (await sb.rpc("obra_ler_negocios" as never, { p_org: org } as never)) as { data: unknown; error: unknown };
    return error || !Array.isArray(data) ? null : (data as LinhaObra[]);
  })();
  memoria.set(org, { quando: Date.now(), p });
  const r = await p;
  if (r === null) memoria.delete(org); // um erro não fica guardado
  return r;
}

export async function obrasComServico(sb: Pick<SupabaseClient, "rpc">, org: string, sid: string, opcoes: { frescas?: boolean } = {}): Promise<ObraComServico[] | null> {
  const { obraDaBase } = await import("./real/obraReal");
  const data = await linhasObras(sb, org, !!opcoes.frescas);
  if (!data) return null;
  // só se lê (obraDaBase) a obra que tem o serviço nalguma tarefa (o texto da obra diz o id do serviço)
  const marca = JSON.stringify(sid);
  return data.flatMap((l) => {
    if (!JSON.stringify(l.emylia ?? "").includes(marca.slice(1, -1))) return [];
    const obra = obraDaBase(l.emylia);
    const tarefas = tarefasComServico(obra.plano, sid);
    return tarefas.length ? [{ negocioId: l.negocio_id, codigo: l.codigo || "Obra", obra, tarefas }] : [];
  });
}

/** As pessoas por tarefa que a base tem em cada obra (a equipa do orçamento, que vai na projeção das tarefas para a agenda do RH): o
 *  Catálogo não lê o orçamento, por isso repõe-se o que lá está. null: não deu para ler (aí não se grava, para não mexer na agenda). */
async function equipasNaBase(sb: SupabaseClient, ids: string[]): Promise<Map<string, number> | null> {
  if (!ids.length) return new Map();
  const o = await sb.from("ops_obra" as never).select("id, negocio_id").in("negocio_id", ids);
  if (o.error || !Array.isArray(o.data)) return null;
  const obras = o.data as unknown as { id: string; negocio_id: string }[];
  const t = await sb.from("ops_obra_tarefa" as never).select("obra_id, pessoas_previstas").in("obra_id", obras.map((x) => x.id));
  if (t.error || !Array.isArray(t.data)) return null;
  const porObra = new Map<string, number>();
  for (const x of t.data as unknown as { obra_id: string; pessoas_previstas: number | null }[]) porObra.set(x.obra_id, Math.max(porObra.get(x.obra_id) ?? 1, x.pessoas_previstas ?? 1));
  return new Map(obras.map((x) => [x.negocio_id, porObra.get(x.id) ?? 1]));
}

/** Grava as obras mudadas (obra_guardar_negocio, a mesma função do Estúdio). O título e a morada vão vazios (a base guarda os que tem).
 *  Devolve os erros (por obra). */
export async function gravarObrasDoServico(sb: SupabaseClient, org: string, obras: ObraComServico[]): Promise<string[]> {
  if (!obras.length) return [];
  esquecerObrasLidas();
  const { gravarObra } = await import("./real/negocioBase");
  const { paraObra } = await import("./real/obraReal");
  const eq = await equipasNaBase(sb, obras.map((o) => o.negocioId));
  if (!eq) return ["Não deu para ler as obras na base. Nada foi mudado nelas."];
  const erros: string[] = [];
  for (const o of obras) {
    const d = { obra: o.obra, perdido: false, anulado: false, servico: "", nome: "", local: "", orc: { equipa: eq.get(o.negocioId) ?? 1 } } as unknown as Negocio;
    try { await gravarObra(sb, org, o.negocioId, paraObra(d)); }
    catch (e) { erros.push(`${o.codigo}: ${(e as Error).message}`); }
  }
  return erros;
}
