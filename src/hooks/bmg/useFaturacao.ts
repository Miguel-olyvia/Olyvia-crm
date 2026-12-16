// BMG-Services (fase 3): faturação de CONTROLO INTERNO (a fatura é emitida no software certificado; aqui regista-se o número, a
// data e o valor com IVA). Leituras: a página do mês (bmg_ler_faturacao: KPI, avenças, extras, cobrança por condomínio), as faturas
// registadas (bmg_ler_faturas, paginada) e a ficha (bmg_ler_fatura). Escritas (bmg.faturacao.editar na dona do edifício; o
// servidor decide): gerar avenças, anular/repor avença, registar/anular fatura, registar/anular cobrança.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type { DetalheFatura, EstadoCobranca, MeioPagamento, PaginaFaturacao, PaginaFaturas } from "./tiposF3";

/** A página Faturação de um mês (`mes` = «YYYY-MM-01»; null = mês corrente no servidor). */
export function useFaturacao(mes: string | null) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "faturacao", mes),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<PaginaFaturacao>("bmg_ler_faturacao", { p_org: org, p_mes: mes }),
  });
  return {
    dados: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

export interface FiltrosFaturas {
  edificio_id?: string;
  empresa_org_id?: string;
  cobranca?: EstadoCobranca;
  /** «AAAA-MM» de emissão. */
  mes?: string;
  pesquisa?: string;
  incluir_anuladas?: boolean;
}

export const FATURAS_POR_PAGINA = 50;

export function useFaturas(filtros: FiltrosFaturas, pagina = 0) {
  const org = useOrgAtiva();
  const f = Object.fromEntries(Object.entries(filtros).filter(([, v]) => v !== undefined && v !== "")) as FiltrosFaturas;
  const q = useQuery({
    queryKey: chaveBmg(org, "faturas", f, pagina),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<PaginaFaturas>("bmg_ler_faturas", {
      p_org: org, p_filtros: f, p_limite: FATURAS_POR_PAGINA, p_offset: pagina * FATURAS_POR_PAGINA,
    }),
  });
  return {
    faturas: q.data?.itens ?? [],
    total: q.data?.total ?? 0,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

export function useFatura(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "fatura", id),
    enabled: !!org && !!id,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<DetalheFatura>("bmg_ler_fatura", { p_id: id }),
  });
  return {
    detalhe: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
  };
}

export interface ResultadoGerarAvencas {
  mes: string;
  criadas: number;
  ja_existiam: number;
  contratos_renovados_ou_terminados: number;
  limite_faturacao: string | null;
}

export function useGerarAvencas() {
  const org = useOrgAtiva();
  return useEscritaBmg((v: { mes: string | null }) => rpcBmg<ResultadoGerarAvencas>("bmg_gerar_avencas", { p_org: org, p_mes: v.mes }), {
    ok: (r) => (r?.criadas
      ? `${r.criadas === 1 ? "1 avença gerada" : `${r.criadas} avenças geradas`}${r.ja_existiam ? ` (${r.ja_existiam} já existiam)` : ""}.`
      : "Não havia avenças novas a gerar."),
  });
}

export const useAnularAvenca = () =>
  useEscritaBmg((v: { id: string; motivo: string | null; repor?: boolean }) =>
    rpcBmg<void>("bmg_anular_avenca", { p_id: v.id, p_motivo: v.motivo, p_repor: v.repor ?? false }), {
    ok: (_r, v) => (v.repor ? "Avença reposta: volta a estar por faturar." : "Avença anulada."),
  });

/** «Marcar como faturado»: o registo da fatura emitida no software certificado. Itens da mesma empresa e do mesmo edifício. */
export interface DadosRegistarFatura {
  edificio_id: string;
  organization_id: string;
  numero: string;
  data_emissao: string;
  data_vencimento?: string | null;
  /** Total da fatura com IVA, como no software. */
  valor_total: number;
  notas?: string | null;
  avencas: string[];
  ocorrencias: string[];
}

export const useRegistarFatura = () =>
  useEscritaBmg((d: DadosRegistarFatura) => rpcBmg<string>("bmg_registar_fatura", { p_dados: d }), {
    ok: (_r, v) => `Fatura ${v.numero} registada.`,
  });

export const useAnularFatura = () =>
  useEscritaBmg((v: { id: string; motivo: string }) => rpcBmg<void>("bmg_anular_fatura", { p_id: v.id, p_motivo: v.motivo }), {
    ok: "Registo da fatura anulado: as avenças e os extras voltam a estar por faturar.",
  });

export interface DadosCobranca {
  fatura_id: string;
  data: string;
  valor: number;
  meio: MeioPagamento;
  referencia?: string | null;
  notas?: string | null;
}

export const useRegistarCobranca = () =>
  useEscritaBmg((d: DadosCobranca) => rpcBmg<string>("bmg_registar_cobranca", { p_dados: d }), { ok: "Pagamento registado." });

export const useAnularCobranca = () =>
  useEscritaBmg((v: { id: string; motivo: string }) => rpcBmg<void>("bmg_anular_cobranca", { p_id: v.id, p_motivo: v.motivo }), {
    ok: "Pagamento anulado.",
  });
