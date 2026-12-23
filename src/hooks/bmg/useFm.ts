// BMG-Services (fase 4): o FM de um edifício (BMGest, bmg_ler_fm): o gestor FM, o backlog de intervenções e os prazos legais e de
// contratos de prestadores. Escritas só com bmg.fm.editar na dona (o servidor decide). Mudar o termo de um prazo apaga a decisão.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import type { DecisaoPrazo, EstadoBacklog, HorizonteBacklog, LeituraFm, TipoPrazoFm } from "./tiposF4";

export function useFm(edificio: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "fm", edificio),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraFm>("bmg_ler_fm", { p_edificio: edificio }),
  });
  return estadoLeitura(q, on);
}

export type DadosBacklog = Partial<{
  id: string; edificio_id: string; intervencao: string; espaco_id: string | null; prioridade: "alta" | "media" | "baixa"; horizonte: HorizonteBacklog;
  estado: EstadoBacklog; estimativa: number | null; data_prevista: string | null; responsavel_pessoa_id: string | null; notas: string | null; duracao_min: number | null; hora_prevista: string | null;
}>;

export const useGuardarBacklog = () =>
  useEscritaBmg((d: DadosBacklog) => rpcBmg<string>("bmg_guardar_backlog", { p_dados: d }), { ok: (_r, v) => (v.id ? "Intervenção guardada." : "Intervenção acrescentada ao backlog.") });

export const useApagarBacklog = () => useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_backlog", { p_id: id }), { ok: "Intervenção apagada." });

export type DadosPrazo = Partial<{
  id: string; edificio_id: string; tipo: TipoPrazoFm; descricao: string; entidade: string | null; termo: string; decisao: DecisaoPrazo | null; notas: string | null;
}>;

export const useGuardarPrazo = () =>
  useEscritaBmg((d: DadosPrazo) => rpcBmg<string>("bmg_guardar_prazo", { p_dados: d }), { ok: (_r, v) => (v.id ? "Prazo guardado." : "Prazo criado.") });

export const useDecidirPrazo = () =>
  useEscritaBmg((v: { id: string; decisao: DecisaoPrazo | null; nota?: string | null }) =>
    rpcBmg<void>("bmg_decidir_prazo", { p_id: v.id, p_decisao: v.decisao, p_nota: v.nota ?? null }), {
    ok: (_r, v) => (v.decisao ? "Decisão registada." : "Decisão retirada."),
  });

export const useApagarPrazo = () => useEscritaBmg((id: string) => rpcBmg<void>("bmg_apagar_prazo", { p_id: id }), { ok: "Prazo apagado." });
