// CRM → Pessoas BMG (fase 1): o ecrã ligado às RPC existentes (simuladas). Cartões por papel que filtram, pesquisa, ficha com
// tel:/mailto:, ligações com as rotas reais, mapa de decisão, internos fora, fontes só com permissão e estados vazios.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PessoasBmgPagina } from "./PessoasBmgPagina";
import { AGORA, CASTILHO, CASTILHO_ED, DETALHES, LUMEN, LUMEN_PROC, PORTAL, PUBLICACAO_LUMEN } from "./fixturasPessoasBmg";

const est = vi.hoisted(() => ({ perms: new Set<string>(), podeEditar: true, chamadas: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, p: Record<string, unknown>) => {
      est.chamadas.push(nome);
      switch (nome) {
        case "bmg_ler_leads": return { data: { leads: [LUMEN, CASTILHO, LUMEN_PROC], kpis: {}, funil: [], pode_editar: est.podeEditar }, error: null };
        case "bmg_ler_lead": return { data: DETALHES[p.p_id as string], error: null };
        case "bmg_ler_carteira": return { data: { total: 1, limite: 200, offset: 0, itens: [{ id: "e1", nome: "Edifício Castilho 39" }] }, error: null };
        case "bmg_ler_edificio": return { data: CASTILHO_ED, error: null };
        case "bmg_ler_portal_acessos": return { data: PORTAL, error: null };
        case "bmg_ler_proposta_portal": return { data: p.p_id === "la" ? PUBLICACAO_LUMEN : null, error: null };
        default: return { data: null, error: { message: `inesperada ${nome}` } };
      }
    },
  },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => est.perms.has(p) }) }));

const TODAS = ["bmg.comercial.ver", "bmg.edificios.ver", "bmg.portal.gerir"];
const MODULOS = { bmg_edificios: true };

function desenhar(modulos: Record<string, boolean> = MODULOS) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}><MemoryRouter><PessoasBmgPagina modulos={modulos} /></MemoryRouter></QueryClientProvider>,
  );
}
const lista = () => screen.getByRole("region", { name: "Lista de pessoas" });
const nomesLista = () => within(lista()).getAllByRole("button").map((b) => b.querySelector(".font-semibold")?.textContent).filter(Boolean);
const ficha = () => screen.getByRole("complementary", { name: "Ficha da pessoa" });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  est.perms = new Set(TODAS);
  est.podeEditar = true;
  est.chamadas = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Pessoas BMG: ecrã", () => {
  it("topo, nota dos colaboradores, cartões por papel e a lista sem internos", async () => {
    desenhar();
    expect(await screen.findByRole("region", { name: "Lista de pessoas" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Pessoas" })).toBeTruthy();
    expect(screen.getByText("CRM · BMGest")).toBeTruthy();
    expect(screen.getByText("Não inclui colaboradores nem utilizadores da Olyvia — esses estão em Recursos Humanos.")).toBeTruthy();
    const papeis = within(screen.getByRole("region", { name: "Papéis" })).getAllByRole("button");
    expect(papeis.map((b) => b.querySelector(".bmg-kpi-l")?.textContent)).toEqual([
      "Decisores", "Administradores", "Gestores de contrato", "Condóminos", "Porteiros e concierge", "Outros contactos",
    ]);
    expect(nomesLista()).toEqual(["Ana Sobral", "Manuel Rocha", "Paulo Matias", "Teresa Almeida"]);
    expect(screen.queryByText("Rui Comercial")).toBeNull();
    expect(screen.queryByText(/Tiago/)).toBeNull();
    // sem botões mortos: nada de «Importar contactos» nem «Registar contacto» nesta fase
    expect(screen.queryByRole("button", { name: /Importar contactos|Registar contacto/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Nova lead|Workflow/ })).toBeNull();
  });

  it("o cartão do papel filtra a lista; «Ver todos» limpa", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    const decisores = within(screen.getByRole("region", { name: "Papéis" })).getAllByRole("button")[0]!;
    fireEvent.click(decisores);
    expect(decisores.getAttribute("aria-pressed")).toBe("true");
    expect(nomesLista()).toEqual(["Paulo Matias"]);
    fireEvent.click(screen.getByRole("button", { name: "Ver todos" }));
    expect(nomesLista()).toHaveLength(4);
  });

  it("pesquisa por nome, edifício e telefone", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    const q = screen.getByRole("searchbox", { name: "Procurar pessoa" });
    fireEvent.change(q, { target: { value: "castilho" } });
    expect(nomesLista()).toEqual(["Manuel Rocha", "Teresa Almeida"]);
    fireEvent.change(q, { target: { value: "934 555" } });
    expect(nomesLista()).toEqual(["Ana Sobral"]);
    fireEvent.change(q, { target: { value: "zzz" } });
    expect(screen.getByText("Nenhuma pessoa com este filtro.")).toBeTruthy();
  });

  it("ficha: telefone (tel:), email (mailto:), portal, avisos e as ligações com as rotas reais", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Teresa Almeida"));
    const f = ficha();
    expect(within(f).getByRole("heading", { level: 2, name: "Teresa Almeida" })).toBeTruthy();
    expect(within(f).getByRole("link", { name: /teresa@gestaocastilho\.pt/i }).getAttribute("href")).toBe("mailto:teresa@gestaocastilho.pt");
    expect(within(f).getByText("Portal: pode aprovar")).toBeTruthy();
    expect(within(f).getByRole("note").textContent).toBe("1 pedido do portal por tratar.");
    expect(within(f).getByRole("link", { name: /Abrir a lead → Castilho 39/ }).getAttribute("href")).toBe("/edificios/leads/lb");
    expect(within(f).getByRole("link", { name: /Abrir o edifício → Edifício Castilho 39/ }).getAttribute("href")).toBe("/edificios/e1");
    expect(within(f).getByText(/Lâmpadas fundidas no hall/)).toBeTruthy();

    fireEvent.click(within(lista()).getByText("Paulo Matias"));
    const p = ficha();
    expect(within(p).getByRole("link", { name: /934 111 222/ }).getAttribute("href")).toBe("tel:934111222");
    expect(within(p).getByRole("link", { name: /p\.matias@lumen\.pt/ }).getAttribute("href")).toBe("mailto:p.matias@lumen.pt");
    expect(within(p).getByText("Sem acesso ao portal")).toBeTruthy();
    expect(within(p).getByText("Ligar antes da reunião do conselho")).toBeTruthy();
    expect(within(p).getAllByRole("note").map((n) => n.textContent)).toContain("Sem contacto há 41 dias (lead «Torre Lumen»).");
    // a publicação no portal (lida só para a pessoa escolhida) entra na linha do tempo e no mapa
    expect(await within(p).findByText(/Proposta vista no portal \(3 vezes\)/)).toBeTruthy();
  });

  it("mapa de decisão da lead da pessoa: decide, contactos e «Abrir a lead»", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Paulo Matias"));
    const m = screen.getByRole("region", { name: "Mapa de decisão · Lead Torre Lumen" });
    expect(within(m).getByText("Paulo Matias")).toBeTruthy();
    expect(within(m).getByText("Ana Sobral")).toBeTruthy();
    expect(within(m).getAllByText("Decide")).toHaveLength(1);
    expect(within(m).getByRole("link", { name: /Abrir a lead/ }).getAttribute("href")).toBe("/edificios/leads/la");
    expect(await within(m).findByText(/vista 3 vezes no portal/)).toBeTruthy();
  });

  it("«+ Nova pessoa» leva às Leads de edifícios só a quem pode criar leads e com o módulo ligado", async () => {
    const { unmount } = desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(screen.getByRole("link", { name: /Nova pessoa/ }).getAttribute("href")).toBe("/edificios/leads");
    unmount();
    desenhar({});
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(screen.queryByRole("link", { name: /Nova pessoa/ })).toBeNull();
    // sem o módulo Edifícios: sem ligações para /edificios/* (a guarda mandava para /home)
    expect(screen.queryByRole("link", { name: /Abrir a lead|Abrir o edifício/ })).toBeNull();
  });

  it("só pede as fontes que o perfil pode ler: sem bmg.portal.gerir não lê o portal nem diz «Sem acesso ao portal»", async () => {
    est.perms = new Set(["bmg.comercial.ver"]);
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(est.chamadas).not.toContain("bmg_ler_portal_acessos");
    expect(est.chamadas).not.toContain("bmg_ler_carteira");
    expect(nomesLista()).toEqual(["Ana Sobral", "Paulo Matias", "Teresa Almeida"]);
    expect(screen.queryByText("Sem acesso ao portal")).toBeNull();
  });

  it("sem nenhuma permissão das fontes: estado vazio claro e nenhum pedido", async () => {
    est.perms = new Set();
    desenhar();
    expect(await screen.findByText("Sem acesso aos contactos dos clientes.")).toBeTruthy();
    expect(est.chamadas).toEqual([]);
  });
});
