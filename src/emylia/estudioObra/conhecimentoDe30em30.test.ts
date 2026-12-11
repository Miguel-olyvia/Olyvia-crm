// 11/12 (desempenho): a página grava a base de conhecimento de 30 em 30 min, também entre recargas e separadores (antes, cada recarga
// dos Negócios regravava as ~900 linhas).
import { beforeEach, describe, expect, it, vi } from "vitest";

const gravar = vi.fn(async () => 1);
vi.mock("../conhecimentoOlyvia", () => ({ gravarConhecimento: (...a: unknown[]) => gravar(...(a as [])), itensDoConhecimento: () => [] }));
vi.mock("../estadoVivo", () => ({ lerEstadoVivo: () => ({ org: "org-1" }) }));
vi.mock("../permissoes", () => ({ podeNeg: () => true }));

const T = Date.parse("2026-12-11T11:00:00Z");
const S = { S: { role: "operacoes" } } as never;

describe("base de conhecimento de 30 em 30 min", () => {
  beforeEach(() => { gravar.mockClear(); localStorage.clear(); vi.resetModules(); });

  it("não regrava depois de recarregar a página se a última gravação foi há menos de 30 min", async () => {
    const a = await import("./VigiaAgentes");
    expect(await a.atualizarConhecimento(S, T)).toBe(true);
    vi.resetModules(); // como uma recarga: a memória do módulo volta a zero, fica o browser
    const b = await import("./VigiaAgentes");
    expect(await b.atualizarConhecimento(S, T + 5 * 60_000)).toBe(false);
    expect(await b.atualizarConhecimento(S, T + b.CONHECIMENTO_MS)).toBe(true);
    expect(gravar).toHaveBeenCalledTimes(2);
  });

  it("um relógio que andou para trás não bloqueia a gravação", async () => {
    localStorage.setItem("olyvia:conhecimento:ultima:org-1", String(T + 24 * 3600_000));
    const a = await import("./VigiaAgentes");
    expect(await a.atualizarConhecimento(S, T)).toBe(true);
  });
});
