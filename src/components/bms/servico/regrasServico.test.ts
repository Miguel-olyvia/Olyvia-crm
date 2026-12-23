import { describe, expect, it } from "vitest";
import { aCorrer, andamento, fraseDoServico, resumoDoPasso, tarefasDoNegocio, type TarefaViva } from "./regrasServico";

const AGORA = new Date("2026-12-23T10:30:00Z"), DIA = "2026-12-23";
const t = (id: string, x: Partial<TarefaViva> = {}): TarefaViva => ({ id, cliente_id: "c", edificio_id: "e", rotina_id: null, servico: "limpeza", titulo: id, estado: "atribuida", inicio_previsto: "2026-12-23T14:00:00Z", duracao_min: 60, tecnico_pessoa_id: "p", tecnico_nome: "Ana Sousa", checkin_em: null, checkout_em: null, ...x });

describe("o que está a correr", () => {
  it("fica com as tarefas do edifício; sem edifício, com as do cliente", () => {
    const l = [t("a"), t("b", { edificio_id: "x" }), t("c", { cliente_id: "z", edificio_id: "y" })];
    expect(tarefasDoNegocio({ cliente_id: "c", edificio_id: "e" }, l).map((x) => x.id)).toEqual(["a"]);
    expect(tarefasDoNegocio({ cliente_id: "c", edificio_id: null }, l).map((x) => x.id)).toEqual(["a", "b"]);
    expect(tarefasDoNegocio({ cliente_id: null, edificio_id: null }, l)).toEqual([]);
  });
  it("quem está lá agora vem primeiro", () => {
    const r = aCorrer([t("a", { estado: "em_curso", checkin_em: "2026-12-23T10:00:00Z", inicio_previsto: "2026-12-23T10:00:00Z" }), t("b")], AGORA);
    expect(fraseDoServico(r, DIA)).toEqual({ texto: "Ana está lá agora (limpeza)", tom: "ok", vivo: true });
    expect(andamento(r.agora[0]!, AGORA)).toEqual({ min: 30, parte: 0.5, aMais: 0 });
    expect(resumoDoPasso([r])).toBe("1 pessoa no terreno · 0 de 2 feitos hoje");
  });
  it("uma saída esquecida não é gente no terreno", () => {
    const r = aCorrer([t("a", { estado: "em_curso", checkin_em: "2026-12-22T09:00:00Z", inicio_previsto: "2026-12-22T09:00:00Z" })], AGORA);
    expect([r.agora.length, r.porFechar.map((x) => x.id), fraseDoServico(r, DIA)?.texto]).toEqual([0, ["a"], "Falta marcar a saída de um trabalho"]);
    expect(resumoDoPasso([r])).toBe("");
  });
  it("o que passou da hora está em atraso e não aparece também a seguir", () => {
    const r = aCorrer([t("a", { inicio_previsto: "2026-12-22T09:00:00Z" }), t("b", { estado: "por_atribuir", tecnico_pessoa_id: null, tecnico_nome: null })], AGORA);
    expect([r.atrasadas.map((x) => x.id), r.aSeguir.map((x) => x.id), r.semTecnico.map((x) => x.id)]).toEqual([["a"], ["b"], ["b"]]);
    expect(fraseDoServico(r, DIA)?.texto).toBe("1 trabalho em atraso");
  });
  it("diz o que vem a seguir, na hora de Lisboa", () => {
    expect(fraseDoServico(aCorrer([t("a")], AGORA), DIA)?.texto).toBe("A seguir: limpeza, hoje às 14:00");
    expect(fraseDoServico(aCorrer([t("a", { inicio_previsto: "2026-12-24T07:00:00Z", servico: "concierge" })], AGORA), DIA)?.texto).toBe("A seguir: front desk, amanhã às 07:00");
    expect(fraseDoServico(aCorrer([t("a", { estado: "concluida", inicio_previsto: "2026-12-23T07:00:00Z" })], AGORA), DIA)?.texto).toBe("O trabalho de hoje está feito");
    expect(fraseDoServico(aCorrer([t("a", { estado: "cancelada" })], AGORA), DIA)).toBeNull();
  });
});
