// 3/12: as fases de uma barra do Gantt (tarefa ou divisão), com dias sem trabalho entre elas.
import { describe, expect, it } from "vitest";
import { dividirEmDuas, diasSemTrabalho, extensaoDasPartes, intervalosDe, mudarParte, nomesSugeridos, partesDe, trabalhaNoDia } from "./partesBarra";

describe("partesBarra", () => {
  it("arruma as fases: pela ordem, a primeira no dia 0, sem se sobreporem", () => {
    expect(partesDe(null, [{ de: 15, dias: 3, nome: "Remoção" }, { de: 2, dias: 4, nome: " Demolição " }, { de: 5, dias: 2 }])).toEqual([
      { de: 0, dias: 4, nome: "Demolição" }, { de: 4, dias: 2 }, { de: 13, dias: 3, nome: "Remoção" },
    ]);
    expect(partesDe(null, [{ de: 0, dias: 3 }])).toBeNull();
    expect(partesDe(null, [])).toBeNull();
  });
  it("com a duração da barra, a última fase acaba no fim e as que começam depois saem", () => {
    const P = [{ de: 0, dias: 4 }, { de: 13, dias: 3 }];
    expect(partesDe(16, P)).toEqual(P);
    expect(partesDe(18, P)).toEqual([{ de: 0, dias: 4 }, { de: 13, dias: 5 }]);
    expect(partesDe(10, P)).toBeNull();
  });
  it("a demolição até ao dia 4 e a remoção do 14 ao 16: 16 dias de ponta a ponta, 9 sem trabalho", () => {
    const P = partesDe(null, [{ de: 0, dias: 4, nome: "Demolição" }, { de: 13, dias: 3, nome: "Remoção" }])!;
    expect(extensaoDasPartes(P)).toBe(16);
    expect(intervalosDe(P)).toEqual([{ de: 4, dias: 9 }]);
    expect(diasSemTrabalho(16, P)).toBe(9);
    const t = { dia: 10, dur: 16, partes: P };
    expect([9, 10, 13, 14, 22, 23, 25, 26].map((k) => trabalhaNoDia(t, k))).toEqual([false, true, true, false, false, true, true, false]);
    expect(trabalhaNoDia({ dia: 0, dur: 3 }, 2)).toBe(true);
  });
  it("mudar uma fase leva as seguintes, e o intervalo entre elas fica", () => {
    const P = [{ de: 0, dias: 4, nome: "A" }, { de: 13, dias: 3, nome: "B" }, { de: 20, dias: 2, nome: "C" }];
    expect(mudarParte(P, 0, { dias: 6 }).map((x) => x.de)).toEqual([0, 15, 22]);
    expect(mudarParte(P, 1, { de: 8 }).map((x) => x.de)).toEqual([0, 8, 15]);
    expect(mudarParte(P, 1, { de: 1 })[1].de).toBe(4);
    expect(mudarParte(P, 2, { nome: "Limpeza" })[2].nome).toBe("Limpeza");
  });
  it("sugere os nomes das fases pelo nome da tarefa", () => {
    expect(nomesSugeridos("Demolição e remoção")).toEqual(["Demolição", "Remoção"]);
    expect(nomesSugeridos("Pintura")).toEqual(["Fase 1", "Fase 2"]);
    expect(nomesSugeridos("MO Modelo 1 - Casa de Banho: Remoção de Banheira ou Poliban + Revestimento até 60cm · demolição e remoção")).toEqual(["Demolição", "Remoção"]);
    expect(nomesSugeridos("Demolição e remoção (13,8 m²)")).toEqual(["Demolição", "Remoção"]);
    expect(dividirEmDuas(5, "Demolição e remoção")).toEqual([{ de: 0, dias: 3, nome: "Demolição" }, { de: 3, dias: 2, nome: "Remoção" }]);
  });
});
