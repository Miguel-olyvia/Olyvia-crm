import { describe, expect, it } from "vitest";
import { lerConstrucao, type Construcao, type Rot } from "../tresd/regrasConstrucao";
import { usarAMedida } from "../tresd/regrasAMedida";
import { eDivisoria, faixaCheia, paredesTapadas, temDuasFaces } from "../tresd/regrasDivisorias";
import { redeDoPiso, semTapadas } from "../mundo/motor/muros";
import { montarEdificio, type EdificioLido, type SalaLida } from "./regrasGerado";
import { arrumarFeito, juntarSalasRepetidas, nomesParecidos } from "./regrasRepetidos";

const cx = (l: number, a: number, p: number, y: number, x = 0, z = 0) => ({ f: "caixa", x, z, y, l, a, p, cor: "#d9d7cc" });
const novo = (v: object) => usarAMedida(v)!;
// só com a frente, como quem a viu do corredor; e com o caixilho dos dois lados e vidro só ao meio, como quem a viu de dentro
const FRENTE = novo({ nome: "Divisória creme", uso: "parede", pecas: [cx(2.6, 0.95, 0.04, 0, 0, -0.012), cx(2.6, 0.96, 0.04, 0.95, 0, -0.012), cx(2.6, 0.6, 0.04, 1.95, 0, -0.012), cx(2.6, 0.05, 0.05, 0.93, 0, 0.008)] });
const VIDRO = novo({ nome: "Divisória envidraçada", uso: "parede", pecas: [cx(2.6, 0.93, 0.02, 1.03, 0, -0.01), cx(2.66, 0.05, 0.05, 0.98), cx(2.66, 0.05, 0.05, 1.95), cx(0.05, 2.7, 0.05, 0, 1.3)] });
const SECRETARIA = novo({ nome: "Secretária branca", uso: "mesa", pecas: [cx(1.3, 0.03, 0.7, 0.72)] }), CADEIRA = novo({ nome: "Cadeira branca", uso: "assento", pecas: [cx(0.6, 1, 0.6, 0)] }), CAIXOTE = novo({ nome: "Caixote preto", uso: "solto", pecas: [cx(0.3, 0.4, 0.3, 0)] });
const modelos = Object.fromEntries([FRENTE, VIDRO, SECRETARIA, CADEIRA, CAIXOTE].map((m) => [m.id, m.a]));
const S = [{ id: "s1", nome: "A", x: 0, z: 0, larg: 5, prof: 5 }, { id: "s2", nome: "B", x: 0, z: 5, larg: 5, prof: 4 }];
const feito = (objetos: [string, string, number, number, Rot][], aberturas: object[] = []): Construcao => lerConstrucao({ v: 1, modelos, pisos: [{ nivel: 0, salas: S.map((s) => ({ ...s, chao: "mosaico", ativoId: null })), paredes: [], aberturas, objetos: objetos.map(([id, modelo, x, z, rot]) => ({ id, modelo, x, z, rot })) }] })!;
const onde = (c: Construcao) => Object.fromEntries(c.pisos[0]!.objetos.map((o) => [o.id, [o.x, o.z, o.rot]]));

describe("as divisórias", () => {
  it("reconhecem-se pelo nome e pela forma, e sabem-se as faces e a parte cheia", () => {
    expect([FRENTE, VIDRO, SECRETARIA].map((m) => eDivisoria(m.id))).toEqual([true, true, false]);
    expect([temDuasFaces(FRENTE.id), temDuasFaces(VIDRO.id)]).toEqual([false, true]);
    expect(faixaCheia(FRENTE.id)[0]).toBe(0); expect(faixaCheia(VIDRO.id)[0]).toBeCloseTo(0.98); expect(faixaCheia(VIDRO.id)[1]).toBeCloseTo(2);
    // um armário encostado, por mais que se chame parede, não é uma
    expect(eDivisoria(novo({ nome: "Parede de cacifos", uso: "encostado", pecas: [cx(2, 2, 0.5, 0)] }).id)).toBe(false);
  });
  it("vista dos dois lados fica uma, em cima da parede, a que tem as duas faces", () => {
    const r = arrumarFeito(feito([["f", FRENTE.id, 1.4, 4.92, 180], ["v", VIDRO.id, 1.38, 5.08, 0]]));
    expect(onde(r.construcao)).toEqual({ v: [1.38, 5, 0] }); expect([r.repetidos, r.mexidos]).toEqual([1, 1]);
  });
  it("a que foi parar ao meio da sala sai se for igual a outra; sozinha, fica", () => {
    expect(onde(arrumarFeito(feito([["v", VIDRO.id, 1.4, 5, 0], ["m", FRENTE.id, 2, 2, 90]])).construcao)).toEqual({ v: [1.4, 5, 0] });
    expect(arrumarFeito(feito([["m", FRENTE.id, 2, 2, 90]])).repetidos).toBe(0);
  });
  it("duas seguidas na mesma parede ficam as duas", () => {
    expect(arrumarFeito(feito([["a", VIDRO.id, 1.35, 5, 0], ["b", VIDRO.id, 3.6, 5, 0]])).repetidos).toBe(0);
  });
  it("desvia-se um pouco para não tapar uma porta", () => {
    const r = onde(arrumarFeito(feito([["v", VIDRO.id, 1.6, 5.05, 0]], [{ id: "p", tipo: "porta", x: 3.2, z: 5, larg: 0.8 }])).construcao);
    expect(r.v![0] as number + 1.33).toBeLessThanOrEqual(2.86); expect(r.v![1]).toBe(5);
  });
  it("a parede lisa sai só atrás do vidro", () => {
    const p = feito([["v", VIDRO.id, 1.4, 5, 0]]).pisos[0]!, ms = semTapadas(redeDoPiso(p).muros, p), em = (y: number) => ms.some((m) => m.eixo === "x" && m.c === 5 && m.de < 1.4 && m.ate > 1.4 && m.y0 <= y && m.y1 >= y);
    expect([em(0.5), em(1.5), em(2.4)]).toEqual([true, false, true]);
    expect(ms.some((m) => m.c === 5 && m.de < 4 && m.ate > 4 && m.y0 === 0 && m.y1 > 2.5)).toBe(true);
    expect(paredesTapadas(feito([["v", VIDRO.id, 1.4, 4.8, 0]]).pisos[0]!)).toEqual([]);
  });
});

describe("as coisas", () => {
  it("nomes parecidos são a mesma coisa; de outra cor ou outra frase, não", () => {
    expect(nomesParecidos("Secretária branca", "Secretária branca regulável")).toBe(true);
    expect(nomesParecidos("Caixote do lixo preto", "Caixote do lixo branco de pedal")).toBe(false);
    expect(nomesParecidos("Cartaz «Never quit»", "Cartaz «Believe»")).toBe(false);
  });
  it("dois iguais no mesmo sítio: fica um; lado a lado ficam os dois", () => {
    expect(Object.keys(onde(arrumarFeito(feito([["a", CAIXOTE.id, 1, 1, 0], ["b", CAIXOTE.id, 1.1, 1, 90]])).construcao))).toHaveLength(1);
    expect(arrumarFeito(feito([["a", CAIXOTE.id, 1, 1, 0], ["b", CAIXOTE.id, 1.35, 1, 0]])).repetidos).toBe(0);
  });
  it("iguais dos dois lados de uma porta são um só; sem porta são dois", () => {
    const l: [string, string, number, number, Rot][] = [["a", CAIXOTE.id, 2, 4.75, 0], ["b", CAIXOTE.id, 2.1, 5.25, 0]];
    expect(arrumarFeito(feito(l, [{ id: "p", tipo: "porta", x: 2.4, z: 5 }])).repetidos).toBe(1);
    expect(arrumarFeito(feito(l)).repetidos).toBe(0);
  });
  it("a secretária que rodou para caber volta a ficar como as irmãs", () => {
    const l: [string, string, number, number, Rot][] = [["a", SECRETARIA.id, 2, 1, 0], ["b", SECRETARIA.id, 2, 2.35, 270], ["c", CADEIRA.id, 2.6, 1, 270]];
    const r = arrumarFeito(feito(l)); expect(onde(r.construcao).a).toEqual([2, 1, 270]); expect(r.mexidos).toBe(1);
  });
  it("arrumar duas vezes é o mesmo que arrumar uma, e o que está bem não se mexe", () => {
    const c = feito([["f", FRENTE.id, 1.4, 4.92, 180], ["v", VIDRO.id, 1.38, 5.08, 0], ["a", CAIXOTE.id, 1, 1, 0], ["b", CAIXOTE.id, 1.1, 1, 90]]), r = arrumarFeito(arrumarFeito(c).construcao);
    expect([r.repetidos, r.mexidos]).toEqual([0, 0]);
  });
});

describe("ao gerar", () => {
  const sala = (chave: string, tipo: string, x: number, z: number, larg: number, prof: number, imagens: number[]): SalaLida => ({ chave, nome: chave, tipo, x, z, larg, prof, certeza: "alta", vista: true, imagens }) as SalaLida;
  const lido = (salas: SalaLida[], mais: object = {}): EdificioLido => ({ resumo: "", medidas: "estimadas", duvidas: [], modelos, pisos: [{ nivel: 0, salas, portas: [], janelas: [], equipamentos: [], ...mais }] }) as EdificioLido;
  it("a mesma sala medida em duas passagens fica uma, com as imagens das duas e as portas dela", () => {
    const r = juntarSalasRepetidas(lido([sala("copa", "copa", 0, 0, 4, 3, [1, 2]), sala("copa2", "copa", 0.4, 0.2, 3.8, 3, [7]), sala("wc", "wc", 4, 0, 2, 3, [4])], { portas: [{ de: "copa2", para: "wc", x: 4, z: 1 }, { de: "copa", para: "copa2" }] })).pisos[0]!;
    expect(r.salas.map((s) => [s.chave, s.imagens])).toEqual([["copa", [1, 2, 7]], ["wc", [4]]]);
    expect(r.portas.map((p) => [p.de, p.para])).toEqual([["copa", "wc"]]);
  });
  it("salas de tipos diferentes, ou que mal se pisam, continuam duas", () => {
    expect(juntarSalasRepetidas(lido([sala("a", "copa", 0, 0, 4, 3, [1]), sala("b", "wc", 0, 0, 2, 2, [2])])).pisos[0]!.salas).toHaveLength(2);
    expect(juntarSalasRepetidas(lido([sala("a", "gab", 0, 0, 4, 3, [1]), sala("b", "gab", 3, 0, 4, 3, [2])])).pisos[0]!.salas).toHaveLength(2);
  });
  it("uma divisória vista das duas salas fica uma, na parede, sem rodar; e a secretária não roda para caber", () => {
    const m = (s: string, modelo: string, x: number, z: number, virado: string) => ({ sala: s, modelo, x, z, virado, exato: true });
    const r = montarEdificio(lido([sala("a", "escritorio", 0, 0, 5, 5, [1]), sala("b", "escritorio", 0, 5, 5, 4, [2])], { moveis: [m("a", FRENTE.id, 1.4, 4.95, "cima"), m("b", VIDRO.id, 1.4, 5.06, "baixo"), m("a", SECRETARIA.id, 2, 1, "direita"), m("a", CADEIRA.id, 2.6, 1, "esquerda")] }))!;
    const os = r.construcao.pisos[0]!.objetos, d = os.filter((o) => eDivisoria(o.modelo));
    expect(d).toHaveLength(1); expect(d[0]).toMatchObject({ modelo: VIDRO.id, z: 5 });
    expect([90, 270]).toContain(os.find((o) => o.modelo === SECRETARIA.id)!.rot);
    expect(r.confirmar.join(" ")).toContain("vista duas vezes");
  });
});
