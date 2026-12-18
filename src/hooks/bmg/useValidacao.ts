// BMG-Services (18/12): a validação das tarefas dos técnicos (bmg.tarefas.validar). Leituras (bmg_ler_por_validar, bmg_contar_por_validar,
// bmg_ler_historico_registos) e escritas (bmg_validar_tarefa, bmg_validar_tarefas, bmg_pedir_correcao). As escritas são otimistas: os
// registos saem já da lista «Por validar» e o contador do menu desce; se o servidor recusar, tudo volta atrás (toast com o porquê).
// Módulo à parte (não em useOcorrencias/useLimpeza) para os testes que simulam esses módulos não terem de o conhecer.
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { chaveBmg, emPreparacao, invalidarBmg, mensagemBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useOrgAtiva } from "./escritaBmg";
import type {
  AlvoValidacao, LeituraPorValidar, RegistoHistorico, SeparadorValidacao, TipoHistorico, TipoValidavel,
} from "./tiposValidacao";
import { chaveItem, tirarDaLeitura, type Desfecho } from "@/components/bmg/validacao/regrasValidacao";

/* ------------------------------------------------------------------ leituras ------------------------------------------------------------------ */

export const chavePorValidar = (org: string | null | undefined, separador?: SeparadorValidacao) =>
  separador ? chaveBmg(org, "por-validar", "lista", separador) : chaveBmg(org, "por-validar", "lista");
export const chaveContarPorValidar = (org: string | null | undefined) => chaveBmg(org, "por-validar", "n");

/** Os registos de um separador (Por validar / A corrigir / Validadas hoje), de todas as empresas que a sessão valida (p_org null). */
export function usePorValidar(separador: SeparadorValidacao) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chavePorValidar(org, separador),
    enabled: !!org,
    placeholderData: keepPreviousData,
    ...opcoesLeitura,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    queryFn: () => rpcBmg<LeituraPorValidar>("bmg_ler_por_validar", { p_org: null, p_estado: separador }),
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

/** O contador do menu (quantos registos esperam validação). null = sem número (sem permissão, em preparação ou a carregar). */
export function useContarPorValidar(ativo: boolean): number | null {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveContarPorValidar(org),
    enabled: ativo && !!org,
    ...opcoesLeitura,
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
    queryFn: () => rpcBmg<number | null>("bmg_contar_por_validar", { p_org: null }),
  });
  const n = Number(q.data);
  return ativo && q.isSuccess && Number.isFinite(n) ? n : null;
}

/** O histórico dos registos de um equipamento, inspeção ou tarefa de limpeza (só quando o painel está aberto). */
export function useHistoricoRegistos(tipo: TipoHistorico, ref: string | null | undefined, ativo = true, limite = 20) {
  const org = useOrgAtiva();
  const on = ativo && !!org && !!ref;
  const q = useQuery({
    queryKey: chaveBmg(org, "historico-registos", tipo, ref, limite),
    enabled: on,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<RegistoHistorico[] | null>("bmg_ler_historico_registos", { p_tipo: tipo, p_ref: ref, p_limite: limite }),
  });
  return {
    registos: Array.isArray(q.data) ? q.data : [],
    carregando: on && q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}

/* ------------------------------------------------------------------ escritas ------------------------------------------------------------------ */

type Instantaneo = [readonly unknown[], unknown][];

/** Tira os registos das listas «por validar» em cache e baixa o contador; devolve o que estava, para voltar atrás. */
async function otimista(qc: QueryClient, org: string | null, chaves: ReadonlySet<string>, desfecho: Desfecho): Promise<Instantaneo> {
  const raizLista = chavePorValidar(org);
  const raizN = chaveContarPorValidar(org);
  await Promise.all([qc.cancelQueries({ queryKey: raizLista }), qc.cancelQueries({ queryKey: raizN })]);
  const antes = [...qc.getQueriesData({ queryKey: raizLista }), ...qc.getQueriesData({ queryKey: raizN })] as Instantaneo;
  // quantos dos registos estavam mesmo «por validar» (sem a lista em cache, contam todos)
  const porValidar = qc.getQueryData<LeituraPorValidar>(chavePorValidar(org, "por_validar"));
  const sairam = porValidar?.itens ? porValidar.itens.filter((i) => chaves.has(chaveItem(i))).length : chaves.size;
  // só os separadores «por validar» e «a corrigir» perdem o registo; «validadas hoje» volta a ler no fim
  for (const sep of ["por_validar", "correcao"] as const) {
    qc.setQueryData<LeituraPorValidar>(chavePorValidar(org, sep), (l) => tirarDaLeitura(l, chaves, desfecho));
  }
  const n = qc.getQueryData<number>(raizN);
  if (typeof n === "number") qc.setQueryData<number>(raizN, Math.max(0, n - sairam));
  return antes;
}

function useEscritaValidacao<V extends { chaves: readonly string[] }, R>(
  chamar: (v: V) => Promise<R>,
  /** `aviso`: o servidor aceitou mas houve partes recusadas (o lote): toast destrutivo com o porquê. */
  o: { desfecho: Desfecho; ok: (r: R, v: V) => string; aviso?: (r: R) => string | null },
) {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  return useMutation<R, unknown, V, { antes: Instantaneo }>({
    mutationFn: chamar,
    onMutate: async (v) => ({ antes: await otimista(qc, org, new Set(v.chaves), o.desfecho) }),
    onError: (e, _v, ctx) => {
      for (const [k, d] of ctx?.antes ?? []) qc.setQueryData(k, d);
      toast({ title: "Não foi possível", description: mensagemBmg(e), variant: "destructive" });
    },
    onSuccess: (r, v) => {
      toast({ title: "Validação", description: o.ok(r, v) });
      const aviso = o.aviso?.(r);
      if (aviso) toast({ title: "Algumas não foram validadas", description: aviso, variant: "destructive" });
    },
    onSettled: () => invalidarBmg(qc, org),
  });
}

export interface VValidar {
  tipo: TipoValidavel;
  id: string;
  /** As chaves (chaveItem) que saem da lista já. */
  chaves: readonly string[];
  titulo?: string;
}

export const useValidarTarefa = () =>
  useEscritaValidacao((v: VValidar) => rpcBmg<unknown>("bmg_validar_tarefa", { p_tipo: v.tipo, p_id: v.id }), {
    desfecho: "validada",
    ok: (_r, v) => (v.titulo ? `Validada: ${v.titulo}.` : "Tarefa validada."),
  });

/** No máximo por pedido (bmg_validar_tarefas recusa mais de 200). */
export const MAXIMO_LOTE = 200;

type RespostaLote = number | { validadas?: number; erros?: { tipo?: string; id?: string; erro?: string }[] } | null;

/** O número validado e o texto dos recusados (as que voltam à lista ao reler), da resposta do lote. Pura, para os testes. */
export function lerRespostaLote(r: RespostaLote, pedidas: number): { n: number; aviso: string | null } {
  if (typeof r === "number") return { n: r, aviso: null };
  const n = r && typeof r.validadas === "number" ? r.validadas : pedidas;
  const erros = r && Array.isArray(r.erros) ? r.erros : [];
  if (!erros.length) return { n, aviso: null };
  const primeiro = mensagemBmg({ message: erros[0]?.erro ?? "" }) || "Recusada pelo servidor.";
  return { n, aviso: `${erros.length === 1 ? "1 tarefa ficou" : `${erros.length} tarefas ficaram`} por validar: ${primeiro}` };
}

export interface VValidarLote {
  itens: readonly AlvoValidacao[];
  chaves: readonly string[];
}

export const useValidarLote = () =>
  useEscritaValidacao(async (v: VValidarLote) => {
    // em blocos de 200 (o limite do servidor); as respostas somam-se
    let validadas = 0;
    const erros: NonNullable<Exclude<RespostaLote, number | null>["erros"]> = [];
    for (let i = 0; i < v.itens.length; i += MAXIMO_LOTE) {
      const bloco = v.itens.slice(i, i + MAXIMO_LOTE);
      const r = await rpcBmg<RespostaLote>("bmg_validar_tarefas", { p_itens: bloco.map((x) => ({ tipo: x.tipo, id: x.id })) });
      validadas += lerRespostaLote(r, bloco.length).n;
      if (r && typeof r === "object" && Array.isArray(r.erros)) erros.push(...r.erros);
    }
    return { validadas, erros } as RespostaLote;
  }, {
    desfecho: "validada",
    ok: (r, v) => {
      const { n } = lerRespostaLote(r, v.itens.length);
      return n === 1 ? "1 tarefa validada." : `${n} tarefas validadas.`;
    },
    aviso: (r) => lerRespostaLote(r, 0).aviso,
  });

export interface VPedirCorrecao {
  tipo: TipoValidavel;
  id: string;
  motivo: string;
  chaves: readonly string[];
  titulo?: string;
  pessoa?: string | null;
}

export const usePedirCorrecao = () =>
  useEscritaValidacao((v: VPedirCorrecao) => {
    const motivo = v.motivo.trim();
    if (!motivo) return Promise.reject(new Error("Indique o que tem de ser corrigido."));
    return rpcBmg<unknown>("bmg_pedir_correcao", { p_tipo: v.tipo, p_id: v.id, p_motivo: motivo });
  }, {
    desfecho: "correcao",
    ok: (_r, v) => `Correção pedida${v.pessoa ? ` a ${v.pessoa.split(" ")[0]}` : ""}${v.titulo ? `: ${v.titulo}` : ""}.`,
  });
