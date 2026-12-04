// 4/12 (Rúben, em obra): as indicações para a equipa numa tarefa: a nota e as fotografias de onde é (ex.: as áreas a retificar).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TECS, acoes, seed, MAX_FOTOS_NOTA, type Estado, type Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { IndicacoesTarefa } from "./IndicacoesTarefa";
import { HojeTecnico } from "../HojeTecnico";

afterEach(cleanup);

const FOTO = (n: number) => `data:image/png;base64,iVBORw0KGgo${n}`;

function montar(role: Estado["role"] = "operacoes") {
  const S: Estado = seed();
  S.role = role;
  const d = S.deals.find((x) => x.obra) as Negocio;
  const T = TECS[0].id;
  d.obra.plano = { tasks: [{ nome: "Retificação de medidas", svcs: [], dia: 0, dur: 1, sk: TECS[0].sk, h: 4, tec: T }], estado: "em curso", dia: 0, origem: "orcamento", inicio: "2027-03-01" };
  const A = acoes(S, () => {}, (fn) => fn());
  const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  return { S, A, d, ctx, t: () => d.obra.plano!.tasks[0], avisos: () => d.obra.plano!.avisos ?? [] };
}

describe("indicações para a equipa (4/12)", () => {
  it("a nota grava-se ao sair do campo e o técnico é avisado", () => {
    const { ctx, d, t, avisos } = montar();
    render(<IndicacoesTarefa ctx={ctx} d={d} ti={0} mexe />);
    const campo = screen.getByRole("textbox", { name: "Nota para a equipa" });
    fireEvent.focus(campo);
    fireEvent.change(campo, { target: { value: "Retificar a parede do lado da janela" } });
    fireEvent.blur(campo);
    expect(t().nota).toBe("Retificar a parede do lado da janela");
    expect(avisos().some((a) => a.ti === 0 && /indicações novas \(uma nota\)/.test(a.t))).toBe(true);
  });

  it("as fotografias juntam-se e tiram-se pela tarefa; o técnico é avisado das novas", () => {
    const { A, d, t, avisos, ctx } = montar();
    A.indicacoesTarefa(d.id, 0, { fotos: [FOTO(1), FOTO(2)] });
    expect(t().fotosNota).toEqual([FOTO(1), FOTO(2)]);
    expect(avisos().some((a) => /2 fotografias/.test(a.t))).toBe(true);
    render(<IndicacoesTarefa ctx={ctx} d={d} ti={0} mexe />);
    const lista = screen.getByRole("list", { name: "Fotografias para a equipa" });
    expect(within(lista).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Tirar a fotografia 1" }));
    expect(t().fotosNota).toEqual([FOTO(2)]);
    // sem repetidas e com tecto
    A.indicacoesTarefa(d.id, 0, { fotos: [FOTO(2), FOTO(2), ...Array.from({ length: 20 }, (_, k) => FOTO(10 + k))] });
    expect(t().fotosNota).toHaveLength(MAX_FOTOS_NOTA);
    expect(new Set(t().fotosNota).size).toBe(MAX_FOTOS_NOTA);
  });

  it("quem não pode mexer só lê; sem nada, não aparece", () => {
    const { A, d, ctx } = montar();
    const { unmount } = render(<IndicacoesTarefa ctx={ctx} d={d} ti={0} mexe={false} />);
    expect(screen.queryByRole("region", { name: "Indicações para a equipa" })).toBeNull();
    unmount();
    A.indicacoesTarefa(d.id, 0, { nota: "Ver a fissura no teto", fotos: [FOTO(1)] });
    render(<IndicacoesTarefa ctx={ctx} d={d} ti={0} mexe={false} />);
    const s = screen.getByRole("region", { name: "Indicações para a equipa" });
    expect(within(s).getByText("Ver a fissura no teto")).toBeTruthy();
    expect(within(s).queryByRole("textbox")).toBeNull();
    expect(within(s).getByRole("button", { name: "Ampliar a fotografia 1" })).toBeTruthy();
  });

  it("sem permissão de planear (e sem ser o supervisor da obra), nada muda", () => {
    const { A, d, t } = montar("tecnico" as Estado["role"]);
    A.indicacoesTarefa(d.id, 0, { nota: "não devia ficar", fotos: [FOTO(1)] });
    expect(t().nota).toBeUndefined();
    expect(t().fotosNota).toBeUndefined();
  });

  it("o técnico vê a nota e as fotografias no Hoje dele", () => {
    Element.prototype.scrollIntoView = function () {};
    const S: Estado = seed();
    const A = acoes(S, () => {}, (fn) => fn());
    const d = S.deals.find((x) => x.id === 1022)! as Negocio;
    const ti = d.obra.plano!.tasks.findIndex((t) => !t.exec && t.tec);
    S.role = "operacoes";
    A.indicacoesTarefa(d.id, ti, { nota: "Retificar o canto junto à janela", fotos: [FOTO(1), FOTO(2)] });
    S.role = "tecnico"; S.tec = d.obra.plano!.tasks[ti].tec!;
    A.comecarTarefa(d.id, ti);
    render(<HojeTecnico {...({ S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx)} />);
    const g = screen.getAllByRole("group", { name: "Indicações para a equipa" })[0];
    expect(within(g).getByText(/Retificar o canto junto à janela/)).toBeTruthy();
    expect(within(g).getAllByRole("button", { name: /Ampliar a fotografia/ })).toHaveLength(2);
  });
});
