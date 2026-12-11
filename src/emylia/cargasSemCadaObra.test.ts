// 11/12 (desempenho, Operações): cargasSemCadaObra tem de dar, obra a obra, o mesmo que cargaDosTecnicos(S, obra).
import { afterEach, describe, expect, it } from "vitest";
import { cargaDosTecnicos, cargasSemCadaObra, definirAgendaExtra, Ocupacao, type CargaTecnicos } from "./preparacaoObra";
import { TECS, seed, type Plano } from "./motor";

const planoDe = (estado: Plano["estado"], inicio: string, tasks: Plano["tasks"]): Plano => ({ tasks, estado, dia: 0, origem: "orcamento", inicio });
const tarefa = (tec: string, dia: number, dur: number, h: number, nome = "Tarefa"): Plano["tasks"][number] => ({ nome, svcs: [], dia, dur, sk: TECS[0].sk, h, tec });

/** A carga sem a ordem das chaves (os mapas podem vir por outra ordem; os itens de cada dia têm de vir pela mesma). */
const normal = (c: CargaTecnicos) => [...c].sort(([a], [b]) => a.localeCompare(b))
  .map(([id, m]) => [id, [...m].sort(([a], [b]) => a.localeCompare(b)).map(([iso, d]) => [iso, d.h, d.itens.map((x) => [x.h, x.nome, x.tarefa, x.negocio?.id ?? null])])]);

afterEach(() => definirAgendaExtra(null));

describe("a carga dos técnicos fora de cada obra, para todas as obras de uma vez", () => {
  it("dá o mesmo que cargaDosTecnicos(S, obra) para cada obra, com obras que partilham técnicos e dias", () => {
    const S = seed();
    const obras = S.deals.filter((x) => x.obra).slice(0, 4);
    expect(obras.length).toBeGreaterThanOrEqual(3);
    const [A, B] = [TECS[0].id, TECS[1].id];
    obras[0].obra.plano = planoDe("aprovado", "2027-03-01", [tarefa(A, 0, 3, 24), tarefa(B, 1, 2, 4)]);
    obras[1].obra.plano = planoDe("em curso", "2027-03-02", [tarefa(A, 0, 2, 3), tarefa(B, 0, 1, 8)]);
    obras[2].obra.plano = planoDe("aprovado", "2027-03-01", [tarefa(A, 2, 2, 1.5)]);
    if (obras[3]) obras[3].obra.plano = planoDe("por aprovar", "2027-03-01", [tarefa(A, 0, 5, 40)]); // não ocupa
    definirAgendaExtra([
      { tec: A, data: "2027-03-01", h: 2, nome: "Visita", tarefa: "Visita" },
      { tec: B, data: "2027-03-02", h: 8, nome: "Obra de um negócio carregado", tarefa: "Pintura", negocio: obras[1].id },
      { tec: B, data: "2027-03-03", h: 3, nome: "Obra fora", tarefa: "Pintura", negocio: 999999 },
    ]);
    const semObra = cargasSemCadaObra(S);
    // o caso não é vazio: as obras partilham dias do mesmo técnico
    expect(cargaDosTecnicos(S, obras[2].id).get(A)?.get("2027-03-02")?.itens.length).toBe(2);
    for (const d of S.deals) {
      expect(normal(semObra(d.id))).toEqual(normal(cargaDosTecnicos(S, d.id)));
      // os dias cheios (o que os alertas e os agentes leem) também
      const a = new Ocupacao(semObra(d.id)), b = new Ocupacao(cargaDosTecnicos(S, d.id));
      for (const id of new Set([...a.keys(), ...b.keys()])) expect([...(a.get(id) ?? [])].sort()).toEqual([...(b.get(id) ?? [])].sort());
    }
  });

  it("uma obra que não entra na carga recebe a carga de todas", () => {
    const S = seed();
    const [d1, d2] = S.deals.filter((x) => x.obra);
    d1.obra.plano = planoDe("aprovado", "2027-03-01", [tarefa(TECS[0].id, 0, 2, 16)]);
    expect(normal(cargasSemCadaObra(S)(d2.id))).toEqual(normal(cargaDosTecnicos(S, d2.id)));
    expect(cargasSemCadaObra(S)(d1.id).get(TECS[0].id)).toEqual(cargaDosTecnicos(S, d1.id).get(TECS[0].id));
  });
});
