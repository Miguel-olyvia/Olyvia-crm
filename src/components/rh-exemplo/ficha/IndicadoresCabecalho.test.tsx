/**
 * Os mosaicos do cabeçalho da ficha 360°. O que se fecha aqui:
 *  1. o custo só existe com `hr.pessoas.retribuicao.view`, e mesmo com ela NÃO se calcula ao abrir: só o clique em «Ver custo»
 *     monta `useCustoDaPessoa` (o cálculo da aba Custo), no mês escolhido nos Custos;
 *  2. sem acesso ao custo (recusa) diz «sem acesso», nunca 0 €;
 *  3. o saldo de férias vem da leitura partilhada das ausências e uma recusa diz «sem acesso», nunca «0 dias»;
 *  4. antiguidade e contrato só aparecem quando há dados.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", async () => (await import("@/test/rhExemploProviders")).moduloSupabaseFalso());
vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({ language: "pt", t: (chave: string, p?: Record<string, unknown>) => (p ? `${chave}|${JSON.stringify(p)}` : chave) }),
}));

const f = vi.hoisted(() => ({
  custo: { custo: { mes: "2026-12", atual: { total: 2214.85 } } as unknown, aCarregar: false, retribuicaoRecusada: false },
  useCustoDaPessoa: vi.fn(),
  ausencias: { valor: null as unknown },
}));
vi.mock("@/components/rh-exemplo/custo/useCustoDaPessoa", () => ({ useCustoDaPessoa: f.useCustoDaPessoa }));
vi.mock("@/components/rh-exemplo/dados/lojaCusto", () => ({ useCusto: (sel: (e: { mes: string }) => unknown) => sel({ mes: "2026-12" }) }));
vi.mock("./ausenciasDaFichaContexto", async (original) => ({ ...(await original<typeof import("./ausenciasDaFichaContexto")>()), useAusenciasDaFicha: () => f.ausencias.valor }));

import { IndicadoresCabecalho, type IndicadoresCabecalhoProps } from "./IndicadoresCabecalho";
import { saldoDeFerias } from "./ausenciasDaFichaContexto";
import type { Pessoa } from "@/components/rh-exemplo/tipos";

const PESSOA = { id: "p1", organization_id: "org-1", nome_completo: "Marta Silveira" } as unknown as Pessoa;

function montar(p: Partial<IndicadoresCabecalhoProps> = {}) {
  return render(
    <IndicadoresCabecalho pessoa={PESSOA} antiguidade={null} contrato={null} podeVerFerias={false} podeVerCusto={false} {...p} />,
  );
}

// Como a semente grava: código em maiúsculas; as férias reconhecem-se pela categoria.
const TIPOS = new Map([
  ["tf", { id: "tf", codigo: "FERIAS", categoria: "ferias" }],
  ["tx", { id: "tx", codigo: "OUTRO", categoria: "outro" }],
]);
const SALDO_FERIAS = { tipo_id: "tf", periodo_inicio: "2026-01-01", adquiridos: 25, ajustes: 0, utilizados: 18, pendentes: 3, disponiveis: 4 };

beforeEach(() => {
  f.useCustoDaPessoa.mockReset();
  f.useCustoDaPessoa.mockImplementation(() => f.custo);
  f.custo.retribuicaoRecusada = false;
  f.custo.custo = { mes: "2026-12", atual: { total: 2214.85 } };
  f.ausencias.valor = null;
});

describe("IndicadoresCabecalho: custo do mês", () => {
  it("sem hr.pessoas.retribuicao.view não há mosaico de custo nem cálculo", () => {
    montar({ antiguidade: { texto: "4 a 3 m", desde: "2022-09-05" } });
    expect(screen.queryByTestId("cab-custo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "rhCarreira.cab.verCusto" })).not.toBeInTheDocument();
    expect(f.useCustoDaPessoa).not.toHaveBeenCalled();
  });

  it("com a permissão mostra «Ver custo» e só calcula depois do clique, no mês dos Custos", () => {
    montar({ podeVerCusto: true });
    const botao = screen.getByRole("button", { name: "rhCarreira.cab.verCusto" });
    expect(f.useCustoDaPessoa).not.toHaveBeenCalled();
    fireEvent.click(botao);
    expect(f.useCustoDaPessoa).toHaveBeenCalledWith(PESSOA, "2026-12");
    const mosaico = screen.getByTestId("cab-custo");
    expect(within(mosaico).getByRole("status").textContent).toMatch(/2\s?214,85\s€/);
    expect(screen.queryByRole("button", { name: "rhCarreira.cab.verCusto" })).not.toBeInTheDocument();
  });

  it("recusado pela base: diz «sem acesso», nunca 0 €", () => {
    f.custo.retribuicaoRecusada = true;
    f.custo.custo = null;
    montar({ podeVerCusto: true });
    fireEvent.click(screen.getByRole("button", { name: "rhCarreira.cab.verCusto" }));
    const mosaico = screen.getByTestId("cab-custo");
    expect(mosaico).toHaveTextContent("hr.semAcesso");
    expect(mosaico.textContent).not.toMatch(/0,00/);
  });

  it("sem salário no mês: diz-o, sem inventar um valor", () => {
    f.custo.custo = { mes: "2026-12", atual: { total: null } };
    montar({ podeVerCusto: true });
    fireEvent.click(screen.getByRole("button", { name: "rhCarreira.cab.verCusto" }));
    expect(screen.getByTestId("cab-custo")).toHaveTextContent("rhA.custo.semSalario");
  });
});

describe("IndicadoresCabecalho: férias, antiguidade e contrato", () => {
  it("o saldo de férias do período em vigor", () => {
    f.ausencias.valor = { saldos: [SALDO_FERIAS, { ...SALDO_FERIAS, tipo_id: "tx", disponiveis: 99 }], direitos: [], saldosRecusados: false, loading: false, tiposPorId: TIPOS, tiposLoading: false, pedidos: [] };
    montar({ podeVerFerias: true });
    const mosaico = screen.getByTestId("cab-ferias");
    expect(mosaico).toHaveTextContent('rhCarreira.cab.diasDisponiveis|{"dias":"4"}');
    expect(mosaico).toHaveTextContent('"adquiridos":"25"');
    expect(mosaico).not.toHaveTextContent("99");
  });

  it("saldo recusado: «sem acesso», nunca «0 dias»", () => {
    f.ausencias.valor = { saldos: [], direitos: [], saldosRecusados: true, loading: false, tiposPorId: TIPOS, tiposLoading: false, pedidos: [] };
    montar({ podeVerFerias: true });
    expect(screen.getByTestId("cab-ferias")).toHaveTextContent("hr.semAcesso");
  });

  it("sem a regra do resumo de ausências não há mosaico de férias; sem saldo de férias também não", () => {
    f.ausencias.valor = { saldos: [SALDO_FERIAS], direitos: [], saldosRecusados: false, loading: false, tiposPorId: TIPOS, tiposLoading: false, pedidos: [] };
    const { unmount } = montar({ podeVerFerias: false, podeVerCusto: true });
    expect(screen.queryByTestId("cab-ferias")).not.toBeInTheDocument();
    unmount();
    f.ausencias.valor = { saldos: [], direitos: [], saldosRecusados: false, loading: false, tiposPorId: TIPOS, tiposLoading: false, pedidos: [] };
    montar({ podeVerFerias: true, podeVerCusto: true });
    expect(screen.queryByTestId("cab-ferias")).not.toBeInTheDocument();
  });

  it("antiguidade e contrato com as horas", () => {
    montar({ antiguidade: { texto: "4 a 3 m", desde: "2022-09-05" }, contrato: { tipo: "Sem termo", desde: "2023-09-05", horasSemanais: 40 } });
    expect(screen.getByTestId("cab-antiguidade")).toHaveTextContent("4 a 3 m");
    expect(screen.getByTestId("cab-antiguidade")).toHaveTextContent("05/09/2022");
    expect(screen.getByTestId("cab-contrato")).toHaveTextContent("Sem termo");
    expect(screen.getByTestId("cab-contrato")).toHaveTextContent('"horas":"40"');
  });

  it("sem nada para mostrar não desenha a lista", () => {
    const { container } = montar();
    expect(container.querySelector("dl")).toBeNull();
  });
});

describe("saldoDeFerias", () => {
  it("escolhe o período do direito que cobre hoje", () => {
    const saldos = [{ ...SALDO_FERIAS, periodo_inicio: "2025-01-01", disponiveis: 1 }, SALDO_FERIAS];
    const direitos = [{ periodo_inicio: "2026-01-01", periodo_fim: "2026-12-31" }];
    expect(saldoDeFerias({ saldos, direitos, tiposPorId: TIPOS } as never, "2026-12-15")?.disponiveis).toBe(4);
  });

  it("regressão: o código real é «FERIAS» (maiúsculas) e o tipo reconhece-se pela categoria", () => {
    const tipos = new Map([["tf", { id: "tf", codigo: "FERIAS", categoria: "ferias" }]]);
    expect(saldoDeFerias({ saldos: [SALDO_FERIAS], direitos: [], tiposPorId: tipos } as never, "2026-12-15")?.disponiveis).toBe(4);
  });

  it("um tipo com código «ferias» mas de outra categoria não conta como férias", () => {
    const tipos = new Map([["tf", { id: "tf", codigo: "ferias", categoria: "outro" }]]);
    expect(saldoDeFerias({ saldos: [SALDO_FERIAS], direitos: [], tiposPorId: tipos } as never, "2026-12-15")).toBeNull();
  });

  it("sem direito em vigor: o período mais recente já começado, seja qual for a ordem da vista", () => {
    const saldos = [
      { ...SALDO_FERIAS, periodo_inicio: "2027-01-01", disponiveis: 7 },
      { ...SALDO_FERIAS, periodo_inicio: "2025-01-01", disponiveis: 1 },
      { ...SALDO_FERIAS, periodo_inicio: "2026-01-01", disponiveis: 4 },
    ];
    expect(saldoDeFerias({ saldos, direitos: [], tiposPorId: TIPOS } as never, "2026-12-15")?.disponiveis).toBe(4);
    expect(saldoDeFerias({ saldos: [saldos[0]], direitos: [], tiposPorId: TIPOS } as never, "2026-12-15")?.disponiveis).toBe(7);
  });
});
