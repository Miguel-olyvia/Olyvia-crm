import { describe, expect, it } from "vitest";
import { modeloPorId } from "../tresd/catalogo";
import { MAX_IMAGENS_DETALHE, MAX_TRABALHOS, juntarDetalhe, juntarPartes, lerDetalhe, paraDuasPartes, lerLugar, lerPecaEscrita, partir, planoDe, textoDasSalas, trabalhos } from "./regrasDetalhe";
import { montarEdificio, type EdificioLido, type SalaLida } from "./regrasGerado";

const sala = (chave: string, x: number, z: number, larg: number, prof: number, imagens: number[], extra: Partial<SalaLida> = {}): SalaLida => ({ chave, nome: chave, tipo: "loja", x, z, larg, prof, certeza: "alta", imagens, ...extra }) as SalaLida;
const edificio = (salas: SalaLida[]): EdificioLido => ({ resumo: "", medidas: "estimadas", duvidas: [], pisos: [{ nivel: 0, salas, portas: [{ de: salas[0]!.chave, para: "rua", x: 2, z: 6 }], janelas: [], equipamentos: [] }] });
const FORMA = { modelo: "", uso: "solto", larg: null, prof: null, alt: null, y: null, cor: "", pecas: [] };
const detalhe = (coisas: object[], extra: object = {}) => lerDetalhe({ salas: [], coisas, equipamentos: [], duvidas: [], ...extra })!;

describe("que salas se veem juntas", () => {
  it("uma sala grande vai sozinha e as pequenas juntam-se; quem não tem imagens fica de fora", () => {
    const t = trabalhos(edificio([sala("cafe", 0, 0, 10, 6, [1, 2, 3]), sala("wc", 10, 0, 2, 2, [4]), sala("copa", 10, 2, 3, 3, [5, 99]), sala("arrumos", 10, 5, 2, 1, [])]), 6);
    expect(t.map((g) => g.salas.map((s) => s.chave))).toEqual([["cafe"], ["copa", "wc"]]);
    expect(t.map((g) => g.imagens)).toEqual([[0, 1, 2], [3, 4]]);
  });
  it("nunca passa do número de pedidos nem de imagens, e nenhuma sala fica sem imagens suas", () => {
    const salas = Array.from({ length: 24 }, (_, i) => sala(`s${i}`, (i % 6) * 8, Math.floor(i / 6) * 7, 8, 7, [i + 1, i + 2, i + 3, i + 4])), t = trabalhos(edificio(salas), 40);
    expect(t.length).toBeLessThanOrEqual(MAX_TRABALHOS);
    expect(t.flatMap((g) => g.salas)).toHaveLength(24);
    for (const g of t) { expect(g.imagens.length).toBeLessThanOrEqual(MAX_IMAGENS_DETALHE); for (const s of g.salas) expect(s.imagens!.some((n) => g.imagens.includes(n - 1))).toBe(true); }
  });
  it("com um piso de cima pequeno, as salas do rés do chão continuam a juntar-se e nenhuma se perde", () => {
    const l = edificio(Array.from({ length: 9 }, (_, i) => sala(`s${i}`, (i % 3) * 9, Math.floor(i / 3) * 9, 9, 9, [i + 1, i + 11])));
    l.pisos.push({ ...l.pisos[0]!, nivel: 1, salas: [sala("cima", 0, 0, 9, 9, [30])], portas: [] });
    const t = trabalhos(l, 40);
    expect(t).toHaveLength(MAX_TRABALHOS); expect(t.flatMap((g) => g.salas)).toHaveLength(10);
  });
  it("um grupo com coisas a mais parte-se ao meio, cada metade com as imagens dela", () => {
    const s = [sala("a", 0, 0, 4, 4, [1, 2]), sala("b", 4, 0, 4, 4, [2, 3])];
    expect(partir({ nivel: 0, salas: s, imagens: [0, 1, 2] })!.map((g) => g.imagens)).toEqual([[0, 1], [1, 2]]);
    expect(partir({ nivel: 0, salas: [s[0]!], imagens: [0] })).toBeNull();
  });
  it("diz as salas em português e só manda as portas delas", () => {
    expect(textoDasSalas([{ nome: "Sala" }, { nome: "Balcão" }, { nome: "Copa" }])).toBe("«Sala», «Balcão» e «Copa»");
    const l = edificio([sala("a", 0, 0, 6, 6, [1]), sala("b", 6, 0, 9, 9, [2])]);
    expect(planoDe({ nivel: 0, salas: [l.pisos[0]!.salas[1]!], imagens: [1] }, l.pisos[0]!).portas).toEqual([]);
  });
});

describe("uma sala grande vista em duas partes", () => {
  const nove = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  it("só as grandes, sozinhas e com muitas imagens, e nunca mais de duas", () => {
    const t = trabalhos(edificio([sala("a", 0, 0, 9, 6, nove), sala("b", 9, 0, 8, 6, nove), sala("c", 0, 6, 8, 6, nove), sala("d", 9, 6, 10, 6, [1, 2]), sala("e", 19, 0, 3, 3, nove)]), 9);
    expect([...paraDuasPartes(t)].map((g) => g.salas[0]!.chave)).toEqual(["a", "b"]);
  });
  const mesa = { sala: "a", nome: "Mesa redonda", ...FORMA, modelo: "mesa_bistro", uso: "mesa" }, cadeira = (lugares: string[]) => ({ sala: "a", nome: "Cadeira azul", ...FORMA, modelo: "cadeira_bistro", uso: "assento", lugares });
  const balcao = { sala: "a", nome: "Balcão", ...FORMA, uso: "encostado", pecas: ["caixa 0 0 0 3 1.1 0.6 #5a3b28"], lugares: ["3 0.4 baixo"] };
  it("junta as duas; o que as duas puseram fica uma vez, e duas cadeiras juntas continuam duas", () => {
    const fixo = detalhe([balcao, cadeira(["2 2 baixo"])], { salas: [{ chave: "a", chao: "madeira", chao_cor: "", paredes: [] }] });
    const movel = detalhe([{ ...mesa, lugares: ["2 3 baixo"] }, cadeira(["2.1 2.1 baixo", "2.3 2.3 baixo"]), { ...balcao, nome: "Balcão de madeira", lugares: ["3.4 0.5 baixo"] }]);
    const d = juntarPartes({ fixo, movel })!;
    expect(d.coisas.map((c) => [c.nome, c.lugares.length])).toEqual([["Balcão", 1], ["Cadeira azul", 1], ["Mesa redonda", 1], ["Cadeira azul", 1]]);
    expect(d.salas[0]!.chao).toBe("madeira"); expect(d.falta).toBeUndefined();
    // uma planta pequena no balcão não apaga a grande que está no chão ao lado, e o código da sala não conta
    const planta = (sala: string, nome: string, modelo: string) => detalhe([{ sala, nome, ...FORMA, modelo, uso: "solto", lugares: ["3 1 baixo"] }]);
    expect(juntarPartes({ fixo: planta("a", "Planta", "planta_pequena"), movel: planta("a", "Planta grande", "palmeira") })!.coisas).toHaveLength(2);
    expect(juntarPartes({ fixo: planta("a", "Planta", "planta"), movel: planta("", "Planta verde", "planta") })!.coisas).toHaveLength(1);
  });
  it("se só veio uma parte, usa-se e diz-se o que falta", () => {
    const l = edificio([sala("a", 0, 0, 9, 6, nove)]), t = trabalhos(l, 9)[0]!, d = juntarPartes({ fixo: detalhe([balcao]) });
    const r = juntarDetalhe(l, [{ trabalho: t, detalhe: d, porque: "Demorou demais." }]);
    expect(r.avisos!.join()).toContain("faltam as mesas, as cadeiras"); expect(r.avisos!.join()).toContain("Demorou demais."); expect(r.pisos[0]!.salas[0]!.vista).toBe(true);
    expect(juntarPartes({})).toBeNull();
  });
});

describe("ler o que o Claude viu", () => {
  it("lê uma peça e um lugar escritos, e recusa os estragados", () => {
    expect(lerPecaEscrita("caixa 0 1.06 0.02 3.06 0.04 0.68 #e9e3d8 metal 0 45")).toMatchObject({ f: "caixa", y: 1.06, z: 0.02, l: 3.06, a: 0.04, p: 0.68, cor: "#e9e3d8", mat: "metal", ry: 45 });
    expect(lerPecaEscrita("caixa 0 1 2")).toBeNull(); expect(lerPecaEscrita("nuvem 0 0 0 1 1 1 #fff000")).toBeNull();
    expect(lerLugar("3.2 1.55 baixo")).toEqual({ x: 3.2, z: 1.55, virado: "baixo" }); expect(lerLugar("aqui")).toBeNull();
  });
  it("usa o modelo tal e qual, esticado, ou as peças; o que não se percebe conta-se", () => {
    const d = detalhe([
      { sala: "a", nome: "Mesa", ...FORMA, modelo: "mesa_bistro", uso: "mesa", lugares: ["2 2 baixo", "4 2 baixo"] },
      { sala: "a", nome: "Mesa alta", ...FORMA, modelo: "mesa_bistro", uso: "mesa", larg: 1.2, cor: "#112233", lugares: ["6 2 baixo"] },
      { sala: "a", nome: "Balcão", ...FORMA, uso: "encostado", pecas: ["caixa 0 0 0 3 1.1 0.6 #5a3b28"], lugares: ["3 0.4 baixo"] },
      { sala: "a", nome: "Mistério", ...FORMA, lugares: ["3 3 baixo"] },
    ]);
    expect(d.coisas.map((c) => c.lugares.length)).toEqual([2, 1, 1]);
    expect(d.coisas[0]!.modelo).toBe("mesa_bistro");
    expect(modeloPorId(d.coisas[1]!.modelo)!.larg).toBe(1.2);
    expect(Object.keys(d.modelos)).toHaveLength(2); expect(d.perdidas).toBe(1);
    expect(lerDetalhe({ pisos: [] })).toBeNull(); expect(lerDetalhe(null)).toBeNull();
  });
});

describe("juntar ao edifício", () => {
  const l = edificio([sala("a", 0, 0, 8, 6, [1]), sala("b", 8, 0, 4, 6, [2], { tipo: "copa" })]), [ta, tb] = l.pisos[0]!.salas.map((s, i) => ({ nivel: 0, salas: [s], imagens: [i] })) as [never, never];
  const balcao = { sala: "a", nome: "Balcão", ...FORMA, uso: "encostado", pecas: ["caixa 0 0 0 3 1.1 0.6 #5a3b28"], lugares: ["3 0.4 baixo"] };
  it("as coisas, o chão e as paredes ficam como se viram, e o que está em cima fica à altura certa", () => {
    const d = detalhe([balcao, { sala: "a", nome: "Caixa", ...FORMA, uso: "em_cima", pecas: ["caixa 0 1.1 0 0.3 0.3 0.3 #222222"], lugares: ["3.5 0.4 baixo"] }], { salas: [{ chave: "a", chao: "xadrez", chao_cor: "#224466", paredes: [{ lado: "cima", acabamento: "tijolo", cor: "#aa5533" }, { lado: "baixo", acabamento: "tinta", cor: "#0f5f4f" }] }] });
    const r = montarEdificio(juntarDetalhe(l, [{ trabalho: ta, detalhe: d }, { trabalho: tb, detalhe: detalhe([], { salas: [{ chave: "b" }] }) }]))!, p = r.construcao.pisos[0]!, a = p.salas.find((s) => s.nome === "a")!;
    expect(a.chao).toBe("xadrez#224466"); expect(a.dentro?.[0]).toBe("tijolo#aa5533"); expect(a.dentro?.[2]).toBe("#0f5f4f");
    expect(p.objetos).toHaveLength(2);
    const [b, c] = p.objetos; expect(b!.x).toBeCloseTo(3, 1); expect(c!.x).toBeCloseTo(3.5, 1); expect(modeloPorId(c!.modelo)!.elev).toBe(1.1);
    expect(Object.keys(r.construcao.modelos ?? {})).toHaveLength(2);
  });
  it("uma parte que falhou fica com a mobília do costume e diz-se", () => {
    const r = montarEdificio(juntarDetalhe(l, [{ trabalho: ta, detalhe: detalhe([balcao]) }, { trabalho: tb, detalhe: null }]))!;
    expect(r.confirmar.join(" ")).toContain("«b»");
    expect(r.construcao.pisos[0]!.objetos.length).toBeGreaterThan(1);
  });
  it("uma sala de que não veio nada não fica vazia, e diz-se o que se passou nas que falharam", () => {
    const junta = { nivel: 0, salas: l.pisos[0]!.salas, imagens: [0, 1] }, r = juntarDetalhe(l, [{ trabalho: junta, detalhe: detalhe([balcao]) }]);
    expect(r.pisos[0]!.salas.map((s) => s.vista)).toEqual([true, false]); expect(r.avisos!.join()).toContain("«b»");
    expect(juntarDetalhe(l, [{ trabalho: junta, detalhe: null, porque: "Já houve 60 tentativas." }]).avisos!.join()).toContain("Já houve 60");
    expect(juntarDetalhe(l, [{ trabalho: ta, detalhe: detalhe([balcao]) }]).avisos!.join()).toMatch(/grande.*«b»/);
  });
});
