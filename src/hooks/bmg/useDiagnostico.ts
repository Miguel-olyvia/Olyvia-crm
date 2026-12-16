// BMG-Services (F2e, 16/12): o diagnóstico estruturado. Leitura do separador (bmg_diag_ler: problemas, estado, sugestões,
// cobertura, legado, zonas e fotografias do levantamento), as escritas da ficha (sem toast de sucesso: passam pela gravação
// automática, autoGravar) e a biblioteca de problemas típicos dos Parâmetros (rascunho → a Direção valida → imutável).
// O servidor decide tudo: lead = bmg.comercial.*, biblioteca = bmg.metodo.*; os erros BMG110–BMG118 chegam com o texto do servidor.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type { BibliotecaLida, DadosProblema, DiagLido, EstadoDiag, ItemBiblioteca, ProblemaDiag, ResultadoProblema, VersaoBib } from "./tiposDiag";

const estado = <T,>(q: { data?: T; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }) => ({
  dados: q.data ?? null,
  carregando: q.isLoading,
  emPreparacao: q.isError && emPreparacao(q.error),
  erro: q.isError && !emPreparacao(q.error) ? q.error : null,
  recarregar: q.refetch,
});

/** O separador Diagnóstico de uma lead. */
export function useDiagnostico(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "diag", id),
    enabled: !!org && !!id,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<DiagLido>("bmg_diag_ler", { p_id: id }),
  });
  return estado(q);
}

/** As RPC da ficha (chamadas pela gravação automática; o toast de erro é dela). */
export const rpcDiag = {
  adicionar: (lead: string, dados: DadosProblema = {}, sugestao: string | null = null) =>
    rpcBmg<ResultadoProblema>("bmg_diag_adicionar", { p_id: lead, p_dados: dados, p_sugestao: sugestao }),
  editar: (problema: string, dados: DadosProblema) => rpcBmg<ResultadoProblema>("bmg_diag_editar", { p_problema: problema, p_dados: dados }),
  marcar: (problema: string, naProposta: boolean) =>
    rpcBmg<ResultadoProblema>("bmg_diag_marcar_proposta", { p_problema: problema, p_na_proposta: naProposta }),
  apagar: (problema: string) => rpcBmg<{ estado: EstadoDiag }>("bmg_diag_apagar", { p_problema: problema }),
  ordenar: (lead: string, ids: string[]) => rpcBmg<{ problemas: ProblemaDiag[]; estado: EstadoDiag }>("bmg_diag_ordenar", { p_id: lead, p_ids: ids }),
};

/* ------------------------------------------------------------------ biblioteca (Parâmetros) ------------------------------------------------------------------ */

/** A biblioteca: `versao` null = a validada em vigor. */
export function useBibliotecaDiag(versao: string | null = null) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "diag-bib", versao),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<BibliotecaLida>("bmg_diag_bib_ler", { p_org: org, p_versao: versao }),
  });
  return estado(q);
}

export const rpcBib = {
  guardarItem: (versao: string, dados: Record<string, unknown>) => rpcBmg<ItemBiblioteca>("bmg_diag_bib_guardar_item", { p_versao: versao, p_dados: dados }),
  apagarItem: (versao: string, item: string) => rpcBmg<void>("bmg_diag_bib_apagar_item", { p_versao: versao, p_item: item }),
  ordenar: (versao: string, ids: string[]) => rpcBmg<void>("bmg_diag_bib_ordenar", { p_versao: versao, p_ids: ids }),
};

export const useCriarRascunhoBib = () => {
  const org = useOrgAtiva();
  return useEscritaBmg((v: { copiar_de?: string | null; nota?: string | null }) =>
    rpcBmg<string>("bmg_diag_bib_criar_rascunho", { p_org: org, p_copiar_de: v.copiar_de ?? null, p_nota: v.nota ?? null }), {
    ok: "Novo rascunho da biblioteca criado (cópia da versão validada).",
  });
};

export const useValidarBib = () =>
  useEscritaBmg((v: { versao: string; nota?: string | null }) =>
    rpcBmg<VersaoBib>("bmg_diag_bib_validar", { p_versao: v.versao, p_nota: v.nota ?? null }), {
    ok: (r) => `Biblioteca v${r?.versao ?? ""} validada: as sugestões das leads passam a usá-la.`,
  });

export const useApagarRascunhoBib = () =>
  useEscritaBmg((v: { versao: string }) => rpcBmg<void>("bmg_diag_bib_apagar_rascunho", { p_versao: v.versao }), {
    ok: "Rascunho da biblioteca apagado.",
  });
