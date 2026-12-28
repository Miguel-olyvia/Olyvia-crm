// As cobranças da BMG Services no TOConline (28/12/2026). Os valores que vão na fatura saem sempre da base; daqui só segue qual é a cobrança e o
// total que a pessoa viu. O segredo da ligação vai do ecrã para o cofre da base e nunca volta. Sem o SQL «BMG 28», tudo fica como estava.
import { useQuery } from "@tanstack/react-query";
import type { CompraToc, DadosFatura, DocumentoToc, EstadoToc, FormLigacao, SerieToc } from "@/components/bms/cobrancas/regrasToconline";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { configurarErp } from "@/emylia/erpToconline";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { paginas } from "@/hooks/bms/useHojeBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { supabase } from "@/integrations/supabase/client";

const REFAZER_MS = 60_000;
const CAMPOS = "fatura_id, origem, estado, erp_id, numero, total, em_falta, creditada, atcud, data, erro, aviso, pedido_em, lido_em";

/** Uma frase para a pessoa. `codigo`: «duvida» (não se sabe se saiu), «saiu» (saiu e não ficou guardada, com o `numero`) ou «por_ligar». O prefixo é o das mensagens da base (mensagemErro tira-o). */
export class ErroToconline extends Error {
  /** Cada janela mostra o seu erro: sem outro aviso por cima. */
  readonly naJanela = true;
  constructor(texto: string, readonly codigo?: string, readonly numero?: string) { super(`BMS600: ${texto}`); this.name = "ErroToconline"; }
}
type Acao = "series" | "compras" | "testar" | "emitir" | "pdf";
async function chamar<T>(acao: Acao, corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("bmg-toconline", { body: { acao, ...corpo } });
  if (!error) return data as T;
  const { name, context } = error as { name?: string; context?: { status?: number; json?: () => Promise<Record<string, unknown>> } };
  let j: Record<string, unknown> | undefined;
  try { j = await context?.json?.(); } catch (e) { console.warn("[toconline] resposta sem JSON", context?.status, e); }
  if (typeof j?.erro === "string") throw new ErroToconline(j.erro, typeof j.codigo === "string" ? j.codigo : undefined, typeof j.numero === "string" ? j.numero : undefined);
  console.warn("[toconline] a função respondeu com erro", acao, name, context?.status);
  if (context?.status === 404) throw new ErroToconline("Falta publicar a função bmg-toconline nesta base.");
  // sem resposta: ao emitir, a fatura pode ter saído na mesma
  if (acao === "emitir") throw new ErroToconline("Não houve resposta. A fatura pode ter saído: vê no TOConline antes de tentar outra vez.", "duvida");
  if (name === "FunctionsFetchError") throw new ErroToconline("Não foi possível chegar ao TOConline. Vê a internet; se estiver boa, falta publicar a função bmg-toconline.");
  throw new ErroToconline("Não foi possível falar com o TOConline. Tenta outra vez daqui a pouco.");
}

/** A ligação. `estado` null com `semSql`: falta o SQL. `undefined` nos dados: ainda não se sabe, ou esta pessoa não trata das cobranças. */
export function useEstadoToc() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "toconline"], enabled: pronto && ehMae, refetchInterval: (q) => (q.state.data?.semSql ? false : REFAZER_MS),
    queryFn: async (): Promise<{ semSql: boolean; semAcesso: boolean; estado: EstadoToc | null }> => {
      try { return { semSql: false, semAcesso: false, estado: await lerBms<EstadoToc>(dbBms.rpc("bmg_beta_toc_estado", { p_org: org })) }; } catch (e) {
        if (faltaSqlDoPercurso(e)) return { semSql: true, semAcesso: false, estado: null };
        if ((e as { code?: string }).code === "42501") return { semSql: false, semAcesso: true, estado: null };
        throw e;
      }
    },
  });
}

/** As faturas do TOConline, pela cobrança. */
export function useDocumentosToc() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "toconline-documentos"], enabled: pronto && ehMae, refetchInterval: REFAZER_MS,
    queryFn: async (): Promise<DocumentoToc[]> => {
      try { return await paginas<DocumentoToc>((a, b) => dbBms.from("bmg_beta_toc_documentos").select(CAMPOS).eq("organization_id", org).order("fatura_id").range(a, b)); } catch (e) { if (faltaSqlDoPercurso(e)) return []; throw e; }
    },
  });
}

/** O que vai na fatura desta cobrança, tal como a base o tem agora. */
export function useDadosFatura(faturaId: string) {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "toconline-dados", faturaId], staleTime: 0, gcTime: 0, queryFn: () => lerBms<DadosFatura>(dbBms.rpc("bmg_beta_toc_dados", { p_fatura: faturaId })) });
}

export function useSeriesToc(ligado: boolean) {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "toconline-series"], enabled: ligado, retry: false, staleTime: 5 * REFAZER_MS, queryFn: async () => (await chamar<{ series: SerieToc[] }>("series", { organizacao_id: org })).series });
}
/** O que falta pagar aos fornecedores. Só para ver. */
export function useComprasToc() {
  const { org } = useEscopoBms();
  return useQuery({ queryKey: [CHAVE_BMS, org, "toconline-compras"], retry: false, staleTime: 5 * REFAZER_MS, queryFn: () => chamar<{ compras: CompraToc[]; haMais: boolean }>("compras", { organizacao_id: org }) });
}

export const useLigarToc = () => useEscreverBms<FormLigacao, SerieToc[]>(async (v, org) => {
  try { return (await configurarErp(org, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()])))).series; } catch (e) { throw new ErroToconline(e instanceof Error ? e.message : "Não foi possível ligar ao TOConline."); }
}, "TOConline ligado");

export interface TesteToc { total: number; esperado: number; bate: boolean; apagado: boolean; rascunho: string; serie: string; clienteExiste: boolean | null }
/** Sem valor fiscal: um rascunho criado, lido e apagado. */
export const useTestarFatura = () => useEscreverBms<string, TesteToc>((id) => chamar<TesteToc>("testar", { fatura_id: id }), null);
/** FICA CERTIFICADA. */
export const useEmitirFatura = () => useEscreverBms<{ id: string; total: number }, { numero: string; repetida: boolean }>((v) => chamar("emitir", { fatura_id: v.id, total: v.total }), (r) => (r.repetida ? `Esta cobrança já tinha a fatura ${r.numero}` : `Saiu a fatura ${r.numero}`));
/** Quem foi ver ao TOConline diz se a fatura saiu (com o número) ou não (null). */
export const useDestrancarFatura = () => useEscreverBms<{ id: string; numero: string | null }, unknown>((v) => lerBms(dbBms.rpc("bmg_beta_toc_destrancar", { p_fatura: v.id, p_numero: v.numero })), (_r, v) => (v.numero ? "Número da fatura guardado" : "Já podes emitir outra vez"));

export const usePdfFatura = () => useEscreverBms<{ id: string; numero: string }, void>(async (v) => {
  const { pdf } = await chamar<{ pdf: string }>("pdf", { fatura_id: v.id }), url = URL.createObjectURL(new Blob([Uint8Array.from(atob(pdf), (x) => x.charCodeAt(0))], { type: "application/pdf" })), a = document.createElement("a");
  a.href = url; a.download = `${v.numero.replace(/[^\w.-]+/g, "-")}.pdf`; document.body.append(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}, null);
