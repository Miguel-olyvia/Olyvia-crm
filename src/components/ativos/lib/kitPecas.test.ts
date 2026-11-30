// P3: o kit de peças de uma ferramenta. A regra da base (ATV64): uma peça com número de série, ou com valor acima do corte da organização,
// tem de ser registada como ativo próprio e ligada aqui; as outras são só uma linha de texto com quantidade (e valor, se se vê custos).
import { describe, expect, it } from "vitest";
import { MAX_PECAS, pecasEditaveis, pecasParaEnviar, validarPecas, valorDoKit, type PecaEditavel } from "./kitPecas";
import type { PecaDoKit } from "./tipos";

const peca = (parcial: Partial<PecaEditavel> = {}): PecaEditavel => ({ chave: "p1", descricao: "Broca 8 mm", quantidade: "2", valor: "", numSerie: "", pecaAtivoId: "", ...parcial });

describe("pecasEditaveis", () => {
  it("converte as peças lidas para campos de formulário", () => {
    const kit: PecaDoKit[] = [
      { id: "k1", descricao: "Chave inglesa", quantidade: 1, valor: 12.5, pecaAtivoId: null, pecaNome: null, pecaCodigo: null },
      { id: "k2", descricao: "Berbequim", quantidade: 1, valor: null, pecaAtivoId: "a9", pecaNome: "Berbequim Bosch", pecaCodigo: "FER-0009" },
    ];
    const r = pecasEditaveis(kit);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ descricao: "Chave inglesa", quantidade: "1", valor: "12,50", pecaAtivoId: "", numSerie: "" });
    expect(r[1]).toMatchObject({ descricao: "Berbequim", quantidade: "1", valor: "", pecaAtivoId: "a9" });
    expect(new Set(r.map((p) => p.chave)).size).toBe(2);
  });
});

describe("validarPecas", () => {
  it("uma peça simples é válida", () => {
    expect(validarPecas([peca()], 100, true)).toEqual({});
  });

  it("a descrição é obrigatória (até 120) e a quantidade é um inteiro de 1 a 100000", () => {
    expect(validarPecas([peca({ descricao: "  " })], 100, true).p1?.descricao).toBe("ativos.val.pecaDescricao");
    expect(validarPecas([peca({ descricao: "x".repeat(121) })], 100, true).p1?.descricao).toBe("ativos.val.pecaDescricao");
    for (const mau of ["0", "1,5", "", "abc", "100001"]) expect(validarPecas([peca({ quantidade: mau })], 100, true).p1?.quantidade, mau).toBe("ativos.val.pecaQuantidade");
  });

  it("o valor é opcional, não negativo e com no máximo duas casas", () => {
    expect(validarPecas([peca({ valor: "99,99" })], 100, true)).toEqual({});
    expect(validarPecas([peca({ valor: "-1" })], 100, true).p1?.valor).toBe("ativos.val.pecaValor");
    expect(validarPecas([peca({ valor: "1,234" })], 100, true).p1?.valor).toBe("ativos.val.pecaValor");
  });

  it("um valor acima do corte, ou um número de série, exige ligar a um ativo (ATV64); no corte exacto ainda não", () => {
    expect(validarPecas([peca({ valor: "100" })], 100, true)).toEqual({});
    expect(validarPecas([peca({ valor: "100,01" })], 100, true).p1?.ligacao).toBe("ativos.val.pecaLigacao");
    expect(validarPecas([peca({ numSerie: "SN123" })], 100, true).p1?.ligacao).toBe("ativos.val.pecaLigacao");
    expect(validarPecas([peca({ valor: "500", numSerie: "SN123", pecaAtivoId: "a9" })], 100, true)).toEqual({});
  });

  it("sem ver custos o valor não se escreve, por isso nunca exige ligação por valor", () => {
    expect(validarPecas([peca({ valor: "500" })], 100, false)).toEqual({});
    expect(validarPecas([peca({ numSerie: "SN123" })], 100, false).p1?.ligacao).toBe("ativos.val.pecaLigacao");
  });

  it("o mesmo ativo não entra duas vezes no kit", () => {
    const r = validarPecas([peca({ chave: "p1", pecaAtivoId: "a9" }), peca({ chave: "p2", pecaAtivoId: "a9" })], 100, true);
    expect(r.p1).toBeUndefined();
    expect(r.p2?.ligacao).toBe("ativos.val.pecaRepetida");
  });

  it("o limite é de 300 peças", () => {
    expect(MAX_PECAS).toBe(300);
  });
});

describe("pecasParaEnviar", () => {
  it("o formato da RPC: descricao, quantidade, valor e peca_ativo_id (a peça ligada não leva valor nem série)", () => {
    const r = pecasParaEnviar([
      peca({ descricao: " Broca ", quantidade: "3", valor: "4,5" }),
      peca({ chave: "p2", descricao: "Berbequim", quantidade: "1", valor: "300", numSerie: "SN1", pecaAtivoId: "a9" }),
    ]);
    expect(r).toEqual([
      { descricao: "Broca", quantidade: 3, valor: 4.5 },
      { descricao: "Berbequim", quantidade: 1, peca_ativo_id: "a9" },
    ]);
  });

  it("sem valor escrito a peça não leva a chave valor", () => {
    expect(pecasParaEnviar([peca()])).toEqual([{ descricao: "Broca 8 mm", quantidade: 2 }]);
  });
});

describe("valorDoKit", () => {
  it("soma quantidade x valor das peças com valor; null se nenhuma tem (ou sem custos)", () => {
    const kit: PecaDoKit[] = [
      { id: "1", descricao: "a", quantidade: 2, valor: 5, pecaAtivoId: null, pecaNome: null, pecaCodigo: null },
      { id: "2", descricao: "b", quantidade: 1, valor: 10.5, pecaAtivoId: null, pecaNome: null, pecaCodigo: null },
      { id: "3", descricao: "c", quantidade: 4, valor: null, pecaAtivoId: null, pecaNome: null, pecaCodigo: null },
    ];
    expect(valorDoKit(kit)).toBe(20.5);
    expect(valorDoKit([kit[2]])).toBeNull();
    expect(valorDoKit([])).toBeNull();
  });
});
