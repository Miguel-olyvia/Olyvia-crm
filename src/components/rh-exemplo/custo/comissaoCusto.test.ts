// A comissão no custo do RH: nunca a calculada E a confirmada; a confirmada sai dos lançamentos do período com o código da
// regra (os mesmos que saem dos avulsos); anulada a confirmada volta a calculada; mês fechado sem confirmada fica fora do total.
import { describe, expect, it } from "vitest";
import type { HrProcessamentoLancamento } from "@/components/rh-exemplo/tipos";
import { comissaoDaPessoa, comissaoParaContas, eLancamentoDeComissao, type DadosComissoesRh, type PessoaComissaoRh } from "./comissaoCusto";

const COD = "cod-com";
const dados = (pessoas: PessoaComissaoRh[], codigo: DadosComissoesRh["codigo"] = { id: COD, codigo: "COM", nome: "Comissão", activo: true }): DadosComissoesRh => ({
  mes: "2026-09", codigo, periodo: { id: "per", estado: "aberto" }, pessoas,
});
const pessoa = (calculada: number, confirmada: number | null = null): PessoaComissaoRh => ({
  pessoa_id: "p1", calculada,
  confirmada: confirmada === null ? null : { valor: confirmada, lancamento_ids: ["rpc-1"], detalhe: null },
  estado: "x",
  linhas: calculada === 0 ? [] : [{ negocio_id: "n1", numero: 1101, evento: "fecho", comissao_total: calculada, valor: calculada }],
});
const lanc = (id: string, valor: number, extra: Partial<HrProcessamentoLancamento> = {}): HrProcessamentoLancamento => ({
  id, periodo_id: "per", pessoa_id: "p1", organization_id: "o", descricao: id, valor, tipo: "manual", codigo_processamento_id: COD,
  anulado_em: null, anulado_por: null, anulado_motivo: null, created_at: "2026-09-20", created_by: null, updated_at: "", updated_by: null, ...extra,
});

describe("eLancamentoDeComissao", () => {
  it("so os manuais com o codigo da regra; sem codigo, nenhum", () => {
    expect(eLancamentoDeComissao(lanc("a", 1), COD)).toBe(true);
    expect(eLancamentoDeComissao(lanc("a", 1, { codigo_processamento_id: "outro" }), COD)).toBe(false);
    expect(eLancamentoDeComissao(lanc("a", 1, { tipo: "km" }), COD)).toBe(false);
    expect(eLancamentoDeComissao(lanc("a", 1, { tipo: undefined }), COD)).toBe(true);
    expect(eLancamentoDeComissao(lanc("a", 1), null)).toBe(false);
    expect(eLancamentoDeComissao(lanc("a", 1, { codigo_processamento_id: null }), undefined)).toBe(false);
  });
});

describe("comissaoDaPessoa: nunca as duas", () => {
  it("sem dados, ou sem nada para a pessoa, nao ha comissao", () => {
    expect(comissaoDaPessoa(null, "p1", false)).toBeNull();
    expect(comissaoDaPessoa(dados([]), "p1", false)).toBeNull();
    expect(comissaoDaPessoa(dados([pessoa(0)]), "p1", false, [])).toBeNull();
  });

  it("so calculada: conta a calculada", () => {
    const c = comissaoDaPessoa(dados([pessoa(300)]), "p1", false, []);
    expect(c).toMatchObject({ valor: 300, estado: "calculada", entraNoTotal: true, confirmada: null, diferenca: null, lancamentoIds: [] });
    expect(comissaoParaContas(c)).toEqual({ valor: 300, estado: "calculada" });
  });

  it("com confirmada (dos lancamentos): conta so a confirmada; a calculada e so a diferenca a acertar", () => {
    const c = comissaoDaPessoa(dados([pessoa(300)]), "p1", false, [lanc("c1", 200), lanc("c2", 80), lanc("x", 50, { codigo_processamento_id: "outro" })]);
    expect(c).toMatchObject({ valor: 280, estado: "confirmada", entraNoTotal: true, calculada: 300, confirmada: 280, diferenca: -20, lancamentoIds: ["c1", "c2"] });
    expect(comissaoParaContas(c)).toEqual({ valor: 280, estado: "confirmada" });
  });

  it("confirmada igual a calculada: sem diferenca", () => {
    expect(comissaoDaPessoa(dados([pessoa(300)]), "p1", false, [lanc("c1", 300)])?.diferenca).toBeNull();
  });

  it("confirmada sem calculada (lancada a mao) conta na mesma", () => {
    expect(comissaoDaPessoa(dados([]), "p1", false, [lanc("c1", 150)])).toMatchObject({ valor: 150, estado: "confirmada", calculada: 0, diferenca: 150 });
  });

  it("confirmada anulada volta a calculada", () => {
    const c = comissaoDaPessoa(dados([pessoa(300, 300)]), "p1", false, [lanc("c1", 300, { anulado_em: "2026-09-25", anulado_motivo: "Engano" })]);
    expect(c).toMatchObject({ valor: 300, estado: "calculada", confirmada: null, lancamentoIds: [] });
  });

  it("sem lista de lancamentos usa a confirmada da RPC; sem codigo na regra nao ha confirmada dos lancamentos", () => {
    expect(comissaoDaPessoa(dados([pessoa(300, 250)]), "p1", false)).toMatchObject({ valor: 250, estado: "confirmada", lancamentoIds: ["rpc-1"] });
    expect(comissaoDaPessoa(dados([pessoa(300)], null), "p1", false, [lanc("c1", 300)])).toMatchObject({ estado: "calculada", valor: 300 });
  });
});

describe("comissaoDaPessoa: mes fechado", () => {
  it("sem confirmada: a calculada mostra-se «nao confirmada no fecho» e NAO entra no total", () => {
    const c = comissaoDaPessoa(dados([pessoa(300)]), "p1", true, []);
    expect(c).toMatchObject({ valor: 300, estado: "naoConfirmadaNoFecho", entraNoTotal: false });
    expect(comissaoParaContas(c)).toBeNull();
  });

  it("com confirmada: conta a confirmada, como num mes aberto", () => {
    const c = comissaoDaPessoa(dados([pessoa(300)]), "p1", true, [lanc("c1", 300)]);
    expect(c).toMatchObject({ estado: "confirmada", entraNoTotal: true, valor: 300 });
  });
});
