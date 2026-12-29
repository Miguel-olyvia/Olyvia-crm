// Cold calls (29/12/2026). A lista lê-se da base; o Apollo só se chama pela função bmg-apollo, que é quem tem a chave e conta os créditos.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ChamadaFria, EstadoFrios, Frio, PessoaProcurada, ResultadoFrio } from "@/components/bms/coldcalls/regrasColdCalls";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, paginas, useEscreverBms } from "@/hooks/bms/useOperacao";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

/** Uma frase para a pessoa. `codigo`: «por_ligar» (falta a chave), «por_publicar» (falta a função) ou «sem_sql». */
export class ErroApollo extends Error {
  readonly naJanela = true;
  constructor(texto: string, readonly codigo?: string) { super(`BMS640: ${texto}`); this.name = "ErroApollo"; }
}
type Acao = "ligado" | "procurar" | "juntar" | "revelar" | "telemovel";
async function chamar<T>(acao: Acao, org: string, corpo: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("bmg-apollo", { body: { acao, organizacao_id: org, ...corpo } });
  if (!error) return data as T;
  const { name, context } = error as { name?: string; context?: { status?: number; json?: () => Promise<Record<string, unknown>> } };
  let j: Record<string, unknown> | undefined;
  try { j = await context?.json?.(); } catch (e) { console.warn("[apollo] resposta sem JSON", context?.status, e); }
  if (typeof j?.erro === "string") throw new ErroApollo(j.erro, typeof j.codigo === "string" ? j.codigo : undefined);
  console.warn("[apollo] a função respondeu com erro", acao, name, context?.status);
  if (context?.status === 404) throw new ErroApollo("Falta publicar a função bmg-apollo.", "por_publicar");
  // sem resposta não se sabe se o crédito foi gasto
  if (acao === "revelar") throw new ErroApollo("Não houve resposta. O crédito pode ter sido gasto: vê o contacto antes de pedir outra vez.");
  if (name === "FunctionsFetchError") throw new ErroApollo("Não foi possível chegar ao Apollo. Vê a internet; se estiver boa, falta publicar a função bmg-apollo.", "por_publicar");
  throw new ErroApollo("Não foi possível falar com o Apollo. Tenta outra vez daqui a pouco.");
}

const CAMPOS = "id, apollo_id, nome, cargo, empresa, empresa_site, empresa_telefone, setor, trabalhadores, cidade, telefone, email, linkedin, notas, estado, chamadas, ultima_chamada_em, proximo_contacto, negocio_id, tem_email, tem_telemovel, revelado_em, telemovel, created_at";
/** null: o SQL das cold calls ainda não correu nesta base. */
export function useFrios() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "frios"], enabled: pronto && ehMae,
    queryFn: async (): Promise<Frio[] | null> => {
      try { return await paginas<Frio>((a, b) => dbBms.from("bmg_beta_frios").select(CAMPOS).eq("organization_id", org).is("deleted_at", null).order("created_at").order("id").range(a, b)); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
}
export function useEstadoFrios(ligado: boolean) {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "frios-estado"], enabled: !!org && ligado, queryFn: () => lerBms<EstadoFrios>(dbBms.rpc("bmg_beta_frios_estado", { p_org: org })) });
}
export function useChamadasFrias(frio: string) {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "frios-chamadas", frio], enabled: !!org, queryFn: () => lerBms<ChamadaFria[]>(dbBms.from("bmg_beta_frios_chamadas").select("id, resultado, nota, quem_nome, created_at").eq("frio_id", frio).order("created_at", { ascending: false }).limit(50)) });
}
/** O Apollo está ligado? Um erro com `codigo` diz o que falta fazer. */
export function useApolloLigado(ligado: boolean) {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "apollo-ligado"], enabled: !!org && ligado, retry: false, staleTime: 5 * 60_000, queryFn: async () => (await chamar<{ ligado: boolean }>("ligado", org!)).ligado });
}

export interface DadosFrio { nome: string; empresa: string; cargo: string; telefone: string; email: string; notas: string }
export const useGravarFrio = () => useEscreverBms((v: { id: string | null; dados: DadosFrio }, org) => lerBms<string>(dbBms.rpc("bmg_beta_frio_gravar", { p_org: org, p_id: v.id, p_dados: v.dados })), "Contacto gravado");
export const useTirarFrio = () => useEscreverBms((v: { id: string }, org) => lerBms<null>(dbBms.rpc("bmg_beta_frio_tirar", { p_org: org, p_id: v.id })), "Contacto tirado da lista");
export const useChamadaFria = () => useEscreverBms(
  (v: { id: string; resultado: ResultadoFrio; nota: string; volta: string | null }, org) => lerBms<string | null>(dbBms.rpc("bmg_beta_frio_chamada", { p_org: org, p_id: v.id, p_resultado: v.resultado, p_nota: v.nota || null, p_volta: v.volta })),
  (_r, v) => (v.resultado === "interessado" ? "Já está no Pipeline" : "Chamada registada"),
);
export const useLimiteApollo = () => useEscreverBms((v: { limite: number }, org) => lerBms<null>(dbBms.rpc("bmg_beta_frios_limite", { p_org: org, p_limite: v.limite })), "Limite gravado");
export interface ResultadoProcura { total: number; pagina: number; pessoas: PessoaProcurada[] }
/** Procurar não gasta créditos nem muda nada: não refaz as leituras. */
export const procurarNoApollo = (org: string, filtros: Record<string, unknown>, pagina: number): Promise<ResultadoProcura> => chamar<ResultadoProcura>("procurar", org, { ...filtros, pagina });
/** A função aceita 100 de cada vez; quem já lá está não entra outra vez, por isso repetir não faz mal. */
async function juntarEmPartes(org: string, pessoas: PessoaProcurada[]): Promise<{ juntas: number }> {
  let juntas = 0;
  for (let i = 0; i < pessoas.length; i += 100) juntas += (await chamar<{ juntas: number }>("juntar", org, { pessoas: pessoas.slice(i, i + 100) })).juntas;
  return { juntas };
}
export interface Revelado { encontrou: boolean; a_chegar: boolean; bloqueado?: boolean; incerto?: boolean }
export const useJuntarFrios = () => useEscreverBms((v: { pessoas: PessoaProcurada[] }, org) => juntarEmPartes(org, v.pessoas), null);
export const usePedirContacto = () => useEscreverBms((v: { frio: string; telemovel: boolean }, org) => chamar<Revelado>("revelar", org, { frio_id: v.frio, telemovel: v.telemovel }), null);
interface Chegada { a_chegar: boolean; chegou?: boolean; perdido?: boolean; bloqueado?: boolean }
export interface Chegadas { erro: unknown; parou: boolean; aVer: boolean; ver: () => void }
/** Os telemóveis que se pediram chegam minutos depois. Com a página aberta pergunta-se por todos (até 10 de cada vez) de 20 em 20 segundos: não
 *  gasta mais nada, e nenhum se perde por já não estar à vista. Ao fim de 40 vezes para, e fica um botão para ver outra vez. */
export function useTelemoveisAChegar(frios: readonly Frio[]): Chegadas {
  const { org } = useEscopoBms(), qc = useQueryClient(), ids = frios.filter((f) => f.telemovel === "a_chegar").map((f) => f.id).sort().slice(0, 10), vezes = (s: { dataUpdateCount: number; errorUpdateCount: number }) => s.dataUpdateCount + s.errorUpdateCount;
  const chave = ["bms-apollo-telemovel", org, ids.join()], q = useQuery({
    queryKey: chave, enabled: !!org && ids.length > 0, retry: false, gcTime: 0, staleTime: 0, refetchInterval: (x) => (vezes(x.state) >= 40 ? false : 20_000),
    queryFn: async () => {
      const r = await Promise.allSettled(ids.map((id) => chamar<Chegada>("telemovel", org!, { frio_id: id }))), feitos = r.flatMap((x) => (x.status === "fulfilled" && !x.value.a_chegar ? [x.value] : [])), falha = r.find((x) => x.status === "rejected");
      if (feitos.length) void qc.invalidateQueries({ queryKey: [CHAVE_BMS, org] });
      if (feitos.some((x) => x.chegou)) toast({ title: "Chegou um telemóvel" });
      if (feitos.some((x) => x.perdido)) toast({ title: "Um telemóvel não chegou a tempo", description: "Podes pedi-lo outra vez." });
      if (feitos.some((x) => x.bloqueado)) toast({ title: "Um contacto saiu da fila", description: "Essa pessoa já tinha pedido para não ser contactada." });
      if (falha) throw (falha as PromiseRejectedResult).reason;
      return feitos.length;
    },
  });
  const estado = qc.getQueryState(chave);
  return { erro: q.error, parou: !!estado && vezes(estado) >= 40, aVer: q.isFetching, ver: () => void q.refetch() };
}
