/**
 * As ausencias de uma pessoa, delegando ao hook real que le/escreve em Supabase.
 * Mantém a mesma interface que os componentes de /rh-exemplo consomem.
 *
 * Quando uma escrita desta instancia acaba (`saving` volta a false), avisa quem mostra uma copia da mesma leitura
 * (`escritasAusencias.ts`, o saldo do cabecalho da ficha 360°). So observa: o que o hook devolve e faz fica igual.
 */
import { useEffect, useRef } from "react";
import { useAusenciasDaPessoa as useAusenciasDaPessoaReal } from "@/hooks/useAusenciasDaPessoa";
import { avisarEscritaAusencias } from "./escritasAusencias";

export type { AusenciasDaPessoa } from "@/hooks/useAusenciasDaPessoa";

export function useAusenciasDaPessoa(pessoaId: string | undefined) {
  const dados = useAusenciasDaPessoaReal(pessoaId);
  const aGravar = useRef(false);
  useEffect(() => {
    if (aGravar.current && !dados.saving && pessoaId) avisarEscritaAusencias(pessoaId);
    aGravar.current = dados.saving;
  }, [dados.saving, pessoaId]);
  return dados;
}
