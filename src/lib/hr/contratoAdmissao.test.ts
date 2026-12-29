import { describe, expect, it } from "vitest";
import { condicoesIniciais, errosDasCondicoes, experimentalMaximo, faltaNaEmpresa, mudarCondicao, paraGuardar, type DadosContrato } from "./contratoAdmissao";

const CARGOS = [
  { id: "c1", nome: "Técnica de limpeza", funcoes: "Limpar\nArrumar", salario: 920, periodicidade: "mensal" },
  { id: "c2", nome: "Rececionista", funcoes: "Atender", salario: 1000, periodicidade: "mensal" },
  { id: "c3", nome: "Sem salário", funcoes: "x", salario: null, periodicidade: null },
];
const DADOS: DadosContrato = {
  pessoa_id: "p1", pode_guardar: true, pode_empresa: true, cargos: CARGOS, modelos: [], empresa_nome: "Empresa", por_assinar: false, empresa: { motivo_termo: "Aumento de trabalho" },
  dados: { cargo_id: "c1", funcoes: null, tipo_contrato: null, data_inicio: "2027-01-04", meses: null, motivo_termo: null, experimental_dias: null, horas_semanais: null, dias: null, local: "Sede", duodecimos_pct: 0, subsidio_modo: null },
};

describe("condições do contrato de admissão", () => {
  const c = condicoesIniciais(DADOS);
  it("começa com 6 meses, 30 dias, 40 horas de segunda a sexta, as tarefas do cargo e o motivo da empresa", () => {
    expect(c).toMatchObject({ tipo_contrato: "termo_certo", meses: "6", experimental_dias: "30", horas_semanais: "40", dias: ["seg", "ter", "qua", "qui", "sex"], funcoes: "Limpar\nArrumar", motivo_termo: "Aumento de trabalho", duodecimos_pct: "0" });
    expect(errosDasCondicoes(c, CARGOS)).toEqual([]);
  });
  it("trocar de cargo troca as tarefas, mas não apaga as que foram escritas à mão", () => {
    expect(mudarCondicao(c, "cargo_id", "c2", CARGOS).funcoes).toBe("Atender");
    expect(mudarCondicao({ ...c, funcoes: "À mão" }, "cargo_id", "c2", CARGOS).funcoes).toBe("À mão");
  });
  it("o período experimental segue a duração e o tipo", () => {
    const curto = mudarCondicao(c, "meses", "3", CARGOS);
    expect(curto.experimental_dias).toBe("15");
    expect(mudarCondicao(curto, "meses", "6", CARGOS).experimental_dias).toBe("30");
    expect(experimentalMaximo({ tipo_contrato: "sem_termo", meses: "" })).toBe(240);
    expect(errosDasCondicoes({ ...curto, experimental_dias: "16" }, CARGOS)).toEqual(["experimental_dias"]);
  });
  it("aponta o que falta, sem aceitar um campo vazio como zero", () => {
    expect(errosDasCondicoes({ ...c, cargo_id: "c3", funcoes: " ", data_inicio: "", meses: "", motivo_termo: "", experimental_dias: "", horas_semanais: "", dias: [], local: "", duodecimos_pct: "" }, CARGOS))
      .toEqual(["cargo_id", "funcoes", "data_inicio", "meses", "motivo_termo", "experimental_dias", "horas_semanais", "dias", "local", "duodecimos_pct"]);
    expect(errosDasCondicoes({ ...c, dias: ["seg"] }, CARGOS)).toEqual(["dias"]);
  });
  it("sem termo não leva duração nem motivo; as horas aceitam vírgula", () => {
    expect(paraGuardar({ ...c, tipo_contrato: "sem_termo", horas_semanais: "37,5" })).toMatchObject({ meses: null, motivo_termo: null, horas_semanais: 37.5, duodecimos_pct: 0, subsidio_modo: null });
  });
  it("dados da empresa: só o capital social pode faltar", () => {
    expect(faltaNaEmpresa(null)).not.toContain("capital_social");
    expect(faltaNaEmpresa({ designacao: "E", sede: "S", nipc: "12", representante: "R", representante_qualidade: "G", seguradora: "S", apolice: "A", local_assinatura: "L" })).toEqual(["nipc"]);
  });
});
