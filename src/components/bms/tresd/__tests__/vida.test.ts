// BMLar Beta (21/12/2026): «Ver a viver»: as pessoas ficam dentro das salas, param à frente das coisas e passam pelas portas.
import { describe, expect, it } from "vitest";
import type { PisoC, SalaC } from "../regrasConstrucao";
import { MAX_PESSOAS, aleatorio, passagens, passoDaVida, pessoasIniciais, sitiosDaSala } from "../regrasVida";

const sala = (id: string, x: number, z: number, larg: number, prof: number): SalaC => ({ id, nome: id, x, z, larg, prof, chao: "madeira", ativoId: null });
const piso = (extra: Partial<PisoC> = {}): PisoC => ({ nivel: 0, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });
const dentroDe = (s: SalaC, x: number, z: number) => x >= s.x && x <= s.x + s.larg && z >= s.z && z <= s.z + s.prof;

const p = piso({
  salas: [sala("a", 0, 0, 4, 4), sala("b", 4, 0, 5, 4)],
  aberturas: [{ id: "p1", tipo: "porta", x: 4, z: 2 }],
  objetos: [{ id: "o1", modelo: "secretaria", x: 2, z: 1, rot: 0 }],
});

describe("ver a viver", () => {
  it("cada sala tem gente pelo tamanho, até ao máximo", () => {
    const g = pessoasIniciais(p);
    expect(g.filter((x) => x.salaId === "a")).toHaveLength(3);
    expect(g.filter((x) => x.salaId === "b")).toHaveLength(3);
    const grande = piso({ salas: Array.from({ length: 10 }, (_, i) => sala(`s${i}`, i * 5, 0, 5, 5)) });
    expect(pessoasIniciais(grande).length).toBeLessThanOrEqual(MAX_PESSOAS);
  });
  it("o sítio à frente de uma secretária fica à frente dela e virado para ela", () => {
    const [s] = sitiosDaSala(p, p.salas[0]!);
    expect(s!.z).toBeGreaterThan(1);
    expect(Math.abs(s!.x - 2)).toBeLessThan(0.01);
    expect(Math.abs(Math.cos(s!.olhar!) + 1)).toBeLessThan(0.01); // olha para z negativo (para a secretária)
  });
  it("a porta entre as duas salas é uma passagem, com um ponto de cada lado", () => {
    const [q] = passagens(p);
    expect(q).toMatchObject({ a: "a", b: "b", porta: { x: 4, z: 2 } });
    expect(q!.ladoA.x).toBeLessThan(4);
    expect(q!.ladoB.x).toBeGreaterThan(4);
  });
  it("ao fim de muitos passos ninguém sai do edifício e alguém mudou de sala", () => {
    let g = pessoasIniciais(p, 3);
    const rnd = aleatorio(11);
    const mudou = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      g = passoDaVida(p, g, 0.05, rnd);
      for (const pe of g) {
        expect(p.salas.some((s) => dentroDe(s, pe.x, pe.z))).toBe(true);
        if (!pe.id.startsWith(pe.salaId + ":")) mudou.add(pe.id);
      }
    }
    expect(mudou.size).toBeGreaterThan(0);
  });
  it("as pessoas de uma sala apagada saem", () => {
    const g = pessoasIniciais(p);
    const semB = { ...p, salas: [p.salas[0]!] };
    expect(passoDaVida(semB, g, 0.05, aleatorio(1)).every((pe) => pe.salaId === "a")).toBe(true);
  });
});
