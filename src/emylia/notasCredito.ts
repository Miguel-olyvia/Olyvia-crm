// 03/12/2026 (aprovado): as notas de crédito do negócio com o PDF no portal do cliente e o registo de quando o cliente as abre.
// Os dados estão em negocio_respostas (por isso chegam em d.f, como as outras respostas), escritos só pelo servidor:
//   · d.f.nc_lista: a lista das notas (JSON), escrita por neg_nc_registar (negocios.registar_fatura);
//   · d.f["nc_aberta_<id>"]: a abertura pelo cliente (primeira, última e quantas), escrita por portal_nc_aberta.
// neg_guardar_negocio não mexe nestas chaves (migração 20270134000000): o ecrã grava o que leu e nunca as apaga.
// O PDF fica em `documents`, ligado ao contrato do negócio e visível ao cliente (o caminho que o portal deixa ler).
// Aqui só as regras (sem base de dados); o envio e a abertura estão em notasCreditoReal.ts.
import { faturasAdenda } from "./adendas";
import type { Negocio } from "./motor";

export type MotivoNc = "retificacao" | "desconto" | "devolucao";
export const MOTIVOS_NC: Record<MotivoNc, string> = { retificacao: "Retificação", desconto: "Desconto", devolucao: "Devolução" };

export interface NotaCredito {
  /** O id do documento (o PDF em `documents`). */
  id: string;
  numero: string;
  /** Sem IVA, positivo (a descida). */
  valor: number;
  motivo: MotivoNc;
  /** O caminho do PDF no bucket «documents». */
  doc: string;
  ficheiro: string;
  /** Quando foi registada e enviada ao portal (ISO). */
  em: string;
  porNome?: string | null;
}

export interface AberturaNc { primeira: string; ultima: string; vezes: number }

export const NC_MAX_MB = 20;

const lerJson = (s: string | undefined): unknown => {
  if (!s?.trim()) return null;
  try { return JSON.parse(s); } catch { return null; }
};

/** As notas de crédito registadas no negócio, pela ordem do registo. */
export function notasCredito(d: Pick<Negocio, "f">): NotaCredito[] {
  const j = lerJson(d.f.nc_lista);
  if (!Array.isArray(j)) return [];
  return j.filter((x): x is NotaCredito => !!x && typeof x === "object" && typeof (x as NotaCredito).id === "string" && typeof (x as NotaCredito).numero === "string")
    .map((x) => ({ ...x, valor: Number(x.valor) || 0 }));
}

/** Quando o cliente abriu a nota no portal (null: ainda não abriu). */
export function aberturaNc(d: Pick<Negocio, "f">, id: string): AberturaNc | null {
  const j = lerJson(d.f[`nc_aberta_${id}`]) as AberturaNc | null;
  return j && typeof j === "object" && j.primeira ? { primeira: j.primeira, ultima: j.ultima ?? j.primeira, vezes: Number(j.vezes) || 1 } : null;
}

/** Há pelo menos uma fatura registada no negócio (a nota de crédito corrige uma fatura; o servidor confere o mesmo). */
export function temFaturaRegistada(d: Negocio): boolean {
  return !!d.fin.fatura || (d.fin.tranches ?? []).some((t) => !!t.numero?.trim()) || (d.adendas ?? []).some((a) => faturasAdenda(a).length > 0);
}

/** dd/mm e dd/mm hh:mm, à hora de Lisboa. */
export const diaNc = (iso: string): string => new Date(iso).toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit", timeZone: "Europe/Lisbon" });
export const quandoNc = (iso: string): string => `${diaNc(iso)} às ${new Date(iso).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" })}`;

export interface CamposNc { numero: string; valor: number; motivo: MotivoNc }
