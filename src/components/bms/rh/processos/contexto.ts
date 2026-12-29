// O que todas as secções do separador «Processos» precisam de saber da pessoa.
import type { PessoaVinculo } from "@/types/hr";
import type { QuemE } from "../textosProntos";
import type { ContratoDaSaida } from "../regrasSaida";

export interface PessoaProcessos {
  id: string;
  cargoId: string | null;
  email: string | null;
  quem: QuemE;
  vinculo: PessoaVinculo | null;
  antiguidade: string | null;
  tipoContrato: string;
  /** O salário base mensal, só quando quem vê o pode ver. */
  salarioMensal: number | null;
  pode: (codigo: string) => boolean;
  abrirAba: (aba: string) => void;
  /** A ficha tem de se voltar a ler (mudou o contrato). */
  mudou: () => void;
}
export const contratoDaSaida = (v: PessoaVinculo, antiguidade: string | null): ContratoDaSaida => ({
  tipoContrato: v.tipo_contrato, dataInicio: v.data_inicio, antiguidade, dataFim: v.data_fim, experimentalAte: v.periodo_experimental_ate,
});
export const ENTRADA_CAMPO = "h-11 rounded-2xl";
export const ESCOLHA = "h-11 w-full rounded-2xl bg-background px-3 text-sm shadow-[inset_0_0_0_1px_hsl(var(--border))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** "1 234,50" → 1234.5. `null` quando não é um número acima de zero. */
export function lerNumero(texto: string): number | null {
  const n = Number(texto.replace(/[\s€]/g, "").replace(",", "."));
  return texto.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
}
