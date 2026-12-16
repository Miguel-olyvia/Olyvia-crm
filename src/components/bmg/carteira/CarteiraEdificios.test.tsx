// BMG-Services (fase 1): a Carteira desenha o herói, os 4 KPI, os cartões e a Lista; o KPI das ocorrências filtra; «Novo edifício»
// só na BMGest com bmg.edificios.editar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { EdificioCarteira } from "@/hooks/bmg/tipos";
import { CarteiraEdificios } from "./CarteiraEdificios";

const estado = vi.hoisted(() => ({
  edificios: [] as unknown[], tipo: "gestao_fm" as string | null, perms: ["bmg.edificios.editar"],
  operacao: null as unknown, prazos: [] as unknown[],
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest, Lda" } }) }));
vi.mock("@/hooks/useOrgContexto", () => ({ useOrgContextoAtivo: () => ({ tipoNegocio: estado.tipo }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/bmg/useEdificios", () => ({
  useCarteira: () => ({ edificios: estado.edificios, total: estado.edificios.length, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useGuardarEdificio: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/bmg/useEquipas", () => ({
  useOperacaoCarteira: (_o: unknown, ativo = true) => ({ dados: ativo ? estado.operacao : undefined, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));
vi.mock("@/hooks/bmg/useContratos", () => ({
  usePrazosContratos: ({ ativo = true }: { ativo?: boolean }) => ({ prazos: ativo ? estado.prazos : [], carregando: false, emPreparacao: false, erro: null }),
}));

const ed = (p: Partial<EdificioCarteira>): EdificioCarteira => ({
  id: "x", nome: "X", morada: "Rua A, 1", zona: "Estrela", lat: 38.7, lng: -9.1, tipo: "Residencial", nivel: "Premium", modelo: null, estado: "ativo",
  organization_id: "o1", foto_url: null, empresas: [{ org_id: "o1", nome_curto: "BMGest", papel: "gestor" }], servicos: ["limpeza", "concierge"],
  ocorrencias_abertas: { total: 0, urgente: 0, alta: 0 },
  maquete: { pisos: 4, caves: 1, fracoes_por_piso: 2, estilo: "pombalino", cobertura: "plana", cor: "#f1d3a8", largura: null, profundidade: null, altura_piso: null, ano: null, fachadas: null },
  ...p,
});

const desenhar = () => render(<MemoryRouter><CarteiraEdificios /></MemoryRouter>);

beforeEach(() => {
  localStorage.clear();
  estado.tipo = "gestao_fm";
  estado.perms = ["bmg.edificios.editar"];
  estado.operacao = null;
  estado.prazos = [];
  estado.edificios = [
    ed({ id: "a", nome: "Alfa", ocorrencias_abertas: { total: 3, urgente: 1, alta: 2 } }),
    ed({ id: "b", nome: "Beta", zona: "Alvalade", lat: null, lng: null, servicos: ["manutencao"], nivel: "Luxury" }),
  ];
});
afterEach(cleanup);

describe("CarteiraEdificios", () => {
  it("herói, KPI e cartões com os números da carteira", () => {
    desenhar();
    expect(screen.getByRole("heading", { level: 1, name: "Edifícios que gerimos em Lisboa" })).toBeTruthy();
    expect(screen.getByText("BMGest · carteira de edifícios")).toBeTruthy();
    expect(screen.getByText(/1 edifício precisa de atenção hoje/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Novo edifício/ })).toBeTruthy();
    expect(screen.getByText("2 zonas")).toBeTruthy();
    expect(screen.getByText("16")).toBeTruthy(); // frações: 2 × (4 × 2)
    expect(screen.getByText("2 de prioridade alta · 1 fora do SLA")).toBeTruthy();
    expect(screen.getByText("Serviços contratados")).toBeTruthy();
    const cartoes = screen.getAllByRole("article");
    expect(cartoes).toHaveLength(2);
    expect(within(cartoes[0]!).getByRole("link", { name: "Alfa" }).getAttribute("href")).toBe("/edificios/a");
    expect(within(cartoes[0]!).getByRole("link", { name: /Mapa/ })).toBeTruthy();
    expect(within(cartoes[1]!).queryByRole("link", { name: /Mapa/ })).toBeNull();
    expect(within(cartoes[1]!).getByText("Luxury")).toBeTruthy();
  });

  it("o KPI das ocorrências mostra só os edifícios com ocorrências; «Mostrar todos» volta", () => {
    desenhar();
    fireEvent.click(screen.getByRole("button", { name: /Mostrar só os edifícios com ocorrências abertas/ }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.getByText("a mostrar só edifícios com ocorrências abertas")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar todos" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("Lista guarda a escolha; pesquisa sem resultados mostra o vazio ilustrado", () => {
    desenhar();
    fireEvent.click(screen.getByRole("button", { name: "Lista" }));
    expect(localStorage.getItem("bmg.carteira.vista")).toBe("lista");
    expect(screen.getByRole("list", { name: "Edifícios" }).className).toContain("lista");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("Nenhum edifício corresponde à pesquisa")).toBeTruthy();
  });

  it("BM24 sem permissão: etiqueta da empresa e sem «Novo edifício»", () => {
    estado.tipo = "manutencao";
    estado.perms = [];
    estado.edificios = [ed({ id: "a", nome: "Alfa", empresas: [{ org_id: "o1", nome_curto: "BM24", papel: "manutencao" }] })];
    desenhar();
    expect(screen.getByText("BM24 · edifícios onde trabalhamos")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Novo edifício/ })).toBeNull();
    expect(screen.getByText(/tudo em ordem nos edifícios/)).toBeTruthy();
  });

  it("fase 4 / F3: «Limpezas em atraso» e «Próxima renovação» nos cartões e no herói, só com permissão", () => {
    estado.operacao = { edificios: [{ edificio_id: "b", nome: "Beta", concierge: false, gestor_nome: null, limpeza: { atraso: 2, hoje: 1, total: 5 }, consumiveis_abaixo: 0, encomendas_por_entregar: 0, backlog_aberto: 0, prazos_alerta: 0 }] };
    estado.prazos = [
      { edificio_id: "a", estado: "ativo", renovacao: "2027-03-01" },
      { edificio_id: "a", estado: "ativo", renovacao: "2027-01-15" },
      { edificio_id: "a", estado: "denunciado", renovacao: "2026-12-20" },
    ];
    desenhar();
    expect(screen.queryByText("Limpezas em atraso")).toBeNull();
    expect(screen.queryByText("Próxima renovação")).toBeNull();
    cleanup();
    estado.perms = ["bmg.edificios.editar", "bmg.limpeza.ver", "bmg.contratos.ver"];
    desenhar();
    const cartoes = screen.getAllByRole("article");
    expect(within(cartoes[0]!).getByText("15/01/2027")).toBeTruthy();
    expect(within(cartoes[1]!).getByText("Limpezas em atraso").nextSibling?.textContent).toBe("2");
    expect(within(cartoes[1]!).getByText("Próxima renovação").nextSibling?.textContent).toBe("—");
    expect(screen.getByText(/2 limpezas em atraso/)).toBeTruthy();
    expect(screen.getByText(/2 edifícios precisam de atenção hoje/)).toBeTruthy();
  });
  it("«Relatório do mês» (fase 5): atalho no cartão para a ficha, só com bmg.relatorio.ver ou bmg.relatorio.publicar", () => {
    desenhar();
    expect(screen.queryByRole("link", { name: /Relatório do mês/ })).toBeNull();
    cleanup();
    for (const p of ["bmg.relatorio.ver", "bmg.relatorio.publicar"]) {
      estado.perms = [p];
      desenhar();
      const cartoes = screen.getAllByRole("article");
      expect(within(cartoes[0]!).getByRole("link", { name: "Relatório do mês de Alfa" }).getAttribute("href")).toBe("/edificios/a?separador=relatorio");
      expect(within(cartoes[1]!).getByRole("link", { name: "Relatório do mês de Beta" }).getAttribute("href")).toBe("/edificios/b?separador=relatorio");
      cleanup();
    }
  });
});
