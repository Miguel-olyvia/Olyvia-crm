// 30/11 (Rúben): dois pedidos sobre o plano vivo.
//  · «clicamos numa tarefa e dizemos que já não tem dependências, mas visualmente no Gantt fica na mesma ligado»;
//  · «quando há dias de espera, identificar no Gantt e permitir clicar para retirar ou aumentar, e isso muda dinamicamente todo o plano».
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes, type Plano, type Tarefa } from "../motor";
import type { Ctx } from "../pecas";
import { esperaNaTarefa, listaComEspera, microtarefasDe } from "../microtarefas";
import { comLigacao, ligacoesDoPlano } from "./planoVivo";
import { EstudioObra } from "./EstudioObra";
import { obraDeExemplo } from "./exemploObra";

afterEach(cleanup);

const tarefa = (nome: string, dia: number, dur: number, mais: Partial<Tarefa> = {}): Tarefa => ({ nome, svcs: [], dia, dur, sk: "", h: dur * 8, tec: null, ...mais });

describe("tirar uma ligação pelas datas", () => {
  const plano = (): Plano => ({ tasks: [tarefa("A", 0, 1), tarefa("B", 1, 1), tarefa("C", 2, 1)], estado: "por aprovar", dia: 0 });

  it("não deixa outra seta no lugar dela (a da tarefa anterior)", () => {
    const p = plano();
    expect(ligacoesDoPlano(p.tasks).filter((x) => x.para === 2)).toEqual([{ de: 1, para: 2, mao: false }]);
    const c = comLigacao(p, 2, 1, false);
    expect(ligacoesDoPlano(c.tasks).filter((x) => x.para === 2)).toEqual([]);
    // as outras ligações do plano ficam
    expect(ligacoesDoPlano(c.tasks)).toEqual([{ de: 0, para: 1, mao: false }]);
  });

  it("uma ligação posta à mão por trás dela fica", () => {
    const p = plano();
    p.tasks[2].deps = [0];
    const c = comLigacao(p, 2, 1, false);
    expect(ligacoesDoPlano(c.tasks).filter((x) => x.para === 2)).toEqual([{ de: 0, para: 2, mao: true }]);
  });

  it("no motor: a tarefa fica sem ligações depois de tirar a que tinha", () => {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("operacoes");
    const p = d.obra.plano!;
    const l = ligacoesDoPlano(p.tasks).find((x) => !x.mao && ligacoesDoPlano(p.tasks).filter((y) => y.para === x.para).length === 1)!;
    expect(A.ligarTarefas(d.id, l.para, l.de, false)).toBe(true);
    expect(ligacoesDoPlano(p.tasks).filter((x) => x.para === l.para)).toEqual([]);
  });
});

describe("os dias de espera de uma tarefa", () => {
  it("a espera é a maior das microtarefas e fica a seguir ao dia em que se faz", () => {
    const t = { dur: 3, micro: [{ id: 0, n: "Aplicar a tela", h: 8 }, { id: 1, n: "Secar", dias: 1 }, { id: 2, n: "Assentar", h: 8 }] };
    expect(esperaNaTarefa(t)).toEqual({ dias: 1, ini: 1, len: 1 });
    expect(esperaNaTarefa({ dur: 1, micro: [{ id: 0, n: "Partir", h: 4 }] })).toBeNull();
    expect(listaComEspera(t.micro, 3).map((m) => m.dias)).toEqual([undefined, 3, undefined]);
    expect(listaComEspera(t.micro, 0)[1].dias).toBe(0); // tirada: não volta pela lista de onde veio
    expect(esperaNaTarefa({ dur: 2, micro: listaComEspera(t.micro, 0) })).toBeNull();
  });

  function comEspera() {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("operacoes");
    const p = d.obra.plano!;
    // a primeira tarefa por começar que tem outras depois dela
    const ti = p.tasks.findIndex((t, i) => !t.exec && p.tasks.some((x, j) => j !== i && x.dia >= t.dia + t.dur));
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Aplicar a tela", h: t.h }, { id: 1, n: "Secar", dias: 1 }];
    t.microMao = true;
    return { S, d, A, p, ti, t };
  }

  it("aumentar e tirar a espera muda os dias da tarefa e as seguintes andam; as horas ficam", () => {
    const { S, d, A, p, ti, t } = comEspera();
    const h0 = t.h, dur0 = t.dur, depois = p.tasks.map((x, i) => (i !== ti && x.dia >= t.dia + t.dur ? i : -1)).filter((i) => i >= 0);
    const dias0 = depois.map((i) => p.tasks[i].dia);
    expect(A.esperaDaTarefa(d.id, ti, 3)).toBe(true);
    expect(t.dur).toBe(dur0 + 2);
    expect(t.h).toBe(h0);
    expect(depois.map((i) => p.tasks[i].dia)).toEqual(dias0.map((x) => x + 2));
    expect(microtarefasDe(t, S, p).L[1].dias).toBe(3);
    expect(A.esperaDaTarefa(d.id, ti, 0)).toBe(true);
    expect(t.dur).toBe(Math.max(1, dur0 - 1));
    expect(depois.map((i) => p.tasks[i].dia)).toEqual(dias0.map((x) => x - (dur0 - Math.max(1, dur0 - 1))));
    expect(esperaNaTarefa(t)).toBeNull();
    expect(A.esperaDaTarefa(d.id, ti, 2)).toBe(false); // já não tem espera
    // abrir o Estúdio outra vez não repõe a espera nem os dias
    A.fixarMicrotarefas(d.id); A.ajustarHorasPelasMicro(d.id);
    expect(t.dur).toBe(Math.max(1, dur0 - 1));
  });

  it("no Gantt a espera vê-se na barra e muda-se com um toque", () => {
    const { S, d, A, p, ti, t } = comEspera();
    t.dur += 1; // o dia da espera
    const ctx = { S, A, run: (fn: () => void) => { fn(); r.rerender(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    const r = render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
    const plano = screen.getByRole("region", { name: "O plano vivo" });
    expect(within(plano).getByText(/Espera \(secagem\)/)).toBeTruthy();
    const dur0 = p.tasks[ti].dur;
    fireEvent.click(within(plano).getByRole("button", { name: /1 dia de espera \(secagem\)\. Tirar ou mudar/ }));
    fireEvent.click(screen.getByRole("button", { name: "Mais um dia de espera" }));
    expect(p.tasks[ti].dur).toBe(dur0 + 1);
    expect(within(plano).getByRole("button", { name: /2 dias de espera/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tirar a espera" }));
    expect(p.tasks[ti].dur).toBe(dur0 - 1);
    expect(within(plano).queryByRole("button", { name: /de espera/ })).toBeNull();
  });
});
