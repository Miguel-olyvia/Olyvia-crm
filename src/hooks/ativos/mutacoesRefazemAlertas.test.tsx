// P8: qualquer escrita que mexa num prazo (licenças, linhas, ativos, prazos e kit do ativo, viaturas) invalida a chave dos alertas do património («ativos-alertas»), SEM esperar por ela:
// o staleTime dos alertas é de cinco minutos e, sem isto, a faixa continuava a mostrar o aviso antigo depois de renovar uma licença ou de mudar uma garantia.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { LanguageProvider } from "@/contexts/LanguageContext";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));

import { CHAVE_ALERTAS_PATRIMONIO } from "./usePatrimonioAlertas";
import { useLicencaMutacoes } from "./useLicencaMutacoes";
import { useLinhaMutacoes } from "./useLinhaMutacoes";
import { useAtivoMutacoes } from "./useAtivoMutacoes";
import { useAtivoDetalhesMutacoes } from "./useAtivoDetalhesMutacoes";
import { useViaturaMutacoes } from "./useViaturaMutacoes";

function preparar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidar = vi.spyOn(cliente, "invalidateQueries");
  const envolver = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={cliente}>
      <LanguageProvider>{children}</LanguageProvider>
    </QueryClientProvider>
  );
  const chavesInvalidadas = () => invalidar.mock.calls.map(([filtro]) => (filtro as { queryKey?: unknown[] } | undefined)?.queryKey?.[0]);
  return { cliente, envolver, chavesInvalidadas };
}

beforeEach(() => {
  m.rpc.mockReset();
  m.captura.mockReset();
  m.rpc.mockResolvedValue({ data: { id: "x1" }, error: null });
  window.localStorage.setItem("language", "pt");
});

describe("as escritas refazem os alertas do património", () => {
  it("licenças: gravar invalida a chave dos alertas", async () => {
    const { envolver, chavesInvalidadas } = preparar();
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    expect((await result.current.gravar("l1", { fim: "2027-01-01" })).ok).toBe(true);
    expect(chavesInvalidadas()).toContain(CHAVE_ALERTAS_PATRIMONIO);
  });

  it("linhas: gravar invalida a chave dos alertas", async () => {
    const { envolver, chavesInvalidadas } = preparar();
    const { result } = renderHook(() => useLinhaMutacoes(), { wrapper: envolver });
    expect((await result.current.gravar("n1", { fim_fidelizacao: "2027-01-01" })).ok).toBe(true);
    expect(chavesInvalidadas()).toContain(CHAVE_ALERTAS_PATRIMONIO);
  });

  it("ativos: alterar invalida a chave dos alertas", async () => {
    const { envolver, chavesInvalidadas } = preparar();
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    expect((await result.current.alterar("a1", { p_nome: "Berbequim" })).ok).toBe(true);
    expect(chavesInvalidadas()).toContain(CHAVE_ALERTAS_PATRIMONIO);
  });

  it("ativos: registar um prazo (garantia) invalida a chave dos alertas", async () => {
    const { envolver, chavesInvalidadas } = preparar();
    const { result } = renderHook(() => useAtivoDetalhesMutacoes(), { wrapper: envolver });
    expect((await result.current.registarPrazo("a1", { p_tipo: "garantia" })).ok).toBe(true);
    expect(chavesInvalidadas()).toContain(CHAVE_ALERTAS_PATRIMONIO);
  });

  it("viaturas: gravar o contrato invalida a chave dos alertas (sem esperar por ela)", async () => {
    const { envolver, chavesInvalidadas } = preparar();
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    expect((await result.current.gravar("v1", { km_contratados: 20000 })).ok).toBe(true);
    await waitFor(() => expect(chavesInvalidadas()).toContain(CHAVE_ALERTAS_PATRIMONIO));
  });

  it("uma escrita recusada pela base não invalida os alertas (nada mudou)", async () => {
    const { envolver, chavesInvalidadas } = preparar();
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied", details: null, hint: null } });
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    expect((await result.current.gravar("l1", {})).ok).toBe(false);
    expect(chavesInvalidadas()).not.toContain(CHAVE_ALERTAS_PATRIMONIO);
  });

  it("a invalidação não espera: uma releitura que nunca acaba não prende o resultado da escrita", async () => {
    const { cliente, envolver } = preparar();
    vi.spyOn(cliente, "invalidateQueries").mockImplementation(({ queryKey }: { queryKey?: unknown[] } = {}) =>
      (queryKey?.[0] === CHAVE_ALERTAS_PATRIMONIO ? new Promise<void>(() => undefined) : Promise.resolve()));
    const { result } = renderHook(() => useLicencaMutacoes(), { wrapper: envolver });
    expect((await result.current.gravar("l1", {})).ok).toBe(true);
  });
});
