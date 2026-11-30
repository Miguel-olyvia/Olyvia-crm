// 30/11: a superfície «escovada» (decisão do dono: um só «Acabamento» = material e cor; «Superfície» = a textura, com Polido, Escovado, Mate, Natural, Antiderrapante e PVD).
// O 3D passa a entender «escovada» (rugosidade entre a acetinada e a mate, sem mexer nas outras três), os códigos dos atributos continuam a ser reconhecidos depois de o
// «Acabamento» antigo sair, e o novo atributo «Vidro» (code vidro) não é cor da peça.
import { describe, expect, it } from "vitest";
import { SUPERFICIES, superficieDeLeitura, type AtributoDef, type AtributoProduto, type OpcaoAtributo } from "../v2/catalogoModelo";
import { ROUGHNESS, ROUGHNESS_METAL_POR_SUPERFICIE, ehAtributoDeSuperficie, idsDeSuperficieDasDefs, materialDaSuperficie, superficieDaZona } from "./aspetoZonas";
import { classesDosAtributos, daAspeto, hexDoAcabamentoGeral, leiturasDoProduto, leiturasPorOmissao } from "./acabamentoCor3d";
import { aparenciaDaZona } from "./zonasGlb";

const op = (id: string, extra: Partial<OpcaoAtributo> = {}): OpcaoAtributo => ({ id, valor: id, nome: id, hex: null, ordem: 1, ...extra });
const def = (id: string, nome: string, codigo: string, opcoes: OpcaoAtributo[], extra: Partial<AtributoDef> = {}): AtributoDef => ({ id, codigo, nome, tipo: "lista", temHex: false, ordem: 1, opcoes, ...extra });
const esc = (atributoId: string, opcaoId: string): AtributoProduto => ({ atributoId, opcaoId });

// o que a migration deixa: «Acabamento» (code acabamento_cor), «Superfície» (code tonalidade) e «Vidro» (code vidro)
const ACABAMENTO = def("a-acab", "Acabamento", "acabamento_cor", [
  op("cromo", { hex: "#CFD3D6", metal: true, superficie: "polida" }), op("cromado", { hex: "#CFD3D6", metal: true, superficie: "polida" }), op("preto", { hex: "#111111", metal: false }),
], { temHex: true, temAspeto: true });
const SUPERFICIE = def("a-sup", "Superfície", "tonalidade", [
  op("polido", { superficie: "polida" }), op("escovado", { superficie: "escovada" }), op("mate", { superficie: "mate" }), op("pvd", { superficie: "acetinada" }),
], { temAspeto: true });
const VIDRO = def("a-vidro", "Vidro", "vidro", [op("frost-plus")], { temAspeto: true });

describe("a superfície «escovada»: valor permitido", () => {
  it("entra nos valores permitidos, entre a acetinada e a mate, e lê-se da base", () => {
    expect(SUPERFICIES).toEqual(["polida", "acetinada", "escovada", "mate"]);
    expect(superficieDeLeitura("escovada")).toBe("escovada");
    expect(superficieDeLeitura("brilhante")).toBeNull();
  });
});

describe("materialDaSuperficie: «escovada» é um reflexo escovado", () => {
  it("não metal: rugosidade entre a acetinada e a mate, e sem metalness", () => {
    const m = materialDaSuperficie("escovada", false);
    expect(m).toEqual({ roughness: ROUGHNESS.escovada });
    expect(ROUGHNESS.escovada).toBeGreaterThan(ROUGHNESS.acetinada);
    expect(ROUGHNESS.escovada).toBeLessThan(ROUGHNESS.mate);
  });
  it("metal: metalness 1 e rugosidade entre a acetinada e a mate do metal", () => {
    expect(materialDaSuperficie("escovada", true)).toEqual({ roughness: ROUGHNESS_METAL_POR_SUPERFICIE.escovada, metalness: 1 });
    expect(ROUGHNESS_METAL_POR_SUPERFICIE.escovada).toBeGreaterThan(ROUGHNESS_METAL_POR_SUPERFICIE.acetinada);
    expect(ROUGHNESS_METAL_POR_SUPERFICIE.escovada).toBeLessThan(ROUGHNESS_METAL_POR_SUPERFICIE.mate);
  });
  it("REGRESSÃO: polida, acetinada e mate ficam exactamente como estavam", () => {
    expect(ROUGHNESS.polida).toBe(0.15); expect(ROUGHNESS.acetinada).toBe(0.4); expect(ROUGHNESS.mate).toBe(0.8);
    expect(ROUGHNESS_METAL_POR_SUPERFICIE.polida).toBe(0.14); expect(ROUGHNESS_METAL_POR_SUPERFICIE.acetinada).toBe(0.34); expect(ROUGHNESS_METAL_POR_SUPERFICIE.mate).toBe(0.55);
    expect(materialDaSuperficie("polida", false)).toEqual({ roughness: 0.15 });
    expect(materialDaSuperficie("mate", true)).toEqual({ roughness: 0.55, metalness: 1 });
    expect(materialDaSuperficie(null, false)).toBeNull();
  });
});

describe("os atributos pelo código, depois da migração (o Acabamento antigo sai, nasce o Vidro)", () => {
  it("«Superfície» (code tonalidade) continua a dar a superfície, pelo código e pelo novo nome", () => {
    expect(ehAtributoDeSuperficie(SUPERFICIE)).toBe(true);
    expect(ehAtributoDeSuperficie({ ...SUPERFICIE, codigo: "outro" })).toBe(true); // pelo nome «Superfície»
    expect(ehAtributoDeSuperficie({ ...SUPERFICIE, temAspeto: false })).toBe(false);
    expect(idsDeSuperficieDasDefs([ACABAMENTO, SUPERFICIE, VIDRO])).toEqual(["a-sup"]);
  });
  it("metal no Acabamento + Escovado na Superfície: o metal vem da cor e a rugosidade da superfície escovada", () => {
    const attrs = [esc("a-acab", "cromo"), esc("a-sup", "escovado")];
    const z = superficieDaZona({ zona: "corpo", attrs, defs: [ACABAMENTO, SUPERFICIE], daOpcaoDaCor: { metal: true, superficie: "polida" } });
    expect(z).toMatchObject({ metal: true, superficie: "escovada", atributo: "Superfície" });
    expect(materialDaSuperficie(z.superficie, z.metal)).toEqual({ roughness: ROUGHNESS_METAL_POR_SUPERFICIE.escovada, metalness: 1 });
  });
  it("«Acabamento» (code acabamento_cor) é o acabamento da cor: papel geral, nível 0 (o do nome antigo «Acabamento da cor»)", () => {
    const c = classesDosAtributos([ACABAMENTO, SUPERFICIE, VIDRO]);
    expect(c.get("a-acab")).toEqual({ papel: "geral", nivel: 0 });
    expect(c.has("a-sup")).toBe(false);
    expect(hexDoAcabamentoGeral([esc("a-acab", "cromado")], [ACABAMENTO, SUPERFICIE, VIDRO])).toBe("#CFD3D6");
  });
  it("«Cromado» (opção própria do Acabamento) dá aspeto: hex e metal polido", () => {
    const cromado = ACABAMENTO.opcoes.find((o) => o.id === "cromado");
    expect(daAspeto(ACABAMENTO, cromado)).toBe(true);
    expect(daAspeto(SUPERFICIE, SUPERFICIE.opcoes.find((o) => o.id === "escovado"))).toBe(true);
  });
});

describe("«Vidro» (code vidro) não é cor da peça: fica sem efeito no 3D", () => {
  it("não é uma classe de cor, nem dá a superfície", () => {
    expect(classesDosAtributos([ACABAMENTO, VIDRO]).has("a-vidro")).toBe(false);
    expect(ehAtributoDeSuperficie(VIDRO)).toBe(false);
    expect(idsDeSuperficieDasDefs([VIDRO])).toEqual([]);
  });
  it("por omissão fica desligado, com a Cor ou mesmo sozinho com «Tem aspeto»", () => {
    expect(leiturasPorOmissao([ACABAMENTO, SUPERFICIE, VIDRO]).find((l) => l.id === "a-vidro")).toMatchObject({ aplicado: false, onde: "" });
    expect(leiturasPorOmissao([VIDRO]).find((l) => l.id === "a-vidro")?.aplicado).toBe(false);
  });
  it("com Frost Plus escolhido, a leitura do produto não é cor nem superfície, e a aparência das zonas não muda", () => {
    const attrs = [esc("a-acab", "cromo"), esc("a-vidro", "frost-plus")];
    const l = leiturasDoProduto([ACABAMENTO, VIDRO], attrs).find((x) => x.id === "a-vidro");
    expect(l).toMatchObject({ daCor: false, daSuperficie: false, aplicado: false });
    const sem = aparenciaDaZona("corpo", [esc("a-acab", "cromo")], [ACABAMENTO, VIDRO]);
    expect(aparenciaDaZona("corpo", attrs, [ACABAMENTO, VIDRO])).toEqual(sem);
  });
});
