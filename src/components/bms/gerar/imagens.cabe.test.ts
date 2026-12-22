import { describe, expect, it } from "vitest";
import { ateCaber } from "./imagens";

describe("ateCaber", () => {
  it("deixa de fora só as que passam do tamanho de um pedido", () => {
    const im = (n: number) => ({ origem: "foto" as const, dados: "x".repeat(n) });
    expect(ateCaber([im(4), im(5), im(3), im(1)], 10).map((i) => i.dados.length)).toEqual([4, 5, 1]);
    expect(ateCaber([im(2), im(2)], 10)).toHaveLength(2);
  });
});
