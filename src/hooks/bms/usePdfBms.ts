// A proposta em PDF: a referência que a base dá a cada uma (migração 20270193000000) e a proposta tal como seguiu.
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso, type DocumentoProposta, type LinhaProposta, type Periodicidade } from "@/components/bms/percurso/regrasPercurso";
import type { paraFicha } from "@/components/bms/percurso/pdf/regrasPdf";
import type { TrabalhoUnico } from "@/components/bms/percurso/orcamento/contas";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

/** Reserva a referência do negócio, ou devolve a que já tem. `null` numa base sem o SQL «BMG 65». */
export async function lerReferencia(negocioId: string): Promise<string | null> {
  try { return await lerBms<string>(dbBms.rpc("bmg_beta_proposta_referencia", { p_negocio: negocioId })); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
}

export interface PropostaEnviada {
  cliente_id: string; titulo: string; linhas: LinhaProposta[]; documento?: DocumentoProposta | null; valor_mes: number; meses: number; iva_taxa: number; periodicidade: Periodicidade; duracao_meses: number;
  data_inicio: string; validade: string; mensagem: string | null; condicoes: string; created_at: string; trabalho?: Pick<TrabalhoUnico, "equipas" | "fds"> | null; referencia?: string | null;
}
export function usePropostaEnviada(id: string | null) {
  const { org } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "percursos", "pdf", id], enabled: !!id,
    queryFn: async () => {
      const ler = (mais: string) => lerBms<PropostaEnviada | null>(dbBms.from("bmg_beta_propostas").select(`cliente_id, titulo, linhas, valor_mes, meses, iva_taxa, periodicidade, duracao_meses, data_inicio, validade, mensagem, condicoes, created_at${mais}`).eq("id", id).maybeSingle());
      for (const mais of [", documento, trabalho, referencia", ", documento, trabalho", ", documento"]) try { return await ler(mais); } catch (e) { if (!faltaSqlDoPercurso(e)) throw e; }
      return ler("");
    },
  });
}

/** Completa a ficha do cliente que nasceu com esta proposta. */
export const useFichaDaProposta = () => useEscreverBms(async (v: { propostaId: string; dados: ReturnType<typeof paraFicha> }) => {
  const p = await lerBms<{ cliente_id: string }>(dbBms.from("bmg_beta_propostas").select("cliente_id").eq("id", v.propostaId).single());
  return lerBms(dbBms.from("bmg_beta_clientes").update(v.dados).eq("id", p.cliente_id).select("id").single());
}, null);
