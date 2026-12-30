import { describe, expect, it } from "vitest";
import { limpo, linhasPdf, nomeDoFicheiro, paraFicha, pontosPdf, quantia } from "./regrasPdf";

const valor = { valor_mes: 1527.5, meses: 1, iva_taxa: 23, periodicidade: "Mensal" as const, data_inicio: "2027-01-01", duracao_meses: 12, validade: "2027-01-27" };
const item = (nome: string, valor?: number) => ({ nome, qtd: 1, vezes: null, dias: null, ...(valor == null ? {} : { valor }) }) as never;

describe("a proposta em PDF", () => {
  it("escreve quantias e datas à portuguesa", () => {
    expect(quantia(1527.5)).toBe("1 527,50"); expect(quantia(1234567)).toBe("1 234 567,00");
    const p = pontosPdf({ valor, condicoes: "" });
    expect(p.map((x) => x.titulo)[4]).toBe("5. PRAZO DE EXECUÇÃO"); expect(p[4]!.texto).toBe("De 01/01/2027 a 31/12/2027."); expect(p[3]!.texto).toBe("27/01/2027"); expect(p).toHaveLength(5);
  });
  it("o fim do prazo bate certo a meio do mês e no fim de janeiro", () => {
    const fim = (d: string, m: number) => pontosPdf({ valor: { ...valor, data_inicio: d, duracao_meses: m }, condicoes: "" })[4]!.texto.slice(-11, -1);
    expect(fim("2027-01-15", 12)).toBe("14/01/2028"); expect(fim("2027-01-31", 1)).toBe("28/02/2027");
  });
  it("cada linha com o seu preço, ou só o total do serviço", () => {
    const l = linhasPdf({ valor, linhas: [{ servico: "limpeza", descricao: "", valor: 100, itens: [item("Escritório", 60), item("Copa", 40)] }] });
    expect(l.map((x) => x.valor)).toEqual([60, 40]);
    const t = linhasPdf({ valor, linhas: [{ servico: "limpeza", descricao: "", valor: 100, itens: [item("Escritório"), item("Copa")] }] });
    expect(t.map((x) => x.valor)).toEqual([100, null, null]);
  });
  it("os dados escritos vão limpos para a ficha, e o NIF sem espaços", () => {
    expect(paraFicha({ nome: " Casa de Ensaio ", nif: "500 000 000", morada: "", contacto: " Ana ", telefone: null, email: "a@exemplo.pt" }))
      .toEqual({ nome: "Casa de Ensaio", nif: "500000000", morada_faturacao: null, contacto_nome: "Ana", contacto_telefone: null, contacto_email: "a@exemplo.pt" });
  });
  it("tira os sinais que a letra do PDF não tem, e não os portugueses", () => {
    expect(limpo("Ação às 3.ªs · 50 € – «já» 🎉→")).toBe("Ação às 3.ªs · 50 € – «já»");
    expect(nomeDoFicheiro({ referencia: "BMG 2027/001-2", cliente: { nome: "Casa: A/B, Lda." } })).toBe("Proposta BMG 2027-001-2 Casa A-B, Lda.pdf");
  });
});
