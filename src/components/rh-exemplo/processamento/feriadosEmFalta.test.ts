import { describe, expect, it } from "vitest";
import { indexarFeriados } from "@/lib/hr/ausencias";
import { feriadosEmFalta } from "./feriadosEmFalta";

describe("feriadosEmFalta", () => {
  it("sem feriados carregados, dezembro tem tres em falta", () => {
    expect(feriadosEmFalta("2026-12-01", "2026-12-31", indexarFeriados([])).map((f) => f.dia)).toEqual(["2026-12-01", "2026-12-08", "2026-12-25"]);
  });
  it("um feriado que se repete vale para todos os anos", () => {
    const carregados = indexarFeriados([{ holiday_date: "2020-12-25", is_recurring: true }, { holiday_date: "2026-12-01", is_recurring: false }]);
    expect(feriadosEmFalta("2026-12-01", "2026-12-31", carregados).map((f) => f.codigo)).toEqual(["conceicao"]);
  });
  it("apanha os moveis e um periodo que atravessa o ano", () => {
    expect(feriadosEmFalta("2027-03-21", "2027-04-20", indexarFeriados([])).map((f) => f.dia)).toEqual(["2027-03-26", "2027-03-28"]);
    expect(feriadosEmFalta("2026-12-21", "2027-01-20", indexarFeriados([])).map((f) => f.dia)).toEqual(["2026-12-25", "2027-01-01"]);
  });
});
