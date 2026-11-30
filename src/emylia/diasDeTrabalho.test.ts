// 30/11 (Rúben): obras que trabalham ao fim de semana ou nos feriados: a regra fica no plano e entra nas contas de dias.
import { describe, expect, it } from "vitest";
import { diaDeTrabalho, diasDaObra, feriadosSaltados, isoDia, type RegraDias } from "./planoObra";
import { acoes, type Negocio } from "./motor";
import { obraDeExemplo } from "./estudioObra/exemploObra";
import { resumoDias } from "./estudioObra/DiasDeTrabalho";

const D = (iso: string) => { const [a, m, d] = iso.split("-").map(Number); return new Date(a, m - 1, d); };
const isos = (L: Date[]) => L.map(isoDia);

describe("os dias de trabalho da obra", () => {
  it("sem regra: só dias úteis (salta o fim de semana e o feriado de 1 de dezembro)", () => {
    expect(isos(diasDaObra(D("2026-11-27"), 3))).toEqual(["2026-11-27", "2026-11-30", "2026-12-02"]);
  });
  it("com sábados: entra o sábado; com feriados: entra o feriado", () => {
    expect(isos(diasDaObra(D("2026-11-27"), 3, { sabados: true }))).toEqual(["2026-11-27", "2026-11-28", "2026-11-30"]);
    expect(isos(diasDaObra(D("2026-11-30"), 2, { feriados: true }))).toEqual(["2026-11-30", "2026-12-01"]);
    expect(feriadosSaltados(diasDaObra(D("2026-11-30"), 3, { feriados: true }))).toEqual([]);
    expect(feriadosSaltados(diasDaObra(D("2026-11-30"), 3)).length).toBe(1);
  });
  it("dias soltos: trabalhar num domingo, parar num dia útil (o 8 é feriado)", () => {
    const r: RegraDias = { extra: ["2026-12-06"], fora: ["2026-12-07"] };
    expect(isos(diasDaObra(D("2026-12-04"), 3, r))).toEqual(["2026-12-04", "2026-12-06", "2026-12-09"]);
  });
  it("«desde»: os sábados só contam a partir desse dia", () => {
    const r: RegraDias = { sabados: true, desde: "2026-12-01" };
    expect(diaDeTrabalho(D("2026-11-28"), r)).toBe(false);
    expect(diaDeTrabalho(D("2026-12-05"), r)).toBe(true);
  });
  it("o gestor liga os sábados no plano (com a obra em curso fica o «desde» de hoje); sem permissão, não", () => {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("comercial");
    A.diasDeTrabalho(d.id, { sabados: true });
    expect(d.obra.plano!.trabalho).toBeUndefined();
    A.role("operacoes");
    A.diasDeTrabalho(d.id, { sabados: true, extra: ["2026-12-06", "x"] });
    const t = (d as Negocio).obra.plano!.trabalho!;
    expect(t.sabados).toBe(true);
    expect(t.extra).toEqual(["2026-12-06"]);
    if (d.obra.plano!.estado === "em curso") expect(t.desde).toBe(isoDia(new Date()));
    expect(d.hist[0].t).toMatch(/dias de trabalho · trabalha aos sábados/);
    A.diasDeTrabalho(d.id, {});
    expect(d.obra.plano!.trabalho).toBeUndefined();
  });
  it("o resumo do botão", () => {
    expect(resumoDias(undefined)).toBe("Só dias úteis");
    expect(resumoDias({ sabados: true, feriados: true })).toBe("+ sábados e feriados");
    expect(resumoDias({ extra: ["2026-12-06"] })).toBe("Dias úteis · 1 dia solto");
  });
});
