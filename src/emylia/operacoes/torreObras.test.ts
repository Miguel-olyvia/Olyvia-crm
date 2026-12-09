// 9/12: as contas da torre de controlo das obras (torreObras.ts).
import { describe, expect, it } from "vitest";
import type { Plano, Tarefa } from "../motor";
import {
  contarFiltros, dataDoDiaOuEstimada, eixoDoCalendario, ordenarObras, passaNoFiltro, resumoDaObra, segmento, type ExtrasObra,
} from "./torreObras";

const T = (nome: string, dia: number, dur: number, extra: Partial<Tarefa> = {}): Tarefa => ({ nome, svcs: [], dia, dur, sk: "x", h: dur * 8, tec: null, fase: 1, ...extra });
const plano = (tasks: Tarefa[], estado: Plano["estado"] = "em curso", dia = 0): Plano => ({ tasks, estado, dia, origem: "orcamento", inicio: "2026-12-07" });
const X = (x: Partial<ExtrasObra> = {}): ExtrasObra => ({ pedem: 0, comPrazo: 0, conflitos: 0, faltaMat: false, pago: true, faltaArrancar: [], ...x });
const HOJE = new Date(2026, 11, 9); // quarta, 9 dez

describe("o resumo da obra", () => {
  it("em curso no dia 2: fase e tarefa de hoje, início e fim pelo calendário de dias úteis", () => {
    const p = plano([T("Demolição e remoção", 0, 2), T("Canalização", 2, 3, { fase: 2, nomeObra: "Canalização WC" })], "em curso", 2);
    const r = resumoDaObra(p, X(), HOJE);
    expect(r.grupo).toBe("curso");
    expect(r.fase).toBe(2);
    expect(r.tarefaHoje).toBe("Canalização WC");
    expect(r.inicio).toEqual(new Date(2026, 11, 7));
    // 5 dias úteis desde seg 7, sem o feriado de 8 de dezembro: 7, 9, 10, 11 e 14; o fim (exclusivo) é ter 15
    expect(r.fim).toEqual(new Date(2026, 11, 15));
    expect(r.marco).toBe("Dia 3 de 5");
    expect(r.acao).toBe(false);
  });
  it("atrasada: nada feito no dia 3 de uma demolição de 2 dias dá atraso e o fim provável a seguir ao do plano", () => {
    const p = plano([T("Demolição", 0, 2), T("Pintura", 2, 3)], "em curso", 3);
    const r = resumoDaObra(p, X(), HOJE);
    expect(r.atraso).toBeGreaterThan(0);
    expect(r.fimProv.getTime()).toBeGreaterThan(r.fim.getTime());
    expect(r.esperado).toBeGreaterThan(r.progresso);
  });
  it("o plano esticado face ao orçamento conta como atraso, menos o que o gestor deu como certo (9/12, obras do Infraspeak)", () => {
    const tarefas = [T("Demolição", 0, 2, { exec: { estado: "feita" } as Tarefa["exec"] }), T("Pintura", 2, 20)];
    const p = { ...plano(tarefas, "em curso", 5), base: [{ dia: 0, dur: 2 }, { dia: 2, dur: 3 }] } as Plano;
    // o que a previsão já dava (sem orçamento para comparar) mais os 17 dias que o plano andou face ao orçamento
    const soPrevisao = resumoDaObra({ ...p, base: undefined }, X(), HOJE).atraso;
    expect(resumoDaObra(p, X(), HOJE).atraso).toBe(soPrevisao + 17);
    expect(passaNoFiltro(resumoDaObra(p, X(), HOJE), "atrasadas")).toBe(true);
    const aceite = { ...p, fimAceite: { dias: 17, quem: "Gestor", q: "hoje" } } as Plano;
    expect(resumoDaObra(aceite, X(), HOJE).atraso).toBe(soPrevisao);
  });
  it("por validar é ação de quem gere e sobe a urgência", () => {
    const feita = { estado: "feita" as const, horas: 16, fotos: [] };
    const p = plano([T("Demolição", 0, 2, { exec: feita }), T("Pintura", 2, 3)], "em curso", 2);
    const r = resumoDaObra(p, X({ pedem: 2 }), HOJE);
    expect(r.porValidar).toBe(1);
    expect(r.marco).toBe("Validar 1 tarefa");
    expect(r.acao).toBe(true);
    expect(r.urgencia).toBeGreaterThanOrEqual(2 * 3 + 2 + 1);
  });
  it("antes de arrancar: o que falta (sem o plano) ou arrancar a obra", () => {
    const p = plano([T("Demolição", 0, 2)], "aprovado");
    expect(resumoDaObra(p, X({ faltaArrancar: ["o plano aprovado", "os materiais"] }), HOJE).marco).toBe("Para arrancar falta os materiais");
    const r = resumoDaObra(p, X(), HOJE);
    expect(r.marco).toBe("Arrancar a obra a 7 dez");
    expect(r.acao).toBe(true);
    expect(resumoDaObra(plano([T("A", 0, 1)], "por aprovar"), X({ pago: false }), HOJE).marco).toBe("À espera do pagamento do sinal");
  });
  it("concluída: sem urgência nem material por chegar", () => {
    const r = resumoDaObra(plano([T("A", 0, 1)], "concluída"), X({ faltaMat: true, pedem: 3, auto: "assinado" }), HOJE);
    expect(r.grupo).toBe("concluida");
    expect(r.urgencia).toBe(0);
    expect(r.faltaMat).toBe(false);
    expect(r.marco).toBe("Recebida pelo cliente");
  });
  it("planos sem calendário: a data estima-se a partir de hoje", () => {
    const p: Plano = { tasks: [T("A", 0, 10)], estado: "em curso", dia: 5 };
    expect(dataDoDiaOuEstimada(p, 5, HOJE)).toEqual(HOJE);
    expect(dataDoDiaOuEstimada(p, 10, HOJE)).toEqual(new Date(2026, 11, 16));
  });
});

describe("os números e a ordem", () => {
  const curso = resumoDaObra(plano([T("A", 0, 3)], "em curso", 0), X({ pedem: 2, faltaMat: true }), HOJE);
  const atrasada = resumoDaObra(plano([T("A", 0, 2), T("B", 2, 40)], "em curso", 4), X(), HOJE);
  const arrancar = resumoDaObra(plano([T("A", 0, 3)], "aprovado"), X(), HOJE);
  const feita = resumoDaObra(plano([T("A", 0, 3)], "concluída"), X(), HOJE);
  it("cada número conta as suas obras", () => {
    const c = contarFiltros([curso, atrasada, arrancar, feita], HOJE);
    expect(c).toMatchObject({ ativas: 3, curso: 2, decisao: 1, decisoes: 2, atrasadas: 1, material: 1, arrancar: 1, concluidas: 1 });
    expect(passaNoFiltro(curso, "acabam", HOJE)).toBe(true);
    expect(passaNoFiltro(atrasada, "acabam", HOJE)).toBe(false);
  });
  it("atenção primeiro; as concluídas no fim", () => {
    const L = [{ nome: "Zé", r: feita }, { nome: "Ana", r: arrancar }, { nome: "Rui", r: curso }];
    expect(ordenarObras(L, "atencao").map((x) => x.nome)).toEqual(["Rui", "Ana", "Zé"]);
    expect(ordenarObras(L, "nome").map((x) => x.nome)).toEqual(["Ana", "Rui", "Zé"]);
  });
});

describe("o eixo do calendário", () => {
  const e = eixoDoCalendario(HOJE, 2, 16);
  it("vai de 2 semanas antes a 16 depois, com hoje, os meses e as segundas", () => {
    expect(e.dias).toBe(126);
    expect(e.hoje).toBeCloseTo(14 / 126);
    expect(e.meses[0].rot).toBe("nov 2026");
    expect(e.meses.map((m) => m.rot)).toContain("jan 2027");
    expect(e.semanas.every((s) => s.x >= 0 && s.x <= 1)).toBe(true);
    expect(e.semanas.length).toBe(18);
  });
  it("corta os segmentos ao eixo e diz se continuam", () => {
    expect(segmento(e, new Date(2026, 0, 1), new Date(2026, 1, 1))).toBeNull();
    const s = segmento(e, new Date(2026, 10, 1), new Date(2026, 11, 20))!;
    expect(s.x).toBe(0);
    expect(s.antes).toBe(true);
    expect(s.depois).toBe(false);
    const t = segmento(e, new Date(2027, 2, 1), new Date(2027, 5, 1))!;
    expect(t.depois).toBe(true);
    expect(t.x + t.w).toBeCloseTo(1);
  });
});
