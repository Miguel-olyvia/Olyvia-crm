// 3/12 (Rúben: «o gestor de obra pode diretamente clicar nas bolinhas das microtarefas para considerar terminado, e no Gantt aparece
// também a verde; se isto acontecer, no perfil do técnico aparece já como feito e validado pelo supervisor»).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { obraDeExemplo } from "./exemploObra";
import { MicrotarefasTarefa } from "./MicrotarefasTarefa";
import { definirQuemAssina } from "./quemAssina";

afterEach(() => { cleanup(); definirQuemAssina(""); });

function obra() {
  const { S, d } = obraDeExemplo();
  S.role = "operacoes";
  const avisos: string[] = [];
  const A = acoes(S, (a) => avisos.push(a.msg), (fn) => fn());
  const p = d.obra.plano!;
  p.estado = "em curso";
  const ti = p.tasks.findIndex((x) => x.exec?.estado !== "validada" && x.exec?.estado !== "feita");
  const t = p.tasks[ti];
  t.micro = [{ id: 0, n: "Partir", h: 4 }, { id: 1, n: "Tirar o entulho", h: 2 }];
  return { S, d, A, p, ti, t, avisos };
}

describe("o gestor dá uma microtarefa por feita (motor)", () => {
  it("fica marcada e validada por quem a deu; o técnico já não a desmarca; o gestor pode voltar atrás", () => {
    const { d, A, ti, t } = obra();
    expect(A.validarMicro(d.id, ti, 1, true)).toBe(true);
    expect(t.exec!.passos).toContain(1);
    expect(t.exec!.passosValidados?.["1"]?.quem).toBeTruthy();
    expect(d.hist.some((e) => /«Tirar o entulho» feita e validada por/.test(e.t))).toBe(true);
    // o técnico carrega na mesma: não se desmarca
    A.marcarPasso(d.id, ti, 1);
    expect(t.exec!.passos).toContain(1);
    // mas as outras marcam-se como sempre
    A.marcarPasso(d.id, ti, 0);
    expect(t.exec!.passos).toEqual([0, 1]);
    // o gestor volta atrás
    expect(A.validarMicro(d.id, ti, 1, false)).toBe(true);
    expect(t.exec!.passos).toEqual([0]);
    expect(t.exec!.passosValidados).toBeUndefined();
  });
  it("voltar atrás numa tarefa por começar deixa-a por começar", () => {
    const { d, A, ti, t } = obra();
    t.exec = undefined;
    A.validarMicro(d.id, ti, 0, true);
    expect(t.exec?.estado).toBe("em curso");
    A.validarMicro(d.id, ti, 0, false);
    expect(t.exec).toBeUndefined();
  });
  it("fica com o nome de quem está ligado, não o do papel", () => {
    const { d, A, ti, t } = obra();
    definirQuemAssina("Rúben Carvalho");
    A.validarMicro(d.id, ti, 0, true);
    expect(t.exec!.passosValidados?.["0"]?.quem).toBe("Rúben Carvalho");
  });
  it("só com a obra em curso e a tarefa por validar", () => {
    const { d, A, p, ti, t, avisos } = obra();
    p.estado = "aprovado";
    expect(A.validarMicro(d.id, ti, 0, true)).toBe(false);
    expect(avisos).toContain("A obra ainda não começou");
    p.estado = "em curso";
    t.exec = { estado: "validada", horas: 8, fotos: [] };
    expect(A.validarMicro(d.id, ti, 0, true)).toBe(false);
    expect(t.exec.passos).toBeUndefined();
  });
});

describe("as caixas no painel da tarefa", () => {
  it("carregar na caixa dá por feita e validada, e outra vez volta a pôr por fazer", () => {
    const { S, d, A, ti, t } = obra();
    const ctx = { S, A, run: (fn: () => void) => { fn(); r.rerender(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe cor="#000" />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    const r = render(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe cor="#000" />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Dar «Partir» por feita/ }));
    expect(t.exec!.passos).toContain(0);
    const caixa = screen.getByRole("checkbox", { name: /«Partir» feita e validada por .+\. Voltar a pôr por fazer/ });
    expect(caixa.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(caixa);
    expect(t.exec!.passos ?? []).not.toContain(0);
    expect(screen.getByRole("checkbox", { name: /Dar «Partir» por feita/ }).getAttribute("aria-checked")).toBe("false");
  });
  it("sem poder mexer, a caixa é só para ver", () => {
    const { S, d, A, ti } = obra();
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    render(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe={false} cor="#000" />);
    expect(screen.queryByRole("checkbox", { name: /Dar «Partir» por feita/ })).toBeNull();
  });
});
