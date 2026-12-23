import { describe, expect, it } from "vitest";
import { origemDoFicheiro, quantasDe, repartir } from "./imagens";

describe("imagens para o Claude", () => {
  it("conhece os ficheiros pelo tipo e, sem tipo, pela extensão", () => {
    expect(origemDoFicheiro({ name: "a.PDF", type: "" })).toBe("planta");
    expect(origemDoFicheiro({ name: "IMG.HEIC", type: "" })).toBe("foto");
    expect(origemDoFicheiro({ name: "x.mov", type: "video/quicktime" })).toBe("video");
    expect(origemDoFicheiro({ name: "x.docx", type: "application/msword" })).toBeNull();
  });
  it("um vídeo curto manda menos imagens, e nunca menos de 12", () => { expect([quantasDe(5, 40), quantasDe(17, 40), quantasDe(90, 40), quantasDe(5, 8)]).toEqual([12, 26, 40, 8]); });
  it("reparte até 20 imagens e o vídeo fica sempre com pelo menos 8", () => {
    expect(repartir(0, 30, 0)).toEqual({ plantas: 0, fotos: 20, porVideo: 0 });
    expect(repartir(0, 0, 1)).toEqual({ plantas: 0, fotos: 0, porVideo: 20 });
    expect(repartir(6, 30, 1)).toEqual({ plantas: 6, fotos: 6, porVideo: 8 });
    expect(repartir(2, 3, 2)).toEqual({ plantas: 2, fotos: 3, porVideo: 7 });
  });
  it("para um desenho cabem mais", () => expect(repartir(1, 2, 1, 40)).toEqual({ plantas: 1, fotos: 2, porVideo: 37 }));
});
