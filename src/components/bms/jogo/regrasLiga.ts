// BMLar Beta (18/12/2026): regras puras de apoio à saúde no ecrã (especificação, secção 20.5): agrupar as linhas lidas de uma vez
// por edifício (a liga não faz uma leitura por edifício), o «agora» arredondado (para não refazer a conta a cada render), a faixa da
// saúde (com texto, nunca só a cor), as conquistas que passaram a ganhas desde a última visita e a linha do histórico em SVG.
// Sem React e sem base de dados. Testadas em regrasLiga.test.ts.
import type { AtivoSaude, Conquista, PedidoSaude, PontoHistorico, RotinaSaude, TarefaSaude } from "./regrasSaude";

/* ================================================================== agrupar por edifício ================================================================== */

/** Uma tarefa tal como se lê para a saúde e para a pontuação das subempresas. */
export type TarefaLida = TarefaSaude & {
  edificio_id: string;
  empresa_responsavel_id: string | null;
  inicio_previsto: string;
};
/** Um pedido tal como se lê (o edifício pode faltar: vem então do ativo). */
export type PedidoLido = PedidoSaude & { edificio_id: string | null };

export interface DadosDoEdificio {
  ativos: AtivoSaude[];
  rotinas: RotinaSaude[];
  tarefas: TarefaLida[];
  pedidos: PedidoLido[];
}

const vazio = (): DadosDoEdificio => ({ ativos: [], rotinas: [], tarefas: [], pedidos: [] });

/**
 * Reparte as linhas pelos edifícios pedidos. Só entram os edifícios da lista (o resto é ignorado: a lista é o que a empresa vê).
 * Um pedido sem edifício vai para o edifício do seu ativo; sem ativo conhecido fica de fora.
 */
export function agruparPorEdificio(
  edificioIds: readonly string[],
  linhas: { ativos: readonly AtivoSaude[]; rotinas: readonly RotinaSaude[]; tarefas: readonly TarefaLida[]; pedidos: readonly PedidoLido[] },
): Map<string, DadosDoEdificio> {
  const mapa = new Map<string, DadosDoEdificio>();
  for (const id of edificioIds) if (!mapa.has(id)) mapa.set(id, vazio());
  const edificioDoAtivo = new Map<string, string>();
  for (const a of linhas.ativos) {
    edificioDoAtivo.set(a.id, a.edificio_id);
    mapa.get(a.edificio_id)?.ativos.push(a);
  }
  for (const r of linhas.rotinas) mapa.get(r.edificio_id)?.rotinas.push(r);
  for (const t of linhas.tarefas) mapa.get(t.edificio_id)?.tarefas.push(t);
  for (const p of linhas.pedidos) {
    const ed = p.edificio_id ?? (p.ativo_id ? edificioDoAtivo.get(p.ativo_id) : undefined);
    if (ed) mapa.get(ed)?.pedidos.push(p);
  }
  return mapa;
}

/** Junta listas sem repetir o id (a primeira que chega fica). */
export function juntarPorId<T extends { id: string }>(...listas: readonly (readonly T[])[]): T[] {
  const vistos = new Set<string>();
  const res: T[] = [];
  for (const l of listas) for (const x of l) if (!vistos.has(x.id)) { vistos.add(x.id); res.push(x); }
  return res;
}

/**
 * As tarefas dos pedidos de avaria que já têm tarefa criada mas que não vieram na leitura (por serem antigas): sem elas o problema
 * contava como aberto para sempre.
 */
export function tarefasDosPedidosEmFalta(pedidos: readonly PedidoSaude[], tarefas: readonly { id: string }[]): string[] {
  const temos = new Set(tarefas.map((t) => t.id));
  const faltam = new Set<string>();
  for (const p of pedidos) if (p.tipo === "avaria" && p.estado === "tarefa_criada" && p.tarefa_id && !temos.has(p.tarefa_id)) faltam.add(p.tarefa_id);
  return [...faltam].sort();
}

/** Parte uma lista em pedaços (para os filtros `in` não ficarem com endereços enormes). */
export function emPedacos<T>(lista: readonly T[], tamanho: number): T[][] {
  const n = Math.max(1, Math.floor(tamanho));
  const res: T[][] = [];
  for (let i = 0; i < lista.length; i += n) res.push(lista.slice(i, i + n));
  return res;
}

/* ================================================================== tempo ================================================================== */

/** O instante arredondado para baixo ao passo (em ms): a conta só se refaz quando o passo muda. */
export function arredondarAgora(agora: Date | number, passoMs: number): number {
  const t = typeof agora === "number" ? agora : agora.getTime();
  const p = Math.max(1, passoMs);
  return Math.floor(t / p) * p;
}

/* ================================================================== faixa da saúde ================================================================== */

export type FaixaSaude = "boa" | "atencao" | "fraca";

/** Saúde boa a partir de 80, a pedir atenção a partir de 60, fraca abaixo. */
export const LIMIARES_FAIXA = { boa: 80, atencao: 60 } as const;

export function faixaSaude(valor: number): FaixaSaude {
  if (valor >= LIMIARES_FAIXA.boa) return "boa";
  if (valor >= LIMIARES_FAIXA.atencao) return "atencao";
  return "fraca";
}

export const NOME_FAIXA: Record<FaixaSaude, string> = { boa: "Boa", atencao: "Pede atenção", fraca: "Fraca" };

/** «3 semanas seguidas acima de 90» (ou o convite, sem sequência). */
export function textoSequencia(n: number, segundaPessoa: boolean): string {
  if (n <= 0) return segundaPessoa ? "Uma semana acima de 90 começa a sua sequência." : "Sem sequência: falta uma semana acima de 90.";
  return n === 1 ? "1 semana seguida acima de 90" : `${n} semanas seguidas acima de 90`;
}

/** «+3», «−2», «=» e o sentido, para a tendência a 7 dias. */
export function textoTendencia(t: number | null): { texto: string; sentido: "sobe" | "desce" | "igual" | "sem" } {
  if (t == null) return { texto: "sem dados", sentido: "sem" };
  if (t > 0) return { texto: `+${t}`, sentido: "sobe" };
  if (t < 0) return { texto: `−${Math.abs(t)}`, sentido: "desce" };
  return { texto: "0", sentido: "igual" };
}

/* ================================================================== conquistas novas ================================================================== */

/**
 * As conquistas que passaram a ganhas desde o que estava guardado. Sem nada guardado (primeira visita neste aparelho) não se
 * festeja nada: só se guarda. Devolve também a lista a guardar (as ganhas agora mais as que já estavam).
 */
export function conquistasNovas(guardadas: readonly string[] | null, agora: readonly Conquista[]): { novas: Conquista[]; guardar: string[] } {
  const ganhas = agora.filter((c) => c.ganha).map((c) => c.id);
  if (guardadas == null) return { novas: [], guardar: [...new Set(ganhas)].sort() };
  const antes = new Set(guardadas);
  const novas = agora.filter((c) => c.ganha && !antes.has(c.id));
  return { novas, guardar: [...new Set([...guardadas, ...ganhas])].sort() };
}

/** Lê o que veio do localStorage: só uma lista de textos conta; o resto é «nada guardado». */
export function lerGuardadas(bruto: string | null): string[] | null {
  if (bruto == null) return null;
  try {
    const v: unknown = JSON.parse(bruto);
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
  } catch {
    return null;
  }
}

/* ================================================================== linha do histórico ================================================================== */

/**
 * Os pontos da linha (SVG) do histórico: x de 0 a largura, y com 100 em cima e 0 em baixo (com a margem dada).
 * Devolve o caminho `d` e os pontos; com menos de 2 pontos não há linha.
 */
export function caminhoHistorico(
  pontos: readonly PontoHistorico[],
  largura: number,
  altura: number,
  margem = 2,
): { d: string; pontos: { x: number; y: number }[] } {
  if (pontos.length < 2) return { d: "", pontos: [] };
  const passo = (largura - 2 * margem) / (pontos.length - 1);
  const alturaUtil = altura - 2 * margem;
  const xy = pontos.map((p, i) => {
    const v = Math.min(100, Math.max(0, Number.isFinite(p.valor) ? p.valor : 0));
    return { x: Math.round((margem + i * passo) * 10) / 10, y: Math.round((margem + alturaUtil * (1 - v / 100)) * 10) / 10 };
  });
  return { d: xy.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" "), pontos: xy };
}

/** O nome da empresa sem o «Beta» do grupo de teste. */
export const nomeSemBeta = (nome: string): string => nome.replace(/\s*Beta$/i, "").trim() || nome;
