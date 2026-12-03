/**
 * O link copiado e o do email e o devolvido pela funcao (dominio de producao):
 * o hook deixa de enviar o endereco do browser de quem envia.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const invoke = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
vi.mock("@/contexts/CompanyContext", () => ({
  useCompany: () => ({ activeCompany: { id: "org-1" } }),
}));

import { useClientPortalAccess } from "../useClientPortalAccess";

const writeText = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  invoke.mockReset();
  writeText.mockClear();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

const run = async () => {
  const { result } = renderHook(() => useClientPortalAccess());
  await act(async () => {
    await result.current.generatePortalAccess("proposal", "doc-1");
  });
};

describe("useClientPortalAccess: login_url", () => {
  it("nao envia login_url e copia o devolvido pela funcao", async () => {
    invoke.mockResolvedValue({
      data: { success: true, login_url: "https://www.olyvia-ai.com/auth", email: "a@b.pt" },
      error: null,
    });
    await run();

    expect(invoke).toHaveBeenCalledTimes(1);
    const [name, opts] = invoke.mock.calls[0];
    expect(name).toBe("create-client-portal-access");
    expect(opts.body).not.toHaveProperty("login_url");
    expect(JSON.stringify(opts.body)).not.toContain(window.location.origin);
    expect(writeText).toHaveBeenCalledWith("https://www.olyvia-ai.com/auth");
  });

  it("se a funcao nao devolver login_url, nao copia nada", async () => {
    invoke.mockResolvedValue({ data: { success: true, email: "a@b.pt" }, error: null });
    await run();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("login_url vazio -> nao copia nada", async () => {
    invoke.mockResolvedValue({ data: { success: true, login_url: "", email: "a@b.pt" }, error: null });
    await run();
    expect(writeText).not.toHaveBeenCalled();
  });
});
