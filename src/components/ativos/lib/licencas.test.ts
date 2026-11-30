// Licenças e subscrições (P4): as contas (custo mensal equivalente, livres, totais por moeda sem converter), a leitura tolerante das respostas da base e
// o formulário (validação, os argumentos de p_dados só com o que mudou, e o campo a que cada erro ATV67 se refere).
import { describe, expect, it } from "vitest";
import {
  argumentosDaLicenca, campoDoErroLicenca, camposDaLicenca, camposEscondidosDaLicenca, custoDosLivres, custoMensalEquivalente, estadoDaRenovacao, LICENCA_VAZIA,
  licencaLidaDaResposta, licencasDaResposta, opcoesLicencasDaResposta, pareceChaveDeProduto, totaisDeLugares, totaisPorMoeda, validarLicenca,
  type CamposLicenca, type LicencaLista,
} from "./licencas";

const base = (o: Partial<LicencaLista> = {}): LicencaLista => ({
  id: "l1", produto: "Microsoft 365", fabricante: "Microsoft", modelo: "por_utilizador", lugaresContratados: 4, emUso: 3, livres: 1, periodicidade: "anual",
  proximaRenovacao: null, renovacaoAutomatica: false, meioPagamento: null, estado: "ativa", canceladaEm: null, notas: null, responsavelUserId: null, responsavelNome: null,
  fornecedorId: null, fornecedorNome: null, revendedorId: null, revendedorNome: null, custoUnitario: 132, moeda: "EUR", ...o,
});

describe("custo mensal equivalente", () => {
  it("132 EUR por lugar por ano x 4 lugares = 44 EUR por mês", () => {
    expect(custoMensalEquivalente(base())).toBe(44);
  });

  it("uma conta da empresa de 35 USD por mês custa 35 por mês (sem lugares: o custo é o total)", () => {
    const runway = base({ produto: "Runway", modelo: "conta_empresa", lugaresContratados: null, emUso: 0, livres: null, periodicidade: "mensal", custoUnitario: 35, moeda: "USD" });
    expect(custoMensalEquivalente(runway)).toBe(35);
  });

  it("mensal por lugar: custo x lugares; anual divide por 12 e arredonda ao cêntimo", () => {
    expect(custoMensalEquivalente(base({ periodicidade: "mensal", custoUnitario: 12.5, lugaresContratados: 10 }))).toBe(125);
    expect(custoMensalEquivalente(base({ periodicidade: "anual", custoUnitario: 100, lugaresContratados: 1 }))).toBe(8.33);
  });

  it("pagar por uso, ou sem custo (ou com o custo escondido): não há custo mensal (nulo, nunca zero); um custo zero é zero", () => {
    expect(custoMensalEquivalente(base({ periodicidade: "por_uso" }))).toBeNull();
    expect(custoMensalEquivalente(base({ custoUnitario: null }))).toBeNull();
    expect(custoMensalEquivalente(base({ custoUnitario: 0 }))).toBe(0);
  });
});

describe("lugares livres e o custo da diferença", () => {
  it("o custo dos livres é o custo mensal de um lugar x os lugares livres", () => {
    expect(custoDosLivres(base({ periodicidade: "mensal", custoUnitario: 10, lugaresContratados: 5, emUso: 2, livres: 3 }))).toBe(30);
    expect(custoDosLivres(base({ lugaresContratados: 4, emUso: 3, livres: 1 }))).toBe(11);
  });

  it("sem lugares (conta da empresa, por uso), sem custo, ou sem livres: nulo ou zero conforme o caso", () => {
    expect(custoDosLivres(base({ modelo: "conta_empresa", lugaresContratados: null, livres: null }))).toBeNull();
    expect(custoDosLivres(base({ custoUnitario: null }))).toBeNull();
    expect(custoDosLivres(base({ livres: 0, emUso: 4 }))).toBe(0);
  });
});

describe("totais", () => {
  const lista = [
    base(),
    base({ id: "l2", produto: "Runway", modelo: "conta_empresa", lugaresContratados: null, emUso: 0, livres: null, periodicidade: "mensal", custoUnitario: 35, moeda: "USD" }),
    base({ id: "l3", produto: "Antiga", estado: "cancelada", canceladaEm: "2026-01-01", custoUnitario: 999 }),
    base({ id: "l4", produto: "Figma", periodicidade: "mensal", custoUnitario: 15, lugaresContratados: 2, emUso: 1, livres: 1 }),
  ];

  it("os custos mostram-se por moeda, sem converter: EUR e USD separados, e as canceladas não contam", () => {
    expect(totaisPorMoeda(lista)).toEqual([
      { moeda: "EUR", mensal: 74, livres: 26 },
      { moeda: "USD", mensal: 35, livres: 0 },
    ]);
  });

  it("sem custos visíveis (todos nulos) não há totais", () => {
    expect(totaisPorMoeda(lista.map((l) => ({ ...l, custoUnitario: null, moeda: null })))).toEqual([]);
  });

  it("os lugares contratados, em uso e livres somam só as licenças ativas com lugares", () => {
    expect(totaisDeLugares(lista)).toEqual({ contratados: 6, emUso: 4, livres: 2 });
  });
});

describe("renovação", () => {
  it("uma data passada é vencida, até 30 dias é a vencer, depois em dia; sem data ou cancelada não tem estado", () => {
    expect(estadoDaRenovacao(base({ proximaRenovacao: "2026-11-01" }), "2026-11-30")).toBe("vencido");
    expect(estadoDaRenovacao(base({ proximaRenovacao: "2026-12-20" }), "2026-11-30")).toBe("a_vencer");
    expect(estadoDaRenovacao(base({ proximaRenovacao: "2027-06-01" }), "2026-11-30")).toBe("em_dia");
    expect(estadoDaRenovacao(base({ proximaRenovacao: null }), "2026-11-30")).toBe("sem_data");
    expect(estadoDaRenovacao(base({ proximaRenovacao: "2026-12-01", estado: "cancelada" }), "2026-11-30")).toBe("sem_data");
  });
});

describe("a leitura tolerante da lista", () => {
  it("lê as licenças, os lugares e as permissões; o que falta lê-se como vazio", () => {
    const r = licencasDaResposta({
      licencas: [{ id: "l1", produto: "Microsoft 365", modelo: "por_utilizador", lugares_contratados: 4, em_uso: 3, livres: 1, periodicidade: "anual", estado: "ativa", custo_unitario: 132, moeda: "EUR" }],
      total: 1, truncado: false, pode_ver_custos: true, pode_editar: true, pode_ver_fornecedores: false,
    });
    expect(r.licencas).toHaveLength(1);
    expect(r.licencas[0]).toMatchObject({ id: "l1", produto: "Microsoft 365", lugaresContratados: 4, emUso: 3, livres: 1, custoUnitario: 132, moeda: "EUR", fabricante: null });
    expect(r).toMatchObject({ total: 1, truncado: false, podeVerCustos: true, podeEditar: true, podeVerFornecedores: false });
  });

  it("sem custos a base não manda o custo nem a moeda: ficam nulos, e podeVerCustos é falso", () => {
    const r = licencasDaResposta({ licencas: [{ id: "l1", produto: "X", modelo: "conta_empresa", periodicidade: "mensal", estado: "ativa" }], pode_ver_custos: false });
    expect(r.licencas[0].custoUnitario).toBeNull();
    expect(r.licencas[0].moeda).toBeNull();
    expect(r.podeVerCustos).toBe(false);
  });

  it("uma resposta vazia ou estranha dá zero licenças; uma licença sem id, sem modelo ou com modelo desconhecido sai", () => {
    expect(licencasDaResposta(null).licencas).toEqual([]);
    expect(licencasDaResposta("x").licencas).toEqual([]);
    const r = licencasDaResposta({ licencas: [{ produto: "sem id", modelo: "por_uso", periodicidade: "mensal", estado: "ativa" }, { id: "a", produto: "A", modelo: "outro", periodicidade: "mensal", estado: "ativa" }, { id: "b", produto: "B", modelo: "por_uso", periodicidade: "mensal", estado: "ativa" }] });
    expect(r.licencas.map((l) => l.id)).toEqual(["b"]);
  });

  it("sem a chave pode_ver_custos (base antiga) lê-se como falso: nunca se mostra o que a base não mandou", () => {
    expect(licencasDaResposta({ licencas: [] }).podeVerCustos).toBe(false);
    expect(licencasDaResposta({ licencas: [] }).podeEditar).toBe(false);
  });
});

describe("a leitura de uma licença", () => {
  it("lê os lugares (pessoa ou dispositivo), a refaturação, os eventos e a referência ao cofre", () => {
    const l = licencaLidaDaResposta({
      id: "l1", produto: "Microsoft 365", modelo: "por_utilizador", periodicidade: "anual", estado: "ativa", lugares_contratados: 4, em_uso: 1, livres: 3, cofre_referencia: "Cofre IT, pasta Microsoft",
      lugares: [
        { id: "g1", tipo: "pessoa", pessoa_id: "p1", pessoa_nome: "Ana", desde: "2026-01-02", ate: null, fim_motivo: null },
        { id: "g2", tipo: "dispositivo", ativo_id: "a1", ativo_codigo: "PES-001", ativo_nome: "Portátil", desde: "2026-01-02", ate: "2026-03-01", fim_motivo: "libertado" },
      ],
      refaturacao: [{ org_destino_id: "o1", nome: "BMGest", percentagem: 25 }],
      eventos: [{ id: 7, tipo: "licenca_criada", campos: [], em: "2026-01-02T10:00:00Z", actor_nome: "Rui" }],
      pode_ver_custos: true, pode_editar: true, pode_ver_nomes: true, pode_ver_fornecedores: true,
    });
    expect(l).not.toBeNull();
    expect(l!.cofreReferencia).toBe("Cofre IT, pasta Microsoft");
    expect(l!.lugares).toHaveLength(2);
    expect(l!.lugares[0]).toMatchObject({ id: "g1", tipo: "pessoa", pessoaNome: "Ana", ate: null });
    expect(l!.lugares[1]).toMatchObject({ tipo: "dispositivo", ativoCodigo: "PES-001", fimMotivo: "libertado" });
    expect(l!.refaturacao).toEqual([{ orgDestinoId: "o1", nome: "BMGest", percentagem: 25 }]);
    expect(l!.eventos[0]).toMatchObject({ id: 7, tipo: "licenca_criada", actorNome: "Rui" });
    expect(l!.podeVerNomes).toBe(true);
  });

  it("sem nomes a base manda o lugar sem a pessoa: o nome fica nulo (nunca «undefined»)", () => {
    const l = licencaLidaDaResposta({ id: "l1", produto: "X", modelo: "por_utilizador", periodicidade: "mensal", estado: "ativa", lugares: [{ id: "g1", tipo: "pessoa", desde: "2026-01-02" }], pode_ver_nomes: false });
    expect(l!.lugares[0].pessoaNome).toBeNull();
    expect(l!.lugares[0].pessoaId).toBeNull();
  });

  it("uma resposta que não é uma licença dá nulo", () => {
    expect(licencaLidaDaResposta(null)).toBeNull();
    expect(licencaLidaDaResposta({ produto: "sem id" })).toBeNull();
  });
});

describe("as opções dos formulários", () => {
  it("lê as pessoas, os dispositivos, os responsáveis e as empresas do grupo; o que falta é lista vazia", () => {
    const o = opcoesLicencasDaResposta({ pessoas: [{ id: "p1", nome: "Ana" }], dispositivos: [{ id: "a1", codigo: "PES-001", nome: "Portátil" }], responsaveis: [{ id: "u1", nome: "Rui" }], empresas_grupo: [{ id: "o1", nome: "BMGest" }] });
    expect(o).toEqual({ pessoas: [{ id: "p1", nome: "Ana" }], dispositivos: [{ id: "a1", codigo: "PES-001", nome: "Portátil" }], responsaveis: [{ id: "u1", nome: "Rui" }], empresasGrupo: [{ id: "o1", nome: "BMGest" }] });
    expect(opcoesLicencasDaResposta(null)).toEqual({ pessoas: [], dispositivos: [], responsaveis: [], empresasGrupo: [] });
  });
});

describe("a referência ao cofre nunca é uma chave de produto", () => {
  it("cinco grupos de cinco caracteres separados por hífen, em qualquer ponto do texto, ainda que em minúsculas", () => {
    expect(pareceChaveDeProduto("ABCDE-12345-FGHIJ-67890-KLMNO")).toBe(true);
    expect(pareceChaveDeProduto("chave: abcde-12345-fghij-67890-klmno")).toBe(true);
    expect(pareceChaveDeProduto("Cofre IT, pasta Microsoft")).toBe(false);
    expect(pareceChaveDeProduto("Bitwarden 2024-11-30")).toBe(false);
  });
});

describe("o formulário", () => {
  const valida: CamposLicenca = { ...LICENCA_VAZIA, produto: "Microsoft 365", modelo: "por_utilizador", lugares: "4", periodicidade: "anual", custoUnitario: "132" };

  it("uma licença completa valida sem erros", () => {
    expect(validarLicenca(valida)).toEqual({});
  });

  it("o produto, o modelo e a periodicidade são obrigatórios", () => {
    const e = validarLicenca({ ...LICENCA_VAZIA });
    expect(Object.keys(e).sort()).toEqual(["modelo", "periodicidade", "produto"]);
  });

  it("os lugares só se pedem por utilizador e por dispositivo (inteiro positivo), e não se escrevem nos outros modelos", () => {
    expect(validarLicenca({ ...valida, lugares: "" }).lugares).toBeTruthy();
    expect(validarLicenca({ ...valida, lugares: "0" }).lugares).toBeTruthy();
    expect(validarLicenca({ ...valida, lugares: "2,5" }).lugares).toBeTruthy();
    expect(validarLicenca({ ...valida, modelo: "por_dispositivo", lugares: "10" })).toEqual({});
    expect(validarLicenca({ ...valida, modelo: "conta_empresa", lugares: "3" }).lugares).toBeTruthy();
    expect(validarLicenca({ ...valida, modelo: "conta_empresa", lugares: "" })).toEqual({});
  });

  it("o custo é um número não negativo com no máximo duas casas; aceita «1.234,50»", () => {
    expect(validarLicenca({ ...valida, custoUnitario: "-1" }).custoUnitario).toBeTruthy();
    expect(validarLicenca({ ...valida, custoUnitario: "abc" }).custoUnitario).toBeTruthy();
    expect(validarLicenca({ ...valida, custoUnitario: "1,234" }).custoUnitario).toBeTruthy();
    expect(validarLicenca({ ...valida, custoUnitario: "1.234,50" })).toEqual({});
    expect(validarLicenca({ ...valida, custoUnitario: "" })).toEqual({});
  });

  it("pagar por uso não tem renovação; a renovação automática pede a data", () => {
    expect(validarLicenca({ ...valida, periodicidade: "por_uso", renovacaoAutomatica: true }).renovacaoAutomatica).toBeTruthy();
    expect(validarLicenca({ ...valida, periodicidade: "por_uso", proximaRenovacao: "2027-01-01" }).proximaRenovacao).toBeTruthy();
    expect(validarLicenca({ ...valida, renovacaoAutomatica: true, proximaRenovacao: "" }).proximaRenovacao).toBeTruthy();
    expect(validarLicenca({ ...valida, renovacaoAutomatica: true, proximaRenovacao: "2027-01-01" })).toEqual({});
    expect(validarLicenca({ ...valida, proximaRenovacao: "2027-02-30" }).proximaRenovacao).toBeTruthy();
  });

  it("a referência ao cofre recusa a chave de produto e as quebras de linha, e tem no máximo 200 caracteres", () => {
    expect(validarLicenca({ ...valida, cofreReferencia: "ABCDE-12345-FGHIJ-67890-KLMNO" }).cofreReferencia).toBeTruthy();
    expect(validarLicenca({ ...valida, cofreReferencia: "linha1\nlinha2" }).cofreReferencia).toBeTruthy();
    expect(validarLicenca({ ...valida, cofreReferencia: "x".repeat(201) }).cofreReferencia).toBeTruthy();
    expect(validarLicenca({ ...valida, cofreReferencia: "Cofre IT, pasta Microsoft" })).toEqual({});
  });

  it("os limites de tamanho: produto 120, fabricante 80, notas 1000", () => {
    expect(validarLicenca({ ...valida, produto: "x".repeat(121) }).produto).toBeTruthy();
    expect(validarLicenca({ ...valida, fabricante: "x".repeat(81) }).fabricante).toBeTruthy();
    expect(validarLicenca({ ...valida, notas: "x".repeat(1001) }).notas).toBeTruthy();
  });
});

describe("os argumentos de p_dados", () => {
  const completa: CamposLicenca = {
    ...LICENCA_VAZIA, produto: " Microsoft 365 ", fabricante: "Microsoft", modelo: "por_utilizador", lugares: "4", custoUnitario: "132,50", moeda: "EUR", periodicidade: "anual",
    proximaRenovacao: "2027-01-01", renovacaoAutomatica: true, meioPagamento: "cartao", responsavelUserId: "u1", fornecedorId: "f1", revendedorId: "f2", cofreReferencia: "Cofre IT", notas: "Contrato 2026",
  };
  const permissoes = { podeVerCustos: true, podeVerFornecedores: true };

  it("ao criar leva tudo o que está preenchido, com o texto aparado e os números convertidos", () => {
    expect(argumentosDaLicenca(completa, null, permissoes)).toEqual({
      produto: "Microsoft 365", fabricante: "Microsoft", modelo: "por_utilizador", lugares_contratados: 4, custo_unitario: 132.5, moeda: "EUR", periodicidade: "anual",
      proxima_renovacao: "2027-01-01", renovacao_automatica: true, meio_pagamento: "cartao", responsavel_user_id: "u1", fornecedor_id: "f1", revendedor_id: "f2",
      cofre_referencia: "Cofre IT", notas: "Contrato 2026",
    });
  });

  it("ao criar não leva o que está vazio nem o que o utilizador não pode ver ou escrever (custos e fornecedores)", () => {
    const r = argumentosDaLicenca(completa, null, { podeVerCustos: false, podeVerFornecedores: false });
    expect(r).not.toHaveProperty("custo_unitario");
    expect(r).not.toHaveProperty("moeda");
    expect(r).not.toHaveProperty("fornecedor_id");
    expect(r).not.toHaveProperty("revendedor_id");
    const minima = argumentosDaLicenca({ ...LICENCA_VAZIA, produto: "X", modelo: "conta_empresa", periodicidade: "mensal" }, null, permissoes);
    expect(minima).toEqual({ produto: "X", modelo: "conta_empresa", periodicidade: "mensal" });
  });

  it("ao editar leva só o que mudou, e o que se apaga vai a null", () => {
    const inicial = { ...completa, produto: "Microsoft 365" };
    expect(argumentosDaLicenca({ ...inicial, lugares: "5", notas: "" }, inicial, permissoes)).toEqual({ lugares_contratados: 5, notas: null });
    expect(argumentosDaLicenca(inicial, inicial, permissoes)).toEqual({});
  });

  it("ao editar sem poder ver custos nunca envia as chaves de custo, mesmo que o campo tivesse mudado", () => {
    const inicial = { ...completa };
    expect(argumentosDaLicenca({ ...inicial, custoUnitario: "999", moeda: "USD" }, inicial, { podeVerCustos: false, podeVerFornecedores: true })).toEqual({});
  });

  it("os campos do formulário lêem-se de uma licença da base (os números em texto com vírgula)", () => {
    const c = camposDaLicenca({ ...base({ custoUnitario: 132.5, proximaRenovacao: "2027-01-01", renovacaoAutomatica: true }), cofreReferencia: "Cofre IT" } as never);
    expect(c).toMatchObject({ produto: "Microsoft 365", lugares: "4", custoUnitario: "132,50", moeda: "EUR", proximaRenovacao: "2027-01-01", renovacaoAutomatica: true, cofreReferencia: "Cofre IT" });
  });
});

describe("o campo de cada erro ATV67 (pela chave no motivo da base)", () => {
  const erro = (details: string) => ({ code: "P0001", message: "ATV67", details, hint: null });
  it("a chave que abre o motivo diz o campo", () => {
    expect(campoDoErroLicenca(erro("lugares_contratados: há 3 lugares em uso."))).toBe("lugares");
    expect(campoDoErroLicenca(erro("modelo: há lugares abertos."))).toBe("modelo");
    expect(campoDoErroLicenca(erro("cofre_referencia: diga onde está a credencial."))).toBe("cofreReferencia");
    expect(campoDoErroLicenca(erro("custo_unitario: tem de ser um número."))).toBe("custoUnitario");
    expect(campoDoErroLicenca(erro("proxima_renovacao: pagar por uso não tem renovação."))).toBe("proximaRenovacao");
    expect(campoDoErroLicenca(erro("fornecedor_id: o fornecedor não existe."))).toBe("fornecedorId");
    expect(campoDoErroLicenca(erro("produto: o produto é obrigatório."))).toBe("produto");
  });

  it("sem chave conhecida, ou noutro código, não é de um campo", () => {
    expect(campoDoErroLicenca(erro("destinos: uma lista."))).toBeNull();
    expect(campoDoErroLicenca({ code: "P0001", message: "ATV68", details: "produto: x" })).toBeNull();
    expect(campoDoErroLicenca(null)).toBeNull();
  });
});

describe("os campos escondidos do formulário", () => {
  const todos = { podeVerCustos: true, podeVerFornecedores: true };
  const base: CamposLicenca = { ...LICENCA_VAZIA, produto: "X", modelo: "por_utilizador", lugares: "4", periodicidade: "anual" };

  it("os lugares só estão à vista nos modelos com lugares", () => {
    expect(camposEscondidosDaLicenca(base, todos)).not.toContain("lugares");
    expect(camposEscondidosDaLicenca({ ...base, modelo: "conta_empresa" }, todos)).toContain("lugares");
    expect(camposEscondidosDaLicenca({ ...base, modelo: "por_uso" }, todos)).toContain("lugares");
    // Sem modelo escolhido também não há lugares à vista.
    expect(camposEscondidosDaLicenca({ ...base, modelo: "" }, todos)).toContain("lugares");
  });

  it("a renovação não está à vista a pagar por uso", () => {
    expect(camposEscondidosDaLicenca({ ...base, periodicidade: "por_uso" }, todos)).toEqual(expect.arrayContaining(["proximaRenovacao", "renovacaoAutomatica"]));
    expect(camposEscondidosDaLicenca(base, todos)).not.toContain("proximaRenovacao");
  });

  it("sem ativos.custos.view não há custo nem moeda, e sem poder ver fornecedores não há fornecedor nem revendedor", () => {
    expect(camposEscondidosDaLicenca(base, { podeVerCustos: false, podeVerFornecedores: true })).toEqual(expect.arrayContaining(["custoUnitario", "moeda"]));
    expect(camposEscondidosDaLicenca(base, { podeVerCustos: true, podeVerFornecedores: false })).toEqual(expect.arrayContaining(["fornecedorId", "revendedorId"]));
    expect(camposEscondidosDaLicenca(base, todos)).toEqual([]);
  });
});
