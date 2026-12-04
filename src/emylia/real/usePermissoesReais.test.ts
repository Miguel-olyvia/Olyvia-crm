// 04/12 (Rúben: «sinto que a plataforma está lenta»): as permissões dos Negócios num pedido só (fn_cat_pode_varios), e uma leitura a
// decorrer serve quem pedir a seguir. Sem a função na base, volta a um fn_cat_pode por código.
import { afterEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/emylia/permissoesReais", () => ({ CODIGOS_NEGOCIOS: ["a.ver", "b.gravar", "c.apagar"] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("@/emylia/permissoes", () => ({ definirPermissoesReais: vi.fn() }));

import { lerPermissoesReais } from "./usePermissoesReais";

afterEach(() => { m.rpc.mockReset(); });

describe("lerPermissoesReais", () => {
  it("pergunta tudo num pedido só e devolve os códigos concedidos", async () => {
    m.rpc.mockResolvedValue({ data: { "a.ver": true, "b.gravar": false, "c.apagar": null }, error: null });
    const r = await lerPermissoesReais("org-1");
    expect(r).toEqual(new Set(["a.ver"]));
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("fn_cat_pode_varios", { p_org: "org-1", p_perms: ["a.ver", "b.gravar", "c.apagar"] });
  });
  it("duas leituras ao mesmo tempo fazem um pedido só", async () => {
    let soltar: (v: unknown) => void = () => undefined;
    m.rpc.mockReturnValue(new Promise((res) => { soltar = res; }));
    const p1 = lerPermissoesReais("org-2"), p2 = lerPermissoesReais("org-2");
    soltar({ data: { "b.gravar": true }, error: null });
    expect(await p1).toEqual(new Set(["b.gravar"]));
    expect(await p2).toEqual(new Set(["b.gravar"]));
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });
  it("uma leitura que falha não fica guardada", async () => {
    m.rpc.mockRejectedValueOnce(new Error("rede")).mockResolvedValueOnce({ data: { "c.apagar": true }, error: null });
    expect(await lerPermissoesReais("org-3")).toBeNull();
    expect(await lerPermissoesReais("org-3")).toEqual(new Set(["c.apagar"]));
  });
  it("sem fn_cat_pode_varios na base, um fn_cat_pode por código (e não volta a tentar o pedido só)", async () => {
    m.rpc.mockImplementation(async (nome: string, a: { p_perm?: string }) =>
      nome === "fn_cat_pode_varios" ? { data: null, error: { code: "PGRST202", message: "sem a função" } } : { data: a.p_perm === "a.ver", error: null });
    expect(await lerPermissoesReais("org-4")).toEqual(new Set(["a.ver"]));
    expect(m.rpc.mock.calls.map((c) => c[0])).toEqual(["fn_cat_pode_varios", "fn_cat_pode", "fn_cat_pode", "fn_cat_pode"]);
    m.rpc.mockClear();
    await lerPermissoesReais("org-5");
    expect(m.rpc.mock.calls.map((c) => c[0])).toEqual(["fn_cat_pode", "fn_cat_pode", "fn_cat_pode"]);
  });
});
