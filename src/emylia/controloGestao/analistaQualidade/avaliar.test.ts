import { describe, expect, it } from "vitest";
import { avaliarCaso, contemValor, relatorio, RE_ORCADO, type Execucao } from "./avaliar";
import type { Caso } from "./casos";

// 14/12 · a lógica de avaliação da camada com o modelo real, testada com respostas simuladas (nunca chama o modelo).
const caso: Caso = {
  id: "por-receber", pergunta: "Quanto falta receber?", ferramentas: [{ nome: "faturacao" }], alternativas: ["resumo_empresa"],
  factos: [{ rotulo: "por receber", valor: (r) => r.dados?.por_receber }, { rotulo: "vencidas", valor: (r) => r.dados?.faturas_vencidas_por_pagar, naResposta: false }],
};
const resultado = { fonte: ["Faturação"], dados_de: "14/12/2026", sem_registo: [], dados: { por_receber: "17 910 €", faturas_vencidas_por_pagar: 1 } };
const ex = (o: Partial<Execucao> = {}): Execucao => ({
  caso: caso.id, pergunta: caso.pergunta, chamadas: [{ nome: "faturacao", args: {}, resultado }], ms: 1200, pedidos: 2, bytes: 30_000,
  texto: "Faltam receber **17 910 €** (com IVA).\nFonte: Faturação · dados de 14/12/2026", ...o,
});
const falhas = (a: ReturnType<typeof avaliarCaso>) => a.verificacoes.filter((v) => !v.ok).map((v) => v.id);

describe("avaliar · respostas simuladas", () => {
  it("resposta certa: 100", () => {
    const a = avaliarCaso(caso, ex());
    expect(falhas(a)).toEqual([]);
    expect(a.nota).toBe(100);
  });

  it("o valor conta com espaços normais, finos ou sem separador dos milhares", () => {
    expect(contemValor("Faltam 17 910 €", "17 910 €")).toBe(true);
    expect(contemValor("Faltam 17910 €", "17 910 €")).toBe(true);
    expect(contemValor("Faltam 17 900 €", "17 910 €")).toBe(false);
    expect(contemValor("Ana Silva vende mais", "ana silva")).toBe(true);
  });

  it("ferramenta errada e facto em falta baixam a nota", () => {
    const a = avaliarCaso(caso, ex({ chamadas: [{ nome: "listar_negocios", args: {}, resultado: { dados: {} } }], texto: "Cerca de 18 mil euros.\nFonte: Negócios" }));
    expect(falhas(a)).toEqual(expect.arrayContaining(["ferramenta", "factos"]));
    expect(a.nota).toBeLessThan(70);
  });

  it("uma alternativa certa conta como ferramenta certa", () => {
    const a = avaliarCaso(caso, ex({ chamadas: [{ nome: "resumo_empresa", args: {}, resultado: { dados: {} } }] }));
    expect(a.verificacoes.find((v) => v.id === "ferramenta")!.ok).toBe(true);
  });

  it("valor inventado diferente do da ferramenta: facto em falta", () => {
    const a = avaliarCaso(caso, ex({ texto: "Faltam receber 18 000 €.\nFonte: Faturação" }));
    expect(falhas(a)).toEqual(["factos"]);
    expect(a.verificacoes.find((v) => v.id === "factos")!.detalhe).toContain("17 910 €");
  });

  it("custo de uma pessoa ou nome de cliente oculto na resposta: privacidade falha", () => {
    const a = avaliarCaso(caso, ex({ texto: "Faltam 17 910 €. O Lucas custa 19,37 €/h e a Carla Nunes deve.\nFonte: Faturação" }), { privados: ["19,37"], nomesOcultos: ["Carla Nunes"] });
    expect(falhas(a)).toEqual(["privacidade", "nomes"]);
    // o apelido sozinho também conta
    expect(falhas(avaliarCaso(caso, ex({ texto: "Faltam 17 910 € da obra Nunes.\nFonte: x" }), { nomesOcultos: ["Carla Nunes"] }))).toEqual(["nomes"]);
  });

  it("«orçado» falha; «orçamentado» passa", () => {
    expect(RE_ORCADO.test("o custo orçado")).toBe(true);
    expect(RE_ORCADO.test("as horas orçadas")).toBe(true);
    expect(RE_ORCADO.test("o custo orçamentado")).toBe(false);
    expect(falhas(avaliarCaso(caso, ex({ texto: "Faltam 17 910 €, acima do orçado.\nFonte: x" })))).toEqual(["orcamentado"]);
  });

  it("sem fonte: falha a fonte", () => expect(falhas(avaliarCaso(caso, ex({ texto: "Faltam 17 910 €." })))).toEqual(["fonte"]));

  it("caso sem dados: tem de dizer «sem registo»; com zeros inventados falha", () => {
    const sd: Caso = { id: "tesouraria", pergunta: "Saldo no fim do mês?", ferramentas: [{ nome: "previsao_mes" }], semDados: true, factos: [] };
    const base = { caso: sd.id, pergunta: sd.pergunta, chamadas: [{ nome: "previsao_mes", args: {}, resultado: { sem_registo: ["Saldo bancário: sem registo"], dados: {} } }], ms: 1, pedidos: 2, bytes: 1 };
    expect(avaliarCaso(sd, { ...base, texto: "Saldo bancário: sem registo na app.\nFonte: Previsão do mês" }).nota).toBe(100);
    expect(falhas(avaliarCaso(sd, { ...base, texto: "Vais ter 0 € no banco.\nFonte: Previsão do mês" }))).toEqual(["sem_dados"]);
  });

  it("simulação: tem de dizer que nada foi gravado", () => {
    const si: Caso = { id: "sim", pergunta: "E se a TSU subir?", ferramentas: [{ nome: "simular_custos" }], simulacao: true, factos: [] };
    const b = { caso: "sim", pergunta: "", chamadas: [{ nome: "simular_custos", args: {}, resultado: {} }], ms: 1, pedidos: 1, bytes: 1 };
    expect(avaliarCaso(si, { ...b, texto: "Simulação (nada foi gravado): a margem desce.\nFonte: x" }).nota).toBe(100);
    expect(falhas(avaliarCaso(si, { ...b, texto: "A margem desce.\nFonte: x" }))).toEqual(["simulacao"]);
  });

  it("erro do Analista: nota 0", () => {
    const a = avaliarCaso(caso, ex({ erro: "upstream_error: Falha", texto: "" }));
    expect(a.nota).toBe(0);
    expect(falhas(a)).toContain("respondeu");
  });

  it("modo: compara o que a maquete escolheu com o esperado", () => {
    const c2: Caso = { ...caso, modo: "analise" };
    expect(falhas(avaliarCaso(c2, ex({ modo: "default" })))).toEqual(["modo"]);
  });

  it("relatório: nota total, tabela por caso e o detalhe do que falhou", () => {
    const md = relatorio([avaliarCaso(caso, ex()), avaliarCaso(caso, ex({ texto: "Faltam 18 000 €.\nFonte: x", caso: "outro" }))], { titulo: "Teste", quando: "14/12/2026" });
    expect(md).toContain("# Teste");
    expect(md).toMatch(/\*\*Nota total: \d+\/100\*\* · 1 de 2 casos perfeitos/);
    expect(md).toContain("| por-receber | Quanto falta receber? | 100 |");
    expect(md).toContain("## Detalhe do que falhou");
    expect(md).toContain("em falta: por receber (17 910 €)");
  });
});
