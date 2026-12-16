// BMG-Services (fase 3): Contratos (avenças) com dados simulados das RPC (bmg_ler_contratos, bmg_ler_contrato,
// bmg_ler_prazos_contratos). KPI e «Renovações a tratar» do servidor; lista e filtro; ações só com pode_criar / pode_editar
// (Direção/Financeiro); BM24 só leitura; gestor FM vê os prazos das outras empresas SEM valores; erros com a mensagem do servidor.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ContratosPagina } from "./ContratosPagina";
import { acoesContrato, filtrarContratos, prazosSoDePrazo } from "./regrasContratos";
import type { Contrato, DetalheContrato, PaginaContratos, PrazoContrato } from "@/hooks/bmg/tiposF3";

const estado = vi.hoisted(() => ({
  pedidos: [] as Array<{ nome: string; params: Record<string, unknown> }>,
  respostas: {} as Record<string, unknown>,
  falhas: {} as Record<string, string>,
  toasts: [] as Array<{ title?: string; description?: string }>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => false }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (t: { title?: string; description?: string }) => { estado.toasts.push(t); } }));
vi.mock("@/hooks/useOrgContexto", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useOrgContexto")>()),
  useOrgContextoAtivo: () => ({ tema: "bmg", corAcento: null, tipoNegocio: "gestao_fm", modulos: { bmg_edificios: true } }),
}));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => {
  const real = await orig<typeof import("@/hooks/bmg/rpcBmg")>();
  return {
    ...real,
    rpcBmg: async (nome: string, params: Record<string, unknown>) => {
      estado.pedidos.push({ nome, params });
      if (estado.falhas[nome]) throw new real.ErroBmg({ code: "P0001", message: estado.falhas[nome] });
      return estado.respostas[nome] ?? null;
    },
  };
});

// o Checkbox (radix) mede-se com ResizeObserver, que o jsdom não tem
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const ct = (id: string, x: Partial<Contrato> = {}): Contrato => ({
  id, numero: `CT-2026-000${id}`, edificio_id: `ed-${id}`, edificio_nome: `Edifício ${id}`, organization_id: "o1", empresa: "BMGest",
  servico_codigo: "S1", servico_nome: "Facility Management", service_id: null, valor_mensal_inicial: 1500, valor_mensal: 1500,
  periodicidade: "mensal", inicio: "2026-01-01", duracao_meses: 12, renovacao: "2027-01-01", dias_para_renovacao: 16,
  renovacao_automatica: true, aviso_denuncia_dias: 60, denuncia_ate: "2026-11-02", dias_para_denuncia: -44, sla_urgente_h: 4,
  sla_normal_h: 24, consumiveis_modo: "incluido", atualizacao_indice: "ipc_ine", atualizacao_pct_prevista: 2.5, estado: "ativo",
  estado_vista: "em_renovacao", ativado_em: "2026-01-01", denunciado_em: null, denuncia_por: null, denuncia_motivo: null, fim_em: null,
  terminado_motivo: null, origem: "manual", oportunidade_id: null, notas: null, ultima_atualizacao: null, pode_editar: true, ...x,
});

const LISTA = [
  ct("1"),
  ct("2", { edificio_nome: "Edifício Sol", servico_codigo: "S2", servico_nome: "Manutenção", organization_id: "o2", empresa: "BM24", valor_mensal: 3000, dias_para_renovacao: 200, renovacao: "2027-07-04", estado_vista: "ativo" }),
  ct("3", { estado: "denunciado", estado_vista: "denunciado", fim_em: "2026-12-31", denunciado_em: "2026-10-01", denuncia_por: "cliente" }),
];

const pagina = (itens: Contrato[], pode: boolean): PaginaContratos => ({
  total: itens.length, limite: 200, offset: 0, pode_criar: pode,
  kpis: { ativos: 2, valor_mensal: 4500, valor_anual: 54000, renovacoes_60d: 1, denuncias_15d: 0, propostas: 0 },
  renovacoes: [{ id: "1", edificio_nome: "Edifício 1", empresa: "BMGest", servico_nome: "Facility Management", renovacao: "2027-01-01", dias: 16,
    denuncia_ate: "2026-11-02", valor_mensal: 1500, valor_atualizado: 1537.5, atualizacao_pct_prevista: 2.5 }],
  itens: itens.map((c) => ({ ...c, pode_editar: pode && c.pode_editar })),
});

const detalhe = (c: Contrato): DetalheContrato => ({ ...c, atualizacoes: [], eventos: [{ tipo: "criado", em: "2026-01-01T10:00:00Z", texto: "Contrato criado", dados: null, por_nome: "Ana" }], avencas: [] });

const desenhar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ContratosPagina /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  estado.pedidos = [];
  estado.falhas = {};
  estado.toasts = [];
  estado.respostas = { bmg_ler_contratos: pagina(LISTA, true), bmg_ler_prazos_contratos: [], bmg_ler_contrato: detalhe(LISTA[0]!) };
});
afterEach(cleanup);

describe("regras de ecrã dos contratos", () => {
  it("as ações seguem o estado (como as guardas das RPC) e só com pode_editar", () => {
    expect(acoesContrato(ct("1", { estado: "proposta", estado_vista: "proposta" }))).toMatchObject({ ativar: true, denunciar: false, renovar: false, atualizar: false });
    expect(acoesContrato(ct("1"))).toMatchObject({ ativar: false, renovar: true, denunciar: true, atualizar: true, retirarDenuncia: false });
    expect(acoesContrato(ct("1", { dias_para_renovacao: 200 })).renovar).toBe(false);
    expect(acoesContrato(ct("3", { estado: "denunciado", fim_em: "2099-01-01" })).retirarDenuncia).toBe(true);
    expect(Object.values(acoesContrato(ct("1", { pode_editar: false }))).some(Boolean)).toBe(false);
    expect(Object.values(acoesContrato(ct("1", { estado: "terminado" }))).some(Boolean)).toBe(false);
  });

  it("filtro e prazos das outras empresas", () => {
    expect(filtrarContratos(LISTA, "denunciado", "").map((c) => c.id)).toEqual(["3"]);
    expect(filtrarContratos(LISTA, "", "sol").map((c) => c.id)).toEqual(["2"]);
    const p = { id: "9" } as PrazoContrato;
    expect(prazosSoDePrazo([{ id: "1" } as PrazoContrato, p], LISTA)).toEqual([p]);
  });
});

describe("Contratos (avenças) com dados", () => {
  it("KPI, «Renovações a tratar» e a lista vêm do servidor", async () => {
    desenhar();
    const linhas = await screen.findAllByTestId("bmg-linha-contrato");
    expect(linhas.length).toBe(3);
    expect(screen.getByText("Contratos ativos", { selector: ".bmg-kpi-l" }).closest(".bmg-kpi")?.textContent).toContain("2");
    expect(screen.getByText("Valor mensal", { selector: ".bmg-kpi-l" }).closest(".bmg-kpi")?.textContent).toMatch(/4\s?500,00/);
    expect(screen.getByText("Valor anual", { selector: ".bmg-kpi-l" }).closest(".bmg-kpi")?.textContent).toMatch(/54\s?000,00/);
    expect(screen.getByText("Renovações em 60 dias", { selector: ".bmg-kpi-l" }).closest(".bmg-kpi")?.className).toContain("alerta");
    const [r] = screen.getAllByTestId("bmg-renovacao");
    expect(r!.textContent).toMatch(/Renova a 01\/01\/2027 \(em 16 dias\)/);
    expect(r!.textContent).toMatch(/1537,50/);
    expect(estado.pedidos.find((p) => p.nome === "bmg_ler_contratos")?.params).toMatchObject({ p_org: "o1", p_filtros: { estado: "todos" } });
  });

  it("filtro de estado com «Denunciado» e vista em cartões", async () => {
    desenhar();
    await screen.findAllByTestId("bmg-linha-contrato");
    const filtro = screen.getByRole("combobox");
    expect(Array.from(filtro.querySelectorAll("option")).map((o) => o.textContent)).toContain("Denunciado");
    fireEvent.change(filtro, { target: { value: "denunciado" } });
    expect(screen.getAllByTestId("bmg-linha-contrato").length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Cartões" }));
    expect(screen.getAllByTestId("bmg-cartao-contrato").length).toBe(1);
  });

  it("Direção/Financeiro: «Novo contrato» e, na ficha, as ações do estado; terminar pede o motivo", async () => {
    desenhar();
    expect(await screen.findByRole("button", { name: /Novo contrato/ })).toBeTruthy();
    expect(screen.queryByText("só leitura")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Abrir o contrato CT-2026-0001" }));
    expect(await screen.findByRole("button", { name: /Denunciar/ })).toBeTruthy();
    for (const n of [/^Editar$/, /Terminar/, /Renovar/, /Atualização anual/]) expect(screen.getByRole("button", { name: n })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Ativar$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Retirar denúncia/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Terminar/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Terminar o contrato?" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Terminar contrato" }));
    expect(await within(dialogo).findByText("O motivo é obrigatório.")).toBeTruthy();
    expect(estado.pedidos.some((p) => p.nome === "bmg_terminar_contrato")).toBe(false);
    fireEvent.change(within(dialogo).getByLabelText("Motivo"), { target: { value: "Revogação por acordo" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Terminar contrato" }));
    await waitFor(() => expect(estado.pedidos.find((p) => p.nome === "bmg_terminar_contrato")?.params).toMatchObject({ p_id: "1", p_motivo: "Revogação por acordo" }));
  });

  it("erro do servidor: toast com a mensagem dele (sem o código BMG)", async () => {
    estado.respostas.bmg_ler_contrato = detalhe(ct("1", { estado: "proposta", estado_vista: "proposta", ativado_em: null }));
    estado.falhas.bmg_ativar_contrato = "BMG005: a data de renovação já passou; corrija o início/duração antes de ativar.";
    desenhar();
    await screen.findAllByTestId("bmg-linha-contrato");
    fireEvent.click(screen.getByRole("button", { name: "Abrir o contrato CT-2026-0001" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Ativar$/ }));
    const dialogo = await screen.findByRole("dialog", { name: "Ativar o contrato?" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Ativar contrato" }));
    await waitFor(() => expect(estado.toasts.some((t) => t.description === "a data de renovação já passou; corrija o início/duração antes de ativar.")).toBe(true));
    expect(screen.getByRole("dialog", { name: "Ativar o contrato?" })).toBeTruthy();
  });

  it("BM24 / BMClean: só leitura — sem «Novo contrato» e sem ações na ficha", async () => {
    estado.respostas.bmg_ler_contratos = pagina(LISTA, false);
    estado.respostas.bmg_ler_contrato = detalhe(ct("1", { pode_editar: false }));
    desenhar();
    await screen.findAllByTestId("bmg-linha-contrato");
    expect(screen.queryByRole("button", { name: /Novo contrato/ })).toBeNull();
    expect(screen.getAllByText("só leitura").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Abrir o contrato CT-2026-0001" }));
    await screen.findByText("Contrato criado", { exact: false });
    for (const n of [/Denunciar/, /Terminar/, /Renovar/, /Atualização anual/, /^Editar$/]) expect(screen.queryByRole("button", { name: n })).toBeNull();
  });

  it("gestor FM: os contratos da BMGest e, das outras empresas, só os prazos — sem valores", async () => {
    estado.respostas.bmg_ler_contratos = pagina([LISTA[0]!], false);
    estado.respostas.bmg_ler_prazos_contratos = [
      { ...LISTA[0]!, gestor_pessoa_id: null },
      { id: "9", numero: "CT-2026-0009", edificio_id: "ed-1", edificio_nome: "Edifício 1", gestor_pessoa_id: "p1", organization_id: "o3", empresa: "BMClean",
        servico_codigo: "S3", servico_nome: "Limpeza", estado: "ativo", estado_vista: "ativo", renovacao: "2027-06-01", dias_para_renovacao: 167,
        renovacao_automatica: true, denuncia_ate: "2027-04-02", dias_para_denuncia: 107, fim_em: null },
    ];
    desenhar();
    const prazos = await screen.findAllByTestId("bmg-linha-prazo");
    expect(prazos.length).toBe(1);
    expect(prazos[0]!.textContent).toContain("Limpeza");
    expect(prazos[0]!.textContent).toContain("02/04/2027");
    expect(prazos[0]!.textContent).not.toMatch(/€/);
    expect(screen.getByRole("heading", { name: "Prazos dos contratos das outras empresas" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Novo contrato/ })).toBeNull();
  });

  it("«Novo contrato»: as empresas vêm da ligação do edifício (concierge da BMConcierge, não assumido BMGest)", async () => {
    estado.respostas.bmg_ler_carteira = { total: 1, limite: 200, offset: 0, itens: [{
      id: "ed-9", nome: "Edifício Mar", morada: null, zona: null, lat: null, lng: null, tipo: null, nivel: null, modelo: null, estado: "ativo",
      organization_id: "o1", foto_url: null, servicos: [], ocorrencias_abertas: { total: 0, urgente: 0, alta: 0 }, maquete: null,
      empresas: [{ org_id: "o1", nome_curto: "BMGest", papel: "gestor" }, { org_id: "o4", nome_curto: "BMConcierge", papel: "concierge" }],
    }] };
    estado.respostas.bmg_guardar_contrato = "novo";
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: /Novo contrato/ }));
    const d = await screen.findByRole("dialog", { name: "Novo contrato" });
    await waitFor(() => expect(within(d).getByRole("option", { name: "Edifício Mar" })).toBeTruthy());
    fireEvent.change(within(d).getByLabelText("Edifício"), { target: { value: "ed-9" } });
    fireEvent.change(within(d).getByLabelText("Serviço"), { target: { value: "S4" } });
    const empresa = within(d).getByLabelText("Empresa que presta") as HTMLSelectElement;
    expect(Array.from(empresa.querySelectorAll("option")).map((o) => o.textContent)).toEqual(expect.arrayContaining(["BMGest", "BMConcierge"]));
    expect(empresa.value).toBe("o4");
    fireEvent.change(within(d).getByLabelText(/Valor mensal/), { target: { value: "900" } });
    fireEvent.click(within(d).getByRole("button", { name: "Criar contrato" }));
    await waitFor(() => expect(estado.pedidos.find((p) => p.nome === "bmg_guardar_contrato")?.params).toMatchObject({
      p_dados: { edificio_id: "ed-9", organization_id: "o4", servico_codigo: "S4", valor_mensal_inicial: 900, estado: "proposta" },
    }));
  });
});
