// BMG-Services (16/12): os 5 ecrãs que chegam antes das tabelas (Agenda, Equipas, Portal, Contratos, Faturação). Regra única: as
// ações que precisam da base de dados aparecem desativadas com «Disponível na fase N» e não fazem nada; nenhum dado inventado;
// faturação só controlo interno (nunca «Emitir fatura»); contratos só leitura fora da gestora.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ContratosPagina } from "./ContratosPagina";
import { FaturacaoPagina } from "../faturacao/FaturacaoPagina";
import { AgendaPagina } from "../agenda/AgendaPagina";
import { EquipasPagina } from "../equipas/EquipasPagina";
import { PortalPagina } from "../portal/PortalPagina";

const estado = vi.hoisted(() => ({
  perms: [] as string[],
  tipo: "gestao_fm" as string | null,
  edificios: [] as unknown[],
  pessoas: [] as unknown[],
  ocorrencias: [] as unknown[],
  pedidosOc: 0,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/useOrgContexto", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useOrgContexto")>()),
  useOrgContextoAtivo: () => ({ tema: "bmg", corAcento: null, tipoNegocio: estado.tipo, modulos: { bmg_edificios: true } }),
}));
vi.mock("@/hooks/bmg/useEdificios", () => ({
  useCarteira: () => ({ edificios: estado.edificios, total: estado.edificios.length, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useEdificio: () => ({ ficha: null, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));
vi.mock("@/hooks/bmg/useOcorrencias", () => ({
  useOcorrencias: () => {
    estado.pedidosOc += 1;
    return { itens: [], total: 0, kpis: { abertas: 0, sla_ultrapassado: 0, sla_em_risco: 0, extras_por_faturar: 4 }, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() };
  },
  usePessoasResumo: () => ({ pessoas: estado.pessoas, carregando: false }),
}));
vi.mock("../faturacao/useExtrasFaturacao", () => ({
  useExtrasFaturacao: (ativo: boolean) => {
    if (ativo) estado.pedidosOc += 1;
    return { kpi: ativo ? 4 : null, extras: [], incompleta: false, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() };
  },
}));
vi.mock("../agenda/useOcorrenciasPorResolver", () => ({
  MAXIMO_AGENDA: 1000,
  useOcorrenciasPorResolver: () => ({ ocorrencias: estado.ocorrencias, total: estado.ocorrencias.length, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));

const desenhar = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>);
beforeEach(() => { estado.perms = []; estado.tipo = "gestao_fm"; estado.edificios = []; estado.pessoas = []; estado.ocorrencias = []; estado.pedidosOc = 0; });
afterEach(cleanup);

/** Os botões desativados pela regra «Disponível na fase N». */
const botoesFase = () => Array.from(document.querySelectorAll("button[data-fase]")) as HTMLButtonElement[];

describe("Contratos (avenças)", () => {
  it("estrutura do protótipo, KPI a «—», tabela só com cabeçalhos e o estado vazio honesto", () => {
    desenhar(<ContratosPagina />);
    expect(screen.getByRole("heading", { level: 1, name: /Contratos \(avenças\)/ })).toBeTruthy();
    expect(screen.getByText(/Um contrato por serviço e por edifício/)).toBeTruthy();
    for (const k of ["Contratos ativos", "Valor mensal", "Renovações em 60 dias", "Valor anual"]) expect(screen.getAllByText(k).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toContain("SLA (urgente / normal)");
    expect(screen.getByText("Ainda sem contratos registados.")).toBeTruthy();
    expect(screen.getByRole("combobox")).toBeTruthy();
  });

  it("na gestora: «Novo contrato» desativado com a dica da fase 3, e o clique não faz nada", () => {
    desenhar(<ContratosPagina />);
    const b = screen.getByRole("button", { name: /Novo contrato/ });
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.getAttribute("title")).toBe("Disponível na fase 3");
    expect(screen.getByText("Disponível na fase 3")).toBeTruthy();
    fireEvent.click(b);
  });

  it("na BM24/BMClean: só leitura, sem «Novo contrato»", () => {
    estado.tipo = "manutencao";
    desenhar(<ContratosPagina />);
    expect(screen.queryByRole("button", { name: /Novo contrato/ })).toBeNull();
    expect(screen.getByText("só leitura")).toBeTruthy();
  });
});

describe("Faturação", () => {
  it("só controlo interno: nada de «Emitir», «Marcar como faturado» desativado (fase 3), tabelas vazias", () => {
    desenhar(<FaturacaoPagina />);
    expect(screen.getByRole("heading", { level: 1, name: "Faturação" })).toBeTruthy();
    expect(screen.queryByText(/Emitir/)).toBeNull();
    expect(screen.getByText(/software de faturação certificado/)).toBeTruthy();
    const b = screen.getByRole("button", { name: /Marcar como faturado/ });
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.getAttribute("title")).toBe("Disponível na fase 3");
    expect(screen.getByText("Sem avenças a faturar este mês.")).toBeTruthy();
    expect(screen.getAllByText("Ainda sem faturas registadas.").length).toBe(2);
  });

  it("«Extras por faturar» do servidor só para quem vê ocorrências (sem ver, nem pede)", () => {
    desenhar(<FaturacaoPagina />);
    expect(estado.pedidosOc).toBe(0);
    expect(screen.getByText("Extras por faturar").closest(".bmg-kpi")?.textContent).toContain("—");
    cleanup();
    estado.perms = ["bmg.ocorrencias.ver"];
    desenhar(<FaturacaoPagina />);
    expect(estado.pedidosOc).toBeGreaterThan(0);
    expect(screen.getByText("Extras por faturar").closest(".bmg-kpi")?.textContent).toContain("4");
  });
});

describe("Agenda operacional", () => {
  it("sem pessoas nem ocorrências: estado vazio e a nota da fase 4", () => {
    desenhar(<AgendaPagina />);
    expect(screen.getByRole("heading", { level: 1, name: "Agenda operacional" })).toBeTruthy();
    expect(screen.getByText("Sem pessoas nem tarefas para mostrar.")).toBeTruthy();
    expect(screen.getAllByText(/chegam na fase 4/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Semana anterior" })).toBeTruthy();
  });

  it("com uma ocorrência atribuída: a pessoa e o bloco no dia de hoje, que abre a ocorrência", () => {
    estado.pessoas = [{ id: "p1", nome: "Ana Silva", cargo: "Técnica" }];
    estado.ocorrencias = [{ id: "oc1", titulo: "Luz fundida", estado: "aberta", responsavel_pessoa_id: "p1", responsavel_nome: "Ana Silva",
      criada_em: new Date().toISOString(), sla_limite: null, edificio_nome: "Edifício A", empresa: "BM24" }];
    desenhar(<AgendaPagina />);
    expect(screen.getByText("Ana Silva")).toBeTruthy();
    const bloco = screen.getByRole("link", { name: /Luz fundida/ });
    expect(bloco.getAttribute("href")).toBe("/edificios/ocorrencias?ocorrencia=oc1");
    fireEvent.click(screen.getByRole("button", { name: "Semana seguinte" }));
    expect(screen.queryByRole("link", { name: /Luz fundida/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Esta semana" })).toBeTruthy();
  });
});

describe("Equipas", () => {
  it("nota do RH e cartões com «—» onde ainda não há dados; ficha do RH só com hr.pessoas.view", () => {
    estado.pessoas = [{ id: "p1", nome: "Ana Silva", cargo: "Técnica" }];
    desenhar(<EquipasPagina />);
    expect(screen.getByRole("heading", { level: 1, name: "Equipas" })).toBeTruthy();
    expect(screen.getByText(/Fichas geridas no módulo RH da Olyvia/)).toBeTruthy();
    expect(screen.getByText("Ana Silva")).toBeTruthy();
    expect(screen.getByText("1 pessoa")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Abrir ficha no RH" })).toBeNull();
    cleanup();
    estado.perms = ["hr.pessoas.view"];
    desenhar(<EquipasPagina />);
    expect(screen.getByRole("link", { name: "Abrir ficha no RH" }).getAttribute("href")).toBe("/rh-exemplo/pessoas/p1");
  });
});

describe("Portal do cliente", () => {
  it("sem edifícios: estado vazio; com um edifício: marca BMG-Services e ações desativadas (fase 5)", () => {
    desenhar(<PortalPagina />);
    expect(screen.getByText("Sem edifícios para pré-visualizar.")).toBeTruthy();
    cleanup();
    estado.edificios = [{ id: "e1", nome: "Edifício A", morada: "Rua 1", empresas: [], servicos: [], maquete: null, ocorrencias_abertas: { total: 0, urgente: 0, alta: 0 } }];
    desenhar(<PortalPagina />);
    expect(screen.getAllByText("BMG-Services").length).toBeGreaterThan(0);
    expect(screen.getByText("Área de cliente")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Edifício A" })).toBeTruthy();
    for (const n of [/Enviar pedido/, /Relatório mensal/]) {
      const b = screen.getByRole("button", { name: n });
      expect(b.getAttribute("aria-disabled")).toBe("true");
      expect(b.getAttribute("title")).toBe("Disponível na fase 5");
    }
    expect(screen.getByLabelText(/O que se passa/).matches(":disabled")).toBe(true);
    expect(screen.getByText("Ainda sem contratos registados.")).toBeTruthy();
  });
});

describe("a regra dos botões sem base de dados é a mesma nos ecrãs", () => {
  it("todos aria-disabled, com título «Disponível na fase N»", () => {
    estado.edificios = [{ id: "e1", nome: "Edifício A", morada: null, empresas: [], servicos: [], maquete: null, ocorrencias_abertas: { total: 0, urgente: 0, alta: 0 } }];
    for (const el of [<ContratosPagina key="c" />, <FaturacaoPagina key="f" />, <PortalPagina key="p" />]) {
      desenhar(el);
      const l = botoesFase();
      expect(l.length).toBeGreaterThan(0);
      for (const b of l) {
        expect(b.getAttribute("aria-disabled")).toBe("true");
        expect(b.getAttribute("title")).toMatch(/^Disponível na fase [345]$/);
      }
      cleanup();
    }
  });
});
