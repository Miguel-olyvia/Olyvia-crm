import { describe, expect, it } from "vitest";
import { instantes, origemDoFicheiro, repartir } from "./imagens";

describe("imagens para o Claude", () => {
  it("conhece os ficheiros pelo tipo e, sem tipo, pela extensão", () => {
    expect(origemDoFicheiro({ name: "a.PDF", type: "" })).toBe("planta");
    expect(origemDoFicheiro({ name: "IMG.HEIC", type: "" })).toBe("foto");
    expect(origemDoFicheiro({ name: "x.mov", type: "video/quicktime" })).toBe("video");
    expect(origemDoFicheiro({ name: "x.docx", type: "application/msword" })).toBeNull();
  });
  it("reparte até 20 imagens e o vídeo fica sempre com pelo menos 8", () => {
    expect(repartir(0, 30, 0)).toEqual({ plantas: 0, fotos: 20, porVideo: 0 });
    expect(repartir(0, 0, 1)).toEqual({ plantas: 0, fotos: 0, porVideo: 20 });
    expect(repartir(6, 30, 1)).toEqual({ plantas: 6, fotos: 6, porVideo: 8 });
    expect(repartir(2, 3, 2)).toEqual({ plantas: 2, fotos: 3, porVideo: 7 });
  });
  it("escolhe fotogramas espalhados, sem as pontas", () => {
    expect(instantes(10, 5)).toEqual([1, 3, 5, 7, 9]);
    expect(instantes(Number.NaN, 5)).toEqual([]);
  });
});
