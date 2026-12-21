// Parâmetros do Método BMG (21/12): a referência real do RH por baixo dos €/h do «Custo por perfil». Com dados (média e ofícios),
// vazio («Sem técnicos com custo no RH da …»), regra de privacidade A (sem permissão de ver retribuições: média só com 3+ técnicos,
// ofícios só com a contagem, sem aviso quando oculto), aviso acima/abaixo a partir de 10 %, e Gestor FM sem referência. Também ligado na página (só nos 4 campos de custo).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RefCustoReal } from "./RefCustoReal";
import { avisoDesvio, resumoEmpresa } from "./regrasRefCusto";
import { ParametrosPagina } from "./ParametrosPagina";
import type { EmpresaRef, RefCustosLido } from "@/hooks/bmg/useRefCustos";
import type { MetodoLido, VersaoMetodo } from "@/hooks/bmg/tiposF2";

const est = vi.hoisted(() => ({ ref: null as unknown, carregando: false, erro: null as unknown, metodo: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useRefCustos", () => ({
  useRefCustos: () => ({ dados: est.ref, carregando: est.carregando, emPreparacao: false, erro: est.erro }),
}));
vi.mock("@/hooks/bmg/useMetodo", () => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useMetodo: () => ({ dados: est.metodo, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
    useCriarVersaoMetodo: m, useGuardarParametros: m, useGuardarPacotesDef: m, useValidarMetodo: m, useApagarVersaoMetodo: m,
  };
});

const bm24: EmpresaRef = {
  organization_id: "b24", empresa: "BM24, Manutenção de Edifícios, Lda", tecnicos: 6, sem_custo: 0, ve_valores: true, custo_hora: 19.4, oculto: false,
  oficios: [
    { oficio: "Eletricidade", tecnicos: 4, custo_hora: 20.1, oculto: false },
    { oficio: "Elevadores", tecnicos: 1, custo_hora: 24.12, oculto: false },
    { oficio: "AVAC", tecnicos: 0, custo_hora: null, oculto: false },
  ],
};
/** Como o servidor responde sem hr.pessoas.retribuicao.view. */
const semPermissao = (e: EmpresaRef): EmpresaRef => ({
  ...e, ve_valores: false, custo_hora: e.tecnicos >= 3 ? e.custo_hora : null, oculto: e.tecnicos >= 1 && e.tecnicos < 3,
  oficios: e.oficios.map((o) => ({ ...o, custo_hora: null, oculto: true })),
});
const lido = (x: Partial<RefCustosLido["empresas"]> = {}): RefCustosLido => ({ calculado_em: "2026-12-21T10:00:00Z", empresas: { manutencao: bm24, limpeza: null, concierge: null, ...x } });

beforeEach(() => { est.ref = lido(); est.carregando = false; est.erro = null; });
afterEach(cleanup);

describe("RefCustoReal", () => {
  it("com permissão de ver retribuições: média da empresa e €/h por ofício, sem nomes", () => {
    render(<RefCustoReal chave="taxaTecnico" valor={20} validada />);
    expect(screen.getByText("Real na BM24 (RH, hoje): 19,40 €/h — média de 6 técnicos")).toBeTruthy();
    fireEvent.click(screen.getByText("Ver ofícios"));
    const t = screen.getByRole("table", { name: "Ofícios da BM24" });
    const linhas = within(t).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
    expect(linhas).toEqual([["Eletricidade", "4", "20,10 €/h"], ["Elevadores", "1", "24,12 €/h"], ["AVAC", "0", "—"]]);
    expect(screen.queryByText("€/h por ofício só para quem vê retribuições.")).toBeNull();
    // 20 vs 19,40: 3 % — sem aviso
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("aviso acima e abaixo a partir de 10 %", () => {
    render(<RefCustoReal chave="taxaTecnico" valor={22} validada />);
    expect(screen.getByRole("status").textContent).toBe("O valor validado está 13 % acima do real.");
    cleanup();
    render(<RefCustoReal chave="taxaTecnico" valor={15} validada={false} />);
    expect(screen.getByRole("status").textContent).toBe("O valor desta versão está 23 % abaixo do real.");
    expect(avisoDesvio(21.4, 19.4, true)).toBe("O valor validado está 10 % acima do real.");
    expect(avisoDesvio(21.3, 19.4, true)).toBeNull();
    expect(avisoDesvio(null, 19.4, true)).toBeNull();
  });

  it("vazio: «Sem técnicos com custo no RH da …»", () => {
    est.ref = lido({ limpeza: { organization_id: "bc", empresa: "BMClean, Serviços de Limpeza, Lda.", tecnicos: 0, sem_custo: 0, ve_valores: false, custo_hora: null, oculto: false, oficios: [] } });
    render(<RefCustoReal chave="eurHoraLimpeza" valor={12} validada />);
    expect(screen.getByText("Sem técnicos com custo no RH da BMClean.")).toBeTruthy();
    expect(screen.queryByText("Ver ofícios")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(resumoEmpresa({ organization_id: "x", empresa: "BMConcierge", tecnicos: 0, sem_custo: 2, ve_valores: false, custo_hora: null, oculto: false, oficios: [] }))
      .toBe("Sem técnicos com custo no RH da BMConcierge (2 técnicos sem custo).");
  });

  it("sem permissão, menos de 3 técnicos: valor oculto, ofícios só com a contagem, sem aviso (não deixa adivinhar o salário)", () => {
    for (const n of [1, 2]) {
      est.ref = lido({ manutencao: semPermissao({ ...bm24, tecnicos: n, custo_hora: 16.08 }) });
      render(<RefCustoReal chave="taxaTecnico" valor={99} validada />);
      expect(screen.getByText(`Real na BM24 (RH, hoje): ${n === 1 ? "1 técnico" : "2 técnicos"} — valor oculto (menos de 3 técnicos)`)).toBeTruthy();
      fireEvent.click(screen.getByText("Ver ofícios"));
      const linhas = within(screen.getByRole("table")).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
      expect(linhas).toEqual([["Eletricidade", "4", "—"], ["Elevadores", "1", "—"], ["AVAC", "0", "—"]]);
      expect(screen.getByText("€/h por ofício só para quem vê retribuições.")).toBeTruthy();
      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByText(/\d €\/h/)).toBeNull();
      cleanup();
    }
  });

  it("sem permissão, 3 ou mais técnicos: média da empresa e aviso, mas ofícios sem €/h", () => {
    est.ref = lido({ manutencao: semPermissao(bm24) });
    render(<RefCustoReal chave="taxaTecnico" valor={22} validada />);
    expect(screen.getByText("Real na BM24 (RH, hoje): 19,40 €/h — média de 6 técnicos")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("O valor validado está 13 % acima do real.");
    fireEvent.click(screen.getByText("Ver ofícios"));
    expect(within(screen.getByRole("table")).queryByText(/€\/h$/)).toBeTruthy(); // só o cabeçalho
    expect(within(screen.getByRole("table")).queryByText(/\d €\/h/)).toBeNull();
    expect(screen.getByText("€/h por ofício só para quem vê retribuições.")).toBeTruthy();
  });

  it("1 técnico com permissão de ver retribuições: mostra o valor", () => {
    est.ref = lido({ manutencao: { ...bm24, tecnicos: 1, custo_hora: 16.08, oculto: false, oficios: [] } });
    render(<RefCustoReal chave="taxaTecnico" valor={16} validada />);
    expect(screen.getByText("Real na BM24 (RH, hoje): 16,08 €/h — 1 técnico")).toBeTruthy();
  });

  it("Gestor FM sem referência; empresa em falta; a ler; erro; outros parâmetros nada", () => {
    const { container } = render(<><RefCustoReal chave="taxaGestor" valor={30} validada /><RefCustoReal chave="taxaConcierge" valor={10} validada /><RefCustoReal chave="margemAlvo" valor={30} validada /></>);
    expect(screen.getByText("Sem referência no RH (não há um cargo de Gestor FM).")).toBeTruthy();
    expect(screen.getByText("Sem referência no RH.")).toBeTruthy();
    expect(container.querySelector('[data-ref-custo="margemAlvo"]')).toBeNull();
    cleanup();
    est.carregando = true; est.ref = null;
    render(<RefCustoReal chave="taxaTecnico" valor={20} validada />);
    expect(screen.getByText("A ler o custo real no RH…")).toBeTruthy();
    cleanup();
    est.carregando = false; est.erro = new Error("x");
    render(<RefCustoReal chave="taxaTecnico" valor={20} validada />);
    expect(screen.getByText("Não foi possível ler o custo real no RH.")).toBeTruthy();
  });

  it("na página: só por baixo dos 4 campos do «Custo por perfil»", () => {
    const p = (chave: string, rotulo: string, grupo = "Custo por perfil", valor = 22) => ({ chave, grupo, rotulo, unidade: "€/h", minimo: 0, maximo: 500, valor });
    const v: VersaoMetodo = {
      id: "v1", versao: 1, estado: "validada", nota: null, validado_por_nome: "Direção", validado_em: "2026-12-10", substituida_em: null, demo: false,
      organization_id: "o1", created_at: "2026-12-01", em_falta: 0, pacotes: [],
      parametros: [p("eurHoraLimpeza", "Limpeza"), p("taxaTecnico", "Técnico de manutenção (BM24)"), p("taxaGestor", "Gestor FM"), p("taxaConcierge", "Concierge"),
        { ...p("supervisao", "Supervisão e consumíveis da limpeza"), unidade: "%" }, { ...p("margemAlvo", "Margem-alvo", "Margens", 35), unidade: "%" }],
    };
    est.metodo = { em_vigor: "v1", validada: true, versao: v, pode_editar: false, pode_validar: false, versoes: [] } satisfies MetodoLido;
    const { container } = render(<MemoryRouter><ParametrosPagina /></MemoryRouter>);
    const refs = [...container.querySelectorAll("[data-ref-custo]")].map((e) => e.getAttribute("data-ref-custo"));
    expect(refs).toEqual(["eurHoraLimpeza", "taxaTecnico", "taxaGestor", "taxaConcierge"]);
    const tec = screen.getByRole("region", { name: "Custo por perfil" }).querySelector('[data-parametro="taxaTecnico"]')!.parentElement!;
    expect(within(tec).getByText("Real na BM24 (RH, hoje): 19,40 €/h — média de 6 técnicos")).toBeTruthy();
    expect(within(tec).getByRole("status").textContent).toBe("O valor validado está 13 % acima do real.");
  });
});
