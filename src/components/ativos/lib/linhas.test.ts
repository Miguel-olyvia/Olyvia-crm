// Linhas de comunicações (P5): o número (912 345 678 e +351912345678 são o mesmo), a leitura tolerante das respostas da base, o custo mensal por moeda, a
// fidelização, e o formulário (validação, os argumentos de p_dados só com o que mudou, e o campo a que cada erro ATV75 a ATV77 se refere).
import { describe, expect, it } from "vitest";
import {
  argumentosDaLinha, camposDaLinha, campoDoErroLinha, camposEscondidosDaLinha, emFidelizacao, formatarNumero, LINHA_VAZIA, linhaLidaDaResposta, linhasDaResposta,
  linhasDoAparelhoDaResposta, motivoDaLinha, normalizarNumero, opcoesLinhasDaResposta, totaisMensais, validarLinha, type CamposLinha, type LinhaLista,
} from "./linhas";

const base = (o: Partial<LinhaLista> = {}): LinhaLista => ({
  id: "n1", numero: "+351912345678", tipo: "voz", plano: "Tarifário Empresas 15", dadosGb: 20, dadosIlimitados: false, fidelizacaoAte: "2028-10-31", estado: "ativa",
  canceladaEm: null, notas: null, operadorId: "op1", operadorNome: "NOS", atribuida: true, atribuicaoId: "at1", atribuidaDesde: "2026-01-01", pessoaId: "p1", pessoaNome: "Ana",
  temAparelho: true, aparelhoId: "a1", aparelhoCodigo: "TLM-001", aparelhoNome: "iPhone 15", aparelhoEstado: "ativo", utilizadorDiferente: false, mensalidade: 15, moeda: "EUR", ...o,
});

describe("normalizarNumero: o mesmo número escrito de formas diferentes dá o mesmo resultado (espelha a base)", () => {
  it("912 345 678 e +351912345678 são o mesmo número", () => {
    expect(normalizarNumero("912 345 678")).toBe("+351912345678");
    expect(normalizarNumero("+351912345678")).toBe("+351912345678");
    expect(normalizarNumero("+351 912 345 678")).toBe("+351912345678");
    expect(normalizarNumero("00351 912-345-678")).toBe("+351912345678");
    expect(normalizarNumero("(+351) 912.345.678")).toBe("+351912345678");
  });

  it("um número estrangeiro com + fica como está, sem separadores", () => {
    expect(normalizarNumero("+44 20 7946 0958")).toBe("+442079460958");
  });

  it("o que não é número dá nulo: poucos dígitos, letras, mais de 15 dígitos, 10 a 15 dígitos sem + nem 00, e vazio", () => {
    for (const mau of ["12345", "abc", "+3519123456789012", "3519123456789", "", "   ", "91234567x"]) expect(normalizarNumero(mau), mau).toBeNull();
  });

  it("formatarNumero agrupa os portugueses (+351 912 345 678) e deixa os outros em E.164", () => {
    expect(formatarNumero("+351912345678")).toBe("+351 912 345 678");
    expect(formatarNumero("+442079460958")).toBe("+442079460958");
    expect(formatarNumero(null)).toBe("");
  });
});

describe("custo mensal por moeda e fidelização", () => {
  it("soma por moeda, sem converter, só as linhas não canceladas com mensalidade visível", () => {
    const lista = [
      base(),
      base({ id: "n2", mensalidade: 10.5, estado: "suspensa" }),
      base({ id: "n3", mensalidade: 7, moeda: "USD" }),
      base({ id: "n4", mensalidade: 999, estado: "cancelada", canceladaEm: "2026-01-01" }),
      base({ id: "n5", mensalidade: null, moeda: null }),
    ];
    expect(totaisMensais(lista)).toEqual([{ moeda: "EUR", mensal: 25.5 }, { moeda: "USD", mensal: 7 }]);
  });

  it("sem custos (mensalidade nula em todas) não há totais", () => {
    expect(totaisMensais([base({ mensalidade: null, moeda: null })])).toEqual([]);
  });

  it("a fidelização termina na data: até lá está em fidelização, depois já não (sem tom de alerta: as linhas não têm alerta)", () => {
    expect(emFidelizacao(base({ fidelizacaoAte: "2028-10-31" }), "2026-11-30")).toBe(true);
    expect(emFidelizacao(base({ fidelizacaoAte: "2026-11-30" }), "2026-11-30")).toBe(true);
    expect(emFidelizacao(base({ fidelizacaoAte: "2026-11-29" }), "2026-11-30")).toBe(false);
    expect(emFidelizacao(base({ fidelizacaoAte: null }), "2026-11-30")).toBe(false);
    expect(emFidelizacao(base({ estado: "cancelada", fidelizacaoAte: "2028-10-31" }), "2026-11-30")).toBe(false);
  });
});

describe("leitura tolerante das respostas", () => {
  const bruta = {
    id: "n1", numero: "+351912345678", tipo: "voz", plano: "Tarifário Empresas 15", dados_gb: 20, dados_ilimitados: false, fidelizacao_ate: "2028-10-31", estado: "ativa",
    operador_id: "op1", operador_nome: "NOS", atribuida: true, atribuicao_id: "at1", atribuida_desde: "2026-01-01", pessoa_id: "p1", pessoa_nome: "Ana", tem_aparelho: true,
    aparelho_id: "a1", aparelho_codigo: "TLM-001", aparelho_nome: "iPhone 15", aparelho_estado: "ativo", utilizador_diferente: true, mensalidade: "15.00", moeda: "EUR",
  };

  it("a lista: uma resposta vazia ou estranha dá zero linhas e as permissões ausentes lêem-se como falsas", () => {
    expect(linhasDaResposta(null)).toEqual({ linhas: [], total: 0, truncado: false, podeVerCustos: false, podeEditar: false, podeVerFornecedores: false, podeVerNomes: false, podeVerAparelhos: false });
    expect(linhasDaResposta({ linhas: [{ numero: "sem id" }, 3, null] }).linhas).toEqual([]);
  });

  it("lê uma linha completa (a mensalidade vem em texto da base, e a moeda só se for EUR ou USD)", () => {
    const r = linhasDaResposta({ linhas: [bruta, { ...bruta, id: "n2", moeda: "GBP" }], total: 2, pode_ver_custos: true, pode_editar: true, pode_ver_nomes: true });
    expect(r.linhas[0]).toMatchObject({ id: "n1", numero: "+351912345678", tipo: "voz", dadosGb: 20, mensalidade: 15, moeda: "EUR", pessoaNome: "Ana", aparelhoCodigo: "TLM-001", utilizadorDiferente: true });
    expect(r.linhas[1].moeda).toBeNull();
    expect(r.podeVerCustos).toBe(true);
    expect(r.podeVerNomes).toBe(true);
    expect(r.podeVerFornecedores).toBe(false);
  });

  it("sem permissões a base não manda o que está escondido e o ecrã lê nulos (nunca inventa)", () => {
    const r = linhasDaResposta({ linhas: [{ id: "n1", numero: "+351912345678", tipo: "voz", estado: "ativa", atribuida: true, tem_aparelho: true }] });
    expect(r.linhas[0]).toMatchObject({ mensalidade: null, moeda: null, operadorNome: null, pessoaNome: null, aparelhoNome: null, utilizadorDiferente: null, atribuida: true, temAparelho: true });
  });

  it("a linha lida traz as atribuições (a aberta primeiro) e os eventos", () => {
    const l = linhaLidaDaResposta({
      ...bruta, atribuicoes: [{ id: "at1", pessoa_nome: "Ana", desde: "2026-01-01", ate: null, fim_motivo: null }, { id: "at0", pessoa_nome: "Rui", desde: "2025-01-01", ate: "2025-12-31", fim_motivo: "reatribuida" }, { sem: "id" }],
      eventos: [{ id: 3, tipo: "linha_atribuida", campos: ["pessoa_id", 7, "desde"], em: "2026-01-01T10:00:00Z", actor_nome: "Rita" }, { id: "x" }],
      pode_editar: true,
    });
    expect(l?.atribuicoes.map((a) => [a.id, a.fimMotivo])).toEqual([["at1", null], ["at0", "reatribuida"]]);
    expect(l?.eventos).toEqual([{ id: 3, tipo: "linha_atribuida", campos: ["pessoa_id", "desde"], em: "2026-01-01T10:00:00Z", actorNome: "Rita" }]);
    expect(l?.podeEditar).toBe(true);
    expect(linhaLidaDaResposta({ numero: "x" })).toBeNull();
  });

  it("as opções: o que falta é lista vazia", () => {
    expect(opcoesLinhasDaResposta(null)).toEqual({ pessoas: [], aparelhos: [] });
    expect(opcoesLinhasDaResposta({ pessoas: [{ id: "p1", nome: "Ana" }, { id: "p2" }], aparelhos: [{ id: "a1", codigo: "TLM-001", nome: "iPhone" }] })).toEqual({
      pessoas: [{ id: "p1", nome: "Ana" }], aparelhos: [{ id: "a1", codigo: "TLM-001", nome: "iPhone" }],
    });
  });

  it("as linhas de um telemóvel (a chave «linhas» de rpc_ativo_ler): ausente = sem permissão (nulo), presente e vazia = nenhuma", () => {
    expect(linhasDoAparelhoDaResposta({ kit_pecas: [] })).toBeNull();
    expect(linhasDoAparelhoDaResposta({ linhas: [] })).toEqual([]);
    expect(linhasDoAparelhoDaResposta({ linhas: [{ id: "n1", numero: "+351912345678", tipo: "voz", plano: "X", estado: "ativa", fidelizacao_ate: "2028-10-31", operador_nome: "NOS", utilizador_nome: "Ana", mensalidade: 15, moeda: "EUR" }, { x: 1 }] })).toEqual([
      { id: "n1", numero: "+351912345678", tipo: "voz", plano: "X", estado: "ativa", fidelizacaoAte: "2028-10-31", operadorNome: "NOS", utilizadorNome: "Ana", mensalidade: 15, moeda: "EUR" },
    ]);
  });
});

describe("o formulário", () => {
  const completo: CamposLinha = {
    numero: "912 345 678", tipo: "voz", operadorId: "op1", plano: "Tarifário Empresas 15", dadosGb: "20", dadosIlimitados: false, mensalidade: "15,00", moeda: "EUR",
    fidelizacaoAte: "2028-10-31", estado: "ativa", aparelhoId: "a1", notas: "",
  };
  const permissoes = { podeVerCustos: true, podeVerFornecedores: true, podeVerAparelhos: true };

  it("um formulário completo não tem erros", () => {
    expect(validarLinha(completo)).toEqual({});
  });

  it("o número e o tipo são obrigatórios; um número que não é número diz-o à parte", () => {
    expect(validarLinha(LINHA_VAZIA)).toMatchObject({ numero: "ativos.lin.val.numero", tipo: "ativos.lin.val.tipo" });
    expect(validarLinha({ ...completo, numero: "12345" }).numero).toBe("ativos.lin.val.numeroInvalido");
    expect(validarLinha({ ...completo, numero: "+351 912 345 678" }).numero).toBeUndefined();
  });

  it("os dados em GB: não negativos, duas casas, e ilimitados não levam limite", () => {
    expect(validarLinha({ ...completo, dadosGb: "-1" }).dadosGb).toBe("ativos.lin.val.dados");
    expect(validarLinha({ ...completo, dadosGb: "1,234" }).dadosGb).toBe("ativos.lin.val.dados");
    expect(validarLinha({ ...completo, dadosGb: "abc" }).dadosGb).toBe("ativos.lin.val.dados");
    expect(validarLinha({ ...completo, dadosIlimitados: true, dadosGb: "20" }).dadosGb).toBe("ativos.lin.val.dadosIlimitados");
    expect(validarLinha({ ...completo, dadosIlimitados: true, dadosGb: "" })).toEqual({});
  });

  it("a mensalidade (não negativa, duas casas), a fidelização (uma data que existe) e o plano e as notas (limites)", () => {
    expect(validarLinha({ ...completo, mensalidade: "-3" }).mensalidade).toBe("ativos.lin.val.mensalidade");
    expect(validarLinha({ ...completo, mensalidade: "0" })).toEqual({});
    expect(validarLinha({ ...completo, fidelizacaoAte: "2028-02-31" }).fidelizacaoAte).toBe("ativos.lin.val.data");
    expect(validarLinha({ ...completo, plano: "x".repeat(121) }).plano).toBe("ativos.lin.val.planoLimite");
    expect(validarLinha({ ...completo, notas: "x".repeat(1001) }).notas).toBe("ativos.lin.val.notasLimite");
  });

  it("os campos escondidos (sem custos, sem fornecedores, sem aparelhos) não têm onde mostrar um erro", () => {
    expect(camposEscondidosDaLinha(completo, { podeVerCustos: false, podeVerFornecedores: false, podeVerAparelhos: false })).toEqual(["mensalidade", "moeda", "operadorId", "aparelhoId"]);
    expect(camposEscondidosDaLinha({ ...completo, dadosIlimitados: true }, permissoes)).toEqual(["dadosGb"]);
    expect(camposEscondidosDaLinha(completo, permissoes)).toEqual([]);
  });

  it("ao registar, p_dados leva o que está preenchido, com o número JÁ normalizado; a moeda só com mensalidade", () => {
    expect(argumentosDaLinha(completo, null, permissoes)).toEqual({
      numero: "+351912345678", tipo: "voz", operador_id: "op1", plano: "Tarifário Empresas 15", dados_gb: 20, mensalidade: 15, moeda: "EUR", fidelizacao_ate: "2028-10-31", aparelho_ativo_id: "a1",
    });
    expect(argumentosDaLinha({ ...LINHA_VAZIA, numero: "912345678", tipo: "fixa" }, null, permissoes)).toEqual({ numero: "+351912345678", tipo: "fixa" });
  });

  it("ao editar só segue o que mudou (o que se apaga vai a null), e escrever o mesmo número de outra forma não é uma alteração", () => {
    const inicial = camposDaLinha(base());
    expect(argumentosDaLinha(inicial, inicial, permissoes)).toEqual({});
    expect(argumentosDaLinha({ ...inicial, numero: "912345678" }, inicial, permissoes)).toEqual({});
    expect(argumentosDaLinha({ ...inicial, plano: "", mensalidade: "20" }, inicial, permissoes)).toEqual({ plano: null, mensalidade: 20 });
    expect(argumentosDaLinha({ ...inicial, aparelhoId: "" }, inicial, permissoes)).toEqual({ aparelho_ativo_id: null });
  });

  it("sem custos a mensalidade e a moeda nunca se enviam; sem fornecedores o operador não; sem aparelhos o aparelho não", () => {
    const sem = { podeVerCustos: false, podeVerFornecedores: false, podeVerAparelhos: false };
    expect(argumentosDaLinha(completo, null, sem)).toEqual({ numero: "+351912345678", tipo: "voz", plano: "Tarifário Empresas 15", dados_gb: 20, fidelizacao_ate: "2028-10-31" });
  });

  it("dados ilimitados envia dados_gb a null ao editar uma linha que tinha limite", () => {
    const inicial = camposDaLinha(base({ dadosGb: 20 }));
    expect(argumentosDaLinha({ ...inicial, dadosIlimitados: true, dadosGb: "" }, inicial, permissoes)).toEqual({ dados_gb: null, dados_ilimitados: true });
  });

  it("os campos do formulário vêm da linha: o número formatado, os números com vírgula e as chaves vazias quando não há valor", () => {
    expect(camposDaLinha(base({ mensalidade: 15.5, dadosGb: null, plano: null, operadorId: null, aparelhoId: null, fidelizacaoAte: null }))).toMatchObject({
      numero: "+351 912 345 678", mensalidade: "15,50", dadosGb: "", plano: "", operadorId: "", aparelhoId: "", fidelizacaoAte: "", moeda: "EUR", estado: "ativa",
    });
  });
});

describe("campoDoErroLinha e motivoDaLinha", () => {
  const erro = (message: string, details: string | null) => ({ code: "P0001", message, details, hint: null });

  it("o ATV75, o ATV76 e o ATV77 dizem o campo pela chave que abre o motivo da base", () => {
    expect(campoDoErroLinha(erro("ATV75", "numero: um número de telefone com 9 a 15 dígitos."))).toBe("numero");
    expect(campoDoErroLinha(erro("ATV76", "numero: já existe uma linha ativa com este número."))).toBe("numero");
    expect(campoDoErroLinha(erro("ATV77", "aparelho_ativo_id: o aparelho tem de ser um telemóvel ativo desta organização."))).toBe("aparelhoId");
    expect(campoDoErroLinha(erro("ATV75", "dados_gb: não negativo, com duas casas decimais."))).toBe("dadosGb");
    expect(campoDoErroLinha(erro("ATV75", "fidelizacao_ate: fora do intervalo permitido."))).toBe("fidelizacaoAte");
    expect(campoDoErroLinha(erro("ATV75", "operador_id: o operador não existe nesta organização ou foi apagado."))).toBe("operadorId");
  });

  it("sem chave conhecida, ou noutro código, não há campo", () => {
    expect(campoDoErroLinha(erro("ATV75", "Uma linha cancelada já não se altera."))).toBeNull();
    expect(campoDoErroLinha(erro("ATV78", "desde: a data não pode ser futura."))).toBeNull();
    expect(campoDoErroLinha(erro("ATV67", "produto: x"))).toBeNull();
  });

  it("o motivo é o DETAIL da base sem a chave; o ATV78 também mostra o motivo", () => {
    expect(motivoDaLinha(erro("ATV76", "numero: já existe uma linha ativa com este número."))).toBe("já existe uma linha ativa com este número.");
    expect(motivoDaLinha(erro("ATV78", "A linha já tem utilizador. Devolva-a antes de a atribuir a outra pessoa."))).toBe("A linha já tem utilizador. Devolva-a antes de a atribuir a outra pessoa.");
    expect(motivoDaLinha(erro("ATV75", null))).toBeNull();
    expect(motivoDaLinha(erro("ATV66", "x: y"))).toBeNull();
  });
});
