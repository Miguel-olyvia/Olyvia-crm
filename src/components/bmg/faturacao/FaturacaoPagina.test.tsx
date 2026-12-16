// BMG-Services (fase 3): Faturação com dados simulados (bmg_ler_faturacao, bmg_ler_faturas, bmg_ler_fatura). KPI do servidor;
// «Extras por faturar» e a coluna «Faturado» com o mesmo critério (fatura_id NULL); «Gerar avenças do mês (n)» e «Marcar como
// faturado» só com pode_editar; o registo pede n.º, data e total com IVA; anular pede confirmação e motivo; nunca «Emitir».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FaturacaoPagina } from "./FaturacaoPagina";
import { ehExtraPorFaturar, extrasPorFaturar, itensDoGrupo, somarMes } from "./regrasFaturacao";
import type { AvencaMes, DetalheFatura, ExtraFaturacao, Fatura, PaginaFaturacao } from "@/hooks/bmg/tiposF3";

const estado = vi.hoisted(() => ({
  perms: [] as string[],
  pedidos: [] as Array<{ nome: string; params: Record<string, unknown> }>,
  respostas: {} as Record<string, unknown>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/useOrgContexto", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useOrgContexto")>()),
  useOrgContextoAtivo: () => ({ tema: "bmg", corAcento: null, tipoNegocio: "gestao_fm", modulos: { bmg_edificios: true } }),
}));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({
  ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()),
  rpcBmg: async (nome: string, params: Record<string, unknown>) => { estado.pedidos.push({ nome, params }); return estado.respostas[nome] ?? null; },
}));

// o Checkbox (radix) mede-se com ResizeObserver, que o jsdom não tem
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const av = (id: string, x: Partial<AvencaMes> = {}): AvencaMes => ({
  id, contrato_id: `c${id}`, contrato_numero: `CT-2026-000${id}`, edificio_id: "ed1", edificio_nome: "Edifício Aurora", organization_id: "o2", empresa: "BM24",
  servico_codigo: "S2", servico_nome: "Manutenção", periodicidade: "mensal", meses: 1, valor: 800, limite_faturacao: "2026-12-10", estado: "por_faturar",
  fatura_id: null, fatura_numero: null, fatura_data: null, anulada_motivo: null, pode_editar: true, ...x,
});
const ex = (id: string, x: Partial<ExtraFaturacao> = {}): ExtraFaturacao => ({
  ocorrencia_id: id, numero: `OC-${id}`, titulo: `Fuga ${id}`, edificio_id: "ed1", edificio_nome: "Edifício Aurora", organization_id: "o2", empresa: "BM24",
  estado: "resolvida", orcamento: 180, faturado_valor: null, faturado_em: null, fatura_id: null, fatura_numero: null, pode_editar: true, ...x,
});

const pagina = (pode: boolean): PaginaFaturacao => ({
  mes: "2026-12-01", limite_faturacao: "2026-12-10", pode_editar: pode,
  kpis: { a_faturar: 2400, avencas_por_faturar: 2, avencas_por_gerar: 3, extras_por_faturar: 1, extras_por_faturar_valor: 180, em_atraso: 615 },
  avencas: [av("1"), av("2", { edificio_id: "ed2", edificio_nome: "Edifício Sol", organization_id: "o1", empresa: "BMGest", servico_nome: "Facility Management", valor: 1200 }),
    av("3", { estado: "faturada", fatura_id: "f1", fatura_numero: "FT M/12", fatura_data: "2026-12-05", valor: 400 })].map((a) => ({ ...a, pode_editar: pode })),
  extras: [ex("7"), ex("8", { fatura_id: "f1", fatura_numero: "FT M/12", faturado_em: "2026-12-05", faturado_valor: 250, orcamento: 250 })].map((x) => ({ ...x, pode_editar: pode })),
  cobranca: [{ edificio_id: "ed1", edificio_nome: "Edifício Aurora", faturado: 1107, cobrado: 492, em_atraso: 615, estado: "em_atraso" }],
});

const fatura = (pode: boolean): Fatura => ({
  id: "f1", numero: "FT M/12", organization_id: "o2", empresa: "BM24", edificio_id: "ed1", edificio_nome: "Edifício Aurora", data_emissao: "2026-12-05",
  data_vencimento: "2026-12-20", valor_sem_iva: 650, valor_total: 799.5, cobrado: 0, em_divida: 799.5, estado: "registada", estado_cobranca: "por_vencer",
  tipo: "misto", meses: ["2026-12"], anulada_em: null, anulada_motivo: null, notas: null, created_by_nome: "Rita", pode_editar: pode,
});

const desenhar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><FaturacaoPagina /></MemoryRouter>
  </QueryClientProvider>,
);

const usar = (pode: boolean) => {
  estado.respostas = {
    bmg_ler_faturacao: pagina(pode),
    bmg_ler_faturas: { total: 1, limite: 50, offset: 0, itens: [fatura(pode)] },
    bmg_ler_fatura: { ...fatura(pode), avencas: [], extras: [], cobrancas: [] } satisfies DetalheFatura,
  };
};

beforeEach(() => { estado.perms = ["bmg.ocorrencias.ver"]; estado.pedidos = []; usar(true); });
afterEach(cleanup);

describe("regras da faturação", () => {
  it("extra por faturar = sem fatura registada (o critério do KPI); grupo = mesma empresa e edifício", () => {
    expect(ehExtraPorFaturar({ fatura_id: null })).toBe(true);
    expect(ehExtraPorFaturar({ fatura_id: "f1" })).toBe(false);
    const p = pagina(true);
    expect(extrasPorFaturar(p.extras).length).toBe(p.kpis.extras_por_faturar);
    const g = itensDoGrupo("ed1|o2", p.avencas, p.extras);
    expect(g.avencas.map((a) => a.id)).toEqual(["1"]);
    expect(g.extras.map((x) => x.ocorrencia_id)).toEqual(["7"]);
    expect(somarMes("2026-12-01", 1)).toBe("2027-01-01");
    expect(somarMes("2026-01-01", -1)).toBe("2025-12-01");
  });
});

describe("Faturação com dados", () => {
  it("KPI do servidor, avenças, extras (faturado / por faturar), cobrança e faturas; nunca «Emitir»", async () => {
    desenhar();
    const linhas = await screen.findAllByTestId("bmg-linha-avenca");
    expect(linhas.length).toBe(3);
    expect(screen.getByText(/^A faturar em /).closest(".bmg-kpi")?.textContent).toMatch(/2400,00/);
    expect(screen.getByText("Por faturar", { selector: ".bmg-kpi-l" }).closest(".bmg-kpi")?.textContent).toMatch(/2.*3 avenças por gerar/);
    const kpiExtras = screen.getByText("Extras por faturar").closest(".bmg-kpi");
    const extras = screen.getAllByTestId("bmg-linha-extra");
    expect(extras.length).toBe(2);
    const porFaturar = extras.filter((l) => within(l).queryByText("Por faturar"));
    expect(kpiExtras?.textContent).toContain(String(porFaturar.length));
    expect(extras[1]!.textContent).toMatch(/Faturado 05\/12\/2026 · FT M\/12/);
    expect(within(extras[0]!).getByRole("link", { name: /OC-7/ }).getAttribute("href")).toBe("/edificios/ocorrencias?ocorrencia=7");
    expect(screen.getByText("Em atraso", { selector: ".bmg-kpi-l" }).closest(".bmg-kpi")?.textContent).toMatch(/615,00/);
    expect(screen.getAllByTestId("bmg-linha-condominio").length).toBe(1);
    expect((await screen.findAllByTestId("bmg-linha-fatura")).length).toBe(1);
    expect(screen.queryByText(/Emitir/)).toBeNull();
    expect(screen.getByText(/software de faturação certificado/)).toBeTruthy();
  });

  it("sem pode_editar: nem «Gerar avenças», nem «Marcar como faturado», nem «Faturar extra»", async () => {
    usar(false);
    desenhar();
    await screen.findAllByTestId("bmg-linha-avenca");
    expect(screen.queryByRole("button", { name: /Gerar avenças do mês/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Marcar como faturado/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Faturar o extra/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Abrir a fatura FT M/12" }));
    await screen.findByText("Ainda sem pagamentos.");
    expect(screen.queryByRole("button", { name: /Registar pagamento/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Anular registo/ })).toBeNull();
  });

  it("«Gerar avenças do mês (n)» confirma e chama a RPC do mês", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Gerar avenças do mês (3)" }));
    const d = await screen.findByRole("dialog");
    fireEvent.click(within(d).getByRole("button", { name: "Gerar 3 avenças" }));
    await waitFor(() => expect(estado.pedidos.find((p) => p.nome === "bmg_gerar_avencas")?.params).toMatchObject({ p_org: "o1" }));
  });

  it("«Marcar como faturado»: n.º, data e total com IVA; só os itens da mesma empresa e edifício", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Marcar como faturado: Edifício Aurora · Manutenção" }));
    const d = await screen.findByRole("dialog", { name: "Marcar como faturado" });
    expect(within(d).getAllByRole("checkbox").length).toBe(2); // avença 1 + extra 7 (a avença do Edifício Sol é de outro grupo)
    fireEvent.click(within(d).getByRole("button", { name: "Registar fatura" }));
    expect(await within(d).findByText(/número da fatura/)).toBeTruthy();
    expect(estado.pedidos.some((p) => p.nome === "bmg_registar_fatura")).toBe(false);
    fireEvent.change(within(d).getByLabelText(/N\.º da fatura/), { target: { value: "FT M/13" } });
    fireEvent.change(within(d).getByLabelText(/Total da fatura com IVA/), { target: { value: "984" } });
    fireEvent.click(within(d).getByRole("checkbox", { name: /Extra OC-7/ }));
    fireEvent.click(within(d).getByRole("button", { name: "Registar fatura" }));
    await waitFor(() => expect(estado.pedidos.find((p) => p.nome === "bmg_registar_fatura")?.params).toMatchObject({
      p_dados: { edificio_id: "ed1", organization_id: "o2", numero: "FT M/13", valor_total: 984, avencas: ["1"], ocorrencias: ["7"] },
    }));
  });

  it("ficha da fatura: anular o registo pede confirmação e motivo", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Abrir a fatura FT M/12" }));
    fireEvent.click(await screen.findByRole("button", { name: /Anular registo/ }));
    const d = await screen.findByRole("dialog", { name: "Anular o registo da fatura?" });
    fireEvent.click(within(d).getByRole("button", { name: "Anular registo" }));
    expect(await within(d).findByText("O motivo é obrigatório.")).toBeTruthy();
    expect(estado.pedidos.some((p) => p.nome === "bmg_anular_fatura")).toBe(false);
    fireEvent.change(within(d).getByLabelText("Motivo"), { target: { value: "Número errado" } });
    fireEvent.click(within(d).getByRole("button", { name: "Anular registo" }));
    await waitFor(() => expect(estado.pedidos.find((p) => p.nome === "bmg_anular_fatura")?.params).toEqual({ p_id: "f1", p_motivo: "Número errado" }));
  });

  it("KPI «Em atraso» filtra as faturas registadas pela cobrança em atraso", async () => {
    desenhar();
    await screen.findAllByTestId("bmg-linha-fatura");
    fireEvent.click(screen.getByRole("button", { name: /Mostrar só as faturas em atraso/ }));
    await waitFor(() => expect(estado.pedidos.filter((p) => p.nome === "bmg_ler_faturas").pop()?.params).toMatchObject({ p_filtros: { cobranca: "em_atraso" } }));
  });
});
