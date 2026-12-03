// 3/12 (Rúben: «permitir drag and drop imagens»): largar ou colar fotografias junta só as imagens.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ZonaLargarFotos } from "./ZonaLargarFotos";

afterEach(cleanup);

describe("ZonaLargarFotos", () => {
  const foto = new File(["x"], "obra.jpg", { type: "image/jpeg" }), pdf = new File(["x"], "fatura.pdf", { type: "application/pdf" });
  it("largar junta só as imagens; desligada não faz nada", () => {
    const juntar = vi.fn();
    const { rerender } = render(<ZonaLargarFotos juntar={juntar}><p>dentro</p></ZonaLargarFotos>);
    const zona = screen.getByText("dentro").parentElement!;
    fireEvent.dragEnter(zona, { dataTransfer: { types: ["Files"], files: [foto, pdf] } });
    expect(screen.getByText("Largue as fotografias aqui")).toBeTruthy();
    fireEvent.drop(zona, { dataTransfer: { types: ["Files"], files: [foto, pdf] } });
    expect(juntar).toHaveBeenCalledWith([foto]);
    expect(screen.queryByText("Largue as fotografias aqui")).toBeNull();
    rerender(<ZonaLargarFotos juntar={juntar} desligada><p>dentro</p></ZonaLargarFotos>);
    fireEvent.drop(screen.getByText("dentro").parentElement!, { dataTransfer: { types: ["Files"], files: [foto] } });
    expect(juntar).toHaveBeenCalledTimes(1);
  });
  it("colar uma imagem (Ctrl+V) também junta", () => {
    const juntar = vi.fn();
    render(<ZonaLargarFotos juntar={juntar}><p>dentro</p></ZonaLargarFotos>);
    fireEvent.paste(screen.getByText("dentro").parentElement!, { clipboardData: { items: [{ getAsFile: () => foto }] } });
    expect(juntar).toHaveBeenCalledWith([foto]);
  });
});
