import { describe, expect, it, vi } from "vitest";
import { lerComTecto } from "./leituras";

/** Páginas falsas de `n` linhas no total. */
const paginas = (n: number) =>
  vi.fn(async (de: number, ate: number) => ({ data: Array.from({ length: Math.max(0, Math.min(ate, n - 1) - de + 1) }, (_, i) => ({ i: de + i })), error: null }));

describe("lerComTecto (S2)", () => {
  it("abaixo do tecto: lista completa, sem marca", async () => {
    const r = await lerComTecto(paginas(1500), 3000);
    expect(r.data).toHaveLength(1500);
    expect(r.noTecto).toBe(false);
  });

  it("no tecto: marca noTecto (podia haver mais), nunca passa por completa", async () => {
    const r = await lerComTecto(paginas(5000), 3000);
    expect(r.data).toHaveLength(3000);
    expect(r.noTecto).toBe(true);
  });

  it("erro numa página: sem dados nem marca de tecto", async () => {
    const r = await lerComTecto(async () => ({ data: null, error: { message: "x" } }), 3000);
    expect(r).toEqual({ data: null, error: { message: "x" }, noTecto: false });
  });
});
