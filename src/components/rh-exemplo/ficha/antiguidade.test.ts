import { describe, expect, it } from "vitest";
import { calcularAntiguidade, dataDaAntiguidade, formatarAntiguidade } from "./antiguidade";

const t = (chave: string, p?: Record<string, string | number>) => (p ? `${chave}|${JSON.stringify(p)}` : chave);

describe("calcularAntiguidade", () => {
  it("conta anos e meses completos (o exemplo da maquete: 05/09/2022 a 14/12/2026 = 4 a 3 m)", () => {
    expect(calcularAntiguidade("2022-09-05", "2026-12-14")).toEqual({ anos: 4, meses: 3 });
  });

  it("um mês só conta quando o dia chega", () => {
    expect(calcularAntiguidade("2026-09-05", "2026-10-04")).toEqual({ anos: 0, meses: 0 });
    expect(calcularAntiguidade("2026-09-05", "2026-10-05")).toEqual({ anos: 0, meses: 1 });
  });

  it("regra dos meses completos: de 31/01 a 28/02 ainda é 0 m (fevereiro não chega ao dia 31); a 01/03 é 1 m", () => {
    expect(calcularAntiguidade("2026-01-31", "2026-02-28")).toEqual({ anos: 0, meses: 0 });
    expect(calcularAntiguidade("2026-01-31", "2026-03-01")).toEqual({ anos: 0, meses: 1 });
  });

  it("atravessa o fim do ano", () => {
    expect(calcularAntiguidade("2025-11-30", "2026-02-28")).toEqual({ anos: 0, meses: 2 });
    expect(calcularAntiguidade("2025-12-15", "2026-12-15")).toEqual({ anos: 1, meses: 0 });
  });

  it("no próprio dia é zero (não nulo)", () => {
    expect(calcularAntiguidade("2026-12-15", "2026-12-15")).toEqual({ anos: 0, meses: 0 });
  });

  it("sem data, data inválida ou futura: null, nunca zero", () => {
    expect(calcularAntiguidade(null, "2026-12-15")).toBeNull();
    expect(calcularAntiguidade(undefined, "2026-12-15")).toBeNull();
    expect(calcularAntiguidade("", "2026-12-15")).toBeNull();
    expect(calcularAntiguidade("15/12/2026", "2026-12-15")).toBeNull();
    expect(calcularAntiguidade("2026-13-01", "2026-12-15")).toBeNull();
    expect(calcularAntiguidade("2027-01-01", "2026-12-15")).toBeNull();
  });

  it("aceita um timestamp (só a data conta)", () => {
    expect(calcularAntiguidade("2024-12-15T10:00:00Z", "2026-12-15")).toEqual({ anos: 2, meses: 0 });
  });
});

describe("formatarAntiguidade", () => {
  it("anos e meses, só anos, só meses e menos de um mês", () => {
    expect(formatarAntiguidade({ anos: 4, meses: 3 }, t)).toBe('rhCarreira.antiguidade.anosMeses|{"anos":4,"meses":3}');
    expect(formatarAntiguidade({ anos: 2, meses: 0 }, t)).toBe('rhCarreira.antiguidade.anos|{"anos":2}');
    expect(formatarAntiguidade({ anos: 0, meses: 7 }, t)).toBe('rhCarreira.antiguidade.meses|{"meses":7}');
    expect(formatarAntiguidade({ anos: 0, meses: 0 }, t)).toBe("rhCarreira.antiguidade.menosDeUmMes");
  });
});

describe("dataDaAntiguidade", () => {
  it("prefere a antiguidade gravada e cai para a admissão", () => {
    expect(dataDaAntiguidade({ data_antiguidade: "2020-01-01", data_admissao: "2022-01-01" })).toBe("2020-01-01");
    expect(dataDaAntiguidade({ data_antiguidade: null, data_admissao: "2022-01-01" })).toBe("2022-01-01");
    expect(dataDaAntiguidade({ data_antiguidade: null, data_admissao: null })).toBeNull();
  });

  it("sem poder ver a antiguidade (hr.pessoas.vinculos.view) usa só a admissão", () => {
    expect(dataDaAntiguidade({ data_antiguidade: "2020-01-01", data_admissao: "2022-01-01" }, false)).toBe("2022-01-01");
    expect(dataDaAntiguidade({ data_antiguidade: "2020-01-01", data_admissao: null }, false)).toBeNull();
  });
});
