import { describe, expect, it } from "vitest";
import { NOME_PREPARACAO, alinharPreparacao, demolicoesSemPreparacao, preparacaoForaDoSitio, separarPreparacao } from "./preparacaoDemolicao";
import { replanear } from "./estudioObra/planoVivo";
import type { Plano, Tarefa } from "./motor";

const tarefa = (x: Partial<Tarefa>): Tarefa => ({ nome: "x", svcs: [], dia: 0, dur: 1, sk: "Equipa", h: 8, tec: "t1", fase: 1, mats: [], ...x } as Tarefa);

describe("a preparação antes da demolição (2/12)", () => {
  it("sai da demolição com as microtarefas de preparação e fica antes dela", () => {
    const dem = tarefa({ nome: "Demolição e remoção", dia: 0, dur: 4, h: 30 });
    const p: Plano = { tasks: [dem, tarefa({ nome: "Canalização", fase: 2, dia: 4 })], estado: "por aprovar", dia: 0 } as Plano;
    const L = [{ id: 1, n: "Delimitação da Zona de Intervenção", h: 1 }, { id: 2, n: "Proteção do Pavimento Existente", h: 2 }, { id: 3, n: "Demolição de paredes", h: 20 },
      { id: 100001, n: "Delimitação da Zona de Intervenção", h: 1, area: "Cozinha" }];
    expect(demolicoesSemPreparacao(p)).toEqual([0]);
    const np = separarPreparacao(p, 0, L)!;
    const P = p.tasks[np];
    expect(P.nome).toBe(NOME_PREPARACAO);
    expect(P.h).toBe(4);
    expect(P.micro?.map((m) => m.n)).toEqual(["Delimitação da Zona de Intervenção", "Proteção do Pavimento Existente"]);
    expect(dem.h).toBe(26);
    expect(dem.micro?.map((m) => m.n)).toEqual(["Demolição de paredes"]);
    expect(dem.dia).toBe(1);
    expect(dem.dur).toBe(3);
    expect(dem.deps).toEqual([np]);
    expect(P.ordem).toBeLessThan(dem.ordem!);
    expect(demolicoesSemPreparacao(p)).toEqual([]);
  });
  it("sem microtarefas de preparação vai a de base; numa demolição começada as datas ficam", () => {
    const dem = tarefa({ nome: "Demolição e remoção", dia: 2, dur: 3, h: 20, exec: { estado: "em curso" } as Tarefa["exec"] });
    const p: Plano = { tasks: [dem], estado: "em curso", dia: 2 } as Plano;
    const P = p.tasks[separarPreparacao(p, 0, [{ id: 1, n: "Demolição de tetos", h: 20 }])!];
    expect(P.h).toBe(3);
    expect(P.micro?.length).toBe(5);
    expect(dem.dia).toBe(2);
    expect(dem.deps).toBeUndefined();
    // fez-se com a demolição: está feita e o replaneamento não a empurra para depois dela
    expect(P.exec?.estado).toBe("feita");
    expect(P.dia).toBe(2);
    const r = replanear(p, new Map(), { adiantar: false });
    expect(r.mudancas.find((m) => m.nome === NOME_PREPARACAO)).toBeUndefined();
  });
  it("a preparação que ficou depois de uma demolição começada volta ao início dela (1050)", () => {
    const dem = tarefa({ nome: "Demolição e remoção", dia: 0, dur: 6, h: 40, exec: { estado: "em curso", horas: 10, fotos: [] } as Tarefa["exec"] });
    const P = tarefa({ nome: NOME_PREPARACAO, dia: 7, dur: 1, h: 6 });
    const p: Plano = { tasks: [dem, P], estado: "em curso", dia: 2 } as Plano;
    expect(preparacaoForaDoSitio(p, 0)).toBe(1);
    expect(alinharPreparacao(p, 0)).toBe(true);
    expect(P.dia).toBe(0);
    expect(P.exec?.estado).toBe("feita");
    expect(P.exec?.horas).toBe(0);
    expect(preparacaoForaDoSitio(p, 0)).toBeNull();
    expect(alinharPreparacao(p, 0)).toBe(false);
  });
});
