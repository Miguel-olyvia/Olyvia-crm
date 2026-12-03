import { PRODUCTION_ORIGIN } from "./cors.ts";

/**
 * Base dos links que os emails levam ao cliente ou ao fornecedor. NUNCA vem do
 * pedido (nem do corpo, nem do cabeçalho Origin, nem do endereço do browser de
 * quem envia: pode ser um endereço de preview protegido) e NUNCA do SITE_URL
 * (neste projeto não aponta para o domínio da app). Só configuração do servidor:
 * APP_URL, se for uma origem https válida, ou a origem de produção.
 * Devolve a origem sem barra final.
 */
export function resolveAppBaseUrl(): string {
  const app = Deno.env.get("APP_URL")?.trim();
  if (app) {
    try {
      const u = new URL(app);
      if (u.protocol === "https:") return u.origin;
    } catch {
      // inválido → produção
    }
    console.warn("[appBaseUrl] APP_URL ignorado (não é https válido)");
  }
  return PRODUCTION_ORIGIN.replace(/\/+$/, "");
}
