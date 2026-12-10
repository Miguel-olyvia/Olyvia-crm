// 10/12 (Rúben: «todas estas obras têm durações de montagem longuíssimas e erradas»): as obras do Infraspeak ainda abertas tinham a
// última tarefa esticada até hoje. Com a duração do orçamento e a tarefa pausada, o dia de hoje pára no último dia do plano (diaReal) e
// o Estúdio dizia «no prazo». Com o relógio real, os dias para lá do fim contam: fim provável, cabeçalho e dia da obra.
import { afterEach, describe, expect, it } from "vitest";
import { definirRelogioReal, diaReal, type Plano, type Tarefa } from "../motor";
import { diasAlemDoFim, previsao } from "./previsaoObra";

const T = (nome: string, dia: number, dur: number, extra: Partial<Tarefa> = {}): Tarefa => ({ nome, svcs: [], dia, dur, sk: "x", h: dur * 8, tec: null, fase: 1, ...extra });
const feita = { estado: "feita" as const, horas: 8, fotos: [] as string[] };
/** 5 dias úteis a começar a 2 fev 2026 (segunda): acaba a 6 fev */
const plano = (ultima: Partial<Tarefa>): Plano => ({
  tasks: [T("Demolição", 0, 1, { exec: feita }), T("Canalização", 1, 2, { exec: feita }), T("Revestimentos", 3, 1, { exec: feita }), T("Montagem de louças", 4, 1, ultima)],
  estado: "em curso", dia: 4, origem: "orcamento", inicio: "2026-02-02",
});
const pausada = { exec: { estado: "em curso" as const, horas: 0, fotos: [] as string[], pausa: { q: "10 dez 2026", motivo: "Aberta no Infraspeak" } } };
const HOJE = new Date(2026, 1, 13); // sexta 13 fev: 5 dias úteis depois do fim (9 a 13 fev)

afterEach(() => definirRelogioReal(false));

describe("obra que passou do fim do plano", () => {
  it("o dia real fica no último dia do plano e o atraso conta os dias úteis para lá", () => {
    expect(diaReal(plano(pausada), HOJE)).toEqual({ dia: 4, atraso: 5 });
  });
  it("com o relógio real e a montagem pausada: 5 dias úteis além do fim, e o fim provável é hoje", () => {
    definirRelogioReal(true);
    const p = plano(pausada);
    expect(diasAlemDoFim(p, HOJE)).toBe(5);
  });
  it("com tudo feito (só falta validar) não conta atraso", () => {
    definirRelogioReal(true);
    expect(diasAlemDoFim(plano({ exec: feita }), HOJE)).toBe(0);
  });
  it("sem o relógio real (protótipo, simulação) não muda nada", () => {
    const p = plano(pausada);
    expect(diasAlemDoFim(p, HOJE)).toBe(0);
    expect(previsao(p).alem).toBe(0);
  });
  it("antes do fim do plano não há dias além", () => {
    definirRelogioReal(true);
    expect(diasAlemDoFim(plano(pausada), new Date(2026, 1, 5))).toBe(0);
  });
  it("a previsão com dias além: fim provável no fim do plano mais esses dias, confiança baixa e sem intervalo", () => {
    definirRelogioReal(true);
    const p = plano(pausada);
    const n = diasAlemDoFim(p);
    const r = previsao(p);
    expect(r.alem).toBe(n);
    expect(r.alem).toBeGreaterThan(200); // hoje (o relógio de verdade) está muito depois de fevereiro
    expect(r.fimProvavel).toBe(r.fimPlano + n);
    expect(r.confianca).toBe("baixa");
    expect(r.de).toBe(r.ate);
  });
});
