// 11/12: se o ficheiro do botão da voz não chegar (deploy a meio), a página continua, só sem o botão.
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

vi.mock("./OlyviaComando", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

describe("OlyviaComandoLazy", () => {
  it("não derruba a página quando o botão da voz não carrega", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const { OlyviaComandoLazy } = await import("./OlyviaComandoLazy");
    render(<main><p>O resto da página</p><OlyviaComandoLazy /></main>);
    await vi.advanceTimersByTimeAsync(5000);
    await waitFor(() => expect(aviso).toHaveBeenCalled());
    expect(screen.getByText("O resto da página")).toBeInTheDocument();
    aviso.mockRestore();
    erro.mockRestore();
    vi.useRealTimers();
  });
});
