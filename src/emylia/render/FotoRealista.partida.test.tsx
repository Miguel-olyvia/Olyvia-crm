// 14/12: a partida pelo Ctrl+clique (nota interna em FotoRealista.tsx). Clique normal, pedido normal; nada muda no ecrã.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ pedir: vi.fn(), ler: vi.fn(), assinar: vi.fn() }));
vi.mock("./renderReal", () => ({
  lerEstadoRender: h.ler,
  pedirRender: h.pedir,
  assinarRender: h.assinar,
  apagarRender: vi.fn(),
  fotosDoPedido: vi.fn(() => new Promise(() => {})),
  trabalhadorLigado: () => true,
}));
vi.mock("./cenaRender", () => ({
  pedidoRender: () => ({ versao: 2, panorama: { posicao: [1, 1, 1.6], alvo: [2, 1, 1.6] }, antes: { pecas: [] }, depois: { pecas: [] } }),
  impressaoDoPedido: async () => "a".repeat(64),
}));
vi.mock("./Panorama360", () => ({ Panorama360: () => null }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));

import { FotoRealista } from "./FotoRealista";

const pedido = { id: "p1", estado: "na_fila", impressao: "a".repeat(64), caminho_antes: "x", caminho_depois: "y", pedido_em: "", comecou_em: null, acabou_em: null, segundos: null, erro: null, precisa_assinar: false };
const ok = { ok: true, espaco: {}, modelos: [] } as never;

beforeEach(() => {
  h.pedir.mockReset(); h.ler.mockReset(); h.assinar.mockReset();
  h.ler.mockResolvedValue({ pedido: null, anterior: null, a_frente: 0, trabalhador_visto_em: null });
  h.pedir.mockResolvedValue(pedido);
});

describe("partida pelo Ctrl+clique", () => {
  it("clique normal: o pedido vai sem partida", async () => {
    render(<FotoRealista numero={1034} divisao="" titulo="Casa de banho" antes={ok} depois={ok} />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar 3D realista/ }));
    await waitFor(() => expect(h.pedir).toHaveBeenCalled());
    expect(h.pedir.mock.calls[0][4]).toBe(false);
  });

  it("Ctrl+clique (ou Cmd): o pedido vai com partida, e a janela diz o mesmo de sempre", async () => {
    render(<FotoRealista numero={1034} divisao="" titulo="Casa de banho" antes={ok} depois={ok} />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar 3D realista/ }), { ctrlKey: true });
    await waitFor(() => expect(h.pedir).toHaveBeenCalled());
    expect(h.pedir.mock.calls[0][4]).toBe(true);
    expect(await screen.findByText(/Na fila/)).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/partida|fantasma|visitante/i);
  });

  it("Cmd no Mac também conta", async () => {
    render(<FotoRealista numero={1034} divisao="" titulo="Casa de banho" antes={ok} depois={ok} />);
    fireEvent.click(screen.getByRole("button", { name: /Gerar 3D realista/ }), { metaKey: true });
    await waitFor(() => expect(h.pedir).toHaveBeenCalled());
    expect(h.pedir.mock.calls[0][4]).toBe(true);
  });
});
