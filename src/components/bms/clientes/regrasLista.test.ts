import { describe, expect, it } from "vitest";
import { ordenarClientes, passaNoFiltro, problemasPorCliente, quando, quandoSeFaz, resumirClientes, ritmo, type ContratoLista, type DadosLista, type RotinaLista, type TarefaLista } from "./regrasLista";
const HOJE = "2026-12-24", AGORA = new Date("2026-12-24T12:00:00Z");
const k = (x: Partial<ContratoLista> = {}): ContratoLista => ({ id: "k", cliente_id: "a", titulo: "Avença", estado: "ativo", data_inicio: "2026-01-01", data_fim: null, tem_avenca: true, valor_avenca: 300, periodicidade_pagamento: "trimestral", ...x });
const r = (x: Partial<RotinaLista> = {}): RotinaLista => ({ id: "r", contrato_id: "k", edificio_id: "e", servico: "limpeza", nome: "Átrio", frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5], hora_inicio: "09:00:00", ...x });
const t = (x: Partial<TarefaLista> = {}): TarefaLista => ({ id: "t", cliente_id: "a", edificio_id: "e", servico: "limpeza", titulo: "Limpeza", inicio_previsto: "2026-12-24T15:00:00Z", duracao_min: 60, estado: "atribuida", tecnico_nome: "Ana", checkin_em: null, checkout_em: null, ...x });
const resumir = (d: Partial<DadosLista>, x: Partial<Parameters<typeof resumirClientes>[0]> = {}) => resumirClientes({ d: { contratos: [], rotinas: [], tarefas: [], pedidos: [], faturas: [], ...d }, negocios: [], problemas: new Map(), agora: AGORA, hoje: HOJE, dinheiro: (n) => `${n} €`, ...x });
const avisos = (d: Partial<DadosLista>, x = {}) => resumir(d, x).get("a")!.avisos.map((a) => a.texto);

describe("contrato", () => {
  it("soma as avenças em vigor por mês e guarda a que acaba primeiro", () => {
    const x = resumir({ contratos: [k({ data_fim: "2027-12-01" }), k({ id: "k2", valor_avenca: 50, periodicidade_pagamento: "mensal", data_fim: "2027-06-01" })] }).get("a")!;
    expect(x.porMes).toBe(150); expect(x.acaba).toBe("2027-06-01"); expect(x.contratos).toHaveLength(2);
  });
  it("suspenso e terminado não contam como em vigor", () => {
    const de = (x: Partial<ContratoLista>) => { const c = resumir({ contratos: [k(x)] }).get("a")!; return [c.contratos.length, c.porMes, c.outro]; };
    expect(de({ estado: "suspenso" })).toEqual([0, null, "suspenso"]);
    expect(de({ estado: "terminado" })).toEqual([0, null, "terminado"]);
    expect(de({ data_fim: "2026-12-23" })).toEqual([0, null, "terminado"]);
    expect(de({ data_fim: HOJE })[0]).toBe(1);
    expect(de({ estado: "rascunho" })).toEqual([0, null, null]);
  });
  it("o que só começa mais à frente fica à parte, com o valor, o dia e as rotinas", () => {
    const m = resumir({ contratos: [k({ data_inicio: "2027-01-04", periodicidade_pagamento: "mensal" }), k({ id: "k2", data_inicio: "2027-02-01", valor_avenca: 50, periodicidade_pagamento: "mensal" }), k({ id: "k3", estado: "suspenso" })], rotinas: [r()] }), x = m.get("a")!;
    expect(x).toMatchObject({ contratos: [], porMes: null, porMesFuturo: 350, comeca: "2027-01-04", servicos: ["limpeza"] }); expect(x.rotinas).toHaveLength(1); expect(x.futuros).toHaveLength(2);
    expect([passaNoFiltro(x, "comecar"), passaNoFiltro(x, "servico"), passaNoFiltro(x, "semContrato"), passaNoFiltro(x, "semRotinas")]).toEqual([true, false, false, false]);
  });
  it("um contrato por começar sem rotinas já avisa", () => expect(avisos({ contratos: [k({ data_inicio: "2027-01-04" })] })).toEqual(["Contrato sem rotinas"]));
  it("um valor que não se sabe por mês fica por dizer", () => expect(resumir({ contratos: [k({ periodicidade_pagamento: "quando calha" })] }).get("a")!.porMes).toBeNull());
});
describe("o que decorre", () => {
  it("separa quem lá está, o que vem a seguir e o último feito", () => {
    const x = resumir({ tarefas: [t({ id: "depois", inicio_previsto: "2026-12-26T09:00:00Z" }), t({ id: "la", estado: "em_curso", checkin_em: "2026-12-24T11:30:00Z" }), t({ id: "logo" }), t({ id: "f1", estado: "concluida", inicio_previsto: "2026-12-20T09:00:00Z" }), t({ id: "f2", estado: "concluida", inicio_previsto: "2026-12-22T09:00:00Z" }), t({ id: "x", estado: "cancelada" })] }).get("a")!;
    expect(x.agora.map((y) => y.id)).toEqual(["la"]); expect(x.seguintes.map((y) => y.id)).toEqual(["logo", "depois"]); expect(x.ultimo?.id).toBe("f2"); expect(x.avisos).toEqual([]);
  });
  it("quem entrou ontem e não saiu continua lá, não conta como por fazer", () => expect(resumir({ tarefas: [t({ estado: "em_curso", inicio_previsto: "2026-12-23T22:00:00Z", checkin_em: "2026-12-23T22:01:00Z" })] }).get("a")).toMatchObject({ avisos: [], agora: [{ id: "t" }] }));
  it("as rotinas vão para o cliente do contrato; sem contrato conhecido não contam", () => {
    const m = resumir({ contratos: [k()], rotinas: [r(), r({ id: "r2", servico: "manutencao" }), r({ id: "r3", contrato_id: "outro" })] });
    expect(m.get("a")!.rotinas).toHaveLength(2); expect(m.get("a")!.servicos).toEqual(["limpeza", "manutencao"]); expect(m.size).toBe(1);
  });
  it("a venda mais adiantada é a que conta", () => expect(resumir({}, { negocios: [{ cliente_id: "a", fase: "lead" }, { cliente_id: "a", fase: "proposta" }, { cliente_id: "a", fase: "perdido" }, { cliente_id: null, fase: "contrato" }] }).get("a")!.venda).toBe("proposta"));
});
describe("avisos", () => {
  it("o que ficou por fazer, a dívida, os pedidos e os problemas", () => {
    expect(avisos({ tarefas: [t({ inicio_previsto: "2026-12-22T09:00:00Z" })], faturas: [{ cliente_id: "a", total: 100, vencimento: "2026-12-01", pagamento_avisado_em: null }, { cliente_id: "a", total: 20, vencimento: "2026-12-02", pagamento_avisado_em: null }], pedidos: [{ id: "p", cliente_id: "a", titulo: "x", estado: "recebido", tipo: "avaria" }, { id: "q", cliente_id: "a", titulo: "y", estado: "recusado", tipo: "avaria" }] }, { problemas: new Map([["a", 2]]) }))
      .toEqual(["1 serviço ficou por fazer", "120 € em atraso", "1 pedido em aberto", "2 equipamentos com problema"]);
  });
  it("a hora passou e ninguém fez check-in", () => { expect(avisos({ tarefas: [t({ inicio_previsto: "2026-12-24T10:00:00Z" })] })).toEqual(["1 serviço de hoje sem check-in"]); expect(avisos({ tarefas: [t({ inicio_previsto: "2026-12-24T11:50:00Z" })] })).toEqual([]); });
  it("não há dívida até ao dia do prazo, nem quando o cliente avisou que pagou", () => expect(resumir({ faturas: [{ cliente_id: "a", total: 1, vencimento: HOJE, pagamento_avisado_em: null }, { cliente_id: "a", total: 1, vencimento: "2026-12-01", pagamento_avisado_em: "2026-12-20" }] }).size).toBe(0));
  it("sem técnico só preocupa nos próximos 7 dias", () => { expect(avisos({ tarefas: [t({ estado: "por_atribuir", inicio_previsto: "2026-12-31T09:00:00Z" })] })).toEqual(["1 serviço sem técnico"]); expect(avisos({ tarefas: [t({ estado: "por_atribuir", inicio_previsto: "2027-01-01T09:00:00Z" })] })).toEqual([]); });
  it("contrato sem rotinas e a acabar", () => { expect(avisos({ contratos: [k({ data_fim: "2027-01-23" })] })).toEqual(["Contrato acaba em 30 dias", "Contrato sem rotinas"]); expect(avisos({ contratos: [k({ data_fim: HOJE })], rotinas: [r()] })).toEqual(["Contrato acaba hoje"]); });
  it("sem a parte das cobranças continua a funcionar", () => expect(avisos({ contratos: [k()], rotinas: [r()], faturas: null })).toEqual([]));
});
describe("textos", () => {
  it("quando se faz", () => {
    expect(quandoSeFaz(r())).toBe("Dias úteis"); expect(quandoSeFaz(r({ dias_semana: [] }))).toBe("Dias úteis"); expect(quandoSeFaz(r({ dias_semana: [1, 2, 3, 4, 5, 6, 7] }))).toBe("Todos os dias"); expect(quandoSeFaz(r({ dias_semana: [4, 1, 3] }))).toBe("Seg, qua e qui");
    expect(quandoSeFaz(r({ frequencia: "semanal", dias_semana: [2] }))).toBe("Ter"); expect(quandoSeFaz(r({ frequencia: "semanal" }))).toBe("Dias úteis"); expect(quandoSeFaz(r({ frequencia: "semanal", dias_semana: [1, 2, 3, 4, 5, 6, 7] }))).toBe("Todos os dias"); expect(quandoSeFaz(r({ frequencia: "semanal", dias_semana: null }))).toBe("Todas as semanas"); expect(quandoSeFaz(r({ frequencia: "anual" }))).toBe("Uma vez por ano");
  });
  it("o ritmo junta as iguais e corta às duas", () => { expect(ritmo([r({ frequencia: "mensal" }), r(), r()])).toBe("Dias úteis e todos os meses"); expect(ritmo([r({ frequencia: "mensal" }), r({ frequencia: "anual" }), r()])).toBe("Dias úteis, todos os meses e mais"); });
  it("a hora é a de Lisboa, e longe diz o dia", () => {
    expect(quando("2026-12-24T18:00:00Z", HOJE)).toBe("Hoje às 18:00"); expect(quando("2026-12-25T09:00:00Z", HOJE)).toBe("Amanhã às 09:00"); expect(quando("2026-12-31T09:00:00Z", HOJE)).toBe("Qui 31 às 09:00"); expect(quando("2027-01-04T09:00:00Z", HOJE)).toBe("Seg 4/1 às 09:00"); expect(quando("2026-07-01T23:30:00Z", "2026-07-01")).toBe("Amanhã às 00:30");
  });
});
describe("filtros e ordem", () => {
  const m = resumir({ contratos: [k(), k({ id: "kb", cliente_id: "b", valor_avenca: 9000 })], rotinas: [r()], tarefas: [t({ cliente_id: "b", inicio_previsto: "2026-12-27T09:00:00Z" }), t()] }, { negocios: [{ cliente_id: "c", fase: "lead" }] });
  const l = ["d", "c", "b", "a"].map((id) => ({ id, nome: id.toUpperCase() })), ids = (o: Parameters<typeof ordenarClientes>[2]) => ordenarClientes(l, m, o).map((x) => x.id).join("");
  it("filtra", () => {
    const f = (x: Parameters<typeof passaNoFiltro>[1]) => l.filter((c) => passaNoFiltro(m.get(c.id), x)).map((c) => c.id).join("");
    expect([f("todos"), f("servico"), f("semRotinas"), f("venda"), f("semContrato"), f("tratar"), f("agora")]).toEqual(["dcba", "ba", "b", "c", "dc", "b", ""]);
  });
  it("ordena", () => { expect(ids("nome")).toBe("abcd"); expect(ids("urgentes")).toBe("bacd"); expect(ids("valor")).toBe("bacd"); expect(ids("proximo")).toBe("abcd"); });
  it("soma os problemas dos edifícios de cada cliente", () => expect(problemasPorCliente([{ id: "e", cliente_id: "a" }, { id: "f", cliente_id: "a" }, { id: "g", cliente_id: "b" }], new Map([["e", { comProblema: 1 }], ["f", { comProblema: 2 }]]))).toEqual(new Map([["a", 3]])));
});
