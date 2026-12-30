// O histórico de um negócio, e a renovação de um contrato (migração 20270170300000).
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { linhasDoHistorico, type ContratoDatas, type Evento, type LinhaHistorico, type PagamentoDatas, type PropostaDatas } from "@/components/bms/percurso/regrasHistorico";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import type { Negocio } from "@/lib/bms/tipos";

/** `null` numa base que ainda não o guarda. Só se lê quando alguém o abre. */
export function useHistoricoNegocio(n: Negocio | null, ativo: boolean) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "historico", n?.id], enabled: pronto && ehMae && ativo && !!n,
    queryFn: async (): Promise<LinhaHistorico[] | null> => {
      try {
        const [eventos, propostas, contratos] = await Promise.all([
          lerBms<Evento[]>(dbBms.from("bmg_beta_negocio_eventos").select("id, tipo, dados, quem_nome, created_at").eq("negocio_id", n!.id).order("created_at", { ascending: false }).limit(200)),
          lerBms<PropostaDatas[]>(dbBms.from("bmg_beta_propostas").select("id, created_at, respondida_em, estado, motivo_recusa").eq("negocio_id", n!.id).order("created_at", { ascending: false }).limit(50)),
          lerBms<ContratoDatas[]>(dbBms.from("bmg_beta_contratos").select("id, assinado_em, bmg_assinado_em").eq("negocio_id", n!.id).is("deleted_at", null).limit(20)),
        ]);
        const pagamentos = contratos.length ? await lerBms<PagamentoDatas[]>(dbBms.from("bmg_beta_faturas").select("id, paga_em, descricao").in("contrato_id", contratos.map((c) => c.id)).eq("estado", "paga").order("paga_em").limit(20)) : [];
        return linhasDoHistorico({ criado: n!.created_at, eventos, propostas, contratos, pagamentos, unica: n!.valor_unico != null });
      } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
}

export interface ContratoRenovado { id: string; titulo: string; proposta_id: string | null; data_fim: string | null }
/** O contrato que este negócio renova: a proposta nova parte da que lhe deu origem e começa no dia a seguir. */
export function useContratoRenovado(id: string | null | undefined) {
  const { org } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "contratos", "renovado", id], enabled: !!id,
    queryFn: () => lerBms<ContratoRenovado | null>(dbBms.from("bmg_beta_contratos").select("id, titulo, proposta_id, data_fim").eq("id", id).maybeSingle()),
  });
}

/** Abre a renovação no Pipeline (ou devolve a que já lá está): o identificador do negócio. */
export const useRenovarContrato = () => useEscreverBms<string, string>((contrato) => lerBms<string>(dbBms.rpc("bmg_beta_contrato_renovar", { p_contrato: contrato })), null);
