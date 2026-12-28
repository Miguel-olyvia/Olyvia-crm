import { describe, expect, it } from "vitest";
import { AREAS, IDS_AREAS, alternativas, anosDeMovimento, areasDaProcura, mesEAno, mudarPrimeiro, ordenarParaChamar, palavrasDaProcura, porOrdem, procurarFornecedores, trabalhaConnosco } from "./areasFornecedor";
import type { Fornecedor } from "./regrasFornecedores";

const HOJE = new Date("2026-12-28T12:00:00Z");
const f = (id: string, x: Partial<Fornecedor> = {}): Fornecedor => ({ id, organization_id: "o", nome: id, tipo: "subcontratado", nif: null, contacto_nome: null, email: null, telefone: "910000000", zona: null, notas: null, created_at: "", descricao: null, areas: [], primeira_escolha: [], empresas: [], ultimo_movimento_em: null, movimentos: {}, vende_produtos: false, faz_servicos: true, ...x });
const L = [f("Moreme", { areas: ["bombas"], primeira_escolha: ["bombas"], zona: "Sintra" }), f("Hidráulica", { areas: ["bombas", "canalizacao"] }), f("Lisbombas", { tipo: "fornecedor", areas: ["bombas"], ultimo_movimento_em: "2026-03-27" }), f("Génios", { areas: ["portas"] }), f("Vigias do Porto", { areas: ["vigilancia"], zona: "Porto" })];
const nomes = (l: Fornecedor[]) => l.map((x) => x.nome);

describe("quem chamo para", () => {
  it("percebe o problema escrito como se diz", () => {
    expect(areasDaProcura("a bomba não arranca")).toEqual(["bombas"]);
    expect(areasDaProcura("Portões")).toEqual(["portas"]);
    expect(areasDaProcura("há RATOS na cave")).toEqual(["pragas"]);
    expect(areasDaProcura("extintores")).toEqual(["incendio"]);
    expect(areasDaProcura("chave partida")).toEqual(["chaves"]);
    expect(areasDaProcura("jardins")).toEqual(["verdes"]);
    expect(areasDaProcura("quem chamo para")).toEqual([]);
  });
  it("uma palavra que não diz nada a ninguém não esconde os outros", () => {
    expect(nomes(procurarFornecedores(L, "bomba avariada"))).toEqual(["Moreme", "Hidráulica", "Lisbombas"]);
    expect(nomes(procurarFornecedores(L, "bomba sintra"))).toEqual(["Moreme"]);
    expect(nomes(procurarFornecedores(L, "genios"))).toEqual(["Génios"]);
    expect(nomes(procurarFornecedores(L, "xpto"))).toEqual([]);
    expect(procurarFornecedores(L, "  ")).toHaveLength(L.length);
  });
  it("só palavras vazias não mostram ninguém por engano", () => expect(procurarFornecedores(L, "quem chamo")).toEqual([]));
  it("procura também nos serviços e nos técnicos", () => expect(nomes(procurarFornecedores(L, "guindaste", (x) => (x.id === "Génios" ? "Aluguer de guindaste" : "")))).toEqual(["Génios"]));
  it("a 1.ª escolha vem à frente, depois quem faz o serviço, e só depois quem vende", () => expect(nomes(ordenarParaChamar(L.slice(0, 3).reverse(), ["bombas"], HOJE))).toEqual(["Moreme", "Hidráulica", "Lisbombas"]));
  it("quem não tem contacto não se sugere como alternativa", () => {
    const l = [...L, f("Sem número", { areas: ["bombas"], telefone: null })];
    expect(nomes(alternativas(l[0]!, l, HOJE))).toEqual(["Hidráulica"]);
  });
  it("só há uma 1.ª escolha por área", () => {
    expect(mudarPrimeiro(L, "Hidráulica", "bombas", true)).toEqual([{ id: "Hidráulica", primeira_escolha: ["bombas"] }, { id: "Moreme", primeira_escolha: [] }]);
    expect(mudarPrimeiro(L, "Moreme", "bombas", false)).toEqual([{ id: "Moreme", primeira_escolha: [] }]);
    expect(mudarPrimeiro(L, "Moreme", "bombas", true)).toEqual([]);
  });
  it("trabalha connosco quem teve movimento no último ano", () => {
    expect(trabalhaConnosco({ ultimo_movimento_em: "2026-01-06" }, HOJE)).toBe(true);
    expect(trabalhaConnosco({ ultimo_movimento_em: "2025-08-26" }, HOJE)).toBe(false);
    expect(trabalhaConnosco({ ultimo_movimento_em: null }, HOJE)).toBe(false);
  });
  it("os anos não saltam, mesmo sem movimento", () => {
    expect(anosDeMovimento({ "2023": 1, "2026": 3 }, 2026)).toEqual([{ ano: 2023, n: 1 }, { ano: 2024, n: 0 }, { ano: 2025, n: 0 }, { ano: 2026, n: 3 }]);
    expect(anosDeMovimento({ "2010": 4, "2026": 1 }, 2026)).toHaveLength(5);
    expect(anosDeMovimento({}, 2026)).toEqual([]);
    expect(mesEAno("2026-03-27")).toBe("março de 2026");
  });
  it("as áreas não se repetem e gravam-se pela ordem do catálogo", () => {
    expect(new Set(IDS_AREAS).size).toBe(AREAS.length);
    expect(porOrdem(["copa", "avac"], IDS_AREAS)).toEqual(["avac", "copa"]);
    expect(palavrasDaProcura("Extintores, extintor e portões")).toEqual(["extintor", "portao"]);
  });
});
