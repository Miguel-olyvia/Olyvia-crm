// A resposta de `rpc_ativos_por_devolver`: o jsonb é lido com tolerância (nada rebenta com uma chave a faltar) e, sem detalhe,
// fica uma estrutura segura só com contagens (pessoas vazio, nunca nomes nem itens).
import { describe, expect, it } from "vitest";
import { chaveDiasRestantes, ordenarPorSaida, porDevolverDaResposta, resumoDaFaixa } from "./porDevolver";

const PESSOA = {
  pessoa_id: "p1", nome: "Ana Silva", saida_prevista: "2026-12-09", origem: "fim_contrato", dias_restantes: 12, vinculo_id: "v1",
  chefia_pessoa_id: "c1", n_itens: 2,
  itens: [
    { origem: "ativo", item_id: "i1", ref_id: "a1", codigo: "NIKE-IT-LAP-26-0001", nome: "Portátil", desde: "2026-06-01" },
    { origem: "frota", item_id: "i2", ref_id: "v9", codigo: "EP-11-EP", nome: "Renault Clio", desde: "2026-07-01" },
  ],
};

describe("porDevolverDaResposta", () => {
  it("lê o detalhe completo (pessoas, datas, itens da base e da frota)", () => {
    const r = porDevolverDaResposta({ hoje: "2026-11-27", dias: 90, detalhe: true, total_pessoas: 1, total_itens: 2, pessoas: [PESSOA] });
    expect(r).toMatchObject({ hoje: "2026-11-27", dias: 90, detalhe: true, totalPessoas: 1, totalItens: 2 });
    expect(r.pessoas).toHaveLength(1);
    expect(r.pessoas[0]).toMatchObject({ pessoaId: "p1", nome: "Ana Silva", saidaPrevista: "2026-12-09", origem: "fim_contrato", diasRestantes: 12, nItens: 2 });
    expect(r.pessoas[0].itens.map((i) => [i.origem, i.codigo, i.nome])).toEqual([
      ["ativo", "NIKE-IT-LAP-26-0001", "Portátil"],
      ["frota", "EP-11-EP", "Renault Clio"],
    ]);
  });

  it("sem detalhe (só contagens) devolve as contagens e nenhuma pessoa", () => {
    const r = porDevolverDaResposta({ hoje: "2026-11-27", dias: 30, detalhe: false, total_pessoas: 3, total_itens: 5, pessoas: [] });
    expect(r.detalhe).toBe(false);
    expect(r.totalPessoas).toBe(3);
    expect(r.totalItens).toBe(5);
    expect(r.pessoas).toEqual([]);
  });

  it("sem detalhe ignora pessoas mesmo que venham (nunca mostra nomes sem a base os dar)", () => {
    const r = porDevolverDaResposta({ detalhe: false, total_pessoas: 1, total_itens: 2, pessoas: [PESSOA] });
    expect(r.pessoas).toEqual([]);
  });

  it("o nome pode vir vazio (sem hr.pessoas.view) e fica null", () => {
    const r = porDevolverDaResposta({ detalhe: true, total_pessoas: 1, total_itens: 1, pessoas: [{ ...PESSOA, nome: null }] });
    expect(r.pessoas[0].nome).toBeNull();
  });

  it("uma resposta vazia, nula ou estranha dá zeros (nunca rebenta)", () => {
    for (const x of [null, undefined, "x", 7, [], {}]) {
      const r = porDevolverDaResposta(x);
      expect(r).toMatchObject({ detalhe: false, totalPessoas: 0, totalItens: 0, pessoas: [] });
    }
  });

  it("descarta pessoas sem identificador e itens sem identificador; uma origem desconhecida NUNCA passa a «ativo» (ficaria com uma ligação para um ativo que não existe)", () => {
    const r = porDevolverDaResposta({
      detalhe: true, total_pessoas: 2, total_itens: 1,
      pessoas: [{ nome: "Sem id" }, { ...PESSOA, origem: "estranha", itens: [{ item_id: "i1", codigo: "X", origem: "outra" }, { codigo: "sem id" }] }],
    });
    expect(r.pessoas).toHaveLength(1);
    expect(r.pessoas[0].origem).toBe("fim_contrato");
    expect(r.pessoas[0].itens).toEqual([]);
  });

  it("lê a origem «licenca»: o lugar de licença aberto (código nulo, nome = produto, ref = a licença), à parte do ativo e da frota", () => {
    const r = porDevolverDaResposta({
      detalhe: true, total_pessoas: 1, total_itens: 2,
      pessoas: [{ ...PESSOA, itens: [{ origem: "licenca", item_id: "g1", ref_id: "l1", codigo: null, nome: "Microsoft 365", desde: "2026-01-02" }, PESSOA.itens[0]] }],
    });
    expect(r.pessoas[0].itens.map((i) => [i.origem, i.itemId, i.refId, i.codigo, i.nome])).toEqual([
      ["licenca", "g1", "l1", null, "Microsoft 365"],
      ["ativo", "i1", "a1", "NIKE-IT-LAP-26-0001", "Portátil"],
    ]);
  });

  it("lê os itens ocultos (que a base conta sem dar os dados): licenças e frota por pessoa; sem a chave, zero", () => {
    const r = porDevolverDaResposta({
      detalhe: true, total_pessoas: 2, total_itens: 3,
      pessoas: [{ ...PESSOA, itens: [], n_itens: 2, ocultos: { licenca: 1, frota: "1" } }, { ...PESSOA, pessoa_id: "p2", itens: PESSOA.itens.slice(0, 1), n_itens: 1 }],
    });
    expect(r.pessoas[0].ocultos).toEqual({ licenca: 1, linha: 0, frota: 1 });
    expect(r.pessoas[0].itens).toEqual([]);
    expect(r.pessoas[0].nItens).toBe(2);
    expect(r.pessoas[1].ocultos).toEqual({ licenca: 0, linha: 0, frota: 0 });
  });

  it("lê a origem «linha» (P5): a linha aberta de quem sai (codigo = o número, nome = operador e plano, ref = a linha, item = a atribuição), à parte da licença e do ativo", () => {
    const r = porDevolverDaResposta({
      detalhe: true, total_pessoas: 1, total_itens: 2,
      pessoas: [{ ...PESSOA, itens: [{ origem: "linha", item_id: "at1", ref_id: "n1", codigo: "+351912345678", nome: "NOS · Tarifário Empresas 15", desde: "2026-01-02" }, PESSOA.itens[0]] }],
    });
    expect(r.pessoas[0].itens.map((i) => [i.origem, i.itemId, i.refId, i.codigo, i.nome])).toEqual([
      ["linha", "at1", "n1", "+351912345678", "NOS · Tarifário Empresas 15"],
      ["ativo", "i1", "a1", "NIKE-IT-LAP-26-0001", "Portátil"],
    ]);
  });

  it("uma origem que o ecrã não conhece é IGNORADA, nunca tratada como «ativo» (ficaria com uma ligação para um ativo que não existe)", () => {
    const r = porDevolverDaResposta({
      detalhe: true, total_pessoas: 1, total_itens: 3,
      pessoas: [{ ...PESSOA, itens: [{ origem: "contrato", item_id: "x1", ref_id: "r1", codigo: null, nome: "Outra coisa", desde: "2026-01-02" }, PESSOA.itens[0]] }],
    });
    expect(r.pessoas[0].itens.map((i) => i.origem)).toEqual(["ativo"]);
  });

  it("os itens ocultos de linhas (sem ativos.linhas.view) contam à parte, sem dados", () => {
    const r = porDevolverDaResposta({
      detalhe: true, total_pessoas: 1, total_itens: 2,
      pessoas: [{ ...PESSOA, itens: [], n_itens: 2, ocultos: { licenca: 0, linha: "2", frota: 0 } }],
    });
    expect(r.pessoas[0].ocultos).toEqual({ licenca: 0, linha: 2, frota: 0 });
    expect(r.pessoas[0].itens).toEqual([]);
  });

  it("os números que chegam como texto (numeric do Postgres) são lidos", () => {
    const r = porDevolverDaResposta({ detalhe: false, total_pessoas: "2", total_itens: "4", pessoas: [] });
    expect(r.totalPessoas).toBe(2);
    expect(r.totalItens).toBe(4);
  });
});

describe("chaveDiasRestantes", () => {
  it("já saiu, sai hoje, sai amanhã, sai daqui a N dias", () => {
    expect(chaveDiasRestantes(-3)).toBe("ativos.saidas.jaSaiu");
    expect(chaveDiasRestantes(0)).toBe("ativos.saidas.hoje");
    expect(chaveDiasRestantes(1)).toBe("ativos.saidas.amanha");
    expect(chaveDiasRestantes(12)).toBe("ativos.saidas.diasRestantes");
    expect(chaveDiasRestantes(null)).toBe("ativos.saidas.semData");
  });
});

describe("resumoDaFaixa", () => {
  it("escolhe o texto pelo plural de pessoas e de itens; sem ninguém não há faixa", () => {
    expect(resumoDaFaixa({ totalPessoas: 0, totalItens: 0 })).toBeNull();
    expect(resumoDaFaixa({ totalPessoas: 1, totalItens: 1 })).toBe("ativos.faixa.pessoa.item");
    expect(resumoDaFaixa({ totalPessoas: 1, totalItens: 3 })).toBe("ativos.faixa.pessoa.itens");
    expect(resumoDaFaixa({ totalPessoas: 2, totalItens: 1 })).toBe("ativos.faixa.pessoas.item");
    expect(resumoDaFaixa({ totalPessoas: 3, totalItens: 5 })).toBe("ativos.faixa.pessoas.itens");
  });
});

describe("ordenarPorSaida", () => {
  it("a saída mais próxima primeiro («já saiu» no topo), as sem data no fim, sem mexer na lista original", () => {
    const base = { nome: null, saidaPrevista: null, origem: "fim_contrato" as const, vinculoId: null, nItens: 0, itens: [] };
    const lista = [
      { ...base, pessoaId: "a", diasRestantes: 12 },
      { ...base, pessoaId: "b", diasRestantes: null },
      { ...base, pessoaId: "c", diasRestantes: -3 },
      { ...base, pessoaId: "d", diasRestantes: 0 },
    ];
    expect(ordenarPorSaida(lista).map((p) => p.pessoaId)).toEqual(["c", "d", "a", "b"]);
    expect(lista.map((p) => p.pessoaId)).toEqual(["a", "b", "c", "d"]);
  });
});
