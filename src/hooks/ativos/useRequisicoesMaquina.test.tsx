// As requisições de uma máquina (`rpc_maquina_requisicoes_listar`): cliente tolerante, uma recusa ou a RPC por aplicar dão lista vazia.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));

import { useRequisicoesMaquina } from "./useRequisicoesMaquina";

const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
const LINHA = { id: "r1", ativo_id: "a1", saida_em: "2026-11-30T09:00:00Z", regresso_previsto_em: "2026-11-30T18:00:00Z", estado: "aberta", pessoa_nome: "Zé", destino_texto: "Obra X" };

beforeEach(() => { m.rpc.mockReset(); m.captura.mockReset(); });

describe("useRequisicoesMaquina", () => {
  it("chama rpc_maquina_requisicoes_listar com a organização e a máquina", async () => {
    m.rpc.mockResolvedValue({ data: { requisicoes: [LINHA], agora: "2026-11-30T10:00:00Z", truncado: false }, error: null });
    const { result } = renderHook(() => useRequisicoesMaquina("a1", true), { wrapper: envolver });
    await waitFor(() => expect(result.current.aCarregar).toBe(false));
    expect(m.rpc).toHaveBeenCalledWith("rpc_maquina_requisicoes_listar", { p_organization_id: "org-1", p_ativo_id: "a1" });
    expect(result.current.requisicoes.map((r) => r.id)).toEqual(["r1"]);
    expect(result.current.indisponivel).toBe(false);
  });

  it("um erro da RPC (recusa ou por aplicar) dá lista vazia, sem rebentar e sem registo de erro", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const { result } = renderHook(() => useRequisicoesMaquina("a1", true), { wrapper: envolver });
    await waitFor(() => expect(result.current.aCarregar).toBe(false));
    expect(result.current.requisicoes).toEqual([]);
    expect(result.current.indisponivel).toBe(true);
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um defeito vai para o registo de erros e dá lista vazia com aviso", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => useRequisicoesMaquina("a1", true), { wrapper: envolver });
    await waitFor(() => expect(result.current.aCarregar).toBe(false));
    expect(result.current.requisicoes).toEqual([]);
    expect(result.current.indisponivel).toBe(true);
    expect(m.captura).toHaveBeenCalledTimes(1);
  });

  it("desligado não pede nada", () => {
    renderHook(() => useRequisicoesMaquina("a1", false), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
