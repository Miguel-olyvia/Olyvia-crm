import { describe, expect, it } from "vitest";
import { aPreparar, espacoParaFicheiros, espalhar, peso, type ImagemPronta } from "./imagens";

const im = (n: number, t = "x"): ImagemPronta => ({ origem: "video", dados: t.repeat(n) });
describe("o que cabe num pedido", () => {
  it("cabendo tudo, vai tudo e pela ordem", () => expect(espalhar([im(2, "a"), im(2, "b")], 40, 0, 10).map((i) => i.dados[0])).toEqual(["a", "b"]));
  it("não cabendo, tira ao longo do percurso e não só o fim", () => {
    const f = espalhar([..."abcdefgh"].map((t) => im(2, t)), 40, 4, 12);
    expect(peso(f)).toBeLessThanOrEqual(8);
    expect(f.map((i) => i.dados[0])).toEqual(["a", "c", "e", "g"]);
  });
  it("respeita o número de lugares e não rebenta sem espaço", () => {
    expect(espalhar([im(1), im(1), im(1)], 2, 0, 10)).toHaveLength(2);
    expect(espalhar([im(5)], 1, 8, 10)).toEqual([]);
    expect(espalhar([im(1)], 0)).toEqual([]);
  });
  it("os ficheiros têm sempre lugar ao lado do que se filmou", () => {
    expect(espacoParaFicheiros([])).toBe(8_500_000);
    expect(espacoParaFicheiros([im(8_400_000)])).toBeGreaterThan(2_500_000);
  });
  it("a percentagem nunca diz 100 antes de acabar", () => { expect(aPreparar(0.45, 1)).toContain("45%"); expect(aPreparar(1, 1)).toContain("99%"); });
});
