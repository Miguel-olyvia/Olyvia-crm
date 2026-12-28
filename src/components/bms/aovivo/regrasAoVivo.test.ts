import { describe, expect, it } from "vitest";
import type { Edificio } from "@/lib/bms/tipos";
import type { DadosLista, TarefaLista } from "../clientes/regrasLista";
import { coresDaHora, estiloDoMapa, mistura, pinturas, roda } from "./estiloMapa";
import { DIA, caixaDe, comecoDoDia, codigoDaMesmaRua, concelhos, contasDoMinuto, cp7DaMorada, diaParaMostrar, diasComTrabalho, diasInteiros, edificiosCuidados, emPortugal, espalhar, estadoDosLugares, fraseDoMinuto, horaDoMinuto, momento, ondaDoDia, pontosEnganados, trabalhosDoDia, vizinhos } from "./regrasAoVivo";

const t = (x: Partial<TarefaLista>): TarefaLista => ({ id: "t", cliente_id: "c", edificio_id: "e", servico: "limpeza", titulo: "Limpeza", inicio_previsto: "2027-01-04T08:00:00Z", duracao_min: 60, estado: "atribuida", tecnico_nome: null, checkin_em: null, checkout_em: null, ...x }) as TarefaLista;
const um = (x: Partial<TarefaLista>, dia = "2027-01-04") => trabalhosDoDia([t(x)], dia)[0]!;

describe("o dia", () => {
  it("junta o que começou na véspera e ainda dura, e deixa fora o cancelado", () => {
    const l = trabalhosDoDia([t({ id: "noite", inicio_previsto: "2027-01-03T22:00:00Z", duracao_min: 480 }), t({ id: "x", estado: "cancelada" }), t({ id: "ontem", inicio_previsto: "2027-01-03T10:00:00Z" }), t({})], "2027-01-04");
    expect(l.map((x) => [x.id, x.ini, x.fim])).toEqual([["noite", -120, 360], ["t", 480, 540]]);
    expect(comecoDoDia(l)).toBe(450); expect(comecoDoDia([])).toBe(0);
  });
  it("no verão conta as horas de Lisboa", () => expect(um({ inicio_previsto: "2027-07-05T07:00:00Z" }, "2027-07-05").ini).toBe(480));
  it("mostra hoje, ou o próximo dia com trabalho, ou o último que houve", () => {
    const dias = diasComTrabalho([t({}), t({ inicio_previsto: "2027-01-06T08:00:00Z" }), t({ inicio_previsto: "2027-01-05T08:00:00Z", estado: "cancelada" })]);
    expect(dias).toEqual(["2027-01-04", "2027-01-06"]);
    expect([diaParaMostrar(dias, "2026-12-28"), diaParaMostrar(dias, "2027-01-06"), diaParaMostrar(dias, "2027-02-01"), diaParaMostrar([], "2027-02-01")]).toEqual(["2027-01-04", "2027-01-06", "2027-01-06", "2027-02-01"]);
    expect(diasInteiros(["2026-12-18", "2026-12-19", "2027-01-04"], "2026-12-28")).toEqual(["2026-12-19", "2027-01-04"]);
    expect(vizinhos(dias, "2027-01-04")).toEqual({ antes: null, depois: "2027-01-06" });
  });
});

describe("o que se passa num minuto", () => {
  it("num dia por vir segue o plano", () => expect([400, 500, 600].map((m) => momento(um({}), m, null))).toEqual(["depois", "agora", "feito"]));
  it("dado como feito sem check-in nunca aparece como estando lá alguém", () => expect([400, 500, 600].map((m) => momento(um({ estado: "concluida" }), m, 700))).toEqual(["depois", "feito", "feito"]));
  it("num dia que já passou: sem check-in fica por confirmar, e sem saída não se fica lá até à meia-noite", () => {
    expect([400, 500, 600].map((m) => momento(um({}), m, DIA))).toEqual(["depois", "porConfirmar", "porConfirmar"]);
    expect([500, 1300].map((m) => momento(um({ checkin_em: "2027-01-04T08:00:00Z", estado: "em_curso" }), m, DIA))).toEqual(["agora", "porConfirmar"]);
  });
  it("o que falhou de manhã não passa a feito por se espreitar a tarde", () => expect(momento(um({}), 900, 600)).toBe("porConfirmar"));
  it("hoje não diz que está alguém sem haver check-in", () => {
    expect([400, 500, 600].map((m) => momento(um({}), m, 600))).toEqual(["depois", "marcado", "porConfirmar"]);
    expect(momento(um({}), 500, 500)).toBe("marcado");
  });
  it("com check-in valem as horas verdadeiras, e quem não saiu continua lá", () => {
    const la = um({ checkin_em: "2027-01-04T08:20:00Z", estado: "em_curso" }), saiu = um({ checkin_em: "2027-01-04T08:20:00Z", checkout_em: "2027-01-04T09:10:00Z", estado: "concluida" });
    expect([momento(la, 490, 700), momento(la, 700, 700)]).toEqual(["depois", "agora"]);
    expect([momento(saiu, 545, 700), momento(saiu, 550, 700)]).toEqual(["agora", "feito"]);
  });
  it("o que está a decorrer manda no edifício, e conta quantos lá estão", () => {
    const l = trabalhosDoDia([t({ id: "a" }), t({ id: "b", servico: "concierge", inicio_previsto: "2027-01-04T06:00:00Z", duracao_min: 300 }), t({ id: "c", servico: "manutencao", inicio_previsto: "2027-01-04T15:00:00Z" })], "2027-01-04");
    expect(estadoDosLugares(l, 500, null).get("e")).toEqual({ momento: "agora", servico: "concierge", n: 2 });
    expect(estadoDosLugares(l, 730, null).get("e")).toMatchObject({ momento: "depois", servico: "manutencao", n: 0 });
    expect(contasDoMinuto(l, 510, null)).toEqual({ aDecorrer: 2, marcados: 0, edificios: 1, feitos: 0, porConfirmar: 0, porVir: 1, minutos: 30 + 150 });
    expect(contasDoMinuto(l, 1000, null)).toMatchObject({ feitos: 3, minutos: 60 + 300 + 60 });
  });
  it("a onda tem 96 quartos de hora", () => { const o = ondaDoDia([um({})]); expect(o).toHaveLength(96); expect(o.map((x) => x.limpeza).reduce((a, b) => a + b)).toBe(4); expect(o[32]!.limpeza).toBe(1); });
  it("a frase usa os números do minuto", () => {
    const c = { aDecorrer: 0, marcados: 0, edificios: 0, feitos: 0, porConfirmar: 0, porVir: 0, minutos: 0 };
    expect(fraseDoMinuto(390, { ...c, aDecorrer: 3, edificios: 1 }, 5, false)).toBe("A cidade ainda acorda e já há gente em 1 edifício.");
    expect(fraseDoMinuto(600, { ...c, marcados: 2 }, 5, false)).toMatch(/^2 serviços marcados/); expect(fraseDoMinuto(1400, { ...c, feitos: 5 }, 5, false)).toBe("Tudo feito neste dia."); expect(fraseDoMinuto(0, c, 0, false)).toBe("Sem serviços marcados neste dia.");
    expect(fraseDoMinuto(1140, { ...c, feitos: 2, porConfirmar: 3 }, 5, false)).toBe("2 serviços feitos e 3 serviços por confirmar."); expect(fraseDoMinuto(700, { ...c, porConfirmar: 1, porVir: 2 }, 3, false)).toBe("1 serviço por confirmar. O próximo vem a seguir."); expect(fraseDoMinuto(0, { ...c, porVir: 3 }, 3, false)).toBe("Tudo pronto para começar o dia.");
    for (const h of [390, 600, 900, 1200]) expect(fraseDoMinuto(h, { ...c, aDecorrer: 3, edificios: 2 }, 5, true)).toMatch(/plano/);
    expect([horaDoMinuto(0), horaDoMinuto(DIA - 1), horaDoMinuto(-30)]).toEqual(["00:00", "23:59", "23:30"]);
  });
});

describe("os lugares", () => {
  it("lê o código postal completo da morada, e só esse", () => {
    expect(["Rua A 4, 1990-171 Lisboa", "Av. B 1200 - 185", "Rua C 11 a 43 1200-185", "Lote 254/2004", "210 345 652", null].map(cp7DaMorada)).toEqual(["1990-171", "1200-185", "1200-185", null, null, null]);
    expect([emPortugal(38.7, -9.1), emPortugal(32.6, -16.9), emPortugal(0, 0)]).toEqual([true, true, false]);
  });
  it("recusa o ponto genérico no meio do país, e não mexe em concelhos com poucos pontos", () => {
    const p = (chave: string, lat: number, lng: number, concelho = "Lisboa") => ({ chave, lat, lng, concelho });
    expect([...pontosEnganados([p("a", 38.72, -9.14), p("b", 38.76, -9.1), p("c", 38.7, -9.2), p("mau", 38.22, -7.17), p("t1", 41.3, -8.5, "Trofa"), p("t2", 39.4, -8.2, "Trofa")])]).toEqual(["mau"]);
  });
  it("abre os que caem no mesmo ponto, sem os levar para longe", () => {
    const l = espalhar(["a", "b", "c"].map((id) => ({ id, lat: 38.72, lng: -9.14 })));
    expect(new Set(l.map((p) => `${p.lat},${p.lng}`)).size).toBe(3);
    for (const p of l) expect(Math.hypot((p.lat - 38.72) * 111_320, (p.lng + 9.14) * 86_800)).toBeLessThan(60);
  });
  it("só mostra os edifícios de quem é cliente agora", () => {
    const e = (id: string, cliente_id: string) => ({ id, cliente_id, nome: id }) as Edificio, k = (id: string, cliente_id: string, x = {}) => ({ id, cliente_id, titulo: "", estado: "ativo", data_inicio: "2027-01-04", data_fim: null, tem_avenca: false, valor_avenca: null, periodicidade_pagamento: null, ...x });
    const d = { contratos: [k("k1", "servido"), k("k2", "semRotinas"), k("k3", "acabou", { data_fim: "2026-01-01" }), k("k4", "demo")], rotinas: [{ id: "r", contrato_id: "k1", edificio_id: "s1", servico: "limpeza", nome: "", frequencia: "diaria", dias_semana: null, hora_inicio: null }], tarefas: [] } as unknown as DadosLista;
    expect(edificiosCuidados([e("s1", "servido"), e("s2", "servido"), e("n1", "semRotinas"), e("a1", "acabou"), e("p1", "proposta"), e("d1", "demo")], d, "2026-12-28", new Set(["demo"])).map((x) => x.id)).toEqual(["s1", "n1"]);
  });
  it("faz a caixa e os atalhos", () => {
    expect(caixaDe([])).toBeNull(); expect(caixaDe([{ lat: 1, lng: 2 }, { lat: 3, lng: -1 }])).toEqual({ o: -1, e: 2, s: 1, n: 3 });
    const c = (concelho: string) => ({ lat: 0, lng: 0, concelho, precisao: "porta" as const }); expect(concelhos([c("Oeiras"), c("Lisboa"), c("Lisboa"), c("")])).toEqual([{ nome: "Lisboa", n: 2 }, { nome: "Oeiras", n: 1 }]);
  });
});

describe("as cores", () => {
  it("de noite é escuro, de dia é claro, e todas as pinturas são de camadas que existem", () => {
    expect([coresDaHora(0).noite, coresDaHora(720).noite, coresDaHora(1439).noite]).toEqual([1, 0, 1]); expect(mistura("#000000", "#ffffff", 0.5)).toBe("#808080");
    const ids = new Set(estiloDoMapa(coresDaHora(600)).layers.map((l) => l.id)); for (const [id, , cor] of pinturas(coresDaHora(600))) { expect(ids).toContain(id); expect(cor).toMatch(/^#[0-9a-f]{6}$/i); }
    const r = roda(-9.14, 38.7, 50); expect(r[0]).toEqual(r.at(-1));
  });
});

describe("o código postal é da rua que está na morada?", () => {
  it.each([["Rua Luís de Camões", "Rua Luis de Camões, nº 1"], ["Avenida Capitão Salgueiro Maia", "Av. Cap. Salgueiro Maia 1 A"], ["Rua Doutor José Joaquim de Almeida", "Rua Dr. José Joaquim de Almeda N 1"], ["Avenida Doutor Antunes Guimarães", "AVENIDA ANTUNES GUIMARÃES N 1"], ["Rua do Mar da China", "R. Mar da China 5"], ["", "Lugar da Serra"]])("sim: %s", (rua, morada) => expect(codigoDaMesmaRua(rua, morada)).toBe(true));
  it.each([["Largo Doutor António Viana", "Av. da Liberdade 1, 1000-001 Lisboa"], ["Rua de Santa Filomena", "Rua Virgilo Correia, 1"], ["Praça das Águas Livres", "Av. da Liberdade 1"], ["Rua Cândido de Figueiredo", "rua latino coelho numero 1"], ["Avenida do Uruguai", "RUA DA VENEZUELA 1"]])("não: %s", (rua, morada) => expect(codigoDaMesmaRua(rua, morada)).toBe(false));
});
