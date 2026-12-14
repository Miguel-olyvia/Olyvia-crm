import { describe, expect, it } from "vitest";
import { errosPorLinha, mensagemEscaloes, validarEscaloes } from "./comissoes/escaloes";

// 14/12 · comissões (S3): o browser valida os escalões com os MESMOS códigos que public.cg_comissao_escaloes_erro (20270138800000).
// Cada caso abaixo foi lido na função SQL: intervalos [de, ate), 1..20 linhas, contíguos, só o último aberto, taxa 0..100, 2 casas.
const FIXTURE: [string, unknown, string | null][] = [
  ["null", null, "vazio"],
  ["lista vazia", [], "vazio"],
  ["não é lista", { de: 0, taxa: 1 }, "formato:0"],
  ["um só, aberto", [{ de: 0, ate: null, taxa: 3 }], null],
  ["um só, sem a chave ate", [{ de: 0, taxa: 3 }], null],
  ["um só, fechado", [{ de: 0, ate: 50, taxa: 3 }], null],
  ["três contíguos", [{ de: 0, ate: 20, taxa: 2 }, { de: 20, ate: 35, taxa: 4 }, { de: 35, ate: null, taxa: 6 }], null],
  ["negativo no início", [{ de: -100, ate: 0, taxa: 0 }, { de: 0, ate: null, taxa: 2 }], null],
  ["21 linhas", Array.from({ length: 21 }, (_, i) => ({ de: i, ate: i + 1, taxa: 1 })), "demasiados"],
  ["20 linhas", Array.from({ length: 20 }, (_, i) => ({ de: i, ate: i + 1, taxa: 1 })), null],
  ["chave a mais", [{ de: 0, ate: null, taxa: 1, x: 1 }], "formato:0"],
  ["de em texto", [{ de: "0", ate: null, taxa: 1 }], "formato:0"],
  ["sem taxa", [{ de: 0, ate: null }], "formato:0"],
  ["ate em texto", [{ de: 0, ate: "10", taxa: 1 }], "formato:0"],
  ["3 casas decimais", [{ de: 0, ate: 10.123, taxa: 1 }], "formato:0"],
  ["2 casas decimais", [{ de: 0, ate: 10.12, taxa: 1.25 }, { de: 10.12, ate: null, taxa: 2 }], null],
  ["linha que não é objeto", [{ de: 0, ate: 10, taxa: 1 }, 5], "formato:1"],
  ["ate = de", [{ de: 10, ate: 10, taxa: 1 }], "intervalo:0"],
  ["ate < de", [{ de: 0, ate: 10, taxa: 1 }, { de: 10, ate: 5, taxa: 1 }], "intervalo:1"],
  ["ate > 100", [{ de: 0, ate: 101, taxa: 1 }], "intervalo:0"],
  ["de < −100", [{ de: -101, ate: 0, taxa: 1 }], "intervalo:0"],
  ["taxa > 100", [{ de: 0, ate: null, taxa: 100.01 }], "taxa:0"],
  ["taxa < 0", [{ de: 0, ate: null, taxa: -1 }], "taxa:0"],
  ["aberto no meio", [{ de: 0, ate: null, taxa: 1 }, { de: 10, ate: null, taxa: 2 }], "aberto_no_meio:0"],
  ["buraco", [{ de: 0, ate: 20, taxa: 1 }, { de: 25, ate: null, taxa: 2 }], "buraco:1"],
  ["sobreposição", [{ de: 0, ate: 20, taxa: 1 }, { de: 15, ate: null, taxa: 2 }], "sobreposicao:1"],
  ["o primeiro erro ganha (formato antes do buraco)", [{ de: 0, ate: 20, taxa: 1 }, { de: 30, ate: 40, taxa: 1 }, { de: 40, ate: null, taxa: "x" }], "buraco:1"],
];

describe("validarEscaloes · os mesmos códigos que cg_comissao_escaloes_erro", () => {
  it.each(FIXTURE)("%s", (_nome, lista, esperado) => {
    expect(validarEscaloes(lista)).toBe(esperado);
  });
});

describe("errosPorLinha · o erro de cada linha para o ecrã", () => {
  it("assinala o buraco e a sobreposição na própria linha, e as boas ficam sem erro", () => {
    const l = [{ de: 0, ate: 20, taxa: 1 }, { de: 25, ate: 30, taxa: 2 }, { de: 28, ate: null, taxa: 3 }];
    expect(errosPorLinha(l)).toEqual([null, "buraco:1", "sobreposicao:2"]);
  });
  it("só o último pode ficar aberto", () => {
    expect(errosPorLinha([{ de: 0, ate: null, taxa: 1 }, { de: 10, ate: null, taxa: 1 }])).toEqual(["aberto_no_meio:0", null]);
  });
});

describe("mensagemEscaloes · textos em português", () => {
  it("diz onde a linha devia começar", () => {
    const l = [{ de: 0, ate: 20, taxa: 1 }, { de: 25, ate: null, taxa: 2 }];
    expect(mensagemEscaloes("buraco:1", l)).toBe("Escalão 2: há um buraco — tem de começar onde acaba o anterior (20 %).");
    expect(mensagemEscaloes("sobreposicao:1", l)).toContain("sobrepõe-se ao anterior");
    expect(mensagemEscaloes("vazio")).toBe("Indica pelo menos um escalão.");
    expect(mensagemEscaloes("taxa:0")).toContain("entre 0 % e 100 %");
  });
});
