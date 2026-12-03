// 03/12/2026: a Olyvia emite no TOConline (Edge Function erp-toconline). A fatura de cada parcela e a nota de crédito saem de lá já
// certificadas; a Olyvia fica com o número e o id (o mesmo registo de antes: registarFaturaErp, registarFaturaParcela,
// registarFaturaAdenda e o registo da nota de crédito com o PDF). O teste sem valor fiscal cria um rascunho e apaga-o.
// O supabase-js só se carrega aqui dentro (import dinâmico), como em erpEticadata.ts: o motor e o protótipo sem base não o puxam.
import { useEffect, useState } from "react";
import type { InfoErp } from "./erpEticadata";
import type { LinhaDoc } from "./documentoErp";

export interface LigacaoErp {
  estado: "por_ligar" | "ligado" | "erro" | "desligado";
  api_url: string | null; serie_ft: string | null; serie_nc: string | null; isencao: string | null;
  ligado_em: string | null; ultimo_erro: string | null; ultimo_erro_em: string | null;
}

/** A ligação da organização ao TOConline (null: não há, ou ainda a ler). Só quem fatura ou valida pagamentos a vê (RLS). */
export async function lerLigacaoErp(org: string): Promise<LigacaoErp | null> {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    // erp_ligacoes ainda não está nos tipos gerados da base
    const { data, error } = await (supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => Promise<{ data: unknown; error: unknown }> } } } })
      .from("erp_ligacoes").select("estado, api_url, serie_ft, serie_nc, isencao, ligado_em, ultimo_erro, ultimo_erro_em").eq("organization_id", org).maybeSingle();
    return error || !data ? null : data as LigacaoErp;
  } catch {
    // sem a tabela (a migração por aplicar) ou sem rede: sem ligação, fica o registo do número à mão
    return null;
  }
}

const cache = new Map<string, LigacaoErp | null>();
/** A ligação, lida uma vez por organização (recarregar: depois de configurar). */
export function useLigacaoErp(org: string | null): { ligacao: LigacaoErp | null; recarregar: () => void } {
  const [, setN] = useState(0);
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!org || (cache.has(org) && v === 0)) return;
    let vivo = true;
    void lerLigacaoErp(org).then((l) => { cache.set(org, l); if (vivo) setN((x) => x + 1); });
    return () => { vivo = false; };
  }, [org, v]);
  return { ligacao: org ? cache.get(org) ?? null : null, recarregar: () => { if (org) cache.delete(org); setV((x) => x + 1); } };
}
/** Ligada e pronta a emitir (com erro também: o erro pode ser de uma leitura e a emissão volta a tentar o token). */
export const podeEmitirNoErp = (l: LigacaoErp | null): boolean => !!l && (l.estado === "ligado" || l.estado === "erro");

async function chamar<T>(corpo: Record<string, unknown>): Promise<T> {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.functions.invoke("erp-toconline", { body: corpo });
  if (!error) return data as T;
  const ctx = (error as { context?: { status?: number; json?: () => Promise<{ erro?: unknown }> } }).context;
  const j = typeof ctx?.json === "function" ? await ctx.json().catch(() => null) : null;
  if (typeof j?.erro === "string") throw new Error(j.erro);
  // a função ainda não publicada no servidor: o Supabase responde 404 sem o nosso corpo de erro e sem CORS, e o browser só vê uma
  // falha de rede (FunctionsFetchError, sem resposta)
  if (ctx?.status === 404 || (error as { name?: string }).name === "FunctionsFetchError")
    throw new Error("Não foi possível chegar à ligação ao TOConline no servidor (a função erp-toconline pode ainda não estar publicada). Até lá, o número da fatura escreve-se à mão.");
  throw new Error("Não foi possível falar com o TOConline.");
}

export interface PedidoEmissao {
  org: string; negocio: number;
  /** A chave do pagamento: "c:t1", "a:<adenda>:0", "nc:<id>". */
  chave: string;
  tipo: "FT" | "FR" | "NC";
  linhas: LinhaDoc[];
  vencimentoDias?: number;
  /** NC: o número da fatura que corrige. */
  origem?: string;
  notas?: string;
}
export interface Emitido { id: string; numero: string; total: number; atcud: string; data: string; tipo: string; repetido: boolean }

const corpoDe = (p: PedidoEmissao) => ({
  organizacao_id: p.org, negocio: p.negocio, chave: p.chave, tipo: p.tipo, linhas: p.linhas,
  vencimento_dias: p.vencimentoDias, origem: p.origem, notas: p.notas,
});

/** Emite no TOConline (FICA CERTIFICADO). O mesmo pedido outra vez devolve o mesmo documento. */
export const emitirNoErp = (p: PedidoEmissao) => chamar<Emitido & { ok: true }>({ acao: "emitir", ...corpoDe(p) });

export interface Testado { rascunho: string; apagado: boolean; total: number; esperado: number; bate: boolean; serie: string; cliente: { nif: string; nome: string } }
/** O teste sem valor fiscal: um rascunho no TOConline com este documento, lido e apagado. */
export const testarNoErp = (p: PedidoEmissao) => chamar<Testado & { ok: true }>({ acao: "testar", ...corpoDe(p) });

/** O PDF de um documento emitido, como File (para o portal do cliente). */
export async function pdfDoErp(org: string, id: string, nome: string): Promise<File> {
  const r = await chamar<{ pdf: string }>({ acao: "pdf", organizacao_id: org, id });
  const bin = atob(r.pdf), b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return new File([b], nome.replace(/[^\w .-]+/g, "-") + ".pdf", { type: "application/pdf" });
}

export interface Serie { id: string; tipo: string; prefixo: string; at: string; atcud: string; omissao: boolean; ativa: boolean }
/** Grava os valores do Dados API (o segredo vazio mantém o que lá está) e testa a ligação. Devolve as séries. */
export const configurarErp = (org: string, v: Record<string, string>) =>
  chamar<{ ok: true; series: Serie[] }>({ acao: "configurar", organizacao_id: org, ...v });

/** A leitura do ERP de um documento acabado de emitir (ainda por pagar), para o registo. */
export function infoDoEmitido(e: Emitido, nif: string): InfoErp {
  return {
    estado: "por pagar", data: e.data, total: e.total, pago: 0, emFalta: e.total, vencimento: "", atcud: e.atcud, nif,
    recibos: [], bd: "TOConline", lidaEm: new Date().toISOString(), erp_ref: `toconline:${e.id}`,
  };
}
