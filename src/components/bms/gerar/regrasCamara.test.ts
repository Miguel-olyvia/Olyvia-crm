import { describe, expect, it } from "vitest";
import { FATIAS, conselho, contornos, eNovo, encher, fatiaDe, fatiasVistas, ladoQueFalta, legenda, rumoDaCamara, salaVista, viragem } from "./regrasCamara";
import { medir } from "./momentos";

describe("para onde olha a câmara", () => {
  const graus = (v: number | null) => (v == null ? null : Math.round(v) % 360);
  it("com o telemóvel ao alto, roda com quem filma e no sentido do relógio", () => {
    // alpha cresce ao contrário do relógio
    expect([0, 270, 180, 90].map((a) => graus(rumoDaCamara(a, 90, 0)))).toEqual([0, 90, 180, 270]);
    expect(graus(rumoDaCamara(270, 75, 0))).toBe(90);
  });
  it("deitado também: a câmara é a mesma", () => {
    expect(graus(rumoDaCamara(0, 0, -90))).toBe(90);
    expect(graus(rumoDaCamara(90, 0, -90))).toBe(0);
  });
  it("a apontar para o chão, ou sem sensor, não há direção", () => {
    expect(rumoDaCamara(10, 0, 0)).toBeNull();
    expect(rumoDaCamara(null, 90, 0)).toBeNull();
  });
  it("a viragem vai pelo lado mais curto", () => { expect(viragem(350, 10)).toBe(20); expect(viragem(10, 350)).toBe(-20); });
});

describe("a volta à sala", () => {
  it("dar a volta enche as fatias; olhar só para um lado não", () => {
    const v = new Set<number>();
    for (let r = 0; r < 360; r += 30) fatiasVistas(r).forEach((f) => v.add(f));
    expect(v.size).toBe(FATIAS);
    expect(salaVista(v)).toBe(true);
    expect(salaVista(new Set(fatiasVistas(90)))).toBe(false);
    expect(fatiaDe(-1)).toBe(FATIAS - 1);
  });
});

describe("o que falta ler", () => {
  const menos = (...f: number[]) => new Set(Array.from({ length: FATIAS }, (_, i) => i).filter((i) => !f.includes(i)));
  it("diz o lado mais perto por onde falta", () => {
    expect(ladoQueFalta(menos(3), 105)).toBe("em frente");
    expect(ladoQueFalta(menos(3), 30)).toBe("à direita");
    expect(ladoQueFalta(menos(3), 180)).toBe("à esquerda");
    expect(ladoQueFalta(menos(0), 190)).toBe("atrás");
    expect(ladoQueFalta(menos(), 10)).toBeNull();
  });
});

describe("a legenda", () => {
  it("diz a hora, a divisão, o piso e o lado", () => {
    expect(legenda({ t: 34, divisao: { n: 2, nome: "Copa", piso: 1 }, rumo: 89.7, foto: false }, "15:42")).toBe("Gravação das 15:42, aos 0:34 · divisão 2 (Copa) · piso 1 · virada a 90°");
    expect(legenda({ t: 0, divisao: { n: 1, nome: "", piso: 0 }, rumo: null, foto: true }, "9:05")).toBe("Fotografia das 9:05, aos 0:00 · divisão 1");
    expect(legenda({ t: 0, divisao: { n: 1, nome: "", piso: 0 }, rumo: 359.8, foto: true }, "9:05")).toContain("virada a 0°");
  });
});

const L = 80, A = 60, im = (f: (x: number, y: number) => number) => Uint8Array.from({ length: L * A }, (_, i) => f(i % L, Math.floor(i / L)));
describe("o scanner", () => {
  it("acha um canto direito e deixa em paz uma parede lisa", () => {
    const canto = contornos(im((x) => (x < 40 ? 60 : 200)), L, A);
    expect(canto.linhas).toHaveLength(1);
    expect(canto.linhas[0]![0]).toBeCloseTo(0.5, 1);
    expect(canto.pontos.length).toBeGreaterThan(0);
    const lisa = contornos(im(() => 150), L, A);
    expect([lisa.pontos.length, lisa.linhas.length]).toEqual([0, 0]);
  });
  it("os contornos ficam sempre dentro da imagem e com um máximo", () => {
    const r = contornos(im((x, y) => ((x * 7919 + y * 104729) % 251)), L, A);
    expect(r.pontos.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(r.linhas.length).toBeLessThanOrEqual(14);
  });
  it("enche o ecrã sem deformar", () => expect(encher(1920, 1080, 375, 812)).toMatchObject({ dy: 0 }));
});

describe("conselhos e momentos", () => {
  const boa = medir(im((x, y) => ((x >> 2) + (y >> 2)) % 2 ? 220 : 60), L, A);
  it("diz o que se passa", () => {
    expect(conselho(boa, boa.nitidez, 10)).toBe("boa");
    expect(conselho(boa, boa.nitidez, 120)).toBe("devagar");
    expect(conselho({ ...boa, nitidez: boa.nitidez * 0.1 }, boa.nitidez, null)).toBe("devagar");
    expect(conselho(medir(im(() => 10), L, A), 1, 0)).toBe("escuro");
    expect(conselho(medir(im(() => 180), L, A), 1, 0)).toBe("perto");
  });
  it("guarda só o que é novo", () => {
    const m = (t: number, rumo: number | null) => ({ ...boa, t, rumo });
    expect(eNovo(m(0, null), null)).toBe(true);
    expect(eNovo(m(1, 10), m(0.5, 9))).toBe(false);
    expect(eNovo(m(1, 40), m(0.5, 9))).toBe(true);
    expect(eNovo(m(3, 9), m(0.5, 9))).toBe(true);
    expect(eNovo(m(0.6, 90), m(0.5, 9))).toBe(false);
  });
});
