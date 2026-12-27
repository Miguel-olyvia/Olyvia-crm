import { describe, expect, it } from "vitest";
import { margemTexto, custoTexto, avencaPorMes, contasDoMes, custosDeFora, decisoes, dinheiroDoMes, minutosFeitos, parteDoMes, partesDoContrato, somarAoMes, topo, ultimoDia, type ContratoGestao, type DadosGestao, type FaturaGestao, type TarefaGestao } from "./contasGestao";

const k = (x: Partial<ContratoGestao> = {}): ContratoGestao => ({ id: "k", cliente_id: "a", titulo: "Avença", estado: "ativo", data_inicio: "2026-01-01", data_fim: null, tem_avenca: true, valor_avenca: 1000, periodicidade_pagamento: "mensal", linhas: [{ servico: "limpeza", valor: 1000 }], ...x });
const f = (x: Partial<FaturaGestao> = {}): FaturaGestao => ({ cliente_id: "a", contrato_id: null, pedido_id: null, valor: 100, total: 123, vencimento: "2026-12-10", estado: "preparada", paga_em: null, created_at: "2026-12-05T10:00:00Z", ...x });
const t = (x: Partial<TarefaGestao> = {}): TarefaGestao => ({ id: "t", cliente_id: "a", servico: "limpeza", inicio_previsto: "2026-12-10T09:00:00Z", duracao_min: 120, estado: "concluida", tecnico_pessoa_id: "p", tecnico_nome: "Ana", checkin_em: "2026-12-10T09:05:00Z", checkout_em: "2026-12-10T12:05:00Z", ...x });
const d = (x: Partial<DadosGestao> = {}): DadosGestao => ({ contratos: [], faturas: [], tarefas: [], custos: new Map([["p", { hora: 10 }]]), estrelas: new Map(), hoje: "2026-12-24", ...x });

describe("a receita", () => {
  it("a avença reparte-se por mês, seja qual for a periodicidade", () => {
    expect(avencaPorMes(k({ periodicidade_pagamento: "Trimestral", valor_avenca: 3000 }))).toBe(1000);
    expect(avencaPorMes(k({ periodicidade_pagamento: null }))).toBeNull();
    expect(avencaPorMes(k({ tem_avenca: false }))).toBe(0);
  });
  it("só conta a parte do mês em vigor", () => {
    expect(parteDoMes(k({ data_inicio: "2026-12-17" }), "2026-12")).toBeCloseTo(15 / 31);
    expect(parteDoMes(k({ data_fim: "2026-12-10" }), "2026-12")).toBeCloseTo(10 / 31);
    expect(parteDoMes(k({ data_fim: "2026-11-30" }), "2026-12")).toBe(0);
    expect(parteDoMes(k({ estado: "suspenso" }), "2026-12")).toBe(0);
    expect(parteDoMes(k({ estado: "terminado", data_fim: "2026-11-15" }), "2026-11")).toBe(0.5);
  });
  it("divide-se pelos serviços que o cliente aceitou; em papel fica por repartir", () => {
    expect([...partesDoContrato([{ servico: "limpeza", valor: 300 }, { servico: "manutencao", valor: 100 }, { servico: "limpeza", valor: "0" }])]).toEqual([["limpeza", 0.75], ["manutencao", 0.25]]);
    expect([...partesDoContrato(null)]).toEqual([["outro", 1]]);
  });
  it("sem periodicidade fica fora da receita e pede-se", () => {
    const x = d({ contratos: [k({ periodicidade_pagamento: "2 em 2 meses" })] }), m = contasDoMes(x, "2026-12");
    expect([m.total.receita, m.semPrazo.length]).toEqual([0, 1]);
    expect(decisoes({ d: x, m, alvo: 30, cliente: () => "Hotel", dinheiro: String, emRenovacao: null })[0]!.titulo).toBe("Falta a periodicidade no contrato de Hotel");
  });
  it("um contrato suspenso conta o que se cobrou, repartido pelos dias", () => {
    const x = d({ contratos: [k({ estado: "suspenso" })], faturas: [f({ contrato_id: "k", valor: 920, periodo_inicio: "2026-10-01", periodo_fim: "2026-12-31" })] });
    expect(["2026-09", "2026-10", "2026-11"].map((m) => contasDoMes(x, m).total.receita)).toEqual([0, 310, 300]);
  });
  it("num contrato em papel, a avença vai para os serviços que o cliente tem, pelas horas", () => {
    const m = contasDoMes(d({ contratos: [k({ linhas: null })], tarefas: [t({ duracao_min: 60 }), t({ id: "m", servico: "manutencao", duracao_min: 180 })] }), "2026-12");
    expect([m.repartidas, m.porServico.get("limpeza")!.receita, m.porServico.get("manutencao")!.receita]).toEqual([true, 250, 750]);
  });
  it("o que se cobra à parte vai para o serviço do pedido; o da avença não se conta duas vezes", () => {
    const m = contasDoMes(d({ contratos: [k()], faturas: [f({ servico: "manutencao" }), f({ contrato_id: "k", valor: 1000 }), f({ estado: "anulada" }), f({ created_at: "2026-11-30T10:00:00Z" })] }), "2026-12");
    expect(m.total).toMatchObject({ avencas: 1000, extras: 100, receita: 1100 });
    expect(m.porServico.get("manutencao")).toMatchObject({ receita: 100 });
  });
});

describe("o custo", () => {
  it("são as horas do check-in ao check-out; um check-out esquecido conta o previsto", () => {
    expect(minutosFeitos(t())).toBe(180);
    expect(minutosFeitos(t({ checkout_em: "2026-12-12T09:00:00Z" }))).toBe(120);
    expect(minutosFeitos(t({ checkin_em: null }))).toBe(120);
  });
  it("no mês a decorrer junta o que falta fazer; num mês fechado não", () => {
    const tarefas = [t(), t({ id: "u", estado: "atribuida", inicio_previsto: "2026-12-28T09:00:00Z", checkin_em: null, checkout_em: null }), t({ id: "v", estado: "atribuida", inicio_previsto: "2026-11-10T09:00:00Z" })];
    expect(contasDoMes(d({ contratos: [k()], tarefas }), "2026-12").total).toMatchObject({ custoFeito: 30, custoPorFazer: 20, custo: 50, margem: 950, percentagem: 95, feitas: 1, porFazer: 1 });
    expect(contasDoMes(d({ tarefas }), "2026-11").total).toMatchObject({ custo: 0, porFazer: 0 });
  });
  it("sem custo por hora diz que não sabe, em vez de dar 100 % de margem", () => {
    expect(contasDoMes(d({ contratos: [k()], tarefas: [t({ tecnico_pessoa_id: "x" })] }), "2026-12").total).toMatchObject({ semCusto: 1, percentagem: null });
  });
  it("com avença e sem um único serviço no mês, o custo é desconhecido e não zero", () => {
    const so = contasDoMes(d({ contratos: [k()] }), "2026-12"), dois = contasDoMes(d({ contratos: [k(), k({ id: "k2", cliente_id: "z" })], tarefas: [t()] }), "2026-12");
    expect(so.total).toMatchObject({ semTrabalho: true, percentagem: null }); expect([custoTexto(so.total, String), margemTexto(so.total, String)]).toEqual(["Por saber", "Por saber"]);
    expect(dois.total.semTrabalho).toBe(false); expect(dois.porCliente.get("z")).toMatchObject({ semTrabalho: true, percentagem: null });
  });
  it("o que ainda não tem técnico conta pela média de quem faz esse serviço", () => {
    expect(contasDoMes(d({ tarefas: [t(), t({ id: "u", estado: "por_atribuir", tecnico_pessoa_id: null, checkin_em: null, checkout_em: null })] }), "2026-12").total).toMatchObject({ custoPorFazer: 20, estimadas: 1, semCusto: 0 });
  });
  it("por empresa só entra o serviço dela", () => {
    const x = d({ contratos: [k()], tarefas: [t(), t({ id: "m", servico: "manutencao" })] });
    expect(contasDoMes(x, "2026-12", "manutencao").total).toMatchObject({ receita: 0, custo: 30 });
    expect(contasDoMes(x, "2026-12", "limpeza").porPessoa.get("p")).toMatchObject({ feitas: 1, aHoras: 1, comHora: 1, custo: 30 });
  });
  it("um técnico de fora custa o que se aceitou: à hora ou à visita", () => {
    const m = custosDeFora([{ pessoa_id: "x", fornecedor_id: "f", servico: "manutencao" }, { pessoa_id: "y", fornecedor_id: "g", servico: "manutencao" }, { pessoa_id: null, fornecedor_id: "g", servico: "limpeza" }],
      [{ fornecedor_id: "f", servico: "manutencao", preco: 20, unidade: "hora", estado: "aceite" }, { fornecedor_id: "f", servico: "manutencao", preco: 99, unidade: "hora", estado: "recusado" }, { fornecedor_id: "g", servico: "manutencao", preco: 60, unidade: "visita", estado: "aceite" }]);
    expect([...m]).toEqual([["x", { hora: 20, visita: null }], ["y", { hora: null, visita: 60 }]]);
    expect(contasDoMes(d({ custos: m, tarefas: [t({ tecnico_pessoa_id: "y" })] }), "2026-12").total.custo).toBe(60);
  });
});

describe("o dinheiro e as decisões", () => {
  it("o que está por receber e o que passou do prazo", () => {
    expect(dinheiroDoMes([f(), f({ vencimento: "2026-12-30" }), f({ estado: "paga", paga_em: "2026-12-02T10:00:00Z", created_at: "2026-11-20T10:00:00Z" }), f({ estado: "anulada" }), f({ pagamento_avisado_em: "2026-12-20T10:00:00Z" })], "2026-12", "2026-12-24")).toEqual({ faturado: 369, recebido: 123, porReceber: 369, emAtraso: 123, nAtraso: 1 });
  });
  const ver = (x: Partial<DadosGestao>, emRenovacao = new Set<string>()) => { const dd = d(x); return decisoes({ d: dd, m: contasDoMes(dd, "2026-12"), alvo: 30, cliente: () => "Hotel", dinheiro: (n) => `${Math.round(n)} €`, emRenovacao }).map((z) => z.titulo); };
  it("primeiro quem dá prejuízo; a renovação que já começou não aparece", () => {
    const contratos = [k({ valor_avenca: 20, data_fim: "2027-01-03" })];
    expect(ver({ contratos, tarefas: [t()] })).toEqual(["Hotel dá prejuízo", "O contrato de Hotel acaba daqui a 10 dias"]);
    expect(ver({ contratos }, new Set(["k"]))).toEqual(["Falta registar o trabalho"]);
  });
  it("sem permissão para ver custos, não diz que faltam", () => expect(ver({ veCustos: false, tarefas: [t({ tecnico_pessoa_id: "x" })] })).toEqual([]));
  it("avisa de quem não tem custo por hora", () => expect(ver({ tarefas: [t({ tecnico_pessoa_id: "x" })] })).toEqual(["Um técnico sem custo por hora"]));
});

it("os meses e o eixo", () => {
  expect(somarAoMes("2026-01", -2)).toBe("2025-11");
  expect(ultimoDia("2028-02")).toBe("2028-02-29");
  expect([0, 99, 101, 2100, 5000].map(topo)).toEqual([100, 100, 200, 2500, 5000]);
});
