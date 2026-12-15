// BMG-Services (fase 1): a chamada às RPC bmg_* (supabase/rascunhos/CONTRATO-fase1.md) e a leitura dos erros. Regras:
//  - só RPC (as tabelas bmg_* não se leem diretamente);
//  - a função ainda não existir na base (migrações por aplicar) NÃO é um defeito: os ecrãs mostram «Módulo em preparação», sem toast
//    e sem tentar outra vez (emPreparacao);
//  - os erros do servidor vêm como «BMGnnn: texto»: mostra-se o texto e decide-se pelo código.
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

type ErroBase = { code?: unknown; message?: unknown; details?: unknown };
const comoErro = (e: unknown): ErroBase => (e && typeof e === "object" ? (e as ErroBase) : {});

/** Um erro de uma RPC bmg_*, com o código BMGnnn (se vier) e o texto já sem o prefixo. */
export class ErroBmg extends Error {
  readonly codigo: string | null;
  readonly sqlstate: string | null;
  readonly original: unknown;
  constructor(original: unknown) {
    const { code, message } = comoErro(original);
    const msg = typeof message === "string" ? message : "Erro desconhecido.";
    super(msg);
    this.name = "ErroBmg";
    this.original = original;
    this.sqlstate = typeof code === "string" ? code : null;
    this.codigo = /\bBMG\d{3}\b/.exec(msg)?.[0] ?? null;
  }
}

/** A RPC não existe na base (migração por aplicar, PGRST202 / 42883 / 404): o módulo está «em preparação». */
export function emPreparacao(erro: unknown): boolean {
  const base = erro instanceof ErroBmg ? erro.original : erro;
  const { code, message } = comoErro(base);
  if (code === "PGRST202" || code === "42883" || code === "404") return true;
  return typeof message === "string" && /could not find the function|function .* does not exist|schema cache/i.test(message);
}

/** O código BMGnnn do erro, ou null. */
export const codigoBmg = (erro: unknown): string | null =>
  erro instanceof ErroBmg ? erro.codigo : /\bBMG\d{3}\b/.exec(String(comoErro(erro).message ?? ""))?.[0] ?? null;

/** O texto a mostrar: o que vem depois de «BMGnnn: », ou a mensagem toda. */
export function mensagemBmg(erro: unknown): string {
  if (emPreparacao(erro)) return "O módulo Edifícios ainda está em preparação (a base de dados ainda não tem estas funções).";
  const msg = erro instanceof Error ? erro.message : String(comoErro(erro).message ?? "Erro desconhecido.");
  const m = /\bBMG\d{3}:\s*(.+)$/s.exec(msg);
  return (m?.[1] ?? msg).trim();
}

/** Chama uma RPC bmg_* (os tipos gerados ainda não as têm). Lança ErroBmg. */
export async function rpcBmg<T>(nome: string, params: Record<string, unknown>): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc(nome, params);
  if (error) throw new ErroBmg(error);
  return data as T;
}

/** Limite por pedido das listas (contrato: 1–200). */
export const LIMITE_RPC = 200;

export interface Pagina<T> {
  total: number;
  limite: number;
  offset: number;
  itens: T[];
}

/** Lê todas as páginas de uma lista paginada (blocos de LIMITE_RPC), até `maximo` itens. */
export async function lerTodas<T, X extends Pagina<T> = Pagina<T>>(
  pedir: (limite: number, offset: number) => Promise<X | null>,
  maximo = 2000,
): Promise<{ primeira: X | null; itens: T[]; total: number }> {
  const itens: T[] = [];
  let offset = 0;
  let total = 0;
  let primeira: X | null = null;
  for (;;) {
    const p = await pedir(LIMITE_RPC, offset);
    if (!p) break;
    primeira ??= p;
    total = Number(p.total) || 0;
    const lote = Array.isArray(p.itens) ? p.itens : [];
    itens.push(...lote);
    offset += lote.length;
    if (lote.length === 0 || offset >= total || itens.length >= maximo) break;
  }
  return { primeira, itens, total };
}

/** Opções comuns das leituras: sem repetir quando o módulo está em preparação nem quando o servidor recusou com BMGnnn. */
export const opcoesLeitura = {
  retry: (n: number, e: unknown) => !emPreparacao(e) && !codigoBmg(e) && n < 1,
  refetchOnWindowFocus: false,
  staleTime: 30_000,
} as const;

/** A raiz das chaves de react-query do módulo, por organização. */
export const chaveBmg = (org: string | null | undefined, ...resto: unknown[]) => ["bmg", org ?? null, ...resto] as const;

/** Depois de uma escrita: tudo o que o módulo leu nesta organização volta a ler. */
export const invalidarBmg = (qc: QueryClient, org: string | null | undefined) => qc.invalidateQueries({ queryKey: ["bmg", org ?? null] });

/** Depois de aplicar material: as listas do Inventário (movimentos, stocks, Hoje) voltam a ler, para o documento OC- aparecer. */
export function invalidarInventario(qc: QueryClient): Promise<void> {
  return qc.invalidateQueries({
    predicate: (q) => {
      const k = q.queryKey[0];
      return typeof k === "string" && /^(stock|stocks|inventory|inventario|warehouses|organization-inventory)/.test(k);
    },
  });
}
