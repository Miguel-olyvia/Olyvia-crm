// BMG-Services (fase 5): a conta da sessão é cliente ativo do portal de edifícios? (bmg_portal_eu().acesso). Usada pelo /auth para
// encaminhar as contas sem anew_users (no_profile). Qualquer falha (a função não existe nesta base, sem sessão, erro de rede) dá
// `false`: quem não é cliente BMG segue o caminho de sempre. F2d: um prospect com proposta visível tem acesso = true; um prospect
// sem nenhuma proposta visível (acesso = false, estado = «sem_proposta») também vai para /portal-edificio, que mostra a mensagem.
import { supabase } from "@/integrations/supabase/client";

export async function temAcessoPortalBmg(): Promise<boolean> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc("bmg_portal_eu");
    if (error) return false;
    const eu = data as { acesso?: unknown; estado?: unknown } | null;
    // F2d: o prospect cuja proposta já não está visível (estado «sem_proposta») vai na mesma para o portal, que lhe explica porquê
    // (em vez de cair no /home do CRM sem perfil).
    return eu?.acesso === true || eu?.estado === "sem_proposta";
  } catch {
    return false;
  }
}
