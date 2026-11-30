// A resposta de `rpc_ativos_opcoes`: os equipamentos do catálogo trazem o valor de compra e o residual (o formulário preenche o valor com a compra).
import { describe, expect, it } from "vitest";
import { opcoesDaResposta } from "./tipos";

describe("opcoesDaResposta: equipamentos do catálogo", () => {
  it("lê a compra e o residual, ao lado da vida em anos e em horas", () => {
    const r = opcoesDaResposta({ equipamentos: [{ id: "c1", nome: "Berbequim", vida_anos: "5", vida_horas: null, compra: "300.5", residual: 30 }] });
    expect(r.equipamentos).toEqual([{ id: "c1", nome: "Berbequim", vidaAnos: 5, vidaHoras: null, compra: 300.5, residual: 30 }]);
  });

  it("uma função da base que ainda não devolve a compra (resposta antiga) dá null, sem partir", () => {
    const r = opcoesDaResposta({ equipamentos: [{ id: "c1", nome: "Berbequim", vida_anos: 5, vida_horas: null }] });
    expect(r.equipamentos[0].compra).toBeNull();
    expect(r.equipamentos[0].residual).toBeNull();
  });

  it("compra vazia ou com texto que não é número vira null", () => {
    const r = opcoesDaResposta({ equipamentos: [{ id: "c1", nome: "A", compra: "" }, { id: "c2", nome: "B", compra: "abc" }] });
    expect(r.equipamentos.map((e) => e.compra)).toEqual([null, null]);
  });
});
