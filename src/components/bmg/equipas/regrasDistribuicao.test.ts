// BMG-Services (18/12): as regras puras da distribuição de serviços (Equipas › Quadro e «Atribuir serviço»).
import { describe, expect, it } from "vitest";
import type { BlocoAgendaF4, HorarioDia } from "@/hooks/bmg/tiposF4";
import type { ServicoEquipa } from "@/hooks/bmg/tiposServicos";
import {
  afetaDoEdificio, agruparPorEdificio, alertasPessoa, aplicarAtribuicao, diaDeFolga, filtrarServicos, frequenciaCurta, inversoAtribuicao, previsaoSemana,
  proximaLimpezaNova, resumoSemana, textoAtribuicao, textoQuando, tiposNovos, turnoForaDoHorario, turnosSobrepostos, validarDestino,
} from "./regrasDistribuicao";

const serv = (p: Partial<ServicoEquipa>): ServicoEquipa => ({
  tipo: "limpeza", ref_id: "r1", edificio_id: "e1", edificio_nome: "República 50", organization_id: "clean", empresa_nome: "BMClean", titulo: "Hall",
  detalhe: null, pessoa_id: null, pessoa_nome: null, frequencia_dias: 7, dia_semana: null, hora_inicio: null, hora_fim: null, proxima: "2026-12-16",
  atraso: false, pode_atribuir: true, ...p,
});
const SEMANA = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
const HORARIO: HorarioDia[] = [1, 2, 3, 4, 5].map((d) => ({ dia_semana: d, hora_inicio: "08:00", hora_fim: "17:00", nao_trabalha: false }));

describe("destino de um serviço", () => {
  it("só pessoas da empresa da linha; largar no mesmo sítio não faz nada", () => {
    const s = serv({});
    expect(validarDestino(s, { pessoa_id: "p1", organization_id: "clean" })).toEqual({ ok: true });
    expect(validarDestino(s, { pessoa_id: "p2", organization_id: "m24" })).toEqual({ ok: false, motivo: "empresa" });
    expect(validarDestino(s, { pessoa_id: null })).toEqual({ ok: false, motivo: "mesmo" });
    expect(validarDestino(serv({ pessoa_id: "p1" }), { pessoa_id: "p1", organization_id: "clean" })).toEqual({ ok: false, motivo: "mesmo" });
  });
  it("sem pode_atribuir é fixo; sem editar na equipa recusa; turno pode voltar a «Por atribuir» (fica vago)", () => {
    expect(validarDestino(serv({ pode_atribuir: false }), { pessoa_id: "p1", organization_id: "clean" })).toEqual({ ok: false, motivo: "fixo" });
    expect(validarDestino(serv({}), { pessoa_id: "p1", organization_id: "clean", editar: false })).toEqual({ ok: false, motivo: "sem_permissao" });
    expect(validarDestino(serv({ tipo: "turno", pessoa_id: "p1" }), { pessoa_id: null })).toEqual({ ok: true });
  });
});

describe("atribuição otimista e desfazer", () => {
  it("muda só o serviço certo e o inverso repõe a pessoa anterior", () => {
    const l = [serv({ ref_id: "a" }), serv({ ref_id: "b", pessoa_id: "p9", pessoa_nome: "Rui" })];
    const n = aplicarAtribuicao(l, { tipo: "limpeza", ref: "a", pessoa: "p1", pessoaNome: "Ana" });
    expect(n[0]).toMatchObject({ pessoa_id: "p1", pessoa_nome: "Ana" });
    expect(n[1]).toBe(l[1]);
    expect(aplicarAtribuicao(n, { tipo: "limpeza", ref: "a", pessoa: null })[0]).toMatchObject({ pessoa_id: null, pessoa_nome: null });
    const f = { tipo: "limpeza" as const, ref: "b", titulo: "Hall", de: "p9", deNome: "Rui", para: "p1", paraNome: "Ana" };
    expect(inversoAtribuicao(f)).toEqual({ tipo: "limpeza", ref: "b", pessoa: "p9", pessoaNome: "Rui" });
    expect(textoAtribuicao(f)).toBe("«Hall» passa para Ana (era de Rui).");
    expect(textoAtribuicao({ ...f, tipo: "turno", para: null, paraNome: null })).toBe("«Hall» fica vago (era de Rui).");
  });
});

describe("filtros, grupos e afeta", () => {
  it("filtra por tipo/empresa/edifício/pesquisa (sem acentos) e agrupa por edifício, em atraso primeiro", () => {
    const l = [
      serv({ ref_id: "1", titulo: "Escadas" }), serv({ ref_id: "2", tipo: "turno", organization_id: "conc", titulo: "Portaria" }),
      serv({ ref_id: "3", edificio_id: "e2", edificio_nome: "Avenida 1", atraso: true, titulo: "Garagem" }), serv({ ref_id: "4", edificio_id: "e2", edificio_nome: "Avenida 1", titulo: "Átrio" }),
    ];
    expect(filtrarServicos(l, { tipo: "turno" }).map((s) => s.ref_id)).toEqual(["2"]);
    expect(filtrarServicos(l, { empresa: "clean", edificio: "e2" }).map((s) => s.ref_id)).toEqual(["3", "4"]);
    expect(filtrarServicos(l, { pesquisa: "atrio" }).map((s) => s.ref_id)).toEqual(["4"]);
    const g = agruparPorEdificio(l);
    expect(g.map((x) => x.edificio_nome)).toEqual(["Avenida 1", "República 50"]);
    expect(g[0]!.servicos.map((s) => s.ref_id)).toEqual(["3", "4"]);
    expect(g[1]!.servicos.map((s) => s.ref_id)).toEqual(["2", "1"]);
  });
  it("a afeta é por edifício e empresa", () => {
    const af = [{ edificio_id: "e1", organization_id: "clean", pessoa_id: "p1", funcao: "afeta" as const }, { edificio_id: "e1", organization_id: "clean", pessoa_id: "p2", funcao: "substituta" as const }];
    expect(afetaDoEdificio(af, "e1", "clean")).toBe("p1");
    expect(afetaDoEdificio(af, "e1", "clean", "substituta")).toBe("p2");
    expect(afetaDoEdificio(af, "e1", "conc")).toBeNull();
    expect(afetaDoEdificio(null, "e1", "clean")).toBeNull();
  });
  it("tipos novos pelo papel da empresa no edifício", () => {
    const ed = { organization_id: "gest", empresas: [{ org_id: "clean", papel: "limpeza" }, { org_id: "conc", papel: "concierge" }, { org_id: "old", papel: "limpeza", ativa: false }] };
    expect(tiposNovos(ed, "clean")).toEqual(["limpeza"]);
    expect(tiposNovos(ed, "conc")).toEqual(["turno"]);
    expect(tiposNovos(ed, "gest")).toEqual(["backlog"]);
    expect(tiposNovos(ed, "old")).toEqual([]);
  });
});

describe("textos", () => {
  it("frequência e quando", () => {
    expect(frequenciaCurta(1)).toBe("Diária");
    expect(frequenciaCurta(14)).toBe("Quinzenal");
    expect(frequenciaCurta(3)).toBe("A cada 3 dias");
    expect(textoQuando(serv({}))).toBe("Semanal · próxima 16/12");
    expect(textoQuando(serv({ tipo: "turno", dia_semana: 1, hora_inicio: "08:00", hora_fim: "16:00" }))).toBe("seg. 08:00–16:00");
    expect(textoQuando(serv({ tipo: "backlog", proxima: "2026-12-30" }))).toBe("prevista 30/12");
    expect(textoQuando(serv({ tipo: "ocorrencia", proxima: "2026-12-19" }))).toBe("aberta a 19/12"); // a data de abertura, não um prazo
  });
});

describe("pré-visualização da semana", () => {
  const base = { titulo: "x", frequencia_dias: null, dia_semana: null, hora_inicio: null, hora_fim: null, proxima: null };
  it("limpeza pela frequência a partir da próxima (mesmo se a próxima já passou)", () => {
    const p = previsaoSemana([{ ...base, chave: "l", tipo: "limpeza", frequencia_dias: 2, proxima: "2026-12-15" }], SEMANA);
    expect(p.map((d) => d.length)).toEqual([0, 1, 0, 1, 0, 1, 0]);
    const atras = previsaoSemana([{ ...base, chave: "l", tipo: "limpeza", frequencia_dias: 7, proxima: "2026-12-02" }], SEMANA);
    expect(atras.map((d) => d.length)).toEqual([0, 0, 1, 0, 0, 0, 0]);
    const diaria = previsaoSemana([{ ...base, chave: "l", tipo: "limpeza", frequencia_dias: 1, proxima: "2026-12-18" }], SEMANA);
    expect(diaria.map((d) => d.length)).toEqual([0, 0, 0, 0, 1, 1, 1]);
  });
  it("turno pelo dia da semana, dentro da validade; backlog na data", () => {
    const t = { ...base, chave: "t", tipo: "turno" as const, dia_semana: 3, hora_inicio: "20:00", hora_fim: "08:00" };
    const p = previsaoSemana([t], SEMANA);
    expect(p[2]).toEqual([{ chave: "t", tipo: "turno", titulo: "x", hora_inicio: "20:00", hora_fim: "08:00" }]);
    expect(previsaoSemana([{ ...t, valido_de: "2026-12-17" }], SEMANA).flat()).toEqual([]);
    expect(previsaoSemana([{ ...t, valido_ate: "2026-12-15" }], SEMANA).flat()).toEqual([]);
    expect(previsaoSemana([{ ...base, chave: "b", tipo: "backlog", proxima: "2026-12-20" }], SEMANA)[6]).toHaveLength(1);
    expect(previsaoSemana([{ ...base, chave: "b", tipo: "backlog", proxima: "2027-01-20" }], SEMANA).flat()).toEqual([]);
  });
  it("próxima de uma limpeza nova: última + frequência, ou hoje", () => {
    expect(proximaLimpezaNova("2026-12-10", 7, "2026-12-18")).toBe("2026-12-17");
    expect(proximaLimpezaNova(null, 7, "2026-12-18")).toBe("2026-12-18");
  });
});

describe("horário do RH e turnos", () => {
  it("fora do horário, a passar a meia-noite e em dia de folga; sem horário não se sabe", () => {
    expect(turnoForaDoHorario(HORARIO, { dia_semana: 1, hora_inicio: "09:00", hora_fim: "17:00" })).toBe(false);
    expect(turnoForaDoHorario(HORARIO, { dia_semana: 1, hora_inicio: "07:00", hora_fim: "15:00" })).toBe(true);
    expect(turnoForaDoHorario(HORARIO, { dia_semana: 6, hora_inicio: "09:00", hora_fim: "12:00" })).toBe(true);
    expect(turnoForaDoHorario(HORARIO, { dia_semana: 1, hora_inicio: "16:00", hora_fim: "02:00" })).toBe(true);
    const noite: HorarioDia[] = [{ dia_semana: 1, hora_inicio: "16:00", hora_fim: "24:00", nao_trabalha: false }, { dia_semana: 2, hora_inicio: "00:00", hora_fim: "08:00", nao_trabalha: false }];
    expect(turnoForaDoHorario(noite, { dia_semana: 1, hora_inicio: "16:00", hora_fim: "08:00" })).toBe(false);
    const partido: HorarioDia[] = [{ dia_semana: 1, hora_inicio: "08:00", hora_fim: "12:00", nao_trabalha: false }, { dia_semana: 1, hora_inicio: "12:00", hora_fim: "17:00", nao_trabalha: false }];
    expect(turnoForaDoHorario(partido, { dia_semana: 1, hora_inicio: "10:00", hora_fim: "15:00" })).toBe(false);
    expect(turnoForaDoHorario([], { dia_semana: 1, hora_inicio: "07:00", hora_fim: "15:00" })).toBeNull();
    expect(diaDeFolga(HORARIO, 6)).toBe(true);
    expect(diaDeFolga(HORARIO, 2)).toBe(false);
    expect(diaDeFolga(null, 6)).toBeNull();
  });
  it("turnos sobrepostos na semana (incluindo domingo à noite → segunda)", () => {
    const ex = [
      { chave: "a", dia_semana: 1, hora_inicio: "08:00", hora_fim: "16:00" },
      { chave: "b", dia_semana: 7, hora_inicio: "22:00", hora_fim: "06:00" },
    ];
    expect(turnosSobrepostos(ex, { dia_semana: 1, hora_inicio: "15:00", hora_fim: "20:00" }).map((t) => t.chave)).toEqual(["a"]);
    expect(turnosSobrepostos(ex, { dia_semana: 1, hora_inicio: "16:00", hora_fim: "20:00" })).toEqual([]);
    expect(turnosSobrepostos(ex, { dia_semana: 1, hora_inicio: "05:00", hora_fim: "07:00" }).map((t) => t.chave)).toEqual(["b"]);
    expect(turnosSobrepostos(ex, { chave: "a", dia_semana: 1, hora_inicio: "08:00", hora_fim: "16:00" })).toEqual([]);
  });
  it("avisos da pessoa: fora do horário e sobreposição (uma vez por par)", () => {
    const l = [
      serv({ tipo: "turno", ref_id: "t1", dia_semana: 1, hora_inicio: "08:00", hora_fim: "16:00" }),
      serv({ tipo: "turno", ref_id: "t2", dia_semana: 1, hora_inicio: "15:00", hora_fim: "18:00", edificio_nome: "Avenida 1" }),
      serv({ ref_id: "l1" }),
    ];
    const a = alertasPessoa(HORARIO, l);
    expect(a.filter((x) => x.tipo === "fora_horario")).toHaveLength(1);
    expect(a.filter((x) => x.tipo === "sobreposicao")).toHaveLength(1);
    expect(a[0]!.texto).toMatch(/Avenida 1/);
  });
});

describe("mini-agenda", () => {
  it("conta blocos, tipos e minutos de turno da pessoa por dia", () => {
    const b = (p: Partial<BlocoAgendaF4>): BlocoAgendaF4 => ({
      dia: "2026-12-14", pessoa_id: "p1", tipo: "limpeza", ref_id: "x", edificio_id: "e1", edificio_nome: "R", titulo: "t", detalhe: null, atraso: false, ordem: "0", ...p,
    });
    const r = resumoSemana([
      b({}), b({ tipo: "turno", ref_id: "y", hora_inicio: "08:00", hora_fim: "16:00" }), b({ dia: "2026-12-15", atraso: true }), b({ pessoa_id: "p2" }), b({ pessoa_id: null }),
    ], "p1", SEMANA);
    expect(r[0]).toEqual({ dia: "2026-12-14", n: 2, tipos: ["limpeza", "turno"], minutos: 480, atraso: false });
    expect(r[1]).toMatchObject({ n: 1, atraso: true });
    expect(r[2]!.n).toBe(0);
  });
});
