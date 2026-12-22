// A ligação de cada cliente ao seu portal (22/12/2026, migração 20270169600000). O código só passa por aqui quando se cria.
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

export interface LigacaoViva { id: string; created_at: string; ate: string; ultima_visita_em: string | null; visitas: number }

export function useLigacaoDoPortal(clienteId: string) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "ligacao-portal", clienteId],
    enabled: pronto && ehMae,
    retry: 1,
    queryFn: async (): Promise<{ semSql: boolean; ligacao: LigacaoViva | null }> => {
      try {
        return { semSql: false, ligacao: await lerBms<LigacaoViva | null>(dbBms.from("bmg_beta_portal_ligacoes").select("id, created_at, ate, ultima_visita_em, visitas").eq("cliente_id", clienteId).is("revogada_em", null).gt("ate", new Date().toISOString()).maybeSingle()) };
      } catch (e) {
        if (faltaSqlDoPercurso(e)) return { semSql: true, ligacao: null };
        throw e;
      }
    },
  });
}
export const useCriarPortal = () => useEscreverBms<string, string>((clienteId) => lerBms<string>(dbBms.rpc("bmg_beta_portal_link", { p_cliente: clienteId })), null);
export const useDesligarPortal = () => useEscreverBms<string, boolean>((clienteId) => lerBms<boolean>(dbBms.rpc("bmg_beta_portal_desligar", { p_cliente: clienteId })), "O portal deste cliente ficou desligado");
