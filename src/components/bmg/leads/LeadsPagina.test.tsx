// BMG-Services (fase 2): Leads de edifícios ligadas a bmg_ler_leads. Funil com cartões (coluna certa, D+n, selos ICP/SQL/Ficha,
// alerta do dia 30, valor por coluna), as setas movem UM passo (avançar chama o servidor com a lead; recuar com a proposta
// apresentada pede confirmação) e os botões por permissão (sem bmg.comercial.editar: sem «Nova lead» nem setas).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LeadsPagina } from "./LeadsPagina";
import { COLUNAS_FUNIL } from "./regrasLeads";
import type { CartaoLead, LeadsLidas } from "@/hooks/bmg/tiposF2";

const est = vi.hoisted(() => ({ dados: null as unknown, avancar: vi.fn(), recuar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useLeads", () => ({
  useLeads: () => ({ dados: est.dados, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useAvancarLead: () => ({ mutate: est.avancar, isPending: false }),
  useRecuarLead: () => ({ mutate: est.recuar, isPending: false }),
  useGuardarLead: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useFecharLead: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useGuardarOrcamentoLead: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const cartao = (x: Partial<CartaoLead>): CartaoLead => ({
  id: "l1", numero: "LD-2026-0001", nome: "Lead", organization_id: "o1", nicho: "Banca", direcao: "inbound", origem: "Site", contacto_nome: "Ana",
  decisor_cargo: "COO", zona: "Lisboa", localizacao: null, servicos: ["S1", "S3"], etapa: "entrada", etapa_idx: 0, coluna: "entrada",
  etapa_desde: "2026-12-01", classificacao: null, resultado: null, fechada_em: null, responsavel_pessoa_id: null, responsavel_nome: null,
  proxima_acao: null, gates: { icp: "por", sql: "por", ficha: false }, ficha_pct: 0, preco_mensal: null, proposta_apresentada_em: null,
  d_mais: null, valida_ate: null, alerta_d30: false, reativacoes: [], fecho_fase: null, fecho_concorrente: null, edificio_id: null, demo: true, ...x,
});

const leads: CartaoLead[] = [
  cartao({ id: "a", nome: "Torre Alfa", gates: { icp: "falha", sql: "por", ficha: false } }),
  cartao({ id: "b", nome: "Edifício Beta", etapa: "orcamento", etapa_idx: 6, coluna: "orcamento", classificacao: "sql", ficha_pct: 100,
    gates: { icp: "ok", sql: "ok", ficha: true }, preco_mensal: 4200 }),
  cartao({ id: "c", nome: "Centro Gama", etapa: "r2", etapa_idx: 8, coluna: "r2", classificacao: "sql", d_mais: 31, valida_ate: "2026-12-15",
    alerta_d30: true, preco_mensal: 5000, ficha_pct: 100, gates: { icp: "ok", sql: "ok", ficha: true } }),
  cartao({ id: "d", nome: "Parque Delta", etapa: "fecho", etapa_idx: 10, coluna: "ganha", resultado: "ganha", edificio_id: "e1" }),
];
const dados = (pode: boolean): LeadsLidas => ({
  leads, pode_editar: pode,
  kpis: { em_curso: 3, mql_sql: 2, em_proposta: 1, valor_mensal_proposta: 5000, ganhas: 1, fechadas: 1, sem_estado_d30: 1 },
  funil: [{ etapa: "entrada", n: 1 }, { etapa: "orcamento", n: 1 }, { etapa: "r2", n: 1 }],
});

const desenhar = () => render(<MemoryRouter><LeadsPagina /></MemoryRouter>);
beforeEach(() => { est.dados = dados(true); est.avancar.mockReset(); est.recuar.mockReset(); });
afterEach(cleanup);

describe("Leads de edifícios", () => {
  it("funil com as 14 colunas e cada cartão na sua coluna (resultado à frente da etapa)", () => {
    desenhar();
    const funil = screen.getByRole("list", { name: "Funil das leads de edifícios" });
    const colunas = within(funil).getAllByRole("listitem");
    expect(colunas.map((c) => c.getAttribute("data-etapa"))).toEqual([...COLUNAS_FUNIL]);
    const col = (n: string) => colunas.find((c) => c.getAttribute("data-etapa") === n)!;
    expect(col("Entrada").querySelector("article[data-lead='a']")).toBeTruthy();
    expect(col("Orçamento").querySelector("article[data-lead='b']")).toBeTruthy();
    expect(col("R2").querySelector("article[data-lead='c']")).toBeTruthy();
    expect(col("Ganha").querySelector("article[data-lead='d']")).toBeTruthy();
    expect(col("Fecho").querySelector("article")).toBeNull();
    expect(col("Orçamento").querySelector("[data-valor-coluna]")?.textContent).toMatch(/4200,00\s?€\/mês|4\.200,00\s?€\/mês/);
  });

  it("cartão: selos ICP/SQL/Ficha, D+n e o aviso «sem estado ao dia 30»", () => {
    desenhar();
    const a = document.querySelector("article[data-lead='a']")!;
    expect(a.querySelector("[data-gate='ICP']")?.getAttribute("data-estado")).toBe("falha");
    expect(a.querySelector("[data-gate='SQL']")?.getAttribute("data-estado")).toBe("por");
    const c = document.querySelector("article[data-lead='c']") as HTMLElement;
    expect(within(c).getByText("D+31", { selector: "[data-dmais]" })).toBeTruthy();
    expect(within(c).getByText(/sem estado!/)).toBeTruthy();
    expect(within(screen.getByRole("alert")).getByText("Centro Gama")).toBeTruthy();
    expect(screen.getByText(/1 sem estado ao dia 30/)).toBeTruthy();
    expect(within(document.querySelector("article[data-lead='d']") as HTMLElement).getByRole("link", { name: /Edifício/ }).getAttribute("href")).toBe("/edificios/e1");
  });

  it("as setas movem só UM passo: avançar pede ao servidor a lead (a etapa seguinte decide-a o servidor)", () => {
    desenhar();
    const b = document.querySelector("article[data-lead='b']") as HTMLElement;
    const av = within(b).getByRole("button", { name: "Avançar Edifício Beta para Proposta" });
    fireEvent.click(av);
    expect(est.avancar).toHaveBeenCalledTimes(1);
    expect(est.avancar).toHaveBeenCalledWith({ id: "b" });
    // não há forma de saltar etapas: só setas para a etapa anterior e a seguinte
    expect(within(b).getAllByRole("button").map((x) => x.getAttribute("aria-label"))).toEqual([
      "Recuar Edifício Beta para Diagnóstico", "Avançar Edifício Beta para Proposta",
    ]);
    fireEvent.click(within(b).getByRole("button", { name: /Recuar Edifício Beta/ }));
    expect(est.recuar).toHaveBeenCalledWith({ id: "b" });
  });

  it("recuar abaixo da R2 com a proposta apresentada pede confirmação", () => {
    desenhar();
    const c = document.querySelector("article[data-lead='c']") as HTMLElement;
    fireEvent.click(within(c).getByRole("button", { name: /Recuar Centro Gama para Proposta/ }));
    expect(est.recuar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Recuar e substituir a proposta" }));
    expect(est.recuar).toHaveBeenCalledWith({ id: "c" });
  });

  it("sem permissão de editar: sem «Nova lead» e sem setas; lead fechada nunca tem setas", () => {
    est.dados = dados(false);
    desenhar();
    expect(screen.queryByRole("button", { name: /Nova lead/ })).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^(Avançar|Recuar) / })).toHaveLength(0);
    cleanup();
    est.dados = dados(true);
    desenhar();
    expect(screen.getByRole("button", { name: /Nova lead/ })).toBeTruthy();
    expect(within(document.querySelector("article[data-lead='d']") as HTMLElement).queryAllByRole("button")).toHaveLength(0);
  });

  it("KPI como filtro: esbate os cartões que não contam e «Mostrar todas» volta atrás", () => {
    desenhar();
    const g = screen.getByRole("button", { name: /Mostrar só as leads ganhas/ });
    fireEvent.click(g);
    expect(g.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("article[data-lead='a']")?.className).toContain("opacity-45");
    expect(document.querySelector("article[data-lead='d']")?.className).not.toContain("opacity-45");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar todas" }));
    expect(g.getAttribute("aria-pressed")).toBe("false");
  });
});
