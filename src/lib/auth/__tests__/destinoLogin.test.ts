// O destino depois do login (lib/auth/destinoLogin.ts): os fluxos que já existiam (CRM, portal do cliente da Mudelar, portal do
// fornecedor, cliente+fornecedor, híbrido) ficam exatamente iguais e NUNCA perguntam ao portal BMG; só a conta sem perfil
// (no_profile) que é cliente ativo do portal BMG vai para /portal-edificio.
import { describe, expect, it, vi } from "vitest";
import { clientSupplierHome, type ClientAccessKind } from "@/hooks/useClientRole";
import { destinoDoLogin, ROTA_PORTAL_BMG, type DependenciasDestino } from "../destinoLogin";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

function deps(kind: ClientAccessKind, extra: Partial<DependenciasDestino> = {}) {
  const portalBmg = vi.fn(async () => true);
  const d: DependenciasDestino = {
    tipo: vi.fn(async () => kind),
    contextoGuardado: () => null,
    superficieGuardada: () => null,
    inicioClienteFornecedor: clientSupplierHome,
    portalBmg,
    ...extra,
  };
  return { d, portalBmg: (extra.portalBmg as ReturnType<typeof vi.fn>) ?? portalBmg };
}

describe("destinoDoLogin: os fluxos que já existiam ficam iguais", () => {
  it.each([
    ["crm_user", "/home"],
    ["client_only", "/client-portal"],
    ["supplier_only", "/supplier-portal"],
    ["client_supplier", "/escolher-acesso"],
    ["hybrid", "/escolher-acesso"],
    ["loading", "/home"],
    ["anonymous", "/home"],
  ] as const)("%s → %s, sem perguntar ao portal BMG (mesmo que o BMG dissesse sim)", async (kind, rota) => {
    const { d, portalBmg } = deps(kind);
    await expect(destinoDoLogin("u1", d)).resolves.toBe(rota);
    expect(portalBmg).not.toHaveBeenCalled();
  });

  it("híbrido com escolha guardada: portal → /client-portal, CRM → /home", async () => {
    await expect(destinoDoLogin("u1", deps("hybrid", { contextoGuardado: () => "portal" }).d)).resolves.toBe("/client-portal");
    await expect(destinoDoLogin("u1", deps("hybrid", { contextoGuardado: () => "crm" }).d)).resolves.toBe("/home");
  });

  it("cliente+fornecedor com escolha guardada: fornecedor → /supplier-portal, portal → /client-portal", async () => {
    await expect(destinoDoLogin("u1", deps("client_supplier", { superficieGuardada: () => "supplier" }).d)).resolves.toBe("/supplier-portal");
    await expect(destinoDoLogin("u1", deps("client_supplier", { superficieGuardada: () => "portal" }).d)).resolves.toBe("/client-portal");
  });
});

describe("destinoDoLogin: o caso novo (cliente do portal BMG, sem anew_users)", () => {
  it("no_profile com bmg_portal_eu().acesso = true → /portal-edificio", async () => {
    const { d, portalBmg } = deps("no_profile");
    await expect(destinoDoLogin("u1", d)).resolves.toBe(ROTA_PORTAL_BMG);
    expect(ROTA_PORTAL_BMG).toBe("/portal-edificio");
    expect(portalBmg).toHaveBeenCalledTimes(1);
  });

  it("no_profile sem acesso BMG → /home (como antes)", async () => {
    await expect(destinoDoLogin("u1", deps("no_profile", { portalBmg: vi.fn(async () => false) }).d)).resolves.toBe("/home");
  });

  it("no_profile e a pergunta ao BMG falha → /home (como antes)", async () => {
    await expect(destinoDoLogin("u1", deps("no_profile", { portalBmg: vi.fn(async () => { throw new Error("rede"); }) }).d)).resolves.toBe("/home");
  });
});
