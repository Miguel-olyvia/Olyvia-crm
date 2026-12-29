// O 3D nunca pode impedir o login: a página aparece antes da cena, e continua lá se a cena falhar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import PalcoEntrada from "./PalcoEntrada";
import { importacao } from "./carregarCena";
import { palco } from "./palco";

const original = importacao.motor;
const montar = () => render(
  <MemoryRouter initialEntries={["/auth"]}>
    <Routes><Route element={<PalcoEntrada />}><Route path="/auth" element={<button>Entrar</button>} /></Route></Routes>
  </MemoryRouter>,
);
const cena = () => document.querySelector(".entrada")?.getAttribute("data-cena");
const comWebgl = () => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ getExtension: () => null } as never);
function motorFalso() {
  const feito = { definir: vi.fn(), reagir: vi.fn(), ponteiro: vi.fn(), tocar: vi.fn(), largar: vi.fn() };
  let opcoes: { aoPronto?: () => void; aoErro?: () => void } = {};
  function Motor(_: HTMLElement, o: typeof opcoes) { opcoes = o; return feito; }
  return { feito, modulo: { Motor } as never, pronto: () => opcoes.aoPronto?.(), erro: () => opcoes.aoErro?.() };
}

beforeEach(() => { window.scrollTo = vi.fn() as never; vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { cleanup(); importacao.motor = original; vi.restoreAllMocks(); });

describe("o palco da entrada", () => {
  it("sem WebGL não pede a cena, e a página está lá", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    importacao.motor = vi.fn();
    montar(); expect(screen.getByText("Entrar")).toBeInTheDocument();
    await waitFor(() => expect(cena()).toBe("sem")); expect(importacao.motor).not.toHaveBeenCalled();
  });
  it("a cena que não carrega não tira nada à página", async () => {
    comWebgl(); importacao.motor = vi.fn(async () => { throw new Error("rede"); });
    montar(); await waitFor(() => expect(cena()).toBe("sem")); expect(screen.getByText("Entrar")).toBeInTheDocument();
  });
  it("passa à cena o que a página diz, e larga tudo ao sair", async () => {
    comWebgl(); const m = motorFalso(); importacao.motor = async () => m.modulo;
    const { unmount } = montar(); await waitFor(() => expect(m.feito.definir).toHaveBeenCalled());
    act(() => m.pronto()); expect(cena()).toBe("viva");
    act(() => { palco.definir({ gesto: "tapa" }); palco.reagir("erro"); });
    expect(m.feito.definir).toHaveBeenLastCalledWith(expect.objectContaining({ gesto: "tapa", lugar: "casa" })); expect(m.feito.reagir).toHaveBeenCalledWith("erro");
    screen.getByText("Entrar").click(); expect(m.feito.tocar).not.toHaveBeenCalled(); // um botão não é com a ovelha
    unmount(); expect(m.feito.largar).toHaveBeenCalledTimes(1);
  });
  it("sair antes de a cena chegar larga-a na mesma", async () => {
    comWebgl(); const m = motorFalso(); let chegar = (_: never) => {};
    importacao.motor = vi.fn(() => new Promise<never>((r) => { chegar = r; }));
    const { unmount } = montar(); await waitFor(() => expect(importacao.motor).toHaveBeenCalled());
    unmount(); chegar(m.modulo); await waitFor(() => expect(m.feito.largar).toHaveBeenCalledTimes(1));
  });
  it("se o WebGL se perder a meio, fica a imagem", async () => {
    comWebgl(); const m = motorFalso(); importacao.motor = async () => m.modulo;
    montar(); await waitFor(() => expect(m.feito.definir).toHaveBeenCalled()); act(() => m.erro());
    expect(cena()).toBe("sem"); expect(m.feito.largar).toHaveBeenCalledTimes(1);
  });
});
