// 30/11 (Ricardo): quem tem vários ofícios aparece como «Oficial de obra», não pelo primeiro ofício (o Rafael aparecia «Pintor»).
import { describe, expect, it } from "vitest";
import { OFICIAL_DE_OBRA, funcaoNaObra } from "./tecnicos";

describe("a função por baixo do nome", () => {
  it("3 ou mais ofícios: Oficial de obra", () => {
    expect(funcaoNaObra({ sk: "Pintor", oficiosRotulo: "Canalizador · Ladrilhador · Pedreiro · Pintor" })).toBe(OFICIAL_DE_OBRA);
  });
  it("1 ou 2 ofícios: os ofícios", () => {
    expect(funcaoNaObra({ sk: "Eletricista" })).toBe("Eletricista");
    expect(funcaoNaObra({ sk: "AVAC", oficiosRotulo: "AVAC · Eletricidade" })).toBe("AVAC · Eletricidade");
    expect(funcaoNaObra({ sk: "" })).toBe("");
    expect(funcaoNaObra(undefined)).toBe("");
  });
});
