// 03/12 (supervisor de obra: «gerir os técnicos e as tarefas dele de validação no módulo de técnicos; vê o plano mas não mexe»).
// No ecrã dos técnicos (/tecnicos), «Por validar» mostra as tarefas feitas do técnico escolhido nas obras onde quem vê pode validar:
// quem planeia a obra, ou o supervisor dessa obra (d.f.supervisor_obra). O telemóvel do técnico fica só para ler (inert).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { HojeTecnico, porValidarDe } from "../HojeTecnico";
import { definirPermissoesReais } from "../permissoes";
import { definirPessoaDaConta } from "../supervisorObra";
import { estadoVivo } from "./planoVivo";
import { obraDeExemplo } from "./exemploObra";

afterEach(() => { cleanup(); definirPermissoesReais(null); definirPessoaDaConta(null); });

function montar(codigos: string[], supervisor: string | null) {
  const { S, d } = obraDeExemplo();
  const p = d.obra.plano!;
  const ti = p.tasks.findIndex((t) => estadoVivo(t, p) === "feita");
  const tec = p.tasks[ti].tec!;
  S.role = "tecnico"; S.view = "hoje"; S.tec = tec;
  definirPermissoesReais({ codigos: new Set(codigos), simular: false });
  definirPessoaDaConta("p-sup");
  if (supervisor) d.f.supervisor_obra = supervisor; else delete d.f.supervisor_obra;
  const A = acoes(S, () => {}, (fn) => fn());
  const ctx = {
    S, A, q: "", go: (fn: () => void) => () => fn(),
    run: (fn: () => void) => { fn(); r.rerender(<HojeTecnico {...ctx} />); },
    verTecnicos: { escolher: () => {}, soLer: !codigos.includes("negocios.obra.planear") },
  } as unknown as Ctx;
  const r = render(<HojeTecnico {...ctx} />);
  return { S, d, ti, tec, ctx };
}

const SUPERVISOR = ["negocios.obra.ver", "negocios.tecnicos.ver", "negocios.obra.executar", "negocios.obra.imprevistos", "negocios.obra.fechar"];

describe("o ecrã dos técnicos para o supervisor de obra (03/12)", () => {
  it("o supervisor da obra vê «Por validar» e valida a tarefa feita", () => {
    const { d, ti } = montar(SUPERVISOR, "p-sup");
    const sec = screen.getByRole("region", { name: /Por validar/ });
    fireEvent.click(within(sec).getByRole("button", { name: /^Validar$/ }));
    expect(d.obra.plano!.tasks[ti].exec?.estado).toBe("validada");
    expect(screen.queryByRole("region", { name: /Por validar/ })).toBeNull();
  });
  it("pede correção com o motivo: a tarefa volta ao técnico, sem tarefa nova no plano", () => {
    const { d, ti } = montar(SUPERVISOR, "p-sup");
    const n = d.obra.plano!.tasks.length;
    const sec = screen.getByRole("region", { name: /Por validar/ });
    fireEvent.click(within(sec).getByRole("button", { name: "Pedir correção" }));
    fireEvent.change(within(sec).getByLabelText("O que falta corrigir"), { target: { value: "Falta a junta" } });
    fireEvent.click(within(sec).getByRole("button", { name: "Enviar ao técnico" }));
    expect(d.obra.plano!.tasks[ti].exec?.estado).toBe("corrigir");
    expect(d.obra.plano!.tasks).toHaveLength(n);
  });
  it("noutra obra (não é o supervisor dela) não há nada para validar", () => {
    const { ctx, tec } = montar(SUPERVISOR, "outra-pessoa");
    expect(porValidarDe(ctx, tec)).toHaveLength(0);
    expect(screen.queryByRole("region", { name: /Por validar/ })).toBeNull();
  });
  it("o telemóvel do técnico fica só para ler (inert) para o supervisor; quem planeia mexe", () => {
    montar(SUPERVISOR, "p-sup");
    expect(screen.getByLabelText(/só para ler/).hasAttribute("inert")).toBe(true);
    cleanup();
    montar(["negocios.obra.planear", "negocios.obra.executar"], null);
    expect(screen.queryByLabelText(/só para ler/)).toBeNull();
    expect(screen.getByRole("region", { name: /Por validar/ })).toBeTruthy();
  });
});
