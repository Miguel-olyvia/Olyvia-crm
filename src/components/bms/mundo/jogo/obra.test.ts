import { describe, expect, it } from "vitest";
import type { Construcao } from "../../tresd/regrasConstrucao";
import type { AtivoPlanta } from "../../tresd/regrasPlanta";
import { coisasPorPiso, comecar, desfazer, duplicarEscolhido, fazer, mapaDoEdificio, mudou, porAtivo, pousar, refazer, rodarEscolhido, sitioDeEntrada, tirarEscolhido, type Obra } from "./obra";

const ativo = (id: string, tipo: string, piso: string | null, x: Partial<AtivoPlanta> = {}) => ({ id, codigo: id, nome: id, tipo, categoria: null, subcategoria: null, piso, espaco_id: null, pos_x: null, pos_y: null, pos_z: null, area_m2: null, estado: "ok", ...x }) as AtivoPlanta;
const c: Construcao = { v: 1, pisos: [{ nivel: 0, salas: [{ id: "s", nome: "Sala", x: 0, z: 0, larg: 8, prof: 6, chao: "mosaico", ativoId: null }], paredes: [], aberturas: [], objetos: [{ id: "o", modelo: "estante", x: 4, z: 3, rot: 0 }], ligacoes: [] }] };
const obra: Obra = { c, mov: {} };

describe("o técnico sem equipamento", () => {
  const sala = (id: string, x: number, larg: number) => ({ id, nome: id, x, z: 0, larg, prof: 4, chao: "mosaico", ativoId: null });
  const com = (nivel: number, salas: ReturnType<typeof sala>[], portaX?: number) => ({ nivel, salas, paredes: [], objetos: [], ligacoes: [], aberturas: portaX == null ? [] : [{ id: "p", tipo: "porta", x: portaX, z: 4 }] });
  const cons = (...pisos: unknown[]) => ({ v: 1, pisos }) as unknown as Construcao;
  it("fica na sala da porta, no piso térreo", () => {
    expect(sitioDeEntrada(cons(com(-1, [sala("g", 0, 20)]), com(0, [sala("grande", 0, 10), sala("hall", 10, 4)], 12), com(1, [sala("s", 0, 9)])))).toEqual({ nivel: 0, x: 12, z: 2 });
  });
  it("sem porta fica na maior, e dois não ficam no mesmo sítio", () => {
    const c0 = cons(com(0, [sala("a", 0, 3), sala("b", 3, 8)]));
    expect(sitioDeEntrada(c0)!.x).toBe(7);
    expect(new Set([0, 1, 2].map((n) => sitioDeEntrada(c0, n)!.x)).size).toBe(3);
  });
  it("sem salas não há onde o pôr", () => { expect(sitioDeEntrada(cons(com(0, [])))).toBeNull(); });
});

describe("a obra", () => {
  it("desfaz e refaz, e sabe se há coisas por guardar", () => {
    let h = comecar(obra); expect(mudou(h)).toBe(false);
    h = fazer(h, tirarEscolhido(obra, 0, { tipo: "objeto", id: "o" })); expect(h.agora.c.pisos[0]!.objetos).toHaveLength(0); expect(mudou(h)).toBe(true);
    h = desfazer(h); expect(mudou(h)).toBe(false); h = refazer(h); expect(h.agora.c.pisos[0]!.objetos).toHaveLength(0);
    expect(fazer(h, h.agora)).toBe(h);
  });
  it("mostra os equipamentos no sítio, e um piso que ninguém construiu aparece na mesma", () => {
    const m = mapaDoEdificio({ ...obra, mov: { q: { x: 2, z: 2 } } }, [ativo("q", "equipamento", "RC", { categoria: "AVAC" }), ativo("e", "espaco", "Piso 1", { area_m2: 20 }), ativo("u", "equipamento", "Piso 1", { categoria: "Elétrica" })]);
    expect(m.equip.get("q")).toMatchObject({ nivel: 0, x: 2, z: 2 });
    expect(m.construcao.pisos.map((p) => p.nivel)).toEqual([0, 1]);
    expect(m.construcao.pisos[1]!.salas).toHaveLength(1);
    expect(coisasPorPiso(m).get(1)!.map((x) => x.id)).toEqual(["u"]);
    expect(m.equip.has("e")).toBe(false);
  });
  it("uma coisa não choca consigo própria ao mudar de sítio, mas choca com as outras", () => {
    const m = mapaDoEdificio(obra, []);
    expect(pousar(m, 0, { tipo: "objeto", modelo: "estante" }, 4, 3, 0, { tipo: "objeto", id: "o" }).desviou).toBe(false);
    expect(pousar(m, 0, { tipo: "objeto", modelo: "estante" }, 4, 3, 0).desviou).toBe(true);
  });
  it("roda, duplica ao lado e move um equipamento com a rotação", () => {
    const m = mapaDoEdificio(obra, []), r = rodarEscolhido(obra, m, 0, { tipo: "objeto", id: "o" });
    expect("obra" in r && r.obra.c.pisos[0]!.objetos[0]!.rot).toBe(90);
    const d = duplicarEscolhido(obra, m, 0, "o"); expect("obra" in d && d.obra.c.pisos[0]!.objetos).toHaveLength(2);
    expect(porAtivo(obra, "q", 1.234, 2, 90)).toMatchObject({ mov: { q: { x: 1.23, z: 2 } }, c: { rotacoes: { q: 90 } } });
  });
});
