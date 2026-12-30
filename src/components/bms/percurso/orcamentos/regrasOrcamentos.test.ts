import { describe, expect, it } from "vitest";
import type { Negocio } from "@/lib/bms/tipos";
import { NINGUEM, SEM_FILTRO, filtrarOrcamentos, juntarOrcamentos, type LinhaP } from "./regrasOrcamentos";

const n = (id: string, d: Partial<Negocio> = {}) => ({ id, titulo: `Negócio ${id}`, fase: "proposta", servicos: ["limpeza"], valor_mensal: null, ...d }) as Negocio;
const p = (negocio_id: string, d: Partial<LinhaP> = {}): LinhaP => ({ id: `p${negocio_id}`, negocio_id, titulo: "", estado: "enviada", linhas: [{ servico: "concierge", descricao: "", valor: 100 }], valor_mes: 1000, periodicidade: "Mensal", validade: "2030-02-01", created_at: "2030-01-01T10:00:00Z", numero: 7, versao: 1, ...d });
const pedido = { id: "a", negocio_id: "d", tabela: 900, preco: 700, motivo: "x", pedido_nome: "Ana", pedido_em: "", aprovado: null, decidido_nome: null, decidido_em: null, nota: null };
const l = juntarOrcamentos({
  hoje: "2030-01-15", negocios: [n("a", { fecha_pessoa_id: "x" }), n("b"), n("c"), n("d", { fase: "orcamento" }), n("e", { fase: "perdido" }), n("f"), n("g")],
  propostas: [p("a", { versao: 2 }), p("a", { versao: 1, estado: "recusada" }), p("b", { validade: "2030-01-10" }), p("c", { estado: "aceite", valor_mes: 5000 }), p("e")], rascunhos: [{ negocio_id: "d", updated_at: "2030-01-02", servicos: ["concierge"], portaria: 700 }, { negocio_id: "f", updated_at: "2030-01-03", servicos: null, portaria: null, total: 400, unico: "true" }],
  pedidos: [pedido], trouxe: new Map([["a", "Rui"]]), pessoas: new Map([["x", "Ana"]]),
});
const de = (id: string) => l.find((x) => x.negocio.id === id)!;

describe("a lista de orçamentos", () => {
  it("fica a última versão de cada um, com o estado certo", () => {
    expect(l).toHaveLength(6); expect(de("a").numero).toBe("N.º 7, versão 2"); expect([de("a").estado, de("b").estado, de("c").estado, de("d").estado, de("e").estado, de("f").estado]).toEqual(["enviado", "expirado", "adjudicado", "aprovacao", "perdido", "rascunho"]);
  });
  it("os que esperam pela gerência vêm primeiro", () => expect(l[0]!.negocio.id).toBe("d"));
  it("o valor é por ano; um trabalho de uma só vez conta uma vez", () => { expect(de("a").ano).toBe(12_000); expect(de("d").ano).toBe(8400); expect(de("f")).toMatchObject({ ano: 400, vez: true, mes: null }); });
  it("filtra por estado, serviço, valor, quem trouxe, quem fecha e texto", () => {
    const f = (d: Partial<typeof SEM_FILTRO>) => filtrarOrcamentos(l, { ...SEM_FILTRO, ...d }).map((x) => x.negocio.id).sort().join("");
    expect(f({ estado: "enviado" })).toBe("a"); expect(f({ servico: "limpeza" })).toBe("f"); expect(f({ valor: "mais50" })).toBe("c"); expect(f({ trouxe: "Rui" })).toBe("a"); expect(f({ trouxe: NINGUEM })).toBe("bcdef"); expect(f({ fecha: "Ana" })).toBe("a"); expect(f({ texto: "NEGOCIO B" })).toBe("b");
  });
});
