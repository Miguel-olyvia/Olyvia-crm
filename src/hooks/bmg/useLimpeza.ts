// BMG-Services (fase 4): limpeza e consumíveis da arrecadação de um edifício (BMClean). Leituras: bmg_ler_limpeza (plano, faixa
// dos 14 dias, registos recentes) e bmg_ler_consumiveis (arrecadações, artigos, pedidos, consumos). Escritas (o servidor decide:
// bmg.limpeza.editar para planear, mínimos, arrecadação e tratar pedidos; bmg.limpeza.registar para «Feita», consumos e pedir
// reposição): erros em toast com a mensagem do servidor; depois de cada escrita o módulo volta a ler (e o Inventário, no consumo).
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type { LeituraConsumiveis, LeituraLimpeza } from "./tiposF4";

/** O estado comum das leituras da fase 4 (dados, a carregar, em preparação, erro). */
export function estadoLeitura<T>(q: { data?: T; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }, ativo: boolean) {
  return {
    dados: q.data ?? null,
    carregando: ativo && q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}
export function useLimpeza(edificio: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "limpeza", edificio),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraLimpeza>("bmg_ler_limpeza", { p_edificio: edificio, p_dias: 14 }),
  });
  return estadoLeitura(q, on);
}

export function useConsumiveis(edificio: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && !!edificio && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "consumiveis", edificio),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<LeituraConsumiveis>("bmg_ler_consumiveis", { p_edificio: edificio }),
  });
  return estadoLeitura(q, on);
}

/** Produtos da empresa da arrecadação, para «Novo artigo». */
export function useProdutosArrecadacao(arrecadacao: string | null | undefined, pesquisa: string) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "produtos-arrecadacao", arrecadacao, pesquisa.trim()),
    enabled: !!org && !!arrecadacao,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<{ product_id: string; nome: string; sku: string | null; unidade: string | null; inteiro: boolean; na_arrecadacao: boolean }[]>(
      "bmg_produtos_arrecadacao", { p_arrecadacao: arrecadacao, p_pesquisa: pesquisa.trim() || null, p_limite: 50 }),
  });
  return { produtos: Array.isArray(q.data) ? q.data : [], carregando: q.isLoading };
}

export type DadosTarefaLimpeza = Partial<{
  id: string; edificio_id: string; organization_id: string; tarefa: string; espaco_id: string | null; frequencia_dias: number;
  ultima_em: string | null; responsavel_pessoa_id: string | null; notas: string | null; ativa: boolean; duracao_min: number | null; hora_prevista: string | null;
}>;

export const useGuardarTarefaLimpeza = () =>
  useEscritaBmg((d: DadosTarefaLimpeza) => rpcBmg<string>("bmg_guardar_tarefa_limpeza", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Tarefa de limpeza guardada." : "Tarefa de limpeza criada."),
  });

export const useApagarTarefaLimpeza = () =>
  useEscritaBmg((id: string) => rpcBmg<"apagada" | "arquivada">("bmg_apagar_tarefa_limpeza", { p_id: id }), {
    ok: (r) => (r === "arquivada" ? "A tarefa tinha registos: ficou arquivada." : "Tarefa apagada."),
  });

export interface ResultadoFeita { registo_id: string; ultima_em: string; proxima_em: string; pessoa_id: string | null; pessoa_nome: string | null }

export const useLimpezaFeita = () =>
  useEscritaBmg((v: { tarefa: string; dia?: string | null; pessoa?: string | null; nota?: string | null }) =>
    rpcBmg<ResultadoFeita>("bmg_limpeza_feita", { p_tarefa: v.tarefa, p_dia: v.dia ?? null, p_pessoa: v.pessoa ?? null, p_nota: v.nota ?? null }), {
    ok: (r) => `Limpeza registada${r?.pessoa_nome ? ` (${r.pessoa_nome})` : ""}.`,
  });

export const useAnularLimpeza = () =>
  useEscritaBmg((v: { registo: string; motivo: string }) => rpcBmg<{ ultima_em: string | null; proxima_em: string }>("bmg_anular_limpeza", {
    p_registo: v.registo, p_motivo: v.motivo,
  }), { ok: "Registo de limpeza anulado." });

export const useCriarArrecadacao = () =>
  useEscritaBmg((v: { edificio: string; org?: string | null; nome?: string | null }) =>
    rpcBmg<string>("bmg_criar_arrecadacao", { p_edificio: v.edificio, p_org: v.org ?? null, p_nome: v.nome ?? null }), {
    ok: "Arrecadação criada no Inventário.", inventario: true,
  });

export const useGuardarConsumivel = () =>
  useEscritaBmg((v: { arrecadacao: string; produto: string; minimo: number; maximo?: number | null }) =>
    rpcBmg<void>("bmg_guardar_consumivel", { p_arrecadacao: v.arrecadacao, p_produto: v.produto, p_minimo: v.minimo, p_maximo: v.maximo ?? null }), {
    ok: "Mínimo do artigo guardado.", inventario: true,
  });

export interface ResultadoConsumo { consumo_id: string; stock_movement_id: string; documento: string; saldo_apos: number; abaixo_minimo: boolean }

export const useRegistarConsumo = () =>
  useEscritaBmg((v: { arrecadacao: string; produto: string; quantidade: number; nota?: string | null }) =>
    rpcBmg<ResultadoConsumo>("bmg_registar_consumo", { p_arrecadacao: v.arrecadacao, p_produto: v.produto, p_quantidade: v.quantidade, p_nota: v.nota ?? null }), {
    ok: (r) => `Consumo registado${r?.documento ? ` (${r.documento})` : ""}${r?.abaixo_minimo ? ": o artigo ficou no mínimo ou abaixo" : ""}.`,
    inventario: true,
  });

export const usePedirReposicao = () =>
  useEscritaBmg((v: { arrecadacao: string; produto: string; quantidade?: number | null; nota?: string | null }) =>
    rpcBmg<string>("bmg_pedir_reposicao", { p_arrecadacao: v.arrecadacao, p_produto: v.produto, p_quantidade: v.quantidade ?? null, p_nota: v.nota ?? null }), {
    ok: "Pedido de reposição registado. A encomenda ou a transferência faz-se no Inventário.",
  });

export const useTratarReposicao = () =>
  useEscritaBmg((v: { id: string; estado: "em_curso" | "satisfeito" | "anulado"; nota?: string | null }) =>
    rpcBmg<void>("bmg_tratar_reposicao", { p_id: v.id, p_estado: v.estado, p_purchase_order: null, p_nota: v.nota ?? null }), {
    ok: (_r, v) => (v.estado === "anulado" ? "Pedido de reposição anulado." : v.estado === "satisfeito" ? "Pedido de reposição satisfeito." : "Pedido de reposição em curso."),
  });
