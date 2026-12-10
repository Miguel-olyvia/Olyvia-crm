/**
 * hr-ler-contrato/leitura.ts (Deno): o pedido aceite e a validação do que o Gemini devolve. Nada aqui chama a rede.
 * Correr: deno test --allow-all --no-check --no-lock supabase/functions/hr-ler-contrato/leitura.test.ts
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  bytesDoB64,
  CAMPOS,
  dataValida,
  ESQUEMA_GEMINI,
  MAX_B64,
  MAX_PDF_BYTES,
  pareceUmPdf,
  pedidoSchema,
  validarResposta,
} from "./leitura.ts";

const ORG = "11111111-1111-4111-8111-111111111111";
const PESSOA = "22222222-2222-4222-8222-222222222222";
const PDF_B64 = "JVBERi0xLjQK" + "A".repeat(200);

Deno.test("pedido: aceita um PDF em base64 com organização e pessoa", () => {
  assert(pedidoSchema.safeParse({ organizationId: ORG, pessoaId: PESSOA, b64: PDF_B64 }).success);
  assert(pedidoSchema.safeParse({ organizationId: ORG, pessoaId: PESSOA, b64: PDF_B64, mime: "application/pdf" }).success);
});

Deno.test("pedido: recusa outro mime, ids que não são uuid e base64 inválido ou grande demais", () => {
  assert(!pedidoSchema.safeParse({ organizationId: ORG, pessoaId: PESSOA, b64: PDF_B64, mime: "image/png" }).success);
  assert(!pedidoSchema.safeParse({ organizationId: "x", pessoaId: PESSOA, b64: PDF_B64 }).success);
  assert(!pedidoSchema.safeParse({ organizationId: ORG, pessoaId: PESSOA, b64: PDF_B64 + "<script>" }).success);
  assert(!pedidoSchema.safeParse({ organizationId: ORG, pessoaId: PESSOA, b64: "A".repeat(MAX_B64 + 4) }).success);
});

Deno.test("tamanho e assinatura: 10 MB em base64 cabem; só começa por %PDF", () => {
  assertEquals(bytesDoB64("QUJD"), 3);
  assertEquals(bytesDoB64("QUI="), 2);
  assert(bytesDoB64("A".repeat(MAX_B64)) >= MAX_PDF_BYTES);
  assert(pareceUmPdf(PDF_B64));
  assert(!pareceUmPdf("iVBORw0KGgo" + "A".repeat(100)));
});

Deno.test("datas: só ISO que existem", () => {
  assertEquals(dataValida("2026-03-01"), "2026-03-01");
  assertEquals(dataValida("2026-02-30"), null);
  assertEquals(dataValida("01/03/2026"), null);
  assertEquals(dataValida("1900-01-01"), null);
  assertEquals(dataValida(20260301), null);
});

Deno.test("o esquema pede todos os campos (o Gemini deixa de fora os que não são required)", () => {
  assertEquals(ESQUEMA_GEMINI.required, [...CAMPOS, "avisos"]);
  assertEquals(Object.keys(ESQUEMA_GEMINI.properties).sort(), [...CAMPOS, "avisos"].sort());
});

Deno.test("validação: um contrato a termo certo bem lido passa inteiro", () => {
  const { campos, avisos } = validarResposta({
    tipo_contrato: "termo_certo", regime_contratual: "coletivo", categoria_profissional: "  Pedreiro de 1.ª ",
    categoria_funcao: "geral", renovavel: true, data_inicio: "2026-01-05", data_fim: "2026-07-04", data_antiguidade: null,
    duracao_meses: 6, motivo_termo: "Acréscimo excecional de atividade", periodo_experimental_dias: 30, periodo_experimental_ate: null,
    regime: "tempo_inteiro", tipo_trabalho: "presencial", horas_periodo: 40, horas_frequencia: "semanal", politica_feriados: null,
    dias_uteis: ["sex", "seg", "ter", "qua", "qui"], isencao_horario: false, avisos: ["Não encontrei a data de término do experimental."],
  });
  assertEquals(campos.tipo_contrato, "termo_certo");
  assertEquals(campos.categoria_profissional, "Pedreiro de 1.ª");
  assertEquals(campos.duracao_meses, 6);
  assertEquals(campos.horas_periodo, 40);
  assertEquals(campos.horas_frequencia, "semanal");
  assertEquals(campos.dias_uteis, ["seg", "ter", "qua", "qui", "sex"]);
  assertEquals(campos.isencao_horario, false);
  assertEquals(avisos, ["Não encontrei a data de término do experimental."]);
});

Deno.test("validação: valores fora das listas e tipos errados caem para null (nunca passam)", () => {
  const { campos } = validarResposta({
    tipo_contrato: "estagio", regime_contratual: "INDIVIDUAL", categoria_funcao: "chefe", regime: "parcial",
    tipo_trabalho: "teletrabalho", horas_frequencia: "quinzenal", horas_periodo: 40, politica_feriados: "sim",
    dias_uteis: ["segunda", "dom"], renovavel: "sim", isencao_horario: 1, duracao_meses: 60, periodo_experimental_dias: 90.5,
    data_inicio: "05-01-2026", categoria_profissional: 42,
  });
  assertEquals(campos.tipo_contrato, null);
  assertEquals(campos.regime_contratual, null);
  assertEquals(campos.categoria_funcao, null);
  assertEquals(campos.regime, null);
  assertEquals(campos.tipo_trabalho, null);
  assertEquals(campos.horas_frequencia, null);
  assertEquals(campos.horas_periodo, null);
  assertEquals(campos.politica_feriados, null);
  assertEquals(campos.dias_uteis, ["dom"]);
  assertEquals(campos.renovavel, null);
  assertEquals(campos.isencao_horario, null);
  assertEquals(campos.duracao_meses, null);
  assertEquals(campos.periodo_experimental_dias, null);
  assertEquals(campos.data_inicio, null);
  assertEquals(campos.categoria_profissional, null);
});

Deno.test("validação: horas acima do tecto da unidade ou sem unidade não se preenchem", () => {
  assertEquals(validarResposta({ horas_periodo: 20, horas_frequencia: "diaria" }).campos.horas_periodo, null);
  const semUnidade = validarResposta({ horas_periodo: 40, horas_frequencia: null });
  assertEquals(semUnidade.campos.horas_periodo, null);
  assertEquals(semUnidade.avisos.length, 1);
});

Deno.test("validação: o que a base recusaria cai, com aviso", () => {
  const { campos, avisos } = validarResposta({
    data_inicio: "2026-03-01", data_fim: "2026-02-01", data_antiguidade: "2026-04-01", periodo_experimental_ate: "2026-01-01",
  });
  assertEquals(campos.data_inicio, "2026-03-01");
  assertEquals(campos.data_fim, null);
  assertEquals(campos.data_antiguidade, null);
  assertEquals(campos.periodo_experimental_ate, null);
  assertEquals(avisos.length, 3);
});

Deno.test("validação: resposta vazia ou estranha dá tudo null, sem rebentar", () => {
  for (const bruto of [null, undefined, "texto", 42, [], {}]) {
    const { campos, avisos } = validarResposta(bruto);
    assertEquals(CAMPOS.every((c) => campos[c] === null), true);
    assertEquals(avisos, []);
  }
});

Deno.test("validação: avisos limpos, curtos e no máximo 8 do Gemini", () => {
  const { avisos } = validarResposta({ avisos: [..."abcdefghij"].map((l) => `aviso ${l}\n`), });
  assertEquals(avisos.length, 8);
  assertEquals(avisos[0], "aviso a");
  assertEquals(validarResposta({ avisos: ["x".repeat(500)] }).avisos[0].length, 200);
});
