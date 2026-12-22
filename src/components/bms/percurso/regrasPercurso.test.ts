import { describe, expect, it } from "vitest";
import {
  CONDICOES_BASE, centimos, codigoDaLigacao, comIva, diaUtilDaquiA, etapaDoPercurso, ligacaoDoCliente, milhares, orcamentoParaBase, passosFeitos, telefoneLimpo, textoDoConvite,
  totalDoForm, validarOrcamento, type FormOrcamento, type Percurso, orcamentoDaProposta } from "./regrasPercurso";

const form: FormOrcamento = {
  valores: { limpeza: "1.250,50", concierge: "900" }, descricoes: { limpeza: " Três vezes por semana " }, periodicidade: "Trimestral", data_inicio: "2027-01-15", iva_taxa: 23,
  duracao_meses: "12", validade_dias: "30", mensagem: "", condicoes: CONDICOES_BASE,
};

describe("corrigir uma proposta", () => {
  const p = { linhas: [{ servico: "limpeza" as const, descricao: "3 vezes por semana", valor: 1250.5 }], periodicidade: "Trimestral" as const, data_inicio: "2027-01-06", iva_taxa: 23, duracao_meses: 24, mensagem: null, condicoes: "x" };
  it("começa pelo que lá estava e volta a passar na validação", () => {
    const f = orcamentoDaProposta(p, "2026-12-22");
    expect(f).toMatchObject({ valores: { limpeza: "1250,5" }, descricoes: { limpeza: "3 vezes por semana" }, periodicidade: "Trimestral", data_inicio: "2027-01-06", duracao_meses: "24", mensagem: "" });
    expect(validarOrcamento(f, "2026-12-22")).toBeNull();
    expect(orcamentoParaBase(f).linhas).toEqual(p.linhas);
  });
  it("um início que já passou muda para daqui a quinze dias", () => {
    expect(orcamentoDaProposta(p, "2027-02-01").data_inicio > "2027-02-01").toBe(true);
  });
});

describe("o orçamento", () => {
  it("lê os valores como as pessoas os escrevem e soma-os", () => {
    expect(["1 250,00", "1.250", "1.250,50", "12.5", "900 €"].map(milhares)).toEqual(["1250,00", "1250", "1250,50", "12.5", "900"]);
    expect(totalDoForm(form)).toBe(2150.5);
  });
  it("só segue com serviço, valor, datas e condições", () => {
    expect(validarOrcamento(form, "2026-12-22")).toBeNull();
    expect(validarOrcamento({ ...form, valores: {} }, "2026-12-22")).toMatch(/serviço/);
    expect(validarOrcamento({ ...form, valores: { limpeza: "" } }, "2026-12-22")).toMatch(/valor/);
    expect(validarOrcamento({ ...form, valores: { limpeza: "abc" } }, "2026-12-22")).toMatch(/valor/);
    expect(validarOrcamento(form, "2027-01-16")).toMatch(/já passou/);
    expect(validarOrcamento({ ...form, duracao_meses: "1,5" }, "2026-12-22")).toMatch(/duração/);
    expect(validarOrcamento({ ...form, condicoes: " " }, "2026-12-22")).toMatch(/condições/);
  });
  it("manda para a base só os serviços escolhidos", () => {
    expect(orcamentoParaBase(form).linhas).toEqual([{ servico: "limpeza", descricao: "Três vezes por semana", valor: 1250.5 }, { servico: "concierge", descricao: "", valor: 900 }]);
  });
  it("arredonda ao cêntimo como a base", () => {
    expect(centimos(1.005)).toBe(1.01);
    expect(comIva(1250.5, 23)).toBe(1538.12);
    expect(comIva(100, 0)).toBe(100);
  });
});

describe("a etapa do cliente", () => {
  const p = (estado: string, contrato: string | null = null, avisado: string | null = null, fora = false) =>
    ({ proposta: { estado, fora_de_prazo: fora }, contrato: contrato ? { estado: contrato } : null, fatura: { pagamento_avisado_em: avisado } }) as unknown as Percurso;
  it("vai da resposta ao serviço, uma coisa de cada vez", () => {
    expect(etapaDoPercurso(p("enviada"))).toBe("responder");
    expect(etapaDoPercurso(p("enviada", null, null, true))).toBe("fora_de_prazo");
    expect(etapaDoPercurso(p("recusada"))).toBe("recusada");
    expect(etapaDoPercurso(p("aceite", "por_assinar"))).toBe("assinar");
    expect(etapaDoPercurso(p("aceite", "assinado"))).toBe("pagar");
    expect(etapaDoPercurso(p("aceite", "assinado", "2026-12-22"))).toBe("a_confirmar");
    expect(etapaDoPercurso(p("aceite", "ativo"))).toBe("servico");
    expect(etapaDoPercurso(p("aceite", "terminado"))).toBe("terminado");
    expect(etapaDoPercurso(p("substituida", "terminado"))).toBe("terminado");
    expect(etapaDoPercurso(p("substituida"))).toBe("em_revisao");
    expect(etapaDoPercurso(p("aceite", "suspenso"))).toBe("suspenso");
    expect([passosFeitos("responder"), passosFeitos("assinar"), passosFeitos("a_confirmar"), passosFeitos("servico")]).toEqual([0, 1, 2, 4]);
  });
});

describe("a chamada e a ligação", () => {
  it("volta a ligar num dia útil", () => {
    expect(diaUtilDaquiA("2026-12-22", 1)).toBe("2026-12-23");
    expect(diaUtilDaquiA("2026-12-25", 1)).toBe("2026-12-28");
  });
  it("arruma os telefones", () => {
    expect(telefoneLimpo("912 345 678")).toBe("+351912345678");
    expect(telefoneLimpo("00351 21 234 56 78")).toBe("+351212345678");
    expect(telefoneLimpo("123")).toBeNull();
    expect(telefoneLimpo(null)).toBeNull();
  });
  it("o código vai depois do # e só vale com a forma certa", () => {
    const c = "a".repeat(64);
    const url = ligacaoDoCliente("https://exemplo.pt", c);
    expect(codigoDaLigacao(new URL(url).hash)).toBe(c);
    expect(codigoDaLigacao("#abc")).toBeNull();
    expect(textoDoConvite("Ana Silva", url)).toContain("Olá Ana,");
    expect(textoDoConvite(null, url)).toContain("Olá, aqui");
  });
});
