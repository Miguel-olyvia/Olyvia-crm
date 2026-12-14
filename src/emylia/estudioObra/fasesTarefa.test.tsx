// 3/12 (Rúben): fases numa tarefa e numa divisão (a mesma linha do Gantt, com dias sem trabalho), arrastar sobre os dias para escolher o
// tempo, e ligações que não mexem nas datas («as dependências não devem alterar o plano, eu tenho de ser flexível»).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirSecoes } from "../estudioPlano/SecaoTarefa";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { EstudioObra } from "./EstudioObra";
import { obraDeExemplo } from "./exemploObra";
import { tarefasDoDia } from "../obraOps";
import { horasPorDia } from "../preparacaoObra";
import { diasDasAreas } from "../casa/areasDaTarefa";

afterEach(cleanup);
// 14/12: o painel da tarefa tem secções fechadas por omissão; estes testes são do que está dentro delas
beforeEach(() => abrirSecoes());

function obra() {
  const x = obraDeExemplo(), p = x.d.obra.plano!, A = acoes(x.S, () => {}, (fn) => fn());
  A.role("operacoes");
  const ti = p.tasks.findIndex((t) => !t.exec && t.dia > p.dia + 1 && t.tec);
  return { ...x, p, A, ti };
}

describe("fases da tarefa", () => {
  it("duas fases com 9 dias pelo meio: a tarefa vai de ponta a ponta, as horas ficam, as seguintes andam e o técnico não está ocupado no meio", () => {
    const { d, p, A, ti } = obra(), t = p.tasks[ti];
    const h0 = t.h, fim0 = t.dia + t.dur, depois = p.tasks.map((x, i) => (i !== ti && x.dia >= fim0 ? i : -1)).filter((i) => i >= 0);
    const dias0 = depois.map((i) => p.tasks[i].dia), dur0 = t.dur;
    expect(A.partesDaTarefa(d.id, ti, [{ de: 0, dias: 1, nome: "Demolição" }, { de: 10, dias: 1, nome: "Remoção" }])).toBe(true);
    expect(t.partes).toEqual([{ de: 0, dias: 1, nome: "Demolição" }, { de: 10, dias: 1, nome: "Remoção" }]);
    expect(t.dur).toBe(11);
    expect(t.h).toBe(h0);
    depois.forEach((i, j) => expect(p.tasks[i].dia).toBe(dias0[j] + 11 - dur0));
    expect(tarefasDoDia(p, t.dia, t.tec!)).toContain(ti);
    expect(tarefasDoDia(p, t.dia + 5, t.tec!)).not.toContain(ti);
    expect(tarefasDoDia(p, t.dia + 10, t.tec!)).toContain(ti);
    expect(horasPorDia(t)).toBeCloseTo(Math.min(8, h0 / 2));
    // tirar as fases: fica só com os dias de trabalho
    expect(A.partesDaTarefa(d.id, ti, null)).toBe(true);
    expect(t.partes).toBeUndefined();
    expect(t.dur).toBe(2);
  });

  it("no painel: «Dividir em fases», mudar o início da segunda, e o Gantt recorta a barra", () => {
    const { S, d, p, A, ti } = obra(), t = p.tasks[ti];
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    t.dur = Math.max(2, t.dur);
    render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
    fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`^${t.nome}:`) })[0]);
    fireEvent.click(screen.getByRole("button", { name: /Dividir em fases/ }));
    expect(t.partes?.length).toBe(2);
    const fases = screen.getByRole("region", { name: "Fases da tarefa" });
    const segunda = t.partes![1].nome || "Fase 2";
    const de0 = t.partes![1].de;
    fireEvent.click(within(fases).getByRole("button", { name: `${segunda}: começa um dia depois` }));
    fireEvent.click(within(fases).getByRole("button", { name: `${segunda}: começa um dia depois` }));
    expect(t.partes![1].de).toBe(de0 + 2);
    expect(within(fases).getByText(/2 dias sem trabalho/)).toBeTruthy();
    const barra = screen.getAllByRole("button", { name: new RegExp(`^${t.nome}:`) })[0];
    expect(barra.getAttribute("aria-label")).toMatch(/Fases: /);
  });

  it("uma divisão com fases: os dias dela vão de ponta a ponta e as fases seguem", () => {
    const t = { h: 16, dur: 20, areas: [{ nome: "Cozinha", de: 0, dias: 12, partes: [{ de: 0, dias: 2 }, { de: 10, dias: 2 }] }] };
    const [a] = diasDasAreas(t, []);
    expect(a.dias).toBe(12);
    expect(a.partes).toEqual([{ de: 0, dias: 2 }, { de: 10, dias: 2 }]);
  });
});

describe("escolher o tempo a arrastar sobre os dias", () => {
  it("arrastar do terceiro ao sexto dia põe a tarefa a começar no terceiro com 4 dias", () => {
    const { S, d, p, A, ti } = obra(), t = p.tasks[ti];
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
    fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`^${t.nome}:`) })[0]);
    const grupo = screen.getByRole("group", { name: /Os dias à volta/ });
    const botoes = grupo.querySelectorAll<HTMLElement>("[data-k]");
    const k0 = Number(botoes[2].dataset.k), k1 = Number(botoes[5].dataset.k);
    const dfp = document.elementFromPoint;
    document.elementFromPoint = () => botoes[5];
    try {
      fireEvent.pointerDown(botoes[2], { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(grupo, { pointerId: 1, clientX: 60, clientY: 10 });
      expect(screen.getByRole("status").textContent).toMatch(/4 dias/);
      fireEvent.pointerUp(grupo, { pointerId: 1 });
    } finally { document.elementFromPoint = dfp; }
    expect(t.dia).toBe(k0);
    expect(t.dur).toBe(k1 - k0 + 1);
  });
});

describe("ligações que não mexem no plano", () => {
  it("ligar e tirar uma ligação deixam todas as datas como estavam", () => {
    const { d, p, A } = obra();
    const mont = p.tasks.findIndex((t) => t.nome === "Montagem de móveis"), rev = p.tasks.findIndex((t) => t.nome === "Revestimento de parede");
    p.tasks[mont].dia = p.tasks[rev].dia + 1;
    const datas = p.tasks.map((t) => [t.dia, t.dur]);
    expect(A.ligarTarefas(d.id, mont, rev, true)).toBe(true);
    expect(p.tasks[mont].deps).toEqual([rev]);
    expect(p.tasks.map((t) => [t.dia, t.dur])).toEqual(datas);
    expect(A.ligarTarefas(d.id, mont, rev, false)).toBe(true);
    expect(p.tasks.map((t) => [t.dia, t.dur])).toEqual(datas);
  });
});
