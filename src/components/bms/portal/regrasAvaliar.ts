// A que serviços se pergunta «Como correu?» no portal. Só ao que o cliente pediu, e às rotinas de longe a longe: quem tem limpeza todos
// os dias não pode ter uma pergunta por dia.
import type { OrigemTarefa } from "@/lib/bms/tiposOperacao";

export interface ServicoPorAvaliar { id: string; edificio_id: string; titulo: string; origem: OrigemTarefa; checkout_em: string; avaliada_em: string | null }
export const DIAS_AVALIAR = 14;
const DIA = 86_400_000, DIAS_ENTRE_ROTINAS = 7;

/** O que falta avaliar, do mais recente para o mais antigo. `deixados`: aqueles a que já disse «Agora não». */
export function porAvaliar(servicos: readonly ServicoPorAvaliar[], deixados: ReadonlySet<string>, agora: number): ServicoPorAvaliar[] {
  const recentes = servicos.filter((s) => agora - Date.parse(s.checkout_em) <= DIAS_AVALIAR * DIA).sort((a, b) => Date.parse(b.checkout_em) - Date.parse(a.checkout_em));
  const livres = recentes.filter((s) => !s.avaliada_em && !deixados.has(s.id)), pedidos = livres.filter((s) => s.origem !== "rotina");
  if (pedidos.length) return pedidos;
  // uma rotina só se nesta semana ainda não se perguntou nada (nem ele respondeu, nem disse «Agora não»)
  const haPouco = servicos.some((s) => (s.avaliada_em && agora - Date.parse(s.avaliada_em) < DIAS_ENTRE_ROTINAS * DIA) || (deixados.has(s.id) && agora - Date.parse(s.checkout_em) < DIAS_ENTRE_ROTINAS * DIA));
  return haPouco ? [] : livres.slice(0, 1);
}
