// BMG-Services (fase 3): contratos-avença. Leituras: lista + KPI + «Renovações a tratar» (bmg_ler_contratos), ficha
// (bmg_ler_contrato) e os prazos sem valores (bmg_ler_prazos_contratos, o que o gestor FM vê dos contratos das outras empresas).
// Escritas (todas exigem bmg.contratos.editar na dona do edifício; o servidor decide): guardar (criar/editar), ativar, renovar,
// denunciar, retirar a denúncia, terminar, atualização anual e anular atualização. Erros: toast com a mensagem do servidor.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, lerTodas, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type {
  Contrato, ConsumiveisModo, DetalheContrato, IndiceAtualizacao, KpisContratos, PaginaContratos, Periodicidade, PrazoContrato,
  RenovacaoATratar, ServicoCodigo,
} from "./tiposF3";

/** Até quantos contratos se leem (5 empresas × 100 edifícios × 4 serviços = 2000). */
export const MAXIMO_CONTRATOS = 2000;

const KPIS_VAZIOS: KpisContratos = { ativos: 0, valor_mensal: 0, valor_anual: 0, renovacoes_60d: 0, denuncias_15d: 0, propostas: 0 };

/**
 * Todos os contratos que a sessão vê (estado «todos»): o filtro de estado e a pesquisa fazem-se no ecrã, para a lista e os
 * prazos das outras empresas se compararem com a lista completa. KPI e renovações vêm do servidor (não dependem do filtro).
 */
export function useContratos(filtros: { edificio_id?: string } = {}, ativo = true) {
  const org = useOrgAtiva();
  const f = { estado: "todos", ...(filtros.edificio_id ? { edificio_id: filtros.edificio_id } : {}) };
  const q = useQuery({
    queryKey: chaveBmg(org, "contratos", f),
    enabled: !!org && ativo,
    ...opcoesLeitura,
    queryFn: async () => {
      const { primeira, itens, total } = await lerTodas<Contrato, PaginaContratos>((limite, offset) =>
        rpcBmg<PaginaContratos>("bmg_ler_contratos", { p_org: org, p_filtros: f, p_limite: limite, p_offset: offset }), MAXIMO_CONTRATOS);
      return {
        itens,
        total,
        kpis: primeira?.kpis ?? KPIS_VAZIOS,
        renovacoes: Array.isArray(primeira?.renovacoes) ? primeira!.renovacoes : ([] as RenovacaoATratar[]),
        podeCriar: primeira?.pode_criar === true,
      };
    },
  });
  return {
    contratos: q.data?.itens ?? [],
    total: q.data?.total ?? 0,
    kpis: q.data?.kpis ?? null,
    renovacoes: q.data?.renovacoes ?? [],
    podeCriar: q.data?.podeCriar ?? false,
    /** Há mais contratos do que MAXIMO_CONTRATOS. */
    incompleta: !!q.data && q.data.itens.length < q.data.total,
    carregando: ativo && q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

export function useContrato(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "contrato", id),
    enabled: !!org && !!id,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<DetalheContrato>("bmg_ler_contrato", { p_id: id }),
  });
  return {
    detalhe: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
  };
}

/** Prazos (renovação, denúncia, fim) dos contratos em vigor, sem valores. `edificio` / `dias` opcionais. */
export function usePrazosContratos(opcoes: { edificio?: string | null; dias?: number | null; ativo?: boolean } = {}) {
  const org = useOrgAtiva();
  const ativo = opcoes.ativo ?? true;
  const q = useQuery({
    queryKey: chaveBmg(org, "contratos-prazos", opcoes.edificio ?? null, opcoes.dias ?? null),
    enabled: !!org && ativo,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<PrazoContrato[]>("bmg_ler_prazos_contratos", { p_org: org, p_edificio: opcoes.edificio ?? null, p_dias: opcoes.dias ?? null }),
  });
  return {
    prazos: Array.isArray(q.data) ? q.data : [],
    carregando: ativo && q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
  };
}

/** Os campos que bmg_guardar_contrato aceita. Sem `id` cria; com `id` só os campos que mudam (o servidor recusa outros). */
export type DadosContrato = Partial<{
  id: string; edificio_id: string; organization_id: string; servico_codigo: ServicoCodigo; servico_nome: string; service_id: string | null;
  valor_mensal_inicial: number; periodicidade: Periodicidade; inicio: string; duracao_meses: number; renovacao: string | null;
  renovacao_automatica: boolean; aviso_denuncia_dias: number; sla_urgente_h: number | null; sla_normal_h: number | null;
  consumiveis_modo: ConsumiveisModo; atualizacao_indice: IndiceAtualizacao; atualizacao_pct_prevista: number | null;
  notas: string | null; estado: "proposta" | "ativo";
}>;

export const useGuardarContrato = () =>
  useEscritaBmg((d: DadosContrato) => rpcBmg<string>("bmg_guardar_contrato", { p_dados: d }), {
    ok: (_r, v) => (v.id ? "Contrato guardado." : v.estado === "ativo" ? "Contrato criado e ativo." : "Proposta de contrato criada."),
  });

export const useAtivarContrato = () =>
  useEscritaBmg((id: string) => rpcBmg<void>("bmg_ativar_contrato", { p_id: id }), { ok: "Contrato ativo." });

export const useRenovarContrato = () =>
  useEscritaBmg((v: { id: string; nota?: string | null }) => rpcBmg<string>("bmg_renovar_contrato", { p_id: v.id, p_nota: v.nota ?? null }), {
    ok: (r) => `Contrato renovado${r ? ` até ${fDataCurta(r)}` : ""}.`,
  });

export interface ResultadoDenuncia { fim_em: string; dentro_do_prazo: boolean; denuncia_ate: string | null }

export const useDenunciarContrato = () =>
  useEscritaBmg((v: { id: string; comunicada_em: string; por: "cliente" | "bmg"; motivo?: string | null }) =>
    rpcBmg<ResultadoDenuncia>("bmg_denunciar_contrato", { p_id: v.id, p_comunicada_em: v.comunicada_em, p_por: v.por, p_motivo: v.motivo ?? null }), {
    ok: (r) => (r?.dentro_do_prazo === false
      ? `Denúncia registada fora do prazo: o contrato renova mais um ciclo e termina a ${fDataCurta(r.fim_em)}.`
      : `Denúncia registada: o contrato termina a ${fDataCurta(r?.fim_em)}.`),
  });

export const useRetirarDenuncia = () =>
  useEscritaBmg((v: { id: string; nota?: string | null }) => rpcBmg<void>("bmg_retirar_denuncia", { p_id: v.id, p_nota: v.nota ?? null }), {
    ok: "Denúncia retirada: o contrato volta a ativo.",
  });

export const useTerminarContrato = () =>
  useEscritaBmg((v: { id: string; fim_em: string; motivo: string }) =>
    rpcBmg<void>("bmg_terminar_contrato", { p_id: v.id, p_fim_em: v.fim_em, p_motivo: v.motivo }), { ok: "Contrato terminado." });

export interface ResultadoAtualizacao { valor_anterior: number; valor_novo: number; data_efeito: string }

export const useAtualizarContrato = () =>
  useEscritaBmg((v: { id: string; indice: IndiceAtualizacao; pct: number; data_efeito: string; comunicada_em: string; comunicada_ref?: string | null; nota?: string | null }) =>
    rpcBmg<ResultadoAtualizacao>("bmg_atualizar_contrato", {
      p_id: v.id, p_indice: v.indice, p_pct: v.pct, p_data_efeito: v.data_efeito, p_comunicada_em: v.comunicada_em,
      p_comunicada_ref: v.comunicada_ref ?? null, p_nota: v.nota ?? null,
    }), {
    ok: (r) => `Atualização registada${r ? `: ${fEurCurto(r.valor_anterior)} → ${fEurCurto(r.valor_novo)} por mês a partir de ${fDataCurta(r.data_efeito)}` : ""}.`,
  });

export const useAnularAtualizacao = () =>
  useEscritaBmg((v: { id: string; motivo: string }) => rpcBmg<void>("bmg_anular_atualizacao", { p_id: v.id, p_motivo: v.motivo }), {
    ok: "Atualização anulada.",
  });

function fDataCurta(v: string | null | undefined): string {
  if (!v) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
}
const fEurCurto = (v: number | null | undefined) =>
  v == null ? "—" : Number(v).toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
