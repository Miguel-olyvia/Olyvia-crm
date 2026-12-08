// 8/12 (Ricardo, minuta WC Novo): «aceite em ____/____/________» (considerando a), «no prazo de ______ dias úteis» (cláusula 2.2) e o
// Anexo II (formulário de livre resolução, cláusulas 8.2 e 14.4) passam a vir do sistema.
import { describe, expect, it } from "vitest";
import { RESERVED_CONTRACT_KEYS, SAMPLE_VARIABLE_DATA, extractPromptTokens, substituteVariables } from "../contractVariables";

describe("data de aceitação, prazo em dias úteis e Anexo II na minuta", () => {
  it("a data em que o cliente aceitou a proposta sai por extenso", () => {
    const out = substituteVariables("aceite em {{proposta_data_aceite}}", { ...SAMPLE_VARIABLE_DATA, proposta_data_aceite: "2026-11-20T15:00:00Z" });
    expect(out).toBe("aceite em 20 de Novembro de 2026");
  });

  it("o prazo em dias úteis é o do negócio", () => {
    expect(substituteVariables("no prazo de {{prazo_execucao_dias}} dias úteis", { ...SAMPLE_VARIABLE_DATA, prazo_execucao_dias: "12" }))
      .toBe("no prazo de 12 dias úteis");
  });

  it("sem data nem prazo fica o espaço por preencher (e a amarelo na pré-visualização)", () => {
    const vazio = { ...SAMPLE_VARIABLE_DATA, proposta_data_aceite: undefined, prazo_execucao_dias: undefined };
    expect(substituteVariables("{{proposta_data_aceite}} {{prazo_execucao_dias}}", vazio)).toBe("____________ ____________");
    expect(substituteVariables("{{proposta_data_aceite}}", vazio, true)).toContain("Data de aceitação da proposta");
  });

  it("o Anexo II abre numa página nova, com a empresa, o contrato e o cliente, e o resto em branco para o cliente", () => {
    const out = substituteVariables("<p>fim</p>{{anexo_livre_resolucao}}", {
      ...SAMPLE_VARIABLE_DATA, empresa_nome: "Mudelar", empresa_morada: "Rua da Liberdade, 132, Loja B, 1675-043, Odivelas",
      contrato_numero: "CT 2026/1051", cliente_nome: "Maria <Teste>", cliente_morada: "Rua das Flores 10",
    } as never);
    expect(out).toContain("page-break-before:always");
    expect(out).toContain("ANEXO II");
    expect(out).toContain("Modelo de formulário de livre resolução");
    expect(out).toContain("Para: Mudelar, Rua da Liberdade, 132, Loja B, 1675-043, Odivelas");
    expect(out).toContain("contrato de empreitada n.º CT 2026/1051");
    expect(out).toContain("Maria &lt;Teste&gt;");
    expect(out).toContain("Data: ____/____/________");
  });

  it("as três são do sistema: a minuta não as pergunta a ninguém", () => {
    for (const k of ["proposta_data_aceite", "prazo_execucao_dias", "anexo_livre_resolucao"]) expect(RESERVED_CONTRACT_KEYS.has(k)).toBe(true);
    expect(extractPromptTokens("{{proposta_data_aceite}} {{prazo_execucao_dias}} {{anexo_livre_resolucao}}")).toEqual([]);
  });
});
