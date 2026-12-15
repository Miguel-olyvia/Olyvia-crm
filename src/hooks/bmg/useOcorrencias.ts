// BMG-Services (fase 1): ocorrências (lista com KPIs, detalhe), as pessoas da empresa para o responsável, o material (armazéns e
// stock) e as escritas: criar, editar, mudar o estado, estimativa (guardar/enviar e aprovar) e aplicar material. Chaves por
// organização. Aplicar material invalida também o Inventário (o movimento OC- aparece em Movimentos).
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg, type Pagina } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import type {
  ArmazemOcorrencia, DetalheOcorrencia, EstadoOcorrencia, KpisOcorrencias, OcorrenciaResumo, OrigemOcorrencia, PessoaResumo, Prioridade,
  StockArmazem, TipoOcorrencia,
} from "./tipos";

export interface FiltrosOcorrencias {
  edificio_id?: string;
  estado?: "abertas" | "aberta" | "em_curso" | "resolvida" | "todas";
  prioridade?: Prioridade;
  tipo?: TipoOcorrencia;
  empresa_org_id?: string;
  pesquisa?: string;
}

/** Tamanho da página da lista de ocorrências (o contrato aceita até 200). */
export const POR_PAGINA = 50;

type PaginaOcorrencias = Pagina<OcorrenciaResumo> & { kpis?: KpisOcorrencias };

const limpar = (f: FiltrosOcorrencias): FiltrosOcorrencias =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== "")) as FiltrosOcorrencias;

export function useOcorrencias(filtros: FiltrosOcorrencias, pagina = 0) {
  const org = useOrgAtiva();
  const f = limpar(filtros);
  const q = useQuery({
    queryKey: chaveBmg(org, "ocorrencias", f, pagina),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<PaginaOcorrencias>("bmg_ler_ocorrencias", { p_org: org, p_filtros: f, p_limite: POR_PAGINA, p_offset: pagina * POR_PAGINA }),
  });
  return {
    itens: q.data?.itens ?? [],
    total: q.data?.total ?? 0,
    kpis: q.data?.kpis ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

export function useOcorrencia(id: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "ocorrencia", id),
    enabled: !!org && !!id,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<DetalheOcorrencia>("bmg_ler_ocorrencia", { p_id: id }),
  });
  return {
    detalhe: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
  };
}

/** As pessoas ativas do RH da empresa `orgEmpresa` (o Responsável depende da empresa da ocorrência). */
export function usePessoasResumo(orgEmpresa: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "pessoas", orgEmpresa),
    enabled: !!org && !!orgEmpresa,
    ...opcoesLeitura,
    staleTime: 5 * 60_000,
    queryFn: () => rpcBmg<PessoaResumo[]>("bmg_pessoas_resumo", { p_org: orgEmpresa }),
  });
  return { pessoas: Array.isArray(q.data) ? q.data : [], carregando: q.isLoading };
}

export function useArmazensOcorrencia(ocorrencia: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "armazens", ocorrencia),
    enabled: !!org && !!ocorrencia,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<ArmazemOcorrencia[]>("bmg_armazens_ocorrencia", { p_ocorrencia: ocorrencia }),
  });
  return { armazens: Array.isArray(q.data) ? q.data : [], carregando: q.isLoading };
}

export function useStockArmazem(ocorrencia: string | null | undefined, armazem: string | null | undefined, pesquisa: string) {
  const org = useOrgAtiva();
  const termo = pesquisa.trim();
  const q = useQuery({
    queryKey: chaveBmg(org, "stock", ocorrencia, armazem, termo),
    enabled: !!org && !!ocorrencia && !!armazem,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<Pagina<StockArmazem>>("bmg_stock_armazem", {
      p_ocorrencia: ocorrencia, p_armazem: armazem, p_pesquisa: termo || null, p_limite: 50, p_offset: 0,
    }),
  });
  return { itens: q.data?.itens ?? [], total: q.data?.total ?? 0, carregando: q.isFetching };
}

export type DadosOcorrencia = Partial<{
  edificio_id: string; organization_id: string; titulo: string; descricao: string | null; tipo: TipoOcorrencia; prioridade: Prioridade;
  origem: OrigemOcorrencia; espaco_id: string | null; equipamento_id: string | null; responsavel_pessoa_id: string | null;
  sla_horas: number | null; fora_contrato: boolean; orcamento_extra: number | null;
}>;

export const useCriarOcorrencia = () =>
  useEscritaBmg((d: DadosOcorrencia) => rpcBmg<string>("bmg_criar_ocorrencia", { p_dados: d }), { ok: "Ocorrência registada." });

export const useEditarOcorrencia = () =>
  useEscritaBmg((v: { id: string; dados: DadosOcorrencia }) => rpcBmg<void>("bmg_editar_ocorrencia", { p_id: v.id, p_dados: v.dados }), {
    ok: "Ocorrência guardada.",
  });

export const useMudarEstadoOcorrencia = () =>
  useEscritaBmg((v: { id: string; estado: EstadoOcorrencia; nota?: string | null }) =>
    rpcBmg<void>("bmg_mudar_estado_ocorrencia", { p_id: v.id, p_estado: v.estado, p_nota: v.nota ?? null }), {
    ok: (_r, v) => (v.estado === "resolvida" ? "Ocorrência resolvida." : v.estado === "em_curso" ? "Ocorrência em curso." : "Ocorrência reaberta."),
  });

export const useNotaOcorrencia = () =>
  useEscritaBmg((v: { id: string; texto: string }) => rpcBmg<void>("bmg_nota_ocorrencia", { p_id: v.id, p_texto: v.texto }), {
    ok: "Nota acrescentada à linha do tempo.",
  });

export const useGuardarEstimativa = () =>
  useEscritaBmg((d: { id?: string; ocorrencia_id?: string; valor: number; descricao?: string | null; enviar?: boolean }) =>
    rpcBmg<string>("bmg_guardar_estimativa", { p_dados: d }), {
    ok: (_r, v) => (v.enviar ? "Estimativa enviada ao cliente." : "Estimativa guardada como rascunho."),
  });

export const useAprovarEstimativa = () =>
  useEscritaBmg((v: { id: string; aprovada: boolean; nota?: string | null }) =>
    rpcBmg<void>("bmg_aprovar_estimativa", { p_id: v.id, p_aprovada: v.aprovada, p_nota: v.nota ?? null }), {
    ok: (_r, v) => (v.aprovada ? "Aprovação do cliente registada: a corretiva pode avançar." : "Recusa do cliente registada."),
  });

export interface ResultadoMaterial { material_id: string; stock_movement_id: string; documento: string; saldo_apos: number }

export const useAplicarMaterial = () =>
  useEscritaBmg((v: { ocorrencia: string; armazem: string; produto: string; quantidade: number }) =>
    rpcBmg<ResultadoMaterial>("bmg_aplicar_material", { p_ocorrencia: v.ocorrencia, p_armazem: v.armazem, p_produto: v.produto, p_quantidade: v.quantidade }), {
    inventario: true,
    ok: (r) => `Material registado: saída ${r?.documento ?? ""} no Inventário${r && Number.isFinite(r.saldo_apos) ? ` (fica ${r.saldo_apos})` : ""}.`,
  });
