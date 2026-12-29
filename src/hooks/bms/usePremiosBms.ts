// Os prémios por indicar pessoas e clientes (29/12/2026). Cada um lê só a sua carteira; o painel só abre a quem gere, e quem o decide é a base.
import { useQuery } from "@tanstack/react-query";
import type { Marco, MeusPremios, NovaIndicacao, RegrasPremios, TodosPremios } from "@/components/bms/premios/regrasPremios";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useOrgAtivaBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { useConta } from "@/hooks/bms/usePontoBms";

/** null: o SQL dos prémios ainda não correu nesta base. */
export function useMeusPremios(ligado = true) {
  const org = useOrgAtivaBms(), conta = useConta();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "premios", "meus", conta], enabled: !!org && conta !== undefined && ligado,
    queryFn: async (): Promise<MeusPremios | null> => { try { return await lerBms<MeusPremios>(dbBms.rpc("bmg_beta_premios_meus", { p_org: org })); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; } },
  });
}
export function useTodosPremios(ligado: boolean) {
  const org = useOrgAtivaBms(), conta = useConta();
  return useQuery({ queryKey: [CHAVE_BMS, org, "premios", "todos", conta], enabled: !!org && conta !== undefined && ligado, queryFn: () => lerBms<TodosPremios>(dbBms.rpc("bmg_beta_premios_todos", { p_org: org })) });
}
export const useIndicar = () => useEscreverBms((v: NovaIndicacao, org) => lerBms<MeusPremios>(dbBms.rpc("bmg_beta_premios_indicar", { p_org: org, p_dados: v })), null);
export const useGravarRegras = () => useEscreverBms((v: RegrasPremios, org) => lerBms<null>(dbBms.rpc("bmg_beta_premios_regras_gravar", { p_org: org, p_dados: v })), "Regras gravadas");
export type AcaoIndicacao = "recusar" | "repor" | "desligar" | "ligar" | "lead" | "confirmar";
const FEITO: Record<AcaoIndicacao, string> = { recusar: "Indicação recusada", repor: "Voltou a contar", desligar: "Desligada", ligar: "Ligada", lead: "Lead criada no Pipeline", confirmar: "Confirmada" };
export const useTratarIndicacao = () => useEscreverBms(
  (v: { id: string; acao: AcaoIndicacao; alvo?: string; motivo?: string }, org) => lerBms<null>(dbBms.rpc("bmg_beta_premios_tratar", { p_org: org, p_id: v.id, p_acao: v.acao, p_alvo: v.alvo ?? null, p_motivo: v.motivo ?? null })),
  (_r, v) => FEITO[v.acao],
);
export const usePagarPremios = () => useEscreverBms((v: { quem: string; total: number; dia: string }, org) => lerBms<number>(dbBms.rpc("bmg_beta_premios_pagar", { p_org: org, p_quem: v.quem, p_total: v.total, p_dia: v.dia })), "Pagamento registado");
export const useAnularPremio = () => useEscreverBms((v: { indicacao: string; marco: Marco; numero: number }, org) => lerBms<null>(dbBms.rpc("bmg_beta_premios_anular", { p_org: org, p_indicacao: v.indicacao, p_marco: v.marco, p_numero: v.numero })), "Voltou a ficar por pagar");
