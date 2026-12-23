// BMG-Services (16/12): Agenda e Equipas (ligadas à fase 4: bmg_ler_agenda, bmg_ler_equipas). O Portal do cliente já tem base de
// dados (fase 5): os testes dele estão em ../portal/PortalPagina.test.tsx e ../portal/PortalCliente.test.tsx. Contratos e Faturação já têm
// base de dados (fase 3): os testes deles estão em ContratosPagina.test.tsx e ../faturacao/FaturacaoPagina.test.tsx.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AgendaPagina } from "../agenda/AgendaPagina";
import { EquipasPagina } from "../equipas/EquipasPagina";

const estado = vi.hoisted(() => ({
  perms: [] as string[],
  tipo: "gestao_fm" as string | null,
  edificios: [] as unknown[],
  pessoas: [] as unknown[],
  ocorrencias: [] as unknown[],
  pedidosOc: 0,
  agenda: null as unknown,
  equipas: null as unknown,
  servicos: null as unknown,
  atribuir: vi.fn(),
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
  useMoverBloco: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(() => Promise.resolve()), isPending: false }),
  useDetalheBloco: () => ({ dados: undefined, carregando: false }),
  useEquipas: () => ({ dados: estado.equipas, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useAtribuirPessoa: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTerminarAtribuicao: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useGuardarCertificacao: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/bmg/useServicos", () => ({
  useOrgEquipas: () => null,
  useServicos: () => ({ dados: estado.servicos, carregando: false, emPreparacao: estado.servicos === null, erro: null, recarregar: vi.fn() }),
  useAtribuirServico: () => ({ mutate: estado.atribuir, mutateAsync: estado.atribuir, isPending: false }),
}));
vi.mock("@/hooks/bmg/useLimpeza", () => ({ useGuardarTarefaLimpeza: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/bmg/useConcierge", () => ({ useGuardarTurno: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("@/hooks/bmg/useFm", () => ({ useGuardarBacklog: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock("../agenda/useOcorrenciasPorResolver", () => ({
  MAXIMO_AGENDA: 1000,
  useOcorrenciasPorResolver: () => ({ ocorrencias: estado.ocorrencias, total: estado.ocorrencias.length, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));

const desenhar = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>);
beforeEach(() => { estado.perms = []; estado.tipo = "gestao_fm"; estado.edificios = []; estado.pessoas = []; estado.ocorrencias = []; estado.pedidosOc = 0; estado.agenda = null; estado.equipas = null; estado.servicos = null; estado.atribuir.mockReset(); estado.atribuir.mockResolvedValue({ ok: true }); localStorage.clear(); });
afterEach(cleanup);

/** Os botões desativados pela regra «Disponível na fase N». */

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
    // Gantt (18/12): o clique abre o painel lateral, com «Abrir origem» para o destino do bloco.
    const origem = (nome: RegExp) => {
      fireEvent.click(screen.getByRole("button", { name: nome }));
      const href = screen.getByRole("link", { name: /Abrir origem/ }).getAttribute("href");
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      cleanup();
      desenhar(<AgendaPagina />);
      return href;
    };
    expect(screen.getByRole("button", { name: /Hall/ }).textContent).toMatch(/em atraso/);
    expect(screen.getByRole("button", { name: /Hall/ }).getAttribute("aria-label")).toMatch(/fixo/); // servidor antigo: sem pode_dia/pode_pessoa
    expect(origem(/08:00–16:00/)).toBe("/edificios/e1?separador=concierge");
    expect(origem(/Hall/)).toBe("/edificios/e1?separador=limpeza");
    expect(origem(/OC-1/)).toBe("/edificios/ocorrencias?ocorrencia=oc1");
  });

  it("18/12: o bloco feito mostra a validação (✓ / ⏳ / ↺) no ícone, no texto do bloco e no painel", () => {
    const hoje = new Date();
    const d = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
    estado.agenda = {
      inicio: "x", fim: "x", hoje: d, dias: [], so_proprio: false,
      pessoas: [{ pessoa_id: "p1", nome: "Joaquim Lopes", primeiro_nome: "Joaquim", cargo: "Porteiro", organization_id: "oc", empresa: "BMClean", n_blocos: 2, carga_pct: 15 }],
      blocos: [
        { dia: d, pessoa_id: "p1", tipo: "limpeza", ref_id: "l1", edificio_id: "e1", edificio_nome: "República 50", titulo: "Hall", detalhe: null, atraso: false, ordem: "07", validacao: "por_validar" },
        { dia: d, pessoa_id: "p1", tipo: "limpeza", ref_id: "l2", edificio_id: "e1", edificio_nome: "República 50", titulo: "Escadas", detalhe: null, atraso: false, ordem: "08", validacao: "corrigir" },
      ],
    };
    desenhar(<AgendaPagina />);
    const hall = screen.getByRole("button", { name: /Hall/ });
    expect(hall.getAttribute("aria-label")).toMatch(/feita, por validar/);
    expect(hall.querySelector('[data-validacao="por_validar"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: /Escadas/ }).querySelector('[data-validacao="correcao"]')).toBeTruthy();
    fireEvent.click(hall);
    expect(screen.getByRole("dialog").textContent).toContain("Por validar");
  });

  it("vista Dia, filtros e contadores", () => {
    const hoje = new Date();
    const d = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
    estado.agenda = {
      inicio: "x", fim: "x", hoje: d, dias: [], so_proprio: false,
      pessoas: [
        { pessoa_id: "p1", nome: "Joaquim Lopes", primeiro_nome: "Joaquim", cargo: "Porteiro", organization_id: "oc", empresa: "BMConcierge", n_blocos: 2, carga_pct: 40 },
        { pessoa_id: "p2", nome: "Ana Sá", primeiro_nome: "Ana", cargo: "Técnica", organization_id: "o24", empresa: "BM24", n_blocos: 0, carga_pct: 0 },
      ],
      blocos: [
        { dia: d, pessoa_id: "p1", tipo: "turno", ref_id: "t1", edificio_id: "e1", edificio_nome: "República 50", titulo: "Portaria manhã", detalhe: null, atraso: false, ordem: "0800",
          hora_inicio: "08:00", hora_fim: "16:00", dia_original: d, serie: true, ajustado: false, pode_dia: true, pode_pessoa: true },
        { dia: d, pessoa_id: "p1", tipo: "turno", ref_id: "t2", edificio_id: "e1", edificio_nome: "República 50", titulo: "Portaria reforço", detalhe: null, atraso: true, ordem: "1200",
          hora_inicio: "12:00", hora_fim: "18:00", dia_original: d, serie: true, ajustado: false, pode_dia: true, pode_pessoa: true },
      ],
    };
    desenhar(<AgendaPagina />);
    expect(screen.getByText("sobreposições")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Portaria manhã/ }).getAttribute("aria-label")).toMatch(/sobreposto/);
    fireEvent.click(screen.getByRole("button", { name: "Dia" }));
    expect(screen.getByRole("button", { name: "Dia anterior" })).toBeTruthy();
    expect(screen.getAllByText("Durante o dia").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByPlaceholderText("Procurar pessoa…"), { target: { value: "ana" } });
    expect(screen.queryByText("Joaquim Lopes")).toBeNull();
    expect(screen.getByText("Ana Sá")).toBeTruthy();
  });
});

describe("Agenda: turnos vagos e ?pessoa=", () => {
  const hoje = new Date();
  const d = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const agenda = () => ({
    inicio: "x", fim: "x", hoje: d, dias: [], so_proprio: false, vagos_n: 1,
    pessoas: [
      { pessoa_id: "p1", nome: "Joaquim Lopes", primeiro_nome: "Joaquim", cargo: "Porteiro", organization_id: "oc", empresa: "BMConcierge", n_blocos: 1, carga_pct: 10 },
      { pessoa_id: "p2", nome: "Ana Sá", primeiro_nome: "Ana", cargo: "Porteira", organization_id: "oc", empresa: "BMConcierge", n_blocos: 0, carga_pct: 0 },
    ],
    blocos: [
      { dia: d, pessoa_id: null, tipo: "turno", ref_id: "tv", edificio_id: "e1", edificio_nome: "República 50", titulo: "Portaria noite", detalhe: null, atraso: false, ordem: "2000",
        hora_inicio: "20:00", hora_fim: "08:00", dia_original: d, serie: true, ajustado: false, pode_dia: true, pode_pessoa: true },
      { dia: d, pessoa_id: "p1", tipo: "turno", ref_id: "t1", edificio_id: "e1", edificio_nome: "República 50", titulo: "Portaria manhã", detalhe: null, atraso: false, ordem: "0800",
        hora_inicio: "08:00", hora_fim: "16:00", dia_original: d, serie: true, ajustado: false, pode_dia: true, pode_pessoa: true },
    ],
  });
  it("linha «Turnos vagos» no topo com contador; o vago não conta nos blocos; painel com «Deixar vago»", () => {
    estado.agenda = agenda();
    desenhar(<AgendaPagina />);
    expect(screen.getByTestId("agenda-linha-vagos")).toBeTruthy();
    expect(screen.getByLabelText("1 turno vago")).toBeTruthy();
    expect(screen.getByText("vago")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Portaria noite/ })[0]!.getAttribute("aria-label")).toMatch(/vago, sem pessoa/);
    fireEvent.click(screen.getByRole("button", { name: /Portaria manhã/ }));
    expect(screen.getByRole("option", { name: "Deixar vago" })).toBeTruthy();
  });
  it("?pessoa= mostra só essa pessoa, com distintivo para ver todas", () => {
    estado.agenda = agenda();
    render(<MemoryRouter initialEntries={["/edificios/agenda?pessoa=p2"]}><AgendaPagina /></MemoryRouter>);
    expect(screen.getByText("Só Ana Sá")).toBeTruthy();
    expect(screen.queryByText("Joaquim Lopes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver todas as pessoas" }));
    expect(screen.getByText("Joaquim Lopes")).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: "Cartões" }));
    expect(screen.getByText(/Fichas geridas no módulo RH da Olyvia/)).toBeTruthy();
    expect(screen.getByText("Ana Silva")).toBeTruthy();
    expect(screen.getByText("1 pessoa")).toBeTruthy();
    expect(screen.getByText("Seg–Sex 08:00–17:00")).toBeTruthy();
    expect(screen.getByRole("link", { name: "República 50" }).getAttribute("href")).toBe("/edificios/e1");
    expect(screen.getByText("912 000 000")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Carga semanal 25 %" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Atribuir serviço/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Papel no edifício/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Ver Ana Silva na agenda" }).getAttribute("href")).toBe("/edificios/agenda?pessoa=p1");
    expect(screen.queryByRole("button", { name: /Terminar a função/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Abrir ficha no RH" })).toBeNull();
  });
  it("com bmg.equipas.editar (do servidor): atribuir, terminar e certificação; ficha do RH com hr.pessoas.view", () => {
    estado.perms = ["hr.pessoas.view"];
    estado.equipas = { organization_id: "o1", empresa: "BMGest", hoje: "x", semana_inicio: "x", pessoas: [pessoa], permissoes: { editar: true } };
    desenhar(<EquipasPagina />);
    fireEvent.click(screen.getByRole("button", { name: "Cartões" }));
    expect(screen.getByRole("button", { name: /Atribuir serviço/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Papel no edifício/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Terminar a função Afeta em República 50" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Certificação/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Abrir ficha no RH" }).getAttribute("href")).toBe("/rh-exemplo/pessoas/p1");
  });
});

describe("Equipas: quadro de distribuição e «Atribuir serviço»", () => {
  const pessoa = {
    pessoa_id: "p1", nome: "Ana Silva", primeiro_nome: "Ana", cargo: "Auxiliar", telefone: null, email: null,
    horario: [1, 2, 3, 4, 5].map((d) => ({ dia_semana: d, hora_inicio: "08:00", hora_fim: "17:00", nao_trabalha: false })),
    horas_semanais: 40, oficios: [], blocos_semana: 1, carga_pct: 10, edificios: [], certificacao: null,
  };
  const servico = (o: Record<string, unknown>) => ({
    tipo: "limpeza", ref_id: "l1", edificio_id: "e1", edificio_nome: "República 50", organization_id: "o1", empresa_nome: "BMGest", titulo: "Hall",
    detalhe: null, pessoa_id: null, pessoa_nome: null, frequencia_dias: 7, dia_semana: null, hora_inicio: null, hora_fim: null, proxima: "2026-12-16",
    atraso: false, pode_atribuir: true, ...o,
  });
  beforeEach(() => {
    estado.equipas = { organization_id: "o1", empresa: "BMGest", hoje: "x", semana_inicio: "x", pessoas: [pessoa], permissoes: { editar: true } };
    estado.edificios = [{ id: "e1", nome: "República 50", morada: null, zona: "Lisboa", organization_id: "o1", empresas: [{ org_id: "o1", nome_curto: "BMGest", papel: "limpeza" }] }];
  });

  it("sem bmg_ler_servicos: o quadro fica «em preparação» e os cartões continuam", () => {
    desenhar(<EquipasPagina />);
    expect(screen.getByText("Módulo em preparação")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cartões" }));
    expect(screen.getByText("Ana Silva")).toBeTruthy();
  });

  it("Cartões: o título de cada serviço liga ao próprio item (com bmg.edificios.ver)", () => {
    estado.servicos = { servicos: [servico({ pessoa_id: "p1", pessoa_nome: "Ana Silva" })], afetacoes: [] };
    for (const [perms, href] of [[["bmg.edificios.ver"], "/edificios/e1?separador=limpeza&item=l1"], [[], undefined]] as const) {
      estado.perms = [...perms];
      desenhar(<EquipasPagina />);
      fireEvent.click(screen.getByRole("button", { name: "Cartões" }));
      expect(within(screen.getByTestId("bmg-servicos-pessoa")).getByText("Hall")).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Abrir Hall" })?.getAttribute("href")).toBe(href);
      cleanup();
    }
  });

  it("«Por atribuir» por edifício (turno sem pessoa = vago) e a coluna da pessoa com os serviços dela", () => {
    estado.servicos = {
      servicos: [
        servico({}), servico({ tipo: "turno", ref_id: "t1", titulo: "Portaria", dia_semana: 2, hora_inicio: "08:00", hora_fim: "16:00" }),
        servico({ ref_id: "l2", titulo: "Escadas", pessoa_id: "p1", pessoa_nome: "Ana Silva" }),
      ],
      afetacoes: [],
    };
    desenhar(<EquipasPagina />);
    const livres = screen.getByTestId("bmg-por-atribuir");
    expect(within(livres).getByText("1 turno vago", { exact: false })).toBeTruthy();
    expect(within(livres).getAllByTestId("bmg-servico")).toHaveLength(2);
    const coluna = screen.getByTestId("bmg-coluna-pessoa");
    expect(within(coluna).getByText("Ana Silva")).toBeTruthy();
    expect(within(coluna).getAllByTestId("bmg-servico")).toHaveLength(1);
    expect(within(coluna).getByRole("button", { name: /Atribuir serviço/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Desfazer/ }).hasAttribute("disabled")).toBe(true);
  });

  it("assistente: edifício → serviço por atribuir → confirmar grava com bmg_atribuir_servico", async () => {
    estado.servicos = { servicos: [servico({})], afetacoes: [] };
    desenhar(<EquipasPagina />);
    fireEvent.click(within(screen.getByTestId("bmg-coluna-pessoa")).getByRole("button", { name: /Atribuir serviço/ }));
    const painel = screen.getByTestId("bmg-assistente-servico");
    fireEvent.click(within(painel).getByRole("radio", { name: /República 50/ }));
    fireEvent.click(within(painel).getByRole("button", { name: /Seguinte/ }));
    fireEvent.click(within(painel).getByRole("radio", { name: /^Limpeza$/ }));
    fireEvent.click(within(painel).getByRole("radio", { name: /Hall/ }));
    fireEvent.click(within(painel).getByRole("button", { name: /Rever/ }));
    expect(within(painel).getByTestId("bmg-previsao-semana")).toBeTruthy();
    fireEvent.click(within(painel).getByRole("button", { name: /^Atribuir$/ }));
    await waitFor(() => expect(estado.atribuir).toHaveBeenCalledWith({ tipo: "limpeza", ref: "l1", pessoa: "p1", pessoaNome: "Ana Silva" }));
  });
});
