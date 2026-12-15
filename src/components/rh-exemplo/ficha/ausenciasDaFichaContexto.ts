// O contexto das ausências partilhadas da ficha 360° (o fornecedor está em `ausenciasDaFicha.tsx`). Só o tipo, o contexto e o
// hook de leitura: num ficheiro à parte para o fornecedor continuar a ser só um componente.
import { createContext, useContext } from "react";
import type { AusenciasDaPessoa } from "@/components/rh-exemplo/hooks/useAusenciasDaPessoa";
import type { useAusenciasTipos } from "@/components/rh-exemplo/hooks/useAusenciasTipos";

type Tipos = ReturnType<typeof useAusenciasTipos>;

/** Só o que a ficha 360° lê (cada campo é estado estável do hook: o valor só muda quando a leitura muda). */
export interface AusenciasDaFicha {
  pedidos: AusenciasDaPessoa["pedidos"];
  saldos: AusenciasDaPessoa["saldos"];
  direitos: AusenciasDaPessoa["direitos"];
  saldosRecusados: boolean;
  loading: boolean;
  tiposPorId: Tipos["porId"];
  tiposLoading: boolean;
}

export const ContextoAusenciasDaFicha = createContext<AusenciasDaFicha | null>(null);

/** As ausências partilhadas da ficha; `null` sem permissão, ainda sem leitura, ou fora do fornecedor. */
export function useAusenciasDaFicha(): AusenciasDaFicha | null {
  return useContext(ContextoAusenciasDaFicha);
}

/**
 * O saldo de férias do período em vigor: o do direito que cobre hoje; sem direito em vigor, o saldo de FÉRIAS do período mais
 * recente que já começou (nunca o primeiro saldo de outro tipo, que podia ser de outro período e deixar o mosaico vazio).
 *
 * As férias reconhecem-se pela `categoria` do tipo (CHECK fechado, a regra que a base usa), nunca pelo `codigo`: o código é
 * livre e a semente grava-o em maiúsculas («FERIAS»).
 */
export function saldoDeFerias(a: Pick<AusenciasDaFicha, "saldos" | "direitos" | "tiposPorId">, hoje: string) {
  const ferias = a.saldos.filter((s) => a.tiposPorId.get(s.tipo_id)?.categoria === "ferias");
  if (ferias.length === 0) return null;
  const periodo = a.direitos.find((d) => d.periodo_inicio <= hoje && d.periodo_fim >= hoje)?.periodo_inicio ?? null;
  if (periodo !== null) return ferias.find((s) => s.periodo_inicio === periodo) ?? null;
  // A vista não vem ordenada: escolher pela data, não pela posição. O mais recente já começado; senão o primeiro futuro.
  const porData = [...ferias].sort((x, y) => x.periodo_inicio.localeCompare(y.periodo_inicio));
  return porData.filter((s) => s.periodo_inicio <= hoje).at(-1) ?? porData[0] ?? null;
}
