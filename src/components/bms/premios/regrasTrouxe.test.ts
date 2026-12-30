import { describe, expect, it } from "vitest";
import { comPercentagem, contaDaAvenca, faltaNaAvenca, presoPorque, procurarColegas, proximoMes, type Escrita } from "./regrasTrouxe";
const e: Escrita = { negocio_id: "n", aumento_id: null, quem_id: "p", quem: "Ana", pelo_colega: false, por_confirmar: false, recusada: false, paga: false };
describe("quem trouxe e a mudança da avença", () => {
  it("procura pelo princípio de cada nome, sem acentos", () => {
    const l = [{ id: "1", nome: "Ângela Sousa", empresa: "BM24" }, { id: "2", nome: "Mariana Costa", empresa: "BMClean" }];
    expect(procurarColegas(l, "ang so").map((x) => x.id)).toEqual(["1"]); expect(procurarColegas(l, "ana")).toEqual([]); expect(procurarColegas(l, "bmclean").map((x) => x.id)).toEqual(["2"]); expect(procurarColegas(l, " ")).toEqual([]);
  });
  it("não se troca o que o colega indicou, o que já se pagou, nem o recusado por quem não gere", () => {
    expect(presoPorque(undefined, false)).toBeNull(); expect(presoPorque(e, true)).toBeNull(); expect(presoPorque(e, false)).toMatch(/confirmado/); expect(presoPorque({ ...e, por_confirmar: true }, false)).toBeNull(); expect(presoPorque({ ...e, pelo_colega: true }, true)).toMatch(/próprio/); expect(presoPorque({ ...e, paga: true }, true)).toMatch(/prémio/);
    expect(presoPorque({ ...e, recusada: true }, false)).toMatch(/não conta/); expect(presoPorque({ ...e, recusada: true }, true)).toBeNull();
  });
  it("faz a conta do aumento e diz o que falta", () => {
    expect(proximoMes("2026-12-30")).toBe("2027-01-01"); expect(proximoMes("2027-01-31")).toBe("2027-02-01"); expect(comPercentagem(1234.5, 3)).toBe("1271,54");
    expect(contaDaAvenca(1000, "1050")).toEqual({ valor: 1050, diferenca: 50, pct: 5 }); expect(contaDaAvenca(1000, "abc")).toBeNull(); expect(contaDaAvenca(1000, "0")).toBeNull();
    const f = { valor: "1050", desde: "2027-01-01", nota: "", quem: null };
    expect(faltaNaAvenca(f, 1000, "2026-01-01", null)).toBeNull(); expect(faltaNaAvenca({ ...f, valor: "1000" }, 1000, "2026-01-01", null)).toMatch(/já é/); expect(faltaNaAvenca({ ...f, valor: "" }, 1000, "2026-01-01", null)).toMatch(/valor/);
    expect(faltaNaAvenca(f, 1000, "2027-02-01", null)).toMatch(/dentro/); expect(faltaNaAvenca(f, 1000, "2026-01-01", "2026-12-31")).toMatch(/dentro/);
  });
});
