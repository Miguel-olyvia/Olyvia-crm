// P6: abrir e remover um documento. `ver` abre o separador logo no clique (o bloqueador de janelas não o impede) e põe-lhe o URL assinado quando a Edge Function o dá;
// se ela recusar, fecha o separador e devolve o código. `remover` refaz as leituras quando correu (ou quando o documento já não existia). Nunca lançam.
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const m = vi.hoisted(() => ({ ver: vi.fn(), remover: vi.fn() }));
vi.mock("./anexoPatrimonioEdge", () => ({ verAnexoPatrimonio: m.ver, removerAnexoPatrimonio: m.remover }));

import { useAnexosPatrimonio } from "./useAnexosPatrimonio";

let cliente: QueryClient;
const embrulho = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
const aba = { opener: {} as unknown, close: vi.fn(), location: { href: "" } };

beforeEach(() => {
  cliente = new QueryClient();
  aba.opener = {};
  aba.close.mockReset();
  aba.location.href = "";
  vi.spyOn(window, "open").mockReturnValue(aba as unknown as Window);
  m.ver.mockReset().mockResolvedValue({ ok: true, codigo: null, data: { url: "https://storage.exemplo/x?t=1", nomeOriginal: "f.pdf", mime: "application/pdf" } });
  m.remover.mockReset().mockResolvedValue({ ok: true, codigo: null, data: {} });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useAnexosPatrimonio", () => {
  it("ver: abre o separador já (em branco), e põe-lhe o URL assinado quando a Edge Function o dá; o separador não fica com acesso à janela de origem", async () => {
    const { result } = renderHook(() => useAnexosPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.ver>> | undefined;
    await act(async () => { r = await result.current.ver("a1"); });
    expect(r).toEqual({ ok: true, codigo: null });
    expect(window.open).toHaveBeenCalledWith("", "_blank");
    expect(aba.location.href).toBe("https://storage.exemplo/x?t=1");
    expect(aba.opener).toBeNull();
    expect(m.ver).toHaveBeenCalledWith("a1");
  });

  it("ver: se a Edge Function recusa, fecha o separador em branco e devolve o código", async () => {
    m.ver.mockResolvedValue({ ok: false, codigo: "sem_permissao", data: null });
    const { result } = renderHook(() => useAnexosPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.ver>> | undefined;
    await act(async () => { r = await result.current.ver("a1"); });
    expect(r).toEqual({ ok: false, codigo: "sem_permissao" });
    expect(aba.close).toHaveBeenCalledTimes(1);
    expect(aba.location.href).toBe("");
  });

  it("ver: se o separador foi bloqueado, abre o URL numa janela nova sem ligação à origem", async () => {
    vi.spyOn(window, "open").mockReturnValueOnce(null).mockReturnValue(null);
    const { result } = renderHook(() => useAnexosPatrimonio(), { wrapper: embrulho });
    await act(async () => { await result.current.ver("a1"); });
    expect(window.open).toHaveBeenLastCalledWith("https://storage.exemplo/x?t=1", "_blank", "noopener,noreferrer");
  });

  it("remover: refaz as leituras quando correu e quando o documento já não existia; não as refaz numa recusa de permissão", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useAnexosPatrimonio(), { wrapper: embrulho });
    await act(async () => { await result.current.remover("a1"); });
    expect(invalidar.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0])).toEqual(expect.arrayContaining(["ativos", "ativos-licencas", "ativos-linhas"]));
    invalidar.mockClear();
    m.remover.mockResolvedValue({ ok: false, codigo: "anexo_nao_encontrado", data: null });
    await act(async () => { await result.current.remover("a1"); });
    expect(invalidar).toHaveBeenCalled();
    invalidar.mockClear();
    m.remover.mockResolvedValue({ ok: false, codigo: "sem_permissao", data: null });
    let r: Awaited<ReturnType<typeof result.current.remover>> | undefined;
    await act(async () => { r = await result.current.remover("a1"); });
    expect(r).toEqual({ ok: false, codigo: "sem_permissao" });
    expect(invalidar).not.toHaveBeenCalled();
  });
});
