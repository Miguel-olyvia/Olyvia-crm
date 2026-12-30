import { describe, expect, it } from "vitest";
import type { Construcao } from "../../tresd/regrasConstrucao";
import { abrirVao, arLivre, cheioDe, desenharParede, desenharSala, fachada, mobilar, pousarNaObra, puxarLado } from "./acoes";
import { fixosAoAbrir, mapaDoEdificio, type Obra } from "./obra";
import type { AtivoPlanta } from "../../tresd/regrasPlanta";

const c: Construcao = { v: 1, pisos: [{ nivel: 0, salas: [{ id: "s", nome: "Sala", x: 0, z: 0, larg: 8, prof: 6, chao: "mosaico", ativoId: null }], paredes: [], aberturas: [], objetos: [], ligacoes: [] }] };
const o: Obra = { c, mov: {} }, m = mapaDoEdificio(o, []);
const bom = <T extends object>(r: T | { erro: string }) => { if ("erro" in r) throw new Error((r as { erro: string }).erro); return r as T; };

describe("as ferramentas", () => {
  it("uma sala nova nasce encostada, e com tipo nasce mobilada; por cima de outra não", () => {
    const r = bom(desenharSala(o, m, 0, { x: 8, z: 0 }, { x: 13, z: 5 }, "reunioes")), p = r.obra.c.pisos[0]!;
    expect(p.salas).toHaveLength(2); expect(p.objetos.length).toBeGreaterThan(3); expect(r.novo?.tipo).toBe("sala");
    const e = bom(desenharSala(o, m, 0, { x: 7, z: -1 }, { x: 13, z: 5 }, null)).obra.c.pisos[0]!.salas[1]!; expect(e).toMatchObject({ x: 8, z: -1, larg: 5, prof: 6 }); // apara-se e encosta
    expect(desenharSala(o, m, 0, { x: 1, z: 1 }, { x: 6, z: 5 }, null)).toHaveProperty("erro");
    expect(desenharSala(o, m, 0, { x: 9, z: 0 }, { x: 9.2, z: 5 }, null)).toHaveProperty("erro");
  });
  it("quatro paredes fecham uma sala", () => {
    let x = o; for (const [a, b] of [[[10, 0], [14, 0]], [[14, 0], [14, 4]], [[14, 4], [10, 4]], [[10, 4], [10, 0]]] as const) x = bom(desenharParede(x, 0, { x: a[0], z: a[1] }, { x: b[0], z: b[1] })).obra;
    expect(x.c.pisos[0]!.salas).toHaveLength(2); expect(x.c.pisos[0]!.paredes).toHaveLength(0);
  });
  it("uma porta vai para a parede mais perto do dedo, e ao puxar a parede vai com ela", () => {
    const r = bom(abrirVao(o, 0, "porta", 6, 3, "vidro")).obra, a = r.c.pisos[0]!.aberturas[0]!; expect(a).toMatchObject({ x: 8, estilo: "vidro" });
    expect(puxarLado(r, 0, "s", 1, 10).c.pisos[0]!.aberturas[0]!.x).toBe(10);
  });
  it("pousa, diz em que bate, e a escada avisa quando não há piso por cima", () => {
    const r = bom(pousarNaObra(o, m, 0, { tipo: "objeto", modelo: "secretaria" }, 4, 3, 0)); expect(r.obra.c.pisos[0]!.objetos).toHaveLength(1);
    expect(bom(pousarNaObra(o, m, 0, { tipo: "ligacao", qual: "escada" }, 4, 3, 0)).diz).toContain("à espera");
  });
  it("fachada, mobilar e contar o que se perde", () => {
    expect(fachada(o, "tijolo").c.fachada).toBe("tijolo"); expect(fachada(fachada(o, "tijolo"), "tijolo").c.fachada).toBe("tijolo");
    const r = bom(mobilar(o, m, 0, "s", "escritorio")); expect(cheioDe(r.obra, 0)).toBeGreaterThan(3); expect(cheioDe(o, 1)).toBe(0);
  });
  it("um equipamento sem posição gravada fica onde estava ao abrir, mesmo que se construa à volta", () => {
    const at = [{ id: "q", codigo: "q", nome: "Q", tipo: "equipamento", categoria: "AVAC", subcategoria: null, piso: "RC", espaco_id: null, pos_x: null, pos_y: null, pos_z: null, area_m2: null, estado: "ok" } as unknown as AtivoPlanta];
    const a = mapaDoEdificio(o, at), f = fixosAoAbrir(a), n = bom(desenharSala(o, a, 0, { x: 8, z: 0 }, { x: 20, z: 6 }, null)).obra, q = mapaDoEdificio(n, at, f).equip.get("q")!;
    expect(q.x).toBeCloseTo(a.equip.get("q")!.x, 1); expect(q.z).toBeCloseTo(a.equip.get("q")!.z, 1);
  });
});

describe("ao ar livre", () => {
  it("uma sala perde as paredes com as portas que lá estavam, e volta a tê-las", () => {
    const comPorta = bom(abrirVao(o, 0, "porta", 6, 3, "vidro")).obra, fora = arLivre(comPorta, 0, "s", true), p = fora.c.pisos[0]!;
    expect(p.salas[0]!.aberta).toBe(true); expect(p.aberturas).toHaveLength(0); expect(comPorta.c.pisos[0]!.aberturas).toHaveLength(1);
    expect("aberta" in arLivre(fora, 0, "s", false).c.pisos[0]!.salas[0]!).toBe(false);
  });
});
