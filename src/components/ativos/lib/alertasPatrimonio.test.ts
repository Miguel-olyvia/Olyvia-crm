// P8: o que `rpc_patrimonio_alertas` responde, lido com tolerância. A base decide o que cada um vê (licenças, viaturas, ativos); o ecrã só apresenta: marcos desconhecidos, alvos que o
// ecrã não mostra (quem saiu tem a sua faixa) e respostas estranhas são IGNORADOS, nunca inventados.
import { describe, expect, it } from "vitest";
import {
  MARCOS_DO_ECRA, alertasDaResposta, alertasDoAtivo, chaveDosDias, destinoDoAlerta, gravidadeDoAlerta, ordenarAlertas, type AlertaPatrimonio,
} from "./alertasPatrimonio";

const linha = (extra: Record<string, unknown> = {}) => ({
  alvo_tipo: "licenca", alvo_id: "L1", marco: "renovacao_60", referencia: "2026-12-30", dias: 30, n: null, nome: "Microsoft 365", ...extra,
});
const alerta = (extra: Partial<AlertaPatrimonio> = {}): AlertaPatrimonio => ({
  alvoTipo: "licenca", alvoId: "L1", marco: "renovacao_60", referencia: "2026-12-30", dias: 30, n: null, nome: "Microsoft 365", ...extra,
});

describe("alertasDaResposta", () => {
  it("lê os alertas de uma resposta completa", () => {
    const r = alertasDaResposta({ hoje: "2026-11-30", alertas: [linha(), linha({ alvo_tipo: "viatura", alvo_id: "V1", marco: "inspecao_30", nome: "AA-11-BB", dias: 5 })] });
    expect(r).toEqual([
      alerta(),
      alerta({ alvoTipo: "viatura", alvoId: "V1", marco: "inspecao_30", nome: "AA-11-BB", dias: 5 }),
    ]);
  });

  it("os dez marcos do ecrã são exatamente os do plano que não são de pessoas", () => {
    expect([...MARCOS_DO_ECRA].sort()).toEqual([
      "garantia_30", "inspecao_30", "lugares_livres_30", "renovacao_15", "renovacao_60", "renovacao_atrasada", "revisao_30", "seguro_30", "viatura_fim_30", "viatura_fim_90",
    ]);
  });

  it("ignora um marco que o ecrã não conhece, um alvo de pessoa, um alvo sem identificador e uma linha sem nome", () => {
    const r = alertasDaResposta({ alertas: [
      linha({ marco: "marco_novo" }), linha({ alvo_tipo: "pessoa", marco: "inativo_semanal" }), linha({ alvo_id: "" }), linha({ nome: "" }), linha({ nome: null }), linha(),
    ] });
    expect(r).toEqual([alerta()]);
  });

  it("aceita os dias e a contagem como número ou texto numérico, e um valor estranho fica nulo", () => {
    const r = alertasDaResposta({ alertas: [linha({ dias: "12", n: "3", marco: "lugares_livres_30" }), linha({ dias: "x", n: {}, alvo_id: "L2" })] });
    expect(r[0]).toMatchObject({ dias: 12, n: 3 });
    expect(r[1]).toMatchObject({ dias: null, n: null });
  });

  it("uma resposta vazia, nula ou estranha dá lista vazia", () => {
    for (const bruto of [null, undefined, "x", 3, [], {}, { alertas: "x" }, { alertas: null }]) expect(alertasDaResposta(bruto)).toEqual([]);
  });
});

describe("a ordem, a gravidade e o destino", () => {
  it("a renovação em atraso vem primeiro, depois por dias restantes (os sem dias no fim) e por nome", () => {
    const lista = [
      alerta({ alvoId: "a", marco: "garantia_30", alvoTipo: "ativo", dias: 20, nome: "B" }),
      alerta({ alvoId: "b", marco: "renovacao_atrasada", dias: -4, nome: "Z" }),
      alerta({ alvoId: "c", marco: "lugares_livres_30", dias: null, n: 2, nome: "A" }),
      alerta({ alvoId: "d", marco: "seguro_30", alvoTipo: "viatura", dias: 3, nome: "M" }),
      alerta({ alvoId: "e", marco: "garantia_30", alvoTipo: "ativo", dias: 20, nome: "A" }),
    ];
    expect(ordenarAlertas(lista).map((x) => x.alvoId)).toEqual(["b", "d", "e", "a", "c"]);
    // Não altera a lista que recebe.
    expect(lista[0].alvoId).toBe("a");
  });

  it("é urgente o que está em atraso ou a 15 dias ou menos; o resto é aviso; os lugares por usar nunca são urgentes", () => {
    expect(gravidadeDoAlerta(alerta({ marco: "renovacao_atrasada", dias: -2 }))).toBe("urgente");
    expect(gravidadeDoAlerta(alerta({ marco: "renovacao_15", dias: 15 }))).toBe("urgente");
    expect(gravidadeDoAlerta(alerta({ marco: "inspecao_30", dias: 10 }))).toBe("urgente");
    expect(gravidadeDoAlerta(alerta({ marco: "inspecao_30", dias: 25 }))).toBe("aviso");
    expect(gravidadeDoAlerta(alerta({ marco: "renovacao_60", dias: 50 }))).toBe("aviso");
    expect(gravidadeDoAlerta(alerta({ marco: "lugares_livres_30", dias: null, n: 4 }))).toBe("aviso");
  });

  it("licenças e viaturas abrem o seu separador; um ativo abre o próprio ativo", () => {
    expect(destinoDoAlerta(alerta())).toEqual({ tipo: "aba", aba: "licencas" });
    expect(destinoDoAlerta(alerta({ alvoTipo: "viatura", alvoId: "V1", marco: "viatura_fim_30" }))).toEqual({ tipo: "aba", aba: "viaturas" });
    expect(destinoDoAlerta(alerta({ alvoTipo: "ativo", alvoId: "A1", marco: "garantia_30" }))).toEqual({ tipo: "ativo", id: "A1" });
  });

  it("os alertas de um ativo são só os desse ativo (nunca os de uma licença ou viatura com o mesmo identificador)", () => {
    const lista = [alerta({ alvoTipo: "ativo", alvoId: "A1", marco: "garantia_30" }), alerta({ alvoTipo: "licenca", alvoId: "A1" }), alerta({ alvoTipo: "ativo", alvoId: "A2", marco: "revisao_30" })];
    expect(alertasDoAtivo(lista, "A1").map((x) => x.marco)).toEqual(["garantia_30"]);
    expect(alertasDoAtivo(lista, "A9")).toEqual([]);
  });

  it("a chave do texto dos dias: atraso, hoje, amanhã e daqui a N dias", () => {
    expect(chaveDosDias(-3)).toBe("ativos.alerta.dias.atraso");
    expect(chaveDosDias(0)).toBe("ativos.alerta.dias.hoje");
    expect(chaveDosDias(1)).toBe("ativos.alerta.dias.amanha");
    expect(chaveDosDias(12)).toBe("ativos.alerta.dias.varios");
    expect(chaveDosDias(null)).toBeNull();
  });
});
