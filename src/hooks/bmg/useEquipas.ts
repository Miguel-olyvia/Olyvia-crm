// BMG-Services (fase 4): Equipas (bmg_ler_equipas: pessoas do RH com horário, edifícios, carga e certificação), a Agenda
// operacional (bmg_ler_agenda: blocos calculados na leitura) e o painel operacional da Carteira (bmg_ler_operacao_carteira).
// Escritas com bmg.equipas.editar na empresa da pessoa ou na dona do edifício (o servidor decide).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { aplicarMovimento, paramsMovimento, type Movimento } from "@/components/bmg/agenda/regrasGantt";
import { chaveBmg, mensagemBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import type { DetalheBloco, FuncaoAtribuicao, LeituraAgenda, LeituraEquipas, LeituraOperacaoCarteira, TipoBlocoAgenda } from "./tiposF4";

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
/** `aoVivo`: volta a ler a cada minuto, com o separador aberto (as tarefas em curso). */
export function useAgenda(orgEmpresa: string | null, inicio: string, ativo = true, aoVivo = false) {
  const org = useOrgAtiva();
  const on = !!org && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "agenda", orgEmpresa, inicio),
    enabled: on,
    ...opcoesLeitura,
    placeholderData: (anterior: LeituraAgenda | undefined) => anterior,
    refetchInterval: aoVivo ? 60_000 : false,
    queryFn: () => rpcBmg<LeituraAgenda>("bmg_ler_agenda", { p_org: orgEmpresa, p_inicio: inicio }),
  });
  return estadoLeitura(q, on);
}

/** O detalhe de uma tarefa da agenda (bmg_ler_bloco), lido quando se abre o painel. */
export function useDetalheBloco(tipo: TipoBlocoAgenda, ref: string, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "agenda-bloco", tipo, ref),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<DetalheBloco>("bmg_ler_bloco", { p_tipo: tipo, p_ref: ref }),
  });
  return estadoLeitura(q, on);
}

/**
 * Mover um bloco da agenda (bmg_mover_bloco): muda o dia, a pessoa e/ou as horas, só nesta instância ou em toda a série.
 * Atualização otimista na cache de useAgenda(orgEmpresa, inicio), reposta se o servidor recusar (o erro vai para um toast);
 * no fim a agenda e as equipas (carga) voltam a ler. O aviso de sucesso (com «Desfazer») fica para o ecrã.
 */
export function useMoverBloco(orgEmpresa: string | null, inicio: string) {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  const chave = chaveBmg(org, "agenda", orgEmpresa, inicio);
  return useMutation<unknown, unknown, Movimento, { antes: LeituraAgenda | undefined }>({
    mutationFn: (m) => rpcBmg<unknown>("bmg_mover_bloco", paramsMovimento(m)),
    onMutate: async (m) => {
      await qc.cancelQueries({ queryKey: chave });
      const antes = qc.getQueryData<LeituraAgenda>(chave);
      if (antes) qc.setQueryData<LeituraAgenda>(chave, { ...antes, blocos: aplicarMovimento(antes.blocos, m) });
      return { antes };
    },
    onError: (e, _m, ctx) => {
      if (ctx?.antes) qc.setQueryData(chave, ctx.antes);
      toast({ title: "Não foi possível mover o bloco", description: mensagemBmg(e), variant: "destructive" });
    },
    onSettled: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: chaveBmg(org, "agenda") }),
        qc.invalidateQueries({ queryKey: chaveBmg(org, "equipas") }),
      ]);
    },
  });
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
