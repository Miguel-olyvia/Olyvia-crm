import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usarAMedida } from "@/components/bms/tresd/regrasAMedida";

const est = vi.hoisted(() => ({ falhaEm: -1, versao: 1, conflitos: 0, dados: {} as Record<string, unknown>, rpcs: [] as Record<string, unknown>[], avisos: [] as string[] }));
vi.mock("@/hooks/use-toast", () => ({ toast: (t: { title: string }) => { est.avisos.push(t.title); } }));
vi.mock("@/hooks/bms/useBms", () => ({ useEscopoBms: () => ({ org: "o", ehMae: true, pronto: true }) }));
vi.mock("@/hooks/bms/useOperacao", () => ({
  CHAVE_BMS: "bms", lerBms: async (q: PromiseLike<{ data: unknown; error: unknown }>) => { const { data, error } = await q; if (error) throw error; return data; },
  useEscreverBms: (fazer: (v: unknown, org: string) => Promise<unknown>, ok: (r: unknown, v: unknown) => string) => ({ mutateAsync: async (v: unknown) => { const r = await fazer(v, "o"); est.avisos.push(ok(r, v)); return r; } }),
  dbBms: {
    rpc: async (_: string, a: Record<string, unknown>) => { if (est.rpcs.length === est.falhaEm) return { data: null, error: new Error("caiu") }; est.rpcs.push(a); return { data: { ativo_id: `a${est.rpcs.length}`, negocio_id: "n", negocio_novo: false }, error: null }; },
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { dados: est.dados, versao: est.versao }, error: null }) }) }),
      update: (v: { dados: Record<string, unknown> }) => ({ eq: () => ({ eq: (_: string, versao: number) => ({ select: () => ({ maybeSingle: async () => {
        if (est.conflitos > 0) { est.conflitos--; est.versao++; return { data: null, error: null }; }
        if (versao !== est.versao) return { data: null, error: null };
        est.dados = v.dados; return { data: { versao: ++est.versao }, error: null };
      } }) }) }) }),
    }),
  },
}));
import { useRegistarObjetos } from "../useLevantamentoBms";

const m = usarAMedida({ nome: "Monitor preto", uso: "em_cima", pecas: [{ f: "caixa", x: 0, z: 0, y: 0.75, l: 0.6, a: 0.4, p: 0.05, cor: "#111111" }] })!;
const fora = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const registar = (n: number) => renderHook(() => useRegistarObjetos(), { wrapper: fora }).result.current.mutateAsync({ edificioId: "e", portal: false, objetos: Array.from({ length: n }, (_, i) => ({ id: `o${i}`, nome: `Monitor ${i}`, modelo: m.id })) });

beforeEach(() => { Object.assign(est, { falhaEm: -1, versao: 1, conflitos: 0, dados: { modelos: { [m.id]: m.a }, vistas: { antigo: "mm_x" } }, rpcs: [], avisos: [] }); vi.spyOn(console, "warn").mockImplementation(() => {}); });

describe("useRegistarObjetos", () => {
  it("regista todos, guarda o aspeto de cada um e não mexe nos que já lá estavam", async () => {
    await registar(2);
    expect(est.rpcs.map((r) => [r.p_objeto, r.p_categoria, r.p_subcategoria])).toEqual([["o0", "Informática", "Monitor preto"], ["o1", "Informática", "Monitor preto"]]);
    expect(est.dados.vistas).toEqual({ antigo: "mm_x", a1: m.id, a2: m.id });
  });
  it("se alguém guardou no meio, lê outra vez e grava na mesma", async () => {
    est.conflitos = 1; const r = await registar(1);
    expect(r.semAspeto).toBe(false); expect(est.dados.vistas).toMatchObject({ a1: m.id });
  });
  it("se parar a meio, diz quantos ficaram e guarda o aspeto desses", async () => {
    est.falhaEm = 1; const r = await registar(3);
    expect(r.feitos).toBe(1); expect(est.avisos[est.avisos.length - 1]).toContain("Ficaram registados 1 de 3"); expect(est.dados.vistas).toMatchObject({ a1: m.id });
  });
  it("se nenhum entrou, é um erro; se o aspeto não ficou, diz-se", async () => {
    est.falhaEm = 0; await expect(registar(2)).rejects.toThrow("caiu");
    est.falhaEm = -1; est.conflitos = 9; const r = await registar(1);
    expect(r.semAspeto).toBe(true); expect(est.avisos[est.avisos.length - 1]).toContain("outro aspeto");
  });
});
