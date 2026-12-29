import { describe, expect, it } from "vitest";
import { CARGOS, PROCURA_VAZIA, cabem, filaDeHoje, gruposFrios, notaDaData, numeroDe, pedidoDaProcura, podePedir, procurarFrios, type Frio } from "./regrasColdCalls";

const f = (id: string, x: Partial<Frio> = {}): Frio => ({ id, apollo_id: null, nome: id, cargo: null, empresa: null, empresa_site: null, empresa_telefone: null, setor: null, trabalhadores: null, cidade: null, telefone: "912345678", email: null, linkedin: null, notas: null, estado: "por_ligar", chamadas: 0, ultima_chamada_em: null, proximo_contacto: null, negocio_id: null, tem_email: null, tem_telemovel: null, revelado_em: null, telemovel: "nao_pedido", created_at: "2026-12-01T10:00:00Z", ...x });
const HOJE = "2026-12-29";
describe("a fila", () => {
  const l = [f("novo"), f("geral", { telefone: null, empresa_telefone: "213000000" }), f("sem", { telefone: null }), f("tenta", { estado: "a_tentar", proximo_contacto: "2026-12-28" }), f("volta", { estado: "voltar", proximo_contacto: HOJE }), f("depois", { estado: "voltar", proximo_contacto: "2027-01-04" }), f("nao", { estado: "nao_ligar" }), f("lead", { estado: "interessado" })];
  it("primeiro o combinado, depois quem tem telemóvel, e nunca quem pediu para não ser contactado", () => { expect(filaDeHoje(l, HOJE).map((x) => x.id)).toEqual(["volta", "tenta", "novo", "geral"]); });
  it("cada contacto fica num só grupo e nenhum se perde", () => {
    const g = gruposFrios(l, HOJE); expect(g.sem_numero.map((x) => x.id)).toEqual(["sem"]); expect(g.depois.map((x) => x.id)).toEqual(["depois"]); expect(g.fechados.map((x) => x.id).sort()).toEqual(["lead", "nao"]);
    expect(Object.values(g).flat()).toHaveLength(l.length);
  });
  it("o número geral diz-se que é geral", () => { expect(numeroDe(l[1]!)).toEqual({ numero: "213000000", geral: true }); expect(numeroDe(l[2]!)).toBeNull(); });
  it("procura sem acentos, e a data diz-se por palavras", () => { expect(procurarFrios([f("a", { empresa: "Clínica" })], "clinica")).toHaveLength(1); expect(notaDaData(l[3]!, HOJE)).toMatch(/Era para 28/); expect(notaDaData(l[4]!, HOJE)).toMatch(/hoje/); });
});
describe("o Apollo", () => {
  it("só se paga o que falta", () => {
    expect(podePedir(f("a"))).toEqual({ contacto: false, telemovel: false });
    const ap = { apollo_id: "x".repeat(24), telefone: null };
    expect(podePedir(f("a", ap))).toEqual({ contacto: true, telemovel: true }); expect(podePedir(f("a", { ...ap, revelado_em: "x" }))).toEqual({ contacto: false, telemovel: true });
    expect(podePedir(f("a", { ...ap, tem_telemovel: false })).telemovel).toBe(false); expect(podePedir(f("a", { ...ap, telemovel: "a_chegar" })).telemovel).toBe(false); expect(podePedir(f("a", { ...ap, estado: "nao_ligar" }))).toEqual({ contacto: false, telemovel: false });
  });
  it("sem saber os créditos não se pede nada", () => { expect(cabem(undefined, 1)).toBe(false); const e = { gastos: 292, limite: 300, pode_limite: false, hoje: 0 }; expect([cabem(e, 1), cabem(e, 9)]).toEqual([true, false]); });
  it("nunca se procura sem dizer quem, nem fora de Portugal; todos os cargos cabem no pedido", () => {
    expect(pedidoDaProcura({ ...PROCURA_VAZIA, cargos: [] })).toBeNull(); expect(pedidoDaProcura({ ...PROCURA_VAZIA, locais: [] })!.locais).toEqual(["Portugal"]);
    const tudo = pedidoDaProcura({ ...PROCURA_VAZIA, cargos: CARGOS.map((c) => c.nome), outroCargo: "porteiro" })!; expect(tudo.cargos).toHaveLength(20); expect(tudo.cargos).toContain("porteiro");
  });
});
