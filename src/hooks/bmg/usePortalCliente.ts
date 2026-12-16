// BMG-Services (fase 5): o lado do cliente do portal (/portal-edificio). A conta do cliente não tem empresa nem anew_users: tudo vem
// só das RPC bmg_portal_* (o servidor filtra custos internos, responsáveis, notas e outras empresas; o ecrã mostra o que vem).
// Aprovar ou recusar uma estimativa: código SMS pela Edge Function bmg-portal (enviar_codigo, verificar_codigo) e depois a RPC.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { codigoBmg, emPreparacao, mensagemBmg, rpcBmg } from "./rpcBmg";
import { invocarBmgPortal } from "./edgeBmgPortal";
import type { DadosPedidoPortal, LeituraPortal, PortalEu, RelatorioPortal, RespostaPedidoPortal } from "./tiposF5";

const RAIZ = "bmg-portal-cliente";
const opcoes = {
  retry: (n: number, e: unknown) => !emPreparacao(e) && !codigoBmg(e) && n < 1,
  refetchOnWindowFocus: false,
  staleTime: 30_000,
} as const;

export { temAcessoPortalBmg } from "@/lib/auth/portalBmg";

export function usePortalEu(ativo = true) {
  return useQuery({
    queryKey: [RAIZ, "eu"],
    enabled: ativo,
    ...opcoes,
    staleTime: 60_000,
    queryFn: () => rpcBmg<PortalEu>("bmg_portal_eu", {}),
  });
}

export function usePortalLer(edificio: string | null | undefined) {
  return useQuery({
    queryKey: [RAIZ, "ler", edificio ?? null],
    enabled: !!edificio,
    ...opcoes,
    queryFn: () => rpcBmg<LeituraPortal>("bmg_portal_ler", { p_edificio: edificio }),
  });
}

export function usePortalRelatorioCliente(edificio: string | null | undefined, mes: string | null, ativo: boolean) {
  return useQuery({
    queryKey: [RAIZ, "relatorio", edificio ?? null, mes],
    enabled: !!edificio && ativo,
    ...opcoes,
    queryFn: () => rpcBmg<RelatorioPortal>("bmg_portal_ler_relatorio", { p_edificio: edificio, p_mes: mes }),
  });
}

function useEscritaCliente<V, R>(chamar: (v: V) => Promise<R>, ok?: (r: R, v: V) => string) {
  const qc = useQueryClient();
  return useMutation<R, unknown, V>({
    mutationFn: chamar,
    onSuccess: async (r, v) => {
      await qc.invalidateQueries({ queryKey: [RAIZ] });
      const t = ok?.(r, v);
      if (t) toast({ title: "Portal do cliente", description: t });
    },
    onError: (e) => toast({ title: "Não foi possível", description: mensagemBmg(e), variant: "destructive" }),
  });
}

export const useAceitarPrivacidade = () =>
  useEscritaCliente(() => rpcBmg<string>("bmg_portal_aceitar_privacidade", {}));

export const usePortalPedir = () =>
  useEscritaCliente((v: { edificio: string; dados: DadosPedidoPortal }) =>
    rpcBmg<RespostaPedidoPortal>("bmg_portal_pedir", { p_edificio: v.edificio, p_dados: v.dados }), (r) =>
    r.ocorrencia_numero ? `Avaria comunicada: ocorrência ${r.ocorrencia_numero}. Acompanhe o estado nesta página.`
      : r.estado === "convertido" ? "Avaria comunicada. Acompanhe o estado nesta página."
      : "Pedido enviado. O seu gestor responde nesta página.");

/** Pede o código SMS para decidir uma estimativa. Devolve o telemóvel mascarado. */
export const useEnviarCodigoEstimativa = () =>
  useEscritaCliente((estimativa: string) =>
    invocarBmgPortal<{ success: true; telefone_mascarado?: string }>({ action: "enviar_codigo", estimativa_id: estimativa }), (r) =>
    `Enviámos um código por SMS${r.telefone_mascarado ? ` para ${r.telefone_mascarado}` : ""}.`);

export const useVerificarCodigoEstimativa = () =>
  useEscritaCliente((v: { estimativa: string; codigo: string }) =>
    invocarBmgPortal<{ success: true; verified: true; valido_ate: string }>({ action: "verificar_codigo", estimativa_id: v.estimativa, codigo: v.codigo }));

export const useDecidirEstimativaPortal = () =>
  useEscritaCliente((v: { estimativa: string; aprovada: boolean; nota: string | null }) =>
    rpcBmg<{ estimativa_id: string; estado: string }>("bmg_portal_decidir_estimativa", { p_estimativa: v.estimativa, p_aprovada: v.aprovada, p_nota: v.nota }),
  (_r, v) => (v.aprovada ? "Estimativa aprovada. A equipa avança com a intervenção." : "Estimativa recusada."));
