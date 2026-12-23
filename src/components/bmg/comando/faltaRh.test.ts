// Que períodos vão para o RH e o que se diz quando o RH recusa.
import { describe, expect, it } from "vitest";
import { dividir, erroDosPeriodos, periodosParaRh, recusaDoRh } from "./faltaRh";
import type { PessoaComando } from "./regrasComando";

const dia = (dia_semana: number, hora_inicio: string, hora_fim: string) => ({ dia_semana, hora_inicio, hora_fim, nao_trabalha: false });
const ana = (horario: PessoaComando["horario"]) => ({ pessoa_id: "ana", horario });
// 2026-12-25 é sexta-feira
const f = { pessoa_id: "ana", de: "2026-12-25", ate: "2026-12-28" };

describe("falta para o RH", () => {
  it("um registo por período do horário, sem folgas nem dias que o RH já tem", () => {
    const h = [dia(5, "08:00", "12:00"), dia(5, "13:00", "17:00"), dia(1, "08:00", "17:00")];
    expect(periodosParaRh(ana(h), f, []).linhas).toEqual([
      { dia: "2026-12-25", inicio: "08:00", fim: "12:00" }, { dia: "2026-12-25", inicio: "13:00", fim: "17:00" }, { dia: "2026-12-28", inicio: "08:00", fim: "17:00" }]);
    expect(periodosParaRh(ana(h), f, [{ pessoa_id: "ana", dia: "2026-12-25", fraccao: 1 }, { pessoa_id: "rui", dia: "2026-12-28", fraccao: 1 }]).linhas.map((x) => x.dia)).toEqual(["2026-12-28"]);
  });
  it("sem horário pede as horas; ao fim de semana só se for o próprio dia", () => {
    const r = periodosParaRh(ana([]), f, []);
    expect(r.semHorario).toBe(true);
    expect(r.linhas).toEqual([{ dia: "2026-12-25", inicio: "", fim: "" }, { dia: "2026-12-28", inicio: "", fim: "" }]);
    expect(periodosParaRh(ana([]), { ...f, de: "2026-12-26", ate: "2026-12-26" }, []).linhas).toHaveLength(1);
  });
  it("passar da meia-noite dá dois registos, um em cada dia", () => {
    expect(periodosParaRh(ana([dia(5, "22:00", "06:00")]), f, []).linhas).toEqual([{ dia: "2026-12-25", inicio: "22:00", fim: "06:00" }]);
    expect(dividir({ dia: "2026-12-31", inicio: "22:00", fim: "06:00" })).toEqual([{ dia: "2026-12-31", inicio: "22:00", fim: "23:59" }, { dia: "2027-01-01", inicio: "00:00", fim: "06:00" }]);
    expect(dividir({ dia: "2026-12-25", inicio: "16:00", fim: "00:00" })).toHaveLength(1);
    expect(dividir({ dia: "2026-12-25", inicio: "08:00", fim: "17:00" })).toHaveLength(1);
  });
  it("não deixa gravar sem dias, horas ou motivo, e traduz as recusas", () => {
    const l = { dia: "2026-12-25", inicio: "08:00", fim: "17:00" };
    expect(erroDosPeriodos([], "doenca")).toContain("um dia");
    expect(erroDosPeriodos([{ ...l, fim: "" }], "doenca")).toContain("horas");
    expect(erroDosPeriodos([{ ...l, fim: "08:00" }], "doenca")).toContain("diferente");
    expect(erroDosPeriodos([l], "")).toContain("motivo");
    expect(erroDosPeriodos([l], "doenca")).toBeNull();
    expect(recusaDoRh("falta_cruza_realizado: o periodo em falta 08:00")).toContain("horas trabalhadas");
    expect(recusaDoRh("erro qualquer")).toBe("o RH não aceitou o registo");
  });
});
