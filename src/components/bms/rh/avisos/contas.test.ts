import { describe, expect, it } from "vitest";
import { contarPendentes, emailsDoTexto, frasesDosPendentes, horasPorCliente, minimoDoCargo, salarioNoDia, SEM_CLIENTE } from "./contas";

const LOCAIS = new Map([["l1", "Aurora"], ["l2", "Boreal"]]);
describe("horas por cliente", () => {
  it("separa o normal do extra e reparte o extra pelas horas do dia", () => {
    const r = horasPorCliente([{ pessoa_id: "p", data: "2027-01-04", local_id: "l1", minutos: 360 }, { pessoa_id: "p", data: "2027-01-04", local_id: "l2", minutos: 180 }], [{ pessoa_id: "p", data: "2027-01-04", minutos: 60 }], [], LOCAIS);
    expect(r).toEqual([
      { cliente: "Aurora", normal: 320, extra: 40, pessoas: [{ pessoa_id: "p", normal: 320, extra: 40 }] },
      { cliente: "Boreal", normal: 160, extra: 20, pessoas: [{ pessoa_id: "p", normal: 160, extra: 20 }] },
    ]);
  });
  it("sem local de cliente, usa as visitas e nunca passa as horas do ponto", () => {
    const r = horasPorCliente([{ pessoa_id: "p", data: "2027-01-04", local_id: null, minutos: 480 }], [], [{ pessoa_id: "p", data: "2027-01-04", cliente: "Aurora", minutos: 300 }, { pessoa_id: "p", data: "2027-01-04", cliente: "Boreal", minutos: 300 }], LOCAIS);
    expect(r.map((x) => [x.cliente, x.normal])).toEqual([["Aurora", 300], ["Boreal", 180]]);
  });
  it("horas extra sem ponto nesse dia não desaparecem", () => {
    expect(horasPorCliente([], [{ pessoa_id: "p", data: "2027-01-04", minutos: 90 }], [], LOCAIS)).toEqual([{ cliente: SEM_CLIENTE, normal: 0, extra: 90, pessoas: [{ pessoa_id: "p", normal: 0, extra: 90 }] }]);
  });
});
describe("salários", () => {
  it("usa o período do dia e o mínimo proporcional às horas", () => {
    const p = [{ cargo_id: "c", salario_base: 900, periodicidade: "mensal", valido_de: "2026-01-01", valido_ate: "2026-12-31" }, { cargo_id: "c", salario_base: 950, periodicidade: "mensal", valido_de: "2027-01-01", valido_ate: null }];
    expect(salarioNoDia(p, "c", "2026-12-29")?.salario_base).toBe(900);
    expect(salarioNoDia(p, "c", "2027-01-02")?.salario_base).toBe(950);
    expect(minimoDoCargo(1000, 20)).toBe(500);
    expect(minimoDoCargo(1000, null)).toBe(1000);
    expect(minimoDoCargo(null, 40)).toBeNull();
  });
});

describe("o que falta decidir antes de fechar o mês", () => {
  it("conta só os dias do período", () => {
    const itens = [{ tipo: "alerta", data: "2026-12-05" }, { tipo: "alerta", data: "2026-11-30" }, { tipo: "hora_extra", data: "2026-12-31" }];
    expect(frasesDosPendentes({ ...contarPendentes(itens, "2026-12-01", "2026-12-31"), ausencia: 2 })).toEqual(["1 dia com o ponto por esclarecer", "1 hora extra por decidir", "2 pedidos de ausência por decidir"]);
    expect(frasesDosPendentes({ ...contarPendentes([], "2026-12-01", "2026-12-31"), ausencia: 0 })).toEqual([]);
  });
  it("lê os emails de um texto e aponta os maus", () => {
    expect(emailsDoTexto("A@b.pt, a@b.pt\nmau@, c@d.pt")).toEqual({ emails: ["a@b.pt", "c@d.pt"], maus: ["mau@"] });
  });
});
