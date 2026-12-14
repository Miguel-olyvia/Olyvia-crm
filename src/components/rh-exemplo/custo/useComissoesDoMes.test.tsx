// A leitura das comissões do mês para o custo: só com hr.pessoas.retribuicao.view; a função em falta (PGRST202) ou a recusa
// (42501) = sem linha de comissão; a chave da cache leva organização, mês e pessoa.
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const estado = vi.hoisted(() => ({
  permissoes: [] as string[],
  permissoesACarregar: false,
  rpc: vi.fn(),
}));

vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...args: unknown[]) => estado.rpc(...args) }));
vi.mock("@/components/rh-exemplo/hooks/useCompany", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" }, isLoading: false }) }));
vi.mock("@/components/rh-exemplo/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => estado.permissoes.includes(p), loading: estado.permissoesACarregar }),
}));

import { CHAVE_COMISSOES_RH, useComissoesDoMes } from "./useComissoesDoMes";

const comCliente = () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
  return { cliente, wrapper };
};

afterEach(() => {
  estado.rpc.mockReset();
  estado.permissoes = [];
  estado.permissoesACarregar = false;
});

describe("useComissoesDoMes", () => {
  it("sem a permissao de ver retribuicoes nao chama a RPC e nao ha dados", () => {
    const { wrapper } = comCliente();
    const { result } = renderHook(() => useComissoesDoMes("2026-09"), { wrapper });
    expect(estado.rpc).not.toHaveBeenCalled();
    expect(result.current).toEqual({ dados: null, aCarregar: false, indisponivel: false, erro: null });
  });

  it("enquanto as permissoes carregam nao chama e diz que carrega", () => {
    estado.permissoesACarregar = true;
    estado.permissoes = ["hr.pessoas.retribuicao.view"];
    const { wrapper } = comCliente();
    const { result } = renderHook(() => useComissoesDoMes("2026-09"), { wrapper });
    expect(estado.rpc).not.toHaveBeenCalled();
    expect(result.current.aCarregar).toBe(true);
  });

  it("com permissao chama cg_comissoes_rh com a organizacao, o mes e a pessoa, e guarda na chave certa", async () => {
    estado.permissoes = ["hr.pessoas.retribuicao.view"];
    estado.rpc.mockResolvedValue({ data: { mes: "2026-09", codigo: null, periodo: null, pessoas: [{ pessoa_id: "p1", calculada: "300.5", confirmada: null, estado: "por_confirmar", linhas: [] }] }, error: null });
    const { cliente, wrapper } = comCliente();
    const { result } = renderHook(() => useComissoesDoMes("2026-09", "p1"), { wrapper });
    expect(result.current.aCarregar).toBe(true);
    await waitFor(() => expect(result.current.aCarregar).toBe(false));
    expect(estado.rpc).toHaveBeenCalledWith("cg_comissoes_rh", { p_org: "org-1", p_mes: "2026-09", p_pessoa: "p1" });
    expect(result.current.dados?.pessoas[0].calculada).toBe(300.5);
    expect(cliente.getQueryData([CHAVE_COMISSOES_RH, "org-1", "2026-09", "p1"])).toBeTruthy();
  });

  it("funcao em falta (PGRST202) ou recusa (42501): indisponivel, sem erro nem dados", async () => {
    estado.permissoes = ["hr.pessoas.retribuicao.view"];
    for (const code of ["PGRST202", "42501"]) {
      estado.rpc.mockResolvedValueOnce({ data: null, error: { code, message: "x" } });
      const { wrapper } = comCliente();
      const { result } = renderHook(() => useComissoesDoMes("2026-09"), { wrapper });
      await waitFor(() => expect(result.current.indisponivel).toBe(true));
      expect(result.current).toMatchObject({ dados: null, erro: null, aCarregar: false });
    }
  });

  it("outra falha devolve o erro (o custo segue sem comissao)", async () => {
    estado.permissoes = ["hr.pessoas.retribuicao.view"];
    estado.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "rebentou" } });
    const { wrapper } = comCliente();
    const { result } = renderHook(() => useComissoesDoMes("2026-09"), { wrapper });
    await waitFor(() => expect(result.current.erro).toBe("rebentou"));
    expect(result.current.dados).toBeNull();
  });
});
