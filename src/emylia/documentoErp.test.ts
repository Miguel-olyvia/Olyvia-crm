import { describe, expect, it } from "vitest";
import { linhasDaParcela, totalDasLinhas } from "./documentoErp";
import { totaisDasPartes } from "./motor";

describe("linhasDaParcela (o documento a emitir no ERP)", () => {
  it("uma só taxa: uma linha com a base certa", () => {
    const T = totaisDasPartes(10_000, 0);
    const L = linhasDaParcela(T, T.total * 0.5, "1.ª parcela");
    expect(L).toEqual([{ descricao: "1.ª parcela", base: 5000, taxa: 6 }]);
    expect(totalDasLinhas(L)).toBe(5300);
  });

  it("várias taxas: uma linha por taxa e a soma exata ao cêntimo", () => {
    const T = totaisDasPartes(12_345.67, 3_210.99, 777.77);
    for (const pct of [0.5, 0.25, 0.3333]) {
      const valor = Math.round(T.total * pct * 100) / 100;
      const L = linhasDaParcela(T, valor, "Parcela");
      expect(L.map((l) => l.taxa)).toEqual([6, 23, 0]);
      expect(L[0].descricao).toBe("Parcela · IVA a 6%");
      expect(totalDasLinhas(L)).toBe(valor);
    }
  });

  it("sem valor ou sem total: nada", () => {
    expect(linhasDaParcela(totaisDasPartes(0, 0), 100, "x")).toEqual([]);
    expect(linhasDaParcela(totaisDasPartes(100, 0), 0, "x")).toEqual([]);
  });
});
