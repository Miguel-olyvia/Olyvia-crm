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
