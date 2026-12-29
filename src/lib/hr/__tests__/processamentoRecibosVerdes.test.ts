/** Quem passa recibo verde recebe só o valor combinado: sem subsídio de refeição, horas extra, noite, IHT ou duodécimos. */
import { describe, expect, it } from "vitest";
import { calcularProcessamentoPessoa, type EntradaProcessamentoPessoa } from "@/lib/hr/processamentoTotais";
import { contratoNoPeriodo, type VinculoLido } from "@/lib/hr/vinculosDoMes";
import type { HrCodigoProcessamento } from "@/types/hr";

const extra: HrCodigoProcessamento = {
  id: "he", organization_id: "org", codigo: "HE", nome: "HE", descricao: null, activo: true, modo_calculo: "percentagem_hora_normal",
  percentagem: null, valor_fixo: null, origem_automatica: "horas_extra", created_at: "", updated_at: "",
};
const entrada = (mais: Partial<EntradaProcessamentoPessoa> = {}): EntradaProcessamentoPessoa => ({
  totais: {
    planeadoMinutos: 176 * 60, realizadoMinutos: 178 * 60, minutosExtraNormal: 120, minutosFeriadoTrabalhado: 0, minutosDescansoTrabalhado: 0,
    horasExtraNoturnasMinutos: 0, minutosAusenciaRemunerada: 0, faltas: [], diasFeriadoTrabalhados: 0, diasDescansoTrabalhado: 0,
  },
  minutosPorDia: [{ data: "2026-12-01", minutos: 480 }] as EntradaProcessamentoPessoa["minutosPorDia"], minutosNoturnosPorFaixa: [],
  regra: { subsidio_limite_min: 300, subsidio_valor_hora: null, subsidio_valor_dia: 10.46, he_pct_dia_util: 50, he_pct_dia_util_seguintes: 75, he_pct_feriado: 100, he_pct_descanso: 100, iht_pct: 25, noturnas: [] },
  direitoIht: true, codigos: [extra], lancamentos: [], horasSemanais: 40, retribuicao: { valorBase: 1200, periodicidade: "mensal", duodecimosPct: 50 }, ...mais,
});

describe("recibos verdes", () => {
  it("só o valor combinado; quem tem contrato de trabalho continua a receber o resto", () => {
    const recibo = calcularProcessamentoPessoa(entrada({ prestacaoServicos: true }));
    expect(recibo.totalBrutoEstimado).toBe(1200);
    expect(recibo.totalCodigosAutomaticos).toBe(0);
    expect(calcularProcessamentoPessoa(entrada()).totalBrutoEstimado).toBeGreaterThan(1200);
  });
  it("o contrato de prestação de serviços é reconhecido no mês", () => {
    const v: VinculoLido = { tipoContrato: "prestacao_servicos", estado: "activo", dataInicio: "2026-01-01", dataFim: null, horasSemanais: null };
    expect(contratoNoPeriodo([v], "2026-12-01", "2026-12-31").prestacaoServicos).toBe(true);
    expect(contratoNoPeriodo([{ ...v, tipoContrato: "sem_termo" }], "2026-12-01", "2026-12-31").prestacaoServicos).toBeUndefined();
  });
});
