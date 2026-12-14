import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { CustoRh } from "./comissoes/apiComissoes";

// 14/12 · comissões (S4): a ponte só lê o motor do RH (useCustoDaOrganizacao) e passa à maquete as linhas dos comerciais.
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let estado: J;
vi.mock("@/components/rh-exemplo/custo/useCustoDaPessoa", () => ({ useCustoDaOrganizacao: () => estado }));
vi.mock("@/components/rh-exemplo/processamento/useCalculoReal", () => ({ RecolhaDeAssiduidade: () => <span data-recolha="1" /> }));
const { default: CustoRhComerciais } = await import("./comissoes/CustoRhComerciais");

const linha = (id: string, o: J = {}) => ({ pessoaId: id, nome: id, retribuicao: 1200, provisaoMes: 200, encargos: 332.5, seguro: 36, avulsosMes: 10, equipamentosMes: 5, total: 1783.5, ...o });
const base = (o: J = {}): J => ({
  linhas: [linha("p1"), linha("p2", { estimadoPeloCargo: { cargo: "Comercial" } }), linha("tec")],
  semPermissaoCusto: false, baseACarregar: false, gravadosACarregar: false, fechado: false, ano: 2026, mesNum: 12,
  calculo: { retribuicoesHook: { recusado: false }, pessoasACarregar: false, aCarregar: false, pendentes: 0 }, ...o,
});
afterEach(() => cleanup());

describe("CustoRhComerciais", () => {
  it("passa só os comerciais, com os números do RH, e monta a recolha da assiduidade num mês aberto", () => {
    estado = base();
    const recebidos: CustoRh[] = [];
    const { container } = render(<CustoRhComerciais mes="2026-12" pessoaIds={["p1", "p2"]} aoChegar={(c) => recebidos.push(c)} />);
    expect(container.querySelector("[data-recolha]")).not.toBeNull();
    const ultimo = recebidos[recebidos.length - 1]!;
    expect(ultimo).toMatchObject({ mes: "2026-12", recusado: false, aCarregar: false });
    expect(ultimo.linhas.map((l) => l.pessoaId)).toEqual(["p1", "p2"]);
    expect(ultimo.linhas[0]).toEqual({ pessoaId: "p1", retribuicao: 1200, estimado: false, encargos: 332.5, seguro: 36, provisao: 200, avulsosMes: 10, equipamentosMes: 5, total: 1783.5 });
    expect(ultimo.linhas[1]!.estimado).toBe(true);
  });

  it("sem a permissão de ver retribuições: recusado e sem linhas", () => {
    estado = base({ semPermissaoCusto: true });
    const recebidos: CustoRh[] = [];
    const { container } = render(<CustoRhComerciais mes="2026-12" pessoaIds={["p1"]} aoChegar={(c) => recebidos.push(c)} />);
    expect(recebidos[recebidos.length - 1]).toEqual({ mes: "2026-12", recusado: true, aCarregar: false, linhas: [] });
    expect(container.querySelector("[data-recolha]")).toBeNull();
  });

  it("a calcular enquanto há pessoas pendentes; a comissão que o RH já somou («comissaoMes») passa como «comissao»", () => {
    estado = base({ calculo: { retribuicoesHook: { recusado: false }, pessoasACarregar: false, aCarregar: false, pendentes: 2 }, linhas: [linha("p1", { comissaoMes: 300, comissao: { valor: 300, estado: "calculada" } })] });
    const recebidos: CustoRh[] = [];
    render(<CustoRhComerciais mes="2026-12" pessoaIds={["p1"]} aoChegar={(c) => recebidos.push(c)} />);
    expect(recebidos[recebidos.length - 1]!.aCarregar).toBe(true);
    expect(recebidos[recebidos.length - 1]!.linhas[0]!.comissao).toBe(300);
  });

  it("se o RH rebentar, a ponte cala-se e avisa «recusado» (o painel não cai)", () => {
    estado = null; // r.calculo lança
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const recebidos: CustoRh[] = [];
    render(<CustoRhComerciais mes="2026-12" pessoaIds={["p1"]} aoChegar={(c) => recebidos.push(c)} />);
    expect(recebidos[recebidos.length - 1]).toEqual({ mes: "2026-12", recusado: true, aCarregar: false, linhas: [] });
    err.mockRestore();
  });
});
