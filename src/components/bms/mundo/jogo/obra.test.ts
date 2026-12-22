import { describe, expect, it } from "vitest";
import type { Construcao } from "../../tresd/regrasConstrucao";
import type { AtivoPlanta } from "../../tresd/regrasPlanta";
import { coisasPorPiso, comecar, desfazer, duplicarEscolhido, fazer, mapaDoEdificio, mudou, porAtivo, pousar, refazer, rodarEscolhido, tirarEscolhido, type Obra } from "./obra";

const ativo = (id: string, tipo: string, piso: string | null, x: Partial<AtivoPlanta> = {}) => ({ id, codigo: id, nome: id, tipo, categoria: null, subcategoria: null, piso, espaco_id: null, pos_x: null, pos_y: null, pos_z: null, area_m2: null, estado: "ok", ...x }) as AtivoPlanta;
const c: Construcao = { v: 1, pisos: [{ nivel: 0, salas: [{ id: "s", nome: "Sala", x: 0, z: 0, larg: 8, prof: 6, chao: "mosaico", ativoId: null }], paredes: [], aberturas: [], objetos: [{ id: "o", modelo: "estante", x: 4, z: 3, rot: 0 }], ligacoes: [] }] };
const obra: Obra = { c, mov: {} };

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
