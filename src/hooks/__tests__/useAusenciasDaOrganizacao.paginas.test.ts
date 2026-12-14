/**
 * As decisoes e os dias de ausencia da organizacao: o `.limit(2000)` / `.limit(20000)` sozinho parava nas 1000 linhas do
 * PostgREST, em silencio. Agora le-se por paginas ate ao mesmo tecto, pela mesma ordem e com a mesma forma.
 * Supabase simulado: `range` FATIA mesmo.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

let decisoesNaBase: Array<Record<string, unknown>> = [];
let diasNaBase: Array<Record<string, unknown>> = [];
let intervalos: Record<string, Array<[number, number]>> = {};
let ordens: Record<string, string[]> = {};

function buildChain(table: string) {
  let intervalo: [number, number] | null = null;
  const chain: any = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    gte: () => chain,
    lte: () => chain,
    limit: () => chain,
    order: (coluna: string) => {
      (ordens[table] ??= []).push(coluna);
      return chain;
    },
    range: (de: number, ate: number) => {
      intervalo = [de, ate];
      (intervalos[table] ??= []).push([de, ate]);
      return chain;
    },
    then: (ok: any, ko: any) => {
      const todas =
        table === "pessoas_ausencias_pedido_decisoes" ? decisoesNaBase : table === "pessoas_ausencias_dias" ? diasNaBase : [];
      const data = intervalo ? todas.slice(intervalo[0], intervalo[1] + 1) : todas;
      return Promise.resolve({ data, error: null }).then(ok, ko);
    },
  };
  return chain;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (t: string) => buildChain(t), rpc: () => Promise.resolve({ data: null, error: null }) },
}));
vi.mock("@/contexts/CompanyContext", () => ({
  useCompany: () => ({ activeCompany: { id: "org-activa", name: "Nike" }, companies: [] }),
}));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: vi.fn() }));

import { useAusenciasDaOrganizacao } from "@/hooks/useAusenciasDaOrganizacao";

beforeEach(() => {
  decisoesNaBase = [];
  diasNaBase = [];
  intervalos = {};
  ordens = {};
});

describe("useAusenciasDaOrganizacao — paginas", () => {
  it("os dias do ano com mais de 1000 linhas chegam todos, pela mesma ordem", async () => {
    diasNaBase = Array.from({ length: 2500 }, (_, i) => ({ id: `d-${String(i).padStart(5, "0")}`, pessoa_id: `p${i % 90}`, data: "2026-08-03", pedido_id: "x" }));
    const { result } = renderHook(() => useAusenciasDaOrganizacao({ anoDoMapa: 2026 }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.dias).toEqual(diasNaBase);
    expect(intervalos.pessoas_ausencias_dias).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(ordens.pessoas_ausencias_dias.at(-1)).toBe("id");
  });

  it("as decisoes passam das 1000 e param no mesmo tecto de 2000 que o `.limit` tinha", async () => {
    decisoesNaBase = Array.from({ length: 2300 }, (_, i) => ({ id: `dc-${String(i).padStart(5, "0")}`, pedido_id: `ped-${i % 700}`, decidido_em: "2026-01-01" }));
    const { result } = renderHook(() => useAusenciasDaOrganizacao());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(intervalos.pessoas_ausencias_pedido_decisoes).toEqual([[0, 999], [1000, 1999]]);
    const lidas = [...result.current.decisoesPorPedido.values()].flat();
    expect(lidas).toHaveLength(2000);
    expect(result.current.decisoesPorPedido.get("ped-0")).toEqual(decisoesNaBase.slice(0, 2000).filter((d) => d.pedido_id === "ped-0"));
  });

  it("com menos de 1000 linhas e um pedido so, com o mesmo resultado", async () => {
    diasNaBase = [{ id: "d1", pessoa_id: "p1", data: "2026-08-03", pedido_id: "x" }];
    const { result } = renderHook(() => useAusenciasDaOrganizacao({ anoDoMapa: 2026 }));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.dias).toEqual(diasNaBase);
    expect(intervalos.pessoas_ausencias_dias).toEqual([[0, 999]]);
  });
});
