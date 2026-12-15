// BMG-Services (fase 0): o menu por empresa. Mapas de módulos como os do protótipo (MODS: BMGest, BM24, BMClean), com o
// administrador (todas as permissões): o menu mostra só os módulos ligados; as permissões continuam a decidir dentro deles.
// E a guarda das rotas (rotaBloqueada): um caminho de um módulo desligado é recusado; /home e rotas fora do menu nunca.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AppSidebar } from "@/components/AppSidebar";
import { CONTEXTO_VAZIO, OrgContextoContext } from "@/hooks/useOrgContexto";
import type { MapaModulos } from "@/lib/modulosOrg";
import { menuSections } from "./menuConfig";
import { rotaBloqueada } from "./modulosMenu";

const estado = vi.hoisted(() => ({ todas: true, permissoes: new Set<string>() }));

vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    hasPermission: (p: string) => estado.todas || estado.permissoes.has(p),
    hasAnyPermission: (L: string[]) => estado.todas || L.some((p) => estado.permissoes.has(p)),
    loading: false,
  }),
}));
vi.mock("@/hooks/usePermissionScope", () => ({ usePermissionScope: () => ({ anewRoleCode: "super_admin" }) }));
vi.mock("@/contexts/SidebarContext", () => ({
  useSidebarExpand: () => ({ openSectionId: null, setOpenSectionId: vi.fn(), closeSubmenu: vi.fn(), isManuallyClosedRef: { current: false } }),
}));
vi.mock("@/hooks/useSidebarAlertCounts", () => ({ useSidebarAlertCounts: () => ({ sectionCounts: {} }) }));
vi.mock("@/contexts/CompanyContext", async (orig) => ({
  ...(await orig<typeof import("@/contexts/CompanyContext")>()),
  useCompany: () => ({ activeCompany: { id: "org-bmg", name: "BMGest" } }),
}));
vi.mock("@/components/inventory/ui/useInventoryCounters", () => ({ useInventoryCounters: () => () => null }));
vi.mock("@/hooks/pessoas/useNegociosAtivos", () => ({ useNegociosAtivos: () => ({ ativo: true, momentoGanho: null, isLoading: false, isError: false }) }));
vi.mock("@/components/frota/useContadoresFrota", () => ({
  DICA_CONTADOR_FROTA: { hoje: "", viaturas: "", ocorrencias: "", manutencao: "" },
  TOM_CONTADOR_FROTA: { hoje: "bad", viaturas: "default", ocorrencias: "warn", manutencao: "warn" },
  useContadoresFrota: () => () => null,
}));

const TOPO = ["home", "dashboard", "atividades", "operacao", "equipas-obra", "cerebro", "controlo-gestao", "tecnicos"];
const GRUPOS = menuSections.map((s) => s.id);

/** Um mapa como o que a semente BMG grava: liga os indicados e desliga explicitamente todos os outros que já existem. */
function mapa(topo: string[], grupos: string[], bmg: string[] = ["bmg_edificios"]): MapaModulos {
  const m: Record<string, boolean> = {};
  for (const id of [...TOPO, ...GRUPOS]) m[id] = topo.includes(id) || grupos.includes(id);
  for (const k of bmg) m[k] = true;
  return m;
}

/** As chaves por item do funil de obra da Mudelar (menuConfig + ROTAS_COM_MODULO), que a semente BMG desliga. */
const OBRA_MUDELAR = ["negocios", "orcamentos", "propostas", "venda-direta", "contratos-cliente", "encomendas-cliente", "modelos-contrato", "modelos-orcamento", "modelos-proposta"];
const semObra = (m: MapaModulos): MapaModulos => ({ ...m, ...Object.fromEntries(OBRA_MUDELAR.map((k) => [k, false])) });

// Os MODS do protótipo (j13.js), com as chaves do menuConfig.
const BMGEST = semObra(mapa(["home", "dashboard", "atividades", "cerebro", "controlo-gestao"], ["catalogo", "crm", "marketing", "inventory", "rh-exemplo", "users", "settings"]));
const BMCLEAN = semObra(mapa(["home", "atividades"], ["inventory", "rh-exemplo", "rh-exemplo-eu"]));
const BM24 = semObra(mapa(["home", "atividades"], ["inventory", "frota", "rh-exemplo", "rh-exemplo-eu"]));

function menuVisivel(): { topo: string[]; grupos: string[] } {
  const nav = document.querySelector("[data-app-sidebar] nav");
  if (!nav) throw new Error("sem menu");
  const [topo, grupos] = Array.from(nav.querySelectorAll(":scope > ul"));
  return {
    topo: Array.from(topo?.querySelectorAll(":scope > li > button") ?? []).map((b) => b.getAttribute("data-rota") ?? ""),
    grupos: Array.from(grupos?.querySelectorAll(":scope > li > button") ?? []).map((b) => b.textContent?.trim() ?? ""),
  };
}

function montar(modulos: MapaModulos, permissoes?: string[]) {
  estado.todas = !permissoes;
  estado.permissoes = new Set(permissoes ?? []);
  render(
    <LanguageProvider>
      <OrgContextoContext.Provider value={{ ...CONTEXTO_VAZIO, tema: "bmg", modulos }}>
        <MemoryRouter initialEntries={["/home"]}>
          <AppSidebar userName="Teste" userRole="Teste" />
        </MemoryRouter>
      </OrgContextoContext.Provider>
    </LanguageProvider>,
  );
  return menuVisivel();
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("language", "pt");
});
afterEach(cleanup);

describe("menu por empresa (administrador)", () => {
  it("BMGest: o topo e os grupos da sede", () => {
    expect(montar(BMGEST)).toEqual({
      topo: ["/home", "/dashboard", "/atividades", "/cerebro", "/controlo-gestao"],
      grupos: ["Catálogo e custos", "CRM", "Marketing", "Inventário", "Edifícios", "Recursos Humanos", "Utilizadores", "Definições"],
    });
  });

  it("BMClean: Hoje, Atividades, Inventário e RH", () => {
    expect(montar(BMCLEAN)).toEqual({
      topo: ["/home", "/atividades"],
      grupos: ["Inventário", "Edifícios", "Recursos Humanos", "A minha área"],
    });
  });

  it("BM24: como a BMClean, com a Frota", () => {
    expect(montar(BM24)).toEqual({
      topo: ["/home", "/atividades"],
      grupos: ["Inventário", "Frota", "Edifícios", "Recursos Humanos", "A minha área"],
    });
  });

  it("as permissões continuam a contar dentro dos módulos ligados (técnico na BM24)", () => {
    const tecnico = ["hr.ausencias.pedir", "fleet.self", "scheduling.items.view", "negocios.obra.executar"];
    expect(montar(BM24, tecnico)).toEqual({
      topo: ["/home", "/atividades"],
      grupos: ["Frota", "A minha área"],
    });
  });

  it("BMGest: o CRM fica sem Negócios e as Definições sem os modelos do funil de obra", () => {
    window.localStorage.setItem("olyvia-menu-grupos-abertos", JSON.stringify(["crm", "settings"]));
    montar(BMGEST);
    const rotas = Array.from(document.querySelectorAll("[data-app-sidebar] nav [data-rota]")).map((b) => b.getAttribute("data-rota"));
    expect(rotas).toContain("/pessoas");
    expect(rotas).toContain("/settings");
    for (const r of ["/negocios", "/contract-templates", "/quote-templates", "/proposal-templates", "/quote-models"]) expect(rotas).not.toContain(r);
  });

  it("um mapa só com bmg_* não esconde nada do que já existe (fase 1: só acrescenta Edifícios)", () => {
    const tudo = montar({ bmg_edificios: true });
    cleanup();
    expect(montar({})).toEqual({ ...tudo, grupos: tudo.grupos.filter((g) => g !== "Edifícios") });
    expect(tudo.grupos).toContain("Edifícios");
  });
});

describe("rotaBloqueada (guarda das rotas)", () => {
  it("mapa vazio: nada se bloqueia", () => {
    for (const r of ["/frota/hoje", "/negocios", "/inventory/novo/existencias", "/controlo-gestao", "/rh-exemplo/pessoas/1"]) {
      expect(rotaBloqueada(r, {})).toBeNull();
    }
  });

  it("módulos desligados: devolve o nome do módulo", () => {
    expect(rotaBloqueada("/frota/hoje", BMCLEAN)).toBe("sidebar.frota");
    expect(rotaBloqueada("/frota/viaturas/abc", BMGEST)).toBe("sidebar.frota");
    expect(rotaBloqueada("/controlo-gestao", BMCLEAN)).toBe("sidebar.controloGestao");
    expect(rotaBloqueada("/pessoas/123", BMCLEAN)).toBe("sidebar.crm");
  });

  it("módulos ligados abrem", () => {
    expect(rotaBloqueada("/frota/hoje", BM24)).toBeNull();
    expect(rotaBloqueada("/inventory/novo/existencias", BMCLEAN)).toBeNull();
    expect(rotaBloqueada("/stocks", BMCLEAN)).toBeNull();
    expect(rotaBloqueada("/rh-exemplo/pessoas/1", BMCLEAN)).toBeNull();
  });

  it("/home, a raiz e rotas fora do menu nunca se bloqueiam", () => {
    const tudoDesligado = mapa([], []);
    expect(rotaBloqueada("/home", tudoDesligado)).toBeNull();
    expect(rotaBloqueada("/home/", tudoDesligado)).toBeNull();
    expect(rotaBloqueada("/", tudoDesligado)).toBeNull();
    expect(rotaBloqueada("/notifications", tudoDesligado)).toBeNull();
  });

  it("o prefixo mais específico decide: a área «Eu» e o RH partilham /rh-exemplo/documentos", () => {
    const soEu = mapa(["home"], ["rh-exemplo-eu"]);
    expect(rotaBloqueada("/rh-exemplo/documentos", soEu)).toBeNull();
    expect(rotaBloqueada("/rh-exemplo/documentos/modelos", soEu)).toBe("sidebar.rhExemploModulo");
  });

  it("/negocios é do CRM (módulo negocios) e das Operações: basta um ligado", () => {
    expect(rotaBloqueada("/negocios", {})).toBeNull();
    expect(rotaBloqueada("/negocios", { negocios: false })).toBeNull(); // as Operações continuam ligadas
    expect(rotaBloqueada("/negocios", { negocios: false, operacao: false })).toBe("sidebar.negociosEmylia");
    expect(rotaBloqueada("/negocios", BMGEST)).not.toBeNull();
  });

  it("funil de obra da Mudelar desligado nas BMG, o resto do CRM e do Inventário não", () => {
    expect(rotaBloqueada("/pessoas", BMGEST)).toBeNull();
    expect(rotaBloqueada("/quotes", BMGEST)).toBe("sidebar.quotes");
    expect(rotaBloqueada("/proposals/1", BMGEST)).toBe("sidebar.proposals");
    expect(rotaBloqueada("/direct-sales", BMGEST)).toBe("sidebar.directSales");
    expect(rotaBloqueada("/client-contracts", BMGEST)).toBe("sidebar.contracts");
    expect(rotaBloqueada("/client-orders", BMCLEAN)).toBe("sidebar.inventoryClientOrders");
    expect(rotaBloqueada("/contract-templates", BMGEST)).toBe("sidebar.contractTemplates");
    expect(rotaBloqueada("/settings", BMGEST)).toBeNull();
    expect(rotaBloqueada("/stocks", BMCLEAN)).toBeNull();
    // Mudelar (mapa vazio): tudo abre
    for (const r of ["/quotes", "/proposals", "/client-contracts", "/client-orders", "/pipeline", "/contract-templates"]) expect(rotaBloqueada(r, {})).toBeNull();
  });
});
