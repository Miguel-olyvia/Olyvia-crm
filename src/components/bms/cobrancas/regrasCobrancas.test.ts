import { describe, expect, it } from "vitest";
import { cobraSe, estadoDaCobranca, gruposPorTratar, mesesDaPeriodicidade, numerosDasCobrancas, periodoDaCobranca, porLembrar, porLigar, procurar, proximoPeriodo, situacaoDaCobranca, somarMeses, textoDaFalha, textoDoPagamento, validarCobranca, type Cobranca, type ContratoCobrado } from "./regrasCobrancas";

const HOJE = "2026-12-23";
const c = (id: string, x: Partial<Cobranca> = {}): Cobranca => ({ id, cliente_id: "a", contrato_id: "k", pedido_id: null, descricao: "Limpeza da sede", periodo_inicio: "2027-01-01", periodo_fim: "2027-01-31", valor: 100, iva_taxa: 23, total: 123, vencimento: "2027-01-08", estado: "preparada", pagamento_avisado_em: null, paga_em: null, documento: null, lembrada_em: null, lembretes: 0, anulada_em: null, motivo_anulacao: null, ...x });
const k = (id: string, x: Partial<ContratoCobrado> = {}): ContratoCobrado => ({ id, cliente_id: "a", titulo: id, estado: "ativo", data_inicio: "2026-01-15", data_fim: null, tem_avenca: true, valor_avenca: 300, periodicidade_pagamento: "Trimestral", proposta_id: "p", cobranca_desde: null, iva_taxa: null, ...x });

describe("a situação de uma cobrança", () => {
  it("quem diz que pagou já não está em atraso", () => {
    expect(situacaoDaCobranca(c("1", { vencimento: "2026-12-01" }), HOJE)).toBe("atraso");
    expect(situacaoDaCobranca(c("1", { vencimento: "2026-12-01", pagamento_avisado_em: "2026-12-20T10:00:00Z" }), HOJE)).toBe("avisada");
    expect(situacaoDaCobranca(c("1", { vencimento: HOJE }), HOJE)).toBe("a_receber");
    expect(situacaoDaCobranca(c("1", { estado: "anulada", vencimento: "2026-12-01" }), HOJE)).toBe("anulada");
  });
  it("diz o prazo em palavras", () => {
    expect(estadoDaCobranca(c("1", { vencimento: HOJE }), HOJE).texto).toBe("Até hoje");
    expect(estadoDaCobranca(c("1", { vencimento: "2026-12-24" }), HOJE).texto).toBe("Até amanhã");
    expect(estadoDaCobranca(c("1", { vencimento: "2026-12-22" }), HOJE).texto).toBe("Era até ontem");
    expect(estadoDaCobranca(c("1", { vencimento: "2026-12-13" }), HOJE)).toEqual({ texto: "Em atraso há 10 dias", tom: "alerta" });
  });
  it("só se volta a lembrar três dias depois", () => {
    const x = { vencimento: "2026-12-10" };
    expect(porLembrar(c("1", x), HOJE)).toBe(true);
    expect(porLembrar(c("1", { ...x, lembrada_em: "2026-12-21T10:00:00Z" }), HOJE)).toBe(false);
    expect(porLembrar(c("1", { ...x, lembrada_em: "2026-12-20T10:00:00Z" }), HOJE)).toBe(true);
    expect(porLembrar(c("1", { ...x, pagamento_avisado_em: "2026-12-20T10:00:00Z" }), HOJE)).toBe(false);
    expect(porLembrar(c("1"), HOJE)).toBe(false);
  });
});

describe("o período", () => {
  it("meses inteiros dizem-se pelo nome", () => {
    expect(periodoDaCobranca(c("1"))).toBe("Janeiro de 2027");
    expect(periodoDaCobranca(c("1", { periodo_fim: "2027-03-31" }))).toBe("Janeiro a março de 2027");
    expect(periodoDaCobranca(c("1", { periodo_inicio: "2026-12-01", periodo_fim: "2027-02-28" }))).toBe("Dezembro de 2026 a fevereiro de 2027");
  });
  it("o resto diz-se com os dias", () => {
    expect(periodoDaCobranca(c("1", { periodo_inicio: "2027-01-15", periodo_fim: "2027-02-14" }))).toBe("15 jan a 14 fev");
    expect(periodoDaCobranca(c("1", { periodo_inicio: "2027-01-15", periodo_fim: "2027-01-15" }))).toBe("15 jan");
  });
  it("soma meses como a base, sem saltar fevereiro", () => {
    expect(somarMeses("2027-01-31", 1)).toBe("2027-02-28");
    expect(somarMeses("2026-12-23", 3)).toBe("2027-03-23");
  });
  it("começa a cobrar no próximo período do contrato", () => {
    expect(proximoPeriodo("2026-01-15", 1, HOJE)).toBe("2027-01-15");
    expect(proximoPeriodo("2026-12-23", 3, HOJE)).toBe("2026-12-23");
    expect(proximoPeriodo("2025-08-31", 6, HOJE)).toBe("2027-02-28");
  });
});

describe("os números e os grupos", () => {
  const l = [c("atraso", { vencimento: "2026-12-01" }), c("avisou", { pagamento_avisado_em: "2026-12-22T10:00:00Z" }), c("prazo"), c("paga", { estado: "paga", paga_em: "2026-12-02T10:00:00Z" }), c("antiga", { estado: "paga", paga_em: "2026-11-02T10:00:00Z" }), c("anulada", { estado: "anulada" })];
  it("soma o que falta, o que falhou e o que entrou este mês", () => {
    expect(numerosDasCobrancas(l, [k("1"), k("2", { estado: "suspenso" }), k("3", { proposta_id: null })], HOJE)).toEqual({ porReceber: 369, emAtraso: 123, nAtraso: 1, recebidoMes: 123, porMes: 100 });
  });
  it("soma números que a base manda como texto", () => expect(numerosDasCobrancas([c("1", { total: "0.10" }), c("2", { total: "0.20" })], [], HOJE).porReceber).toBe(0.3));
  it("primeiro quem diz que pagou, e os grupos vazios não aparecem", () => {
    expect(gruposPorTratar(l, HOJE).map((g) => [g.id, g.itens.map((x) => x.id)])).toEqual([["avisada", ["avisou"]], ["atraso", ["atraso"]], ["a_receber", ["prazo"]]]);
    expect(gruposPorTratar([l[3]!], HOJE)).toEqual([]);
  });
  it("procura sem acentos, pelo cliente ou pelo número da fatura", () => {
    const x = [c("1", { documento: "FT 2026/12" }), c("2", { cliente_id: "b" })], nome = (id: string) => (id === "a" ? "Clínica do Parque" : "Hotel");
    expect(procurar(x, "clinica", nome).map((y) => y.id)).toEqual(["1"]);
    expect(procurar(x, "2026/12", nome).map((y) => y.id)).toEqual(["1"]);
    expect(procurar(x, "limpeza hotel", nome).map((y) => y.id)).toEqual(["2"]);
    expect(procurar(x, "  ", nome)).toHaveLength(2);
  });
});

describe("os contratos que se cobram sozinhos", () => {
  it("os da app sim, os de papel só depois de ligados", () => {
    expect(cobraSe(k("1"))).toBe(true);
    const papel = k("2", { proposta_id: null });
    expect([cobraSe(papel), porLigar(papel, HOJE)]).toEqual([false, true]);
    expect(porLigar({ ...papel, cobranca_desde: "2027-01-15" }, HOJE)).toBe(false);
  });
  it("não pede para ligar um que já acabou, sem valor ou parado", () => {
    for (const x of [{ data_fim: "2026-12-01" }, { valor_avenca: null }, { estado: "suspenso" as const }, { tem_avenca: false }]) expect(porLigar(k("2", { proposta_id: null, ...x }), HOJE)).toBe(false);
  });
  it("uma periodicidade escrita à mão não se adivinha", () => {
    expect(mesesDaPeriodicidade(" mensal ")).toBe(1);
    expect(mesesDaPeriodicidade("De 2 em 2 meses")).toBeNull();
    expect(porLigar(k("1", { periodicidade_pagamento: "De 2 em 2 meses" }), HOJE)).toBe(true);
  });
});

it("uma cobrança que falhou diz o que não aconteceu", () => {
  expect(textoDaFalha({ tipo: "contrato", alvo: "k", nome: "Limpeza", erro: "x" })).toMatch("não foi criado");
});

describe("a mensagem e o formulário", () => {
  it("fala pelo primeiro nome e diz como pagar", () => {
    const t = textoDoPagamento("Pessoa Exemplo", c("1", { vencimento: "2026-12-10" }), HOJE, "Por transferência.");
    expect(t).toContain("Olá Pessoa. Ainda não vimos chegar"); expect(t).toContain("Como pagar:\nPor transferência."); expect(t).toContain("10 dez");
    expect(textoDoPagamento(null, c("1"), HOJE, null)).not.toContain("Como pagar");
  });
  it("não deixa criar uma cobrança sem o essencial", () => {
    const f = { cliente_id: "a", descricao: "Extra", valor: "10", iva_taxa: "23", vencimento: "2026-12-30" };
    expect(validarCobranca(f, 10, HOJE)).toBeNull();
    expect(validarCobranca({ ...f, cliente_id: "" }, 10, HOJE)).toMatch("cliente");
    expect(validarCobranca(f, 0, HOJE)).toMatch("valor");
    expect(validarCobranca({ ...f, vencimento: "2026-12-01" }, 10, HOJE)).toMatch("hoje");
  });
});
