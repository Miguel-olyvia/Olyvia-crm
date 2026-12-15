/**
 * Assistente do RH · avisar quando a sessão termina (SIGNED_OUT do Supabase Auth), para apagar as conversas guardadas.
 *
 * Fica aqui (lib) porque o rh-exemplo não importa o cliente do Supabase (semBase.test.ts); quem escuta é
 * `components/rh-exemplo/hooks/assistente/useLimparConversasAoSair.ts`.
 */
import { supabase } from "@/integrations/supabase/client";

/** Chama `aoSair` em cada SIGNED_OUT. Devolve a função que deixa de escutar. */
export function escutarFimDaSessao(aoSair: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((evento) => {
    if (evento === "SIGNED_OUT") aoSair();
  });
  return () => data.subscription.unsubscribe();
}
