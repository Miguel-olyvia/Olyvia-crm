// P8: a leitura dos alertas do património (renovações, lugares por usar, contratos, inspeções, seguros, revisões e garantias) só por `rpc_patrimonio_alertas(p_organization_id)`. Cliente
// tolerante, como os outros dos Ativos: a RPC por aplicar (PGRST202) é «indisponivel» e uma recusa (42501) é «recusado»: nos dois a lista fica vazia e nada se regista como defeito;
// só um defeito vai para o registo de erros. Os alertas são um aviso: nunca tiram o ecrã.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));

import { CHAVE_ALERTAS_PATRIMONIO, usePatrimonioAlertas } from "./usePatrimonioAlertas";

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;

const RESPOSTA = {
  hoje: "2026-11-30",
  alertas: [
    { alvo_tipo: "licenca", alvo_id: "L1", marco: "renovacao_15", referencia: "2026-12-10", dias: 10, n: null, nome: "Microsoft 365" },
    { alvo_tipo: "ativo", alvo_id: "A1", marco: "garantia_30", referencia: "2026-12-20", dias: 20, n: null, nome: "Portátil Ana" },
  ],
};

beforeEach(() => {
  cliente.clear();
  m.rpc.mockReset();
  m.captura.mockReset();
});

describe("usePatrimonioAlertas", () => {
  it("chama rpc_patrimonio_alertas só com a organização e devolve os alertas lidos", async () => {
    m.rpc.mockResolvedValue({ data: RESPOSTA, error: null });
    const { result } = renderHook(() => usePatrimonioAlertas({ organizationId: "org-1" }), { wrapper: envolver });
    expect(result.current.aCarregar).toBe(true);
    await waitFor(() => expect(result.current.aCarregar).toBe(false));
    expect(m.rpc).toHaveBeenCalledWith("rpc_patrimonio_alertas", { p_organization_id: "org-1" });
    expect(result.current.alertas.map((a) => [a.alvoTipo, a.marco, a.nome])).toEqual([["licenca", "renovacao_15", "Microsoft 365"], ["ativo", "garantia_30", "Portátil Ana"]]);
  });

  it("não pede nada sem organização ou com enabled falso", () => {
    renderHook(() => usePatrimonioAlertas({ organizationId: null }), { wrapper: envolver });
    renderHook(() => usePatrimonioAlertas({ organizationId: "org-1", enabled: false }), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("a RPC por aplicar e a recusa dão lista vazia, sem registo de defeito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.rpc_patrimonio_alertas" } });
    const a = renderHook(() => usePatrimonioAlertas({ organizationId: "org-1" }), { wrapper: envolver });
    await waitFor(() => expect(a.result.current.aCarregar).toBe(false));
    expect(a.result.current.alertas).toEqual([]);
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const b = renderHook(() => usePatrimonioAlertas({ organizationId: "org-1" }), { wrapper: envolver });
    await waitFor(() => expect(b.result.current.aCarregar).toBe(false));
    expect(b.result.current.alertas).toEqual([]);
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um defeito regista-se uma vez e a lista fica vazia (o aviso nunca tira o ecrã)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => usePatrimonioAlertas({ organizationId: "org-1" }), { wrapper: envolver });
    await waitFor(() => expect(result.current.aCarregar).toBe(false));
    expect(result.current.alertas).toEqual([]);
    expect(m.captura).toHaveBeenCalledTimes(1);
  });

  it("a chave da cache começa por «ativos-alertas» e leva a organização (uma escrita que invalide esse prefixo refaz a leitura)", () => {
    expect(CHAVE_ALERTAS_PATRIMONIO).toBe("ativos-alertas");
  });
});
