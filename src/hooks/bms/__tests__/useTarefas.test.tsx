import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ pedidos: [] as [number, number][], total: 2350 }));
vi.mock("@/lib/bms/ligacaoPortal", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "is", "eq", "in", "gte", "lt", "not", "order"]) q[m] = () => q;
  // como a base: nunca mais de mil linhas, e sem avisar
  q.range = (a: number, b: number) => { f.pedidos.push([a, b]); return Promise.resolve({ data: Array.from({ length: Math.max(0, Math.min(b + 1, f.total, a + 1000) - a) }, (_, i) => ({ id: `t${a + i}` })), error: null }); };
  return { dbBms: { from: () => q } };
});
vi.mock("@/hooks/bms/useBms", () => ({ mensagemErro: String, useOrgAtivaBms: () => "o", useEscopoBms: () => ({ org: "o", ehMae: true, pronto: true }) }));
import { useTarefas } from "../useOperacao";

it("lê as tarefas todas, mesmo quando passam das mil", async () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useTarefas(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider> });
  await waitFor(() => expect(result.current.data).toHaveLength(2350));
  expect(f.pedidos).toEqual([[0, 999], [1000, 1999], [2000, 2999]]); expect(new Set(result.current.data!.map((t) => t.id)).size).toBe(2350);
});
