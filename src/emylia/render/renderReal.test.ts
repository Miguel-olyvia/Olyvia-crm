// 14/12: apagar o 3D realista de uma divisão (apagarRender): caminhos → Storage → pedidos, e o que fica quando o Storage não apaga.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  remove: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc, storage: { from: h.from } } }));
vi.mock("../acessosPortal", () => ({ orgDoModoReal: () => "org-1" }));

import { apagarRender, BUCKET_RENDERS, lerEstadoPartida, pedirPartida } from "./renderReal";
import type { PedidoRender } from "./cenaRender";

const CAMINHOS = ["org-1/p1/antes.webp", "org-1/p1/depois.webp"];

beforeEach(() => {
  h.rpc.mockReset(); h.remove.mockReset(); h.from.mockReset();
  h.from.mockReturnValue({ remove: h.remove });
  h.remove.mockResolvedValue({ data: [], error: null });
});

describe("apagarRender", () => {
  it("pede os caminhos, apaga-os do bucket e depois os pedidos", async () => {
    h.rpc.mockImplementation(async (fn: string) =>
      fn === "render_apagar_caminhos" ? { data: { caminhos: CAMINHOS, a_desenhar: 0 }, error: null } : { data: { apagados: 1, com_fotos: 0, a_desenhar: 0 }, error: null });
    await expect(apagarRender(1034, "")).resolves.toEqual({ apagados: 1, com_fotos: 0, a_desenhar: 0 });
    expect(h.rpc.mock.calls.map((c) => c[0])).toEqual(["render_apagar_caminhos", "render_apagar"]);
    expect(h.rpc).toHaveBeenCalledWith("render_apagar", { p_org: "org-1", p_numero: 1034, p_divisao: "" });
    expect(h.from).toHaveBeenCalledWith(BUCKET_RENDERS);
    expect(h.remove).toHaveBeenCalledWith(CAMINHOS);
    // o Storage antes da base: a base só apaga o pedido quando as fotos já saíram
    expect(h.remove.mock.invocationCallOrder[0]).toBeLessThan(h.rpc.mock.invocationCallOrder[1]);
  });

  it("sem fotos não chama o Storage", async () => {
    h.rpc.mockImplementation(async (fn: string) =>
      fn === "render_apagar_caminhos" ? { data: { caminhos: [], a_desenhar: 1 }, error: null } : { data: { apagados: 0, com_fotos: 0, a_desenhar: 1 }, error: null });
    await expect(apagarRender(1034, "Cozinha")).resolves.toMatchObject({ a_desenhar: 1 });
    expect(h.remove).not.toHaveBeenCalled();
  });

  it("um erro do Storage pára antes de apagar os pedidos", async () => {
    h.rpc.mockResolvedValue({ data: { caminhos: CAMINHOS, a_desenhar: 0 }, error: null });
    h.remove.mockResolvedValue({ data: null, error: { message: "sem rede" } });
    await expect(apagarRender(1034, "")).rejects.toThrow("Não deu para apagar as fotos: sem rede.");
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });

  it("fotos que o Storage não apagou (política recusou) dão erro: o 3D realista fica", async () => {
    h.rpc.mockImplementation(async (fn: string) =>
      fn === "render_apagar_caminhos" ? { data: { caminhos: CAMINHOS, a_desenhar: 0 }, error: null } : { data: { apagados: 0, com_fotos: 1, a_desenhar: 0 }, error: null });
    await expect(apagarRender(1034, "")).rejects.toThrow(/não saíram do Storage/);
  });

  it("sem permissão a base recusa e a mensagem passa", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "Sem permissão (negocios.obra.planear): só quem planeia a obra apaga o 3D realista.", code: "RD006" } });
    await expect(apagarRender(1034, "")).rejects.toThrow(/negocios.obra.planear/);
    expect(h.remove).not.toHaveBeenCalled();
  });
});

// 14/12: a partida (o vulto no espelho) vai por funções próprias, que a base só aceita do super admin
describe("partida", () => {
  it("pede por render_pedir_partida e lê por render_estado_partida, nunca pelas do 360 normal", async () => {
    h.rpc.mockResolvedValue({ data: { id: "p1" }, error: null });
    const cena = { versao: 2 } as unknown as PedidoRender;
    await pedirPartida(1034, "", "a".repeat(64), cena);
    await lerEstadoPartida(1034, "");
    expect(h.rpc.mock.calls.map((c) => c[0])).toEqual(["render_pedir_partida", "render_estado_partida"]);
    expect(h.rpc).toHaveBeenCalledWith("render_pedir_partida", { p_org: "org-1", p_numero: 1034, p_divisao: "", p_impressao: "a".repeat(64), p_cena: cena });
  });

  it("quem não é super admin recebe a recusa da base", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "A partida do 3D realista é só para o super admin.", code: "RD006" } });
    await expect(lerEstadoPartida(1034, "")).rejects.toThrow(/super admin/);
  });
});
