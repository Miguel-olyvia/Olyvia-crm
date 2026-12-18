import { describe, expect, it } from "vitest";
import { PASSAGENS_PEDIDO, type EstadoPedido } from "@/lib/bms/tiposOperacao";
import {
  acoesDoEstado, caminhoDoPedido, contagensPedidos, filtrarPedidos, haQuantoTempo, inicioIso, lerValorEuros, sugestaoEmAnalise,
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
