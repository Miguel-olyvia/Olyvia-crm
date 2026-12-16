// BMG-Services (fase 3): regras de ecrã da Faturação (controlo interno). A regra dos extras é a do servidor em bmg_ler_faturacao:
// o KPI «Extras por faturar» conta, na lista `extras` (fora do contrato e com orçamento > 0), os que não têm fatura registada
// (fatura_id NULL) — a tabela usa o mesmo critério, por isso KPI e linhas «Por faturar» batem sempre.
import type { InventoryTone } from "@/components/inventory/ui/tones";
import type {
  AvencaMes, EstadoAvenca, EstadoCobranca, EstadoCobrancaCondominio, ExtraFaturacao, MeioPagamento, TipoFatura,
} from "@/hooks/bmg/tiposF3";

export const ehExtraPorFaturar = (x: Pick<ExtraFaturacao, "fatura_id">): boolean => !x.fatura_id;

export const extrasPorFaturar = <T extends Pick<ExtraFaturacao, "fatura_id">>(l: readonly T[]): T[] => l.filter(ehExtraPorFaturar);

export const ROTULO_AVENCA: Record<EstadoAvenca, string> = { por_faturar: "Por faturar", faturada: "Faturada", anulada: "Anulada" };
export const TOM_AVENCA: Record<EstadoAvenca, InventoryTone> = { por_faturar: "warn", faturada: "ok", anulada: "neutral" };

export const ROTULO_COBRANCA: Record<EstadoCobranca, string> = {
  por_vencer: "Por vencer", parcial: "Parcial", em_atraso: "Em atraso", pago: "Pago", anulada: "Anulada",
};
export const TOM_COBRANCA: Record<EstadoCobranca, InventoryTone> = {
  por_vencer: "info", parcial: "warn", em_atraso: "bad", pago: "ok", anulada: "neutral",
};
export const ROTULO_COBRANCA_CONDOMINIO: Record<EstadoCobrancaCondominio, string> = { em_atraso: "Em atraso", por_vencer: "Por vencer", pago: "Pago" };

export const ROTULO_TIPO_FATURA: Record<TipoFatura, string> = { avenca: "Avença", extra: "Extra", misto: "Avença e extras" };

export const ROTULO_MEIO: Record<MeioPagamento, string> = {
  transferencia: "Transferência", multibanco: "Multibanco", debito_direto: "Débito direto", numerario: "Numerário", cheque: "Cheque", outro: "Outro",
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** «YYYY-MM-01» do mês de `d` (hora local). */
export function inicioMes(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

/** «YYYY-MM-01» + n meses. */
export function somarMes(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  return inicioMes(new Date(a!, (m! - 1) + n, 1));
}

/** «dezembro» e «dezembro de 2026» de «YYYY-MM-01». */
export function nomeMes(mes: string): { curto: string; longo: string } {
  const [a, m] = mes.split("-").map(Number);
  const nome = MESES[(m ?? 1) - 1] ?? "";
  return { curto: nome, longo: `${nome} de ${a}` };
}

/** «12/2026» de «2026-12». */
export const fMesCurto = (ym: string) => { const r = /^(\d{4})-(\d{2})/.exec(ym); return r ? `${r[2]}/${r[1]}` : ym; };

/** A chave do grupo de uma fatura: a mesma empresa emitente e o mesmo edifício. */
export const chaveGrupo = (x: { edificio_id: string; organization_id: string }) => `${x.edificio_id}|${x.organization_id}`;

/** As avenças por faturar e os extras por faturar do mesmo grupo (o que pode entrar na mesma fatura). */
export function itensDoGrupo(grupo: string, avencas: readonly AvencaMes[], extras: readonly ExtraFaturacao[]) {
  return {
    avencas: avencas.filter((a) => a.estado === "por_faturar" && chaveGrupo(a) === grupo),
    extras: extras.filter((x) => ehExtraPorFaturar(x) && chaveGrupo(x) === grupo),
  };
}
