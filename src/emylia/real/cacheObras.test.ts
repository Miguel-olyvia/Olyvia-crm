// 11/12 (desempenho): as obras guardadas no browser e a leitura só do que mudou (cacheObras.ts, lerNegocios).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { forcarCacheObras, juntarObras, MARGEM_MS, VALIDADE_MS } from "./cacheObras";
import { lerNegocios, montarNegocios, pedirNegocios, idsServico } from "./negocioBase";

const ORG = "11111111-1111-1111-1111-111111111111";
const ids = idsServico(new Map());
const negocio = (id: string, numero: number) => ({ negocio: { id, entity_id: "e", numero, titulo: "T", fase: 6, estado: "aberto" }, respostas: [], servicos: [], historico: [] });

function base(obrasPorLeitura: Array<{ agora: string; obras: { negocio_id: string; emylia: unknown }[] }>, utilizador: string | null = "u1") {
  const chamadas: { fn: string; args: Record<string, unknown> }[] = [];
  let i = 0;
  const sb = {
    auth: {
      getSession: async () => ({ data: { session: utilizador ? { user: { id: utilizador } } : null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      chamadas.push({ fn, args });
      if (fn === "neg_ler_negocios") return { data: [negocio("n1", 1001), negocio("n2", 1002), negocio("n3", 1003)], error: null };
      // 11/12 (20270138500000): o ecrã lê as obras leves (obra_ler_negocios_parte com p_leve)
      if (fn === "obra_ler_negocios_parte" || fn === "obra_ler_negocios_desde") return { data: obrasPorLeitura[Math.min(i++, obrasPorLeitura.length - 1)], error: null };
      if (fn === "neg_versoes") return { data: {}, error: null };
      return { data: [], error: null };
    }),
    from: () => ({ select: () => ({ eq: () => ({ eq: async () => ({ data: [], error: null }) }) }) }),
  } as unknown as SupabaseClient;
  return { sb, chamadas, desdes: () => chamadas.filter((c) => c.fn === "obra_ler_negocios_parte" || c.fn === "obra_ler_negocios_desde").map((c) => c.args.p_desde) };
}
const plano = (n: string) => ({ plano: { nome: n, tarefas: [{ id: "t", nome: n }] } });
type PlanoTeste = { nome?: string; tarefas: { nome: string }[] };
const pl = (n: { obra?: { plano?: unknown } | null }) => n.obra?.plano as PlanoTeste | undefined;

describe("juntarObras", () => {
  it("põe as mudadas por cima, mantém a ordem e junta as novas no fim", () => {
    const r = juntarObras(
      [{ negocio_id: "a", v: 1 }, { negocio_id: "b", v: 1 }],
      [{ negocio_id: "b", v: 2 }, { negocio_id: "c", v: 1 }],
    );
    expect(r).toEqual([{ negocio_id: "a", v: 1 }, { negocio_id: "b", v: 2 }, { negocio_id: "c", v: 1 }]);
  });
});

describe("lerNegocios com as obras guardadas", () => {
  beforeEach(() => forcarCacheObras(true));
  afterEach(() => { forcarCacheObras(null); vi.useRealTimers(); });

  it("a primeira lê tudo; a seguinte só o que mudou desde a última (menos a margem), com o resto guardado", async () => {
    const { sb, desdes } = base([
      { agora: "2026-12-11T12:00:00.000Z", obras: [{ negocio_id: "n1", emylia: plano("A") }, { negocio_id: "n2", emylia: plano("B") }] },
      { agora: "2026-12-11T12:05:00.000Z", obras: [{ negocio_id: "n2", emylia: plano("B2") }, { negocio_id: "n3", emylia: plano("C") }] },
    ]);
    const a = await lerNegocios(sb, ORG, ids);
    expect(desdes()).toEqual([null]);
    expect(a.map((n) => pl(n)?.nome)).toEqual(["A", "B", undefined]);
    const b = await lerNegocios(sb, ORG, ids);
    expect(desdes()).toEqual([null, new Date(Date.parse("2026-12-11T12:00:00.000Z") - MARGEM_MS).toISOString()]);
    expect(b.map((n) => pl(n)?.nome)).toEqual(["A", "B2", "C"]);
  });

  it("o que o ecrã muda nas obras recebidas não passa para as guardadas", async () => {
    const { sb } = base([
      { agora: "2026-12-11T12:00:00.000Z", obras: [{ negocio_id: "n1", emylia: plano("A") }] },
      { agora: "2026-12-11T12:05:00.000Z", obras: [] },
    ]);
    const a = await lerNegocios(sb, ORG, ids);
    pl(a[0])!.nome = "mudado no ecrã";
    pl(a[0])!.tarefas[0].nome = "mudada";
    const b = await lerNegocios(sb, ORG, ids);
    expect(pl(b[0])?.nome).toBe("A");
    expect(pl(b[0])!.tarefas[0].nome).toBe("A");
    pl(b[0])!.nome = "outra vez";
    const c = await lerNegocios(sb, ORG, ids);
    expect(pl(c[0])?.nome).toBe("A");
  });

  it("guarda por utilizador: outro utilizador lê tudo", async () => {
    const um = base([{ agora: "2026-12-11T12:00:00.000Z", obras: [{ negocio_id: "n1", emylia: plano("A") }] }], "u1");
    await lerNegocios(um.sb, ORG, ids);
    const outro = base([{ agora: "2026-12-11T12:01:00.000Z", obras: [{ negocio_id: "n1", emylia: plano("A") }] }], "u2");
    await lerNegocios(outro.sb, ORG, ids);
    expect(outro.desdes()).toEqual([null]);
  });

  it("sem sessão não se guarda nada", async () => {
    const { sb, desdes } = base([{ agora: "2026-12-11T12:00:00.000Z", obras: [] }], null);
    await lerNegocios(sb, ORG, ids);
    await lerNegocios(sb, ORG, ids);
    expect(desdes()).toEqual([null, null]);
  });

  it("passada a validade desde a última leitura completa, lê tudo outra vez", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T08:00:00.000Z"));
    const { sb, desdes } = base([{ agora: "2026-12-11T08:00:00.000Z", obras: [{ negocio_id: "n1", emylia: plano("A") }] }]);
    await lerNegocios(sb, ORG, ids);
    vi.setSystemTime(new Date(Date.parse("2026-12-11T08:00:00.000Z") + VALIDADE_MS - 60_000));
    await lerNegocios(sb, ORG, ids);
    vi.setSystemTime(new Date(Date.parse("2026-12-11T08:00:00.000Z") + VALIDADE_MS + 60_000));
    await lerNegocios(sb, ORG, ids);
    expect(desdes().map((d) => d === null)).toEqual([true, false, true]);
  });

  it("pedir e montar à parte dá o mesmo que lerNegocios", async () => {
    forcarCacheObras(false);
    const um = base([{ agora: "2026-12-11T12:00:00.000Z", obras: [{ negocio_id: "n2", emylia: plano("B") }] }]);
    const junto = await lerNegocios(um.sb, ORG, ids);
    const dois = base([{ agora: "2026-12-11T12:00:00.000Z", obras: [{ negocio_id: "n2", emylia: plano("B") }] }]);
    const separado = montarNegocios(await pedirNegocios(dois.sb, ORG), ids);
    expect(separado).toEqual(junto);
  });
});
