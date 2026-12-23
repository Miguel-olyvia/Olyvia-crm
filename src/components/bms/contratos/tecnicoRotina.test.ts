import { describe, expect, it } from "vitest";
import { soMudouTecnico } from "@/hooks/bms/useContratosBms";
import type { TecnicoBeta } from "@/lib/bms/tiposOperacao";
import { avaliarFixos, diasDaRotina, instanteLisboa, melhorFixo, repartirPlano, tecnicoComum, textoEntrega, textoLivre, vezesDaRotina, type AgendaTecnicos, type RotinaAgenda } from "./tecnicoRotina";

const agora = new Date("2026-12-22T15:00:00Z"); // terça
const r = (x: Partial<RotinaAgenda> = {}): RotinaAgenda => ({ servico: "limpeza", frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5], hora_inicio: "07:00:00", duracao_min: 60, data_inicio: "2026-12-22", ...x });
const tec = (id: string, x: Partial<TecnicoBeta> = {}): TecnicoBeta => ({ pessoa_id: id, nome: id.toUpperCase(), empresa_id: "clean", empresa_nome: "BMClean", cargo: null, oficios: [], zona: null, telefone: null, subcontratado: false, custo_hora: null, sou_eu: false, ...x });
const ag = (tecnicos: TecnicoBeta[], x: Partial<AgendaTecnicos> = {}): AgendaTecnicos => ({ tecnicos, tarefas: [], ausencias: new Map(), empresaDoServico: (s) => (s === "limpeza" ? "clean" : "24"), ...x });

describe("os dias da rotina são os da base", () => {
  it("diária, semanal e quinzenal", () => {
    expect(diasDaRotina(r(), "2026-12-24", "2026-12-29")).toEqual(["2026-12-24", "2026-12-25", "2026-12-28", "2026-12-29"]);
    expect(diasDaRotina(r({ dias_semana: [] }), "2026-12-26", "2026-12-28")).toEqual(["2026-12-28"]);
    expect(diasDaRotina(r({ frequencia: "semanal", dias_semana: [] }), "2026-12-22", "2027-01-05")).toEqual(["2026-12-22", "2026-12-29", "2027-01-05"]);
    expect(diasDaRotina(r({ frequencia: "quinzenal", dias_semana: [1, 5] }), "2026-12-22", "2027-01-15")).toEqual(["2026-12-25", "2027-01-04", "2027-01-08"]);
  });
  it("mensal no dia 31 passa ao último dia do mês, e acaba na data de fim", () => {
    expect(diasDaRotina(r({ frequencia: "mensal", data_inicio: "2026-12-31" }), "2026-12-01", "2027-04-30")).toEqual(["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(diasDaRotina(r({ frequencia: "trimestral", data_inicio: "2026-12-31", data_fim: "2027-03-30" }), "2026-12-01", "2027-12-31")).toEqual(["2026-12-31"]);
  });
  it("a hora é a de Lisboa, também no verão e no dia da mudança", () => {
    expect(new Date(instanteLisboa("2026-12-23", "07:00:00")).toISOString()).toBe("2026-12-23T07:00:00.000Z");
    expect(new Date(instanteLisboa("2027-07-01", "07:00")).toISOString()).toBe("2027-07-01T06:00:00.000Z");
    expect(new Date(instanteLisboa("2027-03-28", "07:00")).toISOString()).toBe("2027-03-28T06:00:00.000Z");
    expect(new Date(instanteLisboa("2027-07-01", "00:30")).toISOString()).toBe("2027-06-30T23:30:00.000Z");
  });
  it("não conta a hora que já passou, e respeita o contrato", () => {
    expect(vezesDaRotina(r(), agora)).toHaveLength(20);
    expect(vezesDaRotina(r({ hora_inicio: "18:00" }), agora)).toHaveLength(21);
    expect(vezesDaRotina(r(), agora, { data_inicio: "2027-01-04", data_fim: "2027-01-08" })).toHaveLength(5);
  });
});

describe("quem fica com a rotina", () => {
  const ocupa = (pessoa: string, inicio: string, rotina: string | null = null) => ({ id: `${pessoa}${inicio}`, inicio_previsto: inicio, duracao_min: 60, tecnico_pessoa_id: pessoa, rotina_id: rotina });
  it("primeiro quem é da área e pode mais vezes; ausência e tarefa à mesma hora contam", () => {
    const l = avaliarFixos({ rotinas: [r()], edificio: null }, ag([tec("ana"), tec("rui"), tec("eva", { empresa_id: "24" }), tec("sub", { subcontratado: true })], {
      tarefas: [ocupa("ana", "2026-12-23T07:30:00Z"), ocupa("ana", "2026-12-24T08:00:00Z")], ausencias: new Map([["ana|2026-12-28", "dia"], ["rui|2026-12-28", "parcial"]]) }), agora);
    expect(l.map((t) => [t.tecnico.pessoa_id, t.livre, t.vezes])).toEqual([["rui", 20, 20], ["ana", 18, 20], ["sub", 20, 20], ["eva", 20, 20]]);
    expect(melhorFixo(l)?.tecnico.pessoa_id).toBe("rui");
  });
  it("as tarefas da própria rotina não a tapam", () =>
    expect(avaliarFixos({ rotinas: [r({ id: "r1" })], edificio: null }, ag([tec("ana")], { tarefas: [ocupa("ana", "2026-12-23T07:00:00Z", "r1")] }), agora)[0]!.livre).toBe(20));
  it("não propõe quem é de outra área nem quem quase nunca pode", () => {
    expect(melhorFixo(avaliarFixos({ rotinas: [r()], edificio: null }, ag([tec("eva", { empresa_id: "24" })]), agora))).toBeNull();
    const ausencias = new Map(vezesDaRotina(r(), agora).slice(0, 11).map((v) => [`ana|${new Date(v.ini).toISOString().slice(0, 10)}`, "dia" as const]));
    expect(melhorFixo(avaliarFixos({ rotinas: [r()], edificio: null }, ag([tec("ana")], { ausencias }), agora))).toBeNull();
  });
  it("dois edifícios à mesma hora vão para duas pessoas; a escolha da equipa vale sempre", () => {
    const g = ["a", "b", "c"].map((chave) => ({ chave, rotinas: [r()], edificio: null })), a = ag([tec("ana"), tec("rui")]);
    const quem = (e: [string, string | null][]) => [...repartirPlano(g, new Map(e), a, agora).values()].map((x) => x.escolhido?.tecnico.pessoa_id ?? null);
    expect(quem([])).toEqual(["ana", "rui", null]);
    expect(quem([["a", "rui"]])).toEqual(["rui", "ana", null]);
    expect(quem([["a", null], ["c", "ana"]])).toEqual([null, "ana", "ana"]);
  });
});

describe("o que se diz e o que se grava", () => {
  it("textos", () => {
    expect([[20, 20], [18, 20], [0, 20], [1, 1], [0, 1], [0, 0]].map(([livre, vezes]) => textoLivre({ livre: livre!, vezes: vezes! }))).toEqual(["Pode nas 20 vezes", "Pode em 18 de 20 vezes", "Ocupado em todas as vezes", "Pode a essa hora", "Ocupado a essa hora", "Sem trabalho marcado nas próximas quatro semanas"]);
    expect(textoEntrega("Ana", { tarefas: 20, entregues: 18 })).toBe("Ana: 18 tarefas na agenda. 2 ficaram por atribuir, porque nessa hora não pode");
    expect(textoEntrega("Ana", { tarefas: 1, entregues: 1 })).toBe("Ana: 1 tarefa na agenda");
    expect(textoEntrega("Ana", { tarefas: 100, entregues: 100, falta: 130 })).toBe("Só mudou uma parte: faltam 130 rotinas. Volta a escolher para acabar.");
    expect(textoEntrega(null, { tarefas: 1, entregues: 0 })).toBe("Sem técnico fixo: 1 tarefa ficou por atribuir");
  });
  it("um técnico em comum, nenhum ou vários", () => {
    expect(tecnicoComum([{}, { tecnico_pessoa_id: null }])).toEqual({ id: null, nome: null, varios: false });
    expect(tecnicoComum([{ tecnico_pessoa_id: "a", tecnico_nome: "A" }, {}]).varios).toBe(true);
  });
  it("trocar só a pessoa não refaz as tarefas", () => {
    const antes = { ...r(), dias_semana: [1], data_fim: null, ativa: true, edificio_id: "e", ativo_id: null, nome: "x", descricao: null, especialidade: null, empresa_responsavel_id: "clean", tecnico_pessoa_id: "ana" };
    expect(soMudouTecnico(antes, { ...antes, tecnico_pessoa_id: "eva", empresa_responsavel_id: "24" })).toBe(true);
    expect(soMudouTecnico(antes, { ...antes, tecnico_pessoa_id: null })).toBe(true);
    expect(soMudouTecnico(antes, { ...antes, tecnico_pessoa_id: "eva", hora_inicio: "09:00" })).toBe(false);
    expect(soMudouTecnico(antes, { ...antes })).toBe(false);
    expect(soMudouTecnico(antes, { ...antes, tecnico_pessoa_id: undefined })).toBe(false);
  });
});
