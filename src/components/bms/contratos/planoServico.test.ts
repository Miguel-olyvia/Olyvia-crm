import { describe, expect, it } from "vitest";
import { agruparPlano, proporPlano } from "./planoServico";

const a = (id: string, tipo: "espaco" | "equipamento" | "posto", x: object = {}) => ({ id, tipo, edificio_id: "e1", nome: id, area_m2: null, incluido_contrato: true, ...x });
const propor = (ativos: ReturnType<typeof a>[], rotinas: object[] = [], hoje = "2026-12-22") => proporPlano({ edificios: [{ id: "e1", nome: "Torre" }], ativos, rotinas: rotinas as never, hoje });

describe("o plano de serviço", () => {
  it("espaços: uma limpeza por edifício, com o tempo pela área", () => {
    const [l, ...resto] = propor([a("s1", "espaco", { area_m2: 400 }), a("s2", "espaco", { area_m2: "350" })]);
    expect(resto).toEqual([]);
    expect(l).toMatchObject({ servico: "limpeza", ativo_id: null, duracao_min: 180, frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5] });
    expect(propor([a("s", "espaco", { area_m2: 90_000 })])[0]!.duracao_min).toBe(480);
  });
  it("equipamentos: um trabalho para cada, seis por dia e nunca ao fim de semana", () => {
    const l = propor(Array.from({ length: 14 }, (_, i) => a(`q${i}`, "equipamento")), [], "2026-12-24"); // quinta
    expect(l).toHaveLength(14);
    expect([...new Set(l.map((r) => r.data_inicio))]).toEqual(["2026-12-25", "2026-12-28", "2026-12-29"]);
    expect(l.slice(0, 6).map((r) => r.hora_inicio)).toEqual(["08:30", "10:00", "11:30", "13:00", "14:30", "16:00"]);
  });
  it("não repete o que já tem rotina, nem mexe no que está fora do contrato", () => {
    const r = (x: object) => ({ edificio_id: "e1", ativo_id: null, servico: "limpeza", ativa: true, ...x });
    expect(propor([a("s", "espaco")], [r({})])).toEqual([]);
    expect(propor([a("s", "espaco")], [r({ ativa: false })])).toHaveLength(1);
    expect(propor([a("q", "equipamento"), a("w", "equipamento")], [r({ servico: "manutencao", ativo_id: "q" })]).map((x) => x.ativo_id)).toEqual(["w"]);
    expect(propor([a("q", "equipamento", { incluido_contrato: false })])).toEqual([]);
  });
  it("junta por edifício e serviço para confirmar", () => expect(agruparPlano(propor([a("q", "equipamento"), a("w", "equipamento"), a("p", "posto")])).map((g) => [g.servico, g.rotinas.length])).toEqual([["manutencao", 2], ["concierge", 1]]));
});
