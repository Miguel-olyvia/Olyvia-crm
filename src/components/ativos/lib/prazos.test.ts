// P3: os prazos de um ativo (revisão, inspeção, seguro, calibração): um histórico em que só se acrescenta. A data do próximo prazo calcula-se
// pela periodicidade se não vier escrita (a mesma conta da base: dia do mês mantido, ou o último dia do mês quando o mês é mais curto).
import { describe, expect, it } from "vitest";
import { TIPOS_PRAZO, argumentosDoPrazo, estadoDoPrazo, proximoCalculado, validarPrazo, type CamposPrazo } from "./prazos";

const HOJE = "2026-06-15";
const base: CamposPrazo = { tipo: "revisao", feitoEm: "2026-06-01", proximoEm: "", periodicidade: "", horimetro: "", fornecedorId: "", nota: "" };

describe("os tipos", () => {
  it("são os quatro do plano", () => {
    expect([...TIPOS_PRAZO]).toEqual(["revisao", "inspecao", "seguro", "calibracao"]);
  });
});

describe("proximoCalculado", () => {
  it("soma os meses mantendo o dia, e fica no último dia do mês quando o mês seguinte é mais curto", () => {
    expect(proximoCalculado("2026-06-01", 12)).toBe("2027-06-01");
    expect(proximoCalculado("2026-01-31", 1)).toBe("2026-02-28");
    expect(proximoCalculado("2024-01-31", 1)).toBe("2024-02-29");
    expect(proximoCalculado("2026-11-30", 3)).toBe("2027-02-28");
  });
  it("sem data ou sem meses, null", () => {
    expect(proximoCalculado("", 12)).toBeNull();
    expect(proximoCalculado("2026-06-01", 0)).toBeNull();
    expect(proximoCalculado("2026-02-30", 3)).toBeNull();
  });
});

describe("validarPrazo", () => {
  it("o mínimo é um tipo e uma data (a feita ou a próxima)", () => {
    expect(validarPrazo(base, "pessoa", HOJE)).toEqual({});
    expect(validarPrazo({ ...base, tipo: "" }, "pessoa", HOJE).tipo).toBe("ativos.val.prazoTipo");
    expect(validarPrazo({ ...base, feitoEm: "", proximoEm: "" }, "pessoa", HOJE).feitoEm).toBe("ativos.val.prazoData");
    expect(validarPrazo({ ...base, feitoEm: "", proximoEm: "2026-12-01" }, "pessoa", HOJE)).toEqual({});
  });

  it("a data feita não é futura; o próximo prazo nunca é antes do feito; as datas são reais e entre 2000 e 2100", () => {
    expect(validarPrazo({ ...base, feitoEm: "2026-06-16" }, "pessoa", HOJE).feitoEm).toBe("ativos.val.prazoFeito");
    expect(validarPrazo({ ...base, proximoEm: "2026-05-31" }, "pessoa", HOJE).proximoEm).toBe("ativos.val.prazoProximo");
    expect(validarPrazo({ ...base, proximoEm: "2026-02-30" }, "pessoa", HOJE).proximoEm).toBe("ativos.val.prazoProximo");
    expect(validarPrazo({ ...base, proximoEm: "2101-01-01" }, "pessoa", HOJE).proximoEm).toBe("ativos.val.prazoProximo");
  });

  it("a periodicidade é um inteiro de 1 a 120 meses", () => {
    expect(validarPrazo({ ...base, periodicidade: "12" }, "pessoa", HOJE)).toEqual({});
    for (const mau of ["0", "121", "1,5", "abc"]) expect(validarPrazo({ ...base, periodicidade: mau }, "pessoa", HOJE).periodicidade, mau).toBe("ativos.val.prazoPeriodicidade");
  });

  it("o horímetro só em serviço, >= 0 com uma casa decimal; a nota até 500", () => {
    expect(validarPrazo({ ...base, horimetro: "1234,5" }, "servico", HOJE)).toEqual({});
    expect(validarPrazo({ ...base, horimetro: "-1" }, "servico", HOJE).horimetro).toBe("ativos.val.horimetro");
    expect(validarPrazo({ ...base, horimetro: "12,34" }, "servico", HOJE).horimetro).toBe("ativos.val.horimetro");
    expect(validarPrazo({ ...base, horimetro: "10" }, "pessoa", HOJE).horimetro).toBe("ativos.val.prazoHorimetroSoServico");
    expect(validarPrazo({ ...base, nota: "x".repeat(501) }, "pessoa", HOJE).nota).toBe("ativos.val.prazoNota");
  });
});

describe("argumentosDoPrazo", () => {
  it("os p_* da RPC; vazio vai a null e os números como números", () => {
    expect(argumentosDoPrazo({ ...base, proximoEm: "2027-06-01", periodicidade: "12", horimetro: "10,5", fornecedorId: "f1", nota: " Feita na oficina " })).toEqual({
      p_tipo: "revisao", p_feito_em: "2026-06-01", p_proximo_em: "2027-06-01", p_periodicidade_meses: 12, p_horimetro: 10.5, p_fornecedor_id: "f1", p_nota: "Feita na oficina",
    });
    expect(argumentosDoPrazo(base)).toEqual({
      p_tipo: "revisao", p_feito_em: "2026-06-01", p_proximo_em: null, p_periodicidade_meses: null, p_horimetro: null, p_fornecedor_id: null, p_nota: null,
    });
  });
});

describe("estadoDoPrazo", () => {
  it("vencido, a vencer em 30 dias, em dia, ou sem data", () => {
    expect(estadoDoPrazo("2026-06-14", HOJE)).toBe("vencido");
    expect(estadoDoPrazo("2026-06-15", HOJE)).toBe("a_vencer");
    expect(estadoDoPrazo("2026-07-15", HOJE)).toBe("a_vencer");
    expect(estadoDoPrazo("2026-07-16", HOJE)).toBe("em_dia");
    expect(estadoDoPrazo(null, HOJE)).toBe("sem_data");
  });
});
