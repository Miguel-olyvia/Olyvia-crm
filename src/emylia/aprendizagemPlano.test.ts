import { describe, expect, it } from "vitest";
import { aplicarLicoesPlano, aprenderPlanos } from "./aprendizagemPlano";
import type { Estado, Negocio, Plano, Tarefa } from "./motor";

const t = (nome: string, x: Partial<Tarefa> = {}): Tarefa => ({ nome, sk: "Equipa", svcs: [], dia: 0, dur: 2, h: 16, tec: "a", fase: 1, mats: [], ...x } as Tarefa);
const S = { svc: {}, deals: [] } as unknown as Estado;

describe("a forma do plano aprende-se com as obras (2/12)", () => {
  it("uma obra com a preparação e os serviços juntos: o plano novo já nasce assim", () => {
    const antiga = { id: 1, obra: { plano: { estado: "em curso", dia: 0, tasks: [
      t("Preparação da obra"), t("Demolição e remoção"), t("Eletricidade", { sk: "Eletricista", fase: 2, juntadas: ["a", "b"], areas: [{ nome: "Cozinha", k: 0 }] }),
    ] } } } as unknown as Negocio;
    const L = aprenderPlanos([antiga], S);
    expect(L.filter((x) => x.aplica).map((x) => x.tipo).sort()).toEqual(["juntaServicos", "preparacao"]);
    const p = { estado: "por aprovar", dia: 0, tasks: [
      t("Demolição e remoção", { dur: 4, h: 30 }),
      t("MO Modelo Remodelação Completa - Casa de banho · eletricidade", { sk: "Eletricista", fase: 2, dia: 4 }),
      t("MO Modelo Remodelação Completa - Cozinha · eletricidade", { sk: "Eletricista", fase: 2, dia: 6 }),
    ] } as unknown as Plano;
    expect(aplicarLicoesPlano(p, S, L)).toBe(2);
    expect(p.tasks.map((x) => x.nomeObra ?? x.nome)).toEqual(["Preparação da obra", "Demolição e remoção", "Eletricidade"]);
    expect(p.tasks[0].licoes?.[0]).toMatch(/1 obra/);
    expect(p.tasks[2].areas?.map((a) => a.nome)).toEqual(["Casa de banho", "Cozinha"]);
  });
  it("sem obras, o plano fica como o Catálogo o dá", () => {
    const p = { estado: "por aprovar", dia: 0, tasks: [t("Demolição e remoção")] } as unknown as Plano;
    expect(aplicarLicoesPlano(p, S, aprenderPlanos([], S))).toBe(0);
    expect(p.tasks).toHaveLength(1);
  });
});
