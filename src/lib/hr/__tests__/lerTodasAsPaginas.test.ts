import { describe, it, expect } from "vitest";
import { lerTodasAsPaginas } from "@/lib/hr/lerTodasAsPaginas";

function base(total: number, falharDesde: number | null = null) {
  const linhas = Array.from({ length: total }, (_, i) => i);
  const pedidos: Array<[number, number]> = [];
  const pedir = (de: number, ate: number) => {
    pedidos.push([de, ate]);
    if (falharDesde === de) return Promise.resolve({ data: null, error: { message: "timeout" } });
    return Promise.resolve({ data: linhas.slice(de, ate + 1), error: null });
  };
  return { linhas, pedidos, pedir };
}

describe("lerTodasAsPaginas", () => {
  it("menos de 1000 linhas: um pedido so, tudo lido", async () => {
    const b = base(10);
    expect(await lerTodasAsPaginas<number>(b.pedir)).toEqual({ data: b.linhas, error: null });
    expect(b.pedidos).toEqual([[0, 999]]);
  });

  it("exactamente 1000: pede a segunda pagina (vazia) para saber que acabou", async () => {
    const b = base(1000);
    expect((await lerTodasAsPaginas<number>(b.pedir)).data).toEqual(b.linhas);
    expect(b.pedidos).toEqual([[0, 999], [1000, 1999]]);
  });

  it("2500 linhas: tres paginas, pela ordem", async () => {
    const b = base(2500);
    expect((await lerTodasAsPaginas<number>(b.pedir)).data).toEqual(b.linhas);
  });

  it("uma pagina falhada devolve o erro e nenhuma linha (nunca uma lista parcial)", async () => {
    const b = base(2500, 1000);
    expect(await lerTodasAsPaginas<number>(b.pedir)).toEqual({ data: null, error: { message: "timeout" } });
  });

  it("o tecto antigo mantem-se: le ate ele e nunca mais", async () => {
    const b = base(2500);
    const { data } = await lerTodasAsPaginas<number>(b.pedir, 2000);
    expect(data).toEqual(b.linhas.slice(0, 2000));
    expect(b.pedidos).toEqual([[0, 999], [1000, 1999]]);
    const c = base(2500);
    expect((await lerTodasAsPaginas<number>(c.pedir, 1500)).data).toEqual(c.linhas.slice(0, 1500));
    expect(c.pedidos).toEqual([[0, 999], [1000, 1499]]);
  });
});
