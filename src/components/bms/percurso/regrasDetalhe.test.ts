import { describe, expect, it } from "vitest";
import { detalheDoServico } from "./regrasDetalhe";
import type { ItemProposta } from "./regrasPercurso";

const item = (x: Partial<ItemProposta>): ItemProposta => ({ nome: "Sala", detalhe: "", qtd: 1, m2: null, valor: 10, freq: "semanal", dias: [1], hora: "07:00", min: 60, ativos: [], ...x });

describe("o detalhe de um serviço, para o cliente", () => {
  it("a limpeza junta as áreas por piso, com os m² de cada um", () => {
    const d = detalheDoServico({ servico: "limpeza", itens: [item({ detalhe: "Piso 0", m2: 40 }), item({ detalhe: "Piso 1", m2: 30 }), item({ detalhe: "Piso 0", m2: 10 }), item({ nome: "Produtos", freq: null, dias: [], hora: null })] });
    expect(d.grupos.map((g) => [g.nome, g.itens.length])).toEqual([["Piso 0", 2], ["Piso 1", 1], ["Também inclui", 1]]);
    expect(d.factos.map((f) => f.valor)[0]).toBe("3");
    expect(d.factos[1]!.valor).toContain("80");
    expect(d.dias).toBeNull();
  });
  it("a mesma rotina em tudo diz-se uma vez, com os dias", () => {
    const d = detalheDoServico({ servico: "limpeza", itens: [item({ m2: 5, dias: [3, 1] }), item({ m2: 6, dias: [1, 3] })] });
    expect(d.dias).toEqual([1, 3]);
    expect(d.grupos).toHaveLength(1);
  });
  it("a manutenção agrupa por frequência e não conta as peças como equipamento", () => {
    const d = detalheDoServico({ servico: "manutencao", itens: [item({ freq: "trimestral", dias: [], qtd: 3 }), item({ freq: "trimestral", dias: [] }), item({ freq: "anual", dias: [] }), item({ nome: "Peças", freq: null, dias: [] })] });
    expect(d.factos).toEqual([{ rotulo: "equipamentos", valor: "5" }]);
    expect(d.grupos).toHaveLength(3);
    expect(d.grupos.at?.(-1)?.nome ?? d.grupos[2]!.nome).toBe("Também inclui");
  });
  it("as horas do front desk só se somam quando se sabem todas", () => {
    const posto = item({ freq: "diaria", dias: [1, 2, 3, 4, 5], hora: "08:00", min: 480, qtd: 2 });
    expect(detalheDoServico({ servico: "concierge", itens: [posto] }).factos).toEqual([{ rotulo: "pessoas", valor: "2" }, { rotulo: "por semana", valor: "80 h" }]);
    expect(detalheDoServico({ servico: "concierge", itens: [posto, { ...posto, min: null }] }).factos).toHaveLength(1);
  });
  it("uma proposta de antes, sem linhas, não inventa nada", () => {
    expect(detalheDoServico({ servico: "limpeza" })).toEqual({ factos: [], dias: null, comum: null, grupos: [] });
  });
});
