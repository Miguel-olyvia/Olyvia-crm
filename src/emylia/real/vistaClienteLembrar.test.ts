// 04/12 (Rúben: «sinto que a plataforma está lenta»): /negocios gravava de novo a vista do portal de todos os negócios com proposta
// enviada cada vez que abria. Agora o que este browser já gravou, e não mudou, não volta à base durante uma hora.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { seed } from "../motor";
import { marcaDaVista, publicarVistas } from "./vistaCliente";

afterEach(() => { window.localStorage.clear(); vi.useRealTimers(); });

function montar() {
  const S = seed();
  const com = S.deals.filter((d) => d.orc?.enviada);
  const refs = new Map(com.map((d) => [d.id, { id: `neg-${d.id}` }]));
  const rpc = vi.fn(async () => ({ data: { gravada: true }, error: null }));
  return { S, com, refs, rpc, sb: { rpc } as unknown as SupabaseClient };
}

describe("publicarVistas", () => {
  it("a marca muda com o conteúdo e não com nada mais", () => {
    expect(marcaDaVista('{"a":1}')).toBe(marcaDaVista('{"a":1}'));
    expect(marcaDaVista('{"a":1}')).not.toBe(marcaDaVista('{"a":2}'));
  });
  it("ao abrir outra vez (outra página, mapa vazio) não grava o que não mudou", async () => {
    const { S, com, refs, rpc, sb } = montar();
    expect(com.length).toBeGreaterThan(0);
    await publicarVistas(sb, "org-1", S, refs, new Map());
    expect(rpc).toHaveBeenCalledTimes(com.length);
    rpc.mockClear();
    await publicarVistas(sb, "org-1", S, refs, new Map());
    expect(rpc).not.toHaveBeenCalled();
  });
  it("grava o que mudou, e outra organização não usa o que esta lembra", async () => {
    const { S, com, refs, rpc, sb } = montar();
    await publicarVistas(sb, "org-1", S, refs, new Map());
    rpc.mockClear();
    com[0].nome = com[0].nome + " (mudado)";
    await publicarVistas(sb, "org-1", S, refs, new Map());
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockClear();
    await publicarVistas(sb, "org-2", S, refs, new Map());
    expect(rpc).toHaveBeenCalledTimes(com.length);
  });
  it("passada uma hora grava outra vez", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { S, com, refs, rpc, sb } = montar();
    await publicarVistas(sb, "org-1", S, refs, new Map());
    rpc.mockClear();
    vi.setSystemTime(Date.now() + 61 * 60_000);
    await publicarVistas(sb, "org-1", S, refs, new Map());
    expect(rpc).toHaveBeenCalledTimes(com.length);
  });
  it("um erro não fica lembrado", async () => {
    const { S, com, refs, rpc, sb } = montar();
    rpc.mockResolvedValueOnce({ data: null, error: { code: "XX", message: "falhou" } } as never);
    const e = await publicarVistas(sb, "org-1", S, refs, new Map());
    expect(e.length).toBe(1);
    rpc.mockClear();
    await publicarVistas(sb, "org-1", S, refs, new Map());
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(com.length).toBeGreaterThan(0);
  });
});
