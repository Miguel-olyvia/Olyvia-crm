import { describe, expect, it } from "vitest";
import { porAvaliar, type ServicoPorAvaliar } from "./regrasAvaliar";

const AGORA = Date.parse("2026-12-23T12:00:00Z"), ha = (dias: number) => new Date(AGORA - dias * 864e5).toISOString();
const s = (id: string, x: Partial<ServicoPorAvaliar> = {}): ServicoPorAvaliar => ({ id, edificio_id: "e", titulo: id, origem: "rotina", checkout_em: ha(1), avaliada_em: null, ...x });
const ids = (l: ServicoPorAvaliar[], deixados: string[] = []) => porAvaliar(l, new Set(deixados), AGORA).map((x) => x.id);

describe("a que serviços se pergunta «Como correu?»", () => {
  it("pergunta por tudo o que o cliente pediu, do mais recente para o mais antigo", () => {
    expect(ids([s("a", { origem: "avaria", checkout_em: ha(5) }), s("b", { origem: "pedido" }), s("r")])).toEqual(["b", "a"]);
  });
  it("de rotinas pergunta só por uma, a última", () => expect(ids([s("a", { checkout_em: ha(3) }), s("b")])).toEqual(["b"]));
  it("não volta a perguntar por rotinas na mesma semana", () => {
    expect(ids([s("a", { avaliada_em: ha(2) }), s("b")])).toEqual([]);
    expect(ids([s("a", { avaliada_em: ha(8), checkout_em: ha(9) }), s("b")])).toEqual(["b"]);
  });
  it("«Agora não» cala as rotinas da semana, mas não um pedido do cliente", () => {
    expect(ids([s("a"), s("b", { checkout_em: ha(2) })], ["a"])).toEqual([]);
    expect(ids([s("a"), s("p", { origem: "pedido" })], ["a"])).toEqual(["p"]);
  });
  it("o que já passou de duas semanas ou já tem estrelas fica de fora", () => {
    expect(ids([s("a", { origem: "pedido", checkout_em: ha(15) }), s("b", { origem: "avaria", avaliada_em: ha(0) })])).toEqual([]);
  });
});
