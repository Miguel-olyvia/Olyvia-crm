// Quem trouxe um cliente, um serviço novo ou um aumento de avença (30/12/2026, migração 20270189000000). É opcional; o prémio decide-se nos Prémios.
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import type { AumentoAvenca, Trouxe } from "@/components/bms/premios/regrasTrouxe";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

/** null: o SQL ainda não correu nesta base (o campo não aparece). */
export function useTrouxe(ligado = true) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "trouxe"], enabled: pronto && ehMae && ligado, staleTime: 60_000,
    queryFn: async (): Promise<Trouxe | null> => { try { return await lerBms<Trouxe>(dbBms.rpc("bmg_beta_trouxe_ler", { p_org: org })); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; } },
  });
}
export const useGravarTrouxe = () => useEscreverBms(
  (v: { negocio?: string; aumento?: string; quem: string | null }, org) => lerBms<null>(dbBms.rpc("bmg_beta_trouxe_gravar", { p_org: org, p_negocio: v.negocio ?? null, p_aumento: v.aumento ?? null, p_quem: v.quem })), null);
export const useMudarAvenca = () => useEscreverBms(
  (v: { contrato: string; valor: number; desde: string; nota: string; quem: string | null }, org) => lerBms<string>(dbBms.rpc("bmg_beta_avenca_mudar", { p_org: org, p_contrato: v.contrato, p_dados: { valor: v.valor, desde: v.desde, nota: v.nota, quem: v.quem } })), "Mudança da avença guardada");
export const useDesmarcarAvenca = () => useEscreverBms((v: AumentoAvenca, org) => lerBms<null>(dbBms.rpc("bmg_beta_avenca_desmarcar", { p_org: org, p_aumento: v.id })), "A mudança foi tirada");
