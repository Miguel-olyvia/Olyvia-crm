// BMG-Services (16/12): Faturação — «Extras por faturar» (KPI do servidor) e a tabela «Extras fora de contrato» saem da mesma
// leitura (bmg_ler_ocorrencias, «todas») e com a mesma regra do servidor: fora do contrato e orçamento > 0.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FaturacaoPagina } from "./FaturacaoPagina";
import { ehExtraPorFaturar, extrasPorFaturar } from "./regrasFaturacao";

const estado = vi.hoisted(() => ({ perms: [] as string[], pedidos: [] as Array<{ nome: string; params: Record<string, unknown> }>, resposta: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.includes(p) }) }));
vi.mock("@/hooks/useOrgContexto", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useOrgContexto")>()),
  useOrgContextoAtivo: () => ({ tema: "bmg", corAcento: null, tipoNegocio: "gestao_fm", modulos: { bmg_edificios: true } }),
}));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({
  ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()),
  rpcBmg: async (nome: string, params: Record<string, unknown>) => { estado.pedidos.push({ nome, params }); return estado.resposta; },
}));

const oc = (id: string, extra: Partial<Record<string, unknown>>) => ({
  id, numero: `OC-${id}`, edificio_id: `ed-${id}`, edificio_nome: `Edifício ${id}`, organization_id: "o2", empresa: "BM24",
  titulo: `Fuga ${id}`, tipo: "corretiva", prioridade: "alta", estado: "aberta", criada_em: `2026-12-0${id}T10:00:00Z`,
  fora_contrato: false, orcamento_extra: 0, estimativa: null, material_n: 0, pode_editar: false, pode_executar: false, pode_aprovar: false, ...extra,
});

const ITENS = [
  oc("1", { fora_contrato: true, orcamento_extra: 180 }),
  oc("2", { fora_contrato: true, orcamento_extra: 0 }), // por orçamentar: o servidor não conta
  oc("3", { fora_contrato: false, orcamento_extra: 90 }), // dentro da avença: não conta
  oc("4", { fora_contrato: true, orcamento_extra: 1250.5, estado: "resolvida" }), // resolvida: conta (o servidor não filtra o estado)
];

const desenhar = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><FaturacaoPagina /></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  estado.perms = ["bmg.ocorrencias.ver"];
  estado.pedidos = [];
  estado.resposta = { total: ITENS.length, limite: 200, offset: 0, kpis: { abertas: 3, sla_ultrapassado: 0, sla_em_risco: 0, extras_por_faturar: 2 }, itens: ITENS };
});
afterEach(cleanup);

describe("regra dos extras por faturar (= servidor: fora AND extra > 0)", () => {
  it("só fora do contrato e com orçamento > 0, do mais recente para o mais antigo", () => {
    expect(ehExtraPorFaturar({ fora_contrato: true, orcamento_extra: 0 })).toBe(false);
    expect(ehExtraPorFaturar({ fora_contrato: true, orcamento_extra: null })).toBe(false);
    expect(ehExtraPorFaturar({ fora_contrato: false, orcamento_extra: 10 })).toBe(false);
    expect(ehExtraPorFaturar({ fora_contrato: true, orcamento_extra: 0.01 })).toBe(true);
    expect(extrasPorFaturar(ITENS).map((o) => o.id)).toEqual(["4", "1"]);
  });
});

describe("Faturação: extras fora de contrato", () => {
  it("o KPI e a tabela mostram o mesmo número, da mesma leitura", async () => {
    desenhar();
    const linhas = await screen.findAllByTestId("bmg-linha-extra");
    const kpi = screen.getByText("Extras por faturar").closest(".bmg-kpi");
    expect(kpi?.textContent).toContain(String(linhas.length));
    expect(linhas.length).toBe(2);
    expect(estado.pedidos.every((p) => p.nome === "bmg_ler_ocorrencias" && (p.params.p_filtros as { estado: string }).estado === "todas")).toBe(true);
  });

  it("colunas: ligação à ocorrência e ao edifício, empresa, estado, orçamento e «Por faturar»", async () => {
    desenhar();
    const [primeira] = await screen.findAllByTestId("bmg-linha-extra");
    const c = within(primeira!);
    expect(c.getByRole("link", { name: /OC-4/ }).getAttribute("href")).toBe("/edificios/ocorrencias?ocorrencia=4");
    expect(c.getByRole("link", { name: "Edifício 4" }).getAttribute("href")).toBe("/edificios/ed-4");
    expect(c.getByText("BM24")).toBeTruthy();
    expect(c.getByText("Resolvida")).toBeTruthy();
    expect(primeira!.textContent).toMatch(/1250,50/);
    expect(c.getByText("Por faturar")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Marcar como faturado/ }).getAttribute("aria-disabled")).toBe("true");
  });

  it("sem bmg.ocorrencias.ver: não pede, KPI «—» e tabela sem linhas", () => {
    estado.perms = [];
    desenhar();
    expect(estado.pedidos.length).toBe(0);
    expect(screen.getByText("Extras por faturar").closest(".bmg-kpi")?.textContent).toContain("—");
    expect(screen.queryAllByTestId("bmg-linha-extra").length).toBe(0);
  });
});
