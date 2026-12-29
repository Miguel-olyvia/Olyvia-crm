import { describe, expect, it } from "vitest";
import { classificacao, deuCerto, faltaNaIndicacao, formDasRegras, nivel, oQueFalta, pagoEm, porDecidir, porPagar, premioDoCliente, regrasDoForm, situacao, somas, textoClienteRegra, textoLinha, type IndicacaoGerida, type LinhaPremio, type NovaIndicacao } from "./regrasPremios";
import { exemploPremios, somaMeses } from "./exemploPremios";

const linha = (x: Partial<LinhaPremio>): LinhaPremio => ({ marco: "entrada", numero: 1, quando: null, valor: 25, estado: "previsto", pago_em: null, ...x });
const ind = (x: Partial<IndicacaoGerida>): IndicacaoGerida => ({
  id: "i", tipo: "pessoa", nome: "Pessoa", empresa: null, servicos: [], criada_em: "2026-12-01T10:00:00Z", por_confirmar: false, recusada: false, motivo: null, pct: null, meses: null, entrou: false, saiu: false, assinou: false, fase: null, linhas: [],
  quem_id: "q1", quem: "Ana", quem_empresa: "BMClean", telefone: null, email: null, nota: null, pista: null, pessoa_id: null, pessoa_nome: null, negocio_id: null, negocio: null, fichas: null, negocios: null, ...x,
});

describe("a carteira", () => {
  it("soma ao cêntimo e não conta o que se perdeu", () => {
    const l = [ind({ linhas: [linha({ estado: "ganho", valor: 0.1 }), linha({ estado: "ganho", valor: 0.2 }), linha({ estado: "pago", valor: 25 }), linha({ estado: "perdido", valor: 99 }), linha({ valor: 50 })] })];
    expect(somas(l)).toEqual({ ganho: 0.3, pago: 25, previsto: 50 });
  });
  it("só conta para o nível quem assinou ou já está em serviço", () => {
    expect([ind({ entrou: true }), ind({ entrou: true, assinou: true }), ind({ tipo: "cliente", fase: "contrato" }), ind({ tipo: "cliente", fase: "em_servico" }), ind({ entrou: true, assinou: true, recusada: true })].map(deuCerto)).toEqual([false, true, false, true, false]);
    const certa = ind({ entrou: true, assinou: true });
    expect(nivel([])).toMatchObject({ nome: "Estreia", seguinte: "Bronze", faltam: 1, parte: 0 });
    expect(nivel([certa, certa])).toMatchObject({ nome: "Bronze", seguinte: "Prata", faltam: 1, parte: 0.5 });
    expect(nivel(Array(12).fill(certa))).toMatchObject({ nome: "Diamante", seguinte: null, faltam: 0, parte: 1 });
  });
  it("o prémio de um cliente segue a percentagem e os meses; sem percentagem não se inventa", () => {
    expect(premioDoCliente({ cliente_pct: 20, cliente_meses: 1 }, 1232.5)).toBe(246.5);
    expect(premioDoCliente({ cliente_pct: 10, cliente_meses: 3 }, 100)).toBe(30);
    expect(premioDoCliente({ cliente_pct: null, cliente_meses: 1 }, 1000)).toBeNull();
    expect(textoClienteRegra({ cliente_pct: 12.5, cliente_meses: 2 })).toBe("12,5 % das primeiras 2 mensalidades");
    expect(textoClienteRegra({ cliente_pct: null, cliente_meses: 1 })).toMatch(/por definir/);
  });
  it("diz em que pé está", () => {
    expect(situacao(ind({ recusada: true, por_confirmar: true })).texto).toBe("Não conta");
    expect(situacao(ind({ entrou: true })).texto).toMatch(/Falta assinar/);
    expect(situacao(ind({ tipo: "cliente", fase: "perdido" })).texto).toBe("Não avançou");
    expect(textoLinha(linha({ estado: "previsto" }))).toMatch(/contrato/); expect(textoLinha(linha({ estado: "pago", pago_em: "2026-10-20" }))).toBe("Pago a 20 de outubro");
  });
});
describe("indicar", () => {
  const d: NovaIndicacao = { tipo: "cliente", nome: "Rui", empresa: "Prédio", telefone: "912345678", email: "", servicos: [], nota: "", autorizou: true };
  it.each([[{}, null], [{ empresa: "" }, /empresa/], [{ nome: " " }, /nome/], [{ telefone: "" }, /telefone ou o email/], [{ telefone: "91234" }, /telefone/], [{ email: "a@b" }, /email/], [{ autorizou: false }, /contacto/], [{ tipo: "pessoa", empresa: "" }, null]] as const)("%o", (x, r) => {
    const v = faltaNaIndicacao({ ...d, ...x } as NovaIndicacao); if (r === null) expect(v).toBeNull(); else expect(v).toMatch(r);
  });
});
describe("o painel", () => {
  it("uma pessoa que ainda não entrou só espera; o resto decide-se", () => {
    expect(oQueFalta(ind({}))).toMatch(/Quando entrar/); expect(porDecidir(ind({}))).toBe(false);
    expect(porDecidir(ind({ fichas: [{ id: "p", nome: "x", empresa: "y" }] }))).toBe(true);
    expect(porDecidir(ind({ tipo: "cliente" }))).toBe(true); expect(porDecidir(ind({ tipo: "cliente", negocio_id: "n" }))).toBe(false);
    expect(porDecidir(ind({ recusada: true, por_confirmar: true }))).toBe(false);
  });
  it("junta o que se deve a cada pessoa, com o total certo para a base conferir", () => {
    const r = porPagar([ind({ linhas: [linha({ estado: "ganho", valor: 0.1 })] }), ind({ tipo: "cliente", empresa: "Hotel", linhas: [linha({ marco: "cliente", estado: "ganho", valor: 0.2 }), linha({ marco: "cliente", numero: 2, valor: 9 })] }), ind({ quem_id: "q2", quem: "Rui", linhas: [linha({ estado: "ganho", valor: 50 })] })]);
    expect(r.map((p) => [p.quem, p.total])).toEqual([["Rui", 50], ["Ana", 0.3]]); expect(r[1]!.linhas.map((l) => l.texto)).toEqual(["Pessoa · Entrou e assinou", "Hotel · 1.º mês"]);
  });
  it("a classificação põe à frente quem trouxe e deu certo", () => {
    const l = classificacao([ind({}), ind({}), ind({ quem_id: "q2", quem: "Rui", entrou: true, assinou: true }), ind({ quem_id: "q3", quem: "Zé", recusada: true })]);
    expect(l.map((x) => [x.quem, x.certas, x.feitas])).toEqual([["Rui", 1, 1], ["Ana", 0, 2]]);
  });
  it("o pago é o do ano", () => { expect(pagoEm([ind({ linhas: [linha({ estado: "pago", pago_em: "2026-01-02" }), linha({ estado: "pago", pago_em: "2025-12-31" })] })], "2026")).toBe(25); });
  it("as regras escrevem-se com vírgula e não passam erradas", () => {
    const r = { ativo: true, pessoa_entrada: 25, pessoa_6m: 50, pessoa_12m: 25, cliente_pct: 12.5, cliente_meses: 1 }, f = formDasRegras(r);
    expect(f.cliente_pct).toBe("12,5"); expect(regrasDoForm(f)).toEqual({ regras: r });
    expect(regrasDoForm({ ...f, cliente_pct: "" })).toEqual({ regras: { ...r, cliente_pct: null } });
    for (const x of [{ pessoa_entrada: "" }, { pessoa_6m: "-1" }, { cliente_pct: "0" }, { cliente_pct: "101" }, { cliente_meses: "0" }, { cliente_meses: "1,5" }]) expect(regrasDoForm({ ...f, ...x })).toHaveProperty("erro");
  });
});

describe("o exemplo", () => {
  const r = { ativo: false, pessoa_entrada: 25, pessoa_6m: 50, pessoa_12m: 25, cliente_pct: 10, cliente_meses: 3 };
  it("usa as regras da casa e bate certo em qualquer dia", () => {
    for (const hoje of ["2026-12-29", "2027-03-31", "2028-02-29"]) {
      const d = exemploPremios(r, hoje), s = somas(d.indicacoes);
      expect(d.regras.ativo).toBe(true); expect(s.ganho).toBe(240 + 50 + 25); expect(s.pago).toBe(185 * 3 + 25 + 100); expect(nivel(d.indicacoes)).toMatchObject({ nome: "Prata", certas: 5, faltam: 1 });
    }
  });
  it("sem percentagem definida usa uma de exemplo", () => expect(exemploPremios({ ...r, cliente_pct: null }, "2026-12-29").regras.cliente_pct).toBe(20));
  it("somar meses não salta de mês", () => { expect(somaMeses("2027-03-31", -1)).toBe("2027-02-28"); expect(somaMeses("2026-08-31", 6)).toBe("2027-02-28"); expect(somaMeses("2026-12-15", 1)).toBe("2027-01-15"); });
});
