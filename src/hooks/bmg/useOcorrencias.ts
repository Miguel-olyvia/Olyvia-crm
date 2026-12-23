// BMG-Services (fase 1): ocorrências (lista com KPIs, detalhe), as pessoas da empresa para o responsável, o material (armazéns e
// stock) e as escritas: criar, editar, mudar o estado, estimativa (guardar/enviar e aprovar) e aplicar material. Chaves por
// organização. Aplicar material invalida também o Inventário (o movimento OC- aparece em Movimentos).
// 20270166300000: os campos de detalhe (quem reportou, deteção, categoria, impacto, acesso) e as fotografias da ocorrência
// (bucket privado bmg-fotos, oc/{ocorrencia}/{uuid}.ext): carregar = ficheiro primeiro, depois bmg_registar_foto_ocorrencia (se o
// registo falhar, o ficheiro sai do bucket); apagar = bmg_apagar_foto_ocorrencia devolve o caminho e o ficheiro sai do bucket.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { chaveBmg, emPreparacao, invalidarBmg, mensagemBmg, opcoesLeitura, rpcBmg, type Pagina } from "./rpcBmg";
import { useEscritaBmg, useOrgAtiva } from "./escritaBmg";
import { BUCKET_FOTOS, caminhoNovo, validarFicheiroFoto } from "./useFotos";
import type {
  AcessoOcorrencia, ArmazemOcorrencia, CategoriaOcorrencia, DetalheOcorrencia, EstadoOcorrencia, KpisOcorrencias, OcorrenciaResumo,
  OrigemOcorrencia, PessoaResumo, Prioridade, StockArmazem, TipoOcorrencia,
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
  /** 23/12: quando se vai lá (dia e hora) e quanto demora. A hora só vale com a duração. */
  data_prevista: string | null; duracao_min: number | null; hora_prevista: string | null;
}> & DadosOcorrenciaDetalhe;

/**
 * Os campos de detalhe (20270166300000). Criar: todos opcionais. Editar: só as chaves enviadas mudam e ""/null limpa — por isso a
 * edição envia só o que mudou (o contacto vem null a quem não o pode ver e reenviá-lo apagava-o).
 */
export type DadosOcorrenciaDetalhe = Partial<{
  reportado_por_nome: string | null; reportado_por_fracao: string | null; reportado_por_contacto: string | null;
  /** ISO (new Date(...).toISOString()). */
  detetada_em: string | null;
  categoria: CategoriaOcorrencia | null;
  afeta_residentes: boolean; risco_seguranca: boolean; edificio_parado: boolean;
  acesso: AcessoOcorrencia | null; acesso_notas: string | null;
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

/* ------------------------------------------------------------------ fotografias da ocorrência ------------------------------------------------------------------ */

/** Máximo de fotografias por ocorrência (bmg_registar_foto_ocorrencia). */
export const MAX_FOTOS_OCORRENCIA = 30;
/** Legenda da fotografia (CHECK de bmg_ocorrencia_fotos.legenda). */
export const MAX_LEGENDA_FOTO = 300;
/** O prefixo onde se carregam as fotografias da ocorrência (o mesmo que bmg_ler_ocorrencia devolve em fotos_prefixo). */
export const prefixoFotosOcorrencia = (ocorrencia: string): string => `oc/${ocorrencia}/`;

async function removerDoBucket(caminho: string | null | undefined): Promise<void> {
  if (!caminho) return;
  const { error } = await supabase.storage.from(BUCKET_FOTOS).remove([caminho]);
  if (error) console.warn("bmg-fotos: não foi possível remover o ficheiro", error.message);
}

export interface FotoACarregar { ficheiro: File; legenda?: string | null }

/** Carrega uma fotografia no bucket e regista-a na ocorrência. Se o registo falhar, o ficheiro carregado sai do bucket. */
export async function carregarFotoOcorrencia(ocorrencia: string, foto: FotoACarregar, prefixo = prefixoFotosOcorrencia(ocorrencia)): Promise<string> {
  const erroFicheiro = validarFicheiroFoto(foto.ficheiro);
  if (erroFicheiro) throw new Error(erroFicheiro);
  const caminho = caminhoNovo(prefixo, foto.ficheiro.type);
  const { error: upErr } = await supabase.storage.from(BUCKET_FOTOS).upload(caminho, foto.ficheiro, { contentType: foto.ficheiro.type, upsert: false });
  if (upErr) throw new Error(`Não foi possível carregar a fotografia: ${upErr.message}`);
  try {
    const r = await rpcBmg<{ foto_id: string }>("bmg_registar_foto_ocorrencia", {
      p_dados: { ocorrencia_id: ocorrencia, caminho, legenda: foto.legenda?.trim() || null },
    });
    return r?.foto_id ?? "";
  } catch (e) {
    await removerDoBucket(caminho);
    throw e;
  }
}

export interface ResultadoCarregarFotos {
  carregadas: number;
  /** As mensagens das que falharam. */
  falhas: string[];
  /** As posições (em `fotos`) das que falharam, para ficarem na fila. */
  falhadas: number[];
}

/** Carrega as fotografias uma a uma (pela ordem). Devolve quantas ficaram e as mensagens das que falharam; se nenhuma ficou, falha. */
export async function carregarFotosOcorrencia(v: { ocorrencia: string; fotos: readonly FotoACarregar[]; prefixo?: string }): Promise<ResultadoCarregarFotos> {
  let carregadas = 0;
  const falhas: string[] = [];
  const falhadas: number[] = [];
  for (const [i, f] of v.fotos.entries()) {
    try {
      await carregarFotoOcorrencia(v.ocorrencia, f, v.prefixo);
      carregadas += 1;
    } catch (e) {
      falhas.push(mensagemBmg(e));
      falhadas.push(i);
    }
  }
  if (!carregadas && falhas.length) throw new Error(falhas[0]);
  return { carregadas, falhas, falhadas };
}

export function useCarregarFotosOcorrencia() {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<ResultadoCarregarFotos, unknown, { ocorrencia: string; fotos: readonly FotoACarregar[]; prefixo?: string }>({
    mutationFn: carregarFotosOcorrencia,
    onSuccess: async (r) => {
      await invalidarBmg(qc, org);
      toast({ title: "Edifícios", description: r.carregadas === 1 ? "Fotografia carregada." : `${r.carregadas} fotografias carregadas.` });
      if (r.falhas.length) {
        toast({
          title: r.falhas.length === 1 ? "1 fotografia não foi carregada" : `${r.falhas.length} fotografias não foram carregadas`,
          description: r.falhas[0], variant: "destructive",
        });
      }
    },
    onError: async (e) => {
      await invalidarBmg(qc, org);
      toast({ title: "Não foi possível", description: mensagemBmg(e), variant: "destructive" });
    },
  });
}

export function useApagarFotoOcorrencia() {
  return useEscritaBmg(async (id: string) => {
    const r = await rpcBmg<{ caminho: string | null }>("bmg_apagar_foto_ocorrencia", { p_id: id });
    await removerDoBucket(r?.caminho);
    return r;
  }, { ok: "Fotografia removida." });
}
