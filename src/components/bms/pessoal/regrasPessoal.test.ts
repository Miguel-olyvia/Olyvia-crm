import { describe, expect, it } from "vitest";
import { estadoDaPessoa, faltas, juntarOficio, oficiosDaEmpresa, porEmpresas, type PessoaDaCasa } from "./regrasPessoal";
const HOJE = "2026-12-24";
const p = (x: Partial<PessoaDaCasa> = {}): PessoaDaCasa => ({ id: "a", nome: "Ana Um", empresa_id: "c", empresa: "BMClean", na_mae: false, cargo: "Limpeza", cargo_tecnico: true, saida: null, recebe: true, conta: true, fornecedor: false,
  oficios: ["Vidros"], oficios_da_funcao: [], zona: "Lisboa", telefone: null, email: null, custo: true, horario: true, pode_editar: true, ...x });
const ids = (x: Partial<PessoaDaCasa>) => faltas(p(x), HOJE).map((f) => f.id);

describe("o que falta a cada pessoa", () => {
  it("quem tem tudo está pronto", () => { expect(ids({})).toEqual([]); expect(estadoDaPessoa(p(), HOJE)).toBe("pronta"); });
  it("diz o que falta, primeiro o que impede", () => {
    expect(ids({ cargo_tecnico: false, recebe: false, conta: false, custo: false, horario: false, oficios: [], zona: " " })).toEqual(["funcao", "conta", "custo", "horario", "oficios", "zona"]);
    expect(faltas(p({ cargo_tecnico: false }), HOJE)[0]).toMatchObject({ impede: true, rh: "/rh-exemplo/pessoas?tab=cargos" });
    expect(faltas(p({ cargo_tecnico: false, cargo: null }), HOJE)[0]).toMatchObject({ rh: "/rh-exemplo/pessoas/a?tab=laborais" });
  });
  it("a um técnico de fornecedor não se pede conta, custo nem horário", () => expect(ids({ fornecedor: true, conta: false, custo: false, horario: false })).toEqual([]));
  it("quem já saiu só tem isso para resolver; a sair amanhã ainda trabalha", () => {
    expect(ids({ saida: "2026-12-23", conta: false })).toEqual(["saiu"]);
    expect(ids({ saida: HOJE })).toEqual([]);
  });
  it("quem não é técnico não é um erro; um técnico na BMG Services é", () => {
    expect(estadoDaPessoa(p({ cargo_tecnico: false, recebe: false }), HOJE)).toBe("fora");
    expect(estadoDaPessoa(p({ saida: "2026-01-01", recebe: false }), HOJE)).toBe("fora");
    expect(estadoDaPessoa(p({ na_mae: true, recebe: false }), HOJE)).toBe("falta");
  });
});
describe("por empresa", () => {
  const E = [{ id: "c", nome: "BMClean" }, { id: "d", nome: "BM24" }];
  it("mostra as empresas sem ninguém e conta os prontos", () => {
    const g = porEmpresas([p(), p({ id: "b", conta: false }), p({ id: "x", cargo_tecnico: false, recebe: false })], E, HOJE);
    expect(g.map((x) => [x.nome, x.pessoas.length, x.prontas, x.fora.length])).toEqual([["BMClean", 2, 1, 1], ["BM24", 0, 0, 0]]);
  });
  it("da BMG Services só aparece quem tem função de técnico", () => {
    expect(porEmpresas([p({ empresa_id: "m", na_mae: true, cargo_tecnico: false, recebe: false })], E, HOJE)).toHaveLength(2);
    expect(porEmpresas([p({ empresa_id: "m", empresa: "BMG Services", na_mae: true, recebe: false })], E, HOJE)[2]).toMatchObject({ nome: "BMG Services", naMae: true });
  });
});
it("as especialidades não se repetem, com ou sem maiúsculas", () => {
  expect(juntarOficio(["AVAC"], "avac, Vidros ,, vidros")).toEqual(["AVAC", "Vidros"]);
  expect(oficiosDaEmpresa([p({ oficios: ["Vidros", "AVAC"] }), p({ oficios: ["vidros"] }), p({ empresa_id: "z", oficios: ["Outra"] })], "c")).toEqual(["AVAC", "Vidros"]);
});
