// BMG-Services (fase 1): a forma comum das escritas (mutations) do módulo: chama a RPC, avisa o resultado num toast (um por ação do
// utilizador, nunca em ciclo) e volta a ler o que o módulo leu na organização ativa (e o Inventário, quando mexe em stock).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { toast } from "@/hooks/use-toast";
import { invalidarBmg, invalidarInventario, mensagemBmg } from "./rpcBmg";

export const useOrgAtiva = (): string | null => useCompany().activeCompany?.id ?? null;

export function useEscritaBmg<V, R>(
  chamar: (v: V) => Promise<R>,
  opcoes: { ok?: string | ((r: R, v: V) => string); inventario?: boolean; silenciosa?: boolean } = {},
) {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<R, unknown, V>({
    mutationFn: chamar,
    onSuccess: async (r, v) => {
      await invalidarBmg(qc, org);
      if (opcoes.inventario) await invalidarInventario(qc);
      const t = typeof opcoes.ok === "function" ? opcoes.ok(r, v) : opcoes.ok;
      if (t && !opcoes.silenciosa) toast({ title: "Edifícios", description: t });
    },
    onError: (e) => {
      if (!opcoes.silenciosa) toast({ title: "Não foi possível", description: mensagemBmg(e), variant: "destructive" });
    },
  });
}
