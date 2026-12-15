// A conta das sobreposições do mapa de férias anual: pessoas DISTINTAS por dia e por centro, aprovado + por decidir.
import { describe, expect, it } from "vitest";
import {
  contarForaPorDia,
  diasComSobreposicao,
  eSobreposicao,
  sobreposicaoDependeDePedidos,
  type MarcaDoDia,
} from "./sobreposicoes";

const CENTRO: Record<string, string | null> = { ana: "sede", rui: "sede", eva: "porto", ze: null };
const grupoDe = (id: string) => CENTRO[id] ?? null;
const m = (pessoa_id: string, data: string, estado: MarcaDoDia["estado"] = "aprovado"): MarcaDoDia => ({ pessoa_id, data, estado });

describe("contarForaPorDia", () => {
  it("conta pessoas distintas por dia e por centro", () => {
    const c = contarForaPorDia([m("ana", "2027-08-02"), m("rui", "2027-08-02"), m("eva", "2027-08-02")], grupoDe);
    expect(c.get("sede")?.get("2027-08-02")).toEqual({ total: 2, porDecidir: 0 });
    expect(c.get("porto")?.get("2027-08-02")).toEqual({ total: 1, porDecidir: 0 });
  });

  it("a mesma pessoa com duas linhas no dia (alteração por decidir) conta uma vez, e conta como aprovada", () => {
    const c = contarForaPorDia([m("ana", "2027-08-02"), m("ana", "2027-08-02", "pendente")], grupoDe);
    expect(c.get("sede")?.get("2027-08-02")).toEqual({ total: 1, porDecidir: 0 });
    expect(eSobreposicao(c.get("sede")?.get("2027-08-02"))).toBe(false);
  });

  it("duas linhas por decidir da mesma pessoa contam uma vez, como por decidir", () => {
    const c = contarForaPorDia([m("ana", "2027-08-02", "pendente"), m("ana", "2027-08-02", "pendente")], grupoDe);
    expect(c.get("sede")?.get("2027-08-02")).toEqual({ total: 1, porDecidir: 1 });
  });

  it("recusados e cancelados não contam", () => {
    const c = contarForaPorDia([m("ana", "2027-08-02"), m("rui", "2027-08-02", "recusado"), m("rui", "2027-08-02", "cancelado")], grupoDe);
    expect(c.get("sede")?.get("2027-08-02")?.total).toBe(1);
  });

  it("pessoas sem centro ficam fora da conta", () => {
    const c = contarForaPorDia([m("ze", "2027-08-02"), m("ana", "2027-08-02")], grupoDe);
    expect(c.get("sede")?.get("2027-08-02")?.total).toBe(1);
    expect([...c.keys()]).toEqual(["sede"]);
  });

  it("só os dias que o chamador diz que contam (ex.: dias úteis)", () => {
    const c = contarForaPorDia([m("ana", "2027-08-07"), m("rui", "2027-08-07")], grupoDe, (d) => d !== "2027-08-07");
    expect(c.size).toBe(0);
  });
});

describe("destaque", () => {
  it("destaca a partir de 2 pessoas do mesmo centro, e não de pessoas de centros diferentes", () => {
    const c = contarForaPorDia([m("ana", "2027-08-02"), m("eva", "2027-08-02"), m("ana", "2027-08-03"), m("rui", "2027-08-03")], grupoDe);
    expect(diasComSobreposicao(c.get("sede"))).toEqual(["2027-08-03"]);
    expect(diasComSobreposicao(c.get("porto"))).toEqual([]);
  });

  it("diz quando a sobreposição só existe por causa de pedidos por decidir", () => {
    const soPorDecidir = contarForaPorDia([m("ana", "2027-08-02"), m("rui", "2027-08-02", "pendente")], grupoDe).get("sede")?.get("2027-08-02");
    expect(eSobreposicao(soPorDecidir)).toBe(true);
    expect(sobreposicaoDependeDePedidos(soPorDecidir)).toBe(true);
    const aprovada = contarForaPorDia([m("ana", "2027-08-02"), m("rui", "2027-08-02")], grupoDe).get("sede")?.get("2027-08-02");
    expect(sobreposicaoDependeDePedidos(aprovada)).toBe(false);
    expect(sobreposicaoDependeDePedidos(undefined)).toBe(false);
  });
});
