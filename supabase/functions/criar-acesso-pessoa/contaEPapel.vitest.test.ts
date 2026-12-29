import { describe, expect, it, vi } from "vitest";
import { empresaEAscendentes, idDaContaPorEmail } from "./contaEPapel";

const comHierarquia = (pais: Record<string, string | null>, erro: unknown = null) => ({
  from: () => ({
    select: () => ({
      eq: (_: string, filha: string) => ({
        limit: () => ({ maybeSingle: async () => ({ data: pais[filha] ? { parent_org_id: pais[filha] } : null, error: erro }) }),
      }),
    }),
  }),
});

describe("idDaContaPorEmail", () => {
  it("procura pela função da base e nunca pela listagem de contas", async () => {
    const listUsers = vi.fn();
    const rpc = vi.fn(async () => ({ data: "u1", error: null }));
    expect(await idDaContaPorEmail({ rpc, auth: { admin: { listUsers } } }, "a@b.pt")).toBe("u1");
    expect(rpc).toHaveBeenCalledWith("get_auth_user_id_by_email", { p_email: "a@b.pt" });
    expect(listUsers).not.toHaveBeenCalled();
  });
  it("sem conta devolve null; com erro lança", async () => {
    expect(await idDaContaPorEmail({ rpc: async () => ({ data: null, error: null }) }, "a@b.pt")).toBeNull();
    await expect(idDaContaPorEmail({ rpc: async () => ({ data: null, error: new Error("x") }) }, "a@b.pt")).rejects.toThrow("x");
  });
});

describe("empresaEAscendentes", () => {
  it("sobe da filial até ao topo", async () => {
    expect(await empresaEAscendentes(comHierarquia({ bm24: "bmg", bmg: "bmlar" }), "bm24")).toEqual(["bm24", "bmg", "bmlar"]);
  });
  it("não prende num ciclo e lança em erro", async () => {
    expect(await empresaEAscendentes(comHierarquia({ a: "b", b: "a" }), "a")).toEqual(["a", "b"]);
    await expect(empresaEAscendentes(comHierarquia({}, new Error("x")), "a")).rejects.toThrow("x");
  });
});
