import { expect, it } from "vitest";
import { diaUtil, eFeriado, pascoa } from "./feriados";
it("sabe a Páscoa e os feriados que mudam com ela", () => {
  expect([2024, 2025, 2026, 2027, 2038].map(pascoa)).toEqual(["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2038-04-25"]);
  expect(["2026-04-03", "2026-06-04", "2027-05-27", "2026-12-25", "2026-12-24"].map(eFeriado)).toEqual([true, true, true, true, false]);
});
it("salta o Natal e o fim de semana de uma vez", () => expect([diaUtil("2026-12-25"), diaUtil("2026-12-24"), diaUtil("2027-01-01")]).toEqual(["2026-12-28", "2026-12-24", "2027-01-04"]));
