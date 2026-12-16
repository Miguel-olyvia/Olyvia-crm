// BMG-Services (fase 4): Equipas (bmg_ler_equipas: pessoas do RH com horário, edifícios, carga e certificação), a Agenda
// operacional (bmg_ler_agenda: blocos calculados na leitura) e o painel operacional da Carteira (bmg_ler_operacao_carteira).
// Escritas com bmg.equipas.editar na empresa da pessoa ou na dona do edifício (o servidor decide).
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import type { FuncaoAtribuicao, LeituraAgenda, LeituraEquipas, LeituraOperacaoCarteira } from "./tiposF4";

export function useEquipas(orgEmpresa: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && !!orgEmpresa && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "equipas", orgEmpresa),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraEquipas>("bmg_ler_equipas", { p_org: orgEmpresa }),
  });
  return estadoLeitura(q, on);
}

/** A agenda da semana que contém `inicio` (YYYY-MM-DD). `orgEmpresa` null = todas as empresas onde vê as equipas. */
export function useAgenda(orgEmpresa: string | null, inicio: string, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "agenda", orgEmpresa, inicio),
    enabled: on,
    ...opcoesLeitura,
    placeholderData: (anterior: LeituraAgenda | undefined) => anterior,
    queryFn: () => rpcBmg<LeituraAgenda>("bmg_ler_agenda", { p_org: orgEmpresa, p_inicio: inicio }),
  });
  return estadoLeitura(q, on);
}

/** Os números do dia por edifício (limpezas, consumíveis, encomendas, FM). `orgEmpresa` = a empresa ativa. */
export function useOperacaoCarteira(orgEmpresa: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "operacao-carteira", orgEmpresa ?? null),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraOperacaoCarteira>("bmg_ler_operacao_carteira", { p_org: orgEmpresa ?? null }),
  });
  return estadoLeitura(q, on);
}

export type DadosAtribuicao = Partial<{
  id: string; pessoa_id: string; edificio_id: string; funcao: FuncaoAtribuicao; formado_em: string | null; desde: string | null; notas: string | null;
}>;

export const useAtribuirPessoa = () =>
  useEscritaBmg((d: DadosAtribuicao) => rpcBmg<string>("bmg_atribuir_pessoa", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Atribuição guardada." : "Pessoa atribuída ao edifício."),
  });

export const useTerminarAtribuicao = () =>
  useEscritaBmg((v: { id: string; ate?: string | null }) => rpcBmg<"terminada" | "apagada">("bmg_terminar_atribuicao", { p_id: v.id, p_ate: v.ate ?? null }), {
    ok: (r) => (r === "apagada" ? "A atribuição ainda não tinha começado: foi apagada." : "Atribuição terminada."),
  });

export interface DadosCertificacao {
  pessoa_id: string;
  inicio?: string | null;
  testes?: { modulo: string; nota: number | null }[];
  roleplays?: boolean[];
  execucoes?: number;
  meta_execucoes?: number;
  recertificacao?: string | null;
  notas?: string | null;
}

export const useGuardarCertificacao = () =>
  useEscritaBmg((d: DadosCertificacao) => rpcBmg<string>("bmg_guardar_certificacao", { p_dados: d }), { ok: "Certificação guardada." });
