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

  // 09/12 · com atraso real nas RPCs (como na base), a releitura falhada relia sem parar (24 leituras em 1,5 s)
  it("com atraso real nas RPCs e a releitura a falhar: leituras limitadas, dados mantidos e aviso de falha", async () => {
    let versoes = 0, bases = 0;
    const atraso = () => new Promise((ok) => setTimeout(ok, 50));
    mocks.hrRpc.mockImplementation(async (fn: string) => {
      await atraso();
      if (fn === "cg_versao") return { data: versoes++ === 0 ? "v1" : "v2", error: null };
      if (fn === "cg_ler_base") { bases++; return bases === 1 ? { data: BASE, error: null } : { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }; }
      return { data: null, error: null };
    });
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { useDadosCG } = await import("./useDadosCG");
    const { result } = renderHook(() => useDadosCG(), { wrapper });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    await waitFor(() => expect(bases).toBeGreaterThanOrEqual(2), { timeout: 2000 }); // a versão mudou → uma releitura (falha)
    await new Promise((ok) => setTimeout(ok, 1500));
    expect(bases).toBe(2); // a mesma versão só se tenta outra vez depois da espera (20 s), não em ciclo
    expect(result.current.falhouAtualizar).toBe(true);
    expect(result.current.estado).toBe("ok");
    expect(result.current.dados).not.toBeNull(); // continua a mostrar os dados anteriores
  });

  it("depois de falhar, volta a tentar logo quando a versão muda outra vez (uma vez por versão)", async () => {
    let versao = "v1", bases = 0;
    const atraso = () => new Promise((ok) => setTimeout(ok, 50));
    mocks.hrRpc.mockImplementation(async (fn: string) => {
      await atraso();
      if (fn === "cg_versao") return { data: versao, error: null };
      if (fn === "cg_ler_base") { bases++; return bases === 1 ? { data: BASE, error: null } : { data: null, error: { code: "57014", message: "timeout" } }; }
      return { data: null, error: null };
    });
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { useDadosCG } = await import("./useDadosCG");
    const { result } = renderHook(() => useDadosCG(), { wrapper });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    versao = "v2";
    await qc.refetchQueries({ queryKey: ["cg", "versao", "o1"] });
    await waitFor(() => expect(bases).toBe(2), { timeout: 2000 });
    await waitFor(() => expect(result.current.falhouAtualizar).toBe(true));
    // a mesma versão outra vez: espera
    await qc.refetchQueries({ queryKey: ["cg", "versao", "o1"] });
    await new Promise((ok) => setTimeout(ok, 400));
    expect(bases).toBe(2);
    // uma versão nova: tenta logo, uma vez
    versao = "v3";
    await qc.refetchQueries({ queryKey: ["cg", "versao", "o1"] });
    await waitFor(() => expect(bases).toBe(3), { timeout: 2000 });
    await new Promise((ok) => setTimeout(ok, 800));
    expect(bases).toBe(3);
    expect(result.current.estado).toBe("ok");
  });

  it("a espera entre tentativas cresce: 20 s, 40 s, 80 s… até 5 min", async () => {
    const { esperaAposFalha } = await import("./useDadosCG");
    expect([1, 2, 3, 4, 5, 6, 50].map(esperaAposFalha)).toEqual([20_000, 40_000, 80_000, 160_000, 300_000, 300_000, 300_000]);
    expect(esperaAposFalha(0)).toBe(20_000);
  });

  it("lê o €/h dos ofícios à parte (cg_ler_oficios) e põe-no na base", async () => {
    const chamadas: [string, Record<string, unknown>][] = [];
    const OF = [{ id: "s1", nome: "Pedreiro", chave: "pedreiro", ativo: true, custo_hora: 14.5, fonte: "rh", n: 3, nomes: ["A", "B", "C"], cargos: [] }];
    mocks.hrRpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      chamadas.push([fn, args]);
      if (fn === "cg_versao") return { data: "v1", error: null };
      if (fn === "cg_ler_base") return { data: { ...BASE, sA: { ...BASE.sA, oficios: null } }, error: null };
      if (fn === "cg_ler_oficios") return { data: OF, error: null };
      return { data: null, error: null };
    });
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { useDadosCG } = await import("./useDadosCG");
    const { result } = renderHook(() => useDadosCG(), { wrapper });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(chamadas.find(([f]) => f === "cg_ler_base")![1]).toEqual({ p_org: "o1", p_sem_oficios: true });
    const D = result.current.dados!.D as { oficios: { nome: string; ch: number }[] };
    expect(D.oficios).toEqual([expect.objectContaining({ nome: "Pedreiro", ch: 14.5 })]);
  });

  it("base sem as funções novas: lê tudo de uma vez, como antes", async () => {
    const OF = [{ id: "s1", nome: "Pedreiro", chave: "pedreiro", ativo: true, custo_hora: 12, fonte: "rh", n: 3, nomes: [], cargos: [] }];
    mocks.hrRpc.mockImplementation(async (fn: string, args: Record<string, unknown>) => {
      if (fn === "cg_versao") return { data: "v1", error: null };
      if (fn === "cg_ler_oficios") return { data: null, error: { code: "PGRST202", message: "not found" } };
      if (fn === "cg_ler_base") return "p_sem_oficios" in args ? { data: null, error: { code: "PGRST202", message: "not found" } } : { data: { ...BASE, sA: { ...BASE.sA, oficios: OF } }, error: null };
      return { data: null, error: null };
    });
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { useDadosCG } = await import("./useDadosCG");
    const { result } = renderHook(() => useDadosCG(), { wrapper });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    const D = result.current.dados!.D as { oficios: { nome: string; ch: number }[] };
    expect(D.oficios).toEqual([expect.objectContaining({ nome: "Pedreiro", ch: 12 })]);
  });
});
