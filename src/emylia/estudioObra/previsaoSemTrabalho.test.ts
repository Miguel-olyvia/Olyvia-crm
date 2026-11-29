// 29/11 (1050 Schroeder no dia 1, nada feito: «fim provável sex, 10 dez · 178 dias úteis depois do contrato»): sem trabalho feito, ou
// com pouco, a previsão não extrapola um ritmo; o fim segue o plano, mais os dias de atraso reais.
import { describe, expect, it } from "vitest";
import type { Plano, Tarefa } from "../motor";
import { diasDeAtraso, previsao } from "./previsaoObra";

const T = (nome: string, dia: number, dur: number, extra: Partial<Tarefa> = {}): Tarefa => ({ nome, svcs: [], dia, dur, sk: "x", h: dur * 8, tec: null, fase: 1, ...extra });
const plano = (tasks: Tarefa[], dia = 0): Plano => ({ tasks, estado: "em curso", dia, origem: "orcamento", inicio: "2026-11-28" });
/** como a 1050: 91 dias úteis em tarefas seguidas, a primeira de 4 dias a começar no dia 0 */
const obra91 = () => [T("Demolição", 0, 4), ...Array.from({ length: 29 }, (_, i) => T(`T${i}`, 4 + i * 3, 3))];

describe("o fim provável sem trabalho feito", () => {
  it("no dia 1, nada feito: o fim é o do plano, no ritmo, com confiança baixa (antes: 259 dias para um plano de 91)", () => {
    const r = previsao(plano(obra91(), 0));
    expect(r.fimPlano).toBe(91);
    expect(r.fimProvavel).toBe(91);
    expect(r.ritmo).toBe(1);
    expect(r.confianca).toBe("baixa");
  });
  it("no dia 6, nada feito: 5 dias de atraso, não o plano todo esticado", () => {
    const p = plano(obra91(), 5);
    expect(diasDeAtraso(p, 5, 0)).toBe(5);
    const r = previsao(p);
    expect(r.fimProvavel).toBe(96);
    expect(r.ritmo).toBeLessThan(1);
  });
  it("com metade da demolição feita no dia 4: atrasa os dias que o feito está atrás do plano", () => {
    // 16 h feitas = o que o plano tinha no início do dia 2; hoje é o dia 3: 1 dia de atraso
    const p = plano([T("Demolição", 0, 4, { exec: { estado: "em curso", horas: 16, fotos: [] } }), ...obra91().slice(1)], 3);
    expect(previsao(p).fimProvavel).toBe(92);
  });
  it("antes do trabalho previsto começar, não há atraso", () => {
    const p = plano([T("Pintura", 5, 4), T("Limpeza", 9, 1)], 3);
    expect(diasDeAtraso(p, 3, 0)).toBe(0);
    expect(previsao(p).fimProvavel).toBe(previsao(p).fimPlano);
  });
  it("com muito feito, o ritmo real volta a contar (atrás, mais tarde)", () => {
    // 3 de 4 tarefas acabadas no dia 11, com a 4.ª já a dever um dia: confiança alta, ritmo abaixo de 1
    const val = { estado: "validada" as const, horas: 24, fotos: [], envios: [{ q: "", dia: 8, quem: "x", k: "feita" as const, horas: 24 }] };
    const p = plano([T("A", 0, 3, { exec: val }), T("B", 3, 3, { exec: val }), T("C", 6, 3, { exec: val }), T("D", 9, 3)], 10);
    const r = previsao(p);
    expect(r.confianca).toBe("alta");
    expect(r.ritmo).toBeLessThan(1);
    expect(r.fimProvavel).toBeGreaterThan(r.fimPlano);
  });
});
