// BMG-Services (18/12): as regras do Gantt da Agenda (horas, meia-noite, sobreposições, snap, o que cada tipo deixa, carga, desfazer).
import { describe, expect, it } from "vitest";
import type { BlocoAgendaF4 } from "@/hooks/bmg/tiposF4";
import {
  aplicarArrasto, aplicarMovimento, atribuirFaixas, cargaPorPessoaDia, chaveBloco, criarMovimento, diferencaDias, duracaoTexto, edicaoBloco,
  eixoHoras, hhmmParaMin, intervaloBloco, intervaloParaHoras, inversoMovimento, minParaHhmm, minParaPct, paramsMovimento, pxParaMin,
  segmentosNoDia, snap, sobreposicoes, somarDias, validarLargada,
} from "./regrasGantt";

const bl = (o: Partial<BlocoAgendaF4> = {}): BlocoAgendaF4 => ({
  dia: "2026-12-16", pessoa_id: "p1", tipo: "turno", ref_id: "t1", edificio_id: "e1", edificio_nome: "Ed. A", titulo: "Portaria",
  detalhe: null, atraso: false, ordem: "0800", hora_inicio: "08:00", hora_fim: "16:00", dia_original: "2026-12-16", serie: true,
  ajustado: false, pode_dia: true, pode_pessoa: true, ...o,
});

describe("minutos e posições", () => {
  it("HH:MM ↔ minutos, com a volta das 24h", () => {
    expect(hhmmParaMin("08:30")).toBe(510);
    expect(hhmmParaMin("24:00")).toBe(1440);
    expect(hhmmParaMin("25:00")).toBeNull();
    expect(hhmmParaMin(null)).toBeNull();
    expect(minParaHhmm(510)).toBe("08:30");
    expect(minParaHhmm(1500)).toBe("01:00");
    expect(minParaHhmm(-15)).toBe("23:45");
  });
  it("percentagem no eixo e píxeis → minutos", () => {
    expect(minParaPct(360, 360, 1440)).toBe(0);
    expect(minParaPct(900, 360, 1440)).toBe(50);
    expect(minParaPct(100, 360, 1440)).toBe(0);
    expect(minParaPct(2000, 360, 1440)).toBe(100);
    expect(pxParaMin(540, 1080, 360, 1440)).toBe(540);
    expect(pxParaMin(10, 0, 0, 1440)).toBe(0);
  });
  it("snap a 15 minutos", () => {
    expect(snap(7)).toBe(0);
    expect(snap(8)).toBe(15);
    expect(snap(-22)).toBe(-15);
    expect(snap(52)).toBe(45);
  });
  it("dias", () => {
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2026-03-01", -1)).toBe("2026-02-28");
    expect(diferencaDias("2026-12-14", "2026-12-20")).toBe(6);
    expect(duracaoTexto(510)).toBe("8h30");
    expect(duracaoTexto(480)).toBe("8h");
  });
});

describe("turnos que passam a meia-noite", () => {
  it("hora_fim <= hora_inicio termina no dia seguinte; sem hora = null", () => {
    expect(intervaloBloco(bl())).toEqual({ ini: 480, fim: 960 });
    expect(intervaloBloco(bl({ hora_inicio: "22:00", hora_fim: "06:00" }))).toEqual({ ini: 1320, fim: 1800 });
    expect(intervaloBloco(bl({ hora_inicio: "08:00", hora_fim: "08:00" }))).toEqual({ ini: 480, fim: 1920 });
    expect(intervaloBloco(bl({ hora_inicio: null, hora_fim: null }))).toBeNull();
    expect(intervaloBloco({})).toBeNull();
  });
  it("a parte depois da meia-noite aparece no dia seguinte", () => {
    const noite = bl({ ref_id: "n", hora_inicio: "22:00", hora_fim: "06:00" });
    const hoje = segmentosNoDia([noite, bl({ tipo: "limpeza", hora_inicio: null, hora_fim: null })], "2026-12-16");
    expect(hoje.map((s) => [s.ini, s.fim, s.continua, s.deOntem])).toEqual([[1320, 1440, true, false]]);
    const amanha = segmentosNoDia([noite], "2026-12-17");
    expect(amanha.map((s) => [s.ini, s.fim, s.continua, s.deOntem])).toEqual([[0, 360, false, true]]);
    expect(segmentosNoDia([noite], "2026-12-18")).toEqual([]);
  });
  it("o eixo alarga às horas certas, nunca além de 0–24h", () => {
    expect(eixoHoras([])).toEqual({ ini: 360, fim: 1440 });
    expect(eixoHoras([{ ini: 0, fim: 360 }, { ini: 330, fim: 400 }])).toEqual({ ini: 0, fim: 1440 });
    expect(eixoHoras([{ ini: 290, fim: 600 }])).toEqual({ ini: 240, fim: 1440 });
  });
});

describe("sobreposições e faixas", () => {
  it("dois turnos da mesma pessoa que se cruzam; outra pessoa ou turnos seguidos não", () => {
    const a = bl({ ref_id: "a" }), b = bl({ ref_id: "b", hora_inicio: "15:00", hora_fim: "20:00" });
    const c = bl({ ref_id: "c", hora_inicio: "16:00", hora_fim: "18:00", pessoa_id: "p1", dia: "2026-12-17", dia_original: "2026-12-17" });
    const d = bl({ ref_id: "d", pessoa_id: "p2", hora_inicio: "09:00", hora_fim: "10:00" });
    const s = sobreposicoes([a, b, c, d, bl({ ref_id: "x", tipo: "limpeza", hora_inicio: null, hora_fim: null })]);
    expect([...s].sort()).toEqual([chaveBloco(a), chaveBloco(b)].sort());
  });
  it("o turno da noite cruza-se com o da manhã seguinte", () => {
    const noite = bl({ ref_id: "n", hora_inicio: "22:00", hora_fim: "07:00" });
    const manha = bl({ ref_id: "m", dia: "2026-12-17", dia_original: "2026-12-17", hora_inicio: "06:00", hora_fim: "14:00" });
    expect(sobreposicoes([noite, manha]).size).toBe(2);
    expect(sobreposicoes([noite, { ...manha, hora_inicio: "07:00" }]).size).toBe(0);
  });
  it("faixas: os que se cruzam ficam em faixas diferentes, os seguidos reaproveitam", () => {
    const s1 = { ini: 480, fim: 960 }, s2 = { ini: 900, fim: 1200 }, s3 = { ini: 960, fim: 1000 };
    const { faixa, total } = atribuirFaixas([s1, s2, s3]);
    expect(total).toBe(2);
    expect([faixa.get(s1), faixa.get(s2), faixa.get(s3)]).toEqual([0, 1, 0]);
    expect(atribuirFaixas([]).total).toBe(1);
  });
});

describe("o que cada tipo deixa", () => {
  it("permissões do servidor; ausentes = não editável", () => {
    expect(edicaoBloco(bl())).toEqual({ dia: true, pessoa: true, horas: true });
    expect(edicaoBloco(bl({ pode_dia: undefined, pode_pessoa: undefined }))).toEqual({ dia: false, pessoa: false, horas: false });
    expect(edicaoBloco(bl({ tipo: "limpeza", hora_inicio: null, hora_fim: null }))).toEqual({ dia: true, pessoa: true, horas: false });
  });
  it("ocorrência só muda de pessoa; prazo FM e contrato fixos", () => {
    expect(edicaoBloco(bl({ tipo: "ocorrencia", hora_inicio: null }))).toEqual({ dia: false, pessoa: true, horas: false });
    expect(edicaoBloco(bl({ tipo: "prazo_fm" }))).toEqual({ dia: false, pessoa: false, horas: false });
    expect(edicaoBloco(bl({ tipo: "contrato" }))).toEqual({ dia: false, pessoa: false, horas: false });
  });
  it("validação da largada", () => {
    const oc = bl({ tipo: "ocorrencia", hora_inicio: null, serie: false });
    expect(validarLargada(oc, { pessoa_id: "p2", dia: "2026-12-16" })).toEqual({ ok: true });
    expect(validarLargada(oc, { pessoa_id: "p2", dia: "2026-12-17" })).toEqual({ ok: false, motivo: "dia" });
    expect(validarLargada(bl({ tipo: "contrato" }), { pessoa_id: "p2", dia: "2026-12-16" })).toEqual({ ok: false, motivo: "fixo" });
    expect(validarLargada(bl({ tipo: "contrato" }), { pessoa_id: "p1", dia: "2026-12-16" })).toEqual({ ok: true });
    expect(validarLargada(bl({ pode_pessoa: false }), { pessoa_id: "p2", dia: "2026-12-16" })).toEqual({ ok: false, motivo: "pessoa" });
    expect(validarLargada(bl(), { pessoa_id: "p2", dia: "2026-12-18" })).toEqual({ ok: true });
  });
});

describe("arrastar as horas", () => {
  const i = { ini: 480, fim: 960 };
  it("mover mantém a duração, com snap e sem sair do dia", () => {
    expect(aplicarArrasto(i, "mover", 52)).toEqual({ ini: 525, fim: 1005 });
    expect(aplicarArrasto(i, "mover", -1000)).toEqual({ ini: 0, fim: 480 });
    expect(aplicarArrasto(i, "mover", 2000)).toEqual({ ini: 1425, fim: 1905 });
  });
  it("esticar as pontas: mínimo 15 min, máximo 24h", () => {
    expect(aplicarArrasto(i, "inicio", -68)).toEqual({ ini: 405, fim: 960 });
    expect(aplicarArrasto(i, "inicio", 600)).toEqual({ ini: 945, fim: 960 });
    expect(aplicarArrasto(i, "fim", 600)).toEqual({ ini: 480, fim: 1560 });
    expect(aplicarArrasto(i, "fim", -900)).toEqual({ ini: 480, fim: 495 });
    expect(aplicarArrasto(i, "fim", 5000)).toEqual({ ini: 480, fim: 1920 });
    expect(intervaloParaHoras({ ini: 1320, fim: 1800 })).toEqual({ hora_inicio: "22:00", hora_fim: "06:00" });
  });
});

describe("carga", () => {
  it("blocos, minutos de turno e atrasos por pessoa e dia", () => {
    const c = cargaPorPessoaDia([bl(), bl({ ref_id: "l", tipo: "limpeza", hora_inicio: null, hora_fim: null, atraso: true }), bl({ pessoa_id: "p2" })]);
    expect(c.get("p1|2026-12-16")).toEqual({ blocos: 2, minutos: 480, atraso: 1 });
    expect(c.get("p2|2026-12-16")).toEqual({ blocos: 1, minutos: 480, atraso: 0 });
  });
});

describe("movimentos: otimista e desfazer", () => {
  const semana = [bl(), bl({ dia: "2026-12-17", dia_original: "2026-12-17" }), bl({ ref_id: "t2", pessoa_id: "p2" })];
  it("nada a mudar = sem movimento; turno fora de série vai sempre como «dia»", () => {
    expect(criarMovimento(bl(), { dia: "2026-12-16", pessoa: "p1", horaInicio: "08:00" }, "serie")).toBeNull();
    const oc = bl({ tipo: "ocorrencia", ref_id: "o", serie: false, hora_inicio: null, hora_fim: null });
    expect(criarMovimento(oc, { pessoa: "p2" }, "serie")?.ambito).toBe("dia");
  });
  it("Só este dia: muda a instância e marca ajustado; o plano (dia_original) fica", () => {
    const m = criarMovimento(semana[0]!, { dia: "2026-12-18", pessoa: "p2" }, "dia")!;
    expect(paramsMovimento(m)).toEqual({
      p_tipo: "turno", p_ref: "t1", p_dia: "2026-12-16", p_novo_dia: "2026-12-18", p_nova_pessoa: "p2", p_ambito: "dia", p_hora_inicio: null, p_hora_fim: null,
    });
    const r = aplicarMovimento(semana, m);
    expect(r[0]).toMatchObject({ dia: "2026-12-18", pessoa_id: "p2", dia_original: "2026-12-16", ajustado: true });
    expect(r[1]).toBe(semana[1]);
    expect(r[2]).toBe(semana[2]);
    const inv = inversoMovimento(m);
    expect(paramsMovimento(inv)).toMatchObject({ p_dia: "2026-12-16", p_novo_dia: "2026-12-16", p_nova_pessoa: "p1", p_ambito: "dia" });
    expect(aplicarMovimento(r, inv)[0]).toMatchObject({ dia: "2026-12-16", pessoa_id: "p1" });
  });
  it("Toda a série: todas as instâncias da pessoa mudam horas e deslocam o dia", () => {
    const m = criarMovimento(semana[0]!, { dia: "2026-12-17", horaInicio: "09:00", horaFim: "17:00" }, "serie")!;
    const r = aplicarMovimento(semana, m);
    expect(r.slice(0, 2).map((b) => [b.dia, b.dia_original, b.hora_inicio, b.hora_fim])).toEqual([
      ["2026-12-17", "2026-12-17", "09:00", "17:00"], ["2026-12-18", "2026-12-18", "09:00", "17:00"],
    ]);
    const inv = inversoMovimento(m);
    expect(paramsMovimento(inv)).toEqual({
      p_tipo: "turno", p_ref: "t1", p_dia: "2026-12-17", p_novo_dia: "2026-12-16", p_nova_pessoa: null, p_ambito: "serie", p_hora_inicio: "08:00", p_hora_fim: "16:00",
    });
    expect(aplicarMovimento(r, inv).slice(0, 2).map((b) => [b.dia, b.hora_inicio])).toEqual([["2026-12-16", "08:00"], ["2026-12-17", "08:00"]]);
  });
  it("não-série: dia_original acompanha o dia", () => {
    const rev = bl({ tipo: "revisao", ref_id: "r", serie: false, hora_inicio: null, hora_fim: null });
    const m = criarMovimento(rev, { dia: "2026-12-19" }, "dia")!;
    expect(aplicarMovimento([rev], m)[0]).toMatchObject({ dia: "2026-12-19", dia_original: "2026-12-19" });
    expect(paramsMovimento(inversoMovimento(m))).toMatchObject({ p_dia: "2026-12-19", p_novo_dia: "2026-12-16" });
  });
});

describe("turnos vagos (pessoa_id null)", () => {
  it("só o turno pode ficar vago; um vago vai para uma pessoa se o servidor deixar mudar a pessoa", () => {
    expect(validarLargada(bl(), { pessoa_id: null, dia: "2026-12-16" })).toEqual({ ok: true });
    expect(validarLargada(bl({ tipo: "limpeza", hora_inicio: null, hora_fim: null }), { pessoa_id: null, dia: "2026-12-16" })).toEqual({ ok: false, motivo: "vago" });
    expect(validarLargada(bl({ pessoa_id: null }), { pessoa_id: "p2", dia: "2026-12-16" })).toEqual({ ok: true });
    expect(validarLargada(bl({ pessoa_id: null, pode_pessoa: false }), { pessoa_id: "p2", dia: "2026-12-16" })).toEqual({ ok: false, motivo: "pessoa" });
  });
  it("não contam na carga nem nas sobreposições", () => {
    const v1 = bl({ pessoa_id: null, ref_id: "v1" }), v2 = bl({ pessoa_id: null, ref_id: "v2", hora_inicio: "10:00", hora_fim: "12:00" });
    expect(sobreposicoes([v1, v2]).size).toBe(0);
    expect(cargaPorPessoaDia([v1, v2, bl()]).size).toBe(1);
  });
  it("vagar: p_vagar=true (série), otimista tira a pessoa e o desfazer volta a atribuir", () => {
    const b = bl();
    const m = criarMovimento(b, { pessoa: null, vagar: true }, "serie")!;
    expect(m).toMatchObject({ pessoa: "p1", novaPessoa: null, vagar: true, ambito: "serie" });
    expect(paramsMovimento(m)).toMatchObject({ p_nova_pessoa: null, p_vagar: true, p_ambito: "serie" });
    const depois = aplicarMovimento([b, bl({ dia: "2026-12-17", dia_original: "2026-12-17" })], m);
    expect(depois.every((x) => x.pessoa_id === null)).toBe(true);
    const inv = inversoMovimento(m);
    expect(inv).toMatchObject({ pessoa: null, novaPessoa: "p1" });
    expect(inv.vagar).toBeUndefined();
    expect(paramsMovimento(inv)).not.toHaveProperty("p_vagar");
    expect(aplicarMovimento(depois, inv).every((x) => x.pessoa_id === "p1")).toBe(true);
  });
  it("atribuir um vago: p_nova_pessoa, e o desfazer volta a vagar (só este dia)", () => {
    const v = bl({ pessoa_id: null });
    const m = criarMovimento(v, { pessoa: "p2" }, "dia")!;
    expect(paramsMovimento(m)).toMatchObject({ p_nova_pessoa: "p2", p_ambito: "dia" });
    expect(paramsMovimento(m)).not.toHaveProperty("p_vagar");
    expect(aplicarMovimento([v], m)[0]).toMatchObject({ pessoa_id: "p2", ajustado: true });
    const inv = inversoMovimento(m);
    expect(inv).toMatchObject({ pessoa: "p2", novaPessoa: null, vagar: true, ambito: "dia" });
    expect(paramsMovimento(inv)).toMatchObject({ p_vagar: true, p_nova_pessoa: null });
  });
  it("vagar um vago ou um bloco que não é turno não faz nada", () => {
    expect(criarMovimento(bl({ pessoa_id: null }), { vagar: true }, "dia")).toBeNull();
    expect(criarMovimento(bl({ tipo: "limpeza" }), { vagar: true }, "dia")).toBeNull();
  });
});
