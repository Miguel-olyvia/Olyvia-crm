// BMLar Beta (18/12/2026): o que os ecrãs da operação partilham (tarefas, técnicos, ficheiros e a escrita com aviso).
// Contrato de dados em lib/bms/tiposOperacao.ts e docs/bmg-services/beta-operacao-contrato.md.
// Todas as chaves de leitura começam por ["bms", org, …]: uma escrita com useEscreverBms refaz todas as leituras da empresa ativa.
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { dbBms } from "@/lib/bms/ligacaoPortal";
import { exigirQueSejaEu } from "@/lib/verComo";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { mensagemErro, useEscopoBms, useOrgAtivaBms } from "@/hooks/bms/useBms";
import { BUCKET_BETA, BUCKET_FOTOS, type EstadoTarefa, type Tarefa, type TecnicoBeta } from "@/lib/bms/tiposOperacao";

export { dbBms };
export const CHAVE_BMS = "bms";

/** Espera a consulta e lança o erro do PostgREST (para o react-query e o mensagemErro). */
export async function lerBms<T>(consulta: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await consulta;
  if (error) throw error;
  return data as T;
}

const PAGINA = 1000;
/** Lê tudo, às mil linhas: a base nunca devolve mais de mil de uma vez, e não avisa que cortou. */
export async function paginas<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const tudo: T[] = [];
  for (let i = 0; ; i += PAGINA) {
    const p = await lerBms<T[]>(pagina(i, i + PAGINA - 1));
    tudo.push(...p);
    if (p.length < PAGINA) return tudo;
  }
}

export interface FiltroTarefas {
  edificioId?: string;
  clienteId?: string;
  tecnicoPessoaId?: string;
  estados?: readonly EstadoTarefa[];
  /** ISO (timestamptz): inicio_previsto >= de e < ate. */
  de?: string;
  ate?: string;
  /** Só as que um técnico de fora devolveu. Sem o SQL dos fornecedores não há nenhuma. */
  devolvidas?: boolean;
}

/**
 * As tarefas que a empresa ativa vê: a mãe as da sua organização; uma subempresa as que lhe estão entregues
 * (empresa_responsavel_id). Ordenadas pela hora prevista.
 */
export function useTarefas(filtro: FiltroTarefas = {}, opcoes: { ativo?: boolean; refazerMs?: number } = {}) {
  const { org, ehMae, pronto } = useEscopoBms();
  const { edificioId, clienteId, tecnicoPessoaId, estados, de, ate, devolvidas } = filtro;
  return useQuery({
    queryKey: [CHAVE_BMS, org, "tarefas", ehMae, edificioId ?? null, clienteId ?? null, tecnicoPessoaId ?? null, estados?.join(",") ?? null, de ?? null, ate ?? null, devolvidas ?? false],
    enabled: pronto && (opcoes.ativo ?? true),
    refetchInterval: opcoes.refazerMs,
    queryFn: async () => {
      const pagina = (a: number, b: number) => {
        let q = dbBms.from("bmg_beta_tarefas").select("*").is("deleted_at", null).eq(ehMae ? "organization_id" : "empresa_responsavel_id", org);
        if (edificioId) q = q.eq("edificio_id", edificioId);
        if (clienteId) q = q.eq("cliente_id", clienteId);
        if (tecnicoPessoaId) q = q.eq("tecnico_pessoa_id", tecnicoPessoaId);
        if (estados?.length) q = q.in("estado", estados as string[]);
        if (de) q = q.gte("inicio_previsto", de);
        if (ate) q = q.lt("inicio_previsto", ate);
        if (devolvidas) q = q.not("devolvida_em", "is", null);
        return q.order("inicio_previsto").order("id").range(a, b);
      };
      try { return await paginas<Tarefa>(pagina); } catch (e) { if (devolvidas && faltaSqlDoPercurso(e)) return []; throw e; }
    },
  });
}

/** A primeira tarefa a partir de um momento: para uma semana vazia dizer quando é que há trabalho. */
export function useProximaTarefa({ de, estados, empresa, ativo }: { de: string; estados: readonly EstadoTarefa[]; empresa?: string; ativo: boolean }) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "tarefas", "proxima", ehMae, empresa ?? null, estados.join(","), de],
    enabled: pronto && ativo,
    queryFn: async () => {
      let q = dbBms.from("bmg_beta_tarefas").select("id, inicio_previsto").is("deleted_at", null).eq(ehMae ? "organization_id" : "empresa_responsavel_id", org).in("estado", estados as string[]).gte("inicio_previsto", de);
      if (empresa) q = q.eq("empresa_responsavel_id", empresa);
      return (await lerBms<Pick<Tarefa, "id" | "inicio_previsto">[]>(q.order("inicio_previsto").limit(1)))[0] ?? null;
    },
  });
}

/** Os técnicos pela RPC bmg_beta_tecnicos: para a mãe os das três subempresas, para uma subempresa os seus. */
export function useTecnicosBeta() {
  const { org, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "tecnicos-beta"],
    enabled: pronto,
    staleTime: 60_000,
    queryFn: async () => {
      const linhas = await lerBms<TecnicoBeta[] | null>(dbBms.rpc("bmg_beta_tecnicos", { p_org: org }));
      return (linhas ?? []).slice().sort((a, b) => a.empresa_nome.localeCompare(b.empresa_nome, "pt") || a.nome.localeCompare(b.nome, "pt"));
    },
  });
}

/**
 * Uma escrita (insert, update ou RPC) com aviso no fim e as leituras da empresa ativa refeitas.
 * `ok` é o texto do aviso (ou uma função do resultado); com `null` não avisa.
 * `aoGravar`: para o que não pode ficar em dúvida (o ponto). Sem rede falha logo, em vez de ficar à espera e seguir mais tarde; mostra o
 * resultado sem esperar pelas leituras; e se a resposta se perder pelo caminho, relê-se para ver o que ficou.
 */
export function useEscreverBms<V, R>(fazer: (v: V, org: string) => Promise<R>, ok: string | null | ((r: R, v: V) => string), aoGravar?: (qc: QueryClient, org: string, r: R) => void) {
  const qc = useQueryClient();
  const org = useOrgAtivaBms();
  return useMutation<R, unknown, V>({
    networkMode: aoGravar ? "always" : undefined,
    mutationFn: (v) => {
      exigirQueSejaEu();
      if (!org) throw new Error("Sem empresa ativa.");
      return fazer(v, org);
    },
    onSuccess: async (r, v) => {
      if (aoGravar && org) aoGravar(qc, org, r);
      const refeitas = qc.invalidateQueries({ queryKey: [CHAVE_BMS, org] });
      if (!aoGravar) await refeitas;
      if (ok) toast({ title: typeof ok === "function" ? ok(r, v) : ok });
    },
    onError: (e) => {
      // quem o pediu já o diz na janela (e às vezes não se sabe se gravou): só se vai ver o que ficou na base
      if ((e as { naJanela?: boolean }).naJanela) return void qc.invalidateQueries({ queryKey: [CHAVE_BMS, org] });
      if (aoGravar) void qc.invalidateQueries({ queryKey: [CHAVE_BMS, org] });
      toast({ title: "Não foi possível gravar", description: mensagemErro(e), variant: "destructive" });
    },
  });
}

// ---------------------------------------------------------------------------------------------------------------- ficheiros (bucket bmg-beta)

/** Nome de ficheiro seguro para o caminho: sem acentos nem espaços, até 80 caracteres. */
export function nomeSeguro(nome: string): string {
  const limpo = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return (limpo || "ficheiro").slice(-80);
}

/** Carrega um ficheiro para o bucket privado do Beta e devolve o caminho gravado. */
export async function carregarFicheiroBms(caminho: string, ficheiro: File | Blob, tipo?: string): Promise<string> {
  exigirQueSejaEu();
  const { error } = await supabase.storage.from(BUCKET_BETA).upload(caminho, ficheiro, { contentType: tipo ?? (ficheiro as File).type ?? undefined, upsert: false });
  if (error) throw error;
  return caminho;
}

/** Endereços temporários (1 hora) para mostrar ficheiros do bucket privado. Caminhos que falhem ficam de fora. */
export async function enderecosAssinadosBms(caminhos: readonly string[]): Promise<Record<string, string>> {
  if (!caminhos.length) return {};
  const mapa: Record<string, string> = {};
  // as fotos dos técnicos de fora estão num espaço à parte
  const deFora = (c: string) => c.startsWith("externas/");
  await Promise.all([[BUCKET_BETA, caminhos.filter((c) => !deFora(c))], [BUCKET_FOTOS, caminhos.filter(deFora)]].map(async ([espaco, lista]) => {
    if (!lista!.length) return;
    const { data, error } = await supabase.storage.from(espaco as string).createSignedUrls(lista as string[], 3600);
    if (error) throw error;
    for (const linha of data ?? []) if (linha.path && linha.signedUrl) mapa[linha.path] = linha.signedUrl;
  }));
  return mapa;
}

export function useEnderecosAssinados(caminhos: readonly string[]) {
  const org = useOrgAtivaBms();
  const chave = [...caminhos].sort().join("|");
  return useQuery({
    queryKey: [CHAVE_BMS, org, "ficheiros", chave],
    enabled: !!org && caminhos.length > 0,
    // Os endereços duram 1 hora: refazem-se aos 45 minutos, para uma ficha aberta muito tempo não ficar com fotos mortas.
    staleTime: 40 * 60_000,
    refetchInterval: 45 * 60_000,
    queryFn: () => enderecosAssinadosBms(caminhos),
  });
}
