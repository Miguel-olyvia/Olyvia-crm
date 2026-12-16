// BMG-Services (fase 2): o Método BMG (Parâmetros). Leitura da versão em vigor (ou de uma versão escolhida) e as escritas:
// nova versão (rascunho), guardar parâmetros e composição dos pacotes do rascunho, validar (Direção) e apagar o rascunho.
// Rascunho → validada → substituída; uma versão validada não se altera (BMG052). O servidor decide (f2-desenho-bd.md).
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type { MetodoLido, PacoteDef, VersaoMetodo } from "./tiposF2";

/** O Método da empresa ativa; `versao` null = a versão em vigor (validada; senão o rascunho). */
export function useMetodo(versao: string | null = null) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "metodo", versao),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<MetodoLido>("bmg_ler_metodo", { p_org: org, p_versao: versao }),
  });
  return {
    dados: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

export const useCriarVersaoMetodo = () => {
  const org = useOrgAtiva();
  return useEscritaBmg((v: { copiar_de?: string | null; nota?: string | null }) =>
    rpcBmg<string>("bmg_criar_versao_metodo", { p_org: org, p_copiar_de: v.copiar_de ?? null, p_nota: v.nota ?? null }), {
    ok: "Nova versão criada em rascunho (cópia da validada).",
  });
};

export const useGuardarParametros = () =>
  useEscritaBmg((v: { versao: string; valores: Record<string, number | null> }) =>
    rpcBmg<VersaoMetodo>("bmg_guardar_parametros", { p_versao: v.versao, p_valores: v.valores }), {
    ok: "Parâmetros guardados no rascunho.",
  });

export const useGuardarPacotesDef = () =>
  useEscritaBmg((v: { versao: string; pacotes: PacoteDef[] }) =>
    rpcBmg<VersaoMetodo>("bmg_guardar_pacotes_def", { p_versao: v.versao, p_pacotes: v.pacotes }), {
    ok: "Composição dos pacotes guardada no rascunho.",
  });

export const useValidarMetodo = () =>
  useEscritaBmg((v: { versao: string; nota?: string | null }) =>
    rpcBmg<VersaoMetodo>("bmg_validar_metodo", { p_versao: v.versao, p_nota: v.nota ?? null }), {
    ok: (r) => `Versão ${r?.versao ?? ""} validada: passa a ser a usada nos orçamentos.`,
  });

export const useApagarVersaoMetodo = () =>
  useEscritaBmg((v: { versao: string }) => rpcBmg<void>("bmg_apagar_versao_metodo", { p_versao: v.versao }), {
    ok: "Rascunho apagado.",
  });
