// P3b: o espelho, no ecrã, de patrimonio_texto_segredo e patrimonio_valor_segredo (a base é que decide; o ecrã só avisa enquanto se escreve).
import { describe, expect, it } from "vitest";
import { textoEhSegredo, valorEhSegredo } from "./segredo";

describe("textoEhSegredo (nomes de campos, rótulos e ajudas)", () => {
  it.each(["pin", "pin_sim", "PIN do telemóvel", "puk", "palavra-passe", "Palavra Passe", "palavrapasse", "senha", "password", "token", "segredo",
    "chave de produto", "Chave de produto", "chave_licenca", "product key", "license_key", "código de desbloqueio", "codigo_acesso", "cartão", "cartao_sim", "card",
    "valor", "Custo", "preço", "renda_mensal", "mensalidade", "iva",
    // Os termos ingleses e portugueses de custo e de segredo que a primeira lista deixava passar.
    "price", "Purchase price", "cost", "unit_cost", "amount", "fee", "monthly fee", "rent", "montante", "Montante pago", "despesa", "pagamento", "aluguer", "Aluguer mensal", "prestação", "prestacao",
    "passcode", "pincode", "api_key", "API key", "chave_wifi", "Chave Wi-Fi", "wifi_key", "wi-fi key"])("recusa «%s»", (texto) => {
    expect(textoEhSegredo(texto)).toBe(true);
  });

  it.each(["pintura", "chave_armario", "imei_2", "endereco_ip", "Armazenamento", "Capa e película", "Disco encriptado (BitLocker/FileVault)", "potencia_contratada_kva",
    "Referência do toner ou tinteiro", "passo", "cor", "", "mala",
    // Token inteiro: palavras que apenas CONTÊM um dos termos passam.
    "current", "Corrente", "feedback", "parent", "prestador", "wifi", "Wi-Fi", "Rede", "Marcação CE"])("aceita «%s»", (texto) => {
    expect(textoEhSegredo(texto)).toBe(false);
  });
});

describe("valorEhSegredo (o que se escreve num campo de texto)", () => {
  it("recusa uma chave de produto (cinco grupos de cinco), em qualquer ponto do texto e sem diferença de maiúsculas", () => {
    expect(valorEhSegredo("XXXXX-XXXXX-XXXXX-XXXXX-XXXXX")).toBe(true);
    expect(valorEhSegredo("abcde-12345-fghij-67890-klmno")).toBe(true);
    expect(valorEhSegredo("licença ABCDE-12345-FGHIJ-67890-KLMNO fim")).toBe(true);
  });

  it("recusa uma chave de recuperação do BitLocker (oito grupos de seis dígitos)", () => {
    expect(valorEhSegredo("123456-234567-345678-456789-567890-678901-789012-890123")).toBe(true);
  });

  it("recusa um número de cartão (16 a 19 dígitos que passam o Luhn), com espaços ou hífenes", () => {
    expect(valorEhSegredo("4111 1111 1111 1111")).toBe(true);
    expect(valorEhSegredo("4111-1111-1111-1111")).toBe(true);
    expect(valorEhSegredo("4111111111111111")).toBe(true);
    expect(valorEhSegredo("cartão 4111111111111111.")).toBe(true);
  });

  it("aceita um IMEI de 15 dígitos, um número de série de 12 e sequências de 16 dígitos que não passam o Luhn", () => {
    expect(valorEhSegredo("356938035643809")).toBe(false);
    expect(valorEhSegredo("A1B2C3D4E5F6")).toBe(false);
    expect(valorEhSegredo("4111 1111 1111 1112")).toBe(false);
    // Mais de 19 dígitos seguidos não é um cartão (uma sequência maior só tem falsos positivos).
    expect(valorEhSegredo("41111111111111111111")).toBe(false);
  });

  it("texto vazio nunca é segredo", () => {
    expect(valorEhSegredo("")).toBe(false);
  });
});
