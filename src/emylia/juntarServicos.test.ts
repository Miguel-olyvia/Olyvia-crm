import { describe, expect, it } from "vitest";
import { arrumarJuntas, gruposParaJuntar, juntarServicos, juntasPorArrumar } from "./juntarServicos";
import type { Estado, Plano, Tarefa } from "./motor";

const t = (nome: string, x: Partial<Tarefa> = {}): Tarefa => ({ nome, sk: "Eletricista", svcs: [nome], dia: 0, dur: 1, h: 8, tec: "pb", fase: 2, mats: [], ...x } as Tarefa);
const S = { svc: {}, deals: [] } as unknown as Estado;
const tirar = (p: Plano, i: number) => { p.tasks.splice(i, 1); for (const x of p.tasks) if (x.deps) x.deps = x.deps.filter((j) => j !== i).map((j) => (j > i ? j - 1 : j)); return true; };

describe("juntar os serviços por divisões (2/12)", () => {
  it("as divisões numa tarefa, como a demolição; os sem divisão vão como microtarefas", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [
      t("MO Modelo Remodelação Completa - Casa de banho comum · eletricidade", { dia: 2, dur: 2, h: 10, micro: [{ id: 1, n: "Passar cabos", h: 6 }, { id: 2, n: "Aparelhagem", h: 4 }], microMao: true }),
      t("Canalização", { sk: "Canalizador", dia: 0 }),
      t("MO Modelo Remodelação Completa - Cozinha · eletricidade", { dia: 4, dur: 2, h: 12, micro: [{ id: 1, n: "Passar cabos", h: 8 }, { id: 2, n: "Aparelhagem", h: 4 }], microMao: true }),
      t("Mão de Obra Eletricista v/hora", { dia: 6, h: 5, micro: [{ id: 1, n: "Ligações", h: 5 }], microMao: true }),
      t("Pintura", { sk: "Pintor", fase: 4, dia: 9, deps: [3] }),
    ] } as unknown as Plano;
    const G = gruposParaJuntar(p);
    expect(G).toEqual([[0, 2, 3]]);
    const ti = juntarServicos(p, G[0], S, tirar)!;
    const e = p.tasks[ti];
    expect(p.tasks).toHaveLength(3);
    expect(e.nomeObra).toBe("Eletricidade");
    expect(e.areas?.map((a) => [a.nome, a.h, a.de, a.dias])).toEqual([["Casa de banho comum", 10, 0, 2], ["Cozinha", 12, 2, 2]]);
    expect(e.h).toBe(27);
    expect(e.dia).toBe(2);
    expect(e.micro?.filter((m) => m.area === "Cozinha").map((m) => m.n)).toEqual(["Passar cabos", "Aparelhagem"]);
    expect(e.micro?.filter((m) => !m.area).map((m) => [m.n, m.h])).toEqual([["Horas de eletricista (do contrato)", 5]]);
    expect(e.juntadas).toHaveLength(3);
    // a pintura esperava pelas horas de eletricista: passa a esperar pela tarefa junta
    expect(p.tasks.find((x) => x.nome === "Pintura")?.deps).toEqual([ti]);
    expect(gruposParaJuntar(p)).toEqual([]);
  });
  it("a montagem das divisões chama-se «Móveis» (1050)", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [
      t("MO Modelo Remodelação Completa - Casa de banho comum · montagem", { sk: "Montador", fase: 4, dia: 0 }),
      t("MO Modelo Remodelação Completa - Cozinha · montagem de móveis", { sk: "Montador", fase: 4, dia: 1 }),
    ] } as unknown as Plano;
    const e = p.tasks[juntarServicos(p, gruposParaJuntar(p)[0], S, tirar)!];
    expect(e.nomeObra).toBe("Móveis");
  });
  it("a junta dura o que os serviços duravam com o técnico, não do primeiro ao último (1050: +21 dias)", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [
      t("MO Modelo Remodelação Completa - Casa de banho comum · eletricidade", { dia: 0, dur: 2, h: 16 }),
      t("MO Modelo Remodelação Completa - Cozinha · eletricidade", { dia: 12, dur: 2, h: 16 }),
      t("Quadro elétrico", { dia: 20, dur: 1, h: 8 }),
    ] } as unknown as Plano;
    const e = p.tasks[juntarServicos(p, gruposParaJuntar(p)[0], S, tirar)!];
    expect(e.dur).toBe(5);
    expect(e.areas?.map((a) => [a.nome, a.de, a.dias])).toEqual([["Casa de banho comum", 0, 2], ["Cozinha", 2, 2]]);
    expect(juntasPorArrumar(p)).toEqual([]);
    // uma junta de antes (de 0 a 21) arruma-se: 2 + 2 dias das divisões e 1 do quadro
    e.dur = 21; e.areas![1].de = 12;
    expect(juntasPorArrumar(p)).toEqual([0]);
    expect(arrumarJuntas(p)).toEqual([0]);
    expect(e.dur).toBe(5);
    expect(e.areas![1].de).toBe(2);
  });
});
