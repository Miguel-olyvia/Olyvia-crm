import { describe, expect, it } from "vitest";
import { cinzento, diferenca, escolherMomentos, espreitar, medir, relogio, vazio, type Momento } from "./momentos";

const L = 64, A = 36;
const imagem = (f: (x: number, y: number) => number) => Uint8Array.from({ length: L * A }, (_, i) => f(i % L, Math.floor(i / L)));
const xadrez = (lado: number) => imagem((x, y) => ((Math.floor(x / lado) + Math.floor(y / lado)) % 2 ? 220 : 40));
const tremida = imagem((x) => 130 + 90 * Math.sin(x / 9));
const momento = (t: number, m: Partial<Momento> = {}): Momento => ({ t, nitidez: 100, conteudo: 0.2, luz: 120, marca: new Uint8Array(144).fill(100), ...m });
/** Uma marca com um lado claro que muda de sítio: cenas diferentes. */
const cena = (k: number) => Uint8Array.from({ length: 144 }, (_, i) => ((i + k * 5) % 16 < 8 ? 220 : 30));

describe("medir", () => {
  it("uma imagem nítida vale mais do que a mesma tremida", () => {
    expect(medir(xadrez(4), L, A).nitidez).toBeGreaterThan(10 * medir(tremida, L, A).nitidez);
  });
  it("uma parede lisa e uma sala às escuras não servem", () => {
    expect(vazio(medir(imagem(() => 180), L, A))).toBe(true);
    expect(vazio(medir(imagem((x) => (x % 9 ? 3 : 60)), L, A))).toBe(true);
    expect(vazio(medir(xadrez(6), L, A))).toBe(false);
  });
  it("passa a cinzento", () => expect([...cinzento(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2)]).toEqual([255, 0]));
  it("a mesma vista mais clara continua a ser a mesma", () => {
    const m = medir(xadrez(8), L, A).marca;
    expect(diferenca(m, m.map((v) => v + 20))).toBeLessThan(0.02);
    expect(diferenca(cena(0), cena(1))).toBeGreaterThan(0.3);
  });
});

describe("escolherMomentos", () => {
  it("deixa de fora os vazios e prefere os nítidos", () => {
    const ms = [momento(0, { nitidez: 5 }), momento(1, { marca: cena(0) }), momento(2, { conteudo: 0 }), momento(3, { nitidez: 4, marca: cena(1) }), momento(4, { marca: cena(2) })];
    expect(escolherMomentos(ms, 2)).toEqual([1, 4]);
  });
  it("espalha por todo o vídeo, mesmo que o princípio seja o mais nítido", () => {
    const ms = Array.from({ length: 60 }, (_, i) => momento(i, { nitidez: i < 20 ? 500 + i : 100 + i, marca: cena(i % 3) })), f = escolherMomentos(ms, 6).map((i) => ms[i]!.t);
    expect(f).toHaveLength(6);
    expect(f.filter((t) => t >= 40).length).toBeGreaterThanOrEqual(1);
    expect(f).toEqual([...f].sort((a, b) => a - b));
  });
  it("com menos momentos do que lugares, ficam todos; sem nenhum útil, manda o que há", () => {
    expect(escolherMomentos([momento(0), momento(1)], 5)).toEqual([0, 1]);
    expect(escolherMomentos([momento(0, { luz: 2 }), momento(1, { luz: 2 })], 5)).toEqual([0, 1]);
    expect(escolherMomentos([], 5)).toEqual([]);
    expect(escolherMomentos([momento(0)], 0)).toEqual([]);
  });
});

describe("espreitar", () => {
  it("dois por segundo, primeiro por alto e depois os do meio", () => {
    expect(espreitar(3, 2, 100)).toEqual([0.25, 1.25, 2.25, 0.75, 1.75, 2.75]);
    expect(espreitar(600, 20, 170)).toHaveLength(170);
    expect(espreitar(Number.POSITIVE_INFINITY, 1, 9)).toEqual([]);
  });
  it("relógio", () => { expect(relogio(94.7)).toBe("1:34"); expect(relogio(-1)).toBe("0:00"); });
});
