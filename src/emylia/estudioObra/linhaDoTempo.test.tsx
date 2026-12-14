// 14/12 (Rúben, na 1056: «uma linha do tempo interativa e com animação» na Execução): os blocos pelas fases com o estado de cada tarefa,
// a fase que filtra a lista por baixo e o clique que abre o mesmo painel da lista.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { EstudioObra } from "./EstudioObra";
import { obraDeExemplo } from "./exemploObra";

afterEach(cleanup);

function montar() {
  const { S, d } = obraDeExemplo();
  const A = acoes(S, () => {}, (fn) => fn());
  const ctx = { S, A, run: (fn: () => void) => { fn(); r.rerender(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  const r = render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
  fireEvent.click(screen.getByRole("tab", { name: /Execução/ }));
  return { d, linha: screen.getByRole("region", { name: "Linha do tempo da obra" }) };
}

describe("a linha do tempo da Execução", () => {
  it("um bloco por tarefa, com o estado e o atraso", () => {
    const { d, linha } = montar();
    const blocos = linha.querySelectorAll("[data-bloco-linha]");
    expect(blocos.length).toBe(d.obra.plano!.tasks.length);
    expect(within(linha).getByRole("button", { name: /^Revestimento de parede · Atrasada · 1 dia de atraso/ })).toBeTruthy();
    expect(within(linha).getByRole("button", { name: /^Canalização · Feita, por validar/ })).toBeTruthy();
    expect(within(linha).getByRole("button", { name: "Hoje" })).toBeTruthy();
  });
  it("a fase filtra a lista por baixo; «Todas» volta a mostrar tudo", () => {
    const { linha } = montar();
    expect(screen.getByRole("region", { name: "Por validar" })).toBeTruthy();
    fireEvent.click(within(linha).getByRole("button", { name: /Fase 3/ }));
    expect(screen.queryByRole("region", { name: "Por validar" })).toBeNull(); // a Canalização é da fase 2
    expect(screen.getByRole("region", { name: "Atrasadas" })).toBeTruthy();
    fireEvent.click(within(linha).getByRole("button", { name: "Todas" }));
    expect(screen.getByRole("region", { name: "Por validar" })).toBeTruthy();
  });
  it("mudar o estado na lista muda o bloco (o plano muda no lugar)", () => {
    const { linha } = montar();
    const grupo = screen.getByRole("region", { name: "Por validar" });
    fireEvent.click(within(grupo).getByRole("button", { name: "Validar" }));
    expect(within(linha).getByRole("button", { name: /^Canalização · Validada/ })).toBeTruthy();
  });
  it("o clique num bloco abre o painel da tarefa, como a lista", () => {
    const { linha } = montar();
    fireEvent.click(within(linha).getByRole("button", { name: /^Revestimento de parede/ }));
    expect(screen.getByRole("button", { name: "Fechar a tarefa" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "A execução" })).toBeTruthy();
  });
});
