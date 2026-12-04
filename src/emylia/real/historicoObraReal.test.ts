// 04/12: o histórico do plano saiu do estado da obra (ops_obra_historico); o ecrã junta o da base com o que tem.
import { describe, expect, it } from "vitest";
import { juntarHistorico } from "./historicoObraReal";
import type { Alteracao } from "../historicoPlano";

const alt = (q: string, acao = "x", quem = "Gestor"): Alteracao => ({ q, quem, acao, estado: "aprovado", dia: 0, mudancas: [] });

describe("juntarHistorico", () => {
  it("junta o da base com o do ecrã, sem repetidas (as chaves por outra ordem contam como a mesma), pela hora", () => {
    const base = [alt("2026-11-27T10:00:00.000Z"), alt("2026-11-28T10:00:00.000Z")];
    // a mesma entrada com as chaves por outra ordem (como a base jsonb as devolve) e uma nova, ainda por gravar
    const repetida = { mudancas: [], dia: 0, estado: "aprovado", acao: "x", quem: "Gestor", q: "2026-11-28T10:00:00.000Z" } as Alteracao;
    const nova = alt("2026-12-04T09:00:00.000Z", "trocar");
    const l = juntarHistorico(base, [repetida, nova]);
    expect(l.map((a) => a.q)).toEqual(["2026-11-27T10:00:00.000Z", "2026-11-28T10:00:00.000Z", "2026-12-04T09:00:00.000Z"]);
  });
  it("sem base fica o do ecrã; duas na mesma hora ficam pela ordem de chegada", () => {
    const a = alt("2026-12-01T10:00:00.000Z", "a"), b = alt("2026-12-01T10:00:00.000Z", "b");
    expect(juntarHistorico([], [a, b]).map((x) => x.acao)).toEqual(["a", "b"]);
  });
});
