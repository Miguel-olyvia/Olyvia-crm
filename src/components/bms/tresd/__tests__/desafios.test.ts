// BMLar Beta (21/12/2026): os desafios do modo «Construir» e as paredes em recorte.
import { describe, expect, it } from "vitest";
import type { Construcao, PisoC, SalaC } from "../regrasConstrucao";
import { DESAFIOS, NIVEIS, desafiosNovos, estadoDosDesafios } from "../regrasDesafios";
import { alturasDoPiso, paredeCortada, vistaArredondada } from "../regrasAcabamentos";

const sala = (id: string, x: number, z: number, larg: number, prof: number, extra: Partial<SalaC> = {}): SalaC => ({ id, nome: id, x, z, larg, prof, chao: "madeira", ativoId: null, ...extra });
const piso = (nivel: number, extra: Partial<PisoC> = {}): PisoC => ({ nivel, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });
const vazio: Construcao = { v: 1, pisos: [piso(0)] };

describe("desafios", () => {
  it("um edifício vazio é Aprendiz com 0 pontos", () => {
    const e = estadoDosDesafios(vazio);
    expect(e).toMatchObject({ pontos: 0, nivel: "Aprendiz", feitos: [] });
    expect(e.total).toBe(DESAFIOS.reduce((t, d) => t + d.pontos, 0));
    expect(e.seguinte).toEqual({ nome: "Construtor", faltam: 60 });
  });
  it("a primeira sala, portas, janelas, cores e plantas contam", () => {
    const c: Construcao = {
      v: 1,
      fachada: "tijolo",
      pisos: [piso(0, {
        salas: [sala("a", 0, 0, 4, 4, { tinta: "azul" }), sala("b", 4, 0, 4, 4, { tinta: "verde" }), sala("c", 0, 4, 4, 4, { dentro: ["azulejo", null, null, null] })],
        aberturas: [
          { id: "p1", tipo: "porta", x: 4, z: 2 }, { id: "p2", tipo: "porta", x: 2, z: 4 },
          { id: "j1", tipo: "janela", x: 0, z: 2 }, { id: "j2", tipo: "janela", x: 8, z: 2 }, { id: "j3", tipo: "janela", x: 0, z: 6 },
        ],
        objetos: [1, 2, 3].map((i) => ({ id: `o${i}`, modelo: "planta", x: i, z: 1, rot: 0 as const })),
      })],
    };
    const e = estadoDosDesafios(c);
    for (const id of ["primeira_sala", "portas", "janelas", "cores", "plantas", "fachada"]) expect(e.feitos, id).toContain(id);
    expect(e.feitos).not.toContain("telhado");
    expect(e.feitos).not.toContain("andares");
  });
  it("dois pisos com escada, cave e níveis", () => {
    const c: Construcao = {
      v: 1, telhado: { forma: "quatro_aguas", cor: "telha" } as Construcao["telhado"],
      pisos: [piso(-1, { salas: [sala("k", 0, 0, 10, 10)] }), piso(0, { salas: [sala("a", 0, 0, 10, 10)], ligacoes: [{ id: "e", tipo: "escada", x: 2, z: 2, rot: 0 }] }), piso(1, { salas: [sala("b", 0, 0, 10, 10)] })],
    };
    const e = estadoDosDesafios(c);
    expect(e.feitos).toEqual(expect.arrayContaining(["andares", "cave", "telhado", "area"]));
    expect(NIVEIS.map((n) => n.nome)).toContain(e.nivel);
    expect(e.pontos).toBeGreaterThanOrEqual(10 + 30 + 20 + 15 + 30);
  });
  it("só os desafios que passaram a cumpridos fazem festa", () => {
    expect(desafiosNovos(["primeira_sala"], ["primeira_sala", "cave"]).map((d) => d.id)).toEqual(["cave"]);
    expect(desafiosNovos(["cave"], [])).toEqual([]);
  });
});

describe("paredes em recorte", () => {
  const s = sala("a", 0, 0, 4, 4);
  const centro = { x: 2, z: 2 };
  const v = { dx: 0, dz: -1 }; // câmara do lado de +z, a olhar para -z
  it("baixa a parede do lado da câmara e deixa a de trás", () => {
    expect(paredeCortada({ x1: 0, z1: 4, x2: 4, z2: 4 }, s, centro, v)).toBe(true);
    expect(paredeCortada({ x1: 0, z1: 0, x2: 4, z2: 0 }, s, centro, v)).toBe(false);
    // as de lado (perpendiculares à vista) ficam
    expect(paredeCortada({ x1: 0, z1: 0, x2: 0, z2: 4 }, s, centro, v)).toBe(false);
  });
  it("as alturas seguem a vista; sem vista, tudo alto", () => {
    const p = { salas: [{ ...s }], paredes: [] };
    const alt = alturasDoPiso(p, v, 2.8, 0.15);
    expect(alt({ x1: 0, z1: 4, x2: 4, z2: 4, salaId: "a" })).toBe(0.15);
    expect(alt({ x1: 0, z1: 0, x2: 4, z2: 0, salaId: "a" })).toBe(2.8);
    expect(alturasDoPiso(p, null, 2.8, 0.15)({ x1: 0, z1: 4, x2: 4, z2: 4, salaId: "a" })).toBe(2.8);
  });
  it("a vista arredonda-se a 16 direções (não refaz as paredes a cada pixel)", () => {
    expect(vistaArredondada(0.01, -1)).toEqual(vistaArredondada(0, -1));
    expect(vistaArredondada(0, 0)).toBeNull();
  });
});
