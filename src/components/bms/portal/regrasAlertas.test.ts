import { describe, expect, it } from "vitest";
import { alertasDoCliente, porResponder } from "./regrasAlertas";

const base = { hoje: "2026-12-22", percursos: [], pedidos: [], ativos: [], edificios: [{ id: "e1", nome: "Torre" }], faturas: [], emCurso: [], dinheiro: (n: number) => `${n} €`, dia: (d: string) => d };
const ativo = (x: object) => ({ id: "a1", edificio_id: "e1", nome: "Chiller", piso: "Cobertura", estado: "ok", proxima_inspecao: null, fim_garantia: null, inspecao_obrigatoria: null, ...x }) as never;
const fatura = (x: object) => ({ id: "f1", contrato_id: "k", descricao: "Janeiro", total: 100, vencimento: "2027-01-05", estado: "preparada", pagamento_avisado_em: null, ...x }) as never;

describe("alertas do cliente", () => {
  it("sem nada a tratar, não há alertas", () => expect(alertasDoCliente({ ...base, ativos: [ativo({ proxima_inspecao: "2027-06-01", fim_garantia: "2026-01-01" })] })).toEqual([]));
  it("primeiro o que espera pelo cliente, depois o que está mal", () => {
    const l = alertasDoCliente({ ...base, ativos: [ativo({ estado: "avaria" })], pedidos: [{ id: "p", titulo: "Pintura", estado: "proposta_enviada", valor_proposto: 450 } as never] });
    expect(l.map((a) => a.id)).toEqual(["p:p", "a:a1"]);
    expect(porResponder(l)).toBe(1);
    expect(l[1]!.ir).toEqual({ ed: "e1", ativo: "a1" });
  });
  it("inspeções: em atraso, hoje, a chegar e ainda longe", () => {
    const t = (d: string) => alertasDoCliente({ ...base, ativos: [ativo({ proxima_inspecao: d })] })[0]?.titulo;
    expect(t("2026-12-20")).toBe("Inspeção em atraso: Chiller");
    expect(t("2026-12-22")).toBe("A inspeção de Chiller é hoje");
    expect(t("2027-01-11")).toBe("A inspeção de Chiller é daqui a 20 dias");
    expect(t("2027-03-01")).toBeUndefined();
  });
  it("pagamentos: por pagar, em atraso e já avisado", () => {
    const f = (x: object) => alertasDoCliente({ ...base, faturas: [fatura(x)] })[0];
    expect(f({})).toMatchObject({ titulo: "Pagamento até 2027-01-05", pede: true });
    expect(f({ vencimento: "2026-12-01" })).toMatchObject({ titulo: "Pagamento em atraso", tom: "alerta" });
    expect(f({ pagamento_avisado_em: "2026-12-21" })).toMatchObject({ pede: false });
    expect(f({ estado: "paga" })).toBeUndefined();
  });
  it("o pagamento da venda não aparece duas vezes", () => {
    const p = { id: "p1", proposta: { titulo: "Torre", estado: "aceite" }, contrato: { estado: "assinado" }, fatura: { id: "f1", pagamento_avisado_em: null } } as never;
    expect(alertasDoCliente({ ...base, percursos: [p], faturas: [fatura({})] }).map((a) => a.id)).toEqual(["v:p1"]);
  });
  it("quem está a trabalhar aparece sem nome", () => expect(alertasDoCliente({ ...base, emCurso: [{ id: "t", edificio_id: "e1", ativo_id: null, titulo: "Limpeza", checkin_em: null }] })[0]).toMatchObject({ titulo: "Estamos a trabalhar em Torre", ir: { ed: "e1" } }));
});
