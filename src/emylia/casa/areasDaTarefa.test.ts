import { describe, expect, it } from "vitest";
import { horasNasAreas, tarefaNaArea, tarefasDaArea } from "./areasDaTarefa";
import type { Tarefa } from "../motor";

const T = (x: Partial<Tarefa>): Tarefa => ({ nome: "Demolição e remoção", svcs: [], dia: 0, dur: 2, sk: "", h: 16, tec: null, ...x });
const M = [{ nome: "Cozinha", chao: 10, paredes: 20 }, { nome: "Sala", chao: 30, paredes: 40 }, { nome: "Quarto", chao: null, paredes: null }];

describe("as áreas da casa numa tarefa (2/12)", () => {
  it("as horas escritas ficam e o resto reparte-se pelo chão", () => {
    expect(horasNasAreas(T({ areas: [{ nome: "Cozinha" }, { nome: "Sala" }] }), M)).toEqual([{ nome: "Cozinha", h: 4, auto: true }, { nome: "Sala", h: 12, auto: true }]);
    expect(horasNasAreas(T({ areas: [{ nome: "Cozinha", h: 6 }, { nome: "Sala" }] }), M)).toEqual([{ nome: "Cozinha", h: 6, auto: false }, { nome: "Sala", h: 10, auto: true }]);
    // sem chão, por igual
    expect(horasNasAreas(T({ areas: [{ nome: "Quarto" }, { nome: "Outra" }] }), M).map((x) => x.h)).toEqual([8, 8]);
  });
  it("as tarefas de uma área, pela ordem do plano", () => {
    const p = { tasks: [T({ nome: "Pintura", dia: 5, areas: [{ nome: "Sala" }] }), T({ dia: 0, areas: [{ nome: "sala" }] }), T({ nome: "MO Modelo - Cozinha · eletricidade", dia: 2 })] };
    expect(tarefasDaArea(p, "Sala").map((x) => x.ti)).toEqual([1, 0]);
    expect(tarefaNaArea(p.tasks[2], "Cozinha")).toBe(true);
    expect(tarefaNaArea(p.tasks[2], "Sala")).toBe(false);
  });
});

describe("repartir as microtarefas pelas divisões (2/12)", () => {
  it("as horas mudadas à mão na tarefa inteira repartem-se também na primeira divisão", async () => {
    const { dividirPelasAreas } = await import("../microtarefas");
    const base = [{ id: 1, n: "Picar", h: 10, hBase: 6 }, { id: 2, n: "Remover", h: 4 }];
    const L = dividirPelasAreas(base, base, [{ nome: "A", k: 0, parte: 0.25 }, { nome: "B", k: 1, parte: 0.75 }]);
    const h = (area: string) => L.filter((m) => m.area === area).reduce((s, m) => s + (m.h ?? 0), 0);
    expect(h("A")).toBeCloseTo(3.5);
    expect(h("B")).toBeCloseTo(10.5);
    // depois de repartir, uma hora posta à mão numa divisão fica
    const mao = L.map((m) => (m.id === 1 ? { ...m, h: 5, hBase: 2.5 } : m));
    const de = dividirPelasAreas(base, mao, [{ nome: "A", k: 0, parte: 0.25 }, { nome: "B", k: 1, parte: 0.75 }]);
    expect(de.find((m) => m.id === 1)?.h).toBe(5);
  });
});

describe("repartir de novo quando a primeira divisão ficou com as horas da tarefa toda (2/12)", () => {
  it("reconhece e corrige", async () => {
    const { dividirPelasAreas, porRepartir } = await import("../microtarefas");
    const base = [{ id: 1, n: "Picar", h: 10, hBase: 6 }, { id: 2, n: "Remover", h: 4 }];
    const errada = [{ id: 1, n: "Picar", h: 10, hBase: 6, area: "A" }, { id: 2, n: "Remover", h: 1, area: "A" },
      { id: 100001, n: "Picar", h: 7.5, area: "B" }, { id: 100002, n: "Remover", h: 3, area: "B" }];
    const t = { areas: [{ nome: "A", k: 0 }, { nome: "B", k: 1 }], micro: errada, microBase: base };
    expect(porRepartir(t, errada)).toBe(true);
    const L = dividirPelasAreas(base, errada, [{ nome: "A", k: 0, parte: 0.25 }, { nome: "B", k: 1, parte: 0.75 }]);
    expect(L.find((m) => m.id === 1)?.h).toBe(2.5);
    expect(porRepartir({ ...t, micro: L }, L)).toBe(false);
  });
});

describe("mudar as divisões não desfaz o que se corrigiu nas microtarefas (2/12, 1050)", () => {
  it("juntar uma divisão nova deixa as outras como estavam (tiradas, juntadas, ordem, pessoas, espera)", async () => {
    const { dividirPelasAreas, ID_AREA } = await import("../microtarefas");
    const base = [{ id: 1, n: "Picar", h: 8 }, { id: 2, n: "Remover", h: 4 }, { id: 3, n: "Limpar", h: 2 }];
    const L = dividirPelasAreas(base, base, [{ nome: "A", k: 0, parte: 0.5 }, { nome: "B", k: 1, parte: 0.5 }]);
    // em A: tira «Remover», junta «Tapar», «Limpar» passa para primeiro, com o Rafa e 2 dias de espera
    const A = L.filter((m) => m.area === "A" && m.id !== 2);
    const limpar = { ...A.find((m) => m.id === 3)!, tecs: ["rh"], dias: 2 };
    const novaA = [limpar, A.find((m) => m.id === 1)!, { id: 9, n: "Tapar", h: 1, area: "A" }];
    const atual = [...novaA, ...L.filter((m) => m.area === "B")];
    const de = dividirPelasAreas(base, atual, [{ nome: "A", k: 0, parte: 0.25 }, { nome: "B", k: 1, parte: 0.25 }, { nome: "C", k: 2, parte: 0.5 }]);
    expect(de.filter((m) => m.area === "A").map((m) => m.n)).toEqual(["Limpar", "Picar", "Tapar"]);
    expect(de.find((m) => m.id === 3)).toMatchObject({ tecs: ["rh"], dias: 2, h: 0.5 });
    expect(de.find((m) => m.id === 1)?.h).toBe(2);
    expect(de.find((m) => m.id === 9)?.h).toBe(1);
    expect(de.filter((m) => m.area === "C").map((m) => [m.n, m.id])).toEqual([["Picar", 1 + 2 * ID_AREA], ["Remover", 2 + 2 * ID_AREA], ["Limpar", 3 + 2 * ID_AREA]]);
    expect(de.filter((m) => m.area === "B")).toHaveLength(3);
  });
});

describe("nomes sem «Mão de Obra» (2/12)", () => {
  it("fica só o nome do serviço", async () => {
    const { nomeCurtoTarefa } = await import("../estudioObra/planoVivo");
    expect(nomeCurtoTarefa("Mão de Obra - Quadro Elétrico até 22 modulos")).toBe("Quadro Elétrico até 22 modulos");
    expect(nomeCurtoTarefa("Mão de Obra Eletricista v/hora")).toBe("Eletricista");
    expect(nomeCurtoTarefa("Mão de Obra - Deslocação de Ponto de Esgoto")).toBe("Deslocação de Ponto de Esgoto");
    expect(nomeCurtoTarefa("Montagem de louças")).toBe("Montagem de louças");
    expect(nomeCurtoTarefa("MO Modelo Remodelação Completa - Cozinha · eletricidade")).toBe("Eletricidade");
  });
});
