import { describe, expect, it } from "vitest";
import {
  atalhosDeDia, centimos, codigoDaLigacao, comIva, diaUtilDaquiA, etapaDoPercurso, ligacaoDoCliente, milhares, passosFeitos, telefoneLimpo, textoDoConvite,
  type Percurso, oQueMudou, textoDoAjuste, MAX_AJUSTE, TEMAS_AJUSTE, type PropostaRespondida } from "./regrasPercurso";

describe("os valores", () => {
  it("lê-os como as pessoas os escrevem", () => {
    expect(["1 250,00", "1.250", "1.250,50", "12.5", "900 €"].map(milhares)).toEqual(["1250,00", "1250", "1250,50", "12.5", "900"]);
  });
  it("arredonda ao cêntimo como a base", () => {
    expect(centimos(1.005)).toBe(1.01);
    expect(comIva(1250.5, 23)).toBe(1538.12);
    expect(comIva(100, 0)).toBe(100);
  });
});

describe("o ajuste", () => {
  const antes: PropostaRespondida = { id: "a", enviada_em: "", linhas: [{ servico: "limpeza", descricao: "3 vezes", valor: 1000 }, { servico: "concierge", descricao: "", valor: 500 }], valor_mes: 1500, iva_taxa: 23, periodicidade: "Mensal", meses: 1, duracao_meses: 12, data_inicio: "2027-01-15", condicoes_mudaram: false, pedido: "x", em: null };
  const agora = (x: Partial<PropostaRespondida>) => oQueMudou(antes, { ...antes, ...x } as unknown as Percurso["proposta"], (d) => d);
  it("o pedido diz sempre o que mudar, e sobre o quê", () => {
    expect(textoDoAjuste(["Preço", "Horários"], " só de manhã ")).toBe("Preço, Horários: só de manhã");
    expect(textoDoAjuste([], "mais barato")).toBe("mais barato");
    expect(textoDoAjuste(["Preço"], "  ")).toBeNull();
    expect(textoDoAjuste([...TEMAS_AJUSTE], "a".repeat(MAX_AJUSTE))!.length).toBeLessThanOrEqual(1000);
  });
  it("diz só o que ficou diferente", () => {
    expect(agora({})).toEqual([]);
    expect(agora({ linhas: [{ servico: "limpeza", descricao: "2 vezes", valor: 800 }], valor_mes: 800 })).toEqual(["Antes 1845 € por mês, agora 984 € por mês", "Mudou o que inclui: Limpeza", "Saiu Concierge"].map((t) => expect.stringMatching(t.slice(0, 5))));
    expect(agora({ data_inicio: "2027-02-01", duracao_meses: 24 })).toEqual(["Começa a 2027-02-01", "Duração: 24 meses"]);
    expect(oQueMudou({ ...antes, condicoes_mudaram: true }, antes as unknown as Percurso["proposta"], (d) => d)).toHaveLength(1);
  });
  it("os valores que a base devolve como texto não parecem mudados", () => {
    expect(agora({ valor_mes: "1500.00" as never, linhas: antes.linhas.map((l) => ({ ...l, valor: `${l.valor}.00` as never })) })).toEqual([]);
  });
});

describe("a etapa do cliente", () => {
  const p = (estado: string, contrato: string | null = null, avisado: string | null = null, fora = false) =>
    ({ proposta: { estado, fora_de_prazo: fora }, contrato: contrato ? { estado: contrato } : null, fatura: { pagamento_avisado_em: avisado } }) as unknown as Percurso;
  it("vai da resposta ao serviço, uma coisa de cada vez", () => {
    expect(etapaDoPercurso(p("enviada"))).toBe("responder");
    expect(etapaDoPercurso(p("enviada", null, null, true))).toBe("fora_de_prazo");
    expect(etapaDoPercurso(p("recusada"))).toBe("recusada");
    expect(etapaDoPercurso(p("ajuste"))).toBe("a_ajustar");
    expect(etapaDoPercurso({ ...p("ajuste"), fechado: true })).toBe("recusada");
    expect(etapaDoPercurso({ ...p("aceite", "assinado"), fechado: true })).toBe("pagar");
    expect(etapaDoPercurso(p("aceite", "por_assinar"))).toBe("assinar");
    expect(etapaDoPercurso({ ...p("aceite", "assinado"), bmg: { em: null, nome: null, falta: true } })).toBe("falta_bmg");
    expect(etapaDoPercurso({ ...p("aceite", "assinado"), bmg: { em: "2026-12-22T10:00:00Z", nome: "Ana", falta: false } })).toBe("pagar");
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
    expect(diaUtilDaquiA("2026-12-24", 1)).toBe("2026-12-28");
    expect(atalhosDeDia("2026-12-24").map((d) => d.nome)).toEqual(["Segunda", "Uma semana"]);
    expect(atalhosDeDia("2026-12-21")[0]).toEqual({ id: "2026-12-22", nome: "Amanhã" });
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
