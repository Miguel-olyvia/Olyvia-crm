import { describe, expect, it } from "vitest";
import type { Negocio } from "@/lib/bms/tipos";
import type { Cobranca } from "../cobrancas/regrasCobrancas";
import type { Pedido, Tarefa } from "@/lib/bms/tiposOperacao";
import { encurtar, filaDeHoje, mediaPorTecnico, numerosDoDia, saudacao, type AvaliacaoLida, type ItemHoje } from "./regrasHoje";

const AGORA = new Date("2026-12-23T10:00:00Z");
type D = Parameters<typeof filaDeHoje>[0];
const fila = (x: Partial<D> = {}) => filaDeHoje({ agora: AGORA, vendas: [], entradas: [], pedidos: [], equipamentos: [], tarefas: [], contratos: [], comRotinas: new Set(), cliente: (id) => (id ? `Cliente ${id}` : undefined), edificio: (id) => (id ? `Edifício ${id}` : undefined), ...x });
const t = (id: string, x: Partial<Tarefa> = {}) => ({ id, titulo: id, estado: "atribuida", inicio_previsto: "2026-12-23T15:00:00Z", fim_previsto: "2026-12-23T16:00:00Z", duracao_min: 60, edificio_id: "e", tecnico_nome: null, ...x }) as Tarefa;
const p = (id: string, x: Partial<Pedido> = {}) => ({ id, titulo: id, tipo: "pedido", estado: "recebido", cliente_id: "c", edificio_id: "e", created_at: "2026-12-23T08:00:00Z", ...x }) as Pedido;
const n = (id: string, x: Partial<Negocio> = {}) => ({ id, titulo: id, fase: "proposta", cliente_id: null, contacto_nome: null, ...x }) as Negocio;
const urgente = { texto: "Passou do prazo", tom: "aviso", urgente: true } as const;

describe("o dinheiro e as renovações na fila", () => {
  const f = (id: string, x: Partial<Cobranca> = {}) => ({ id, cliente_id: "a", descricao: "Avença", total: 123, vencimento: "2026-12-10", estado: "preparada", pagamento_avisado_em: null, lembrada_em: null, ...x }) as Cobranca;
  it("primeiro quem diz que pagou, depois os atrasos; o que está no prazo ou já se lembrou não aparece", () => {
    const l = fila({ dinheiro: (v) => `${v} €`, cobrancas: [f("atraso"), f("avisou", { pagamento_avisado_em: "2026-12-22T10:00:00Z" }), f("prazo", { vencimento: "2026-12-30" }), f("lembrado", { lembrada_em: "2026-12-22T10:00:00Z" })] });
    expect(l.map((x) => [x.id, x.botao])).toEqual([["f:avisou", "Confirmar"], ["f:atraso", "Lembrar"]]);
    expect(l[1]!.texto).toBe("123 € · Em atraso há 13 dias · Avença");
  });
  it("uma cobrança que falhou não fica calada", () => {
    expect(fila({ cobrancasFalhadas: 2 })).toMatchObject([{ titulo: "2 cobranças falharam", acao: { que: "ir", para: "/bmg/cobrancas" } }]);
    expect(fila({ cobrancasFalhadas: 0 })).toEqual([]);
  });
  it("a avença a acabar renova-se daqui, e some quando a renovação já está no Pipeline", () => {
    const d = { contratos: [{ id: "1", cliente_id: "a", titulo: "1", data_fim: "2027-01-02" }], comRotinas: new Set(["1"]) };
    expect(fila({ ...d, emRenovacao: new Set() })).toMatchObject([{ tipo: "acaba", botao: "Renovar", acao: { que: "renovar", contrato: "1" } }]);
    expect(fila({ ...d, emRenovacao: new Set(["1"]) })).toEqual([]);
    expect(fila({ ...d, emRenovacao: null })).toMatchObject([{ botao: "Ver a avença" }]);
  });
});

describe("a fila de hoje", () => {
  it("sem nada, fica vazia", () => expect(fila()).toEqual([]));

  it("quem ia ficou ausente ou saiu: aparece para trocar", () => {
    const s = { tarefa_id: "t1", titulo: "Limpeza", edificio_id: "e", inicio_previsto: "2026-12-24T09:00:00Z", pessoa_id: "p", tecnico_nome: "Marta", motivo: "ausente" as const };
    const l = fila({ semQuemVa: [s, { ...s, tarefa_id: "t2", tecnico_nome: null, motivo: "saiu" }] });
    expect(l).toMatchObject([{ tipo: "sem_quem_va", botao: "Trocar técnico", acao: { que: "tarefa", id: "t1" } }, { acao: { id: "t2" } }]);
    expect(l[0]!.texto).toContain("Marta está ausente nesse dia");
    expect(l[1]!.texto).toContain("Quem ia já não está na equipa");
  });

  it("uma venda só entra se for urgente e tiver o que fazer", () => {
    const s = { tipo: "orcamento", rotulo: "Renovar a proposta" } as const;
    expect(fila({ vendas: [{ negocio: n("a"), aviso: urgente, seguinte: s, situacao: undefined }] })).toMatchObject([{ id: "n:a", botao: "Renovar a proposta", passo: "orcamento", acao: { que: "negocio", id: "a" } }]);
    expect(fila({ vendas: [{ negocio: n("a"), aviso: { ...urgente, urgente: false }, seguinte: { tipo: "partilhar", rotulo: "Enviar ao cliente" }, situacao: undefined }, { negocio: n("b"), aviso: urgente, seguinte: null, situacao: undefined }, { negocio: n("c"), aviso: urgente, seguinte: { tipo: "acompanhar", rotulo: "Ver cliente" }, situacao: undefined }] })).toEqual([]);
  });

  it("um orçamento por fazer entra mesmo sem aviso", () => {
    expect(fila({ vendas: [{ negocio: n("a", { fase: "orcamento" }), aviso: null, seguinte: { tipo: "orcamento", rotulo: "Fazer orçamento" }, situacao: undefined }] })).toMatchObject([{ texto: "Falta fazer o preço", botao: "Fazer orçamento" }]);
  });

  it("uma avaria passa à frente de um pedido, e o que espera pelo cliente não aparece", () => {
    const l = fila({ pedidos: [p("extra"), p("fuga", { tipo: "avaria" }), p("preco", { estado: "proposta_enviada" })] });
    expect(l.map((x) => x.id)).toEqual(["p:fuga", "p:extra"]);
    expect(l[0]!.texto).toBe("Avaria há 2 h · Cliente c · Edifício e");
  });

  it("tarefas: atrasada, de hoje sem técnico, e as dos próximos dias numa linha só", () => {
    const depois = (id: string, dia: string) => t(id, { estado: "por_atribuir", inicio_previsto: `2026-12-${dia}T10:00:00Z` });
    const l = fila({ tarefas: [depois("x", "26"), depois("y", "28"), depois("longe", "31"), t("hoje", { estado: "por_atribuir" }), t("ontem", { inicio_previsto: "2026-12-22T10:00:00Z" }), t("bem")] });
    expect(l.map((x) => x.tipo)).toEqual(["atraso", "sem_tecnico", "sem_tecnico_depois"]);
    expect(l[2]).toMatchObject({ titulo: "2 serviços sem técnico", acao: { que: "ir", para: "/bmg/tarefas" } });
  });

  it("um serviço devolvido salta à vista, com quem não pode ir, mesmo que seja para outro dia", () => {
    const l = fila({ tarefas: [t("v", { estado: "por_atribuir", inicio_previsto: "2026-12-26T10:00:00Z", devolvida_em: "2026-12-23T09:00:00Z", devolvida_por: "Rui Costa" })] });
    expect(l).toMatchObject([{ tipo: "sem_tecnico", botao: "Escolher técnico" }]);
    expect(l[0]!.texto).toContain("Rui Costa não pode ir");
  });
  it("um serviço devolvido não desaparece quando o dia passa", () => {
    const l = fila({ tarefas: [t("v", { estado: "por_atribuir", inicio_previsto: "2026-12-20T10:00:00Z", devolvida_em: "2026-12-19T09:00:00Z", devolvida_por: "Rui Costa" })] });
    expect(l).toHaveLength(1);
    expect(l[0]!.texto).toContain("Rui Costa não foi");
  });
  it("o que os fornecedores propõem espera por um sim", () => {
    expect(fila({ fornecedoresPorDecidir: 2 })).toMatchObject([{ titulo: "2 propostas de fornecedores", acao: { que: "ir", para: "/bmg/fornecedores" } }]);
    expect(fila({ fornecedoresPorDecidir: 0 })).toEqual([]);
  });

  it("um só serviço sem técnico abre-se logo", () => {
    expect(fila({ tarefas: [t("x", { estado: "por_atribuir", inicio_previsto: "2026-12-24T10:00:00Z" })] })).toMatchObject([{ titulo: "x", acao: { que: "tarefa", id: "x" } }]);
  });

  it("as mudanças de equipamento juntam-se por edifício", () => {
    const e = (id: string, edificio_id: string) => ({ id, edificio_id, acao: "juntar" as const, created_at: "" });
    expect(fila({ equipamentos: [e("1", "a"), e("2", "a"), e("3", "b")] }).map((x) => x.texto)).toEqual(["O cliente pediu 2 mudanças nos equipamentos", "O cliente pediu 1 mudança nos equipamentos"]);
  });

  describe("avenças", () => {
    const c = (id: string, cliente_id: string, data_fim: string | null = null) => ({ id, cliente_id, titulo: id, data_fim });
    it("falta o plano só se nenhum contrato do cliente tiver trabalho marcado", () => {
      expect(fila({ contratos: [c("1", "a"), c("2", "a"), c("3", "b")], comRotinas: new Set(["2"]) }).map((x) => x.id)).toEqual(["s:b"]);
      expect(fila({ contratos: [c("1", "a")], comRotinas: null })).toEqual([]);
    });
    it("avisa quando está a acabar, e não quando há outro contrato que continua ou já acabou", () => {
      const com = { comRotinas: new Set(["1", "2"]) };
      expect(fila({ ...com, contratos: [c("1", "a", "2027-01-02")] })).toMatchObject([{ tipo: "acaba", texto: "A avença acaba daqui a 10 dias" }]);
      expect(fila({ ...com, contratos: [c("1", "a", "2027-01-02"), c("2", "a")] })).toEqual([]);
      expect(fila({ ...com, contratos: [c("1", "a", "2026-12-01")] })).toEqual([]);
      expect(fila({ ...com, contratos: [c("1", "a", "2027-09-01")] })).toEqual([]);
    });
  });
});

describe("mostrar poucas de cada", () => {
  const x = (id: string, tipo: ItemHoje["tipo"]) => ({ id, tipo, peso: 2 }) as ItemHoje, l = [..."abcdef"].map((i) => x(i, "atraso")).concat(x("z", "pedido"));
  it("três e um «mais»", () => {
    expect(encurtar(l, new Set())).toEqual([{ item: l[0] }, { item: l[1] }, { item: l[2] }, { mais: "atraso:2", tipo: "atraso", n: 3 }, { item: l[6] }]);
    expect(encurtar(l, new Set(["atraso:2"]))).toHaveLength(7);
  });
  it("o mesmo tipo com outra pressa conta à parte", () => expect(encurtar([...l.slice(0, 5), { ...l[0]!, id: "w", peso: 5 }], new Set()).slice(-1)).toMatchObject([{ item: { id: "w" } }]));
  it("uma a mais mostra-se", () => expect(encurtar(l.slice(0, 4), new Set())).toHaveLength(4));
});

it("os números do dia contam cada tarefa uma vez", () => {
  expect(numerosDoDia([t("a"), t("b", { estado: "por_atribuir" }), t("c", { estado: "em_curso" }), t("d", { estado: "concluida" }), t("e", { inicio_previsto: "2026-12-22T10:00:00Z" }), t("f", { inicio_previsto: "2026-12-24T10:00:00Z" })], AGORA)).toEqual({ porComecar: 2, emCurso: 1, feitas: 1, atrasadas: 1 });
});

it("a saudação segue a hora de Lisboa", () => {
  expect([8, 14, 21].map((h) => saudacao(new Date(Date.UTC(2026, 11, 23, h))))).toEqual(["Bom dia", "Boa tarde", "Boa noite"]);
});

it("a média de um técnico: a partir de três, e sem as que a equipa deu", () => {
  const a = (tarefa_id: string, estrelas: number, pre_visualizacao = false): AvaliacaoLida => ({ tarefa_id, estrelas, pre_visualizacao, edificio_id: "e", comentario: null, created_at: "" });
  const de = new Map([["1", "ana"], ["2", "ana"], ["3", "ana"], ["4", "ana"], ["5", "rui"], ["6", null]]);
  expect([...mediaPorTecnico([a("1", 5), a("2", 4), a("3", 4), a("4", 1, true), a("5", 2), a("6", 1)], de)]).toEqual([["ana", { media: 4.3, n: 3 }]]);
});
