// BMLar Beta (21/12/2026): o edifício vivo (fase C): a hora real, as queixas das salas e o técnico.
import { describe, expect, it } from "vitest";
import type { PisoC, SalaC } from "../regrasConstrucao";
import { ficaNaSala, horaDeLisboa, momentoDoEdificio, percursoDoTecnico, progressoDaTarefa, queixasDoPiso, tudoEmDia } from "../regrasVivo";

const sala = (id: string, x: number, extra: Partial<SalaC> = {}): SalaC => ({ id, nome: id, x, z: 0, larg: 5, prof: 4, chao: "madeira", ativoId: null, ...extra });
const piso = (extra: Partial<PisoC> = {}): PisoC => ({ nivel: 0, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });

describe("edifício vivo", () => {
  it("lê a hora de Lisboa (inverno UTC+0, verão UTC+1)", () => {
    expect(horaDeLisboa(new Date("2026-12-21T14:32:00Z"))).toMatchObject({ texto: "14:32", dia: 1, mes: 12 });
    expect(horaDeLisboa(new Date("2026-07-15T14:32:00Z"))).toMatchObject({ texto: "15:32", dia: 3, mes: 7 });
  });
  it("segue o horário e o sol: aberto de dia, almoço, fechado de noite e ao fim de semana", () => {
    expect(momentoDoEdificio(new Date("2026-12-21T10:00:00Z"))).toMatchObject({ aberto: true, noite: false, ocupacao: "cheio", texto: "Aberto" });
    expect(momentoDoEdificio(new Date("2026-12-21T13:30:00Z"))).toMatchObject({ ocupacao: "almoco" });
    // 18h de dezembro: ainda aberto, mas já é noite
    expect(momentoDoEdificio(new Date("2026-12-21T18:00:00Z"))).toMatchObject({ aberto: true, noite: true });
    expect(momentoDoEdificio(new Date("2026-12-21T22:10:00Z"))).toMatchObject({ aberto: false, noite: true, ocupacao: "vazio", texto: "Fechado" });
    expect(momentoDoEdificio(new Date("2026-12-22T06:30:00Z"))).toMatchObject({ aberto: false, texto: "Fechado: abre às 8:00" });
    expect(momentoDoEdificio(new Date("2026-12-26T11:00:00Z"))).toMatchObject({ aberto: false, ocupacao: "vazio" }); // sábado
    expect([0, 1, 2].map((i) => ficaNaSala(i, "almoco"))).toEqual([true, false, false]);
    expect(ficaNaSala(0, "vazio")).toBe(false);
  });
  it("uma sala com a climatização avariada queixa-se de calor; outra avaria é só avaria; resolvida, deixa de se queixar", () => {
    const p = piso({ salas: [sala("a", 0, { ativoId: "esp-a" }), sala("b", 6)] });
    const q = queixasDoPiso(p, [
      { id: "1", forma: "avac", espacoId: "esp-a", problema: true },
      { id: "2", forma: "quadro", espacoId: null, x: 7, z: 2, problema: true },
      { id: "3", forma: "extintor", espacoId: null, x: 1, z: 1, problema: false },
    ]);
    expect(q.get("a")).toBe("calor");
    expect(q.get("b")).toBe("avaria");
    expect(queixasDoPiso(p, [{ id: "1", forma: "avac", espacoId: "esp-a", problema: false }]).size).toBe(0);
  });
  it("corações só com tudo em dia", () => {
    expect(tudoEmDia({ ativos: 4, amarelos: 0, vermelhos: 0, problemasAbertos: 0 })).toBe(true);
    expect(tudoEmDia({ ativos: 4, amarelos: 1, vermelhos: 0, problemasAbertos: 0 })).toBe(false);
    expect(tudoEmDia({ ativos: 0, amarelos: 0, vermelhos: 0, problemasAbertos: 0 })).toBe(false);
    expect(tudoEmDia(null)).toBe(false);
  });
  it("o técnico entra pela porta e para à frente do equipamento, dentro da sala", () => {
    const s = sala("a", 0);
    const p = piso({ salas: [s], aberturas: [{ id: "p", tipo: "porta", x: 2.5, z: 0 }] });
    const { caminho } = percursoDoTecnico(p, { x: 4.6, z: 3.6 });
    expect(caminho[0]!.z).toBeLessThan(0); // de fora
    expect(caminho[1]).toEqual({ x: 2.5, z: 0 }); // pela porta
    const fim = caminho[caminho.length - 1]!;
    expect(fim.x).toBeGreaterThan(0.29); expect(fim.x).toBeLessThan(4.71);
    expect(fim.z).toBeGreaterThan(0.29); expect(fim.z).toBeLessThan(3.71);
    expect(Math.hypot(fim.x - 4.6, fim.z - 3.6)).toBeLessThan(1);
  });
  it("a barra enche com o tempo e só chega ao fim quando a tarefa fica concluída", () => {
    const ag = new Date("2026-12-21T10:30:00Z");
    expect(progressoDaTarefa("2026-12-21T10:00:00Z", 60, ag, false)).toBeCloseTo(0.5);
    expect(progressoDaTarefa("2026-12-21T08:00:00Z", 60, ag, false)).toBe(0.95);
    expect(progressoDaTarefa(null, 60, ag, false)).toBe(0);
    expect(progressoDaTarefa("2026-12-21T10:25:00Z", 60, ag, true)).toBe(1);
  });
});
