// 30/11 (Rúben: «poder adicionar e remover microtarefas sem impactar as de outras obras […] uma lista de microtarefas na base […] e alterar
// apenas nessa obra o valor base da duração dessa microtask»): a lista para escolher, as horas só nesta obra e a tarefa a seguir as micro.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { bibliotecaMicro, mudarMicro, procurarNaLista, tarefaPelasMicro } from "../microtarefas";
import { definirMicrotarefasServicos } from "../real/microtarefasServico";
import { obraDeExemplo } from "./exemploObra";
import { MicrotarefasTarefa } from "./MicrotarefasTarefa";

afterEach(() => { cleanup(); definirMicrotarefasServicos(null); });

function obra() {
  const { S, d } = obraDeExemplo();
  const avisos: string[] = [];
  const A = acoes(S, (a) => avisos.push(a.msg), (fn) => fn());
  const p = d.obra.plano!;
  return { S, d, A, p, avisos };
}

describe("a lista de microtarefas (a biblioteca)", () => {
  it("junta as das fichas dos serviços e as do Infraspeak, sem repetidas, e procura sem acentos", () => {
    const { S } = obra();
    definirMicrotarefasServicos({ pav: [{ nome: "Betumar as juntas", horas: 0.5, checklist: [] }, { nome: "Delimitação da Zona de Intervenção", horas: 2, checklist: [], ref: "cozinha.1.0" }] });
    const B = bibliotecaMicro(S);
    expect(B.filter((x) => x.chave === "cozinha.1.0")).toHaveLength(1);
    expect(B.find((x) => x.chave === "cozinha.1.0")!.h).toBe(2); // a da ficha (na base) vem primeiro
    expect(procurarNaLista(B, "betumar", []).map((x) => x.n)).toContain("Betumar as juntas");
    expect(procurarNaLista(B, "delimitacao zona", []).length).toBeGreaterThan(0);
    // a que a tarefa já tem não aparece
    expect(procurarNaLista(B, "betumar", [{ id: 0, n: "Betumar as juntas" }])).toHaveLength(0);
  });
});

describe("as horas só nesta obra", () => {
  it("mudar as horas guarda as de base e mostra o que mudou", () => {
    const { p } = obra();
    const t = p.tasks.find((x) => !x.exec)!;
    t.micro = [{ id: 0, n: "Partir", h: 4 }, { id: 1, n: "Tirar o entulho", h: 2 }];
    expect(mudarMicro(t, { k: "horas", id: 0, h: 2.6 })).toContain("4 → 2,5 h");
    expect(t.micro[0]).toMatchObject({ h: 2.5, hBase: 4 });
    mudarMicro(t, { k: "horas", id: 0, h: 4 });
    expect(t.micro[0].hBase).toBeUndefined();
  });
  it("juntar da lista traz as horas, a referência e os pontos", () => {
    const { p } = obra();
    const t = p.tasks.find((x) => !x.exec)!;
    t.micro = [];
    mudarMicro(t, { k: "juntar", n: "Proteger o chão", h: 1.5, ref: "wc.1.1", det: ["cartão"] });
    expect(t.micro[0]).toMatchObject({ n: "Proteger o chão", h: 1.5, ref: "wc.1.1", det: ["cartão"] });
  });
  it("as horas e os dias da tarefa pela lista (ao ritmo dela, com a maior espera)", () => {
    expect(tarefaPelasMicro({ h: 80, dur: 10 }, [{ id: 0, n: "a", h: 30 }, { id: 1, n: "b", h: 10 }], 8)).toEqual({ h: 40, dur: 5 });
    // com mais gente (16 h por dia), menos dias
    expect(tarefaPelasMicro({ h: 80, dur: 5 }, [{ id: 0, n: "a", h: 40 }], 16)).toEqual({ h: 40, dur: 3 });
    expect(tarefaPelasMicro({ h: 8, dur: 1 }, [{ id: 0, n: "a", h: 8 }, { id: 1, n: "secar", dias: 2 }], 8)).toEqual({ h: 8, dur: 3 });
    expect(tarefaPelasMicro({ h: 8, dur: 1 }, [{ id: 0, n: "a" }], 8)).toBeNull();
  });
});

describe("a tarefa segue as microtarefas desta obra (motor)", () => {
  it("baixar as horas de uma microtarefa encurta a tarefa e puxa as seguintes; mudar o texto não mexe", () => {
    const { d, A, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.dia >= p.dia);
    const t = p.tasks[ti];
    t.h = 40; t.dur = 5;
    t.micro = [{ id: 0, n: "Partir", h: 24 }, { id: 1, n: "Tirar o entulho", h: 16 }];
    const fim0 = t.dia + t.dur;
    p.tasks.push({ ...t, nome: "Depois", micro: undefined, exec: undefined, dia: fim0, dur: 1, h: 8 });
    const depois = p.tasks.length - 1;
    A.microtarefas(d.id, ti, { k: "mudar", id: 0, n: "Partir as paredes" });
    expect([t.h, t.dur]).toEqual([40, 5]);
    A.microtarefas(d.id, ti, { k: "horas", id: 0, h: 8 });
    expect([t.h, t.dur]).toEqual([24, 3]);
    expect(p.tasks[depois].dia).toBe(fim0 - 2);
    // tirar também acerta
    A.microtarefas(d.id, ti, { k: "tirar", id: 1 });
    expect([t.h, t.dur]).toEqual([8, 1]);
    // e as outras obras não mudam: a lista é desta tarefa
    expect(d.hist.some((e) => /pelas microtarefas desta obra/.test(e.t))).toBe(true);
  });
  it("numa tarefa começada não acaba antes de hoje", () => {
    const { d, A, p } = obra();
    const ti = p.tasks.findIndex((x) => x.exec && x.exec.estado !== "validada" && x.exec.estado !== "feita" && x.dia < p.dia);
    if (ti < 0) return;
    const t = p.tasks[ti];
    t.micro = [{ id: 90, n: "Só isto", h: 20 }];
    A.microtarefas(d.id, ti, { k: "horas", id: 90, h: 0.5 });
    expect(t.dur).toBe(p.dia - t.dia + 1);
    expect(t.h).toBe(0.5);
  });
});

describe("o painel", () => {
  it("muda as horas de uma microtarefa e junta uma da lista", () => {
    const { S, d, A, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec);
    p.tasks[ti].micro = [{ id: 0, n: "Partir", h: 4 }];
    const ctx = { S, A, run: (fn: () => void) => { fn(); r.rerender(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe cor="#000" />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    const r = render(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe cor="#000" />);
    // 2/12: escolhe-se numa barra, com atalhos e ± (3 h = tirar uma hora às 4 h pelos «−» de 30 em 30 min)
    fireEvent.click(screen.getByRole("button", { name: /Duração de «Partir»: 4 h/ }));
    fireEvent.click(screen.getByRole("button", { name: "2 h" }));
    fireEvent.click(screen.getByRole("button", { name: "Mais tempo" }));
    fireEvent.click(screen.getByRole("button", { name: "Feito" }));
    expect(p.tasks[ti].micro![0]).toMatchObject({ h: 2.25, hBase: 4 });
    expect(screen.getByRole("button", { name: /Duração de «Partir»: 2 h 15/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Juntar da lista de microtarefas/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Procurar na lista de microtarefas" }), { target: { value: "delimitacao" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Delimitação da Zona de Intervenção/ })[0]);
    expect(p.tasks[ti].micro!.some((m) => m.n === "Delimitação da Zona de Intervenção" && m.ref)).toBe(true);
  });
});

describe("as tiradas não voltam (1050, 30/11)", () => {
  it("tirar uma do Infraspeak e reabrir o Estúdio não a junta outra vez; juntá-la da lista volta a valer", async () => {
    const { porFixar, propostaMicro } = await import("../microtarefas");
    const { S, d, A, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && (propostaMicro(x, p)?.L.length ?? 0) > 2);
    expect(ti).toBeGreaterThanOrEqual(0);
    const t = p.tasks[ti];
    A.fixarMicrotarefas(d.id);
    const alvo = t.micro!.find((m) => m.ref)!;
    A.microtarefas(d.id, ti, { k: "tirar", id: alvo.id });
    expect(t.microTiradas).toContain(alvo.ref);
    A.marcarPasso(d.id, ti, t.micro![0].id); // com marcas: antes, a atualização juntava as que faltavam
    expect(porFixar(t, S, p)?.some((m) => m.ref === alvo.ref) ?? false).toBe(false);
    A.fixarMicrotarefas(d.id);
    expect(t.micro!.some((m) => m.ref === alvo.ref)).toBe(false);
    A.microtarefas(d.id, ti, { k: "juntar", n: alvo.n, ref: alvo.ref, h: alvo.h });
    expect(t.microTiradas).toBeUndefined();
  });
});

describe("os dias de espera só nesta obra (2/12)", () => {
  it("mudar a espera de uma microtarefa anda os dias da tarefa pela diferença e deixa as horas", () => {
    const { A, d, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec);
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Betonilha", h: 4 }, { id: 1, n: "Secagem", dias: 1 }];
    t.dur = 2; t.h = 4;
    expect(A.microtarefas(d.id, ti, { k: "espera", id: 1, dias: 3 })).toBe(true);
    expect(t.micro!.find((m) => m.id === 1)!.dias).toBe(3);
    expect(t.dur).toBe(4);
    expect(t.h).toBe(4);
    // 0 tira a espera
    A.microtarefas(d.id, ti, { k: "espera", id: 1, dias: 0 });
    expect(t.dur).toBe(1);
  });
});


describe("os técnicos do responsável na tarefa toda (2/12)", () => {
  it("juntar ajudantes põe-nos em todas as microtarefas e encurta a tarefa; tirar volta ao responsável", () => {
    const { A, d, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Picar", h: 16 }, { id: 1, n: "Remover", h: 16 }];
    t.dur = 4; t.h = 32;
    expect(A.microtarefas(d.id, ti, { k: "ajudantes", tecs: ["ajud-1"] })).toBe(true);
    expect(t.micro!.every((m) => JSON.stringify(m.tecs) === JSON.stringify([t.tec, "ajud-1"]))).toBe(true);
    expect(t.dur).toBe(2);
    expect(t.h).toBe(32);
    A.microtarefas(d.id, ti, { k: "ajudantes", tecs: [] });
    expect(t.micro!.some((m) => m.tecs)).toBe(false);
    expect(t.dur).toBe(4);
  });
  it("numa lista sem horas, os dias saem das horas da tarefa a dividir pelas pessoas", () => {
    const { A, d, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Picar" }];
    t.dur = 3; t.h = 24;
    A.microtarefas(d.id, ti, { k: "ajudantes", tecs: ["a", "b"] });
    expect(t.dur).toBe(1);
  });
});

describe("as divisões da casa de uma tarefa (2/12)", () => {
  it("grava as áreas limpas, sem repetidas, e não volta o plano a por aprovar", () => {
    const { A, d, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec);
    const estado = p.estado;
    expect(A.areasDaTarefa(d.id, ti, [{ nome: " Cozinha " }, { nome: "cozinha" }, { nome: "Sala", h: 3.456, m2: 20 }])).toBe(true);
    expect(p.tasks[ti].areas).toEqual([{ nome: "Cozinha", k: 0 }, { nome: "Sala", k: 1, h: 3.46, m2: 20 }]);
    expect(p.estado).toBe(estado);
    expect(A.areasDaTarefa(d.id, ti, [])).toBe(true);
    expect(p.tasks[ti].areas).toBeUndefined();
  });
});

describe("as microtarefas pelas divisões e ao mesmo tempo (2/12)", () => {
  it("cada área fica com a lista da base, com as horas pela parte dela; tirar as áreas repõe a lista", () => {
    const { A, d, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Picar", h: 6 }, { id: 1, n: "Remover", h: 2 }];
    t.h = 8; t.dur = 1;
    A.areasDaTarefa(d.id, ti, [{ nome: "Cozinha", h: 6 }, { nome: "Sala", h: 2 }]);
    expect(t.micro!.map((m) => [m.id, m.area, m.h])).toEqual([[0, "Cozinha", 4.5], [1, "Cozinha", 1.5], [100000, "Sala", 1.5], [100001, "Sala", 0.5]]);
    expect(t.microBase!.length).toBe(2);
    A.areasDaTarefa(d.id, ti, []);
    expect(t.micro!.map((m) => [m.id, m.area, m.h])).toEqual([[0, undefined, 6], [1, undefined, 2]]);
  });
  it("com técnicos diferentes as microtarefas correm ao mesmo tempo; com a dependência, uma espera pela outra", async () => {
    const { agendaDasMicro, horasCorridas } = await import("../microtarefas");
    const L = [{ id: 0, n: "A", h: 8, tecs: ["a"] }, { id: 1, n: "B", h: 8, tecs: ["b"] }];
    expect(horasCorridas(L, "a")).toBe(8);
    expect(horasCorridas([L[0], { ...L[1], apos: [0] }], "a")).toBe(16);
    // sem ninguém, faz o técnico da tarefa (a mesma pessoa: uma depois da outra)
    expect(horasCorridas([{ id: 0, n: "A", h: 8 }, { id: 1, n: "B", h: 8, tecs: ["a"] }], "a")).toBe(16);
    expect(agendaDasMicro(L, "a").get(1)).toEqual({ ini: 0, fim: 8 });
  });
  it("na tarefa: passar uma microtarefa a outro técnico encurta os dias", () => {
    const { A, d, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Picar", h: 8 }, { id: 1, n: "Remover", h: 8 }];
    t.h = 16; t.dur = 2;
    A.microtarefas(d.id, ti, { k: "tecs", id: 1, tecs: ["outro-tec"] });
    expect(t.dur).toBe(1);
    A.microtarefas(d.id, ti, { k: "apos", id: 1, apos: [0] });
    expect(t.dur).toBe(2);
  });
});

describe("as áreas escolhidas antes de repartir (2/12)", () => {
  it("gravar as mesmas áreas reparte as microtarefas que ainda não estão nelas", () => {
    const { A, d, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Picar", h: 4 }];
    t.h = 4; t.areas = [{ nome: "Cozinha" }, { nome: "Sala" }];
    expect(A.areasDaTarefa(d.id, ti, t.areas)).toBe(true);
    expect(t.micro!.map((m) => m.area)).toEqual(["Cozinha", "Sala"]);
    expect(A.areasDaTarefa(d.id, ti, t.areas!)).toBe(false);
  });
});
