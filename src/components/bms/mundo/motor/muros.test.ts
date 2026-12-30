import { describe, expect, it } from "vitest";
import type { PisoC, SalaC } from "../../tresd/regrasConstrucao";
import { ALTURA_MURO, ESPESSURA, naFaceDaParede, redeDoPiso, type Muro } from "./muros";

const sala = (id: string, x: number, z: number, larg: number, prof: number, extra: Partial<SalaC> = {}): SalaC => ({ id, nome: id, x, z, larg, prof, chao: "mosaico", ativoId: null, ...extra });
const piso = (p: Partial<PisoC>): PisoC => ({ nivel: 0, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...p });

/** O retângulo que um muro ocupa no chão. */
const ret = (m: Muro) => (m.eixo === "x" ? { x0: m.de, x1: m.ate, z0: m.c - m.esp / 2, z1: m.c + m.esp / 2 } : { x0: m.c - m.esp / 2, x1: m.c + m.esp / 2, z0: m.de, z1: m.ate });
const area = (ms: readonly Muro[]) => ms.reduce((t, m) => t + (m.ate - m.de) * m.esp, 0);
/** Nenhum par de muros à mesma altura ocupa o mesmo chão. */
const sobrepostos = (ms: readonly Muro[]) => {
  let n = 0;
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
    const a = ret(ms[i]!), b = ret(ms[j]!);
    const mesmaAltura = ms[i]!.y0 < ms[j]!.y1 && ms[j]!.y0 < ms[i]!.y1;
    if (mesmaAltura && Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-3 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1e-3) n++;
  }
  return n;
};

describe("a rede de paredes", () => {
  it("uma sala: quatro paredes, cantos cheios e sem sobreposições", () => {
    const r = redeDoPiso(piso({ salas: [sala("a", 0, 0, 4, 3)] }));
    expect(r.muros).toHaveLength(4);
    expect(sobrepostos(r.muros)).toBe(0);
    // o anel todo: o retângulo de fora menos o de dentro
    const e = ESPESSURA.fora;
    expect(area(r.muros)).toBeCloseTo((4 + e) * (3 + e) - (4 - e) * (3 - e), 5);
  });

  it("duas salas encostadas partilham uma só parede, mais fina, com sala dos dois lados", () => {
    const r = redeDoPiso(piso({ salas: [sala("a", 0, 0, 4, 3, { tinta: "azul" }), sala("b", 4, 0, 3, 3, { tinta: "verde" })] }));
    const meio = r.muros.filter((m) => m.eixo === "z" && m.c === 4);
    expect(meio).toHaveLength(1);
    expect(meio[0]).toMatchObject({ esp: ESPESSURA.dentro, salaMais: "b", salaMenos: "a", mais: "verde", menos: "azul" });
    expect(sobrepostos(r.muros)).toBe(0);
  });

  it("um cruzamento de quatro salas não sobrepõe nada", () => {
    const r = redeDoPiso(piso({ salas: [sala("a", 0, 0, 3, 3), sala("b", 3, 0, 3, 3), sala("c", 0, 3, 3, 3), sala("d", 3, 3, 3, 3)] }));
    expect(sobrepostos(r.muros)).toBe(0);
    expect(r.muros.filter((m) => m.salaMais && m.salaMenos)).toHaveLength(4);
  });

  it("salas desencontradas partem a parede onde muda o vizinho", () => {
    const r = redeDoPiso(piso({ salas: [sala("a", 0, 0, 4, 4), sala("b", 4, 1, 3, 2)] }));
    const meio = r.muros.filter((m) => m.eixo === "z" && m.c === 4);
    expect(meio.map((m) => m.salaMais)).toEqual([null, "b", null]);
    expect(sobrepostos(r.muros)).toBe(0);
  });

  it("a porta deixa só a verga; a janela, o peitoril e a verga", () => {
    const r = redeDoPiso(piso({ salas: [sala("a", 0, 0, 5, 4)], aberturas: [{ id: "p", tipo: "porta", x: 2, z: 4 }, { id: "j", tipo: "janela", x: 2.5, z: 0 }] }));
    const frente = r.muros.filter((m) => m.eixo === "x" && m.c === 4 && m.y0 > 0);
    expect(frente).toHaveLength(1);
    expect(frente[0]!.y1).toBe(ALTURA_MURO);
    expect(r.muros.filter((m) => m.eixo === "x" && m.c === 0 && (m.y0 > 0 || m.y1 < ALTURA_MURO))).toHaveLength(2);
    expect(r.vaos.map((v) => v.id).sort()).toEqual(["j", "p"]);
    expect(r.vaos.find((v) => v.id === "p")).toMatchObject({ eixo: "x", x: 2, z: 4, salaMenos: "a", salaMais: null });
  });

  it("o acabamento de fora segue o lado da sala e, sem ele, a fachada", () => {
    const r = redeDoPiso(piso({ salas: [sala("a", 0, 0, 4, 3, { fora: ["tijolo", null, null, null], dentro: [null, "flores", null, null] })] }), "pedra");
    const m = (eixo: "x" | "z", c: number) => r.muros.find((k) => k.eixo === eixo && k.c === c)!;
    expect(m("x", 0)).toMatchObject({ menos: "tijolo", mais: "branco" });
    expect(m("x", 3)).toMatchObject({ mais: "pedra", menos: "branco" });
    expect(m("z", 4)).toMatchObject({ menos: "flores", mais: "pedra" });
  });

  it("uma parede solta dentro de uma sala divide-a sem mudar de dono, e pinta cada face do lado certo", () => {
    const r = redeDoPiso(piso({ salas: [sala("a", 0, 0, 6, 4)], paredes: [{ id: "w", x1: 1, z1: 2, x2: 4, z2: 2, acab: ["azul", "rosa"] }] }));
    const w = r.muros.find((k) => k.eixo === "x" && k.c === 2)!;
    // a normal de (1,2)→(4,2) é (0, 3): a face [0] é a do lado de z maior
    expect(w).toMatchObject({ salaMais: "a", salaMenos: "a", mais: "azul", menos: "rosa" });
    const v = redeDoPiso(piso({ salas: [sala("a", 0, 0, 6, 4)], paredes: [{ id: "w", x1: 3, z1: 1, x2: 3, z2: 3, acab: ["azul", "rosa"] }] })).muros.find((k) => k.eixo === "z" && k.c === 3)!;
    // a normal de (3,1)→(3,3) é (-2, 0): a face [0] é a do lado de x menor
    expect(v).toMatchObject({ menos: "azul", mais: "rosa" });
  });

  it("o que está pendurado fica à face da parede desenhada, dos quatro lados", () => {
    const ms = redeDoPiso(piso({ salas: [sala("a", 0, 0, 4, 3), sala("b", 4, 0, 3, 3)] })).muros, prof = 0.06, junto = 0.05 + prof / 2, fora = ESPESSURA.fora / 2 + prof / 2 + 0.002;
    expect(naFaceDaParede(ms, { x: 2, z: junto, rot: 0 }, prof).z).toBeCloseTo(fora, 5);
    expect(naFaceDaParede(ms, { x: 2, z: 3 - junto, rot: 180 }, prof).z).toBeCloseTo(3 - fora, 5);
    expect(naFaceDaParede(ms, { x: junto, z: 1, rot: 270 }, prof).x).toBeCloseTo(fora, 5);
    expect(naFaceDaParede(ms, { x: 7 - junto, z: 1, rot: 90 }, prof).x).toBeCloseTo(7 - fora, 5);
    // na parede entre salas falta menos; longe da parede não se mexe
    expect(naFaceDaParede(ms, { x: 4 + junto, z: 1, rot: 270 }, prof).x).toBeCloseTo(4 + ESPESSURA.dentro / 2 + prof / 2 + 0.002, 5);
    const meio = { x: 2, z: 1.5, rot: 0 };
    expect(naFaceDaParede(ms, meio, prof)).toBe(meio);
  });

  it("uma parede na diagonal vai à parte", () => {
    const r = redeDoPiso(piso({ paredes: [{ id: "w", x1: 0, z1: 0, x2: 3, z2: 2 }] }));
    expect(r.muros).toHaveLength(0);
    expect(r.tortos).toHaveLength(1);
  });
});

describe("uma zona ao ar livre", () => {
  it("não levanta paredes, e a sala ao lado fica com as suas quatro", () => {
    const so = redeDoPiso(piso({ salas: [sala("jardim", 0, 0, 10, 8, { aberta: true })] })); expect(so.muros).toHaveLength(0);
    const com = redeDoPiso(piso({ salas: [sala("casa", 0, 0, 4, 3), sala("jardim", 4, 0, 10, 8, { aberta: true })] })), sem = redeDoPiso(piso({ salas: [sala("casa", 0, 0, 4, 3)] }));
    expect(com.muros).toHaveLength(4); expect(area(com.muros)).toBeCloseTo(area(sem.muros), 6);
  });
});
