import { describe, expect, it } from "vitest";
import { PASSAGENS_PEDIDO, type EstadoPedido } from "@/lib/bms/tiposOperacao";
import {
  textoOrigemPedido, textoRespostaProposta,
  acoesDoEstado, caminhoDoPedido, contagensPedidos, filtrarPedidos, haQuantoTempo, inicioIso, lerValorEuros, sugestaoEmAnalise, sugestaoInicio,
  validarMotivo, validarNovoPedido, validarTarefa, validarValor,
} from "./regrasPedidos";

const ESTADOS = Object.keys(PASSAGENS_PEDIDO) as EstadoPedido[];

describe("acoesDoEstado", () => {
  it("só oferece passagens permitidas e cobre todas as ações previstas", () => {
    for (const e of ESTADOS) for (const a of acoesDoEstado(e)) expect(PASSAGENS_PEDIDO[e]).toContain(a.destino);
    expect(acoesDoEstado("recebido").map((a) => a.id)).toEqual(["analisar", "recusar"]);
    expect(acoesDoEstado("em_analise").map((a) => a.id)).toEqual(["incluido", "orcamentar", "recusar"]);
    expect(acoesDoEstado("a_orcamentar").map((a) => a.id)).toEqual(["enviar_proposta", "recusar"]);
    expect(acoesDoEstado("proposta_enviada").map((a) => a.id)).toEqual(["cliente_aceitou", "cliente_recusou"]);
    expect(acoesDoEstado("incluido").map((a) => a.id)).toEqual(["criar_tarefa"]);
    expect(acoesDoEstado("aceite").map((a) => a.id)).toEqual(["criar_tarefa"]);
  });
  it("estados fechados não têm ações", () => {
    expect(acoesDoEstado("recusado")).toEqual([]);
    expect(acoesDoEstado("tarefa_criada")).toEqual([]);
  });
});

describe("sugestaoEmAnalise", () => {
  const base = { tipo: "avaria" as const, estado: "em_analise" as const, ativo_id: "a1" };
  it("avaria em ativo incluído sugere «incluído»", () => expect(sugestaoEmAnalise(base, true)?.acao).toBe("incluido"));
  it("avaria em ativo não incluído sugere orçamentar", () => expect(sugestaoEmAnalise(base, false)?.acao).toBe("orcamentar"));
  it("sem ativo, sem dados ou fora de avaria não sugere", () => {
    expect(sugestaoEmAnalise({ ...base, ativo_id: null }, true)).toBeNull();
    expect(sugestaoEmAnalise(base, null)).toBeNull();
    expect(sugestaoEmAnalise({ ...base, tipo: "rotina_nova" }, true)).toBeNull();
    expect(sugestaoEmAnalise({ ...base, estado: "recebido" }, true)).toBeNull();
  });
});

describe("caminhoDoPedido", () => {
  it("marca feito, atual e por fazer", () => {
    const c = caminhoDoPedido({ estado: "a_orcamentar", valor_proposto: null, destino: null });
    expect(c.map((p) => p.situacao)).toEqual(["feito", "feito", "atual", "por_fazer", "por_fazer", "por_fazer"]);
  });
  it("recusado acaba no recusado; incluído salta o orçamento", () => {
    expect(caminhoDoPedido({ estado: "recusado", valor_proposto: null, destino: null }).at(-1)).toMatchObject({ id: "recusado", situacao: "atual" });
    expect(caminhoDoPedido({ estado: "tarefa_criada", valor_proposto: null, destino: null }).map((p) => p.id)).toEqual(["recebido", "em_analise", "incluido", "tarefa_criada"]);
    expect(caminhoDoPedido({ estado: "tarefa_criada", valor_proposto: 100, destino: "fatura" }).map((p) => p.id)).toContain("aceite");
  });
});

describe("haQuantoTempo", () => {
  const agora = new Date("2026-12-18T12:00:00Z");
  it("diz hoje, dias, semanas e meses", () => {
    expect(haQuantoTempo("2026-12-18T08:00:00Z", agora)).toBe("hoje");
    expect(haQuantoTempo("2026-12-17T08:00:00Z", agora)).toBe("há 1 dia");
    expect(haQuantoTempo("2026-12-16T08:00:00Z", agora)).toBe("há 2 dias");
    expect(haQuantoTempo("2026-11-27T08:00:00Z", agora)).toBe("há 3 semanas");
    expect(haQuantoTempo("2026-09-18T08:00:00Z", agora)).toBe("há 3 meses");
    expect(haQuantoTempo("2027-01-01T00:00:00Z", agora)).toBe("hoje");
  });
});

describe("contagens e filtros", () => {
  const ps = ESTADOS.map((estado) => ({ estado, tipo: "avaria" as const }));
  it("conta por grupos do topo", () => {
    expect(contagensPedidos(ps)).toEqual({ porTratar: 2, aOrcamentar: 1, aEsperaDoCliente: 1, prontosParaTarefa: 2 });
  });
  it("abertos exclui os fechados; filtra por estado e tipo", () => {
    expect(filtrarPedidos(ps, "abertos", "todos")).toHaveLength(6);
    expect(filtrarPedidos(ps, "todos", "todos")).toHaveLength(8);
    expect(filtrarPedidos(ps, "recusado", "todos")).toHaveLength(1);
    expect(filtrarPedidos(ps, "todos", "rotina_nova")).toHaveLength(0);
  });
});

describe("validações", () => {
  const ok = { cliente_id: "c", edificio_id: "e", tipo: "avaria" as const, servico: "manutencao", ativo_id: "a", titulo: "AVAC parado", descricao: "" };
  it("novo pedido", () => {
    expect(validarNovoPedido(ok)).toBeNull();
    expect(validarNovoPedido({ ...ok, ativo_id: "" })).toMatch(/ativo/);
    expect(validarNovoPedido({ ...ok, tipo: "servico_pontual", ativo_id: "" })).toBeNull();
    expect(validarNovoPedido({ ...ok, titulo: "  " })).toMatch(/título/);
    expect(validarNovoPedido({ ...ok, cliente_id: "" })).toMatch(/cliente/);
    expect(validarNovoPedido({ ...ok, tipo: "" })).toMatch(/tipo/);
  });
  it("motivo, valor e tarefa", () => {
    expect(validarMotivo(" ")).not.toBeNull();
    expect(validarMotivo("Fora do âmbito")).toBeNull();
    expect(lerValorEuros("1 250,50 €")).toBe(1250.5);
    expect(validarValor("0")).not.toBeNull();
    expect(validarValor("abc")).not.toBeNull();
    expect(validarValor("450")).toBeNull();
    expect(inicioIso("2026-12-21", "09:30")).toMatch(/^2026-12-21T/);
    expect(inicioIso("", "09:30")).toBeNull();
    expect(validarTarefa("2026-12-21", "09:30", "60")).toBeNull();
    expect(validarTarefa("2026-12-21", "09:30", "0")).not.toBeNull();
    expect(validarTarefa("", "09:30", "60")).not.toBeNull();
  });
});

describe("sugestaoInicio", () => {
  it("avaria de manhã: a próxima hora certa", () => {
    expect(sugestaoInicio("avaria", new Date("2026-12-18T10:20:00Z"))).toEqual({ dia: "2026-12-18", hora: "11:00" });
    expect(sugestaoInicio("avaria", new Date("2026-12-18T10:00:00Z"))).toEqual({ dia: "2026-12-18", hora: "11:00" });
  });
  it("avaria usa a hora de Lisboa no verão", () => {
    expect(sugestaoInicio("avaria", new Date("2026-07-15T09:20:00Z"))).toEqual({ dia: "2026-07-15", hora: "11:00" });
  });
  it("avaria até às 19:00 ainda é hoje, depois passa para amanhã às 09:00", () => {
    expect(sugestaoInicio("avaria", new Date("2026-12-18T18:30:00Z"))).toEqual({ dia: "2026-12-18", hora: "19:00" });
    expect(sugestaoInicio("avaria", new Date("2026-12-18T19:00:00Z"))).toEqual({ dia: "2026-12-19", hora: "09:00" });
    expect(sugestaoInicio("avaria", new Date("2026-12-18T23:50:00Z"))).toEqual({ dia: "2026-12-19", hora: "09:00" });
  });
  it("avaria perto da meia-noite", () => {
    // 23:30 em Lisboa no verão é 22:30 UTC: já passou das 19:00, vai para o dia seguinte.
    expect(sugestaoInicio("avaria", new Date("2026-07-15T22:30:00Z"))).toEqual({ dia: "2026-07-16", hora: "09:00" });
    // 00:10 de dia 16 em Lisboa (23:10 UTC de dia 15 no verão): é cedo, hoje (dia 16) à 01:00.
    expect(sugestaoInicio("avaria", new Date("2026-07-15T23:10:00Z"))).toEqual({ dia: "2026-07-16", hora: "01:00" });
  });
  it("avaria na mudança de hora salta a hora que não existe", () => {
    // 29 de março de 2026: à 01:00 locais saltam para as 02:00. Às 00:30 a próxima hora certa seria a 01:00, que não existe.
    expect(sugestaoInicio("avaria", new Date("2026-03-29T00:30:00Z"))).toEqual({ dia: "2026-03-29", hora: "02:00" });
    // 25 de outubro de 2026: a hora repetida vale a primeira.
    expect(sugestaoInicio("avaria", new Date("2026-10-24T23:30:00Z"))).toEqual({ dia: "2026-10-25", hora: "01:00" });
  });
  it("outros tipos: o dia útil seguinte às 09:00", () => {
    expect(sugestaoInicio("servico_pontual", new Date("2026-12-17T10:00:00Z"))).toEqual({ dia: "2026-12-18", hora: "09:00" });
    expect(sugestaoInicio("rotina_nova", new Date("2026-12-18T10:00:00Z"))).toEqual({ dia: "2026-12-21", hora: "09:00" });
    expect(sugestaoInicio("servico_pontual", new Date("2026-12-19T10:00:00Z"))).toEqual({ dia: "2026-12-21", hora: "09:00" });
    // 23:30 de sexta em Lisboa no verão (22:30 UTC) ainda é sexta: segunda.
    expect(sugestaoInicio("servico_pontual", new Date("2026-07-17T22:30:00Z"))).toEqual({ dia: "2026-07-20", hora: "09:00" });
    // 00:30 de sábado em Lisboa no verão (23:30 UTC de sexta): segunda.
    expect(sugestaoInicio("servico_pontual", new Date("2026-07-17T23:30:00Z"))).toEqual({ dia: "2026-07-20", hora: "09:00" });
  });
});

describe("inicioIso em Lisboa", () => {
  it("inverno (UTC+0) e verão (UTC+1)", () => {
    expect(inicioIso("2026-12-21", "09:30")).toBe("2026-12-21T09:30:00.000Z");
    expect(inicioIso("2026-07-15", "09:30")).toBe("2026-07-15T08:30:00.000Z");
  });
  it("dia da mudança de hora", () => {
    expect(inicioIso("2026-03-29", "00:30")).toBe("2026-03-29T00:30:00.000Z");
    expect(inicioIso("2026-03-29", "01:30")).toBeNull(); // não existe: salta da 01:00 para as 02:00
    expect(inicioIso("2026-03-29", "02:30")).toBe("2026-03-29T01:30:00.000Z");
    expect(inicioIso("2026-10-25", "00:30")).toBe("2026-10-24T23:30:00.000Z");
    expect(inicioIso("2026-10-25", "01:30")).toBe("2026-10-25T00:30:00.000Z"); // repetida: vale a primeira
    expect(inicioIso("2026-10-25", "02:30")).toBe("2026-10-25T02:30:00.000Z");
  });
  it("datas e horas impossíveis", () => {
    expect(inicioIso("2026-02-30", "09:00")).toBeNull();
    expect(inicioIso("2026-12-21", "25:00")).toBeNull();
  });
});

describe("marca de pré-visualização", () => {
  it("um pedido registado pela equipa", () => {
    expect(textoOrigemPedido({ origem: "interno", pre_visualizacao: false })).toBe("Registado pela equipa");
    expect(textoOrigemPedido({ origem: "interno", pre_visualizacao: false }, true)).toBe("Registado pela equipa");
  });
  it("um pedido do cliente pelo portal não leva marca", () => {
    expect(textoOrigemPedido({ origem: "portal", pre_visualizacao: false })).toBe("Portal do cliente");
    expect(textoOrigemPedido({ origem: "portal", pre_visualizacao: false }, true)).toBe("Portal");
  });
  it("um pedido criado pela equipa «como o cliente» diz que é pré-visualização", () => {
    expect(textoOrigemPedido({ origem: "portal", pre_visualizacao: true })).toBe("Portal do cliente, em pré-visualização (criado pela equipa)");
    expect(textoOrigemPedido({ origem: "portal", pre_visualizacao: true }, true)).toBe("Portal · pré-visualização");
  });
  it("sem resposta registada não há linha", () => {
    expect(textoRespostaProposta({ respondido_em: null, resposta_pre_visualizacao: false })).toBeNull();
    expect(textoRespostaProposta({ respondido_em: "isto não é uma data", resposta_pre_visualizacao: false })).toBeNull();
  });
  it("a resposta diz o dia, a hora de Lisboa e por onde veio", () => {
    expect(textoRespostaProposta({ respondido_em: "2026-12-18T15:40:00+00:00", resposta_pre_visualizacao: true }))
      .toBe("18 de dezembro de 2026, às 15:40 · pela equipa, na pré-visualização do portal");
    expect(textoRespostaProposta({ respondido_em: "2026-07-01T09:05:00+00:00", resposta_pre_visualizacao: false }))
      .toBe("1 de julho de 2026, às 10:05 · registada pela equipa");
  });
});
