import { describe, expect, it } from "vitest";
import { aEncomendar, adivinharCategoria, dadosDaLista, erroMovimento, gastoPorCliente, lerLista, mudancaDePreco, outrasMudancas, porCategoria, procurarProdutos, quantos, situacao, textoDaLista, textoEncomenda, valorEmCasa, type Movimento } from "./regrasProdutos";

describe("colar a lista de preços", () => {
  it("lê o que se copia do Excel, com ou sem cabeçalho", () => {
    const { linhas, ignoradas } = lerLista("Referência\tDescrição\tPreço\n812287\tPapel hig. Jumbo strong j95\t10,48\r\n0026BRI\tARCOMATIC BRILL 5kg\t18.32 €\n\n");
    expect(ignoradas).toEqual([]);
    expect(linhas).toEqual([{ nome: "Papel hig. Jumbo strong j95", referencia: "812287", preco: 10.48 }, { nome: "ARCOMATIC BRILL 5kg", referencia: "0026BRI", preco: 18.32 }]);
  });
  it("com dois preços na linha, vale o da coluna do cabeçalho; sem cabeçalho, o último", () => {
    expect(lerLista("Código\tNome\tPreço final\tPVP\nA1\tEsponja mágica\t0,64\t0,99").linhas[0]!.preco).toBe(0.64);
    expect(lerLista("A1\tEsponja mágica\t0,99\t0,64").linhas[0]!.preco).toBe(0.64);
  });
  it("uma referência só com algarismos não passa por preço", () => {
    expect(lerLista("Saco do lixo 30 litros\t11394").linhas[0]).toEqual({ nome: "Saco do lixo 30 litros", referencia: "11394", preco: null });
  });
  it("aceita ponto e vírgula, milhares, preço inteiro na última coluna e só o nome", () => {
    expect(lerLista("X9;Autolavadora;1.250,00").linhas[0]).toMatchObject({ referencia: "X9", preco: 1250 });
    expect(lerLista("Balde com rodas\t45").linhas[0]).toMatchObject({ nome: "Balde com rodas", preco: 45 });
    expect(lerLista("Vassoura").linhas[0]).toEqual({ nome: "Vassoura", referencia: null, preco: null });
  });
  it("a mesma referência duas vezes conta uma, e o que não se percebe diz-se", () => {
    const r = lerLista("A1\tLuva M\t1,00\nA1\tLuva M\t2,00\n123\t45,00");
    expect(r.linhas).toEqual([{ nome: "Luva M", referencia: "A1", preco: 2 }]);
    expect(r.ignoradas).toHaveLength(1);
  });
  it("sem preço na lista, o preço não segue: na base fica o que lá estava", () => {
    expect(dadosDaLista(lerLista("Luva de nitrilo M").linhas)).toEqual([{ nome: "Luva de nitrilo M", referencia: null, sugestao: "protecao" }]);
  });
  it("diz o que aconteceu", () => {
    expect(textoDaLista({ novos: 12, mudados: 1, iguais: 40 })).toBe("12 novos, 1 alterado, 40 iguais ao que já cá estava");
    expect(textoDaLista(null)).toBe("Nada mudou");
  });
});

describe("produtos", () => {
  it.each([["ROLO SACO LIXO 30LT PRETO", "sacos"], ["Papel hig. Jumbo", "higiene"], ["Pano microfibra verde", "utensilios"], ["Detergente alcatifas 5 L", "limpeza"], ["Luvas limpeza M", "protecao"], ["Mangueira completa Nilfisk", "maquinas"], ["SUPRACID 10Kg", "outro"], ["Tapete urinol 3D", "higiene"]])("%s vai para %s", (n, c) => expect(adivinharCategoria(n)).toBe(c));
  it("mostra quanto mudou o preço, só quando mudou", () => {
    expect(mudancaDePreco({ preco: 3.5, preco_aceite: 3.2 })).toEqual({ antes: 3.2, dif: 0.3, pct: 9 });
    expect(mudancaDePreco({ preco: 3.2, preco_aceite: 3.2 })).toBeNull();
    expect(mudancaDePreco({ preco: 3.2, preco_aceite: null })).toBeNull();
  });
  it("mudar de caixa para unidade não passa por descida, e vê-se o que mudou", () => {
    const p = { nome: "Luvas azuis", unidade: "un", preco: 1, preco_aceite: 10, nome_aceite: "Luvas", unidade_aceite: "caixa" };
    expect(mudancaDePreco(p)).toBeNull();
    expect(outrasMudancas(p).map((x) => x.replace(/\s/g, " "))).toEqual(["Era 10,00 € por caixa", "Chamava-se «Luvas»"]);
    expect(outrasMudancas({ ...p, nome: "Luvas", unidade: "caixa" })).toEqual([]);
    expect(outrasMudancas({ preco: 3, preco_aceite: null })).toEqual([]);
  });
  it("procura sem acentos e por várias palavras; os «Outros» ficam no fim", () => {
    const l = [{ nome: "Coisa", categoria: "outro" }, { nome: "Pano Microfibra Azul", categoria: "utensilios" }, { nome: "Lixívia", categoria: "limpeza" }];
    expect(procurarProdutos(l, "azul pano").map((p) => p.nome)).toEqual(["Pano Microfibra Azul"]);
    expect(procurarProdutos(l, "lixivia")).toHaveLength(1);
    expect(porCategoria(l).at(-1)!.c.id).toBe("outro");
  });
  it("a situação de cada um", () => {
    expect([situacao({ quantidade: null, minimo: 5 }), situacao({ quantidade: 0, minimo: null }), situacao({ quantidade: 5, minimo: 5 }), situacao({ quantidade: 6, minimo: 5 }), situacao({ quantidade: 1, minimo: null })]).toEqual(["contar", "acabou", "pouco", "bem", "bem"]);
    expect(valorEmCasa([{ quantidade: 2, custo: 3 }, { quantidade: null, custo: 9 }, { quantidade: 4, custo: null }])).toBe(6);
    expect(quantos(1, "caixa")).toBe("1 caixa"); expect(quantos(2.5, "litro")).toBe("2,5 litros");
  });
  it("não deixa tirar mais do que há, nem tirar sem contar", () => {
    const p = { quantidade: 3, unidade: "un" as const };
    expect(erroMovimento("saida", "4", p)).toContain("Só há 3 unidades"); expect(erroMovimento("saida", "3", p)).toBeNull();
    expect(erroMovimento("saida", "1", { ...p, quantidade: null })).toContain("Conta primeiro"); expect(erroMovimento("contagem", "0", p)).toBeNull();
    expect(erroMovimento("entrada", "0", p)).toBe("Tem de ser mais do que zero."); expect(erroMovimento("entrada", "", p)).toBe("Falta dizer quantos.");
  });
  it("soma o que se gastou em cada cliente, só as saídas do período", () => {
    const m = (x: Partial<Movimento>): Movimento => ({ id: "", produto_id: "p", tipo: "saida", quantidade: 1, custo: 2, saldo: 0, cliente_id: null, notas: null, feito_por_nome: null, created_at: "2026-12-10T00:00:00Z", ...x });
    expect(gastoPorCliente([m({ cliente_id: "a", quantidade: 3 }), m({ cliente_id: "a", custo: null }), m({}), m({ tipo: "entrada" }), m({ created_at: "2026-11-10T00:00:00Z" })], "2026-12-01T00:00:00Z"))
      .toEqual([{ cliente: "a", valor: 6, saidas: 2, semCusto: 1 }, { cliente: null, valor: 2, saidas: 1, semCusto: 0 }]);
  });
  it("a encomenda pede até ao dobro do mínimo e já vai escrita", () => {
    expect(aEncomendar({ quantidade: 3, minimo: 5 })).toBe(7); expect(aEncomendar({ quantidade: 0, minimo: null })).toBe(0);
    const t = textoEncomenda("Ana Exemplo", [{ nome: "Papel jumbo", codigo: null, unidade: "pack", quantidade: 3, minimo: 5 }, { nome: "Sem mínimo", codigo: null, unidade: "un", quantidade: 0, minimo: null }], () => "812287");
    expect(t).toContain("Olá Ana,"); expect(t).toContain("- 7 packs: Papel jumbo (ref. 812287)"); expect(t).not.toContain("Sem mínimo");
  });
});
