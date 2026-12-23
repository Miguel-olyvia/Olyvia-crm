/**
 * P2.a regression tests — PermissionsContext now uses get_user_context RPC.
 *
 * Guarantees:
 *  - Single rpc('get_user_context') call replaces the legacy 5-query chain.
 *  - Public API (permissions, isSystemAdmin, hasPermission, hasAnyPermission,
 *    hasModuleAccess, refreshPermissions, loading) returns the SAME shape and
 *    values as the legacy implementation for the same inputs.
 *  - System admin identity is separate from explicit permissions.
 *  - RPC error → fail-closed (empty permissions, no crash).
 *  - No membership → fail-closed (empty permissions).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// ---- Mocks ----
const rpcMock = vi.fn();
const getSessionMock = vi.fn();

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: (...a: any[]) => getSessionMock(...a),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    rpc: (...a: any[]) => rpcMock(...a),
    from: vi.fn(),
  },
}));

// CompanyContext is a hard dependency of PermissionsContext.
const useCompanyMock = vi.fn();
vi.mock("@/contexts/CompanyContext", () => ({
  useCompany: () => useCompanyMock(),
}));

import { PermissionsProvider, usePermissions } from "@/contexts/PermissionsContext";
import { deixarDeVerComo, verComo } from "@/lib/verComo";
import { permissionLabel, registerPermissionNames } from "@/components/inventory/ui/permissionReason";

// 18/11/2026: o provider lê o catálogo anew_permissions (nomes dos avisos) por react-query, por isso precisa do QueryClientProvider,
// como em App.tsx. Um cliente novo por teste, sem repetições.
let queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <PermissionsProvider>{children}</PermissionsProvider>
  </QueryClientProvider>
);

// Use a unique session.user.id per test so the module-level cache key never collides.
let testCounter = 0;

beforeEach(() => {
  rpcMock.mockReset();
  getSessionMock.mockReset();
  testCounter += 1;
  getSessionMock.mockResolvedValue({
    data: { session: { user: { id: `auth-user-${testCounter}` } } },
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("PermissionsContext (P2.a — RPC-backed)", () => {
  it("calls get_user_context exactly once on mount for a non-admin user", async () => {
    useCompanyMock.mockReturnValue({
      activeCompany: { id: "org-1" },
      userType: "member",
    });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: false,
        org_ids: ["org-1"],
        memberships: [{ organization_id: "org-1", role_id: "role-1", role_code: "org_editor" }],
        permissions: ["products.view", "products.edit"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("get_user_context");
    expect(result.current.permissions).toEqual(["products.view", "products.edit"]);
    expect(result.current.isSystemAdmin).toBe(false);
  });

  it("hasPermission resolves base codes AND aliases (e.g. products.edit ↔ products.update)", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: false,
        org_ids: ["org-1"],
        memberships: [],
        permissions: ["products.edit"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.hasPermission("products.edit")).toBe(true);
    expect(result.current.hasPermission("products.update")).toBe(true); // alias
    expect(result.current.hasPermission("products.delete")).toBe(false);
  });

  it("hasAnyPermission returns true when at least one matches", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: false,
        org_ids: ["org-1"],
        memberships: [],
        permissions: ["leads.view"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.hasAnyPermission(["deals.view", "leads.view"])).toBe(true);
    expect(result.current.hasAnyPermission(["deals.view", "deals.create"])).toBe(false);
  });

  it("hasModuleAccess returns true when any permission starts with the module prefix", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: false,
        org_ids: ["org-1"],
        memberships: [],
        permissions: ["catalog.products.view"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.hasModuleAccess("catalog")).toBe(true);
    expect(result.current.hasModuleAccess("contracts")).toBe(false);
  });

  it("system_admin keeps explicit platform permissions without wildcard bypass", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "system_admin" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: true,
        org_ids: [],
        memberships: [],
        permissions: ["platform.dashboard.view"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.isSystemAdmin).toBe(true);
    expect(result.current.permissions).toEqual(["platform.dashboard.view"]);
    expect(result.current.hasPermission("platform.dashboard.view")).toBe(true);
    expect(result.current.hasPermission("leads.view")).toBe(false);
    expect(result.current.hasAnyPermission(["leads.view", "contacts.view"])).toBe(false);
  });

  it("is_system_admin from RPC identifies the role but does not bypass permissions", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: true,
        org_ids: [],
        memberships: [],
        permissions: ["platform.users.view"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.permissions).toEqual(["platform.users.view"]);
    expect(result.current.hasPermission("platform.users.view")).toBe(true);
    expect(result.current.hasPermission("rls.bypass")).toBe(false);
  });

  it("rejects an unexpected wildcard and fails closed", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "system_admin" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: true,
        org_ids: [],
        memberships: [],
        permissions: ["*"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.permissions).toEqual([]);
    expect(result.current.hasPermission("platform.dashboard.view")).toBe(false);
  });

  it("RPC error → fail-closed (empty permissions, no crash)", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.permissions).toEqual([]);
    expect(result.current.hasPermission("products.view")).toBe(false);
    errSpy.mockRestore();
  });

  it("no business_user_id → fail-closed", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({
      data: { business_user_id: null, is_system_admin: false, org_ids: [], memberships: [], permissions: [] },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.permissions).toEqual([]);
    expect(result.current.hasPermission("anything")).toBe(false);
  });

  it("refreshPermissions clears cache and re-invokes the RPC", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: false,
        org_ids: ["org-1"],
        memberships: [],
        permissions: ["a.view"],
      },
      error: null,
    });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(rpcMock).toHaveBeenCalledTimes(1);

    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: false,
        org_ids: ["org-1"],
        memberships: [],
        permissions: ["a.view", "b.edit"],
      },
      error: null,
    });

    act(() => result.current.refreshPermissions());
    await waitFor(() => expect(result.current.permissions).toEqual(["a.view", "b.edit"]));
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it("does NOT hit anew_users / anew_hierarchy / anew_memberships / anew_role_permissions directly", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({
      data: {
        business_user_id: "biz-1",
        is_system_admin: false,
        org_ids: ["org-1"],
        memberships: [],
        permissions: ["x.view"],
      },
      error: null,
    });
    const fromSpy = vi.fn();
    const { supabase } = await import("@/integrations/supabase/client");
    (supabase as any).from = fromSpy;

    renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(rpcMock).toHaveBeenCalled());

    // 18/11/2026: a única leitura direta permitida é o catálogo anew_permissions (nomes dos avisos de «sem permissão»).
    const tabelas = fromSpy.mock.calls.map((c) => c[0]);
    for (const t of ["anew_users", "anew_hierarchy", "anew_memberships", "anew_roles", "anew_role_permissions"]) {
      expect(tabelas).not.toContain(t);
    }
    expect(tabelas.every((t) => t === "anew_permissions")).toBe(true);
  });
});

// ---- 18/11/2026: nomes das permissões (anew_permissions) para os avisos de «sem permissão» ----
describe("PermissionsContext — nomes do catálogo para os motivos", () => {
  afterEach(() => registerPermissionNames([]));

  const comCatalogo = async (resposta: { data: unknown; error: unknown }) => {
    const order = vi.fn().mockResolvedValue(resposta);
    const select = vi.fn(() => ({ order }));
    const fromSpy = vi.fn(() => ({ select }));
    const { supabase } = await import("@/integrations/supabase/client");
    (supabase as any).from = fromSpy;
    return { fromSpy, select, order };
  };

  it("lê anew_permissions (select *, por display_order), regista os nomes e muda a identidade de hasPermission", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({ data: { business_user_id: "biz-1", is_system_admin: false, permissions: [] }, error: null });
    // O catálogo só responde depois de as permissões estarem carregadas, para ver o re-render que a chegada dos nomes provoca.
    let responder: (v: { data: unknown; error: unknown }) => void = () => {};
    const { fromSpy, select, order } = await comCatalogo({ data: [], error: null });
    order.mockReturnValue(new Promise((r) => { responder = r; }));

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() => expect(order).toHaveBeenCalled());
    const antes = result.current.hasPermission;
    expect(permissionLabel("inventory.edit")).toBe("Editar inventário (inventory.edit)");

    await act(async () => { responder({ data: [{ code: "inventory.edit", name: "Editar registos de inventário" }], error: null }); });
    await waitFor(() => expect(result.current.hasPermission).not.toBe(antes));
    expect(permissionLabel("inventory.edit")).toBe("Editar registos de inventário (inventory.edit)");
    expect(fromSpy).toHaveBeenCalledWith("anew_permissions");
    expect(select).toHaveBeenCalledWith("*");
    expect(order).toHaveBeenCalledWith("display_order");
  });

  it("falha na leitura: silêncio, ficam os nomes estáticos", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({ data: { business_user_id: "biz-1", is_system_admin: false, permissions: [] }, error: null });
    const { order } = await comCatalogo({ data: null, error: new Error("rede") });

    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await waitFor(() => expect(order).toHaveBeenCalled());
    expect(permissionLabel("inventory.edit")).toBe("Editar inventário (inventory.edit)");
  });

  it("sem sessão (userType vazio) não lê o catálogo", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: null, userType: "" });
    const { fromSpy } = await comCatalogo({ data: [], error: null });
    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fromSpy).not.toHaveBeenCalled();
  });
});

// ---- Releitura silenciosa ao voltar à janela (visibilitychange / focus) ----
describe("PermissionsContext — releitura ao voltar à janela", () => {
  const ctxCom = (permissions: string[]) => ({
    data: { business_user_id: "biz-1", is_system_admin: false, org_ids: ["org-1"], memberships: [], permissions },
    error: null,
  });
  const realNow = Date.now.bind(Date);
  let avanco = 0;

  beforeEach(() => {
    avanco = 0;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + avanco);
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const voltarAJanela = (evento: "visibilitychange" | "focus") =>
    act(() => {
      if (evento === "focus") window.dispatchEvent(new Event("focus"));
      else document.dispatchEvent(new Event("visibilitychange"));
    });

  it.each(["visibilitychange", "focus"] as const)(
    "%s depois de 30 s volta a chamar get_user_context e hasPermission reflete a permissão nova",
    async (evento) => {
      rpcMock.mockResolvedValue(ctxCom(["a.view"]));
      const { result } = renderHook(() => usePermissions(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(rpcMock).toHaveBeenCalledTimes(1);
      expect(result.current.hasPermission("b.edit")).toBe(false);

      rpcMock.mockResolvedValue(ctxCom(["a.view", "b.edit"]));
      avanco = 31_000;
      voltarAJanela(evento);

      await waitFor(() => expect(result.current.hasPermission("b.edit")).toBe(true));
      expect(rpcMock).toHaveBeenCalledTimes(2);
    },
  );

  it("dentro de 30 s não volta a chamar (nem com os dois eventos seguidos)", async () => {
    rpcMock.mockResolvedValue(ctxCom(["a.view"]));
    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    avanco = 29_000;
    voltarAJanela("visibilitychange");
    voltarAJanela("focus");
    await act(async () => { await Promise.resolve(); });
    expect(rpcMock).toHaveBeenCalledTimes(1);

    // Passados os 30 s, os dois eventos seguidos só dão uma releitura.
    avanco = 31_000;
    voltarAJanela("visibilitychange");
    voltarAJanela("focus");
    await waitFor(() => expect(rpcMock).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it("a releitura não põe loading a true e não substitui o estado se nada mudou", async () => {
    rpcMock.mockResolvedValue(ctxCom(["a.view"]));
    const loadings: boolean[] = [];
    const { result } = renderHook(() => {
      const v = usePermissions();
      loadings.push(v.loading);
      return v;
    }, { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const antes = result.current.permissions;
    loadings.length = 0;

    avanco = 31_000;
    voltarAJanela("focus");
    await waitFor(() => expect(rpcMock).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });

    expect(loadings).not.toContain(true);
    expect(result.current.permissions).toBe(antes); // mesma referência: sem re-render escusado

    rpcMock.mockResolvedValue(ctxCom(["a.view", "c.delete"]));
    avanco = 62_000;
    voltarAJanela("visibilitychange");
    await waitFor(() => expect(result.current.permissions).toEqual(["a.view", "c.delete"]));
    expect(loadings).not.toContain(true);
  });

  it("refreshPermissionsSilently relê sem cache e sem loading (sem esperar 30 s)", async () => {
    rpcMock.mockResolvedValue(ctxCom(["a.view"]));
    const loadings: boolean[] = [];
    const { result } = renderHook(() => {
      const v = usePermissions();
      loadings.push(v.loading);
      return v;
    }, { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    loadings.length = 0;

    rpcMock.mockResolvedValue(ctxCom(["a.view", "b.edit"]));
    act(() => result.current.refreshPermissionsSilently());
    await waitFor(() => expect(result.current.hasPermission("b.edit")).toBe(true));
    expect(rpcMock).toHaveBeenCalledTimes(2);
    expect(loadings).not.toContain(true);
  });

  it("um erro na releitura em segundo plano mantém as permissões atuais", async () => {
    rpcMock.mockResolvedValue(ctxCom(["a.view"]));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    rpcMock.mockResolvedValue({ data: null, error: { message: "rede" } });
    avanco = 31_000;
    voltarAJanela("focus");
    await waitFor(() => expect(errSpy).toHaveBeenCalled());
    expect(result.current.hasPermission("a.view")).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it("sem sessão não chama a RPC ao voltar à janela", async () => {
    rpcMock.mockResolvedValue(ctxCom(["a.view"]));
    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    getSessionMock.mockResolvedValue({ data: { session: null } });
    avanco = 31_000;
    voltarAJanela("focus");
    await waitFor(() => expect(getSessionMock).toHaveBeenCalledTimes(2));
    await act(async () => { await Promise.resolve(); });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(result.current.hasPermission("a.view")).toBe(true);
  });

  it("remove os listeners ao desmontar", async () => {
    rpcMock.mockResolvedValue(ctxCom(["a.view"]));
    const { result, unmount } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    unmount();

    avanco = 31_000;
    voltarAJanela("visibilitychange");
    voltarAJanela("focus");
    await act(async () => { await Promise.resolve(); });
    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });
});

describe("PermissionsContext: «Ver como» (23/12/2026)", () => {
  afterEach(() => act(() => deixarDeVerComo()));

  it("enquanto se vê como outra pessoa contam as permissões dela; ao sair voltam as de quem entrou", async () => {
    useCompanyMock.mockReturnValue({ activeCompany: { id: "org-1" }, userType: "member" });
    rpcMock.mockResolvedValue({ data: { business_user_id: "biz-1", is_system_admin: true, org_ids: ["org-1"], memberships: [], permissions: ["products.view", "users.create"] }, error: null });
    const { result } = renderHook(() => usePermissions(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => verComo({ id: "u2", nome: "Ana Exemplo", papel: "Comercial", empresaId: "org-1", permissoes: ["leads.view"], administrador: false, escopo: null }));
    expect([result.current.hasPermission("leads.view"), result.current.hasPermission("users.create"), result.current.hasAnyPermission(["products.view"]), result.current.hasModuleAccess("products"), result.current.isSystemAdmin]).toEqual([true, false, false, false, false]);
    expect(result.current.permissions).toEqual(["leads.view"]);

    act(() => deixarDeVerComo());
    expect([result.current.hasPermission("leads.view"), result.current.hasPermission("users.create"), result.current.isSystemAdmin]).toEqual([false, true, true]);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });
});
