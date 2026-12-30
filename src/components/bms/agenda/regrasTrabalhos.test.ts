import { describe, expect, it } from "vitest";
import type { Tarefa, TecnicoBeta } from "@/lib/bms/tiposOperacao";
import { diaLisboa, horaLisboa } from "../tarefas/regrasTarefas";
import { LINHA_POR_ATRIBUIR } from "./regrasAgendaBms";
import {
  aoContrario, chaveTrabalho, comMudanca, comTrabalhoPrimeiro, emCartoes, equipas, instante, lerLista, minutosAoArrastar, mudancaAoLargar, opcoesClientes, passaNoFiltro,
  planoSubstituir, porqueNao, resumoEscolha, tituloSemNumero, type Sabe,
} from "./regrasTrabalhos";

const t = (id: string, x: Partial<Tarefa> = {}): Tarefa => ({
  id, organization_id: "o", cliente_id: "c1", edificio_id: "e1", ativo_id: null, origem: "rotina", rotina_id: "r", pedido_id: null, servico: "limpeza", titulo: "Limpeza", descricao: null, especialidade: null,
  empresa_responsavel_id: "clean", inicio_previsto: "2027-01-05T08:00:00Z", duracao_min: 120, estado: x.tecnico_pessoa_id ? "atribuida" : "por_atribuir", tecnico_pessoa_id: null, tecnico_nome: null, atribuida_em: null,
  checkin_em: null, checkin_distancia_m: null, checkout_em: null, notas_fecho: null, fotos_fecho: [], motivo_cancelamento: null, created_at: "2026-12-30T00:00:00Z", ...x,
});
const tec = (id: string, empresa_id = "clean") => ({ pessoa_id: id, nome: id, empresa_id }) as TecnicoBeta;
const sabe = (tarefas: Tarefa[], x: Partial<Sabe> = {}): Sabe => ({ tarefas, ausencias: new Map(), tecnicos: new Map([["ana", tec("ana")], ["rui", tec("rui")]]), hoje: "2027-01-04", ...x });
const TODAS = { empresas: [], clientes: [], quem: "todas" } as const;

describe("vários técnicos na mesma tarefa", () => {
  it("tira o número do fim do título e só do fim", () => {
    expect(tituloSemNumero("Limpeza (1 de 2)")).toBe("Limpeza");
    expect(tituloSemNumero("Sala (1 de 2) piso 3")).toBe("Sala (1 de 2) piso 3");
    expect(tituloSemNumero("(1 de 2)")).toBe("(1 de 2)");
  });
  it("junta as irmãs e separa hora, sítio ou duração diferentes", () => {
    const a = t("a", { titulo: "Limpeza (1 de 2)" });
    expect(chaveTrabalho(a)).toBe(chaveTrabalho(t("b", { titulo: "Limpeza (2 de 2)", inicio_previsto: "2027-01-05T08:00:00+00:00" })));
    for (const x of [{ edificio_id: "e2" }, { duracao_min: 60 }, { inicio_previsto: "2027-01-05T09:00:00Z" }, { ativo_id: "v" }]) expect(chaveTrabalho(t("c", x))).not.toBe(chaveTrabalho(a));
  });
  it("um cartão por atribuir com os lugares todos; o de quem vai mostra os colegas", () => {
    const l = [t("a", { titulo: "L (1 de 3)" }), t("b", { titulo: "L (2 de 3)" }), t("c", { titulo: "L (3 de 3)", tecnico_pessoa_id: "ana", tecnico_nome: "Ana" }), t("x", { titulo: "L (4 de 4)", estado: "cancelada" })], e = equipas(l);
    const por = emCartoes(l.slice(0, 2), e);
    expect(por).toHaveLength(1);
    expect(por[0]).toMatchObject({ lugares: 3, ocupados: 1, outros: ["Ana"] });
    expect(por[0]!.tarefas.map((y) => y.id)).toEqual(["a", "b"]);
    expect(emCartoes([l[2]!], e)[0]).toMatchObject({ lugares: 3, ocupados: 1, outros: [] });
  });
});

describe("filtros", () => {
  const de = new Map([["rui", "bm24"]]);
  it("lê a lista do endereço", () => { expect(lerLista("a,b,,a, c")).toEqual(["a", "b", "c"]); expect(lerLista(null)).toEqual([]); });
  it("várias empresas e vários clientes ao mesmo tempo", () => {
    const l = [t("1"), t("2", { cliente_id: "c2" }), t("3", { cliente_id: "c3", empresa_responsavel_id: "bm24" }), t("4", { tecnico_pessoa_id: "rui" }), t("5", { empresa_responsavel_id: null })];
    const ids = (f: Partial<{ empresas: string[]; clientes: string[]; quem: "todas" | "sem" | "com" }>) => l.filter((x) => passaNoFiltro(x, { ...TODAS, ...f }, de)).map((x) => x.id).join("");
    expect(ids({})).toBe("12345");
    expect(ids({ empresas: ["clean"] })).toBe("12");
    expect(ids({ empresas: ["bm24"] })).toBe("34"); // conta a empresa do técnico
    expect(ids({ empresas: ["clean", "bm24"], clientes: ["c1", "c3"] })).toBe("134");
    expect(ids({ quem: "com" })).toBe("4");
    expect(ids({ quem: "sem", clientes: ["c1"] })).toBe("15");
  });
  it("mostra os clientes com trabalho e não perde os já escolhidos", () => {
    expect(opcoesClientes([t("1"), t("2"), t("3", { cliente_id: "c2" })], new Map([["c1", "Zé"], ["c2", "Ávila"], ["c9", "Nove"]]), ["c9"])).toEqual([{ id: "c2", nome: "Ávila", n: 1 }, { id: "c9", nome: "Nove", n: 0 }, { id: "c1", nome: "Zé", n: 2 }]);
  });
  it("diz o que está escolhido", () => {
    const o = [{ id: "a", nome: "BMClean" }, { id: "b", nome: "BM24" }, { id: "c", nome: "BMConcierge" }];
    expect(resumoEscolha([], o, "Empresas", "empresas")).toBe("Empresas");
    expect(resumoEscolha(["a"], o, "Empresas", "empresas")).toBe("BMClean");
    expect(resumoEscolha(["a", "b"], o, "Empresas", "empresas")).toBe("BMClean e BM24");
    expect(resumoEscolha(["a", "b", "c"], o, "Empresas", "empresas")).toBe("3 empresas");
    expect(resumoEscolha(["z"], o, "Clientes", "clientes")).toBe("1 cliente");
  });
});

describe("arrastar", () => {
  it("largar no mesmo sítio não faz nada", () => expect(mudancaAoLargar([t("a")], { linha: LINHA_POR_ATRIBUIR, dia: "2027-01-05" })).toBeNull());
  it("para um técnico vai só um lugar; para outro dia por atribuir vão todos", () => {
    const l = [t("a"), t("b")];
    expect(mudancaAoLargar(l, { linha: "ana", dia: "2027-01-05" })).toEqual({ ids: ["a"], dia: null, hora: null, trocar: true, pessoa: "ana" });
    expect(mudancaAoLargar(l, { linha: LINHA_POR_ATRIBUIR, dia: "2027-01-07" })).toEqual({ ids: ["a", "b"], dia: "2027-01-07", hora: null, trocar: false, pessoa: null });
  });
  it("do técnico para «Por atribuir» tira-o; para outro dia mantém-no", () => {
    const l = [t("a", { tecnico_pessoa_id: "ana" })];
    expect(mudancaAoLargar(l, { linha: LINHA_POR_ATRIBUIR, dia: "2027-01-05" })).toMatchObject({ trocar: true, pessoa: null });
    expect(mudancaAoLargar(l, { linha: "ana", dia: "2027-01-06" })).toMatchObject({ trocar: false, pessoa: "ana", dia: "2027-01-06" });
  });
  it("mostra logo como fica e sabe voltar atrás", () => {
    const a = t("a"), m = mudancaAoLargar([a], { linha: "ana", dia: "2027-01-06", minutos: 570 })!, d = comMudanca(a, m, "Ana");
    expect([diaLisboa(d.inicio_previsto), horaLisboa(d.inicio_previsto), d.tecnico_nome, d.estado]).toEqual(["2027-01-06", "09:30", "Ana", "atribuida"]);
    expect(aoContrario(a, m)).toEqual({ ids: ["a"], dia: "2027-01-05", hora: "08:00", trocar: true, pessoa: null });
    expect(comMudanca(t("z"), m, "Ana").tecnico_pessoa_id).toBeNull();
  });
  it("a hora fica certa nos dias em que muda", () => {
    expect(horaLisboa(instante("2027-03-28", 480))).toBe("08:00");
    expect(horaLisboa(instante("2027-10-31", 480))).toBe("08:00");
    expect(horaLisboa(instante("2027-07-01", 0))).toBe("00:00");
  });
  it("não deixa largar em quem está ocupado, ausente, fora da lista, ou num dia que passou", () => {
    const a = t("a"), o = t("o", { tecnico_pessoa_id: "ana", inicio_previsto: "2027-01-05T09:00:00Z" });
    expect(porqueNao([a], { linha: "ana", dia: "2027-01-05" }, sabe([a, o]))).toMatch(/^Ocupado das 09:00/);
    expect(porqueNao([a], { linha: "ana", dia: "2027-01-06" }, sabe([a, o]))).toBeNull();
    expect(porqueNao([a], { linha: "rui", dia: "2027-01-05" }, sabe([a, o], { ausencias: new Map([["rui|2027-01-05", "dia"]]) }))).toMatch(/ausente/);
    expect(porqueNao([a], { linha: "rui", dia: "2027-01-05" }, sabe([a, o], { ausencias: new Map([["rui|2027-01-05", "parcial"]]) }))).toBeNull();
    expect(porqueNao([a], { linha: "saiu", dia: "2027-01-05" }, sabe([a]))).toMatch(/lista/);
    expect(porqueNao([a], { linha: LINHA_POR_ATRIBUIR, dia: "2027-01-03" }, sabe([a]))).toMatch(/passou/);
  });
  it("na vista do dia a hora anda de meia em meia hora e a mão a tremer não conta", () => {
    const a = t("a");
    expect(minutosAoArrastar(a, 20, 1)).toBe(480);
    expect(minutosAoArrastar(a, 34, 1)).toBe(510);
    expect(minutosAoArrastar(a, -95, 1)).toBe(390);
    expect(minutosAoArrastar(a, -9999, 1)).toBe(0);
    expect(minutosAoArrastar(a, 100, 0)).toBe(480);
  });
});

describe("substituir um técnico por outro", () => {
  it("passa as que pode, deixa as outras com o motivo e não toca nas que já começaram", () => {
    const l = [
      t("1", { tecnico_pessoa_id: "ana" }), t("2", { tecnico_pessoa_id: "ana", inicio_previsto: "2027-01-06T08:00:00Z" }), t("3", { tecnico_pessoa_id: "ana", inicio_previsto: "2027-01-07T08:00:00Z" }),
      t("4", { tecnico_pessoa_id: "ana", inicio_previsto: "2027-01-08T08:00:00Z", estado: "em_curso" }), t("o", { tecnico_pessoa_id: "rui", inicio_previsto: "2027-01-06T08:30:00Z" }),
    ];
    const r = planoSubstituir("ana", "rui", l, sabe([], { ausencias: new Map([["rui|2027-01-07", "dia"]]) }));
    expect(r.passam.map((x) => x.id)).toEqual(["1"]);
    expect(r.ficam.map((x) => x.tarefa.id)).toEqual(["2", "3"]);
  });
  it("duas de quem sai à mesma hora: só cabe uma", () => {
    const l = [t("1", { tecnico_pessoa_id: "ana" }), t("2", { tecnico_pessoa_id: "ana", inicio_previsto: "2027-01-05T09:00:00Z" })];
    expect(planoSubstituir("ana", "rui", l, sabe([]))).toMatchObject({ passam: [{ id: "1" }], ficam: [{ tarefa: { id: "2" } }] });
  });
  it("quem tem trabalho aparece primeiro", () => expect(comTrabalhoPrimeiro([{ id: "a" }, { id: "b" }, { id: "c" }], new Set(["c"])).map((x) => x.id)).toEqual(["c", "a", "b"]));
});
