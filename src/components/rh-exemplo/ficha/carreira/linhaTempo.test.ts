import { describe, expect, it } from "vitest";
import {
  contarPorGrupo, diaEmLisboa, filtrarPorGrupo, linhasDaLinhaTempo, localeDaLingua, montarLinhaTempo, serieDaPeriodicidadeAtual,
  serieRetribuicao, type EntradasLinhaTempo,
} from "./linhaTempo";

const t = (chave: string, p?: Record<string, string | number>) => (p ? `${chave}|${JSON.stringify(p)}` : chave);
const HOJE = "2026-12-14";

const base: EntradasLinhaTempo = { hoje: HOJE };

describe("montarLinhaTempo: cada fonte só entra se for passada", () => {
  it("sem fontes não há acontecimentos (nem zeros inventados)", () => {
    expect(montarLinhaTempo(base, t)).toEqual([]);
  });

  it("admissão, com a antiguidade quando é outra data", () => {
    const [ev] = montarLinhaTempo({ ...base, admissao: { data_admissao: "2022-09-05", data_antiguidade: "2021-01-01" } }, t);
    expect(ev).toMatchObject({ data: "2022-09-05", tipo: "admissao", titulo: "rhCarreira.ev.admissao", previsto: false });
    expect(ev.detalhe).toContain("01/01/2021");
    const [igual] = montarLinhaTempo({ ...base, admissao: { data_admissao: "2022-09-05", data_antiguidade: "2022-09-05" } }, t);
    expect(igual.detalhe).toBeNull();
    expect(montarLinhaTempo({ ...base, admissao: { data_admissao: null, data_antiguidade: null } }, t)).toEqual([]);
  });

  it("contratos: início com horas e período experimental, fim passado e fim previsto", () => {
    const eventos = montarLinhaTempo({
      ...base,
      vinculos: [
        { id: "v1", tipo_contrato: "termo_certo", data_inicio: "2022-09-05", data_fim: "2023-09-04", estado: "terminado", periodo_experimental_ate: "2022-10-04", horas_semanais_equivalentes: 40 },
        { id: "v2", tipo_contrato: "termo_certo", data_inicio: "2023-09-05", data_fim: "2027-03-04", estado: "activo", periodo_experimental_ate: null, horas_semanais_equivalentes: null },
      ],
    }, t);
    expect(eventos.map((e) => e.id)).toEqual(["contrato:v2:fim", "contrato:v2:inicio", "contrato:v1:fim", "contrato:v1:inicio"]);
    const fimPrevisto = eventos[0];
    expect(fimPrevisto.previsto).toBe(true);
    expect(fimPrevisto.titulo).toContain("rhCarreira.ev.contratoFimPrevisto");
    expect(eventos[2].titulo).toContain("rhCarreira.ev.contratoFim|");
    expect(eventos[3].detalhe).toContain("rhCarreira.ev.contratoHoras");
    expect(eventos[3].detalhe).toContain("04/10/2022");
    expect(eventos[1].detalhe).toBeNull();
  });

  it("renovações usam a data em que foram feitas e dizem as datas de fim", () => {
    const [ev] = montarLinhaTempo({
      ...base,
      renovacoes: [{ id: "r1", numero: 1, tipo: "automatica", data_fim_anterior: "2023-03-04", data_fim_nova: "2023-09-04", feita_em: "2023-03-05T02:00:00Z" }],
    }, t);
    expect(ev).toMatchObject({ data: "2023-03-05", tipo: "renovacao" });
    expect(ev.detalhe).toContain("04/03/2023");
    expect(ev.detalhe).toContain("04/09/2023");
  });

  it("alterações: as de cargo ficam de fora quando a fonte Cargo já entra", () => {
    const alteracoes = [
      { id: "a1", campo: "regime", valor_antes: "presencial", valor_depois: "hibrido", data_efeito: "2025-02-03", autor_nome: "Helena", documento_titulo: "Adenda n.º 1" },
      { id: "a2", campo: "cargo", valor_antes: "A", valor_depois: "B", data_efeito: "2025-06-01", autor_nome: null, documento_titulo: null },
    ];
    expect(montarLinhaTempo({ ...base, alteracoes }, t).map((e) => e.id)).toEqual(["alteracao:a2", "alteracao:a1"]);
    const so = montarLinhaTempo({ ...base, alteracoes, alteracoesSemCargo: true }, t);
    expect(so.map((e) => e.id)).toEqual(["alteracao:a1"]);
    expect(so[0].detalhe).toContain("Helena");
    expect(so[0].detalhe).toContain("Adenda n.º 1");
  });

  it("cargos com o nome do catálogo e o motivo", () => {
    const [ev] = montarLinhaTempo({
      ...base, cargos: [{ id: "c1", cargo_id: "k1", valido_de: "2025-06-01", motivo: "promoção" }], nomeDoCargo: (id) => (id === "k1" ? "Técnica de 1.ª" : null),
    }, t);
    expect(ev.titulo).toContain("Técnica de 1.ª");
    expect(ev.detalhe).toContain("promoção");
    const [semNome] = montarLinhaTempo({ ...base, cargos: [{ id: "c1", cargo_id: "kx", valido_de: "2025-06-01", motivo: null }] }, t);
    expect(semNome.titulo).toContain("rhCarreira.ev.cargoSemNome");
  });

  it("retribuição: a primeira é a inicial, as seguintes dizem de quanto para quanto", () => {
    const eventos = montarLinhaTempo({
      ...base,
      retribuicoes: [
        { id: "r3", valor_base: 1050, valido_de: "2024-01-01", origem: "subida_cargo" },
        { id: "r1", valor_base: 950, valido_de: "2022-09-05", origem: "cargo", duodecimos_pct: 50 },
        { id: "r2", valor_base: 950, valido_de: "2023-09-05", origem: "pessoa" },
      ],
    }, t);
    expect(eventos.map((e) => e.id)).toEqual(["retribuicao:r3", "retribuicao:r2", "retribuicao:r1"]);
    expect(eventos[2].titulo).toContain("rhCarreira.ev.retribuicaoInicial");
    expect(eventos[2].detalhe).toContain("rhCarreira.origem.cargo");
    expect(eventos[2].detalhe).toContain("rhCarreira.ev.duodecimos");
    expect(eventos[1].titulo).toContain("rhCarreira.ev.retribuicaoIgual");
    expect(eventos[0].titulo).toContain("rhCarreira.ev.retribuicaoMudou");
  });

  it("retribuição: cada valor com a sua unidade; mudar de periodicidade com o mesmo número não é «igual»", () => {
    const eventos = montarLinhaTempo({
      ...base,
      retribuicoes: [
        { id: "r1", valor_base: 8, valido_de: "2022-09-05", periodicidade: "hora" },
        { id: "r2", valor_base: 8, valido_de: "2023-01-01", periodicidade: "mensal" },
        { id: "r3", valor_base: 8, valido_de: "2024-01-01", periodicidade: "mensal" },
      ],
    }, t);
    const [r3, r2, r1] = eventos;
    expect(r1.titulo).toContain("rhCarreira.por.hora");
    expect(r2.titulo).toContain("rhCarreira.ev.retribuicaoMudou");
    expect(r2.titulo).toContain("rhCarreira.por.hora");
    expect(r2.titulo).toContain("rhCarreira.por.mensal");
    expect(r3.titulo).toContain("rhCarreira.ev.retribuicaoIgual");
  });

  it("ausências: só aprovadas e pendentes; a pendente é prevista; recusadas e canceladas não entram", () => {
    const eventos = montarLinhaTempo({
      ...base,
      ausencias: [
        { id: "a1", tipo_id: "f", data_inicio: "2026-08-03", data_fim: "2026-08-14", dias_solicitados: 10, estado: "aprovado" },
        { id: "a2", tipo_id: "f", data_inicio: "2026-12-21", data_fim: "2026-12-23", dias_solicitados: 3, estado: "pendente_rh" },
        { id: "a3", tipo_id: "f", data_inicio: "2026-05-01", data_fim: "2026-05-01", dias_solicitados: 1, estado: "recusado" },
        { id: "a4", tipo_id: "f", data_inicio: "2026-04-01", data_fim: "2026-04-01", dias_solicitados: 1, estado: "cancelado" },
        { id: "a5", tipo_id: "f", data_inicio: "2026-01-02", data_fim: "2026-01-02", dias_solicitados: 1, estado: "pendente_chefia" },
      ],
      nomeDoTipoAusencia: () => "Férias",
    }, t);
    expect(eventos.map((e) => e.id)).toEqual(["ausencia:a2", "ausencia:a1", "ausencia:a5"]);
    expect(eventos[0].previsto).toBe(true);
    expect(eventos[1].previsto).toBe(false);
    expect(eventos[2].previsto).toBe(true);
    expect(eventos[1].titulo).toContain("Férias");
  });

  it("equipamentos: entrega e devolução são dois acontecimentos", () => {
    const eventos = montarLinhaTempo({
      ...base,
      equipamentos: [
        { id: "e1", descricao: "Portátil", entrega: "2024-01-10", devolucao: "2026-03-10", estadoDevolucao: "desgaste" },
        { id: "e2", descricao: "Telemóvel", entrega: "2022-09-07", devolucao: null, estadoDevolucao: null },
      ],
    }, t);
    expect(eventos.map((e) => e.id)).toEqual(["equipamento:e1:devolucao", "equipamento:e1:entrega", "equipamento:e2:entrega"]);
    expect(eventos[0].detalhe).toContain("rhCustos.eq.estadoDevolucao.desgaste");
    expect(eventos[2].detalhe).toBe("rhCarreira.ev.equipamentoEmUso");
  });

  it("documentos: assinado (ou emitido) e anulado; anexos da admissão agrupados por dia", () => {
    const eventos = montarLinhaTempo({
      ...base,
      documentos: [
        { id: "d1", titulo: "Contrato", emitido_em: "2022-09-01T10:00:00Z", assinado_em: "2022-09-05T10:00:00Z", assinatura_origem: "externa", anulado_em: null },
        { id: "d2", titulo: "Declaração", emitido_em: "2025-01-02T10:00:00Z", assinado_em: null, assinatura_origem: null, anulado_em: "2025-02-02T10:00:00Z" },
      ],
      anexos: [
        { id: "x1", tipo: "cartao_cidadao", promovido_em: "2022-09-12T08:00:00Z" },
        { id: "x2", tipo: "fotografia", promovido_em: "2022-09-12T09:00:00Z" },
        { id: "x3", tipo: "comprovativo_iban", promovido_em: null },
      ],
    }, t);
    expect(eventos.map((e) => e.id)).toEqual(["documento:d2:anulado", "documento:d2:emitido", "anexo:2022-09-12", "documento:d1:assinado"]);
    expect(eventos[3].detalhe).toBe("rhCarreira.assinatura.externa");
    expect(eventos[2].detalhe).toBe("hr.anexos.tipo.cartao_cidadao, hr.anexos.tipo.fotografia");
  });
});

describe("filtros, contagens e a marca de hoje", () => {
  const eventos = montarLinhaTempo({
    ...base,
    admissao: { data_admissao: "2022-09-05", data_antiguidade: null },
    vinculos: [{ id: "v1", tipo_contrato: "sem_termo", data_inicio: "2022-09-05", data_fim: "2027-01-31", estado: "activo", periodo_experimental_ate: null }],
    cargos: [{ id: "c1", cargo_id: "k", valido_de: "2025-06-01", motivo: null }],
    equipamentos: [{ id: "e1", descricao: "Portátil", entrega: "2026-12-14", devolucao: null, estadoDevolucao: null }],
  }, t);

  it("conta por grupo e filtra", () => {
    expect(contarPorGrupo(eventos)).toEqual({ todos: 5, contratos: 3, cargo: 1, ausencias: 0, equipamentos: 1, documentos: 0 });
    expect(filtrarPorGrupo(eventos, "cargo").map((e) => e.tipo)).toEqual(["cargo"]);
    expect(filtrarPorGrupo(eventos, "todos")).toHaveLength(5);
  });

  it("a marca de hoje fica antes do primeiro que já aconteceu (hoje inclusive), com os anos separados", () => {
    const linhas = linhasDaLinhaTempo(eventos, HOJE);
    expect(linhas.map((l) => (l.k === "ano" ? l.ano : l.k === "hoje" ? "HOJE" : l.evento.id))).toEqual([
      "2027", "contrato:v1:fim", "2026", "HOJE", "equipamento:e1:entrega", "2025", "cargo:c1", "2022", "contrato:v1:inicio", "admissao",
    ]);
  });

  it("tudo previsto: a marca vai para o fim; sem acontecimentos não há marca", () => {
    const futuros = filtrarPorGrupo(eventos, "contratos").filter((e) => e.previsto);
    expect(linhasDaLinhaTempo(futuros, HOJE).at(-1)).toEqual({ k: "hoje" });
    expect(linhasDaLinhaTempo([], HOJE)).toEqual([]);
  });
});

describe("serieRetribuicao", () => {
  it("ordena do mais antigo para o mais recente e ignora linhas sem data ou valor", () => {
    expect(serieRetribuicao([
      { id: "b", valor_base: 1000, valido_de: "2024-01-01", periodicidade: "mensal" },
      { id: "a", valor_base: 950, valido_de: "2022-09-05" },
      { id: "c", valor_base: Number.NaN, valido_de: "2025-01-01" },
      { id: "d", valor_base: 1, valido_de: "" },
    ])).toEqual([{ data: "2022-09-05", valor: 950, periodicidade: null }, { data: "2024-01-01", valor: 1000, periodicidade: "mensal" }]);
  });

  it("o gráfico usa só a periodicidade em vigor (a da última versão já começada)", () => {
    const serie = serieRetribuicao([
      { id: "a", valor_base: 7, valido_de: "2022-09-05", periodicidade: "hora" },
      { id: "b", valor_base: 950, valido_de: "2023-09-05", periodicidade: "mensal" },
      { id: "c", valor_base: 1000, valido_de: "2025-01-01", periodicidade: "mensal" },
      { id: "d", valor_base: 9, valido_de: "2027-06-01", periodicidade: "hora" },
    ]);
    const { periodicidade, pontos } = serieDaPeriodicidadeAtual(serie, HOJE);
    expect(periodicidade).toBe("mensal");
    expect(pontos.map((p) => p.valor)).toEqual([950, 1000]);
    expect(serieDaPeriodicidadeAtual([], HOJE)).toEqual({ periodicidade: null, pontos: [] });
    // Só versões futuras: a primeira.
    expect(serieDaPeriodicidadeAtual(serie.slice(3), HOJE).periodicidade).toBe("hora");
  });
});

describe("datas de timestamptz no dia de Lisboa", () => {
  it("23:30 UTC no verão já é o dia seguinte em Lisboa; no inverno é o mesmo dia", () => {
    expect(diaEmLisboa("2026-07-14T23:30:00Z")).toBe("2026-07-15");
    expect(diaEmLisboa("2026-07-14T23:30:00+00:00")).toBe("2026-07-15");
    expect(diaEmLisboa("2026-07-14 22:59:59.123+00")).toBe("2026-07-14");
    expect(diaEmLisboa("2026-01-14T23:30:00Z")).toBe("2026-01-14");
  });

  it("colunas date e textos sem fuso ficam como estão; vazio é null", () => {
    expect(diaEmLisboa("2026-07-14")).toBe("2026-07-14");
    expect(diaEmLisboa("2026-07-14T23:30:00")).toBe("2026-07-14");
    expect(diaEmLisboa(null)).toBeNull();
    expect(diaEmLisboa("")).toBeNull();
  });

  it("os acontecimentos com timestamptz usam o dia de Lisboa (renovação, documento, anexo)", () => {
    const eventos = montarLinhaTempo({
      ...base,
      renovacoes: [{ id: "r1", numero: 1, tipo: "automatica", data_fim_anterior: "2026-07-14", data_fim_nova: null, feita_em: "2026-07-14T23:30:00Z" }],
      documentos: [{ id: "d1", titulo: "Adenda", emitido_em: null, assinado_em: "2026-07-14T23:30:00Z", assinatura_origem: null, anulado_em: null }],
      anexos: [{ id: "x1", tipo: "fotografia", promovido_em: "2026-07-14T23:30:00Z" }],
    }, t);
    expect(eventos.map((e) => e.data)).toEqual(["2026-07-15", "2026-07-15", "2026-07-15"]);
  });
});

describe("locale", () => {
  it("segue a língua da app", () => {
    expect(localeDaLingua("pt")).toBe("pt-PT");
    expect(localeDaLingua("en")).toBe("en-GB");
    const [ev] = montarLinhaTempo({
      ...base, locale: "en-GB",
      vinculos: [{ id: "v1", tipo_contrato: "sem_termo", data_inicio: "2022-09-05", data_fim: null, estado: "activo", periodo_experimental_ate: null, horas_semanais_equivalentes: 37.5 }],
    }, t);
    expect(ev.detalhe).toContain('"horas":"37.5"');
    const [pt] = montarLinhaTempo({
      ...base,
      vinculos: [{ id: "v1", tipo_contrato: "sem_termo", data_inicio: "2022-09-05", data_fim: null, estado: "activo", periodo_experimental_ate: null, horas_semanais_equivalentes: 37.5 }],
    }, t);
    expect(pt.detalhe).toContain('"horas":"37,5"');
  });
});
