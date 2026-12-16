// BMG-Services (F2b, 16/12): o questionário das leads configurável pela Direção. Leituras (a configuração de uma versão e o
// questionário de uma lead, presa à sua versão) e as escritas do editor (rascunho, secções, perguntas, linhas fixas, ordem,
// validar, apagar). Tudo por RPC bmg_quest_*; o servidor decide e os erros BMG100–BMG106 chegam com o texto do servidor.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type { QuestLead, QuestLido, SeccaoQuest, VersaoQuest } from "./tiposQuest";

const estado = <T,>(q: { data?: T; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }) => ({
  dados: q.data ?? null,
  carregando: q.isLoading,
  emPreparacao: q.isError && emPreparacao(q.error),
  erro: q.isError && !emPreparacao(q.error) ? q.error : null,
  recarregar: q.refetch,
});

/** O questionário de uma lead (a versão a que está presa), com respostas, visibilidade e estados dos gates. */
export function useQuestLead(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "quest-lead", id),
    enabled: !!org && !!id,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<QuestLead>("bmg_quest_ler_lead", { p_id: id }),
  });
  return estado(q);
}

/** A configuração: `versao` null = a validada em vigor. */
export function useQuest(versao: string | null = null) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "quest", versao),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<QuestLido>("bmg_quest_ler", { p_org: org, p_versao: versao }),
  });
  return estado(q);
}

export const useCriarRascunhoQuest = () => {
  const org = useOrgAtiva();
  return useEscritaBmg((v: { copiar_de?: string | null; nota?: string | null }) =>
    rpcBmg<string>("bmg_quest_criar_rascunho", { p_org: org, p_copiar_de: v.copiar_de ?? null, p_nota: v.nota ?? null }), {
    ok: "Novo rascunho do questionário criado (cópia da versão validada).",
  });
};

export const useValidarQuest = () =>
  useEscritaBmg((v: { versao: string; nota?: string | null }) =>
    rpcBmg<VersaoQuest>("bmg_quest_validar", { p_versao: v.versao, p_nota: v.nota ?? null }), {
    ok: (r) => `Questionário v${r?.versao ?? ""} validado: as leads novas passam a usá-lo.`,
  });

export const useApagarRascunhoQuest = () =>
  useEscritaBmg((v: { versao: string }) => rpcBmg<void>("bmg_quest_apagar_rascunho", { p_versao: v.versao }), {
    ok: "Rascunho do questionário apagado.",
  });

/* ------------------------------------------------------------------ as RPC da gravação automática do editor ------------------------------------------------------------------ */

export const rpcQuest = {
  seccao: (versao: string, dados: Record<string, unknown>) => rpcBmg<SeccaoQuest>("bmg_quest_guardar_seccao", { p_versao: versao, p_dados: dados }),
  pergunta: (versao: string, dados: Record<string, unknown>) => rpcBmg<SeccaoQuest>("bmg_quest_guardar_pergunta", { p_versao: versao, p_dados: dados }),
  linha: (versao: string, dados: Record<string, unknown>) => rpcBmg<SeccaoQuest>("bmg_quest_guardar_linha", { p_versao: versao, p_dados: dados }),
  apagar: (versao: string, tipo: "seccao" | "pergunta" | "linha", id: string) => rpcBmg<void>("bmg_quest_apagar", { p_versao: versao, p_tipo: tipo, p_id: id }),
  ordenar: (versao: string, tipo: "seccao" | "pergunta" | "linha", ids: string[]) => rpcBmg<void>("bmg_quest_ordenar", { p_versao: versao, p_tipo: tipo, p_ids: ids }),
};
