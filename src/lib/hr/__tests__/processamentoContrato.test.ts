/**
 * O valor da hora pelo contrato (artigo 271.o do Codigo do Trabalho), as faltas de um mes inteiro, quem entra ou sai a meio e as horas
 * extra com duas percentagens. Os valores do primeiro caso sao os do ensaio de 29/12/2026 na BM24, que dava 54,17 EUR por hora.
 */
import { describe, expect, it } from "vitest";
import { calcularProcessamentoPessoa, type EntradaProcessamentoPessoa, type RegraParaCalculo } from "@/lib/hr/processamentoTotais";
import { contratoNoPeriodo, type VinculoLido } from "@/lib/hr/vinculosDoMes";
import type { HrCodigoProcessamento } from "@/types/hr";

const REGRA: RegraParaCalculo = {
  subsidio_limite_min: null, subsidio_valor_hora: null, subsidio_valor_dia: 0,
  he_pct_dia_util: 50, he_pct_dia_util_seguintes: 75, he_pct_feriado: 100, he_pct_descanso: 100, iht_pct: 25, noturnas: [],
};
const codigo = (origem: HrCodigoProcessamento["origem_automatica"]): HrCodigoProcessamento => ({
  id: String(origem), organization_id: "org", codigo: "HE", nome: "HE", descricao: null, activo: true, modo_calculo: "percentagem_hora_normal",
  percentagem: null, valor_fixo: null, origem_automatica: origem, created_at: "", updated_at: "",
});
const falta = (data: string, minutos: number) => ({
  data, minutos, estado: "activa" as const, justificacao_estado: "sem_justificacao" as const, remunerada: false, motivo_codigo: "outro" as const,
});
function calcular(extra: Partial<EntradaProcessamentoPessoa> = {}, totais: Partial<EntradaProcessamentoPessoa["totais"]> = {}) {
  return calcularProcessamentoPessoa({
    totais: {
      planeadoMinutos: 176 * 60, realizadoMinutos: 176 * 60, minutosExtraNormal: 0, minutosFeriadoTrabalhado: 0, minutosDescansoTrabalhado: 0,
      horasExtraNoturnasMinutos: 0, minutosAusenciaRemunerada: 0, faltas: [], diasFeriadoTrabalhados: 0, diasDescansoTrabalhado: 0, ...totais,
    },
    minutosPorDia: [], minutosNoturnosPorFaixa: [], regra: REGRA, direitoIht: false, codigos: [], lancamentos: [], horasSemanais: 40,
    retribuicao: { valorBase: 1200, periodicidade: "mensal", duodecimosPct: 50 },
    ...extra,
  });
}
const dias = (n: number, minutos = 480) => Array.from({ length: n }, (_, i) => falta(`2026-12-${String(i + 1).padStart(2, "0")}`, minutos));

describe("valor da hora pelo contrato", () => {
  it("1200 EUR e 40 h por semana: 6,92 EUR, mesmo com o horario so em parte preenchido e com duodecimos", () => {
    const r = calcular({}, { planeadoMinutos: 24 * 60, faltas: [falta("2026-12-28", 240)] });
    expect(r.valorHoraReal).toBeCloseTo(6.9231, 4);
    expect(r.descontoFaltas).toBe(27.69);
    expect(r.horasSemanaisUsadas).toBe(40);
  });
  it("o mesmo valor em meses com mais ou menos dias uteis, e sem horas planeadas", () => {
    for (const horas of [0, 160, 176, 184]) expect(calcular({}, { planeadoMinutos: horas * 60 }).valorHoraReal).toBeCloseTo(6.9231, 4);
  });
  it("sem horas no contrato: fica a conta antiga, com aviso; sem contratos lidos (ecra antigo): sem aviso", () => {
    const sem = calcular({ horasSemanais: null });
    expect(sem.valorHoraReal).toBeCloseTo(1300 / 176, 6);
    expect(sem.avisos).toContain("sem_horas_de_contrato");
    expect(calcular({ horasSemanais: undefined }).avisos).not.toContain("sem_horas_de_contrato");
  });
  it("quem ganha a hora desconta o valor da hora que tem escrito", () => {
    const r = calcular({ retribuicao: { valorBase: 8, periodicidade: "hora", duodecimosPct: 0 } }, { faltas: [falta("2026-12-01", 120)] });
    expect(r.valorHoraReal).toBe(8);
    expect(r.descontoFaltas).toBe(16);
  });
});

describe("faltar ao mes inteiro", () => {
  it.each([20, 22, 23])("%i dias uteis: desconta o ordenado todo, e ficam so os duodecimos", (n) => {
    const r = calcular({}, { planeadoMinutos: n * 480, faltas: dias(n) });
    expect(r.descontoFaltas).toBe(1200);
    expect(r.totalBrutoEstimado).toBeCloseTo(100, 6);
    expect(r.faltasDetalhe).toBeUndefined();
  });
  it("metade do mes desconta pelas horas; um horario so com 3 dias preenchidos nao vale um mes", () => {
    expect(calcular({}, { faltas: dias(11) }).descontoFaltas).toBeCloseTo(11 * 55.38, 6);
    expect(calcular({}, { planeadoMinutos: 3 * 480, faltas: dias(3) }).descontoFaltas).toBeCloseTo(3 * 55.38, 6);
  });
  it("nunca passa do ordenado", () => {
    expect(calcular({}, { planeadoMinutos: 30 * 480, faltas: dias(28) }).descontoFaltas).toBe(1200);
  });
});

describe("entrar ou sair a meio do mes", () => {
  it("16 dias de contrato: 16 avos do ordenado, e o valor da hora nao muda", () => {
    const r = calcular({ diasDeContrato: 16, direitoIht: true });
    expect(r.baseMes).toBeCloseTo((1300 * 16) / 30, 6);
    expect(r.valorHoraReal).toBeCloseTo(6.9231, 4);
    expect(r.linhasRegra[0].valor).toBe(160);
    expect(r.diasDeContrato).toBe(16);
  });
  it("faltar a todos os dias que tinha desconta so o ordenado desses dias", () => {
    const r = calcular({ diasDeContrato: 15 }, { planeadoMinutos: 11 * 480, faltas: dias(11) });
    expect(r.descontoFaltas).toBe(600);
  });
  it("30 dias ou por saber: nada muda; quem ganha a hora ja so conta as horas planeadas", () => {
    expect(calcular({ diasDeContrato: 30 }).baseMes).toBeCloseTo(1300, 6);
    expect(calcular({ diasDeContrato: undefined }).baseMes).toBeCloseTo(1300, 6);
    expect(calcular({ diasDeContrato: 10, retribuicao: { valorBase: 8, periodicidade: "hora", duodecimosPct: 0 } }).baseMes).toBeCloseTo(8 * 176, 6);
  });
});

describe("horas extra", () => {
  it("2 h no mesmo dia: a primeira a +50 % e a segunda a +75 %", () => {
    const r = calcular({ codigos: [codigo("horas_extra")] }, { minutosExtraNormal: 120, minutosExtraNormalSeguintes: 60 });
    expect(r.linhasAutomaticas[0].valor).toBe(22.5); // 6,9231 x 1,50 + 6,9231 x 1,75
  });
  it("sem percentagem para as seguintes, todas a da primeira", () => {
    const regra = { ...REGRA, he_pct_dia_util_seguintes: null };
    const r = calcular({ regra, codigos: [codigo("horas_extra")] }, { minutosExtraNormal: 120, minutosExtraNormalSeguintes: 60 });
    expect(r.linhasAutomaticas[0].valor).toBe(20.77);
  });
  it("descanso: 3 h a dobrar", () => {
    const r = calcular({ codigos: [codigo("descanso_trabalhado")] }, { minutosDescansoTrabalhado: 180 });
    expect(r.linhasAutomaticas[0].valor).toBe(41.54);
  });
  it("horas extra sem nenhum codigo que as pague: 0, mas com aviso", () => {
    const r = calcular({}, { minutosExtraNormal: 60 });
    expect(r.totalCodigosAutomaticos).toBe(0);
    expect(r.avisos).toContain("horas_extra_sem_codigo");
    expect(calcular({ codigos: [codigo("horas_extra")] }, { minutosExtraNormal: 60 }).avisos).not.toContain("horas_extra_sem_codigo");
    expect(calcular().avisos).not.toContain("horas_extra_sem_codigo");
  });
});

describe("contratoNoPeriodo", () => {
  const v = (dataInicio: string, dataFim: string | null = null, horasSemanais: number | null = 40): VinculoLido => ({ tipoContrato: "sem_termo", estado: "activo", dataInicio, dataFim, horasSemanais });
  const dez = (vs: VinculoLido[]) => contratoNoPeriodo(vs, "2026-12-01", "2026-12-31");
  it("o mes todo, a entrada e a saida em 30 avos", () => {
    expect(dez([v("2020-01-01")])).toEqual({ horasSemanais: 40, dias: 30 });
    expect(dez([v("2026-12-16")]).dias).toBe(15);
    expect(dez([v("2026-12-31")]).dias).toBe(1);
    expect(dez([v("2020-01-01", "2026-12-20")]).dias).toBe(20);
    expect(dez([v("2020-01-01", "2026-12-31")]).dias).toBe(30);
    expect(dez([v("2026-12-10", "2026-12-20")]).dias).toBe(11);
  });
  it("fevereiro: quem entra a 15 ganha 16 avos e quem sai a 28 ganha o mes", () => {
    expect(contratoNoPeriodo([v("2026-02-15")], "2026-02-01", "2026-02-28").dias).toBe(16);
    expect(contratoNoPeriodo([v("2020-01-01", "2026-02-28")], "2026-02-01", "2026-02-28").dias).toBe(30);
  });
  it("renovacao seguida conta como um so, com as horas do contrato novo; um buraco no meio tira-se", () => {
    expect(dez([v("2020-01-01", "2026-12-15", 40), v("2026-12-16", null, 20)])).toEqual({ horasSemanais: 20, dias: 30 });
    expect(dez([v("2020-01-01", "2026-12-10"), v("2026-12-16")]).dias).toBe(25);
  });
  it("sem contratos registados nao tira nada; com contrato que nao toca no mes, zero dias", () => {
    expect(contratoNoPeriodo(undefined, "2026-12-01", "2026-12-31")).toEqual({ horasSemanais: null });
    expect(dez([v("2020-01-01", "2026-11-30")])).toEqual({ horasSemanais: null, dias: 0 });
  });
});
