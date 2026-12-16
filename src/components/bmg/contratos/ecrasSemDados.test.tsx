// BMG-Services (16/12): Agenda e Equipas (ligadas à fase 4: bmg_ler_agenda, bmg_ler_equipas) e o Portal, que chega antes das tabelas
// (fase 5). Regra única do Portal: as ações que precisam da base de dados aparecem desativadas com «Disponível na fase N» e não
// fazem nada; nenhum dado inventado. Contratos e Faturação já têm
// base de dados (fase 3): os testes deles estão em ContratosPagina.test.tsx e ../faturacao/FaturacaoPagina.test.tsx.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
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
  agenda: null as unknown,
  equipas: null as unknown,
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
vi.mock("@/hooks/bmg/useEquipas", () => ({
  useAgenda: () => ({ dados: estado.agenda, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useEquipas: () => ({ dados: estado.equipas, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useAtribuirPessoa: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTerminarAtribuicao: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useGuardarCertificacao: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("../agenda/useOcorrenciasPorResolver", () => ({
  MAXIMO_AGENDA: 1000,
  useOcorrenciasPorResolver: () => ({ ocorrencias: estado.ocorrencias, total: estado.ocorrencias.length, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));

const desenhar = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>);
beforeEach(() => { estado.perms = []; estado.tipo = "gestao_fm"; estado.edificios = []; estado.pessoas = []; estado.ocorrencias = []; estado.pedidosOc = 0; estado.agenda = null; estado.equipas = null; });
afterEach(cleanup);

/** Os botões desativados pela regra «Disponível na fase N». */
const botoesFase = () => Array.from(document.querySelectorAll("button[data-fase]")) as HTMLButtonElement[];

describe("Agenda operacional (fase 4)", () => {
  it("sem pessoas: estado vazio, sem a nota «fase 4»", () => {
    desenhar(<AgendaPagina />);
    expect(screen.getByRole("heading", { level: 1, name: "Agenda operacional" })).toBeTruthy();
    expect(screen.getByText("Sem pessoas para mostrar.")).toBeTruthy();
    expect(screen.queryByText(/fase 4/)).toBeNull();
    expect(screen.getByRole("button", { name: "Semana anterior" })).toBeTruthy();
    expect(screen.getByText("BMConcierge")).toBeTruthy();
    expect(screen.queryByText("Concierge (BMGest)")).toBeNull();
  });

  it("os blocos do servidor: turno, limpeza em atraso e ocorrência, cada um com o seu destino", () => {
    const hoje = new Date();
    const d = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
    estado.agenda = {
      inicio: "x", fim: "x", hoje: d, dias: [], so_proprio: false,
      pessoas: [{ pessoa_id: "p1", nome: "Joaquim Lopes", primeiro_nome: "Joaquim", cargo: "Porteiro", organization_id: "oc", empresa: "BMConcierge", n_blocos: 3, carga_pct: 15 }],
      blocos: [
        { dia: d, pessoa_id: "p1", tipo: "turno", ref_id: "t1", edificio_id: "e1", edificio_nome: "República 50", titulo: "08:00–16:00 · Portaria", detalhe: null, atraso: false, ordem: "000800" },
        { dia: d, pessoa_id: "p1", tipo: "limpeza", ref_id: "l1", edificio_id: "e1", edificio_nome: "República 50", titulo: "Hall", detalhe: "em atraso", atraso: true, ordem: "07" },
        { dia: d, pessoa_id: "p1", tipo: "ocorrencia", ref_id: "oc1", edificio_id: "e1", edificio_nome: "República 50", titulo: "OC-1 · Luz", detalhe: "ocorrência", atraso: false, ordem: "08" },
      ],
    };
    desenhar(<AgendaPagina />);
    expect(screen.getByText("Joaquim Lopes")).toBeTruthy();
    expect(screen.getByRole("link", { name: /08:00–16:00/ }).getAttribute("href")).toBe("/edificios/e1?separador=concierge");
    expect(screen.getByRole("link", { name: /Hall/ }).getAttribute("href")).toBe("/edificios/e1?separador=limpeza");
    expect(screen.getByRole("link", { name: /Hall/ }).textContent).toMatch(/em atraso/);
    expect(screen.getByRole("link", { name: /OC-1/ }).getAttribute("href")).toBe("/edificios/ocorrencias?ocorrencia=oc1");
  });
});

describe("Equipas (fase 4)", () => {
  const pessoa = {
    pessoa_id: "p1", nome: "Ana Silva", primeiro_nome: "Ana", cargo: "Técnica", telefone: "912 000 000", email: null,
    horario: [1, 2, 3, 4, 5].map((d) => ({ dia_semana: d, hora_inicio: "08:00", hora_fim: "17:00", nao_trabalha: false })),
    horas_semanais: 40, oficios: ["Eletricista"], blocos_semana: 5, carga_pct: 25,
    edificios: [{ edificio_id: "e1", nome: "República 50", funcoes: ["afeta"], atribuicoes: [{ id: "a1", funcao: "afeta", formado_em: null, desde: "2026-12-01" }] }],
    certificacao: null,
  };
  it("horário do RH, edifícios, telefone e carga; sem editar não há ações", () => {
    estado.equipas = { organization_id: "o1", empresa: "BMGest", hoje: "x", semana_inicio: "x", pessoas: [pessoa], permissoes: { editar: false } };
    desenhar(<EquipasPagina />);
    expect(screen.getByText(/Fichas geridas no módulo RH da Olyvia/)).toBeTruthy();
    expect(screen.getByText("Ana Silva")).toBeTruthy();
    expect(screen.getByText("1 pessoa")).toBeTruthy();
    expect(screen.getByText("Seg–Sex 08:00–17:00")).toBeTruthy();
    expect(screen.getByRole("link", { name: "República 50" }).getAttribute("href")).toBe("/edificios/e1");
    expect(screen.getByText("912 000 000")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Carga semanal 25 %" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Atribuir a edifício/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Terminar a função/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Abrir ficha no RH" })).toBeNull();
  });
  it("com bmg.equipas.editar (do servidor): atribuir, terminar e certificação; ficha do RH com hr.pessoas.view", () => {
    estado.perms = ["hr.pessoas.view"];
    estado.equipas = { organization_id: "o1", empresa: "BMGest", hoje: "x", semana_inicio: "x", pessoas: [pessoa], permissoes: { editar: true } };
    desenhar(<EquipasPagina />);
    expect(screen.getByRole("button", { name: /Atribuir a edifício/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Terminar a função Afeta em República 50" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Certificação/ })).toBeTruthy();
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
    for (const el of [<PortalPagina key="p" />]) {
      desenhar(el);
      const l = botoesFase();
      expect(l.length).toBeGreaterThan(0);
      for (const b of l) {
        expect(b.getAttribute("aria-disabled")).toBe("true");
        expect(b.getAttribute("title")).toMatch(/^Disponível na fase [45]$/);
      }
      cleanup();
    }
  });
});
