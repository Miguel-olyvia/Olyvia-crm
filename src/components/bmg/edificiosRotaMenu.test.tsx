// BMG-Services (fase 1): o módulo Edifícios por empresa. O grupo do menu só aparece com bmg_edificios ligado; as rotas /edificios/*
// só abrem com o módulo ligado (na Mudelar, mapa vazio, voltam a /home sem montar a página); e as permissões bmg.* só entram no
// editor de Perfis nas empresas com módulos bmg_*.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { CONTEXTO_VAZIO, type OrgContexto } from "@/hooks/useOrgContexto";
import { menuSections } from "@/components/sidebar/menuConfig";
import { itemNoMapa, rotaBloqueada, seccaoNoMapa } from "@/components/sidebar/modulosMenu";
import { permissoesDoMenu } from "@/components/utilizadores-perfis/rolesReais";
import { GuardaModuloBmg, decidirGuardaBmg } from "./GuardaModuloBmg";

const estado = vi.hoisted(() => ({
  empresa: { activeCompany: { id: "org-1", name: "Mudelar" } as { id: string; name: string } | null, isLoading: false },
  contexto: { contexto: null as unknown, carregado: true },
}));

vi.mock("@/contexts/CompanyContext", async (orig) => ({
  ...(await orig<typeof import("@/contexts/CompanyContext")>()),
  useCompany: () => estado.empresa,
}));
vi.mock("@/hooks/useOrgContexto", async (orig) => {
  const real = await orig<typeof import("@/hooks/useOrgContexto")>();
  return { ...real, useOrgContextoEstado: () => ({ contexto: (estado.contexto.contexto as OrgContexto | null) ?? real.CONTEXTO_VAZIO, carregado: estado.contexto.carregado }) };
});

afterEach(cleanup);

const edificios = menuSections.find((s) => s.id === "edificios")!;

describe("menu: o grupo Edifícios", () => {
  it("existe, depois da Frota e antes do RH, com o módulo bmg_edificios em todas as entradas", () => {
    const ids = menuSections.map((s) => s.id);
    expect(ids.indexOf("edificios")).toBe(ids.indexOf("frota") + 1);
    expect(edificios.modulo).toBe("bmg_edificios");
    // 18/12: «Hoje» (a área do técnico) à cabeça e, logo a seguir, «Por validar» (a validação das tarefas dos técnicos)
    expect(edificios.items.map((i) => i.to)).toEqual([
      "/edificios/hoje", "/edificios/comando", "/edificios/por-validar", "/edificios/carteira", "/edificios/ocorrencias", "/edificios/agenda", "/edificios/equipas", "/edificios/portal",
    ]);
    expect(edificios.items.every((i) => i.modulo === "bmg_edificios")).toBe(true);
  });

  it("o grupo recolhível «Contratos e faturação» vem no fim, com Contratos (avenças) e Faturação, como no protótipo", () => {
    expect(edificios.subSections?.map((x) => x.labelKey)).toEqual(["sidebar.edificiosContratosFaturacao"]);
    const sub = edificios.subSections![0]!;
    expect(sub.defaultExpanded).toBe(true);
    expect(sub.items.map((i) => i.to)).toEqual(["/edificios/contratos", "/edificios/faturacao"]);
    expect(sub.items.every((i) => i.modulo === "bmg_edificios")).toBe(true);
  });

  it("cada entrada pede a permissão bmg.* do seu ecrã (18/12: + bmg.tecnico.area na área do técnico e bmg.tarefas.validar em «Por validar»)", () => {
    const todas = [...edificios.items, ...(edificios.subSections ?? []).flatMap((x) => x.items)];
    expect(Object.fromEntries(todas.map((i) => [i.to, i.permission]))).toEqual({
      "/edificios/hoje": "bmg.tecnico.area",
      "/edificios/comando": "bmg.equipas.editar",
      "/edificios/por-validar": "bmg.tarefas.validar",
      "/edificios/carteira": "bmg.edificios.ver",
      "/edificios/ocorrencias": "bmg.ocorrencias.ver",
      "/edificios/agenda": "bmg.ocorrencias.ver",
      "/edificios/equipas": "bmg.edificios.ver",
      "/edificios/portal": "bmg.portal.gerir",
      "/edificios/contratos": "bmg.contratos.ver",
      "/edificios/faturacao": "bmg.faturacao.ver",
    });
  });

  it("só aparece com o módulo ligado: escondido na Mudelar (mapa vazio) e nas empresas sem ele", () => {
    expect(seccaoNoMapa(edificios, {})).toBe(false);
    expect(seccaoNoMapa(edificios, { frota: true, inventory: true })).toBe(false);
    expect(seccaoNoMapa(edificios, { bmg_edificios: false })).toBe(false);
    expect(seccaoNoMapa(edificios, { bmg_edificios: true })).toBe(true);
    expect(edificios.items.every((i) => itemNoMapa(i, { bmg_edificios: true }))).toBe(true);
    expect(edificios.items.some((i) => itemNoMapa(i, {}))).toBe(false);
    const sub = edificios.subSections![0]!;
    expect(sub.items.every((i) => itemNoMapa(i, { bmg_edificios: true }))).toBe(true);
    expect(sub.items.some((i) => itemNoMapa(i, {}))).toBe(false);
  });

  it("CRM: «Leads de edifícios» entre Pessoas e Submissões Pendentes, com bmg.comercial.ver e só com o módulo", () => {
    const crm = menuSections.find((s) => s.id === "crm")!;
    const rotas = crm.items.map((i) => i.to);
    expect(rotas.indexOf("/edificios/leads")).toBe(rotas.indexOf("/pessoas") + 1);
    expect(rotas.indexOf("/edificios/leads")).toBeLessThan(rotas.indexOf("/leads/pending-submissions"));
    const leads = crm.items.find((i) => i.to === "/edificios/leads")!;
    expect(leads).toMatchObject({ labelKey: "sidebar.edificiosLeads", permission: "bmg.comercial.ver", modulo: "bmg_edificios" });
    expect(crm.permissions).toContain("bmg.comercial.ver");
    expect(crm.paths).toContain("/edificios/leads");
    expect(itemNoMapa(leads, {})).toBe(false);
    expect(itemNoMapa(leads, { frota: true })).toBe(false);
    expect(itemNoMapa(leads, { bmg_edificios: true })).toBe(true);
    expect(rotaBloqueada("/edificios/leads", { frota: true })).toBe("sidebar.edificiosLeads");
    expect(rotaBloqueada("/edificios/leads", { bmg_edificios: true })).toBeNull();
  });

  it("Catálogo e custos: «Parâmetros do Método BMG» no fim, com bmg.metodo.ver e só com o módulo", () => {
    const cat = menuSections.find((s) => s.id === "catalogo")!;
    expect(cat.items.map((i) => i.to)).toEqual(["/catalogo/produtos", "/catalogo/servicos", "/edificios/parametros"]);
    const par = cat.items.find((i) => i.to === "/edificios/parametros")!;
    expect(par).toMatchObject({ labelKey: "sidebar.edificiosParametros", permission: "bmg.metodo.ver", modulo: "bmg_edificios" });
    expect(cat.paths).toContain("/edificios/parametros");
    // As permissões do grupo ficam iguais (services.view): na Mudelar o Catálogo não muda.
    expect(cat.permissions).toEqual(["services.view"]);
    expect(itemNoMapa(par, {})).toBe(false);
    expect(itemNoMapa(par, { frota: true })).toBe(false);
    expect(itemNoMapa(par, { bmg_edificios: true })).toBe(true);
    expect(cat.items.filter((i) => itemNoMapa(i, {})).map((i) => i.to)).toEqual(["/catalogo/produtos", "/catalogo/servicos"]);
    expect(rotaBloqueada("/edificios/parametros", { frota: true })).toBe("sidebar.edificiosParametros");
    expect(rotaBloqueada("/edificios/parametros", { bmg_edificios: true })).toBeNull();
  });

  it("rotaBloqueada: /edificios/* recusada numa empresa com mapa sem o módulo", () => {
    expect(rotaBloqueada("/edificios/carteira", { frota: true })).toBe("sidebar.edificiosCarteira");
    expect(rotaBloqueada("/edificios/0b6f-uuid", { frota: true })).toBe("sidebar.edificios");
    expect(rotaBloqueada("/edificios/ocorrencias", { bmg_edificios: true })).toBeNull();
    for (const r of ["agenda", "equipas", "portal", "contratos", "faturacao"]) {
      expect(rotaBloqueada(`/edificios/${r}`, { frota: true })).not.toBeNull();
      expect(rotaBloqueada(`/edificios/${r}`, { bmg_edificios: true })).toBeNull();
    }
  });
});

describe("guarda das rotas /edificios/*", () => {
  const base = { aCarregarEmpresas: false, temEmpresa: true };
  it("decide: ligado abre, a carregar espera, mapa vazio ou desligado sai", () => {
    expect(decidirGuardaBmg("bmg_edificios", { ...base, modulos: { bmg_edificios: true }, carregado: true })).toBe("abrir");
    expect(decidirGuardaBmg("bmg_edificios", { ...base, modulos: {}, carregado: false })).toBe("esperar");
    expect(decidirGuardaBmg("bmg_edificios", { ...base, modulos: {}, carregado: false, aCarregarEmpresas: true })).toBe("esperar");
    expect(decidirGuardaBmg("bmg_edificios", { ...base, modulos: {}, carregado: true })).toBe("sair");
    expect(decidirGuardaBmg("bmg_edificios", { ...base, modulos: { frota: true }, carregado: true })).toBe("sair");
    expect(decidirGuardaBmg("bmg_edificios", { modulos: {}, carregado: false, aCarregarEmpresas: false, temEmpresa: false })).toBe("sair");
  });

  const montar = () => render(
    <MemoryRouter initialEntries={["/edificios/carteira"]}>
      <Routes>
        <Route path="/home" element={<p>Página Hoje</p>} />
        <Route element={<GuardaModuloBmg modulo="bmg_edificios"><Outlet /></GuardaModuloBmg>}>
          <Route path="/edificios/carteira" element={<p>Carteira de edifícios</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

  it("Mudelar (mapa vazio, contexto já lido): volta a /home e a página não monta", () => {
    estado.contexto = { contexto: CONTEXTO_VAZIO, carregado: true };
    montar();
    expect(screen.getByText("Página Hoje")).toBeTruthy();
    expect(screen.queryByText("Carteira de edifícios")).toBeNull();
  });

  it("enquanto o contexto chega, espera (não manda embora)", () => {
    estado.contexto = { contexto: CONTEXTO_VAZIO, carregado: false };
    montar();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText("Página Hoje")).toBeNull();
  });

  it("com o módulo ligado abre a página", () => {
    estado.contexto = { contexto: { ...CONTEXTO_VAZIO, modulos: { bmg_edificios: true } }, carregado: true };
    montar();
    expect(screen.getByText("Carteira de edifícios")).toBeTruthy();
  });
});

describe("editor de Perfis: as permissões bmg.*", () => {
  const linhas = [
    { id: "1", code: "fleet.view", name: "Ver frota", category: "fleet", description: null },
    { id: "2", code: "bmg.edificios.ver", name: "Ver edifícios", category: "bmg", description: null },
    { id: "3", code: "bmg.limpeza.ver", name: "Ver limpeza", category: "bmg", description: null },
  ];
  it("sem módulos bmg_* (Mudelar) ficam fora; com eles entram só as que o módulo já verifica", () => {
    const semBmg = permissoesDoMenu(linhas as never).map((p) => p.codigo);
    expect(semBmg).toContain("fleet.view");
    expect(semBmg.some((c) => c.startsWith("bmg."))).toBe(false);
    const comBmg = permissoesDoMenu(linhas as never, { comBmg: true }).map((p) => p.codigo);
    expect(comBmg).toContain("bmg.edificios.ver");
    const comMetodo = permissoesDoMenu([...linhas, { id: "4", code: "bmg.metodo.ver", name: "Ver Método BMG", category: "bmg", description: null }] as never, { comBmg: true }).map((p) => p.codigo);
    expect(comMetodo).toContain("bmg.metodo.ver");
    expect(comBmg).not.toContain("bmg.limpeza.ver");
  });

  it("18/12: «Validar tarefas dos técnicos» (bmg.tarefas.validar) entra no editor só nas empresas BMG", () => {
    const com = [...linhas, { id: "5", code: "bmg.tarefas.validar", name: "bmg.tarefas.validar", category: "bmg", description: null }];
    expect(permissoesDoMenu(com as never).map((p) => p.codigo)).not.toContain("bmg.tarefas.validar");
    expect(permissoesDoMenu(com as never, { comBmg: true }).map((p) => p.codigo)).toContain("bmg.tarefas.validar");
  });
});
