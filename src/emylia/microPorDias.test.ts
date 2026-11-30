// 30/11 (Rúben: «preciso que as microtarefas estejam divididas por dias»): o dia de cada microtarefa dentro da tarefa.
import { describe, expect, it } from "vitest";
import { diasDasMicro, microPorDia, mudarMicro, ritmoMicro, type Micro } from "./microtarefas";
import type { Tarefa } from "./motor";

const L = (hs: (number | undefined)[]): Micro[] => hs.map((h, id) => ({ id, n: `m${id}`, ...(h != null ? { h } : {}) }));
const lista = (m: Map<number, number>) => [...m.values()];

describe("as microtarefas pelos dias da tarefa", () => {
  it("com horas, enchem os dias por igual (16 h em 2 dias: 8 h por dia)", () => {
    expect(lista(diasDasMicro({ dur: 2 }, L([4, 4, 4, 4])))).toEqual([0, 0, 1, 1]);
    expect(lista(diasDasMicro({ dur: 3 }, L([2, 10, 4, 8])))).toEqual([0, 0, 1, 2]);
  });
  it("uma tarefa de um dia fica toda no dia 1; sem horas, repartem-se pelo número", () => {
    expect(lista(diasDasMicro({ dur: 1 }, L([4, 4, 4])))).toEqual([0, 0, 0]);
    expect(lista(diasDasMicro({ dur: 2 }, L([undefined, undefined, undefined, undefined])))).toEqual([0, 0, 1, 1]);
  });
  it("uma espera (secagem) empurra as seguintes", () => {
    const M: Micro[] = [{ id: 0, n: "Betumar", h: 4 }, { id: 1, n: "Secar", dias: 1 }, { id: 2, n: "Lixar", h: 4 }];
    expect(lista(diasDasMicro({ dur: 2 }, M))).toEqual([0, 0, 1]);
  });
  it("o dia escolhido à mão manda, limitado ao último dia", () => {
    const M = L([4, 4, 4, 4]); M[0] = { ...M[0], dia: 5 };
    expect(diasDasMicro({ dur: 2 }, M).get(0)).toBe(1);
    expect(microPorDia({ dur: 2 }, M).map((g) => [g.dia, g.L.map((x) => x.k)])).toEqual([[0, [1]], [1, [0, 2, 3]]]);
  });
  it("o gestor muda o dia (e volta ao das horas)", () => {
    const t = { nome: "Pintura", dur: 3, h: 24, svcs: [], micro: L([8, 8, 8]) } as unknown as Tarefa;
    expect(mudarMicro(t, { k: "dia", id: 0, dia: 2 })).toMatch(/dia 3/);
    expect(t.micro![0].dia).toBe(2);
    expect(mudarMicro(t, { k: "dia", id: 0, dia: 2 })).toBeNull();
    expect(mudarMicro(t, { k: "dia", id: 0, dia: null })).toMatch(/pelas horas/);
    expect(t.micro![0].dia).toBeUndefined();
  });
  it("o ritmo: as que ficaram por fazer de dias anteriores, as de hoje e as próximas", () => {
    const M = L([4, 4, 4, 4, 4, 4]); // 3 dias, 2 por dia
    const R = ritmoMicro({ dur: 3 }, M, new Set([0]), 1);
    expect(R.atrasadas.map((m) => m.id)).toEqual([1]);
    expect(R.deHoje.map((m) => m.id)).toEqual([2, 3]);
    expect(R.proximas.map((m) => m.id)).toEqual([4, 5]);
    expect([R.deviam, R.feitas]).toEqual([2, 1]);
    expect(ritmoMicro({ dur: 3 }, M, new Set([0, 1]), 1).atrasadas).toEqual([]);
  });
});
