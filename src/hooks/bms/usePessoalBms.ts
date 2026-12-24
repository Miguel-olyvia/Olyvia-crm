// As pessoas das quatro empresas vistas do lado do trabalho (23/12/2026, migração 20270171000000).
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import type { Pessoal, SemQuemVa } from "@/components/bms/pessoal/regrasPessoal";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

/** `null`: a base ainda não tem esta leitura. */
export function usePessoal() {
  const { org, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "pessoal"], enabled: pronto, staleTime: 30_000,
    queryFn: async (): Promise<Pessoal | null> => {
      try { return await lerBms<Pessoal>(dbBms.rpc("bmg_beta_pessoal", { p_org: org })); }
      catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
}

/** Os serviços marcados que ficaram sem quem vá. Sem a migração, nenhum. */
export function useSemQuemVa(refazerMs?: number) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "tarefas", "sem-quem-va"], enabled: pronto && ehMae, refetchInterval: refazerMs,
    queryFn: async (): Promise<SemQuemVa[]> => {
      try { return await lerBms<SemQuemVa[]>(dbBms.rpc("bmg_beta_sem_quem_va", { p_org: org })); }
      catch (e) { if (faltaSqlDoPercurso(e)) return []; throw e; }
    },
  });
}

export const useAcertarTecnico = () => useEscreverBms<{ pessoa: string; zona: string; oficios: string[] }, unknown>(
  ({ pessoa, zona, oficios }) => lerBms(dbBms.rpc("bmg_beta_tecnico_acertar", { p_pessoa: pessoa, p_zona: zona, p_oficios: oficios })), "Guardado");
