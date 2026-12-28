import { describe, expect, it } from "vitest";
import { contasDoMes, type ContratoGestao, type DadosGestao, type FaturaGestao, type TarefaGestao } from "./contasGestao";
import { SEM_SIMULAR, ateAoBanco, cadaEuro, cincoNumeros, estadoGeral, fraseDaCasa, ligacoes, oPior, oQueAconteceu, perguntas, pontosDoDia, porIdade, semanasDasPessoas, simular } from "./pulsoGestao";

const k = (x: Partial<ContratoGestao> = {}): ContratoGestao => ({ id: "k", cliente_id: "a", titulo: "Avença", estado: "ativo", data_inicio: "2026-01-01", data_fim: null, tem_avenca: true, valor_avenca: 1000, periodicidade_pagamento: "mensal", linhas: [{ servico: "limpeza", valor: 1 }], ...x });
const f = (x: Partial<FaturaGestao> = {}): FaturaGestao => ({ cliente_id: "a", contrato_id: "k", pedido_id: null, valor: 1000, total: 1230, vencimento: "2026-12-10", estado: "preparada", paga_em: null, created_at: "2026-12-05T10:00:00Z", periodo_inicio: "2026-12-01", periodo_fim: "2026-12-31", ...x });
const t = (x: Partial<TarefaGestao> = {}): TarefaGestao => ({ id: "t", cliente_id: "a", servico: "limpeza", inicio_previsto: "2026-12-10T09:00:00Z", duracao_min: 600, estado: "concluida", tecnico_pessoa_id: "p", tecnico_nome: "Ana", checkin_em: "2026-12-10T09:05:00Z", checkout_em: "2026-12-10T19:05:00Z", ...x });
const d = (x: Partial<DadosGestao> = {}): DadosGestao => ({ contratos: [k()], faturas: [], tarefas: [], custos: new Map([["p", { hora: 10 }]]), estrelas: new Map(), hoje: "2026-12-24", ...x });
const eur = (n: number) => `${Math.round(n)} €`, agora = new Date("2026-12-24T12:00:00Z");
const numeros = (x: DadosGestao, o: { alvo?: number | null; semDividas?: boolean; emRenovacao?: Set<string> | null; mes?: string } = {}) => cincoNumeros({ d: x, meses: ["2026-11", "2026-12"].map((m) => contasDoMes(x, m)), mes: o.mes ?? "2026-12", alvo: o.alvo === undefined ? 30 : o.alvo, emRenovacao: o.emRenovacao === undefined ? new Set() : o.emRenovacao, semDividas: !!o.semDividas, dinheiro: eur });
const estados = (l: ReturnType<typeof numeros>) => Object.fromEntries(l.map((n) => [n.id, n.estado]));

describe("os cinco números", () => {
  it("com tudo bem, tudo é bom e não há pior", () => {
    const l = numeros(d({ tarefas: [t()], faturas: [f({ estado: "paga" })] }));
    expect(estados(l)).toEqual({ receita: "ok", margem: "ok", receber: "ok", horas: "ok", contratos: "ok" });
    expect([estadoGeral(l), oPior(l), fraseDaCasa(l)]).toEqual(["ok", null, "A casa está em ordem"]);
    expect(l[1]).toMatchObject({ valor: 90, serie: [null, 90] });
  });
  it("com contratos mas sem trabalho nem cobranças, diz o que falta saber em vez de dar tudo por bom", () => {
    const l = numeros(d());
    expect(estados(l)).toMatchObject({ receita: "ok", margem: "neutro", cobrar: "aviso", horas: "neutro" });
    expect(l[1]!.nota).toBe("Ainda sem trabalho registado");
    expect(l[2]).toMatchObject({ nome: "Por cobrar este mês", valor: 1000, para: "/bmg/cobrancas" });
    const fechado = numeros(d(), { mes: "2026-11" });
    expect([fechado[2]!.nota, fraseDaCasa(fechado)]).toEqual(["Ainda sem cobranças", expect.stringMatching(/^Nada em alerta, mas há \d números por saber$/)]);
  });
  it("com uma cobrança que seja, volta a dizer o que falta receber", () => expect(numeros(d({ faturas: [f({ vencimento: "2026-12-30" })] }))[2]).toMatchObject({ id: "receber", valor: 1230 }));
  describe("com o orçamento", () => {
    const orcamento = (margem = 300, porSaber = 47) => ({ sabidos: { n: 46, avenca: 1000, custo: 1000 - margem, margem, pct: margem / 10, estimados: 0 }, porSaber: { n: porSaber, avenca: 0 } }) as never;
    const com = (o: unknown, mes = "2026-12", x = d()) => cincoNumeros({ d: x, meses: ["2026-11", "2026-12"].map((m) => contasDoMes(x, m)), mes, alvo: 30, emRenovacao: new Set(), semDividas: false, dinheiro: eur, orcamento: o as never })[1]!;
    it("a margem prevista é a do plano e diz de quantos clientes", () => {
      expect(com(orcamento())).toMatchObject({ valor: 30, estado: "ok", ir: "orcamento", nota: "Pelo orçamento, em 46 de 93 clientes. Sobram 300 € por mês" });
      expect(com(orcamento(300, 0)).nota).toContain("nos 46 clientes");
      expect(com(orcamento(-50))).toMatchObject({ estado: "alerta", nota: expect.stringContaining("Faltam 50 € por mês") });
    });
    it("não se mete num mês fechado, nem se inventa enquanto se lê ou se não há contas feitas", () => {
      expect(com(orcamento(), "2026-11")).toMatchObject({ valor: null, estado: "neutro" });
      expect(com("aLer")).toMatchObject({ valor: null, nota: "A ler o orçamento" });
      expect(com({ sabidos: { n: 0, avenca: 0, custo: 0, margem: 0, pct: null, estimados: 0 }, porSaber: { n: 3, avenca: 1 } })).toMatchObject({ valor: null, nota: "Ainda sem trabalho registado" });
    });
  });
  describe("antes do primeiro check-in, os serviços sem técnico", () => {
    const q = (dia: string, estado = "por_atribuir") => ({ cliente_id: "a", servico: "limpeza" as const, inicio_previsto: `${dia}T09:00:00Z`, estado });
    it("conta-os e diz quando é o primeiro", () => {
      expect(numeros(d({ marcadas: [q("2027-01-05"), q("2027-01-04"), q("2027-01-04", "atribuida")] }))[3]).toMatchObject({ id: "semTecnico", valor: 2, estado: "aviso", para: "/bmg/tarefas", frase: "2 serviços marcados não têm técnico", nota: "De 3 nos próximos 28 dias. O primeiro é a 4 de janeiro" });
      expect(numeros(d({ marcadas: [q("2026-12-25")] }))[3]).toMatchObject({ estado: "alerta" });
      expect(numeros(d({ marcadas: [q("2027-01-04", "atribuida")] }))[3]).toMatchObject({ valor: 0, estado: "ok" });
    });
    it("com um check-in, mostra as chegadas a horas; num mês fechado também não aparece", () => {
      expect(numeros(d({ tarefas: [t()], marcadas: [q("2027-01-04")] }))[3]).toMatchObject({ id: "horas", valor: 100 });
      expect(numeros(d({ marcadas: [q("2027-01-04")] }), { mes: "2026-11" })[3]).toMatchObject({ id: "horas", valor: null });
    });
  });
  it("o título é o do pior", () => {
    const l = numeros(d({ faturas: [f()], contratos: [k({ data_fim: "2027-02-10" })] }));
    expect(estados(l)).toMatchObject({ receber: "alerta", contratos: "aviso" });
    expect(oPior(l)!.frase).toBe("1230 € já passaram do prazo");
  });
  it("a receita compara-se com o mês anterior; a margem com o objetivo", () => {
    const contratos = [k(), k({ id: "z", valor_avenca: 80, data_fim: "2026-11-30", estado: "terminado" })];
    expect(numeros(d({ contratos }))[0]).toMatchObject({ estado: "aviso", frase: "A receita desceu 7 % num mês" });
    expect(estados(numeros(d({ contratos: [k({ valor_avenca: 140 })], tarefas: [t()] })))).toMatchObject({ margem: "aviso" });
    expect(estados(numeros(d({ contratos: [k({ valor_avenca: 50 })], tarefas: [t()] })))).toMatchObject({ margem: "alerta" });
  });
  it("o que não se sabe fica por saber, nunca bom", () => {
    const l = numeros(d({ tarefas: [t({ tecnico_pessoa_id: "x", checkin_em: null, checkout_em: null })] }), { emRenovacao: null });
    expect(estados(l)).toMatchObject({ margem: "neutro", horas: "neutro", contratos: "neutro" });
    expect(estadoGeral([])).toBe("neutro");
  });
  it("numa só empresa mostra os serviços em vez das dívidas", () => expect(numeros(d({ tarefas: [t()] }), { semDividas: true })[2]).toMatchObject({ id: "servicos", valor: 1 }));
});

it("os pontos do dia dizem o que se fez, o que falta começar e o que entra", () => {
  const tarefas = [t({ inicio_previsto: "2026-12-24T09:00:00Z" }), t({ id: "u", estado: "atribuida", inicio_previsto: "2026-12-24T10:00:00Z", checkin_em: null, checkout_em: null }), t({ id: "v", estado: "em_curso", inicio_previsto: "2026-12-24T11:00:00Z", checkin_em: "2026-12-24T11:00:00Z", checkout_em: null })];
  const l = pontosDoDia({ d: d({ tarefas }), agora, dinheiro: eur, negocios: [{ fase: "proposta", valor_mensal: 500, servicos: ["limpeza"] }, { fase: "lead", valor_mensal: 900, servicos: [] }] });
  expect(l.map((p) => `${p.destaque} ${p.texto}`)).toEqual(["1 de 3 serviços de hoje feitos, 1 a decorrer", "1 serviço devia ter começado e não tem check-in", "500 € por mês podem entrar com 1 negócio por fechar"]);
});

it("do contrato ao banco, tudo do mesmo mês e sem IVA", () => {
  const x = d({ contratos: [k({ valor_avenca: 1500 })], faturas: [f({ estado: "paga", paga_em: "2026-12-12T10:00:00Z", valor: 600 }), f({ valor: 400 }), f({ estado: "anulada" })] });
  expect(ateAoBanco(x, contasDoMes(x, "2026-12")).map((p) => [p.valor, p.parado])).toEqual([[1500, 0], [1000, 500], [600, 400]]);
});
it("a idade do que falta receber", () => {
  const l = porIdade([f({ vencimento: "2026-12-24" }), f(), f({ vencimento: "2026-11-01" }), f({ vencimento: "2026-08-01" }), f({ pagamento_avisado_em: "2026-12-20T10:00:00Z" }), f({ estado: "paga" })], "2026-12-24");
  expect(l.map((x) => x.n)).toEqual([1, 1, 1, 1, 1]);
});
describe("para onde vai cada euro", () => {
  it("os dois lados somam o mesmo, com lucro e com prejuízo", () => {
    for (const valor of [1000, 40]) {
      const x = cadaEuro(contasDoMes(d({ contratos: [k({ valor_avenca: valor })], tarefas: [t()] }), "2026-12"))!, soma = (l: { parte: number }[]) => l.reduce((s, y) => s + y.parte, 0);
      expect([soma(x.entra), soma(x.sai)]).toEqual([1, 1]);
      expect(x.perde).toBe(valor === 40 ? 60 : 0);
    }
  });
  it("faltando um custo não se desenha", () => expect(cadaEuro(contasDoMes(d({ tarefas: [t({ tecnico_pessoa_id: "x" })] }), "2026-12"))).toBeNull());
});

it("a história do mês vai do mais recente para o mais antigo e não conta o futuro", () => {
  const x = d({ contratos: [k({ data_inicio: "2026-12-02" }), k({ id: "z", data_inicio: "2026-12-30" })], faturas: [f({ estado: "paga", paga_em: "2026-12-12T10:00:00Z" })], tarefas: [t(), t({ id: "u" })], estrelas: new Map([["t", 5]]) });
  expect(oQueAconteceu(x, "2026-12").map((g) => [g.dia, g.factos.map((y) => `${y.tipo}${y.n}`)])).toEqual([["2026-12-12", ["pago1"]], ["2026-12-10", ["servicos2", "estrelas1"]], ["2026-12-05", ["cobrado1"]], ["2026-12-02", ["comeca1"]]]);
});
it("as horas por semana separam o feito do marcado", () => {
  const r = semanasDasPessoas(d({ tarefas: [t(), t({ id: "u", estado: "atribuida", inicio_previsto: "2026-12-30T09:00:00Z", duracao_min: 60, checkin_em: null, checkout_em: null })] }), "2026-12");
  expect(r.semanas).toHaveLength(5);
  expect(r.pessoas[0]!.semanas.map((s) => [s.feito, s.marcado])).toEqual([[0, 0], [600, 0], [0, 0], [0, 0], [0, 60]]);
});
it("as ligações dizem onde encrava", () => {
  const x = d({ faturas: [f()], tarefas: [t({ estado: "atribuida", checkin_em: null, checkout_em: null })] }), n = { valor_mensal: 100, servicos: [], proximo_contacto: null };
  const l = ligacoes({ d: x, m: contasDoMes(x, "2026-12"), agora, negocios: [{ ...n, fase: "proposta", updated_at: "2026-12-01T10:00:00Z" }, { ...n, fase: "proposta", updated_at: "2026-12-23T10:00:00Z" }] });
  expect(Object.fromEntries(l.map((e) => [e.id, [e.n, e.parados]]))).toEqual({ pedidos: [0, 0], orcamentos: [0, 0], propostas: [2, 1], assinar: [0, 0], contratos: [1, 0], servicos: [1, 1], receber: [1, 1], banco: [0, 0] });
});
describe("simular", () => {
  it("muda a receita e o custo, não o que se deve", () => {
    const x = d({ faturas: [f()], tarefas: [t()] }), s = simular(x, { preco: 10, custo: 20, tempo: 50 }), m = contasDoMes(s, "2026-12").total;
    expect([m.receita, m.custo]).toEqual([1100, 180]);
    expect(s.faturas[0]!.total).toBe(1230);
    expect(x.contratos[0]!.valor_avenca).toBe(1000);
  });
  it("o que já se cobrou não muda com o preço que se experimenta", () => { const x = d({ faturas: [f()] }); expect(simular(x, { preco: 20, custo: 0, tempo: 0 }).faturas).toBe(x.faturas); });
  it("sem se saberem os negócios ou as cobranças, essas paragens não aparecem", () => {
    const x = d(), ids = (y: object) => ligacoes({ d: x, m: contasDoMes(x, "2026-12"), agora, negocios: [], ...y }).map((e) => e.id);
    expect(ids({})).toEqual(["pedidos", "orcamentos", "propostas", "assinar", "contratos", "servicos", "receber", "banco"]); expect(ids({ negocios: null })[0]).toBe("contratos"); expect(ids({ semCobrancas: true })).not.toContain("receber");
  });
  it("sem nada mexido devolve os mesmos dados", () => { const x = d(); expect(simular(x, SEM_SIMULAR)).toBe(x); });
});
it("as perguntas já trazem a resposta", () => {
  const x = d({ contratos: [k({ valor_avenca: 40 })], tarefas: [t()] }), l = perguntas({ m: contasDoMes(x, "2026-12"), numeros: numeros(x), cliente: () => "Hotel", dinheiro: eur, alvo: 30, horas: (n) => `${n / 60} h` });
  expect(Object.fromEntries(l.map((p) => [p.id, p.resposta]))).toMatchObject({ maior: "Hotel, com 40 € por mês: 100 % da receita.", prejuizo: "Hotel.", horas: "Ana, com 10 h." });
});
