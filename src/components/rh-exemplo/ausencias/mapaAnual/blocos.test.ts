// Os blocos do mapa de férias anual: um por pedido e estado, com os dias não úteis do meio lá dentro.
import { describe, expect, it } from "vitest";
import type { AusenciaDia } from "@/components/rh-exemplo/tiposAusencias";
import { diaDoAno, juntarEmBlocos, juntarIguais, maisPerto } from "./blocos";

type Dia = Pick<AusenciaDia, "pessoa_id" | "pedido_id" | "tipo_id" | "data" | "estado" | "fraccao_dia">;
const d = (data: string, pedido_id = "p1", estado: AusenciaDia["estado"] = "aprovado", fraccao_dia = 1): Dia =>
  ({ pessoa_id: "ana", pedido_id, tipo_id: "tf", data, estado, fraccao_dia });

// 2027: 07/08 e 08/08 são sábado e domingo; 15/08 (domingo) e 16/08 é segunda. Feriado de teste: 10/08 (terça).
const FERIADO = "2027-08-10";
const naoUtil = (data: string) => {
  const dia = new Date(`${data}T12:00:00Z`).getUTCDay();
  return dia === 0 || dia === 6 || data === FERIADO;
};

describe("juntarEmBlocos", () => {
  it("dias seguidos do mesmo pedido são um só bloco", () => {
    const blocos = juntarEmBlocos([d("2027-08-03"), d("2027-08-02"), d("2027-08-04")], naoUtil);
    expect(blocos).toHaveLength(1);
    expect(blocos[0]).toMatchObject({ pedidoId: "p1", estado: "aprovado", inicio: "2027-08-02", fim: "2027-08-04", diasUteis: 3 });
  });

  it("o fim de semana e o feriado no meio do pedido não partem o bloco", () => {
    // Sexta 06/08, (sáb, dom), segunda 09/08, (feriado terça 10/08), quarta 11/08.
    const blocos = juntarEmBlocos([d("2027-08-06"), d("2027-08-09"), d("2027-08-11")], naoUtil);
    expect(blocos).toHaveLength(1);
    expect(blocos[0]).toMatchObject({ inicio: "2027-08-06", fim: "2027-08-11", diasUteis: 3 });
  });

  it("os dias não úteis marcados não contam nem começam ou acabam um bloco", () => {
    const blocos = juntarEmBlocos([d("2027-08-06"), d("2027-08-07"), d("2027-08-08"), d("2027-08-09")], naoUtil);
    expect(blocos).toHaveLength(1);
    expect(blocos[0]).toMatchObject({ inicio: "2027-08-06", fim: "2027-08-09", diasUteis: 2, datas: ["2027-08-06", "2027-08-09"] });
    expect(juntarEmBlocos([d("2027-08-07"), d("2027-08-08")], naoUtil)).toEqual([]);
  });

  it("um dia útil em falta parte o pedido em dois blocos", () => {
    const blocos = juntarEmBlocos([d("2027-08-02"), d("2027-08-04")], naoUtil);
    expect(blocos.map((b) => [b.inicio, b.fim])).toEqual([["2027-08-02", "2027-08-02"], ["2027-08-04", "2027-08-04"]]);
    expect(new Set(blocos.map((b) => b.chave)).size).toBe(2);
  });

  it("pedidos diferentes, ou estados diferentes, ficam em blocos separados mesmo que encostados", () => {
    const blocos = juntarEmBlocos([d("2027-08-02", "p1"), d("2027-08-03", "p2"), d("2027-08-04", "p2", "pendente")], naoUtil);
    expect(blocos.map((b) => `${b.pedidoId}:${b.estado}:${b.inicio}`)).toEqual([
      "p1:aprovado:2027-08-02",
      "p2:aprovado:2027-08-03",
      "p2:pendente:2027-08-04",
    ]);
  });

  it("meios dias somam a fração; recusados e cancelados não aparecem", () => {
    const blocos = juntarEmBlocos([d("2027-08-02", "p1", "aprovado", 0.5), d("2027-08-03"), d("2027-08-04", "p1", "recusado"), d("2027-08-05", "p1", "cancelado")], naoUtil);
    expect(blocos).toHaveLength(1);
    expect(blocos[0]?.diasUteis).toBe(1.5);
    expect(blocos[0]?.fim).toBe("2027-08-03");
  });
});

describe("juntarIguais", () => {
  it("junta dias seguidos com o mesmo valor e corta nos dias sem valor", () => {
    const valores: Record<string, number> = { a: 1, b: 1, c: 2, e: 2 };
    const trocos = juntarIguais(["a", "b", "c", "d", "e"], (x) => valores[x], (x, y) => x === y);
    expect(trocos).toEqual([
      { inicio: "a", fim: "b", valor: 1 },
      { inicio: "c", fim: "c", valor: 2 },
      { inicio: "e", fim: "e", valor: 2 },
    ]);
  });
});

describe("navegação", () => {
  it("diaDoAno conta a partir de 1 de janeiro", () => {
    expect(diaDoAno("2027-01-01")).toBe(0);
    expect(diaDoAno("2027-12-31")).toBe(364);
    expect(diaDoAno("2028-12-31")).toBe(365);
  });

  it("maisPerto escolhe o bloco com o centro mais próximo", () => {
    const [jan, ago, dez] = juntarEmBlocos([d("2027-01-04", "a"), d("2027-08-02", "b"), d("2027-12-01", "c")], naoUtil);
    const [ref] = juntarEmBlocos([d("2027-07-01", "x")], naoUtil);
    expect(maisPerto([jan!, ago!, dez!], ref!)?.pedidoId).toBe("b");
    expect(maisPerto([], ref!)).toBeUndefined();
  });
});
