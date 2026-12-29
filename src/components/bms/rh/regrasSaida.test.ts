import { describe, expect, it } from "vitest";
import { avisoExigido, compensacao, inicioDasFeriasFinais, mesesCompletos, notaDaSaida, type ContratoDaSaida } from "./regrasSaida";

const c = (p: Partial<ContratoDaSaida> = {}): ContratoDaSaida => ({ tipoContrato: "sem_termo", dataInicio: "2025-01-01", antiguidade: null, dataFim: null, experimentalAte: null, ...p });

describe("saída de uma pessoa", () => {
  it("quem trabalha sem termo dá 30 dias até 2 anos e 60 depois", () => {
    expect(avisoExigido("pessoa", c(), "2026-12-29")).toBe(30);
    expect(avisoExigido("pessoa", c(), "2027-01-01")).toBe(30);
    expect(avisoExigido("pessoa", c({ dataInicio: "2023-01-01" }), "2026-12-29")).toBe(60);
    expect(avisoExigido("pessoa", c({ antiguidade: "2020-01-01" }), "2026-12-29")).toBe(60);
  });
  it("a termo dá 15 dias em contratos curtos e 30 a partir de 6 meses", () => {
    expect(avisoExigido("pessoa", c({ tipoContrato: "termo_certo", dataInicio: "2026-10-01", dataFim: "2026-12-31" }), "2026-12-01")).toBe(15);
    expect(avisoExigido("pessoa", c({ tipoContrato: "termo_certo", dataInicio: "2026-07-01", dataFim: "2026-12-31" }), "2026-12-01")).toBe(30);
  });
  it("no período experimental quem trabalha sai sem aviso, e a empresa avisa conforme o tempo", () => {
    const x = c({ dataInicio: "2026-09-01", experimentalAte: "2027-02-27" });
    expect(avisoExigido("pessoa", x, "2026-12-01")).toBe(0);
    expect(avisoExigido("empresa", x, "2026-09-30")).toBe(0);
    expect(avisoExigido("empresa", x, "2026-12-01")).toBe(7);
    expect(avisoExigido("empresa", x, "2027-01-10")).toBe(30);
  });
  it("a empresa segue a tabela da antiguidade, e o termo certo pede 15 dias", () => {
    expect(avisoExigido("empresa", c({ dataInicio: "2026-05-01" }), "2026-12-01")).toBe(15);
    expect(avisoExigido("empresa", c({ dataInicio: "2023-05-01" }), "2026-12-01")).toBe(30);
    expect(avisoExigido("empresa", c({ dataInicio: "2020-05-01" }), "2026-12-01")).toBe(60);
    expect(avisoExigido("empresa", c({ dataInicio: "2010-05-01" }), "2026-12-01")).toBe(75);
    expect(avisoExigido("termo", c({ tipoContrato: "termo_certo", dataFim: "2026-12-31" }), "2026-12-01")).toBe(15);
    expect(avisoExigido("acordo", c(), "2026-12-01")).toBe(0);
  });
  it("conta meses completos", () => {
    expect(mesesCompletos("2026-01-31", "2026-02-28")).toBe(0);
    expect(mesesCompletos("2026-01-15", "2026-07-15")).toBe(6);
  });
  it("só dá valor à compensação com os dias confirmados", () => {
    expect(compensacao(null, 1200, "2026-01-01", "2026-12-31")).toBeNull();
    expect(compensacao(24, 1200, "2026-01-01", "2026-12-31")).toBe(960);
  });
  it("marca as férias mesmo antes de sair, saltando fins de semana e feriados", () => {
    expect(inicioDasFeriasFinais("2026-12-18", 5)).toBe("2026-12-14");
    expect(inicioDasFeriasFinais("2026-12-11", 5, new Set(["2026-12-08"]))).toBe("2026-12-04");
    expect(inicioDasFeriasFinais("2026-12-11", 0)).toBeNull();
  });
  it("diz à contabilidade a iniciativa, o motivo e o aviso", () => {
    expect(notaDaSaida({ pessoa_id: "x", iniciativa: "pessoa", motivo: "Novo emprego", data_fim: "2026-12-31", aviso_exigido_dias: 30, aviso_dado_dias: 10 }))
      .toBe("por iniciativa da pessoa, Novo emprego, aviso prévio não cumprido: faltam 20 dias");
  });
});
