// A cache das miniaturas 3D: uma promessa por chave (o desenho), no máximo 200 imagens em memória, e uma falha não se repete durante 60 s.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MINIATURAS, VALIDADE_FALHA_MS, limparMiniaturas, obterMiniatura, pedirMiniatura } from "./cacheMiniaturas";
import type { PedidoMiniatura } from "./pedidoMiniatura";

const pedido = (n: number | string): PedidoMiniatura => ({ chave: `k${n}`, glbUrl: "https://cdn.teste/a.glb" });

beforeEach(() => { limparMiniaturas(); });
afterEach(() => { vi.useRealTimers(); });

describe("obterMiniatura", () => {
  it("a mesma chave pedida duas vezes (mesmo em paralelo) chama renderizar uma só vez", async () => {
    const r = vi.fn(async () => "data:image/webp;base64,AAA");
    const [a, b] = await Promise.all([obterMiniatura(pedido(1), r), obterMiniatura(pedido(1), r)]);
    expect(a).toBe("data:image/webp;base64,AAA");
    expect(b).toBe(a);
    expect(await obterMiniatura(pedido(1), r)).toBe(a);
    expect(r).toHaveBeenCalledTimes(1);
  });

  it("LRU com 200 entradas: a 201.ª expulsa a menos usada", async () => {
    expect(MAX_MINIATURAS).toBe(200);
    const r = vi.fn(async (p: PedidoMiniatura) => `img-${p.chave}`);
    for (let i = 0; i < MAX_MINIATURAS; i++) await obterMiniatura(pedido(i), r);
    await obterMiniatura(pedido(0), r); // usa a 0: a menos usada passa a ser a 1
    expect(r).toHaveBeenCalledTimes(MAX_MINIATURAS);
    await obterMiniatura(pedido("nova"), r); // a 201.ª
    expect(r).toHaveBeenCalledTimes(MAX_MINIATURAS + 1);
    await obterMiniatura(pedido(0), r); // continua em memória
    expect(r).toHaveBeenCalledTimes(MAX_MINIATURAS + 1);
    await obterMiniatura(pedido(1), r); // foi expulsa: renderiza de novo
    expect(r).toHaveBeenCalledTimes(MAX_MINIATURAS + 2);
  });

  it("uma falha (null) não se repete durante 60 s e volta a tentar-se depois", async () => {
    vi.useFakeTimers();
    const r = vi.fn(async () => null as string | null);
    expect(await obterMiniatura(pedido(1), r)).toBeNull();
    vi.advanceTimersByTime(VALIDADE_FALHA_MS - 1000);
    expect(await obterMiniatura(pedido(1), r)).toBeNull();
    expect(r).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    r.mockResolvedValueOnce("data:ok");
    expect(await obterMiniatura(pedido(1), r)).toBe("data:ok");
    expect(r).toHaveBeenCalledTimes(2);
  });

  it("um renderizar que lança conta como falha (null), sem rebentar quem pede", async () => {
    const r = vi.fn(async () => { throw new Error("webgl"); });
    expect(await obterMiniatura(pedido(1), r)).toBeNull();
  });
});

describe("pedirMiniatura: quem já não espera deixa o pedido saltar", () => {
  it("se todos largam antes de o renderizador começar, aindaPrecisa() é false e o null não fica na cache como falha (ao voltar, pede-se outra vez)", async () => {
    let precisa: (() => boolean) | undefined;
    const r = vi.fn(async (_p: PedidoMiniatura, ainda?: () => boolean) => { precisa = ainda; return ainda?.() ? "data:ok" : null; });
    const a = pedirMiniatura(pedido(1), r);
    a.largar(); // a linha saiu do ecrã antes de a fila chegar a este pedido
    expect(await a.promessa).toBeNull();
    expect(precisa?.()).toBe(false);
    const b = pedirMiniatura(pedido(1), r); // a linha voltou: não herda um «falhou» de há 1 ms
    expect(await b.promessa).toBe("data:ok");
    expect(r).toHaveBeenCalledTimes(2);
  });

  it("com outra linha ainda à espera da mesma chave, o pedido continua necessário; só deixa de o ser quando a última larga (e largar duas vezes não conta duas)", async () => {
    let precisa!: () => boolean;
    const r = vi.fn(async (_p: PedidoMiniatura, ainda?: () => boolean) => { precisa = ainda!; return "data:ok"; });
    const a = pedirMiniatura(pedido(1), r), b = pedirMiniatura(pedido(1), r);
    await Promise.all([a.promessa, b.promessa]);
    a.largar(); a.largar();
    expect(precisa()).toBe(true);
    b.largar();
    expect(precisa()).toBe(false);
  });

  it("obterMiniatura (sem largar) mantém-se como era: um null a sério fica 60 s como falha", async () => {
    const r = vi.fn(async () => null as string | null);
    expect(await obterMiniatura(pedido(1), r)).toBeNull();
    expect(await obterMiniatura(pedido(1), r)).toBeNull();
    expect(r).toHaveBeenCalledTimes(1);
  });
});
