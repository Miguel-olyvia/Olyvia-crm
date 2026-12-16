// BMG-Services (fase 5): a chamada à Edge Function bmg-portal (convidar, enviar_codigo, verificar_codigo). Lança um Error com a
// mensagem do servidor ({message} ou {error}); se a função ainda não estiver publicada (404, ou o pedido nem chega), a mensagem
// di-lo, para o toast. O ecrã nunca esconde os botões por isso: o servidor é que decide.
import { supabase } from "@/integrations/supabase/client";

export type AcaoBmgPortal =
  | { action: "convidar"; utilizador_id: string; login_url?: string; nova_password?: boolean }
  | { action: "enviar_codigo"; estimativa_id: string }
  | { action: "verificar_codigo"; estimativa_id: string; codigo: string }
  // F2d: a proposta da lead no portal do prospect
  | { action: "publicar_proposta"; oportunidade_id: string; login_url?: string }
  | { action: "enviar_codigo_proposta"; publicacao_id: string }
  | { action: "verificar_codigo_proposta"; publicacao_id: string; codigo: string };

export const MSG_FUNCAO_NAO_PUBLICADA = "O serviço do portal (bmg-portal) ainda não está publicado neste ambiente. Tente mais tarde ou contacte o suporte.";

type CorpoErro = { message?: unknown; error?: unknown };

async function lerCorpo(ctx: unknown): Promise<{ status: number | null; corpo: CorpoErro | null }> {
  const r = ctx as { status?: number; clone?: () => Response; json?: () => Promise<unknown>; text?: () => Promise<string> } | null;
  if (!r) return { status: null, corpo: null };
  const status = typeof r.status === "number" ? r.status : null;
  try {
    const base = typeof r.clone === "function" ? r.clone() : r;
    if (typeof base.text === "function") {
      const t = await base.text();
      try { return { status, corpo: JSON.parse(t) as CorpoErro }; } catch { return { status, corpo: { message: t } }; }
    }
    if (typeof base.json === "function") return { status, corpo: (await base.json()) as CorpoErro };
  } catch { /* sem corpo */ }
  return { status, corpo: null };
}

/** A mensagem a mostrar a partir do erro de `functions.invoke` (exportada para os testes). */
export async function mensagemErroFuncao(error: unknown): Promise<string> {
  const e = error as { name?: string; message?: string; context?: unknown } | null;
  const { status, corpo } = await lerCorpo(e?.context);
  const texto = typeof corpo?.message === "string" && corpo.message.trim() ? corpo.message.trim()
    : typeof corpo?.error === "string" && corpo.error.trim() ? corpo.error.trim() : null;
  if (status === 404 && (!texto || /not.?found|requested function/i.test(texto))) return MSG_FUNCAO_NAO_PUBLICADA;
  if (texto && !/^(NOT_FOUND|Function not found)$/i.test(texto)) return texto;
  if (e?.name === "FunctionsFetchError" || e?.name === "FunctionsRelayError" || /failed to send a request|failed to fetch/i.test(e?.message ?? "")) {
    return MSG_FUNCAO_NAO_PUBLICADA;
  }
  return e?.message || "Não foi possível concluir. Tente novamente.";
}

/** Chama a Edge Function bmg-portal. Uma resposta 200 com `{error, message}` (ex.: SMS bloqueado em teste) também é erro. */
export async function invocarBmgPortal<T>(corpo: AcaoBmgPortal): Promise<T> {
  const { data, error } = await supabase.functions.invoke("bmg-portal", { body: corpo });
  if (error) throw new Error(await mensagemErroFuncao(error));
  const d = data as (CorpoErro & Record<string, unknown>) | null;
  if (d && typeof d.error === "string" && d.success !== true) {
    throw new Error(typeof d.message === "string" && d.message ? d.message : d.error);
  }
  return data as T;
}
