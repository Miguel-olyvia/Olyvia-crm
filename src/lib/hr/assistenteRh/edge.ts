/**
 * Assistente do RH · a ligação à Edge Function `rh-assistente-ai` e o primeiro nome da sessão.
 *
 * O contrato HTTP é o mesmo da `controlo-gestao-ai` (corpo `{ org, tier, sistema, messages, tools }`, resposta `texto` ou
 * `ferramentas`, erros `{ erro, codigo }` com 400/401/402/403/429/503). A Edge confirma o acesso ao RH (pelo menos uma das
 * permissões de `PERMISSOES_RH`) com o JWT de quem pergunta; o browser só chama. O ciclo modelo ↔ ferramentas está em `components/rh-exemplo/assistente/motor.ts`.
 */
import { supabase } from "@/integrations/supabase/client";

export const FUNCAO_ASSISTENTE_RH = "rh-assistente-ai";

export type InvocarAssistente = (nome: string, o: { body: unknown; signal?: AbortSignal }) => Promise<{ data: unknown; error: unknown }>;

/** `functions.invoke` da sessão da app. */
export const invocarAssistenteRh: InvocarAssistente = (nome, o) =>
  supabase.functions.invoke(nome, o as Parameters<typeof supabase.functions.invoke>[1]) as Promise<{ data: unknown; error: unknown }>;

/** O primeiro nome de quem está com sessão (para o «Bom dia, Ana»), ou `null`. Nunca o e-mail. */
export async function primeiroNomeDaSessao(): Promise<{ id: string | null; nome: string | null }> {
  try {
    const { data } = await supabase.auth.getSession();
    const u = data.session?.user;
    if (!u) return { id: null, nome: null };
    const m = (u.user_metadata ?? {}) as Record<string, unknown>;
    const n = [m.first_name, m.full_name, m.name, m.nome].find((x) => typeof x === "string" && x.trim()) as string | undefined;
    return { id: u.id, nome: n ? n.trim().split(/\s+/)[0] : null };
  } catch {
    return { id: null, nome: null };
  }
}
