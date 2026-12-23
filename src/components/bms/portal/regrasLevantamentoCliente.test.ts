import { describe, expect, it } from "vitest";
import { estadoDoImovel, porqueNaoEnvia, resumoDaLista } from "./regrasLevantamentoCliente";

const ED = { id: "b", nome: "Escola Norte", morada: null };
const i = (x: object = {}) => ({ edificio: ED, imagens: 0, ativos: [], enviado_em: null, validado_em: null, ...x }) as Parameters<typeof estadoDoImovel>[0];
describe("o levantamento feito pelo cliente", () => {
  it("diz em que ponto está cada imóvel", () => {
    expect(estadoDoImovel(i({ edificio: null }))).toBe("por_dizer");
    expect(estadoDoImovel(i())).toBe("vazio");
    expect(estadoDoImovel(i({ imagens: 2 }))).toBe("com_coisas");
    expect(estadoDoImovel(i({ enviado_em: "x" }))).toBe("enviado");
    expect(estadoDoImovel(i({ enviado_em: "x", validado_em: "y" }))).toBe("a_orcamentar");
  });
  it("só se envia quando todos os imóveis abertos têm alguma coisa", () => {
    expect(porqueNaoEnvia([i({ edificio: null })])).toMatch(/juntar um imóvel/);
    expect(porqueNaoEnvia([i({ imagens: 1 }), i()])).toMatch(/Escola Norte/);
    expect(porqueNaoEnvia([i({ imagens: 1 }), i({ enviado_em: "x" })])).toBeNull();
    expect(porqueNaoEnvia([i({ enviado_em: "x" })])).toMatch(/juntar/);
  });
  it("resume a lista", () => {
    expect(resumoDaLista([{ tipo: "espaco" }, { tipo: "equipamento" }, { tipo: "equipamento" }])).toBe("1 área · 2 equipamentos");
    expect(resumoDaLista([{ tipo: "posto" }])).toBe("1 posto");
    expect(resumoDaLista([])).toBe("");
  });
});
