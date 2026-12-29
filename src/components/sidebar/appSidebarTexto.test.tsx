// 4/12/2026 (Rúben: «o menu deixa de ter só icons, fica também com texto»; «nada de overlays»; «a Mudelar fica por default a empresa
// escolhida ao dar login»). O menu lateral mostra o nome de cada entrada; as secções abrem-se no próprio menu (sem painel por cima);
// o que se abre à mão fica guardado; «Equipas de obra» aparece a quem a rota deixa entrar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AppSidebar } from "@/components/AppSidebar";
import { empresaPorOmissao } from "@/contexts/CompanyContext";

const estado = vi.hoisted(() => ({ permissoes: new Set<string>() }));

vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    hasPermission: (p: string) => estado.permissoes.has(p),
    hasAnyPermission: (L: string[]) => L.some((p) => estado.permissoes.has(p)),
    loading: false,
  }),
}));
vi.mock("@/hooks/usePermissionScope", () => ({ usePermissionScope: () => ({ anewRoleCode: null }) }));
vi.mock("@/contexts/SidebarContext", () => ({
  useSidebarExpand: () => ({ openSectionId: null, setOpenSectionId: vi.fn(), closeSubmenu: vi.fn(), isManuallyClosedRef: { current: false } }),
}));
vi.mock("@/hooks/useSidebarAlertCounts", () => ({ useSidebarAlertCounts: () => ({ sectionCounts: {} }) }));
vi.mock("@/contexts/CompanyContext", async (orig) => ({
  ...(await orig<typeof import("@/contexts/CompanyContext")>()),
  useCompany: () => ({ activeCompany: null }),
}));
vi.mock("@/components/inventory/ui/useInventoryCounters", () => ({ useInventoryCounters: () => () => null }));
vi.mock("@/hooks/pessoas/useNegociosAtivos", () => ({ useNegociosAtivos: () => ({ ativo: true, momentoGanho: null, isLoading: false, isError: false }) }));
vi.mock("@/components/frota/useContadoresFrota", () => ({
  DICA_CONTADOR_FROTA: { hoje: "", viaturas: "", ocorrencias: "", manutencao: "" },
  TOM_CONTADOR_FROTA: { hoje: "bad", viaturas: "default", ocorrencias: "warn", manutencao: "warn" },
  useContadoresFrota: () => () => null,
}));

function montar(permissoes: string[], rota = "/home") {
  estado.permissoes = new Set(permissoes);
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[rota]}>
        <AppSidebar userName="Teste" userRole="Admin" />
      </MemoryRouter>
    </LanguageProvider>,
  );
}
const menu = () => screen.getByRole("navigation", { name: "Menu principal" });

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("language", "pt");
});
afterEach(cleanup);

describe("menu lateral com texto", () => {
  it("cada entrada mostra o nome (não só o ícone) e a página atual fica marcada", () => {
    montar(["negocios.obra.planear", "pessoas.view"], "/home");
    const hoje = within(menu()).getByRole("button", { name: "Hoje" });
    expect(hoje).toHaveAttribute("aria-current", "page");
    expect(within(menu()).getByRole("button", { name: "Operações" })).not.toHaveAttribute("aria-current");
    expect(within(menu()).getByRole("button", { name: "Equipas de obra" })).toBeInTheDocument();
  });

  it("«Equipas de obra» aparece com uma das permissões da rota e some sem nenhuma", () => {
    montar(["users.create"]);
    expect(within(menu()).queryByRole("button", { name: "Equipas de obra" })).toBeInTheDocument();
    cleanup();
    montar(["pessoas.view"]);
    expect(within(menu()).queryByRole("button", { name: "Equipas de obra" })).toBeNull();
  });

  it("uma secção abre no próprio menu (sem painel fixo por cima) e fica aberta neste browser", () => {
    montar(["services.view"], "/home");
    const catalogo = within(menu()).getByRole("button", { name: /Catálogo e custos/ });
    expect(catalogo).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Produtos" })).toBeNull();
    act(() => { fireEvent.click(catalogo); });
    expect(catalogo).toHaveAttribute("aria-expanded", "true");
    const lista = document.getElementById(catalogo.getAttribute("aria-controls")!)!;
    expect(lista.closest("[data-app-sidebar]")).not.toBeNull();
    expect(within(lista).getAllByRole("button").length).toBeGreaterThan(0);
    // nada do menu fica em posição fixa fora da coluna (o painel de antes era `fixed left-16`)
    expect(document.querySelector(".left-16")).toBeNull();
    expect(JSON.parse(window.localStorage.getItem("olyvia-menu-grupos-abertos")!)).toContain("catalogo");
    cleanup();
    montar(["services.view"], "/home");
    expect(within(menu()).getByRole("button", { name: /Catálogo e custos/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("a secção da página atual abre sozinha", () => {
    montar(["services.view"], "/catalogo/produtos");
    expect(within(menu()).getByRole("button", { name: /Catálogo e custos/ })).toHaveAttribute("aria-expanded", "true");
  });
});

describe("a empresa por omissão ao entrar", () => {
  it("é a BMG Services quando a conta a tem, mesmo que também tenha a Mudelar", () => {
    const L = [{ id: "a", name: "BM24 Beta" }, { id: "b", name: "Mudelar" }, { id: "c", name: "BMG Services Beta" }];
    expect(empresaPorOmissao(L)?.id).toBe("c");
  });
  it("sem a BMG Services, é a Mudelar quando a conta a tem; senão nenhuma (fica a primeira, como antes)", () => {
    const L = [{ id: "a", name: "Grupo BMLar" }, { id: "b", name: "Mudelar" }, { id: "c", name: "BM24" }];
    expect(empresaPorOmissao(L)?.id).toBe("b");
    expect(empresaPorOmissao([{ id: "x", name: "nike" }])).toBeNull();
    expect(empresaPorOmissao([])).toBeNull();
  });
});
