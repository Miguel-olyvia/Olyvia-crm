// 7/12 (Rúben: «otimiza a gestão da obra, inova ainda mais e faz testes»): o radar do ritmo (o atraso visto antes de chegar) e as contas
// da obra guardadas entre desenhos.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { acoes, type Plano, type Tarefa } from "../motor";
import type { Ctx } from "../pecas";
import { EstudioObra } from "./EstudioObra";
import { obraDeExemplo } from "./exemploObra";
import { alertasDaObra, ritmoDaTarefa } from "./alertasObra";
import { contasDaObra } from "./contasDaObra";
import { propostasDosAgentes } from "./agentes";
import { RitmoDaTarefa } from "./PaineisObra";
import { ocupacaoDosTecnicos } from "../preparacaoObra";

afterEach(cleanup);

/** Uma tarefa da obra de exemplo posta em curso: começou há `passados` dias, com registos (dia relativo a hoje, horas). */
function emCurso(regs: { antes: number; horas: number }[], o: { passados: number; dur: number; h: number; nome?: string }) {
  const { S, d } = obraDeExemplo();
  const p = d.obra.plano!;
  const ti = o.nome ? p.tasks.findIndex((t) => t.nome === o.nome) : p.tasks.findIndex((t) => !t.exec && !t.bloqueio && t.tec);
  const t = p.tasks[ti];
  t.dia = p.dia - o.passados; t.dur = o.dur; t.h = o.h;
  const horas = regs.reduce((a, r) => a + r.horas, 0);
  t.exec = { estado: "em curso", horas, fotos: [], envios: regs.map((r) => ({ q: "x", dia: p.dia - r.antes, quem: "Teste", k: "registo" as const, horas: r.horas, fotos: [] })) };
  return { S, d, p, t, ti };
}

describe("ritmoDaTarefa: o atraso antes de chegar", () => {
  it("a 3 h por dia, 26 h que faltam não cabem nos 2 dias que o plano dá", () => {
    const { p, t } = emCurso([{ antes: 2, horas: 3 }, { antes: 1, horas: 3 }], { passados: 2, dur: 4, h: 32 });
    expect(ritmoDaTarefa(t, p)).toMatchObject({ ritmo: 3, faltaH: 26, precisa: 9, restantes: 2, aMais: 7, semRegisto: 0, ultimo: p.dia - 1 });
  });
  it("ao ritmo previsto, cabe (sem aviso)", () => {
    const { S, d, p, t, ti } = emCurso([{ antes: 2, horas: 8 }, { antes: 1, horas: 8 }], { passados: 2, dur: 4, h: 32 });
    expect(ritmoDaTarefa(t, p)).toMatchObject({ aMais: 0, semRegisto: 0 });
    expect(alertasDaObra(d, S, ocupacaoDosTecnicos(S, d.id)).some((a) => a.id === `ritmo-${ti}`)).toBe(false);
  });
  it("não fala de quem ainda não leva 2 dias, de quem já tem as horas todas, nem fora da obra em curso", () => {
    const a = emCurso([{ antes: 1, horas: 1 }], { passados: 1, dur: 4, h: 32 });
    expect(ritmoDaTarefa(a.t, a.p)).toBeNull();
    const b = emCurso([{ antes: 2, horas: 20 }, { antes: 1, horas: 20 }], { passados: 2, dur: 4, h: 32 });
    expect(ritmoDaTarefa(b.t, b.p)).toBeNull();
    const c = emCurso([{ antes: 2, horas: 3 }, { antes: 1, horas: 3 }], { passados: 2, dur: 4, h: 32 });
    c.p.estado = "aprovado";
    expect(ritmoDaTarefa(c.t, c.p)).toBeNull();
  });
  it("o alerta diz o ritmo, o que custa prolongar já, e traz «Prolongar»", () => {
    const { S, d, p, t, ti } = emCurso([{ antes: 2, horas: 3 }, { antes: 1, horas: 3 }], { passados: 2, dur: 4, h: 32 });
    const al = alertasDaObra(d, S, ocupacaoDosTecnicos(S, d.id)).find((a) => a.id === `ritmo-${ti}`)!;
    expect(al).toBeTruthy();
    expect(al.nivel).toBe("atencao");
    expect(al.t).toMatch(/vai acabar 7 dias úteis depois do previsto$/);
    expect(al.sub).toMatch(/3 h por dia/);
    expect(al.sub).toMatch(/Prolongar já (empurra|não mexe)/);
    expect(al.acoes.map((x) => x.rot)).toEqual(["Prolongar 7 dias úteis", "Abrir"]);
    expect(al.acoes[0].a).toEqual({ k: "prolongar", ti, dur: t.dur + 7 });
    // é uma proposta do Agente do Plano, que pede sempre a decisão (não se aplica sozinha)
    const pr = propostasDosAgentes(d, S, ocupacaoDosTecnicos(S, d.id)).find((x) => x.id === `ritmo-${ti}`)!;
    expect(pr.agente).toBe("plano");
    expect(pr.auto).toBeUndefined();
    void p;
  });
  it("sem registos há 2 dias úteis: diz desde quando", () => {
    const { S, d, ti } = emCurso([{ antes: 3, horas: 8 }], { passados: 3, dur: 6, h: 48 });
    const al = alertasDaObra(d, S, ocupacaoDosTecnicos(S, d.id)).find((a) => a.id === `ritmo-${ti}`)!;
    expect(al.t).toMatch(/está sem registos há 2 dias úteis$/);
    expect(al.sub).toMatch(/não regista nada desde/);
  });
  it("no painel da tarefa: o ritmo ao pé das horas", () => {
    const { p, t } = emCurso([{ antes: 2, horas: 3 }, { antes: 1, horas: 3 }], { passados: 2, dur: 4, h: 32 });
    render(<RitmoDaTarefa t={t} p={p} />);
    expect(screen.getByRole("status", { name: "Ritmo da tarefa" }).textContent).toBe("Ritmo de 3 h por dia. A este ritmo acaba 7 dias úteis depois do previsto.");
  });
  it("no painel, quem vai bem vê que cabe", () => {
    const { p, t } = emCurso([{ antes: 2, horas: 8 }, { antes: 1, horas: 8 }], { passados: 2, dur: 4, h: 32 });
    render(<RitmoDaTarefa t={t as Tarefa} p={p as Plano} />);
    expect(screen.getByRole("status", { name: "Ritmo da tarefa" }).textContent).toBe("Ritmo de 8 h por dia. Cabe nos 2 dias úteis que faltam.");
  });
});

describe("7/12: a cascata e a cauda no Gantt", () => {
  it("o alerta diz qual é a primeira tarefa que fica à espera (e de que dia para que dia)", () => {
    const { S, d } = emCurso([{ antes: 2, horas: 3 }, { antes: 1, horas: 3 }], { passados: 2, dur: 4, h: 32, nome: "Revestimento de parede" });
    const ti = d.obra.plano!.tasks.findIndex((t) => t.nome === "Revestimento de parede");
    const al = alertasDaObra(d, S, ocupacaoDosTecnicos(S, d.id)).find((a) => a.id === `ritmo-${ti}`)!;
    expect(al.sub).toMatch(/Prolongar já empurra \d+ tarefas?/);
    expect(al.sub).toMatch(/A primeira à espera é .+, que passa de .+ para .+\.$/);
  });
  it("no Gantt, a barra ganha uma cauda tracejada até onde vai ao ritmo dos registos", () => {
    const { S, d, t } = emCurso([{ antes: 2, horas: 3 }, { antes: 1, horas: 3 }], { passados: 2, dur: 4, h: 32 });
    const A = acoes(S, () => {}, (fn) => fn());
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
    const cauda = screen.getByRole("img", { name: /ao ritmo dos registos acaba 7 dias úteis depois do previsto$/ });
    expect(cauda.textContent).toBe("~+7");
    expect(cauda.getAttribute("aria-label")).toMatch(/^.+: ao ritmo/);
    void t;
  });
});

describe("as contas da obra guardam-se entre desenhos", () => {
  it("a mesma chave e a mesma obra dão o mesmo resultado (sem refazer); mexer na obra refaz", () => {
    const { S, d } = obraDeExemplo();
    const chave = {};
    const a = contasDaObra(chave, d, S), b = contasDaObra(chave, d, S);
    expect(b).toBe(a);
    d.obra.plano!.tasks[0].nome += " (mudado)";
    expect(contasDaObra(chave, d, S)).not.toBe(a);
    // outra chave (a página mudou de dados): refaz
    expect(contasDaObra({}, d, S)).not.toBe(a);
  });
  it("o Estúdio abre sem plano e depois com plano, sem rebentar (os hooks antes do «return»)", () => {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    const plano = d.obra.plano;
    d.obra.plano = undefined;
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    const r = render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
    expect(r.container.textContent).toBe("");
    d.obra.plano = plano;
    expect(() => r.rerender(<EstudioObra ctx={{ ...ctx }} d={d} fechar={() => {}} />)).not.toThrow();
    expect(screen.getAllByText(/Plano/).length).toBeGreaterThan(0);
  });
});
