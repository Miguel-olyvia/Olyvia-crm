// BMG-Services (18/12): a «Área do técnico». Leitura do dia (bmg_ler_meu_dia) e as escritas de quem está no terreno:
//  - limpeza feita (bmg_limpeza_feita) e anular (bmg_anular_limpeza);
//  - revisão/inspeção feita (bmg_registar_manutencao_feita) e anular (bmg_anular_registo_manutencao);
//  - ocorrência: iniciar / concluir (bmg_mudar_estado_ocorrencia), nota (bmg_nota_ocorrencia) e fotografias (as da ficha da ocorrência).
// Feita = concluída; 18/12: fica «por validar» até quem tem bmg.tarefas.validar a validar (ou a devolver: estado «corrigir»). Cada escrita é otimista: o cartão muda já e volta atrás se o servidor recusar (toast com o porquê).
// As fotografias da limpeza e da manutenção vão para o mesmo bucket das ocorrências (bmg-fotos), em
// area-tecnico/{organization_id}/{pessoa_id}/{uuid}.{ext}; a RPC recebe os caminhos. Se a RPC falhar, os ficheiros saem do bucket.
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { chaveBmg, emPreparacao, invalidarBmg, mensagemBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useOrgAtiva } from "./escritaBmg";
import { BUCKET_FOTOS, caminhoNovo, validarFicheiroFoto } from "./useFotos";
import { carregarFotosOcorrencia } from "./useOcorrencias";
import { ehSemConta } from "./tiposAreaTecnico";
import { emPausa } from "@/components/bmg/tempo";
import type {
  EstadoTarefaTecnico, LeituraMeuDia, PessoaAreaTecnico, ResultadoManutencaoFeita, TarefaTecnico,
} from "./tiposAreaTecnico";

/* ------------------------------------------------------------------ leitura ------------------------------------------------------------------ */

export const chaveMeuDia = (org: string | null | undefined, dia?: string | null) =>
  dia === undefined ? chaveBmg(org, "meu-dia") : chaveBmg(org, "meu-dia", dia);

/** O dia da pessoa ligada à conta. `dia` null = hoje (o servidor decide o dia de hoje). */
export function useMeuDia(dia: string | null) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveMeuDia(org, dia),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    queryFn: () => rpcBmg<LeituraMeuDia>("bmg_ler_meu_dia", { p_dia: dia }),
  });
  return {
    dados: q.data ?? null,
    carregando: q.isLoading,
    aAtualizar: q.isFetching && !q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

/* ------------------------------------------------------------------ fotografias ------------------------------------------------------------------ */

/** O prefixo das fotografias da área do técnico (limpeza e manutenção). */
export const prefixoAreaTecnico = (p: Pick<PessoaAreaTecnico, "organization_id" | "pessoa_id">): string =>
  `area-tecnico/${p.organization_id}/${p.pessoa_id}/`;

async function removerDoBucket(caminhos: readonly string[]): Promise<void> {
  if (!caminhos.length) return;
  const { error } = await supabase.storage.from(BUCKET_FOTOS).remove([...caminhos]);
  if (error) console.warn("bmg-fotos: não foi possível remover os ficheiros", error.message);
}

/** Carrega os ficheiros (pela ordem) e devolve os caminhos. Se um falhar, os já carregados saem do bucket e lança o erro. */
export async function carregarFotosAreaTecnico(pessoa: Pick<PessoaAreaTecnico, "organization_id" | "pessoa_id">, ficheiros: readonly File[]): Promise<string[]> {
  const prefixo = prefixoAreaTecnico(pessoa);
  const feitos: string[] = [];
  for (const f of ficheiros) {
    const erro = validarFicheiroFoto(f);
    if (erro) { await removerDoBucket(feitos); throw new Error(erro); }
    const caminho = caminhoNovo(prefixo, f.type);
    const { error } = await supabase.storage.from(BUCKET_FOTOS).upload(caminho, f, { contentType: f.type, upsert: false });
    if (error) { await removerDoBucket(feitos); throw new Error(`Não foi possível carregar a fotografia: ${error.message}`); }
    feitos.push(caminho);
  }
  return feitos;
}

/** Carrega as fotografias, chama a RPC com os caminhos e, se a RPC falhar, tira-as do bucket. */
async function comFotos<R>(pessoa: Pick<PessoaAreaTecnico, "organization_id" | "pessoa_id">, ficheiros: readonly File[], chamar: (caminhos: string[]) => Promise<R>): Promise<R> {
  const caminhos = await carregarFotosAreaTecnico(pessoa, ficheiros);
  try {
    return await chamar(caminhos);
  } catch (e) {
    await removerDoBucket(caminhos);
    throw e;
  }
}

/* ------------------------------------------------------------------ escrita otimista ------------------------------------------------------------------ */

type Mudanca = Partial<Pick<TarefaTecnico, "estado" | "registo_id" | "feita_em" | "pode_anular" | "atraso" | "validacao" | "motivo_correcao" | "tempo">> & {
  /** Começou uma: a que estava a contar fica em pausa. */
  soEsta?: boolean;
  ocorrenciaEstado?: "aberta" | "em_curso" | "resolvida";
};

/** Aplica a mudança à tarefa `chave` em todas as leituras do dia (pura, para os testes). */
export function aplicarMudanca(l: LeituraMeuDia | undefined, chave: string, m: Mudanca): LeituraMeuDia | undefined {
  if (!l || ehSemConta(l)) return l;
  const { ocorrenciaEstado, soEsta, ...resto } = m;
  return {
    ...l,
    tarefas: l.tarefas.map((t) => (t.chave !== chave ? (soEsta && t.tempo?.a_contar_desde ? { ...t, tempo: emPausa(t.tempo) } : t) : {
      ...t, ...resto,
      ocorrencia: t.ocorrencia && ocorrenciaEstado ? { ...t.ocorrencia, estado: ocorrenciaEstado } : t.ocorrencia,
    })),
  };
}

type Instantaneo = [readonly unknown[], unknown][];

async function otimista(qc: QueryClient, org: string | null, chave: string, m: Mudanca): Promise<Instantaneo> {
  const raiz = chaveMeuDia(org);
  await qc.cancelQueries({ queryKey: raiz });
  const antes = qc.getQueriesData({ queryKey: raiz }) as Instantaneo;
  qc.setQueriesData<LeituraMeuDia>({ queryKey: raiz }, (l) => aplicarMudanca(l, chave, m));
  return antes;
}

/** A forma comum: otimista (mudança na tarefa), toast no fim, volta atrás se falhar, e o módulo volta a ler. */
function useEscritaTecnico<V extends { tarefa: Pick<TarefaTecnico, "chave"> }, R>(
  chamar: (v: V) => Promise<R>,
  o: { mudanca: (v: V) => Mudanca; ok: (r: R, v: V) => string; inventario?: boolean },
) {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<R, unknown, V, { antes: Instantaneo }>({
    mutationFn: chamar,
    onMutate: async (v) => ({ antes: await otimista(qc, org, v.tarefa.chave, o.mudanca(v)) }),
    onError: (e, _v, ctx) => {
      for (const [k, d] of ctx?.antes ?? []) qc.setQueryData(k, d);
      toast({ title: "Não foi possível", description: mensagemBmg(e), variant: "destructive" });
    },
    onSuccess: (r, v) => { toast({ title: "Área do técnico", description: o.ok(r, v) }); },
    onSettled: () => invalidarBmg(qc, org),
  });
}

const agoraIso = () => new Date().toISOString();

/* 23/12: o tempo real. Começar é opcional; o servidor fecha o tempo quando a tarefa fica feita. */

export interface VTempo {
  tarefa: Pick<TarefaTecnico, "chave" | "tipo" | "ref_id" | "titulo" | "estado" | "tempo">;
}

/** «Comecei» e «Retomar»: uma tarefa a contar de cada vez. */
export const useComecarTarefa = () =>
  useEscritaTecnico((v: VTempo) => rpcBmg<void>("bmg_comecar_tarefa", { p_tipo: v.tarefa.tipo, p_ref: v.tarefa.ref_id }), {
    mudanca: (v) => ({
      soEsta: true, estado: v.tarefa.estado === "corrigir" ? "corrigir" : "em_curso",
      tempo: { comecada_em: agoraIso(), segundos: 0, por_confirmar: false, ...v.tarefa.tempo, a_contar_desde: agoraIso() },
    }),
    ok: (_r, v) => `${v.tarefa.tempo ? "Retomada" : "Começada"}: ${v.tarefa.titulo}.`,
  });

export const usePausarTarefa = () =>
  useEscritaTecnico((v: VTempo) => rpcBmg<void>("bmg_pausar_tarefa", { p_tipo: v.tarefa.tipo, p_ref: v.tarefa.ref_id }), {
    mudanca: (v) => (v.tarefa.tempo ? { tempo: emPausa(v.tarefa.tempo) } : {}),
    ok: (_r, v) => `Em pausa: ${v.tarefa.titulo}.`,
  });

/** O tempo escrito à mão na folha, antes de marcar como feita (null = fica o que a app contou). */
async function gravarTempo(tarefa: Pick<TarefaTecnico, "ref_id"> & { tipo?: TarefaTecnico["tipo"] }, tipo: TarefaTecnico["tipo"], minutos: number | null | undefined): Promise<void> {
  if (minutos != null) await rpcBmg<void>("bmg_corrigir_tempo", { p_tipo: tipo, p_ref: tarefa.ref_id, p_minutos: minutos });
}

export interface VLimpezaFeita {
  /** O tempo corrigido por quem fez (null = o contado). */
  tempoMin?: number | null;
  tarefa: Pick<TarefaTecnico, "chave" | "ref_id" | "titulo">;
  dia: string;
  pessoa: Pick<PessoaAreaTecnico, "organization_id" | "pessoa_id">;
  nota?: string | null;
  ficheiros?: readonly File[];
}

export const useLimpezaFeitaTecnico = () =>
  useEscritaTecnico((v: VLimpezaFeita) => comFotos(v.pessoa, v.ficheiros ?? [], async (fotos) => {
    await gravarTempo(v.tarefa, "limpeza", v.tempoMin);
    return rpcBmg<{ registo_id: string }>("bmg_limpeza_feita", {
      p_tarefa: v.tarefa.ref_id, p_dia: v.dia, p_pessoa: null, p_nota: v.nota?.trim() || null, p_fotos: fotos,
    });
  }), {
    mudanca: () => ({ estado: "feita", feita_em: agoraIso(), atraso: false, validacao: "por_validar", motivo_correcao: null }),
    ok: (_r, v) => `Limpeza feita: ${v.tarefa.titulo}.`,
  });

export interface VManutencaoFeita {
  tempoMin?: number | null;
  tarefa: Pick<TarefaTecnico, "chave" | "ref_id" | "titulo" | "tipo">;
  dia: string;
  pessoa: Pick<PessoaAreaTecnico, "organization_id" | "pessoa_id">;
  resultado: "ok" | "anomalia";
  anomaliaTitulo?: string | null;
  nota?: string | null;
  validade?: string | null;
  ficheiros?: readonly File[];
}

export const useManutencaoFeitaTecnico = () =>
  useEscritaTecnico((v: VManutencaoFeita) => comFotos(v.pessoa, v.ficheiros ?? [], async (fotos) => {
    await gravarTempo(v.tarefa, v.tarefa.tipo === "inspecao" ? "inspecao" : "revisao", v.tempoMin);
    return rpcBmg<ResultadoManutencaoFeita>("bmg_registar_manutencao_feita", {
      p_tipo: v.tarefa.tipo === "inspecao" ? "inspecao" : "revisao",
      p_ref: v.tarefa.ref_id,
      p_resultado: v.resultado,
      p_nota: v.nota?.trim() || null,
      p_fotos: fotos,
      p_dia: v.dia,
      p_validade: v.tarefa.tipo === "inspecao" ? v.validade || null : null,
      p_anomalia_titulo: v.resultado === "anomalia" ? v.anomaliaTitulo?.trim() || null : null,
    });
  }), {
    mudanca: () => ({ estado: "feita", feita_em: agoraIso(), atraso: false, validacao: "por_validar", motivo_correcao: null }),
    ok: (r, v) => {
      const o = v.tarefa.tipo === "inspecao" ? "Inspeção registada" : "Revisão registada";
      const anomalia = r?.ocorrencia_id ? ": a anomalia abriu uma ocorrência" : "";
      const prox = r?.proxima ? ` Próxima: ${new Date(`${r.proxima}T00:00:00`).toLocaleDateString("pt-PT")}.` : "";
      return `${o}${anomalia}.${prox}`;
    },
  });

export interface VAnular {
  tarefa: Pick<TarefaTecnico, "chave" | "tipo" | "registo_id" | "titulo">;
  motivo: string;
}

export const useAnularTarefaTecnico = () =>
  useEscritaTecnico((v: VAnular) => {
    if (!v.tarefa.registo_id) return Promise.reject(new Error("Este registo já não pode ser anulado."));
    return v.tarefa.tipo === "limpeza"
      ? rpcBmg<unknown>("bmg_anular_limpeza", { p_registo: v.tarefa.registo_id, p_motivo: v.motivo.trim() })
      : rpcBmg<unknown>("bmg_anular_registo_manutencao", { p_registo: v.tarefa.registo_id, p_motivo: v.motivo.trim() });
  }, {
    mudanca: () => ({ estado: "por_fazer", feita_em: null, registo_id: null, pode_anular: false, validacao: null }),
    ok: (_r, v) => `Registo anulado: ${v.tarefa.titulo} volta a estar por fazer.`,
  });

export interface VEstadoOcorrencia {
  tempoMin?: number | null;
  tarefa: Pick<TarefaTecnico, "chave" | "ref_id" | "titulo">;
  estado: "em_curso" | "resolvida";
  nota?: string | null;
  /** Fotografias a juntar à ocorrência antes de mudar o estado. */
  ficheiros?: readonly File[];
}

const ESTADO_TAREFA_OC: Record<VEstadoOcorrencia["estado"], EstadoTarefaTecnico> = { em_curso: "em_curso", resolvida: "feita" };

async function juntarFotosOcorrencia(ocorrencia: string, ficheiros: readonly File[] | undefined): Promise<void> {
  if (!ficheiros?.length) return;
  const r = await carregarFotosOcorrencia({ ocorrencia, fotos: ficheiros.map((ficheiro) => ({ ficheiro })) });
  if (r.falhas.length) {
    toast({ title: r.falhas.length === 1 ? "1 fotografia não foi carregada" : `${r.falhas.length} fotografias não foram carregadas`, description: r.falhas[0], variant: "destructive" });
  }
}

export const useEstadoOcorrenciaTecnico = () =>
  useEscritaTecnico(async (v: VEstadoOcorrencia) => {
    await juntarFotosOcorrencia(v.tarefa.ref_id, v.ficheiros);
    if (v.estado === "resolvida") await gravarTempo(v.tarefa, "ocorrencia", v.tempoMin);
    return rpcBmg<void>("bmg_mudar_estado_ocorrencia", { p_id: v.tarefa.ref_id, p_estado: v.estado, p_nota: v.nota?.trim() || null });
  }, {
    mudanca: (v) => ({ estado: ESTADO_TAREFA_OC[v.estado], ocorrenciaEstado: v.estado, ...(v.estado === "resolvida" ? { feita_em: agoraIso(), atraso: false, validacao: "por_validar" as const, motivo_correcao: null } : {}) }),
    ok: (_r, v) => (v.estado === "resolvida" ? `Ocorrência concluída: ${v.tarefa.titulo}.` : `Ocorrência iniciada: ${v.tarefa.titulo}.`),
  });

export interface VNotaOcorrencia {
  tarefa: Pick<TarefaTecnico, "chave" | "ref_id" | "titulo">;
  nota: string;
  ficheiros?: readonly File[];
}

/** Guardar sem concluir: a nota na linha do tempo da ocorrência e as fotografias (o estado não muda). */
export const useNotaOcorrenciaTecnico = () =>
  useEscritaTecnico(async (v: VNotaOcorrencia) => {
    await juntarFotosOcorrencia(v.tarefa.ref_id, v.ficheiros);
    if (v.nota.trim()) await rpcBmg<void>("bmg_nota_ocorrencia", { p_id: v.tarefa.ref_id, p_texto: v.nota.trim() });
  }, {
    mudanca: () => ({}),
    ok: (_r, v) => (v.nota.trim() ? "Nota acrescentada à ocorrência." : "Fotografias juntadas à ocorrência."),
  });

/** Uma fotografia tirada na câmara da app (data URL JPEG) como ficheiro, para carregar no bucket. */
export function ficheiroDeDataUrl(dataUrl: string, nome = `foto-${Date.now()}.jpg`): File {
  const [cab, dados = ""] = dataUrl.split(",");
  const tipo = /data:([^;]+)/.exec(cab ?? "")?.[1] ?? "image/jpeg";
  const bin = atob(dados);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], nome, { type: tipo });
}
