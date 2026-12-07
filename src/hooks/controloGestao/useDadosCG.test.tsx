import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// 07/12 · guarda: quando a versão muda e a releitura falha, não volta a ler em ciclo e continua a mostrar os dados anteriores.
const mocks = vi.hoisted(() => ({ hrRpc: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: mocks.hrRpc }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "Empresa X" } }) }));

const BASE = {
  versao: 1, gerado_em: "2026-12-07T08:00:00Z", org: "o1",
  sA: { org: { id: "o1", nome: "Empresa X" }, parametros: { tsu: 23.75, meses: 14, horas_ano: 1600, horas_mes: 133.33, margem_alvo: 35, seguros_ano: 300, margem_minima: 25, atualizado_em: null },
    margem_linha: [], estrutura: [], oficios: [], cargos: [], pessoas: [], equipamentos: [], warehouses: [], servicos_catalogo: { total: 0 }, ativos: 0, frota: 0 },
  sB: [], sC: [], gantt: [], q3: { neg: [], users: [], comerciais_org: [] },
};

describe("useDadosCG · releitura quando a versão muda", () => {
  it("se a releitura falhar, não entra em ciclo e mantém os dados", async () => {
    let versoes = 0, bases = 0;
    mocks.hrRpc.mockImplementation(async (fn: string) => {
      if (fn === "cg_versao") return { data: versoes++ === 0 ? "v1" : "v2", error: null };
      if (fn === "cg_ler_base") { bases++; return bases === 1 ? { data: BASE, error: null } : { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }; }
      return { data: null, error: null };
    });
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { useDadosCG } = await import("./useDadosCG");
    const { result } = renderHook(() => useDadosCG(), { wrapper });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    await waitFor(() => expect(bases).toBe(2)); // a versão mudou → uma releitura (falha)
    await new Promise((ok) => setTimeout(ok, 1500));
    expect(bases).toBe(2);
    expect(result.current.estado).toBe("ok"); // continua a mostrar os dados anteriores
  });
});
