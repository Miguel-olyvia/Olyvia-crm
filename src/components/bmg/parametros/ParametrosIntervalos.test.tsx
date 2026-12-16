// BMG-Services (F2g, 16/12): o grupo «Intervalos de controlo» nos Parâmetros do Método BMG: aparece como os outros grupos, com mínimo e
// máximo lado a lado, edita-se no rascunho, mostra o valor de referência quando a versão não tem valor e não guarda um mínimo acima
// do máximo (o servidor recusaria com BMG053).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ParametrosPagina } from "./ParametrosPagina";
import type { MetodoLido, ParametroMetodo, VersaoMetodo } from "@/hooks/bmg/tiposF2";

const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue(null), isPending: false });
const est = vi.hoisted(() => ({ dados: null as unknown, h: {} as Record<string, { mutate: ReturnType<typeof vi.fn>; mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useMetodo", () => ({
  useMetodo: () => ({ dados: est.dados, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
  useCriarVersaoMetodo: () => est.h.criar, useGuardarParametros: () => est.h.guardar, useGuardarPacotesDef: () => est.h.pacotes,
  useValidarMetodo: () => est.h.validar, useApagarVersaoMetodo: () => est.h.apagar,
}));

const G = "Intervalos de controlo";
const ctl = (chave: string, rotulo: string, unidade: string, omissao: number, valor: number | null): ParametroMetodo =>
  ({ chave, grupo: G, rotulo, unidade, minimo: 0, maximo: 500, valor, omissao, valor_efetivo: valor ?? omissao, por_omissao: valor == null });

const versao = (estado: VersaoMetodo["estado"], comValores: boolean): VersaoMetodo => ({
  id: "v2", versao: 2, estado, nota: null, validado_por_nome: null, validado_em: null, substituida_em: null, demo: true, organization_id: "o1",
  created_at: "2026-12-01", em_falta: 0, pacotes: [],
  parametros: [
    { chave: "margemAlvo", grupo: "Margens", rotulo: "Margem-alvo", unidade: "%", minimo: 0, maximo: 80, valor: 35 },
    ctl("ctlHorasEti", "Horas por ETI (um trabalhador a tempo inteiro)", "h/mês", 160, comValores ? 160 : null),
    ctl("ctlS4EurHMin", "Concierge · mínimo faturado por hora de posto", "€/h", 14, comValores ? 14 : null),
    ctl("ctlS4EurHMax", "Concierge · máximo faturado por hora de posto", "€/h", 21, comValores ? 21 : null),
  ],
});
const lido = (v: VersaoMetodo): MetodoLido => ({
  em_vigor: v.id, validada: v.estado === "validada", versao: v, pode_editar: true, pode_validar: true,
  versoes: [{ id: v.id, versao: v.versao, estado: v.estado, nota: null, validado_por_nome: null, validado_em: null, substituida_em: null, demo: true }],
});
const desenhar = () => render(<MemoryRouter><ParametrosPagina /></MemoryRouter>);
beforeEach(() => { for (const k of ["criar", "guardar", "pacotes", "validar", "apagar"]) est.h[k] = m(); });
afterEach(cleanup);

describe("Parâmetros · Intervalos de controlo (F2g)", () => {
  it("rascunho: o grupo aparece com mínimo e máximo lado a lado e guarda só o que mudou", () => {
    est.dados = lido(versao("rascunho", true));
    desenhar();
    const grupo = screen.getByRole("region", { name: G });
    expect(grupo.querySelector('[data-grupo="intervalos"]')).toBeTruthy();
    const min = within(grupo).getByLabelText("Concierge · mínimo faturado por hora de posto") as HTMLInputElement;
    expect(min.value).toBe("14");
    expect(min.readOnly).toBe(false);
    fireEvent.change(within(grupo).getByLabelText("Concierge · máximo faturado por hora de posto"), { target: { value: "24" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar parâmetros/ }));
    expect(est.h.guardar!.mutate).toHaveBeenCalledWith({ versao: "v2", valores: { ctlS4EurHMax: 24 } });
  });

  it("mínimo acima do máximo: avisa e não guarda", () => {
    est.dados = lido(versao("rascunho", true));
    desenhar();
    fireEvent.change(screen.getByLabelText("Concierge · mínimo faturado por hora de posto"), { target: { value: "30" } });
    expect(screen.getByText("O mínimo não pode passar o máximo.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Guardar parâmetros/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("versão sem os intervalos (validada antes da F2g): mostra o valor de referência, só de leitura", () => {
    est.dados = lido(versao("validada", false));
    desenhar();
    const grupo = screen.getByRole("region", { name: G });
    const max = within(grupo).getByLabelText("Concierge · máximo faturado por hora de posto") as HTMLInputElement;
    expect(max.value).toBe("");
    expect(max.placeholder).toBe("21");
    expect(max.readOnly).toBe(true);
    expect(within(grupo).getByText("Valor de referência: 21 €/h")).toBeTruthy();
    expect(within(grupo).getByText(/Os campos vazios usam o valor de referência/)).toBeTruthy();
  });
});
