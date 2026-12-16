// BMG-Services (fase 5): a conta da sessão é cliente ativo do portal de edifícios? (bmg_portal_eu().acesso). Usada pelo /auth para
// encaminhar as contas sem anew_users (no_profile). Qualquer falha (a função não existe nesta base, sem sessão, erro de rede) dá
// `false`: quem não é cliente BMG segue o caminho de sempre.
import { supabase } from "@/integrations/supabase/client";

export async function temAcessoPortalBmg(): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc("bmg_portal_eu");
    if (error) return false;
    return (data as { acesso?: unknown } | null)?.acesso === true;
  } catch {
    return false;
  }
}
