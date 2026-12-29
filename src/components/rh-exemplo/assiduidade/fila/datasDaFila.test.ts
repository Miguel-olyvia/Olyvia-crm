import { describe, expect, it } from "vitest";
import { iniciaisDoNome } from "@/components/rh-exemplo/lib/anexosAdmissao";
import { diasDaSemana, periodoPorExtenso } from "./datasDaFila";

describe("datas da fila por extenso", () => {
  it.each([
    ["2027-01-11", "2027-01-11", "11 de janeiro de 2027"],
    ["2027-01-11", "2027-01-15", "11 a 15 de janeiro de 2027"],
    ["2027-01-28", "2027-02-02", "28 de janeiro a 2 de fevereiro de 2027"],
    ["2026-12-28", "2027-01-02", "28 de dezembro de 2026 a 2 de janeiro de 2027"],
  ])("%s a %s", (de, ate, texto) => expect(periodoPorExtenso(de, ate, "pt")).toBe(texto));

  it("os dias da semana só se dizem até uma semana", () => {
    expect(diasDaSemana("2027-01-11", "2027-01-15", "pt")).toBe("segunda a sexta-feira");
    expect(diasDaSemana("2027-01-11", "2027-01-16", "pt")).toBe("segunda-feira a sábado");
    expect(diasDaSemana("2027-01-11", "2027-01-25", "pt")).toBe("");
  });

  it("as iniciais ignoram uma nota entre parênteses", () => {
    expect(iniciaisDoNome("Inês Falcão (teste)")).toBe("IF");
    expect(iniciaisDoNome("(teste)")).toBe("(");
  });
});
