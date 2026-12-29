// O /auth encaminha cada conta como antes (CRM → /home, cliente da Mudelar → /client-portal, fornecedor → /supplier-portal) e
// SÓ a conta sem perfil que é cliente ativo do portal BMG vai para /portal-edificio. A pergunta ao BMG (rpc bmg_portal_eu) nunca
// é feita para as contas do CRM, do portal da Mudelar nem do portal do fornecedor.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { ClientAccessKind } from "@/hooks/useClientRole";
import { prepararRadixNoJsdom } from "@/test/radixJsdomTeste";
import { LanguageProvider } from "@/contexts/LanguageContext";
import Auth from "./Auth";

const estado = vi.hoisted(() => ({ kind: "crm_user" as string, bmg: { acesso: false } as unknown, rpc: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: { user: { id: "u1" } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
    rpc: (...a: unknown[]) => { estado.rpc(...a); return Promise.resolve({ data: estado.bmg, error: null }); },
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("@/hooks/useClientRole", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useClientRole")>()),
  fetchAccessKind: async () => estado.kind as ClientAccessKind,
}));
vi.mock("@/lib/monitorizacao/useRegistoNavegacao", () => ({ marcarLogin: () => undefined }));

function Onde() {
  return <p data-testid="onde">{useLocation().pathname}</p>;
}

const entrar = () => render(
  <MemoryRouter initialEntries={["/auth"]}>
    <Routes>
      <Route path="/auth" element={<LanguageProvider><Auth /></LanguageProvider>} />
      <Route path="*" element={<Onde />} />
    </Routes>
  </MemoryRouter>,
);

beforeAll(prepararRadixNoJsdom);
beforeEach(() => { estado.rpc.mockClear(); estado.bmg = { acesso: false }; localStorage.clear(); });
afterEach(cleanup);

describe("/auth: os três fluxos de sempre não mudam", () => {
  it.each([
    ["crm_user", "/home"],
    ["client_only", "/client-portal"],
    ["supplier_only", "/supplier-portal"],
  ])("%s vai para %s e nunca pergunta ao portal BMG", async (kind, rota) => {
    estado.kind = kind;
    estado.bmg = { acesso: true }; // mesmo que o BMG dissesse sim
    entrar();
    await waitFor(() => expect(screen.getByTestId("onde").textContent).toBe(rota));
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_eu");
  });
});

describe("/auth: o cliente do portal BMG (sem anew_users)", () => {
  it("no_profile com bmg_portal_eu().acesso = true → /portal-edificio", async () => {
    estado.kind = "no_profile";
    estado.bmg = { acesso: true, edificios: [] };
    entrar();
    await waitFor(() => expect(screen.getByTestId("onde").textContent).toBe("/portal-edificio"));
    expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_eu");
  });

  it("no_profile sem acesso BMG → /home (como antes: o guarda mostra «Perfil não encontrado»)", async () => {
    estado.kind = "no_profile";
    estado.bmg = { acesso: false, estado: null };
    entrar();
    await waitFor(() => expect(screen.getByTestId("onde").textContent).toBe("/home"));
  });
});
