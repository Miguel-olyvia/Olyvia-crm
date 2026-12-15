// 15/12 (BMG-Services, fase 0): o menu da Mudelar (e de qualquer organização sem módulos configurados) fica EXATAMENTE como hoje.
// Criado ANTES de mexer em menuConfig/AppSidebar: o snapshot é o menu de hoje, com três conjuntos de permissões (administrador,
// comercial e técnico de obra). Depois do filtro por módulo da empresa, este teste tem de continuar a passar sem mudar nada.
// O AppSidebar real é montado com todos os grupos abertos (localStorage), por isso o snapshot apanha também os itens de cada grupo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AppSidebar } from "@/components/AppSidebar";
import { menuSections, PERMISSOES_RH_EU } from "./menuConfig";
import { ROLES_EXEMPLO } from "@/components/utilizadores-perfis/catalogoExemplo";
import { CODIGO_BASE, PERMS_PAPEL, type PermNeg } from "@/emylia/permissoes";

const estado = vi.hoisted(() => ({ todas: false, permissoes: new Set<string>(), papel: null as string | null }));

vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    hasPermission: (p: string) => estado.todas || estado.permissoes.has(p),
    hasAnyPermission: (L: string[]) => estado.todas || L.some((p) => estado.permissoes.has(p)),
    loading: false,
  }),
}));
vi.mock("@/hooks/usePermissionScope", () => ({ usePermissionScope: () => ({ anewRoleCode: estado.papel }) }));
vi.mock("@/contexts/SidebarContext", () => ({
  useSidebarExpand: () => ({ openSectionId: null, setOpenSectionId: vi.fn(), closeSubmenu: vi.fn(), isManuallyClosedRef: { current: false } }),
}));
vi.mock("@/hooks/useSidebarAlertCounts", () => ({ useSidebarAlertCounts: () => ({ sectionCounts: {} }) }));
vi.mock("@/contexts/CompanyContext", async (orig) => ({
  ...(await orig<typeof import("@/contexts/CompanyContext")>()),
  useCompany: () => ({ activeCompany: { id: "org-mudelar", name: "Mudelar" } }),
}));
vi.mock("@/components/inventory/ui/useInventoryCounters", () => ({ useInventoryCounters: () => () => null }));
vi.mock("@/hooks/pessoas/useNegociosAtivos", () => ({ useNegociosAtivos: () => ({ ativo: true, momentoGanho: null, isLoading: false, isError: false }) }));
vi.mock("@/components/frota/useContadoresFrota", () => ({
  DICA_CONTADOR_FROTA: { hoje: "", viaturas: "", ocorrencias: "", manutencao: "" },
  TOM_CONTADOR_FROTA: { hoje: "bad", viaturas: "default", ocorrencias: "warn", manutencao: "warn" },
  useContadoresFrota: () => () => null,
}));

/** O comercial: o papel de exemplo do editor de perfis, com as permissões do Negócio do papel comercial (emylia/permissoes). */
const COMERCIAL = [
  ...(ROLES_EXEMPLO.find((r) => r.codigo === "comercial")?.permissoes ?? []),
  ...PERMS_PAPEL.comercial.filter((p): p is PermNeg => p !== "*").map((p) => CODIGO_BASE[p]),
  "pessoas.view", "pessoas.edit",
];
/** O técnico de obra: as do papel técnico (emylia/permissoes) e as da própria pessoa no RH («Eu»). */
const TECNICO = [
  ...PERMS_PAPEL.tecnico.filter((p): p is PermNeg => p !== "*").map((p) => CODIGO_BASE[p]),
  ...Object.values(PERMISSOES_RH_EU).flat(),
];

/** O menu visível, de cima para baixo: entradas de topo, grupos (nome e destino direto) e os itens de cada grupo aberto. */
function menuVisivel(): string[] {
  const nav = document.querySelector("[data-app-sidebar] nav");
  if (!nav) throw new Error("sem menu");
  const [topo, grupos] = Array.from(nav.querySelectorAll(":scope > ul"));
  const linhas: string[] = [];
  topo?.querySelectorAll(":scope > li > button").forEach((b) => linhas.push(`topo ${b.getAttribute("data-rota")}`));
  grupos?.querySelectorAll(":scope > li").forEach((li) => {
    const cab = li.querySelector(":scope > button");
    const direto = cab?.getAttribute("data-rota");
    linhas.push(`grupo ${cab?.textContent?.trim()}${direto ? ` -> ${direto}` : ""}`);
    li.querySelectorAll(":scope > div [data-rota]").forEach((b) => linhas.push(`  item ${b.getAttribute("data-rota")}`));
  });
  return linhas;
}

function montar(perfil: { todas?: boolean; permissoes?: string[]; papel?: string | null }) {
  estado.todas = !!perfil.todas;
  estado.permissoes = new Set(perfil.permissoes ?? []);
  estado.papel = perfil.papel ?? null;
  render(
    <LanguageProvider>
      <MemoryRouter initialEntries={["/home"]}>
        <AppSidebar userName="Teste" userRole="Teste" />
      </MemoryRouter>
    </LanguageProvider>,
  );
  return menuVisivel();
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("language", "pt");
  // Todos os grupos abertos, para os itens entrarem no snapshot.
  window.localStorage.setItem("olyvia-menu-grupos-abertos", JSON.stringify(menuSections.map((s) => s.id)));
});
afterEach(cleanup);

describe("menu da Mudelar (sem módulos da empresa): igual a hoje", () => {
  it("administrador (todas as permissões, super_admin)", () => {
    expect(montar({ todas: true, papel: "super_admin" })).toMatchSnapshot();
  });
  it("comercial", () => {
    expect(montar({ permissoes: COMERCIAL })).toMatchSnapshot();
  });
  it("técnico de obra", () => {
    expect(montar({ permissoes: TECNICO })).toMatchSnapshot();
  });
});
