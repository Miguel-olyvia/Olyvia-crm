// BMG-Services (23/12): a duração prevista (textos, carga, campo) e o detalhe das tarefas da Agenda.
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { BlocoAgendaF4 } from "@/hooks/bmg/tiposF4";
import { CampoDuracao } from "./CampoDuracao";
import { cargaPctSemana, erroDuracao, textoDuracao, textoHorasDe } from "./duracao";
import { linhasDetalhe } from "./agenda/DetalheTarefa";
import { ListaSemDuracao, tarefasSemDuracao } from "./agenda/SemDuracao";

describe("regras da duração", () => {
  it("textos", () => {
    expect([30, 60, 90, 485].map(textoDuracao)).toEqual(["30 min", "1h", "1h30", "8h05"]);
    expect(textoHorasDe(390, 480)).toBe("6h30 de 8h");
    expect(textoHorasDe(0, 2400)).toBe("0h de 40h");
    expect(textoHorasDe(120, null)).toBe("2h");
  });
  it("obrigatória e limites", () => {
    expect(erroDuracao(null, true)).toBeTruthy();
    expect(erroDuracao(null, false)).toBeUndefined();
    expect(erroDuracao(3, false)).toBeTruthy();
    expect(erroDuracao(60, true)).toBeUndefined();
  });
  it("a carga: horas sobre o contrato; sem durações é a regra antiga (20 tarefas = 100 %)", () => {
    expect(cargaPctSemana(1920, 0, 2400)).toBe(80);
    expect(cargaPctSemana(0, 7, null)).toBe(35);
    expect(cargaPctSemana(0, 25, 2400)).toBe(100);
    expect(cargaPctSemana(600, 2, 1200)).toBe(60);
  });
});

function Campo({ inicial = null as number | null, ver }: { inicial?: number | null; ver: (v: number | null) => void }) {
  const [v, setV] = useState(inicial);
  return <CampoDuracao valor={v} aoMudar={(x) => { setV(x); ver(x); }} />;
}
describe("CampoDuracao", () => {
  it("horas, minutos e atalhos dão os minutos; apagar deixa por preencher", () => {
    const ver = vi.fn();
    render(<Campo ver={ver} />);
    fireEvent.change(screen.getByLabelText("Duração prevista: horas"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Duração prevista: minutos"), { target: { value: "45" } });
    expect(ver).toHaveBeenLastCalledWith(105);
    fireEvent.click(screen.getByRole("button", { name: "1h30" }));
    expect(ver).toHaveBeenLastCalledWith(90);
    expect(screen.getByLabelText("Duração prevista: minutos")).toHaveValue("30");
    fireEvent.change(screen.getByLabelText("Duração prevista: horas"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Duração prevista: minutos"), { target: { value: "" } });
    expect(ver).toHaveBeenLastCalledWith(null);
  });
});

const b = (o: Partial<BlocoAgendaF4>): BlocoAgendaF4 => ({
  dia: "2026-12-23", pessoa_id: "p", tipo: "limpeza", ref_id: "l", edificio_id: "e", edificio_nome: "Ed. A", titulo: "Escadas", detalhe: null, atraso: false, ordem: "07",
  serie: true, pode_dia: true, pode_pessoa: true, duracao_min: null, ...o,
});
describe("tarefas sem duração", () => {
  it("cada limpeza aparece uma vez e um toque grava a duração da série", () => {
    const l = tarefasSemDuracao([b({}), b({ dia: "2026-12-24" }), b({ ref_id: "x", duracao_min: 60 }), b({ ref_id: "t", tipo: "turno" })]);
    expect(l).toHaveLength(1);
    const mover = vi.fn();
    render(<ListaSemDuracao tarefas={l} nomeDe={new Map([["p", "Ana"]])} aoMover={mover} aoFechar={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "2h" }));
    expect(mover).toHaveBeenCalledWith(expect.objectContaining({ ref: "l", duracao: 120, ambito: "serie", novoDia: null, horaInicio: null }));
  });
  it("sem permissão não há atalhos", () => {
    render(<ListaSemDuracao tarefas={[b({ pode_dia: false })]} nomeDe={new Map()} aoMover={() => undefined} aoFechar={() => undefined} />);
    expect(screen.queryByRole("button", { name: "2h" })).toBeNull();
  });
});

describe("detalhe da tarefa", () => {
  it("só mostra o que está preenchido, em português", () => {
    const l = linhasDetalhe({ tipo: "limpeza" }, { edificio: "Ed. A", morada: null, espaco: "Hall", frequencia_dias: 7, ultima_em: "2026-12-16", ultima_por: "Ana Sá" });
    expect(l).toEqual([["Zona", "Hall"], ["Frequência", "Semanal"], ["Última vez", "16/12/2026, por Ana Sá"]]);
  });
  it("a estimativa só aparece se o servidor a mandar", () => {
    const base = { edificio: null, morada: null, prioridade: "alta" as const, estado: "em_curso" };
    expect(linhasDetalhe({ tipo: "backlog" }, base).map(([r]) => r)).toEqual(["Prioridade", "Estado"]);
    expect(linhasDetalhe({ tipo: "backlog" }, { ...base, estimativa: 1850 }).map(([r]) => r)).toContain("Estimativa");
  });
});
