import { describe, expect, it } from "vitest";
import { destinoInicioBeta } from "./InicioBeta";

describe("destinoInicioBeta", () => {
  it("a Mudelar (sem linhas de módulos) fica no «Hoje»", () => {
    expect(destinoInicioBeta({})).toBeNull();
    expect(destinoInicioBeta(null)).toBeNull();
    expect(destinoInicioBeta(undefined)).toBeNull();
  });
  it("as empresas BMG do Rafael (bmg_edificios, sem os módulos novos) ficam no «Hoje»", () => {
    expect(destinoInicioBeta({ bmg_edificios: true, crm: false })).toBeNull();
  });
  it("a BMG Services Beta abre no «Hoje» dela", () => {
    expect(destinoInicioBeta({ bmg_overview: true, bmg_crm: true, bmg_tecnicos: true })).toBe("/home");
  });
  it("uma subempresa Beta abre na Agenda", () => {
    expect(destinoInicioBeta({ bmg_overview: true, bmg_crm: false, bmg_tecnicos: true, bmg_edificios_trabalho: true })).toBe("/bmg/agenda");
  });
  it("o agrupador BMLar Beta (tudo desligado) fica no «Hoje»", () => {
    expect(destinoInicioBeta({ bmg_overview: false, bmg_crm: false, bmg_tecnicos: false })).toBeNull();
  });
  it("uma empresa só com o RH (a BMInvest) abre nas pessoas", () => {
    expect(destinoInicioBeta({ bmg_overview: false, bmg_crm: false, bmg_rh: true })).toBe("/rh-exemplo/pessoas");
  });
  it("com o Overview ligado mas sem Pedidos nem Agenda, não manda para lado nenhum", () => {
    expect(destinoInicioBeta({ bmg_overview: true })).toBeNull();
  });
});
