import { describe, expect, it } from "vitest";
import { cabeNoPiso, modeloPorId, segmentosDoPiso, projetar, type PisoC } from "../tresd/regrasConstrucao";
import { USOS } from "../tresd/regrasAMedida";
import { CHAOS, PADROES } from "../tresd/regrasConstrucao";
import { ESTILOS_JANELA, ESTILOS_PORTA } from "../tresd/regrasVariantes";
import { ativosDoDesenho, comRotacoes, lerResposta, montarEdificio, type EdificioLido, type PisoLido, type SalaLida } from "./regrasGerado";
import { alinhar, rotDoLado } from "./regrasPousar";
import fonte from "../../../../supabase/functions/bmg-edificio-3d/index.ts?raw";

const sala = (chave: string, tipo: string, x: number, z: number, larg: number, prof: number, mais: Partial<SalaLida> = {}): SalaLida => ({ chave, nome: chave, tipo, x, z, larg, prof, certeza: "alta", vista: true, ...mais });
const piso = (salas: SalaLida[], mais: Partial<PisoLido> = {}): PisoLido => ({ nivel: 0, salas, portas: [], janelas: [], equipamentos: [], moveis: [], ...mais });
const lido = (p: PisoLido, medidas: EdificioLido["medidas"] = "estimadas"): EdificioLido => ({ resumo: "", medidas, pisos: [p], duvidas: [] });
const vaos = (p: PisoC, tipo: string) => p.aberturas.filter((a) => a.tipo === tipo);

describe("alinhar", () => {
  it("junta as linhas que são a mesma parede e arredonda a 25 cm", () => {
    const f = alinhar([0, 4.1, 4.3, 4.2, 8], 0.3, 0.25);
    expect([f(4.1), f(4.2), f(4.3)]).toEqual([4.25, 4.25, 4.25]);
    expect(f(8)).toBe(8);
  });
  it("não encadeia: duas paredes a meio metro continuam a ser duas", () => {
    const f = alinhar([4, 4.25, 4.5], 0.3, 0.25);
    expect(f(4)).not.toBe(f(4.5));
  });
});

describe("cada coisa onde se viu", () => {
  it("com medidas da planta, as paredes ficam ao centímetro certo", () => {
    const s = montarEdificio(lido(piso([sala("a", "escritorio", 0, 0, 5.2, 4.15), sala("b", "corredor", 0, 4.15, 5.2, 1.4)]), "da_planta"))!.construcao.pisos[0]!.salas;
    expect([s[0]!.larg, s[0]!.prof, s[1]!.z]).toEqual([5.2, 4.15, 4.15]);
  });
  it("a porta fica no sítio dito, ao longo da parede, e duas portas entre as mesmas salas são duas", () => {
    const salas = [sala("a", "escritorio", 0, 0, 10, 4), sala("b", "corredor", 0, 4, 10, 2)];
    const p = montarEdificio(lido(piso(salas, { portas: [{ de: "a", para: "b", x: 1, z: 4, estilo: "vidro" }, { de: "b", para: "a", x: 8.5, z: 4.1 }, { de: "b", para: "rua", x: 10, z: 5 }] })))!.construcao.pisos[0]!;
    expect(vaos(p, "porta").map((v) => [v.x, v.z])).toEqual([[1, 4], [8.5, 4], [10, 5]]);
    expect(vaos(p, "porta")[0]!.estilo).toBe("vidro");
  });
  it("a porta dita ao canto não salta para a sala do lado", () => {
    const p = montarEdificio(lido(piso([sala("a", "escritorio", 0, 0, 4, 4), sala("b", "escritorio", 4, 0, 4, 4), sala("c", "corredor", 0, 4, 8, 2)], { portas: [{ de: "b", para: "c", x: 4.1, z: 4 }] })))!.construcao.pisos[0]!;
    const v = vaos(p, "porta").find((x) => x.z === 4 && x.x > 4)!;
    expect(v.x - 0.45).toBeGreaterThanOrEqual(4);
  });
  it("as janelas ficam onde se viram, uma por linha, e só em paredes de fora", () => {
    const p = montarEdificio(lido(piso([sala("a", "escritorio", 0, 0, 8, 4), sala("b", "escritorio", 8, 0, 4, 4)], { janelas: [{ sala: "a", lado: "cima", quantas: 1, x: 1.5, z: 0 }, { sala: "a", lado: "cima", quantas: 1, x: 6, z: 0.2, estilo: "preta" }, { sala: "a", lado: "direita", quantas: 1, x: 8, z: 2 }] })))!.construcao.pisos[0]!;
    expect(vaos(p, "janela").map((v) => [v.x, v.z, v.estilo])).toEqual([[1.5, 0, undefined], [6, 0, "preta"]]);
  });
  it("o equipamento encosta à parede onde se viu, de costas para ela", () => {
    const r = montarEdificio(lido(piso([sala("a", "tecnica", 0, 0, 6, 4)], { equipamentos: [{ sala: "a", nome: "Extintor", marca: "", certeza: "alta", modelo: "extintor", x: 5.8, z: 3, virado: "esquerda" }] })))!;
    const e = r.equipamentos[0]!;
    expect(e.rot).toBe(90);
    expect(e.x).toBeGreaterThan(5.6);
    expect(e.z).toBeCloseTo(3, 1);
    expect(e.modelo).toBe("extintor");
  });
  it("dois equipamentos no mesmo sítio ficam lado a lado", () => {
    const eq = { sala: "a", nome: "Extintor", marca: "", certeza: "alta" as const, modelo: "extintor", x: 3, z: 0.2, virado: "baixo" };
    const [a, b] = montarEdificio(lido(piso([sala("a", "tecnica", 0, 0, 6, 4)], { equipamentos: [eq, { ...eq, nome: "Botão de alarme", modelo: "botao_alarme" }] })))!.equipamentos;
    expect(Math.hypot(a!.x - b!.x, a!.z - b!.z)).toBeGreaterThan(0.2);
  });
  it("numa sala vista ficam os móveis vistos e mais nenhum, com as cadeiras à mesa", () => {
    const r = montarEdificio(lido(piso([sala("a", "reunioes", 0, 0, 5, 4, { chao: "alcatifa", parede: "azul" })], { moveis: [
      { sala: "a", modelo: "cadeira", x: 2.5, z: 1.3, virado: "baixo" }, { sala: "a", modelo: "mesa_reuniao", x: 2.5, z: 2, virado: "baixo" }, { sala: "a", modelo: "nave_espacial", x: 1, z: 1, virado: "baixo" }, { sala: "zz", modelo: "sofa", x: 1, z: 1, virado: "baixo" },
    ] })))!, p = r.construcao.pisos[0]!;
    expect(r.confirmar.join(" ")).toContain("viram-se 2 móveis que a maquete não sabe desenhar");
    expect(p.objetos.map((o) => o.modelo).sort()).toEqual(["cadeira", "mesa_reuniao"]);
    expect(p.salas[0]).toMatchObject({ chao: "alcatifa", tinta: "azul" });
    const mesa = p.objetos.find((o) => o.modelo === "mesa_reuniao")!, cad = p.objetos.find((o) => o.modelo === "cadeira")!;
    expect([mesa.x, mesa.z]).toEqual([2.5, 2]);
    expect(Math.hypot(cad.x - mesa.x, cad.z - mesa.z)).toBeLessThan(1);
  });
  it("uma sala que não se viu leva a mobília do tipo dela, com o que a planta mostra no sítio", () => {
    const p = montarEdificio(lido(piso([sala("a", "copa", 0, 0, 4, 4, { vista: false })], { moveis: [{ sala: "a", modelo: "frigorifico", x: 3.6, z: 2, virado: "esquerda" }] })))!.construcao.pisos[0]!, f = p.objetos.filter((o) => o.modelo === "frigorifico");
    expect(p.objetos.length).toBeGreaterThan(3);
    expect(f).toHaveLength(1);
    expect(f[0]!.x).toBeGreaterThan(3);
  });
  it("nada fica atravessado numa parede nem em cima de outra coisa, mesmo com a sala cheia de mais", () => {
    const moveis = Array.from({ length: 40 }, (_, i) => ({ sala: "a", modelo: ["secretaria", "estante", "sofa", "planta"][i % 4]!, x: (i * 1.7) % 4, z: (i * 0.9) % 3, virado: "cima" }));
    const r = montarEdificio(lido(piso([sala("a", "escritorio", 0, 0, 4, 3)], { moveis })))!, p = r.construcao.pisos[0]!;
    expect(p.objetos.length).toBeGreaterThan(3);
    expect(p.objetos.every((o) => cabeNoPiso(p, o.modelo, o.x, o.z, o.rot, { ignorar: o.id }))).toBe(true);
    expect(r.confirmar.join(" ")).toContain("não couberam");
  });
  it("nenhum móvel tapa uma porta", () => {
    const p = montarEdificio(lido(piso([sala("a", "escritorio", 0, 0, 5, 4)], { portas: [{ de: "a", para: "rua", x: 2.5, z: 4 }], moveis: [{ sala: "a", modelo: "estante", x: 2.5, z: 3.8, virado: "cima" }] })))!.construcao.pisos[0]!, v = vaos(p, "porta")[0]!, o = p.objetos[0]!;
    expect(Math.hypot(o.x - v.x, o.z - v.z)).toBeGreaterThan(0.7);
    expect(segmentosDoPiso(p).some((s) => projetar(s, o.x, o.z).dist < 0.5)).toBe(true);
  });
  it("para onde fica virado", () => expect(["baixo", "esquerda", "cima", "direita", undefined].map(rotDoLado)).toEqual([0, 90, 180, 270, 0]));
});

describe("guardar os equipamentos virados para onde se viram", () => {
  it("só ficam as rotações dos que se juntam, pelo id deles", () => {
    const eq = (x: number, virado: string) => ({ sala: "a", nome: "Extintor", marca: "", certeza: "alta" as const, modelo: "extintor", x, z: 3, virado });
    const r = montarEdificio(lido(piso([sala("a", "tecnica", 0, 0, 6, 4)], { equipamentos: [eq(5.8, "esquerda"), eq(0.2, "direita")] })))!;
    const c = comRotacoes(r.construcao, r.equipamentos.slice(0, 1), () => "id-1");
    expect(c.rotacoes).toEqual({ "id-1": 90 });
    expect(comRotacoes(r.construcao, [], () => "x")).toBe(r.construcao);
    expect(ativosDoDesenho(r.equipamentos)[0]).toMatchObject({ id: r.equipamentos[0]!.chave, tipo: "equipamento", pos_x: r.equipamentos[0]!.x });
  });
});

describe("a função e a app falam a mesma língua", () => {
  const linhas = (/const MODELOS = `([\s\S]*?)`;/.exec(fonte)?.[1] ?? "").split(/,\s|\n/).map((t) => /^(\w+) ([\d.]+)x([\d.]+)x([\d.]+)(?:@([\d.]+))?$/.exec(t.trim()));
  it("todos os modelos que se mostram ao Claude existem no catálogo, com as medidas certas", () => {
    expect(linhas.length).toBeGreaterThan(150);
    const maus = linhas.filter((l) => {
      const m = l && modeloPorId(l[1]!), e = m?.elev ?? 0;
      return !m || Math.abs(m.larg - +l![2]!) > 0.011 || Math.abs(m.prof - +l![3]!) > 0.011 || Math.abs(m.alt - e - +l![4]!) > 0.011 || Math.abs(e - +(l![5] ?? 0)) > 0.021;
    });
    expect(maus.map((l) => l?.[0])).toEqual([]);
  });
  const lista = (nome: string) => [...(new RegExp(`const ${nome} = \\[([^\\]]*)\\]`).exec(fonte)?.[1] ?? "").matchAll(/"(\w+)"/g)].map((x) => x[1]!);
  it("os chãos, os acabamentos, os estilos e os usos são os da app", () => {
    expect(lista("CHAOS").sort()).toEqual(CHAOS.map((c) => c.id).filter((c) => c !== "relva").sort());
    expect(lista("PADROES").sort()).toEqual(PADROES.map((c) => c.id).sort());
    expect(lista("PORTAS").sort()).toEqual(ESTILOS_PORTA.map((c) => c.id).sort());
    expect(lista("JANELAS").sort()).toEqual(ESTILOS_JANELA.map((c) => c.id).sort());
    expect(lista("USOS")).toEqual([...USOS]);
  });
  it("lê a resposta nova: janelas sem número e móveis estragados", () => {
    const r = lerResposta({ pisos: [{ nivel: 0, salas: [sala("a", "copa", 0, 0, 3, 3)], portas: [], janelas: [{ sala: "a", lado: "cima", x: 1, z: 0 }], equipamentos: [], moveis: [{ sala: "a", modelo: "sofa", x: "1", z: 0 }, { sala: "a", modelo: "sofa", x: 1, z: 1, virado: "cima" }] }] })!;
    expect(r.pisos[0]!.janelas[0]!.quantas).toBe(1);
    expect(r.pisos[0]!.moveis).toHaveLength(1);
  });
});
