// 11/12 (desempenho): os pedidos secundários esperam pela página pesada (prioridadeCarga.ts)
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_ESPERA_MS, depoisDoPrincipal, libertarSecundarios, reporPrioridade, secundariosLivres } from "./prioridadeCarga";

const ir = (caminho: string) => window.history.replaceState(null, "", caminho);

describe("prioridade da carga", () => {
  afterEach(() => { reporPrioridade(null); vi.useRealTimers(); ir("/"); });

  it("numa página leve, nada espera", async () => {
    ir("/utilizadores");
    expect(secundariosLivres()).toBe(true);
    await expect(depoisDoPrincipal()).resolves.toBeUndefined();
  });

  it("nos negócios, espera até a página mostrar os dados", async () => {
    ir("/negocios?vista=operacoes");
    expect(secundariosLivres()).toBe(false);
    let foi = false;
    void depoisDoPrincipal().then(() => { foi = true; });
    await Promise.resolve();
    expect(foi).toBe(false);
    libertarSecundarios();
    await Promise.resolve();
    expect(foi).toBe(true);
    expect(secundariosLivres()).toBe(true);
  });

  it("uma página que nunca fica pronta não deixa o menu sem contadores: solta-se ao fim do tempo máximo", async () => {
    vi.useFakeTimers();
    ir("/home");
    expect(secundariosLivres()).toBe(false);
    vi.advanceTimersByTime(MAX_ESPERA_MS + 1);
    expect(secundariosLivres()).toBe(true);
  });
});
