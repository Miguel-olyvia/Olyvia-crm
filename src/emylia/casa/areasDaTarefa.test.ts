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
