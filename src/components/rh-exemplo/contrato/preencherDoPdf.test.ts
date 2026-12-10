/**
 * Pre-preencher o «Novo contrato» a partir do PDF lido (`preencherDoPdf`): so campos do formulario, so valores aceites,
 * nunca por cima do que a pessoa mudou, horas so ao criar, data de fim e meses juntos no termo certo.
 */
import { describe, expect, it } from "vitest";
import { rascunhoDe, type RascunhoVinculo } from "./rascunhoVinculo";
import {
  avisosDoPdfSeguros,
  camposAindaDoPdf,
  camposDoPdfSeguros,
  CAMPOS_DO_PDF,
  desfazerPreenchimento,
  ID_DO_CAMPO,
  preencherDoPdf,
  type CamposContratoLidos,
} from "./preencherDoPdf";

const VAZIO: CamposContratoLidos = camposDoPdfSeguros({});

function lidos(parcial: Partial<CamposContratoLidos>): CamposContratoLidos {
  return { ...VAZIO, ...parcial };
}

function preencher(campos: Partial<CamposContratoLidos>, opcoes: {
  actual?: RascunhoVinculo; base?: RascunhoVinculo; criandoContrato?: boolean; antiguidadeLida?: boolean;
} = {}) {
  const base = opcoes.base ?? rascunhoDe(null);
  return preencherDoPdf({
    actual: opcoes.actual ?? base,
    base,
    campos: lidos(campos),
    criandoContrato: opcoes.criandoContrato ?? true,
    antiguidadeLida: opcoes.antiguidadeLida ?? true,
  });
}

describe("camposDoPdfSeguros: o ecra nao confia no que chega da rede", () => {
  it("tudo null quando nao chega nada", () => {
    for (const bruto of [null, undefined, 1, "x", []]) {
      const c = camposDoPdfSeguros(bruto);
      expect(CAMPOS_DO_PDF.every((campo) => c[campo] === null)).toBe(true);
    }
  });

  it("valores fora das opcoes dos selects caem", () => {
    const c = camposDoPdfSeguros({
      tipo_contrato: "estagio", regime: "parcial", regime_contratual: "x", categoria_funcao: "chefe", tipo_trabalho: "teletrabalho",
      horas_frequencia: "quinzenal", horas_periodo: 40, politica_feriados: "sim", dias_uteis: ["segunda", "sab"],
      renovavel: "sim", isencao_horario: 0, duracao_meses: 49, periodo_experimental_dias: 1096, data_inicio: "2026-02-30",
      estado: "terminado",
    });
    expect(c).toEqual({ ...VAZIO, dias_uteis: ["sab"] });
    expect("estado" in c).toBe(false);
  });

  it("valores certos passam; dias pela ordem da semana", () => {
    const c = camposDoPdfSeguros({ tipo_contrato: "termo_certo", horas_periodo: 40, horas_frequencia: "semanal", dias_uteis: ["sex", "seg"] });
    expect(c.tipo_contrato).toBe("termo_certo");
    expect(c.horas_periodo).toBe(40);
    expect(c.dias_uteis).toEqual(["seg", "sex"]);
  });

  it("avisos: so texto, curtos, no maximo 10", () => {
    expect(avisosDoPdfSeguros(["  a \n b ", 3, "", ...Array(20).fill("x")])).toHaveLength(10);
    expect(avisosDoPdfSeguros(["  a \n b "])).toEqual(["a b"]);
    expect(avisosDoPdfSeguros("nao")).toEqual([]);
  });
});

describe("preencherDoPdf", () => {
  it("preenche um contrato novo e converte para a forma do rascunho", () => {
    const r = preencher({
      tipo_contrato: "sem_termo", regime_contratual: "coletivo", categoria_profissional: "Pedreiro de 1.ª", renovavel: false,
      data_inicio: "2026-01-05", regime: "tempo_parcial", tipo_trabalho: "hibrido", horas_periodo: 20, horas_frequencia: "semanal",
      dias_uteis: ["seg", "ter", "qua"], isencao_horario: true, periodo_experimental_dias: 90,
    });
    expect(r.rascunho.regime_contratual).toBe("coletivo");
    expect(r.rascunho.renovavel).toBe("nao");
    expect(r.rascunho.horas_periodo).toBe("20");
    expect(r.rascunho.periodo_experimental_dias).toBe("90");
    expect(r.rascunho.periodo_experimental_origem).toBe("manual");
    expect(r.rascunho.dias_uteis).toEqual(["seg", "ter", "qua"]);
    expect(r.ligarExperimental).toBe(true);
    // "sem_termo" ja era o valor de partida: nao conta como preenchido
    expect(r.preenchidos).not.toContain("tipo_contrato");
    expect(r.preenchidos).toEqual([
      "regime_contratual", "categoria_profissional", "renovavel", "data_inicio", "periodo_experimental_dias", "regime",
      "tipo_trabalho", "horas_periodo", "isencao_horario", "dias_uteis",
    ]);
    // o estado nunca muda
    expect(r.rascunho.estado).toBe("activo");
  });

  it("nunca escreve por cima do que a pessoa ja mudou (e diz quais ficaram)", () => {
    const base = rascunhoDe(null);
    const actual = { ...base, categoria_profissional: "Escrito a mao", data_inicio: "2026-02-01" };
    const r = preencher({ categoria_profissional: "Do PDF", data_inicio: "2026-01-05", motivo_termo: "Projeto" }, { actual, base });
    expect(r.rascunho.categoria_profissional).toBe("Escrito a mao");
    expect(r.rascunho.data_inicio).toBe("2026-02-01");
    expect(r.rascunho.motivo_termo).toBe("Projeto");
    expect(r.mantidos).toEqual(["categoria_profissional", "data_inicio"]);
    expect(r.preenchidos).toEqual(["motivo_termo"]);
  });

  it("as horas so se escrevem ao criar o contrato", () => {
    const r = preencher({ horas_periodo: 40, horas_frequencia: "semanal" }, { criandoContrato: false });
    expect(r.rascunho.horas_periodo).toBe("");
    expect(r.preenchidos).toEqual([]);
  });

  it("a antiguidade so se a leitura do contrato a trouxe", () => {
    expect(preencher({ data_antiguidade: "2020-01-01" }, { antiguidadeLida: false }).preenchidos).toEqual([]);
    expect(preencher({ data_antiguidade: "2020-01-01" }).rascunho.data_antiguidade).toBe("2020-01-01");
  });

  it("termo certo com data de fim: os meses passam a ser os que a data da", () => {
    const r = preencher({ tipo_contrato: "termo_certo", data_inicio: "2026-01-01", data_fim: "2026-06-30" });
    expect(r.rascunho.data_fim).toBe("2026-06-30");
    expect(r.rascunho.duracao_meses).toBe("6");
    expect(r.preenchidos).toEqual(["tipo_contrato", "data_inicio", "data_fim", "duracao_meses"]);
  });

  it("termo certo so com meses: escreve os meses e a data de fim que dai sai, que conta como lida", () => {
    const r = preencher({ tipo_contrato: "termo_certo", data_inicio: "2026-01-01", duracao_meses: 12 });
    expect(r.rascunho.duracao_meses).toBe("12");
    expect(r.rascunho.data_fim).toBe("2026-12-31");
    expect(r.preenchidos).toContain("data_fim");
  });

  it("inicio lido com meses ja escritos: a data de fim recalculada conta como lida", () => {
    const base = { ...rascunhoDe(null), tipo_contrato: "termo_certo" as const, data_inicio: "2026-01-01", duracao_meses: "6", data_fim: "2026-06-30" };
    const r = preencher({ data_inicio: "2026-02-01" }, { base });
    expect(r.rascunho.data_fim).toBe("2026-07-31");
    expect(r.preenchidos).toEqual(["data_inicio", "data_fim"]);
  });

  it("a data de fim calculada automaticamente nao conta como mudada pela pessoa", () => {
    // a base veio de um contrato gravado com uma data de fim que nao e meses exactos; o separador recalculou-a
    const base = { ...rascunhoDe(null), tipo_contrato: "termo_certo" as const, data_inicio: "2026-01-01", duracao_meses: "6", data_fim: "2026-06-15" };
    const actual = { ...base, data_fim: "2026-06-30" };
    const r = preencher({ data_fim: "2026-09-30" }, { actual, base });
    expect(r.rascunho.data_fim).toBe("2026-09-30");
    expect(r.rascunho.duracao_meses).toBe("9");
    expect(r.mantidos).toEqual([]);
  });

  it("meses escritos pela pessoa: a data de fim do PDF nao entra (os meses recalculavam-na)", () => {
    const base = { ...rascunhoDe(null), tipo_contrato: "termo_certo" as const };
    const actual = { ...base, duracao_meses: "3" };
    const r = preencher({ data_fim: "2026-06-30" }, { actual, base });
    expect(r.rascunho.data_fim).toBe("");
    expect(r.mantidos).toContain("data_fim");
  });

  it("outro tipo que nao o termo certo: os meses esvaziam-se", () => {
    const base = { ...rascunhoDe(null), tipo_contrato: "termo_certo" as const, duracao_meses: "6" };
    const r = preencher({ tipo_contrato: "sem_termo" }, { base });
    expect(r.rascunho.duracao_meses).toBe("");
  });

  it("horas acima do tecto da unidade e datas fora do intervalo caem na validacao do ecra", () => {
    expect(camposDoPdfSeguros({ horas_periodo: 20, horas_frequencia: "diaria" }).horas_periodo).toBeNull();
    expect(camposDoPdfSeguros({ horas_periodo: 16, horas_frequencia: "diaria" }).horas_periodo).toBe(16);
    expect(camposDoPdfSeguros({ data_inicio: "1900-01-01" }).data_inicio).toBeNull();
  });

  it("desfazer so repoe o que ainda tem o valor lido (o que se editou depois fica)", () => {
    const antes = rascunhoDe(null);
    const r = preencher({ motivo_termo: "Projeto", categoria_profissional: "Servente", periodo_experimental_dias: 30 });
    const editado = { ...r.rascunho, motivo_termo: "Editado depois" };
    const { rascunho, restaurados } = desfazerPreenchimento(editado, antes, r.alterados);
    expect(rascunho.motivo_termo).toBe("Editado depois");
    expect(rascunho.categoria_profissional).toBe("");
    expect(rascunho.periodo_experimental_dias).toBe("");
    expect(rascunho.periodo_experimental_origem).toBeNull();
    expect(restaurados).not.toContain("motivo_termo");
    expect(restaurados).toContain("periodo_experimental_origem");
  });

  it("camposAindaDoPdf: o campo que a pessoa mudou depois deixa de se marcar", () => {
    const r = preencher({ motivo_termo: "Projeto", categoria_profissional: "Servente" });
    const depois = { ...r.rascunho, motivo_termo: "Outro" };
    expect(camposAindaDoPdf(depois, r.preenchidos, r.valores)).toEqual(["categoria_profissional"]);
  });

  it("cada campo tem rotulo e (menos os dias) um id no formulario", () => {
    for (const campo of CAMPOS_DO_PDF) {
      if (campo === "dias_uteis") expect(ID_DO_CAMPO[campo]).toBeNull();
      else expect(ID_DO_CAMPO[campo]).toMatch(/^hr-contrato-/);
    }
  });
});
