// 30/11 (Rúben: «preciso que as microtarefas estejam divididas por dias»): o dia de cada microtarefa dentro da tarefa.
import { describe, expect, it } from "vitest";
import { diasDasMicro, diasPrecisosDasMicro, microPorDia, mudarMicro, ritmoMicro, type Micro } from "./microtarefas";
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
  it("depois de uma espera, as seguintes da mesma divisão começam quando ela acaba (2/12, 1050)", () => {
    const M: Micro[] = [
      { id: 0, n: "Levantamento", h: 1, area: "Cozinha" }, { id: 1, n: "Rasgos", h: 4, dias: 2, area: "Cozinha" },
      { id: 2, n: "Tubo", h: 2, area: "Cozinha" }, { id: 3, n: "Aparelhagem", h: 4, area: "Cozinha" },
      { id: 4, n: "Quadro", h: 4, area: "Sala" },
    ];
    const t = { dur: 11, areas: [{ nome: "Cozinha", k: 0, de: 3, dias: 2 }, { nome: "Sala", k: 1, de: 0, dias: 1 }] };
    const d = diasDasMicro(t, M);
    // rasgos no dia 3 ou 4 (trabalho 1 dia), espera 2 dias: as seguintes a partir de 3 dias depois, com o mesmo espaço entre elas
    expect(d.get(2)! - d.get(1)!).toBeGreaterThanOrEqual(3);
    expect(d.get(3)! >= d.get(2)!).toBe(true);
    expect(d.get(4)).toBe(0);
    // à mão dentro da espera também passa para o fim dela
    const M2 = M.map((m) => (m.id === 1 ? { ...m, dia: 3 } : m.id === 2 ? { ...m, dia: 4 } : m));
    expect(diasDasMicro(t, M2).get(2)).toBe(6);
  });
  it("os dias que as microtarefas precisam contam a espera (para a tarefa esticar), sem os limitar ao fim da tarefa", () => {
    // a 1050: Eletricidade de 5 dias, Cozinha nos dias 4 e 5, rasgos no dia 4 com 2 dias de espera: precisa de 7 dias
    const M: Micro[] = [{ id: 1, n: "Rasgos", h: 4, dias: 2, area: "Cozinha", dia: 3 }, { id: 2, n: "Tubo", h: 2, area: "Cozinha", dia: 7 }, { id: 3, n: "Quadro", h: 8, area: "Sala" }];
    const t = { dur: 5, areas: [{ nome: "Sala", k: 0, de: 0, dias: 3 }, { nome: "Cozinha", k: 1, de: 3, dias: 2 }] };
    expect(diasPrecisosDasMicro(t, M)).toBe(7);
    expect(diasDasMicro(t, M).get(2)).toBe(4);
    expect(diasDasMicro({ ...t, dur: 7 }, M).get(2)).toBe(6);
    expect(diasPrecisosDasMicro({ dur: 3 }, L([8, 8, 8]))).toBeLessThanOrEqual(3);
  });
  it("a divisão estica até ao fim da espera", async () => {
    const { diasDasAreas } = await import("./casa/areasDaTarefa");
    const M: Micro[] = [{ id: 1, n: "Rasgos", h: 4, dias: 2, area: "Cozinha", dia: 3 }, { id: 2, n: "Tubo", h: 2, area: "Cozinha" }];
    const t = { h: 6, dur: 11, areas: [{ nome: "Cozinha", k: 0, de: 3, dias: 2 }], micro: M } as unknown as Tarefa;
    const [a] = diasDasAreas(t, []);
    expect(a.de).toBe(3);
    expect(a.dias).toBe(4);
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
