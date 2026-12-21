import { describe, expect, it } from "vitest";
import { andaresDosEdificios, casasDaRua, clientesDaLiga, compararCasas, filtrarLiga, resumoDaLiga, textoDaRua } from "./regrasBairro";
import type { SaudeEdificio } from "./regrasSaude";

const saude = (valor: number, problemas = 0, ativos = 3): SaudeEdificio => ({
  valor, estrelas: valor >= 90 ? 5 : valor >= 75 ? 4 : 3, partes: { emDia: valor, problemas: 100, inventario: 80 }, barras: {}, porPiso: {},
  contagens: { ativos, verdes: 0, amarelos: 0, vermelhos: 0, semRotina: 0, problemasAbertos: problemas }, conquistas: [],
  sugestoes: [{ id: "s0", ativoId: null, texto: "Nada", pontos: 0, tipo: "dados" }, { id: "s1", ativoId: "a1", texto: "Pôr uma rotina no AVAC", pontos: 6, tipo: "rotina" }],
  sequenciaSemanas: 0,
});

describe("a rua dos edifícios do cliente", () => {
  it("conta os andares pelos pisos dos ativos", () => {
    const m = andaresDosEdificios([
      { edificio_id: "a", piso: "RC" }, { edificio_id: "a", piso: "rc" }, { edificio_id: "a", piso: "Piso 1" },
      { edificio_id: "b", piso: null }, { edificio_id: "c", piso: "Cave" },
    ]);
    expect(m.get("a")).toBe(2);
    expect(m.get("b")).toBeUndefined();
    expect(m.get("c")).toBe(1);
  });

  it("põe os edifícios de oeste para este quando todos têm longitude, e marca o melhor e o que pede atenção", () => {
    const casas = casasDaRua(
      [{ id: "s", nome: "Sede", longitude: -9.1 }, { id: "a", nome: "Armazém", longitude: -9.3 }, { id: "l", nome: "Loja", longitude: -8.6 }],
      new Map([["s", saude(55, 2)], ["a", saude(92)], ["l", saude(70)]]),
      new Map([["s", 4]]),
    );
    expect(casas.map((c) => c.id)).toEqual(["a", "s", "l"]);
    expect(casas.find((c) => c.id === "s")).toMatchObject({ andares: 4, faixa: "fraca", destaque: "atencao", problemas: 2 });
    expect(casas.find((c) => c.id === "a")).toMatchObject({ andares: 1, faixa: "boa", destaque: "melhor", estrelas: 5 });
    expect(casas.find((c) => c.id === "l")!.destaque).toBeNull();
    // a sugestão é a primeira que sobe a saúde
    expect(casas[0]!.sugestao?.texto).toBe("Pôr uma rotina no AVAC");
    expect(textoDaRua(casas)).toBe("3 edifícios, saúde média 72");
  });

  it("sem longitude em todos, vai pelo nome; sem ativos, o edifício fica sem saúde", () => {
    const casas = casasDaRua(
      [{ id: "z", nome: "Zona Norte", longitude: -9 }, { id: "b", nome: "Beta", longitude: null }],
      new Map([["z", saude(80)], ["b", saude(100, 0, 0)]]),
      new Map(),
    );
    expect(casas.map((c) => c.id)).toEqual(["b", "z"]);
    expect(casas[0]).toMatchObject({ valor: null, faixa: null, sugestao: null, destaque: null });
    // só um com saúde: não há comparação
    expect(compararCasas(casas)).toBeNull();
  });

  it("compara o melhor com o pior; iguais não se comparam", () => {
    const casas = casasDaRua([{ id: "a", nome: "A" }, { id: "b", nome: "B" }], new Map([["a", saude(60)], ["b", saude(61)]]), new Map());
    expect(compararCasas(casas)).toMatchObject({ diferenca: 1, media: 61, texto: "A está 1 ponto abaixo de B." });
    const iguais = casasDaRua([{ id: "a", nome: "A" }, { id: "b", nome: "B" }], new Map([["a", saude(70)], ["b", saude(70)]]), new Map());
    expect(compararCasas(iguais)).toBeNull();
    expect(iguais.every((c) => c.destaque === null)).toBe(true);
  });
});

describe("a liga da BMG", () => {
  const linhas = [
    { valor: 40, cliente: "Banco X" }, { valor: 65, cliente: "Clínica Y" }, { valor: 79, cliente: "Banco X" }, { valor: 95, cliente: "" },
  ];
  it("resume por faixa", () => {
    expect(resumoDaLiga(linhas)).toEqual({ fraca: 1, atencao: 2, boa: 1 });
  });
  it("lista os clientes e filtra por faixa e cliente", () => {
    expect(clientesDaLiga(linhas)).toEqual(["Banco X", "Clínica Y"]);
    expect(filtrarLiga(linhas, "atencao", null).map((l) => l.valor)).toEqual([65, 79]);
    expect(filtrarLiga(linhas, "atencao", "Banco X").map((l) => l.valor)).toEqual([79]);
    expect(filtrarLiga(linhas, null, null)).toHaveLength(4);
  });
});
