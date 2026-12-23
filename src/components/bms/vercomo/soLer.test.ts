import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MutationCache, QueryClient } from "@tanstack/react-query";

const { from, rpc } = vi.hoisted(() => {
  const tabela = { select: vi.fn(() => Promise.resolve({ data: [1], error: null })), insert: vi.fn(), update: vi.fn(), upsert: vi.fn(), delete: vi.fn() };
  return { from: Object.assign(vi.fn(() => tabela), { tabela }), rpc: vi.fn(() => Promise.resolve({ data: "feito", error: null })) };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from, rpc } }));

import { LEITURAS, dbBms } from "@/lib/bms/ligacaoPortal";
import { deixarDeVerComo, exigirQueSejaEu, verComo } from "@/lib/verComo";

afterEach(() => { deixarDeVerComo(); vi.clearAllMocks(); });
const verAna = () => verComo({ id: "u2", nome: "Ana Exemplo", papel: "Comercial", empresaId: "o1", permissoes: [], administrador: false, escopo: null });

describe("a ver como outra pessoa, a base só se lê", () => {
  it("lê as tabelas, mas não deixa gravar em nenhuma", async () => {
    verAna();
    expect((await dbBms.from("bmg_beta_negocios").select("*")).data).toEqual([1]);
    for (const p of ["insert", "update", "upsert", "delete"] as const) { expect(() => dbBms.from("bmg_beta_negocios")[p]({})).toThrow("só a ver como Ana Exemplo"); expect(from.tabela[p]).not.toHaveBeenCalled(); }
  });
  it("as funções que gravam são recusadas, e uma que não se conheça também", async () => {
    verAna();
    for (const f of ["bmg_beta_ordem_dar", "bmg_beta_funcao_nova"]) expect((await dbBms.rpc(f)).error.code).toBe("BMS802");
    expect(rpc).not.toHaveBeenCalled();
    expect((await dbBms.rpc("bmg_beta_tecnicos")).data).toBe("feito");
  });
  it("ao sair volta tudo ao normal", async () => {
    verAna(); deixarDeVerComo();
    expect((await dbBms.rpc("bmg_beta_ordem_dar")).data).toBe("feito");
    dbBms.from("bmg_beta_negocios").insert({});
    expect(from.tabela.insert).toHaveBeenCalledTimes(1);
  });
  it("as funções dadas como leituras não gravam nada na base", () => {
    const pasta = resolve(__dirname, "../../../../supabase/migrations"), sql = readdirSync(pasta).filter((f) => f.includes("bmg_beta")).sort().map((f) => readFileSync(resolve(pasta, f), "utf8")).join("\n");
    for (const f of LEITURAS) {
      const corpos = [...sql.matchAll(new RegExp(`CREATE (?:OR REPLACE )?FUNCTION public\\.${f}\\([\\s\\S]*?AS (\\$\\w*\\$)([\\s\\S]*?)\\1`, "g"))].map((m) => m[2]);
      expect(corpos.length, f).toBeGreaterThan(0);
      expect(corpos[corpos.length - 1], f).not.toMatch(/\b(INSERT INTO|UPDATE public|DELETE FROM)\b/);
    }
  });
});

describe("as gravações do resto da app", () => {
  it("não passam enquanto se vê como outra pessoa, e voltam a passar ao sair", async () => {
    const gravar = vi.fn(async () => "feito");
    const qc = new QueryClient({ mutationCache: new MutationCache({ onMutate: exigirQueSejaEu }) });
    const tentar = () => qc.getMutationCache().build(qc, { mutationFn: gravar }).execute(undefined);
    verComo({ id: "p", nome: "Rita", papel: "", empresaId: "e", permissoes: [], administrador: false, escopo: {} });
    await expect(tentar()).rejects.toMatchObject({ code: "BMS802" });
    expect(gravar).not.toHaveBeenCalled();
    deixarDeVerComo();
    await expect(tentar()).resolves.toBe("feito");
  });
});
