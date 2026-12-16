// Para onde vai cada conta depois de entrar no /auth. É a mesma decisão que estava dentro do Auth.tsx (redirectByRole), tirada para
// aqui para se poder testar, com UM caso novo (16/12, BMG-Services fase 5):
//   - supplier_only   → /supplier-portal                         (igual)
//   - client_only     → /client-portal                           (igual)
//   - client_supplier → escolha guardada ou /escolher-acesso      (igual)
//   - hybrid          → contexto guardado ou /escolher-acesso     (igual)
//   - no_profile      → /portal-edificio SE bmg_portal_eu().acesso = true; senão /home (igual ao de antes)
//   - o resto         → /home                                    (igual)
// Só as contas sem anew_users (no_profile) chegam a perguntar ao portal BMG: um utilizador do CRM, um cliente da Mudelar ou um
// fornecedor nunca fazem essa chamada. Qualquer falha na pergunta dá «não» e segue o caminho de sempre.
import type { ClientAccessKind, ClientSupplierSurface } from "@/hooks/useClientRole";
import type { SessionContext } from "@/lib/auth/sessionContext";

export const ROTA_PORTAL_BMG = "/portal-edificio";

export interface DependenciasDestino {
  tipo: (userId: string) => Promise<ClientAccessKind>;
  contextoGuardado: (userId: string) => SessionContext | null;
  superficieGuardada: (userId: string) => ClientSupplierSurface | null;
  inicioClienteFornecedor: (s: ClientSupplierSurface | null) => string;
  /** bmg_portal_eu().acesso; só é chamada para contas sem perfil (no_profile). */
  portalBmg: () => Promise<boolean>;
}

export async function destinoDoLogin(userId: string, d: DependenciasDestino): Promise<string> {
  const kind = await d.tipo(userId);
  if (kind === "supplier_only") {
    // Conta do portal do fornecedor (sem anew_users): nunca vai para o CRM.
    return "/supplier-portal";
  }
  if (kind === "client_only") return "/client-portal";
  if (kind === "client_supplier") {
    // Cliente que é também fornecedor: escolha guardada ou ecrã de escolha. Nunca vai para o CRM.
    return d.inicioClienteFornecedor(d.superficieGuardada(userId));
  }
  if (kind === "hybrid") {
    // Account holds both CRM and client memberships: honour a prior choice, otherwise send them to the context picker.
    const ctx = d.contextoGuardado(userId);
    return ctx === "portal" ? "/client-portal" : ctx === "crm" ? "/home" : "/escolher-acesso";
  }
  if (kind === "no_profile") {
    // BMG-Services: o cliente do portal de edifícios não tem anew_users (conta criada pela Edge Function bmg-portal).
    let bmg = false;
    try { bmg = await d.portalBmg(); } catch { bmg = false; }
    if (bmg) return ROTA_PORTAL_BMG;
  }
  return "/home";
}
