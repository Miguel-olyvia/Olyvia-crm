import { describe, expect, it } from "vitest";
import { linhaDoMapa } from "@/lib/hr/mapaVariaveis";
import type { VinculoLido } from "@/lib/hr/vinculosDoMes";
import { comContratoNoPeriodo, entradasESaidas, passaRecibosVerdes, pessoaDoMapa, type EntradaDaPessoa } from "./mapaDoCalculo";

const v = (p: Partial<VinculoLido>): VinculoLido => ({ tipoContrato: "sem_termo", estado: "activo", dataInicio: "2025-01-01", dataFim: null, horasSemanais: 40, ...p });
const DEZ = { de: "2026-12-01", ate: "2026-12-31" };
const base: EntradaDaPessoa = {
  id: "p1", nome: "Ana (teste)", resultado: {}, totais: {}, dias: [], vinculos: [v({})], isencaoHorario: false, duodecimosPct: 0,
  lancamentos: [], nomeDoCodigo: () => null, percentagens: { base: 50, seguintes: 75, feriado: 100 }, mudouDeSalario: false,
};

describe("mapa a partir do cálculo", () => {
  it("diz quem entrou e quem saiu, e não confunde uma renovação com uma entrada", () => {
    expect(entradasESaidas([v({ dataInicio: "2026-12-10" })], DEZ.de, DEZ.ate)).toEqual({ entrada: "2026-12-10", saida: null });
    expect(entradasESaidas([v({ dataFim: "2026-12-14" })], DEZ.de, DEZ.ate)).toEqual({ entrada: null, saida: "2026-12-14" });
    expect(entradasESaidas([v({ dataFim: "2026-12-14" }), v({ dataInicio: "2026-12-15" })], DEZ.de, DEZ.ate)).toEqual({ entrada: null, saida: null });
  });
  it("tira os recibos verdes e quem já não tinha contrato, mas não esconde quem não tem contrato registado", () => {
    expect(passaRecibosVerdes([v({ tipoContrato: "prestacao_servicos" })], DEZ.de, DEZ.ate)).toBe(true);
    expect(passaRecibosVerdes([v({ tipoContrato: "prestacao_servicos", dataFim: "2026-12-10" }), v({ dataInicio: "2026-12-11" })], DEZ.de, DEZ.ate)).toBe(false);
    expect(comContratoNoPeriodo([v({ dataFim: "2026-11-30" })], DEZ.de, DEZ.ate)).toBe(false);
    expect(comContratoNoPeriodo([], DEZ.de, DEZ.ate)).toBe(true);
  });
  it("separa a primeira hora das seguintes, soma feriado e descanso, e ignora o que foi anulado", () => {
    const linha = linhaDoMapa(pessoaDoMapa({
      ...base,
      totais: { minutosExtraNormal: 180, minutosExtraNormalSeguintes: 60, minutosFeriadoTrabalhado: 60, minutosDescansoTrabalhado: 30 },
      lancamentos: [
        { tipo: "manual", descricao: "Prémio de Natal", valor: 50, quantidade: null },
        { tipo: "manual", descricao: "Prémio repetido", valor: 50, quantidade: null, anulado_em: "2026-12-20" },
        { tipo: "km", descricao: "Km", valor: 40, quantidade: 100 },
      ],
      notaDaSaida: "por iniciativa da pessoa, aviso cumprido",
      vinculos: [v({ dataFim: "2026-12-14" })],
    }, DEZ));
    expect(linha.valores[6]).toBe(50);
    expect(linha.valores.slice(9, 12)).toEqual([2, 1, 1.5]);
    expect(linha.valores[14]).toBe(100);
    expect(linha.valores[15]).toContain("Saiu a 14/12/2026 (por iniciativa da pessoa, aviso cumprido)");
  });
});
