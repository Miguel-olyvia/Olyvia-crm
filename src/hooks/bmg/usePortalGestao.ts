// BMG-Services (fase 5): a gestão do portal do cliente (bmg.portal.gerir na dona): acessos, pedidos recebidos e «ver como o cliente»
// (bmg_portal_ler em modo gestão, só de leitura). O convite passa pela Edge Function bmg-portal (cria/liga a conta e envia o email);
// se ela falhar (ex.: ainda não publicada) o toast mostra a mensagem. O servidor decide sempre.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { chaveBmg, invalidarBmg, mensagemBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import { invocarBmgPortal } from "./edgeBmgPortal";
import type { DadosAcessoPortal, LeituraPortal, LeituraPortalAcessos, RelatorioPortal, RespostaConvite, ServicoPortal } from "./tiposF5";

export function usePortalAcessos(ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "portal-acessos"),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraPortalAcessos>("bmg_ler_portal_acessos", { p_org: org }),
  });
  return estadoLeitura(q, on);
}

/** A página do portal de um edifício, como o cliente a vê (pré-visualização da gestão). */
export function usePortalPreVisualizacao(edificio: string | null | undefined) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio;
  const q = useQuery({
    queryKey: chaveBmg(org, "portal-ver", edificio),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraPortal>("bmg_portal_ler", { p_edificio: edificio }),
  });
  return estadoLeitura(q, on);
}

export function usePortalRelatorioGestao(edificio: string | null | undefined, mes: string | null, ativo: boolean) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "portal-relatorio", edificio, mes),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<RelatorioPortal>("bmg_portal_ler_relatorio", { p_edificio: edificio, p_mes: mes }),
  });
  return estadoLeitura(q, on);
}

export const useGuardarAcessoPortal = () =>
  useEscritaBmg((d: DadosAcessoPortal) => rpcBmg<string>("bmg_guardar_portal_utilizador", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Acesso guardado." : "Acesso criado. Falta enviar o convite."),
  });

export const useSuspenderAcessoPortal = () =>
  useEscritaBmg((v: { id: string; suspender: boolean }) =>
    rpcBmg<string>("bmg_suspender_portal_utilizador", { p_id: v.id, p_suspender: v.suspender }), {
    ok: (r) => (r === "suspenso" ? "Acesso suspenso: o cliente deixa de entrar." : "Acesso reativado."),
  });

export const useRevogarAcessoPortal = () =>
  useEscritaBmg((v: { id: string; motivo: string | null }) => rpcBmg<void>("bmg_revogar_portal_utilizador", { p_id: v.id, p_motivo: v.motivo }), {
    ok: "Acesso revogado: o cliente deixou de entrar.",
  });

export type AcaoPedido = "converter" | "responder" | "recusar";

export const useTratarPedidoPortal = () =>
  useEscritaBmg((v: { id: string; acao: AcaoPedido; resposta?: string | null; servico?: ServicoPortal | null; prioridade?: "alta" | "media" | "baixa" }) => {
    const d: Record<string, unknown> = {};
    if (v.resposta) d.resposta = v.resposta;
    if (v.servico) d.servico = v.servico;
    if (v.prioridade) d.prioridade = v.prioridade;
    return rpcBmg<{ estado: string; ocorrencia_id: string | null }>("bmg_portal_tratar_pedido", { p_id: v.id, p_acao: v.acao, p_dados: d });
  }, {
    ok: (_r, v) => (v.acao === "converter" ? "Pedido convertido em ocorrência." : v.acao === "responder" ? "Resposta enviada ao cliente." : "Pedido recusado."),
  });

/** «Convidar» (Edge Function bmg-portal, ação convidar). Os avisos do email (SMTP) aparecem no toast. */
export function useConvidarPortal() {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<RespostaConvite, unknown, { id: string; novaPassword?: boolean }>({
    mutationFn: (v) => invocarBmgPortal<RespostaConvite>({
      action: "convidar", utilizador_id: v.id, login_url: `${window.location.origin}/auth`, ...(v.novaPassword ? { nova_password: true } : {}),
    }),
    onSuccess: async (r) => {
      await invalidarBmg(qc, org);
      toast({
        title: r.smtp_warning ? "Acesso ligado, email por enviar" : "Convite enviado",
        description: r.message ?? "Convite enviado.",
        variant: r.smtp_warning ? "destructive" : undefined,
      });
    },
    onError: async (e) => {
      await invalidarBmg(qc, org);
      toast({ title: "Não foi possível convidar", description: mensagemBmg(e), variant: "destructive" });
    },
  });
}
