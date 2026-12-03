// 3/12 (Rúben: «este drop down tem de ser mais bonito e permitir selecionar vários»): a janela de quem faz, com caixas para marcar.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TECS } from "../motor";
import { definirEquipasObra } from "./equipasObra";
import { EscolherQuem } from "./EscolherQuem";

afterEach(() => { cleanup(); definirEquipasObra([], "local"); });

describe("EscolherQuem", () => {
  const [a, b, c] = TECS.map((x) => x.id);
  const nome = (id: string) => TECS.find((x) => x.id === id)!.n;
  it("marca várias pessoas, uma a uma e a equipa toda, e volta ao técnico da tarefa", () => {
    definirEquipasObra([{ id: "eq", nome: "Equipa 1", membros: [a, b, c], ativa: true }], "local");
    const escolher = vi.fn();
    const { rerender } = render(<EscolherQuem tecs={[a]} tecTarefa={c} nome="«Partir»" escolher={escolher} />);
    fireEvent.click(screen.getByRole("button", { name: "Quem faz «Partir»" }));
    const g = screen.getByRole("group", { name: "Quem faz «Partir»" });
    expect(within(g).getByRole("menuitemcheckbox", { name: new RegExp(nome(a)) }).getAttribute("aria-checked")).toBe("true");
    // juntar outra pessoa sem perder a primeira: enquanto está aberta nada se grava (a janela não foge); grava ao carregar em «Feito»
    fireEvent.click(within(g).getByRole("menuitemcheckbox", { name: new RegExp(nome(b)) }));
    expect(escolher).not.toHaveBeenCalled();
    expect(within(g).getByRole("menuitemcheckbox", { name: new RegExp(nome(b)) }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Feito" }));
    expect(escolher).toHaveBeenLastCalledWith([a, b]);
    // a equipa toda
    rerender(<EscolherQuem tecs={[a, b]} tecTarefa={c} nome="«Partir»" escolher={escolher} />);
    fireEvent.click(screen.getByRole("button", { name: "Quem faz «Partir»" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Quem faz «Partir»" })).getByRole("button", { name: /Toda \(3\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "Feito" }));
    expect(escolher).toHaveBeenLastCalledWith([a, b, c]);
    rerender(<EscolherQuem tecs={[a, b, c]} tecTarefa={c} nome="«Partir»" escolher={escolher} />);
    fireEvent.click(screen.getByRole("button", { name: "Quem faz «Partir»" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Quem faz «Partir»" })).getByRole("button", { name: /Toda a equipa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Feito" }));
    expect(escolher).toHaveBeenLastCalledWith([]);
    // o técnico da tarefa; fechar sem mudar nada não grava
    rerender(<EscolherQuem tecs={[a]} tecTarefa={c} nome="«Partir»" escolher={escolher} />);
    fireEvent.click(screen.getByRole("button", { name: "Quem faz «Partir»" }));
    fireEvent.click(within(screen.getByRole("group", { name: "Quem faz «Partir»" })).getByRole("menuitemradio"));
    fireEvent.click(screen.getByRole("button", { name: "Feito" }));
    expect(escolher).toHaveBeenLastCalledWith([]);
    const n = escolher.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Quem faz «Partir»" }));
    fireEvent.click(screen.getByRole("button", { name: "Feito" }));
    expect(escolher.mock.calls.length).toBe(n);
  });
  it("procura sem acentos", () => {
    render(<EscolherQuem tecs={[]} nome="«Partir»" escolher={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Quem faz «Partir»" }));
    const alvo = nome(b);
    fireEvent.change(screen.getByRole("textbox", { name: "Procurar pessoa" }), { target: { value: alvo.split(" ")[0].normalize("NFD").replace(/[̀-ͯ]/g, "") } });
    expect(within(screen.getByRole("group", { name: "Quem faz «Partir»" })).getAllByRole("menuitemcheckbox").length).toBeGreaterThan(0);
  });
});
