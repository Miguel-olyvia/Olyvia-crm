// A miniatura da linha de produto: a foto real primeiro; senão a imagem fixa do 3D (só quando a linha entra no ecrã); senão o ícone da caixa.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sim = vi.hoisted(() => ({ renderizar: vi.fn() }));
vi.mock("./renderizadorMiniaturas", () => ({ renderizarMiniatura: sim.renderizar }));

import { limparMiniaturas } from "./cacheMiniaturas";
import { Miniatura3DOuIlustracao } from "./Miniatura3DOuIlustracao";
import type { PedidoMiniatura } from "./pedidoMiniatura";

class ObservadorFalso {
  static todos: ObservadorFalso[] = [];
  observados: Element[] = [];
  constructor(public aoMudar: (e: { isIntersecting: boolean }[]) => void, public opcoes?: IntersectionObserverInit) { ObservadorFalso.todos.push(this); }
  observe(el: Element) { this.observados.push(el); }
  disconnect() { this.observados = []; }
  unobserve() {}
  entrar() { act(() => { this.aoMudar([{ isIntersecting: true }]); }); }
}

const pedido = (chave = "k1"): PedidoMiniatura => ({ chave, glbUrl: "https://cdn.teste/a.glb" });
const IMG = "data:image/webp;base64,AAAA";
const montar = (props: Partial<Parameters<typeof Miniatura3DOuIlustracao>[0]> = {}) =>
  render(<Miniatura3DOuIlustracao fotos={null} nome="Base de duche" k="generico" pedido={pedido()} {...props} />);

beforeEach(() => {
  ObservadorFalso.todos = [];
  limparMiniaturas();
  sim.renderizar.mockReset();
  sim.renderizar.mockResolvedValue(IMG);
  vi.stubGlobal("IntersectionObserver", ObservadorFalso);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const icone = () => document.querySelector("svg[data-ilustracao='generico']");

describe("Miniatura3DOuIlustracao", () => {
  it("com foto real mostra a foto (alt = nome) e não pede 3D", () => {
    montar({ fotos: ["https://exemplo.pt/foto.jpg"] });
    expect(screen.getByRole("img", { name: "Base de duche" }).getAttribute("src")).toBe("https://exemplo.pt/foto.jpg");
    expect(ObservadorFalso.todos).toHaveLength(0);
    expect(sim.renderizar).not.toHaveBeenCalled();
  });

  it("sem pedido (sem GLB próprio) mostra o ícone da caixa e não observa nada", () => {
    montar({ pedido: null });
    expect(icone()).not.toBeNull();
    expect(ObservadorFalso.todos).toHaveLength(0);
    expect(sim.renderizar).not.toHaveBeenCalled();
  });

  it("fora do ecrã não pede; ao entrar pede uma vez e mostra a imagem com alt = nome do produto", async () => {
    montar();
    expect(ObservadorFalso.todos[0]!.opcoes?.rootMargin).toBe("200px");
    expect(sim.renderizar).not.toHaveBeenCalled();
    expect(icone()).not.toBeNull();
    ObservadorFalso.todos[0]!.entrar();
    const img = await screen.findByRole("img", { name: "Base de duche" });
    expect(img.getAttribute("src")).toBe(IMG);
    expect(img.getAttribute("data-testid")).toBe("miniatura-3d");
    expect(sim.renderizar).toHaveBeenCalledTimes(1);
    expect(icone()).toBeNull();
  });

  it("se o desenho falha (null) fica o ícone", async () => {
    sim.renderizar.mockResolvedValue(null);
    montar();
    ObservadorFalso.todos[0]!.entrar();
    await waitFor(() => expect(sim.renderizar).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId("miniatura-3d")).toBeNull();
    expect(icone()).not.toBeNull();
  });

  it("sem IntersectionObserver não pede nada e fica o ícone", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    montar();
    expect(sim.renderizar).not.toHaveBeenCalled();
    expect(icone()).not.toBeNull();
  });

  it("desmontar antes da resposta não dá aviso nem atualiza o estado", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let resolver!: (v: string) => void;
    sim.renderizar.mockImplementation(() => new Promise<string>((res) => { resolver = res; }));
    const { unmount } = montar();
    ObservadorFalso.todos[0]!.entrar();
    await waitFor(() => expect(sim.renderizar).toHaveBeenCalledTimes(1));
    unmount();
    await act(async () => { resolver(IMG); await Promise.resolve(); });
    expect(erro).not.toHaveBeenCalled();
    erro.mockRestore();
  });

  it("desmontar (a linha saiu do ecrã) larga o pedido: o renderizador fica a saber que já ninguém o espera", async () => {
    let aindaPrecisa: (() => boolean) | undefined;
    sim.renderizar.mockImplementation((_p: PedidoMiniatura, ainda?: () => boolean) => { aindaPrecisa = ainda; return new Promise<string>(() => undefined); });
    const { unmount } = montar();
    ObservadorFalso.todos[0]!.entrar();
    await waitFor(() => expect(sim.renderizar).toHaveBeenCalledTimes(1));
    expect(aindaPrecisa?.()).toBe(true);
    unmount();
    expect(aindaPrecisa?.()).toBe(false);
  });

  it("a resposta de uma chave antiga é ignorada", async () => {
    const respostas: Record<string, (v: string) => void> = {};
    sim.renderizar.mockImplementation((p: PedidoMiniatura) => new Promise<string>((res) => { respostas[p.chave] = res; }));
    const { rerender } = montar({ pedido: pedido("velha") });
    ObservadorFalso.todos[0]!.entrar();
    await waitFor(() => expect(respostas.velha).toBeDefined());
    rerender(<Miniatura3DOuIlustracao fotos={null} nome="Base de duche" k="generico" pedido={pedido("nova")} />);
    await waitFor(() => expect(respostas.nova).toBeDefined());
    await act(async () => { respostas.velha!("data:image/webp;base64,VELHA"); await Promise.resolve(); });
    expect(screen.queryByTestId("miniatura-3d")).toBeNull();
    await act(async () => { respostas.nova!("data:image/webp;base64,NOVA"); await Promise.resolve(); });
    expect((await screen.findByTestId("miniatura-3d")).getAttribute("src")).toBe("data:image/webp;base64,NOVA");
  });
});
