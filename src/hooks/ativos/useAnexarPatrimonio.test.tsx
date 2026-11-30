// P6: o envio de um ficheiro para um ativo, uma licença ou uma linha. Pede o URL assinado, sobe o ficheiro para a quarentena e pede à Edge Function que o confirme
// (ela lê a assinatura REAL). O hook NUNCA lança: o erro fica em `envios` e no resultado. Depois de enviar, refazem-se as leituras do ativo, das licenças e das linhas.
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const m = vi.hoisted(() => ({ pedir: vi.fn(), confirmar: vi.fn(), remover: vi.fn(), enviar: vi.fn(), ver: vi.fn() }));
vi.mock("./anexoPatrimonioEdge", () => ({
  pedirUploadAnexoPatrimonio: m.pedir,
  confirmarAnexoPatrimonio: m.confirmar,
  removerAnexoPatrimonio: m.remover,
  verAnexoPatrimonio: m.ver,
}));
vi.mock("@/lib/hr/envioQuarentena", () => ({ enviarParaQuarentenaComMotivo: m.enviar }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: vi.fn() }));

import { captureFlowError } from "@/lib/observability/captureFlowError";
import { useAnexarPatrimonio } from "./useAnexarPatrimonio";

const ANEXO = "9f8e7d6c-aaaa-4bbb-8ccc-ddddeeeeffff";
const ficheiro = (extra: Partial<{ name: string; type: string; size: number }> = {}) => {
  const f = new File([new Uint8Array(1000)], extra.name ?? "participacao.pdf", { type: extra.type ?? "application/pdf" });
  if (extra.size !== undefined) Object.defineProperty(f, "size", { value: extra.size });
  return f;
};

let cliente: QueryClient;
const embrulho = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;

beforeEach(() => {
  cliente = new QueryClient();
  m.pedir.mockReset().mockResolvedValue({ ok: true, codigo: null, data: { anexoId: ANEXO, caminho: "o/ativo/a/x.bin", uploadToken: "tok" } });
  m.enviar.mockReset().mockResolvedValue({ ok: true, motivo: null });
  m.confirmar.mockReset().mockResolvedValue({ ok: true, codigo: null, data: { anexo: { id: ANEXO, tipo: "participacao", nome_original: "participacao.pdf", tamanho: 1000, mime: "application/pdf", created_at: "2026-11-30T10:00:00Z" } } });
  m.remover.mockReset().mockResolvedValue({ ok: true, codigo: null, data: {} });
  vi.mocked(captureFlowError).mockClear();
});
afterEach(cleanup);

describe("useAnexarPatrimonio", () => {
  it("envia: pede o URL (com o alvo e o tipo), sobe para a quarentena DO PATRIMONIO e confirma; o resultado traz o anexo aceite", async () => {
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.enviar>> | undefined;
    await act(async () => { r = await result.current.enviar("ativo", "a1", "participacao", ficheiro()); });
    expect(r?.ok).toBe(true);
    expect(r?.anexo?.id).toBe(ANEXO);
    expect(m.pedir).toHaveBeenCalledWith({ alvo: "ativo", alvoId: "a1", tipo: "participacao", nome: "participacao.pdf", tamanho: 1000, mime: "application/pdf" });
    expect(m.enviar).toHaveBeenCalledTimes(1);
    expect(m.enviar.mock.calls[0][0]).toBe("o/ativo/a/x.bin");
    expect(m.enviar.mock.calls[0][1]).toBe("tok");
    // O quinto argumento diz que o bucket é o da quarentena do património (o do RH é o valor por omissão).
    expect(m.enviar.mock.calls[0][4]).toBe("patrimonio-documentos-quarantine");
    expect(m.confirmar).toHaveBeenCalledWith({ anexoId: ANEXO });
    expect(Object.keys(result.current.envios)).toHaveLength(0);
  });

  it("recusa localmente o que a Edge Function recusaria (formato, tamanho, vazio) sem chamar ninguém", async () => {
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.enviar>> | undefined;
    await act(async () => { r = await result.current.enviar("ativo", "a1", "foto", ficheiro({ type: "image/gif", name: "a.gif" })); });
    expect(r).toMatchObject({ ok: false, codigo: "anexo_formato_invalido" });
    await act(async () => { r = await result.current.enviar("ativo", "a1", "foto", ficheiro({ size: 16 * 1024 * 1024 })); });
    expect(r).toMatchObject({ ok: false, codigo: "anexo_demasiado_grande" });
    expect(m.pedir).not.toHaveBeenCalled();
    const envios = Object.values(result.current.envios);
    expect(envios.at(-1)).toMatchObject({ fase: "erro", codigoErro: "anexo_demasiado_grande" });
  });

  it("uma recusa da Edge Function (sem permissão) fica no envio, não lança, e não sobe nada", async () => {
    m.pedir.mockResolvedValue({ ok: false, codigo: "sem_permissao", data: null });
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.enviar>> | undefined;
    await act(async () => { r = await result.current.enviar("linha", "l1", "fatura", ficheiro()); });
    expect(r).toMatchObject({ ok: false, codigo: "sem_permissao", anexo: null });
    expect(m.enviar).not.toHaveBeenCalled();
    expect(Object.values(result.current.envios)[0]).toMatchObject({ tipo: "fatura", fase: "erro", codigoErro: "sem_permissao" });
  });

  it("se o PUT falha liberta a reserva (melhor esforço) e diz anexo_falha_envio; se o tempo esgota diz anexo_falha_envio_tempo", async () => {
    m.enviar.mockResolvedValueOnce({ ok: false, motivo: "falha" });
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.enviar>> | undefined;
    await act(async () => { r = await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    expect(r).toMatchObject({ ok: false, codigo: "anexo_falha_envio" });
    await waitFor(() => expect(m.remover).toHaveBeenCalledWith(ANEXO));
    m.enviar.mockResolvedValueOnce({ ok: false, motivo: "tempo_esgotado" });
    await act(async () => { r = await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    expect(r).toMatchObject({ ok: false, codigo: "anexo_falha_envio_tempo" });
  });

  it("uma recusa do ficheiro real (assinatura falsa) volta como o código do servidor", async () => {
    m.confirmar.mockResolvedValue({ ok: false, codigo: "anexo_formato_invalido", data: null });
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.enviar>> | undefined;
    await act(async () => { r = await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    expect(r).toMatchObject({ ok: false, codigo: "anexo_formato_invalido" });
    // Nunca se remove a reserva depois de um confirmar falhado: o servidor pode já ter promovido o ficheiro.
    expect(m.remover).not.toHaveBeenCalled();
  });

  it("nunca lança: uma excepção inesperada vira anexo_falha_envio", async () => {
    m.pedir.mockRejectedValue(new Error("rede"));
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.enviar>> | undefined;
    await act(async () => { r = await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    expect(r).toMatchObject({ ok: false, codigo: "anexo_falha_envio" });
  });

  it("depois de enviar refazem-se as leituras do ativo, das licenças e das linhas (e só então)", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    await act(async () => { await result.current.enviar("ativo", "a1", "participacao", ficheiro()); });
    const chaves = invalidar.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0]);
    expect(chaves).toEqual(expect.arrayContaining(["ativos", "ativos-licencas", "ativos-linhas"]));
    invalidar.mockClear();
    m.pedir.mockResolvedValueOnce({ ok: false, codigo: "sem_permissao", data: null });
    await act(async () => { await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    expect(invalidar).not.toHaveBeenCalled();
  });

  it("um confirmar que perde a resposta (tempo esgotado ou sem rede: código nulo) também refaz as leituras: o servidor pode já ter promovido o ficheiro e a lista é a fonte de verdade", async () => {
    m.confirmar.mockResolvedValue({ ok: false, codigo: null, data: null });
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    let r: Awaited<ReturnType<typeof result.current.enviar>> | undefined;
    await act(async () => { r = await result.current.enviar("ativo", "a1", "participacao", ficheiro()); });
    expect(r).toMatchObject({ ok: false, codigo: "anexo_falha_envio" });
    const chaves = invalidar.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0]);
    expect(chaves).toEqual(expect.arrayContaining(["ativos", "ativos-licencas", "ativos-linhas"]));
    // Nunca se remove a reserva: o ficheiro pode estar confirmado.
    expect(m.remover).not.toHaveBeenCalled();
  });

  it("um confirmar recusado com um código do servidor (ficheiro que não serve) não refaz as leituras", async () => {
    m.confirmar.mockResolvedValue({ ok: false, codigo: "anexo_formato_invalido", data: null });
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    await act(async () => { await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    expect(invalidar).not.toHaveBeenCalled();
  });

  it("limparErros tira os envios falhados e deixa os que ainda correm", async () => {
    m.pedir.mockResolvedValueOnce({ ok: false, codigo: "sem_permissao", data: null });
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    await act(async () => { await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    expect(Object.values(result.current.envios)).toHaveLength(1);
    act(() => result.current.limparErros());
    expect(Object.keys(result.current.envios)).toHaveLength(0);
  });

  it("se libertar a reserva falha, regista só o TIPO da falha: nunca o id do anexo nem o caminho", async () => {
    m.enviar.mockResolvedValueOnce({ ok: false, motivo: "falha" });
    m.remover.mockResolvedValueOnce({ ok: false, codigo: "sem_permissao", data: null });
    const { result } = renderHook(() => useAnexarPatrimonio(), { wrapper: embrulho });
    await act(async () => { await result.current.enviar("ativo", "a1", "foto", ficheiro()); });
    await waitFor(() => expect(m.remover).toHaveBeenCalledWith(ANEXO));
    await waitFor(() => {
      const mensagens = vi.mocked(captureFlowError).mock.calls.map((c) => (c[0] as Error).message);
      expect(mensagens).toContain("patrimonio-anexo: libertar_reserva: sem_permissao");
    });
    const todas = vi.mocked(captureFlowError).mock.calls.map((c) => (c[0] as Error).message).join("|");
    expect(todas).not.toContain(ANEXO);
    expect(todas).not.toContain("o/ativo/a/x.bin");
  });
});
