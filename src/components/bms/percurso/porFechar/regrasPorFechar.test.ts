import { describe, expect, it } from "vitest";
import type { Cliente } from "@/lib/bms/tipos";
import { filtrar, negocioDaProposta, porFechar, porMes, quantoDiz, totais, type DocumentoProposta, type FiltroPorFechar } from "./regrasPorFechar";

const cli = (id: string, nome = id) => ({ id, nome, contacto_nome: "Rita", contacto_email: null, contacto_telefone: "912345678" }) as Cliente;
const doc = (cliente_id: string, x: Partial<DocumentoProposta> = {}): DocumentoProposta => ({ id: `${cliente_id}${x.data}${x.titulo}`, cliente_id, tipo: "proposta", titulo: "Proposta", numero: null, data: "2026-03-01", valor: 100, valor_por: "mes", servicos: ["limpeza"], situacao: "enviada", origem: "dropbox", caminho: null, ...x });
const k = (cliente_id: string, estado: string, data_inicio: string) => ({ id: cliente_id + data_inicio, cliente_id, estado, data_inicio }) as never;
const f: FiltroPorFechar = { grupo: "novo", texto: "", quando: "tudo", servico: "", ordem: "recente" };

describe("propostas por fechar", () => {
  it("separa quem nunca foi cliente, quem já é, quem foi e quem aceitou", () => {
    const l = porFechar(
      [doc("novo"), doc("ativo", { data: "2025-01-01", titulo: "a que deu o contrato" }), doc("ativo", { data: "2026-05-01", titulo: "janelas" }), doc("ativo", { data: "2026-06-01", situacao: "adjudicada" }), doc("ativo", { data: null }),
        doc("antigo", { data: "2026-05-01" }), doc("aceite", { situacao: "adjudicada" }), doc("assinado"), doc("assinado", { tipo: "contrato", situacao: "assinado" }), doc("rascunho"), doc("fora", { data: "2020-01-01" })],
      [k("ativo", "ativo", "2025-02-01"), k("ativo", "terminado", "2020-02-01"), k("antigo", "terminado", "2024-01-01"), k("rascunho", "rascunho", "2024-01-01"), k("fora", "ativo", "2025-01-01")],
      ["novo", "ativo", "antigo", "aceite", "assinado", "rascunho", "fora", "vazio"].map((x) => cli(x)), []);
    expect(l.map((x) => [x.cliente.id, x.grupo, x.propostas.length])).toEqual([["novo", "novo", 1], ["ativo", "ativo", 1], ["antigo", "antigo", 1], ["aceite", "aceite", 1], ["assinado", "aceite", 1], ["rascunho", "novo", 1]]);
    expect(l[1]!.propostas[0]!.titulo).toBe("janelas");
  });
  it("diz quem já está no Pipeline; um perdido ou já em serviço não conta", () => {
    const l = porFechar([doc("a"), doc("b"), doc("c")], [], [cli("a"), cli("b"), cli("c")], [{ id: "n1", cliente_id: "a", fase: "lead" }, { id: "n2", cliente_id: "b", fase: "perdido" }, { id: "n3", cliente_id: "c", fase: "em_servico" }]);
    expect(l.map((x) => x.negocioId)).toEqual(["n1", null, null]);
  });
  it("filtra por texto sem acentos, tempo e serviço, e ordena", () => {
    const l = porFechar([doc("a", { data: "2024-01-01", valor: 900 }), doc("a", { data: "2026-02-01", titulo: "Portaria", servicos: ["concierge"] }), doc("b", { data: "2025-12-31", valor: 500 }), doc("c", { data: null })], [], [cli("a", "Clínica São João"), cli("b", "Hotel"), cli("c", "Sem data")], []);
    const nomes = (x: Partial<FiltroPorFechar>) => filtrar(l, { ...f, ...x }, "2026-12-30").map((y) => `${y.cliente.id}${y.propostas.length}`);
    expect(nomes({})).toEqual(["a2", "b1", "c1"]); expect(nomes({ texto: "sao clin" })).toEqual(["a2"]); expect(nomes({ texto: "portaria" })).toEqual(["a1"]);
    expect(nomes({ quando: "12m" })).toEqual(["a1", "b1"]); expect(nomes({ quando: "2024" })).toEqual(["a1"]); expect(nomes({ servico: "concierge" })).toEqual(["a1"]); expect(nomes({ ordem: "valor" })).toEqual(["a2", "b1", "c1"]); expect(nomes({ grupo: "ativo" })).toEqual([]);
  });
  it("soma só a última proposta de cada um, sem misturar por mês com uma vez", () => {
    const l = porFechar([doc("a", { valor: 300 }), doc("a", { data: "2025-01-01", valor: 9999 }), doc("b", { valor: 1200, valor_por: "ano" }), doc("c", { valor: 80, valor_por: "vez" }), doc("d", { valor: 50, valor_por: null }), doc("e", { valor: null })], [], ["a", "b", "c", "d", "e"].map((x) => cli(x)), []);
    expect(totais(l)).toEqual({ clientes: 5, propostas: 6, mes: 400, vez: 80, semValor: 2 }); expect(porMes({ valor: 0, valor_por: "mes" })).toBeNull();
    expect(quantoDiz({ valor: 50, valor_por: null })).not.toMatch(/mês|vez/);
  });
  it("retomar leva o cliente, o contacto e o valor só quando é por mês", () => {
    const d = doc("a", { titulo: "Prop 7", data: "2026-07-17", valor: 630.61, servicos: ["limpeza", "fm"] }), n = negocioDaProposta({ cliente: cli("a", "Hotel"), grupo: "novo" }, d);
    expect(n).toMatchObject({ titulo: "Hotel", cliente_id: "a", fase: "lead", servicos: ["limpeza"], valor_mensal: 630.61, contacto_telefone: "912345678" }); expect(n.notas).toMatch(/«Prop 7», de 17 de julho de 2026: 630,61\s€ por mês\.$/);
    expect(negocioDaProposta({ cliente: cli("a"), grupo: "novo" }, { ...d, valor_por: "vez" }).valor_mensal).toBeNull();
  });
});
