import { describe, expect, it } from "vitest";
import { inicioDaOrdem, momentos, ordemAberta, ordenarAgora, tituloDaOrdem } from "./regrasOrdens";

const manha = new Date("2026-12-22T10:02:10Z"), tarde = new Date("2026-12-22T15:00:00Z");
describe("dar uma ordem", () => {
  it("propõe o que fazer pelo que está escolhido", () => {
    expect(tituloDaOrdem({ nome: "Chiller", tipo: "equipamento", estado: "avaria" })).toBe("Reparar: Chiller");
    expect(tituloDaOrdem({ nome: "Chiller", tipo: "equipamento", estado: "ok" })).toBe("Ver: Chiller");
    expect(tituloDaOrdem({ nome: "Copa", tipo: "espaco", estado: "ok" })).toBe("Limpar: Copa");
    expect(tituloDaOrdem(null)).toBe("");
  });
  it("os momentos: a tarde só se oferece de manhã", () => {
    expect(momentos(manha).map((m) => m.id)).toEqual(["agora", "tarde", "amanha", "outra"]);
    expect(momentos(tarde).map((m) => m.id)).toEqual(["agora", "amanha", "outra"]);
  });
  it("as horas são as de Lisboa, no inverno e no verão", () => {
    expect(inicioDaOrdem("agora", manha, "")).toBe("2026-12-22T10:05:00.000Z");
    expect(inicioDaOrdem("tarde", manha, "")).toBe("2026-12-22T14:00:00.000Z");
    expect(inicioDaOrdem("amanha", new Date("2026-07-01T10:00:00Z"), "")).toBe("2026-07-02T08:00:00.000Z");
    expect(inicioDaOrdem("outra", manha, "2026-07-10T09:30")).toBe("2026-07-10T08:30:00.000Z");
    expect(inicioDaOrdem("outra", manha, "")).toBeNull();
  });
  it("avisa de uma ordem repetida, mas não de uma rotina", () => {
    const t = (x: object) => ({ id: "t", ativo_id: "a", estado: "atribuida", origem: "ordem", ...x }) as never;
    expect(ordemAberta([t({})], "a")).not.toBeNull();
    expect(ordemAberta([t({ origem: "rotina" })], "a")).toBeNull();
    expect(ordemAberta([t({ estado: "concluida" })], "a")).toBeNull();
    expect(ordemAberta([t({ ativo_id: null })], null)).toBeNull();
  });
  it("quem lá está vem primeiro, depois o que falta entregar", () => {
    const t = (id: string, estado: string, h: string) => ({ id, estado, inicio_previsto: `2026-12-22T${h}:00Z` }) as never;
    expect(ordenarAgora([t("c", "atribuida", "08:00"), t("b", "por_atribuir", "12:00"), t("a", "em_curso", "11:00")] as { id: string; estado: "atribuida"; inicio_previsto: string }[]).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});
