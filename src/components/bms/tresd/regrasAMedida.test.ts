import { describe, expect, it } from "vitest";
import { modeloPorId } from "./catalogo";
import { categoriaRegistavel } from "./modeloDoAtivo";
import { comMedidas, idAMedida, lerAMedida, lerModelos, modeloAMedida, usarAMedida } from "./regrasAMedida";
import { eAssento, encaixarAbertura, lerConstrucao, medidasDoVao, novaAbertura, eChao, eAcabamento, corDoChao, corDoAcabamento, type PisoC } from "./regrasConstrucao";

const caixa = (x: number, z: number, y: number, l: number, a: number, p: number, cor = "#5a3b28") => ({ f: "caixa", x, z, y, l, a, p, cor });
const piso = (extra: Partial<PisoC> = {}): PisoC => ({ nivel: 0, salas: [{ id: "s", nome: "Sala", x: 0, z: 0, larg: 8, prof: 5, chao: "mosaico", ativoId: null }], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });

describe("peças à medida", () => {
  it("centra as peças, corta o que passa dos limites e deita fora o que não se percebe", () => {
    const a = lerAMedida({ nome: "  Balcão  grande ", uso: "encostado", pecas: [caixa(5, 2, 0, 3, 1.1, 0.6), { f: "estrela", x: 0 }, caixa(5, 2, 1.1, 3, 9, 0.6)] })!;
    expect(a.nome).toBe("Balcão grande");
    expect(a.pecas).toHaveLength(2);
    expect(a.pecas![0]).toMatchObject({ x: 0, z: 0 });
    expect(a.pecas![1]!.a).toBeLessThanOrEqual(2.79);
    expect(lerAMedida({ nome: "x", uso: "solto", pecas: [] })).toBeNull();
    expect(lerAMedida({ nome: "x", uso: "solto", base: "nao_existe" })).toBeNull();
  });
  it("a mesma peça tem sempre o mesmo id, e o que muda dá outro", () => {
    const a = { nome: "Mesa", uso: "mesa", pecas: [caixa(0, 0, 0, 1, 0.7, 1)] }, u = usarAMedida(a)!;
    expect(usarAMedida(structuredClone(a))!.id).toBe(u.id);
    expect(usarAMedida({ ...a, pecas: [caixa(0, 0, 0, 1, 0.7, 1, "#ffffff")] })!.id).not.toBe(u.id);
    expect(modeloPorId(u.id)?.nome).toBe("Mesa");
  });
  it("um modelo do catálogo esticado fica com as medidas pedidas e continua a ser o que era", () => {
    const u = usarAMedida({ nome: "Cadeira vermelha", uso: "assento", base: "cadeira_bistro", larg: 0.5, alt: 1, cor: "#b3202a" })!, m = modeloPorId(u.id)!;
    expect(m).toMatchObject({ larg: 0.5, alt: 1 });
    expect(eAssento(u.id)).toBe(true);
  });
  it("o que está pendurado ou em cima de outra coisa não ocupa o chão", () => {
    const luz = modeloAMedida(lerAMedida({ nome: "Candeeiro", uso: "teto", pecas: [caixa(0, 0, 2, 0.4, 0.3, 0.4)] })!)!;
    expect(luz.tapete).toBe(true); expect(luz.elev).toBe(2);
    expect(modeloAMedida(lerAMedida({ nome: "Balcão", uso: "encostado", pecas: [caixa(0, 0, 0, 2, 1, 0.6)] })!)).toMatchObject({ encosto: "parede" });
    expect(modeloAMedida(lerAMedida({ nome: "Balcão", uso: "encostado", pecas: [caixa(0, 0, 0, 2, 1, 0.6)] })!)!.tapete).toBeUndefined();
  });
  it("mudar o tamanho estica as peças todas por igual", () => {
    const u = usarAMedida({ nome: "Balcão", uso: "encostado", pecas: [caixa(0, 0, 0, 2, 1, 0.6), caixa(0, 0, 1, 2.1, 0.05, 0.7)] })!, b = comMedidas(u.id, u.a, { larg: 4.2, prof: 0.7, alt: 1.05 })!;
    const m = modeloAMedida(b)!;
    expect(m.larg).toBeCloseTo(4.2, 2); expect(m.alt).toBeCloseTo(1.05, 2);
  });
  it("vai e volta da base com o edifício; as que ninguém usa saem", () => {
    const u = usarAMedida({ nome: "Mesa", uso: "mesa", pecas: [caixa(0, 0, 0, 1, 0.7, 1)] })!, solta = usarAMedida({ nome: "Outra", uso: "mesa", pecas: [caixa(0, 0, 0, 1, 0.8, 1)] })!;
    const c = lerConstrucao(JSON.parse(JSON.stringify({ v: 1, pisos: [piso({ objetos: [{ id: "o", modelo: u.id, x: 2, z: 2, rot: 0 }] })], modelos: { [u.id]: u.a, [solta.id]: solta.a } })))!;
    expect(c.pisos[0]!.objetos[0]!.modelo).toBe(u.id);
    expect(Object.keys(c.modelos ?? {})).toEqual([u.id]);
    expect(idAMedida(c.modelos![u.id]!)).toBe(u.id);
    expect(lerModelos({ "__proto__x": u.a, mm_abc: 3 }).modelos).toEqual({});
  });
});

describe("cores livres e vãos com medida", () => {
  it("um chão e uma parede aceitam qualquer cor, com ou sem padrão", () => {
    expect(eChao("xadrez#112233")).toBe(true); expect(eChao("xadrez#12")).toBe(false); expect(corDoChao("xadrez#112233")).toBe("#112233");
    expect(eAcabamento("#7a1f2b")).toBe(true); expect(eAcabamento("metro#7a1f2b")).toBe(true); expect(eAcabamento("nada#7a1f2b")).toBe(false); expect(corDoAcabamento("metro#7a1f2b")).toBe("#7a1f2b");
  });
  it("uma montra larga cabe na parede e guarda as medidas; sem medidas fica como sempre", () => {
    const p = piso(), a = novaAbertura(p, "janela", 4, 5, undefined, { larg: 3, base: 0, topo: 2.4 })!;
    expect(medidasDoVao(a)).toMatchObject({ larg: 3, base: 0, topo: 2.4 });
    expect(medidasDoVao({ tipo: "porta" } as never).larg).toBeCloseTo(0.9, 1);
    const com = { ...p, aberturas: [a] };
    expect(encaixarAbertura(com, "porta", 4.9, 5)).toBeNull();
    expect(encaixarAbertura(com, "porta", 6.5, 5)).not.toBeNull();
    expect(lerConstrucao({ v: 1, pisos: [com] })!.pisos[0]!.aberturas[0]).toMatchObject({ larg: 3, base: 0 });
  });
  it("ler outra vez não muda a peça nem o id, seja qual for a medida", () => {
    let n = 7; const r = () => { n = (n * 16807) % 2147483647; return Math.round((n / 2147483647) * 200) / 100; };
    for (let k = 0; k < 400; k++) {
      const a = lerAMedida({ nome: "x", uso: "solto", pecas: Array.from({ length: 3 }, () => ({ f: "caixa", x: r() - 1, z: r() - 1, y: 0, l: r() + 0.013, a: 1, p: r() + 0.017, ry: k % 3 ? 0 : 33, cor: "#112233" })) })!;
      expect(idAMedida(lerAMedida(JSON.parse(JSON.stringify(a)))!)).toBe(idAMedida(a));
    }
  });
  it("uma máquina com outro tamanho continua a ser um equipamento; as cores a mais voltam à de origem", () => {
    const u = usarAMedida({ nome: "Máquina", uso: "em_cima", base: "maquina_cafe", larg: 1 })!;
    expect(categoriaRegistavel(u.id)).toBe("Eletrodomésticos");
    const c = lerConstrucao({ v: 1, pisos: [{ nivel: 0, objetos: Array.from({ length: 100 }, (_, i) => ({ id: `o${i}`, modelo: "mesa_bistro", x: i, z: 0, rot: 0, cor: `#0000${(16 + i).toString(16)}` })) }] })!;
    expect(c.pisos[0]!.objetos).toHaveLength(100); expect(c.pisos[0]!.objetos.filter((o) => o.cor)).toHaveLength(80);
  });
});
