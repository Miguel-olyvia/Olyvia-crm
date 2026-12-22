import { describe, expect, it } from "vitest";
import type { PisoC, SalaC } from "../../tresd/regrasConstrucao";
import { Chao, Vida, lotacao, sitiosDoPiso } from "./vida";

const sala = (id: string, x: number, z: number, larg: number, prof: number): SalaC => ({ id, nome: id, x, z, larg, prof, chao: "mosaico", ativoId: null });
const piso = (p: Partial<PisoC>): PisoC => ({ nivel: 0, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...p });
const duas = (porta: boolean) => piso({ salas: [sala("a", 0, 0, 4, 4), sala("b", 4, 0, 4, 4)], aberturas: porta ? [{ id: "p", tipo: "porta", x: 4, z: 3 }] : [] });

describe("o chão livre", () => {
  it("de uma sala para a outra só se passa pela porta", () => {
    const c = new Chao(duas(true)).caminho({ x: 1, z: 1 }, { x: 7, z: 1 });
    expect(c).not.toBeNull();
    // atravessa x = 4 à altura da porta
    let antes = { x: 1, z: 1 };
    for (const q of c!) { if ((antes.x - 4) * (q.x - 4) < 0) { const z = antes.z + ((4 - antes.x) / (q.x - antes.x)) * (q.z - antes.z); expect(Math.abs(z - 3)).toBeLessThan(0.5); } antes = q; }
    expect(new Chao(duas(false)).caminho({ x: 1, z: 1 }, { x: 7, z: 1 })).toBeNull();
  });
  it("contorna um equipamento no meio", () => {
    const c = new Chao(piso({ salas: [sala("a", 0, 0, 6, 4)] }), [{ id: "m", x: 3, z: 2, larg: 1, prof: 2 }]).caminho({ x: 1, z: 2 }, { x: 5, z: 2 });
    expect(c!.length).toBeGreaterThan(1);
  });
});

describe("a vida", () => {
  const p = piso({ salas: [sala("a", 0, 0, 5, 4)], objetos: [{ id: "c", modelo: "cadeira", x: 2, z: 2, rot: 0 }, { id: "e", modelo: "estante", x: 4, z: 0.4, rot: 0 }] });
  it("uma cadeira é para sentar, um móvel vê-se de frente", () => {
    const s = sitiosDoPiso(p, new Chao(p));
    expect(s.find((q) => q.chave === "c")?.pose).toBe("sentado");
    expect(s.find((q) => q.chave === "e")?.pose).toBe("trabalha");
  });
  it("ao fim de dois minutos ninguém está dentro de uma parede nem dois no mesmo sítio", () => {
    const d = duas(true), v = new Vida(d, [], lotacao(d, 1));
    expect(v.pessoas.length).toBeGreaterThan(1);
    for (let i = 0; i < 1200; i++) v.passo(0.1);
    const chaves = v.pessoas.map((q) => q.destino?.chave);
    expect(new Set(chaves).size).toBe(chaves.length);
    for (const q of v.pessoas) { expect(q.x).toBeGreaterThan(0); expect(q.x).toBeLessThan(8); expect(q.z).toBeGreaterThan(0); expect(q.z).toBeLessThan(4); }
  });
  it("o técnico anda até ao equipamento e fica virado para ele", () => {
    const v = new Vida(piso({ salas: [sala("a", 0, 0, 5, 4)] }), [{ id: "x", x: 4.5, z: 2, larg: 0.8, prof: 0.8 }], 0);
    v.tecnico("t", { x: 4.5, z: 2 }, { x: 0.6, z: 3.4 });
    for (let i = 0; i < 100; i++) v.passo(0.1);
    const t = v.pessoas[0]!;
    expect(Math.hypot(t.x - 4.5, t.z - 2)).toBeLessThan(1);
    const d = Math.hypot(4.5 - t.x, 2 - t.z);
    expect((Math.sin(t.ang) * (4.5 - t.x) + Math.cos(t.ang) * (2 - t.z)) / d).toBeGreaterThan(0.95);
    v.tirarTecnicos(new Set());
    expect(v.pessoas).toHaveLength(0);
  });
  it("quando o andar muda, só se mexe quem perdeu o lugar", () => {
    const cad = (id: string, x: number) => ({ id, modelo: "cadeira", x, z: 1.5, rot: 0 as const }), antes = piso({ salas: [sala("a", 0, 0, 10, 5)], objetos: [cad("c1", 2), cad("c2", 5), cad("c3", 8)] });
    const v = new Vida(antes, [], 3);
    const onde = () => new Map(v.pessoas.map((q) => [q.id, `${q.x.toFixed(2)},${q.z.toFixed(2)}`]));
    const de = onde(), senta = v.pessoas.find((q) => q.destino?.pose === "sentado")!;
    v.rever({ ...antes }, [], 3);
    expect(onde()).toEqual(de);
    // tira-se a cadeira de uma pessoa: ninguém salta, e só essa se põe a caminho
    v.rever({ ...antes, objetos: antes.objetos.filter((o) => o.id !== senta.destino!.chave) }, [], 3);
    expect(onde()).toEqual(de);
    expect(v.pessoas.filter((q) => q.caminho.length).map((q) => q.id)).toEqual([senta.id]);
  });
  it("com mais gente as que cá estavam ficam, com menos saem as últimas", () => {
    const p = piso({ salas: [sala("a", 0, 0, 10, 5), sala("b", 10, 0, 6, 5)] }), v = new Vida(p, [], 2), duasIds = v.pessoas.map((q) => q.id);
    v.rever(p, [], 4);
    expect(v.pessoas.slice(0, 2).map((q) => q.id)).toEqual(duasIds);
    expect(new Set(v.pessoas.map((q) => q.id)).size).toBe(4);
    v.rever(p, [], 1);
    expect(v.pessoas.map((q) => q.id)).toEqual(duasIds.slice(0, 1));
  });
});
