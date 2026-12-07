// 7/12 (Rúben: «continua a melhorar especialmente a parte do técnico, o ecrã que ele vai ver»): o Hoje do técnico no telemóvel. O próximo
// passo numa barra ao fundo, as horas num toque, o ritmo do lado do técnico e o material por chegar à vista no cartão.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes, type Estado, type Negocio } from "./motor";
import type { Ctx } from "./pecas";
import { HojeTecnico, horasRapidas } from "./HojeTecnico";
import { obraDeExemplo } from "./estudioObra/exemploObra";
import { passoDaTarefa, proximoPassoDoTecnico } from "./passoDoTecnico";
import { trabalhoDoTecnico } from "./trabalhoObra";

afterEach(cleanup);

/** A obra de exemplo com uma tarefa do técnico dela posta hoje (começou há `passados` dias), com registos (dias antes de hoje, horas). */
function obraComTarefa(o: { passados: number; dur: number; h: number; regs?: { antes: number; horas: number }[]; estado?: "por fazer" | "em curso" }) {
  const { S, d } = obraDeExemplo();
  const p = d.obra.plano!;
  const ti = p.tasks.findIndex((t) => !t.bloqueio && t.tec && (t.exec?.estado ?? "por fazer") !== "validada" && t.exec?.estado !== "feita");
  const t = p.tasks[ti];
  // só esta tarefa é do técnico (as outras dele passam para longe), para o ecrã mostrar só ela
  p.tasks.forEach((x, i) => { if (i !== ti && x.tec === t.tec) x.dia = p.dia + 40; });
  t.dia = p.dia - o.passados; t.dur = o.dur; t.h = o.h;
  const regs = o.regs ?? [];
  if (o.estado === "por fazer") delete t.exec;
  else t.exec = { estado: "em curso", horas: regs.reduce((a, r) => a + r.horas, 0), fotos: [],
    envios: regs.map((r) => ({ q: "x", dia: p.dia - r.antes, quem: "Teste", k: "registo" as const, horas: r.horas, fotos: [] })) };
  S.role = "tecnico"; S.tec = t.tec!;
  return { S, d, p, t, ti };
}
function montar(S: Estado) {
  const A = acoes(S, () => {}, (fn) => fn());
  const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  return render(<HojeTecnico {...ctx} />);
}

describe("o próximo passo do técnico (um só)", () => {
  it("por fazer: «Começar»; em curso sem registo hoje: «Registar o dia»", () => {
    const a = obraComTarefa({ passados: 0, dur: 2, h: 16, estado: "por fazer" });
    expect(passoDaTarefa(a.S, a.d, a.ti)).toBe("comecar");
    const pa = proximoPassoDoTecnico(a.S, a.S.tec!)!;
    expect(pa).toMatchObject({ k: "comecar", rot: "Começar", alvo: `ht-antes-${a.d.id}-${a.ti}`, depois: 0 });
    const b = obraComTarefa({ passados: 1, dur: 3, h: 24, regs: [{ antes: 1, horas: 8 }] });
    expect(proximoPassoDoTecnico(b.S, b.S.tec!)).toMatchObject({ k: "registar", rot: "Registar o dia", alvo: `ht-reg-${b.d.id}-${b.ti}` });
  });
  it("já registou hoje: no último dia pede «Terminar a tarefa»; antes disso, nada (o dia está feito)", () => {
    const a = obraComTarefa({ passados: 2, dur: 3, h: 24, regs: [{ antes: 2, horas: 8 }, { antes: 1, horas: 8 }, { antes: 0, horas: 8 }] });
    expect(passoDaTarefa(a.S, a.d, a.ti)).toBe("terminar");
    const b = obraComTarefa({ passados: 1, dur: 3, h: 24, regs: [{ antes: 1, horas: 8 }, { antes: 0, horas: 8 }] });
    expect(passoDaTarefa(b.S, b.d, b.ti)).toBeNull();
    expect(proximoPassoDoTecnico(b.S, b.S.tec!)).toBeNull();
  });
  it("feita (à espera de validação), pedida a correção, ou parada por um imprevisto", () => {
    const a = obraComTarefa({ passados: 1, dur: 3, h: 24 });
    a.t.exec!.estado = "feita";
    expect(passoDaTarefa(a.S, a.d, a.ti)).toBeNull();
    a.t.exec!.estado = "corrigir";
    expect(passoDaTarefa(a.S, a.d, a.ti)).toBe("corrigir");
    a.t.exec!.estado = "em curso"; a.t.bloqueio = "im-1";
    expect(passoDaTarefa(a.S, a.d, a.ti)).toBeNull();
  });
  it("no ecrã: a barra «Agora» com a tarefa, a obra e o botão; tocar leva ao registo da tarefa", () => {
    const { S, d, t, ti } = obraComTarefa({ passados: 1, dur: 3, h: 24, regs: [{ antes: 1, horas: 8 }] });
    montar(S);
    const barra = within(screen.getByRole("region", { name: "O próximo passo" }));
    expect(barra.getByText(/^Agora/)).toBeTruthy();
    expect(barra.getByText(d.nome)).toBeTruthy();
    const alvo = document.getElementById(`ht-reg-${d.id}-${ti}`)!;
    expect(alvo).toBeTruthy();
    let foi = false;
    alvo.scrollIntoView = () => { foi = true; };
    fireEvent.click(barra.getByRole("button", { name: /Registar o dia/ }));
    expect(foi).toBe(true);
    expect(document.activeElement?.id).toBe(`reg-${ti}`);
    void t;
  });
  it("sem nada a pedir hoje, não há barra", () => {
    const { S } = obraComTarefa({ passados: 1, dur: 3, h: 24, regs: [{ antes: 1, horas: 8 }, { antes: 0, horas: 8 }] });
    montar(S);
    expect(screen.queryByRole("region", { name: "O próximo passo" })).toBeNull();
  });
});

describe("as horas num toque", () => {
  it("as previstas e as mais comuns, por ordem e sem repetir", () => {
    expect(horasRapidas(6)).toEqual([4, 6, 8]);
    expect(horasRapidas(8)).toEqual([4, 8]);
    expect(horasRapidas(2.5)).toEqual([2.5, 4, 8]);
  });
  it("tocar em «4 h» põe 4 h no registo", () => {
    const { S } = obraComTarefa({ passados: 1, dur: 3, h: 24, regs: [{ antes: 1, horas: 8 }] });
    montar(S);
    const g = within(screen.getByRole("group", { name: "Horas num toque" }));
    fireEvent.click(g.getByRole("button", { name: "4 h" }));
    expect(screen.getByRole("group", { name: "Horas de hoje" }).textContent).toContain("4 h");
    expect(g.getByRole("button", { name: "4 h" }).getAttribute("aria-pressed")).toBe("true");
  });
});

describe("o ritmo do lado do técnico", () => {
  it("quando não cabe nos dias: diz o que falta e deixa pedir mais tempo (Atrasa, já com os dias)", () => {
    const { S } = obraComTarefa({ passados: 2, dur: 4, h: 32, regs: [{ antes: 2, horas: 3 }, { antes: 1, horas: 3 }] });
    montar(S);
    const r = screen.getByRole("status", { name: "O ritmo desta tarefa" });
    expect(r.textContent).toBe("Faltam cerca de 26 h e o plano dá 2 dias úteis. Ao ritmo dos registos (3 h por dia), precisa de mais 7 dias úteis.Pedir mais tempo ao responsável");
    fireEvent.click(within(r).getByRole("button", { name: "Pedir mais tempo ao responsável" }));
    const f = within(screen.getByRole("group", { name: "Registar imprevisto" }));
    expect((f.getByRole("textbox", { name: /O que encontrou|O que se passou|O que aconteceu/i }) as HTMLTextAreaElement).value).toMatch(/^Não vou conseguir acabar .+ nos dias previstos: faltam cerca de 26 h\. $/);
  });
  it("a bom ritmo, não diz nada (sem ruído)", () => {
    const { S } = obraComTarefa({ passados: 2, dur: 4, h: 32, regs: [{ antes: 2, horas: 8 }, { antes: 1, horas: 8 }] });
    montar(S);
    expect(screen.queryByRole("status", { name: "O ritmo desta tarefa" })).toBeNull();
  });
});

describe("os alvos de toque no telemóvel (44 px)", () => {
  it("os botões do cartão da tarefa têm pelo menos min-h-11 (44 px) ou h-11/h-12", () => {
    const { S } = obraComTarefa({ passados: 1, dur: 3, h: 24, regs: [{ antes: 1, horas: 8 }] });
    const { container } = montar(S);
    const art = container.querySelector("article")!;
    const pequenos = [...art.querySelectorAll<HTMLElement>("button, a, summary")].filter((b) => !/(min-h-1[1-9]|min-h-\[|\bh-1[1-9]\b|\bh-20\b|min-h-12|min-h-14)/.test(b.className));
    expect(pequenos.map((b) => b.textContent || b.getAttribute("aria-label"))).toEqual([]);
  });
});

void ({} as Negocio); void trabalhoDoTecnico;

describe("7/12: a tarefa começada que passou os seus dias não some do Hoje", () => {
  it("fica à cabeça, marcada atrasada, e pede o registo (e pode terminar)", () => {
    // começou há 4 dias, durava 2: o último dia foi p.dia-3, vai atrasada 3 dias úteis
    const { S, d, ti } = obraComTarefa({ passados: 4, dur: 2, h: 16, regs: [{ antes: 4, horas: 8 }, { antes: 3, horas: 4 }] });
    const L = trabalhoDoTecnico(S.deals, S.tec!);
    expect(L[0]).toMatchObject({ ti });
    expect(proximoPassoDoTecnico(S, S.tec!)).toMatchObject({ k: "registar", ti });
    montar(S);
    expect(screen.getByText("atrasada 3 dias úteis")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Enviar e terminar a tarefa/ })).toBeTruthy();
    void d;
  });
  it("a que não começou e passou os dias não entra (o plano é do gestor)", () => {
    const { S } = obraComTarefa({ passados: 4, dur: 2, h: 16, estado: "por fazer" });
    expect(trabalhoDoTecnico(S.deals, S.tec!)).toEqual([]);
  });
});
