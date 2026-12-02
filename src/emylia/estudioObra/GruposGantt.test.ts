import { describe, expect, it } from "vitest";
import { familiaDe, gruposDaFase, nomeNoGrupo } from "./GruposGantt";
import type { Tarefa } from "../motor";

const t = (nome: string, sk: string): Tarefa => ({ nome, sk, svcs: [], dia: 0, dur: 1, h: 4, tec: null, fase: 2, mats: [] } as Tarefa);

describe("os serviços do mesmo ofício numa linha (2/12)", () => {
  it("junta os seguidos do mesmo ofício e dá-lhes o nome da família", () => {
    const tasks = [t("MO Modelo Remodelação Completa - Casa de banho comum · eletricidade", "Eletricista"), t("MO Modelo Remodelação Completa - Cozinha · eletricidade", "Eletricista"),
      t("Mão de Obra Eletricista v/hora", "Eletricista"), t("Mão de Obra - Deslocação de Ponto de Esgoto", "Canalizador")];
    const G = gruposDaFase({ tasks }, [0, 1, 2, 3]);
    expect(G).toHaveLength(1);
    expect([G[0].s, G[0].e]).toEqual([0, 2]);
    expect(familiaDe("Eletricista")).toBe("Eletricidade");
    expect(nomeNoGrupo({ tasks }, tasks[1])).toBe("Cozinha");
    expect(nomeNoGrupo({ tasks }, tasks[2])).toBe("Horas de eletricista (do contrato)");
  });
});
