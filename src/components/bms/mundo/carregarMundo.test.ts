import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { carregarMundo, importacao, reporMundo, temWebGL } from "./carregarMundo";

const original = importacao.importar, modulo = { default: () => null } as never;
beforeEach(reporMundo); afterEach(() => { importacao.importar = original; });

describe("carregar o Mundo", () => {
  it("pede uma vez só, mesmo a dois ao mesmo tempo", async () => {
    const f = (importacao.importar = vi.fn(async () => modulo)); const [a, b] = await Promise.all([carregarMundo(), carregarMundo()]);
    expect(a).toBe(b); await carregarMundo(); expect(f).toHaveBeenCalledTimes(1);
  });
  it("uma falha de rede tenta outra vez, e a falha não fica guardada", async () => {
    let n = 0; const f = (importacao.importar = vi.fn(async () => { if (++n < 2) throw new Error("rede"); return modulo; })); await expect(carregarMundo(2, 1)).resolves.toBe(modulo); expect(f).toHaveBeenCalledTimes(2);
    reporMundo(); importacao.importar = vi.fn(async () => { throw new Error("rede"); }); await expect(carregarMundo(2, 1)).rejects.toThrow("rede"); importacao.importar = vi.fn(async () => modulo); await expect(carregarMundo(1, 1)).resolves.toBe(modulo);
  });
  it("sem WebGL diz que não há 3D", () => { expect(temWebGL()).toBe(false); });
});
