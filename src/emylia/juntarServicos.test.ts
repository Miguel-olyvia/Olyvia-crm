import { describe, expect, it } from "vitest";
import { arrumarJuntas, gruposParaJuntar, juntarRepetidos, juntarServicos, juntasPorArrumar, repetidosParaJuntar } from "./juntarServicos";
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

describe("como na Schroeder (8/12)", () => {
  const dem = (nome: string, x: Partial<Tarefa> = {}) => t(nome, { sk: "Servente · demolição", fase: 1, ...x });
  it("as demolições juntam-se numa «Demolição e remoção»; a de parede (sem divisão) vai como microtarefa; a preparação fica à parte", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [
      dem("Preparação da obra", { nomeObra: "Preparação e proteção", dia: 0 }),
      dem("Mão de Obra Demolição de parede m2", { dia: 27, h: 0.72 }),
      dem("MO Modelo Remodelação Completa - Cozinha · demolição e remoção", { dia: 29, h: 1 }),
    ] } as unknown as Plano;
    const G = gruposParaJuntar(p);
    expect(G).toEqual([[1, 2]]);
    const e = p.tasks[juntarServicos(p, G[0], S, tirar)!];
    expect(p.tasks).toHaveLength(2);
    expect(e.nomeObra).toBe("Demolição e remoção");
    expect(e.areas?.map((a) => a.nome)).toEqual(["Cozinha"]);
    expect(e.micro?.filter((m) => !m.area).map((m) => m.n)).toHaveLength(1);
    expect(p.tasks[0].nomeObra).toBe("Preparação e proteção");
  });
  it("duas demolições da mesma divisão (duas casas de banho iguais no contrato) ficam em duas divisões", () => {
    const n = "MO Modelo Remodelação Completa - Casa de Banho Comum · demolição e remoção";
    const p = { estado: "aprovado", dia: 0, tasks: [dem(n, { dia: 42, h: 9.65 }), dem(n, { dia: 43, dur: 3, h: 15.65 })] } as unknown as Plano;
    const e = p.tasks[juntarServicos(p, gruposParaJuntar(p)[0], S, tirar)!];
    expect(e.areas?.map((a) => [a.nome, a.h])).toEqual([["Casa de banho comum", 9.65], ["Casa de banho comum 2", 15.65]]);
    expect(e.dur).toBe(4);
  });
  it("dois serviços com o mesmo nome na mesma divisão (9/12, 1057) ficam na mesma divisão", () => {
    const n = "Instalação de Revestimento m2 - Casa de banho social · Instalação de Revestimento m2";
    const p = { estado: "aprovado", dia: 0, tasks: [dem(n, { dia: 42, h: 4 }), dem(n, { dia: 43, h: 3 })] } as unknown as Plano;
    const e = p.tasks[juntarServicos(p, [0, 1], S, tirar)!];
    expect(e.areas?.map((a) => [a.nome, a.h])).toEqual([["Casa de banho social", 7]]);
  });
  it("demolições sem divisão no nome também se juntam", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [dem("Demolição de parede", { dia: 0 }), dem("Demolição de pavimento", { dia: 2 })] } as unknown as Plano;
    expect(gruposParaJuntar(p)).toEqual([[0, 1]]);
  });
  it("o mesmo serviço repetido fica numa tarefa (×2), com as horas e os dias somados", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [
      t("Instalação de Ventaxia WC", { dia: 67, h: 2, micro: [{ id: 1, n: "Furar", h: 1 }, { id: 2, n: "Ligar", h: 1 }], microMao: true }),
      t("Pintura", { sk: "Pintor", dia: 70, deps: [2] }),
      t("Instalação de Ventaxia WC", { dia: 68, h: 2 }),
    ] } as unknown as Plano;
    const G = repetidosParaJuntar(p);
    expect(G).toEqual([[0, 2]]);
    const ti = juntarRepetidos(p, G[0], S, tirar)!;
    const e = p.tasks[ti];
    expect(p.tasks).toHaveLength(2);
    expect(e.nomeObra).toBe("Instalação de Ventaxia WC (×2)");
    // dura o que tem (4 h = 1 dia), como «Arrumar»: não fica sugerida para arrumar
    expect([e.h, e.dur, e.dia]).toEqual([4, 1, 67]);
    expect(juntasPorArrumar(p)).toEqual([]);
    expect(e.micro?.map((m) => [m.n, m.h])).toEqual([["Furar", 2], ["Ligar", 2]]);
    expect(p.tasks.find((x) => x.nome === "Pintura")?.deps).toEqual([ti]);
    expect(repetidosParaJuntar(p)).toEqual([]);
  });
});
