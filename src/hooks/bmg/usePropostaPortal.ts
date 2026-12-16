// BMG-Services (F2d, 16/12): o lado do comercial da proposta guardada e publicada no portal do prospect.
//  - textos ajustados: bmg_ler_proposta_textos / bmg_guardar_proposta_textos (gravação automática em ajustes.tsx);
//  - estado no portal: bmg_ler_proposta_portal (pode publicar e porquê não, publicação, acesso, pacote para o fecho);
//  - publicar (ou reenviar o convite): Edge Function bmg-portal, ação publicar_proposta (cria/liga a conta e envia o email);
//  - revogar: bmg_despublicar_proposta_portal;
//  - pré-visualização do conteúdo congelado: bmg_portal_ler_proposta em modo «gestao» (só leitura, não conta como vista).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { chaveBmg, emPreparacao, invalidarBmg, mensagemBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { invocarBmgPortal } from "./edgeBmgPortal";
import type { LeituraPropostaPortal, PropostaNoPortal, RespostaPublicar, TextosGuardados, TextosProposta } from "./tiposF2d";

export function useTextosProposta(id: string | null | undefined) {
  const org = useOrgAtiva();
  return useQuery({
    queryKey: chaveBmg(org, "proposta-textos", id),
    enabled: !!id,
    ...opcoesLeitura,
    // os ajustes passam a ser do servidor: sem voltar a ler enquanto a página está aberta (o estado local manda)
    staleTime: Infinity,
    queryFn: () => rpcBmg<TextosProposta>("bmg_ler_proposta_textos", { p_id: id }),
  });
}

/** Grava os textos (por omissão junta as chaves; null apaga). `gerados` = os textos gerados nesse momento (ficam no congelado). */
export const guardarTextosProposta = (id: string, textos: Record<string, string | null>, o: { substituir?: boolean; gerados?: Record<string, string | null> | null } = {}) =>
  rpcBmg<TextosGuardados>("bmg_guardar_proposta_textos", {
    p_id: id, p_textos: textos, p_substituir: !!o.substituir, p_gerados: o.gerados ?? null,
  });

export function usePropostaPortal(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "proposta-portal", id),
    enabled: !!org && !!id,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<PropostaNoPortal>("bmg_ler_proposta_portal", { p_id: id }),
  });
  return {
    dados: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

/** A pré-visualização do conteúdo congelado (modo gestão: não conta como vista). */
export function usePreVisualizacaoProposta(publicacao: string | null | undefined) {
  const org = useOrgAtiva();
  return useQuery({
    queryKey: chaveBmg(org, "proposta-previsualizar", publicacao),
    enabled: !!publicacao,
    ...opcoesLeitura,
    staleTime: Infinity,
    queryFn: () => rpcBmg<LeituraPropostaPortal>("bmg_portal_ler_proposta", { p_publicacao: publicacao }),
  });
}

/** Publicar no portal (ou reenviar o convite). Pela Edge Function: se ainda não estiver publicada, o toast di-lo. */
export function usePublicarProposta() {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<RespostaPublicar, unknown, { id: string }>({
    mutationFn: (v) => invocarBmgPortal<RespostaPublicar>({
      action: "publicar_proposta", oportunidade_id: v.id,
      ...(typeof window !== "undefined" ? { login_url: `${window.location.origin}/auth` } : {}),
    }),
    onSuccess: async (r) => {
      await invalidarBmg(qc, org);
      toast({
        title: "Edifícios",
        description: r?.message || (r?.ja_publicada ? "Convite reenviado." : "Proposta publicada no portal do cliente."),
        ...(r?.smtp_warning ? { variant: "destructive" as const } : {}),
      });
    },
    onError: async (e) => {
      // a publicação pode ter ficado feita antes do erro (ex.: conta): volta a ler o estado
      await invalidarBmg(qc, org);
      toast({ title: "Não foi possível publicar", description: mensagemBmg(e), variant: "destructive" });
    },
  });
}

export const useDespublicarProposta = () =>
  useEscritaBmg((v: { id: string; motivo?: string | null }) =>
    rpcBmg<{ publicacao_id: string; estado: "revogada"; acesso_revogado: boolean }>("bmg_despublicar_proposta_portal", { p_id: v.id, p_motivo: v.motivo ?? null }), {
    ok: (r) => `Acesso à proposta revogado${r?.acesso_revogado ? " (a conta de prospect deixou de entrar no portal)" : ""}.`,
  });
