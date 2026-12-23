import { describe, expect, it } from "vitest";
import { lerConstrucao, modeloPorId, type Construcao, type Rot } from "../tresd/regrasConstrucao";
import { usarAMedida } from "../tresd/regrasAMedida";
import type { AtivoPlanta } from "../tresd/regrasPlanta";
import { assentar, postosDosAtivos, tampos } from "./regrasAssentar";
import { montarEdificio, type EdificioLido, type SalaLida } from "./regrasGerado";
import { arrumarFeito } from "./regrasRepetidos";

const cx = (l: number, a: number, p: number, y: number, x = 0, z = 0) => ({ f: "caixa", x, z, y, l, a, p, cor: "#d9d7cc" });
const novo = (v: object) => usarAMedida(v)!;
const MESA = novo({ nome: "Mesa de madeira", uso: "mesa", pecas: [{ ...cx(2, 0.04, 0.8, 0.72), f: "arr" }, cx(0.05, 0.72, 0.05, 0, -0.9), cx(0.05, 0.72, 0.05, 0, 0.9)] });
const APARADOR = novo({ nome: "Aparador preto", uso: "encostado", pecas: [cx(1.2, 0.85, 0.44, 0)] });
const FRIGORIFICO = novo({ nome: "Frigorífico", uso: "encostado", pecas: [cx(0.6, 1.8, 0.6, 0)] });
const GARRAFAS = novo({ nome: "Garrafas", uso: "em_cima", pecas: [cx(0.4, 0.3, 0.3, 0.76)] }), LATA = novo({ nome: "Lata de café", uso: "em_cima", pecas: [cx(0.4, 0.2, 0.3, 0.85)] });
const COPOS = novo({ nome: "Copos", uso: "em_cima", pecas: [cx(0.2, 0.2, 0.2, 0.85)] }), MALA = novo({ nome: "Mala", uso: "em_cima", pecas: [cx(0.5, 0.3, 0.4, 1.8)] }), ALTAS = novo({ nome: "Garrafas altas", uso: "em_cima", pecas: [cx(0.4, 0.3, 0.3, 0.88)] });
const TODAS = [MESA, APARADOR, FRIGORIFICO, GARRAFAS, LATA, COPOS, MALA, ALTAS], modelos = Object.fromEntries(TODAS.map((m) => [m.id, m.a]));
type O = [string, string, number, number, Rot];
const feito = (objetos: O[]): Construcao => lerConstrucao({ v: 1, modelos, pisos: [{ nivel: 0, salas: [{ id: "s", nome: "A", x: 0, z: 0, larg: 6, prof: 6, chao: "mosaico", ativoId: null }], paredes: [], aberturas: [], objetos: objetos.map(([id, modelo, x, z, rot]) => ({ id, modelo, x, z, rot })) }] })!;
const passa = (l: O[], outros: Parameters<typeof assentar>[2] = []) => { const r = assentar(feito(l).pisos[0]!, modelos, outros); return { ...r, o: Object.fromEntries(r.p.objetos.map((o) => [o.id, o])) }; };

describe("os tampos", () => {
  it("rodam com o móvel; as pernas não contam", () => {
    expect(tampos({ modelo: MESA.id, x: 2, z: 3, rot: 90 })).toEqual([{ x0: 1.6, x1: 2.4, z0: 2, z1: 4, y: 0.76 }]);
  });
});

describe("o que está em cima", () => {
  it("com um bocado de fora, desliza para dentro do tampo", () => {
    const r = passa([["m", MESA.id, 3, 3, 0], ["g", GARRAFAS.id, 4, 3, 0]]);
    expect([r.o.g!.x, r.o.g!.z, r.mexidos]).toEqual([3.8, 3, 1]);
  });
  it("a flutuar um palmo acima, desce ao tampo, com a peça gravada", () => {
    const r = passa([["m", MESA.id, 3, 3, 0], ["g", ALTAS.id, 3, 3, 0]]);
    expect(modeloPorId(r.o.g!.modelo)!.elev).toBeCloseTo(0.76); expect(r.modelos[r.o.g!.modelo]!.nome).toBe("Garrafas altas");
  });
  it("em cima de duas mesas encostadas, fica onde está", () => {
    expect(passa([["a", MESA.id, 1.5, 3, 0], ["b", MESA.id, 3.55, 3, 0], ["g", GARRAFAS.id, 2.52, 3, 0]]).mexidos).toBe(0);
  });
  it("sem nada por perto não se mexe: pode estar em cima de um ativo", () => {
    expect(passa([["m", MESA.id, 1.5, 1, 0], ["g", GARRAFAS.id, 4.5, 4.5, 0]]).mexidos).toBe(0);
  });
  it("também se pousa num equipamento", () => {
    const r = passa([["g", MALA.id, 3.3, 3, 0]], [{ modelo: FRIGORIFICO.id, x: 3, z: 3, rot: 0 }]);
    expect(r.o.g!.x).toBe(3.05);
  });
  it("num 3D já guardado, em cima de um ativo com sítio marcado; os outros não contam", () => {
    const c = { ...feito([["g", MALA.id, 3.3, 3, 0]]), vistas: { f: FRIGORIFICO.id, s: FRIGORIFICO.id } };
    const ativo = (id: string, x: number | null) => ({ id, codigo: null, nome: "Frigorífico", tipo: "equipamento", categoria: null, subcategoria: null, piso: "RC", espaco_id: null, pos_x: x, pos_y: null, pos_z: x, area_m2: null, estado: "ok" }) as unknown as AtivoPlanta;
    expect(postosDosAtivos(c, [ativo("f", 3), ativo("s", null)])).toEqual([{ nivel: 0, modelo: FRIGORIFICO.id, x: 3, z: 3, rot: 0 }]);
    const r = arrumarFeito(c, postosDosAtivos(c, [ativo("f", 3)]));
    expect([r.construcao.pisos[0]!.objetos[0]!.x, r.mexidos]).toEqual([3.05, 1]); expect(arrumarFeito(c).mexidos).toBe(0);
  });
  it("um aparador atravessado vira-se para onde está o que tem em cima", () => {
    const l: O[] = [["a", APARADOR.id, 3, 3, 90], ["l", LATA.id, 2.65, 3, 0], ["c", COPOS.id, 3.45, 3, 0]];
    expect([passa(l).o.a!.rot, passa(l).o.l!.x]).toEqual([0, 2.65]);
    // com uma coisa só não se sabe
    expect(passa(l.slice(0, 2)).o.a!.rot).toBe(90);
  });
  it("arrumar duas vezes é o mesmo que uma, e o que se grava lê-se igual", () => {
    const r = arrumarFeito(feito([["m", MESA.id, 3, 3, 0], ["g", ALTAS.id, 4, 3.2, 0], ["a", APARADOR.id, 1, 5, 90], ["l", LATA.id, 0.65, 5, 0], ["c", COPOS.id, 1.45, 5, 0]]));
    expect(r.mexidos).toBe(2);
    const lida = lerConstrucao(JSON.parse(JSON.stringify(r.construcao)))!;
    expect(lida.pisos).toEqual(r.construcao.pisos); expect(lida.modelos![lida.pisos[0]!.objetos.find((o) => o.id === "g")!.modelo]!.nome).toBe("Garrafas altas"); expect(arrumarFeito(lida).mexidos).toBe(0);
  });
});

describe("ao gerar", () => {
  const sala: SalaLida = { chave: "s", nome: "Copa", tipo: "copa", x: 0, z: 0, larg: 6, prof: 6, certeza: "alta", vista: true };
  it("o que estava em cima de um equipamento vai atrás dele quando ele se encosta", () => {
    const lido: EdificioLido = { resumo: "", medidas: "das_notas", duvidas: [], modelos, pisos: [{ nivel: 0, salas: [sala], portas: [], janelas: [],
      equipamentos: [{ sala: "s", nome: "Frigorífico", marca: "", certeza: "alta", modelo: FRIGORIFICO.id, x: 3, z: 0.75, virado: "baixo" }],
      moveis: [{ sala: "s", modelo: MALA.id, x: 3, z: 0.75, virado: "baixo", exato: true }] }] };
    const g = montarEdificio(lido)!, e = g.equipamentos.find((x) => x.nome === "Frigorífico")!, m = g.construcao.pisos[0]!.objetos.find((o) => g.construcao.modelos![o.modelo]?.nome === "Mala")!;
    expect(e.z).toBeLessThan(0.5); expect(Math.abs(m.z - e.z)).toBeLessThan(0.11); expect(Math.abs(m.x - e.x)).toBeLessThan(0.06);
  });
});
