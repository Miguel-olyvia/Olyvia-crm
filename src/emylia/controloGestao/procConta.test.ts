import { describe, expect, it } from "vitest";
import { PROC_CONTA } from "./maquete/maquete.js";
import processo from "./processo.json";

/* Regras de «quantos estão hoje em cada etapa» (Ligações · camada Processo), sobre um D sintético com a forma de montarDados.ts. */
type Neg = Record<string, unknown>;
const neg = (o: Neg): Neg => ({ estado: "aberto", anulado: false, fase: 0, vd: false, orc: [], ct: [], fat: [], adendas: [], obra_ids: [], ...o });
const orc = (estado: string, o: Neg = {}) => ({ id: estado + Math.random(), versao: 1, adenda: false, aprovacao: null, estado, ...o });
const ct = (estado: string, o: Neg = {}) => ({ estado, ec: null, ec_em: null, adenda: false, subst: false, pos: [], ...o });
const fat = (validado: boolean, o: Neg = {}) => ({ adenda: false, pag: validado ? [{ validado: "2026-11-01", recusado: null }] : [], ...o });
const tar = (estado: string) => ({ estado });
const obra = (id: string, estado: string, plano: string, tarefas: string[] = [], imp: string[] = []) => ({
  id, estado, pl: { estado: plano, imp: imp.map((e) => ({ estado: e })) }, fases: [{ tarefas: tarefas.map(tar) }],
});

const D = {
  negocios: [
    neg({ fase: 0 }), neg({ fase: 0, estado: "perdido" }),
    neg({ fase: 1 }),
    neg({ fase: 2 }),
    neg({ fase: 3, orc: [orc("rascunho")] }),
    neg({ fase: 3, orc: [orc("rascunho", { aprovacao: "aprovada" })] }),
    neg({ fase: 3, orc: [orc("substituido", { versao: 1 }), orc("enviado", { versao: 2 })] }),
    neg({ fase: 4, orc: [orc("aceite")] }),
    neg({ fase: 4, orc: [orc("aceite")], ct: [ct("pending_signature")] }),
    neg({ fase: 4, orc: [orc("aceite")], ct: [ct("signed")] }),
    neg({ fase: 4, orc: [orc("aceite")], ct: [ct("signed")], fat: [fat(false)] }),
    neg({ fase: 5, estado: "ganho", orc: [orc("aceite")], obra_ids: ["o1"], ct: [ct("signed", { ec: "EC-1", ec_em: "2026-11-02", pos: [{ estado: "pending" }, { estado: "ordered" }] })], fat: [fat(true), fat(false)] }),
    neg({ fase: 5, estado: "ganho", orc: [orc("aceite")], obra_ids: ["o2"], ct: [ct("signed", { ec: "EC-2", ec_em: "2026-11-03", pos: [{ estado: "received" }, { estado: "partially_received" }] }), ct("signed", { subst: true })], fat: [fat(true)] }),
    neg({ fase: 4, estado: "perdido", anulado: true }),
    neg({ fase: 4, vd: true }),
  ],
  obras: [
    obra("o1", "planeada", "aprovado", ["por_fazer"]),
    obra("o2", "em_curso", "em curso", ["em_curso", "feita", "validada"], ["aberto", "decidido"]),
    obra("o3", "em_curso", "em curso", ["por_fazer", "por_fazer"]),
    obra("o4", "planeada", "por aprovar"),
    obra("o5", "concluida", "concluída", ["validada"]),
  ],
  extra: { inv: { reservas_ec: { contratos: 7 } }, portal: { avisos_ao_cliente: [{ n: 2, estado: "pendente" }, { n: 5, estado: "falhado" }, { n: 1, estado: "pendente" }] } },
};

const conta = (id: string) => {
  const r = PROC_CONTA[id].f(D);
  return Array.isArray(r) ? r.length : r;
};

describe("PROC_CONTA (quantos estão hoje em cada etapa)", () => {
  it("só tem regras para etapas que existem no processo.json, e todas com unidade e regra escrita", () => {
    const ids = new Set(processo.etapas.map((e) => e.id));
    expect(Object.keys(PROC_CONTA).filter((k) => !ids.has(k))).toEqual([]);
    for (const r of Object.values(PROC_CONTA)) {
      expect(r.un).toHaveLength(2);
      expect(r.regra.length).toBeGreaterThan(10);
    }
  });

  it("fases do negócio: só os abertos (perdidos e anulados fora)", () => {
    expect(conta("p.neg.fase0.criar")).toBe(1);
    expect(conta("p.neg.fase0.contactar")).toBe(1);
    expect(conta("p.neg.fase1.marcar_visita")).toBe(1);
  });

  it("orçamento: rascunho sem/com aprovação, enviado (o substituído não conta), aceite sem contrato", () => {
    expect(conta("p.neg.fase2.fechar")).toBe(1);
    expect(conta("p.neg.fase3.orcamento")).toBe(1);
    expect(conta("p.neg.fase3.proposta")).toBe(1);
    expect(conta("p.neg.fase3.decisao")).toBe(1);
  });

  it("contrato, assinatura, 1.ª fatura e EC à espera do arranque", () => {
    expect(conta("p.neg.fase4.contrato")).toBe(1);
    expect(conta("p.neg.fase4.assinatura")).toBe(1);
    expect(conta("p.neg.fase4.fatura1")).toBe(1);
    // n.º 12 tem EC e a obra o1 ainda planeada; n.º 13 tem a obra o2 em curso
    expect(conta("p.neg.fase5.ec")).toBe(1);
  });

  it("obras: plano por aprovar / aprovado, arranque sem tarefas começadas, concluídas", () => {
    expect(conta("p.obra.plano_gerar")).toBe(1);
    expect(conta("p.obra.plano_aprovar")).toBe(1);
    expect(conta("p.obra.arrancar")).toBe(1);
    expect(conta("p.obra.encerrar")).toBe(1);
  });

  it("tarefas, imprevistos e parcelas", () => {
    expect(conta("p.obra.tarefas")).toBe(1);
    expect(conta("p.obra.validar")).toBe(1);
    expect(conta("p.obra.imprevistos")).toBe(1);
    expect(conta("p.fat.parcelas")).toBe(1);
  });

  it("variantes: venda direta, perdido, anulado, contrato substituído", () => {
    expect(conta("p.neg.var.venda_direta")).toBe(1);
    expect(conta("p.neg.var.perder")).toBe(1);
    expect(conta("p.neg.var.anular_contrato")).toBe(1);
    expect(conta("p.neg.var.contrato_substituido")).toBe(1);
  });

  it("compras e avisos: POs por estado, EC com reservas e avisos pendentes (números dos blocos)", () => {
    expect(conta("p.comp.po_pedido")).toBe(1);
    expect(conta("p.comp.po_aprovar_enviar")).toBe(1);
    expect(conta("p.comp.rececao")).toBe(1);
    expect(conta("p.comp.ec_reserva")).toBe(7);
    expect(conta("p.fat.avisos")).toBe(3);
  });

  it("sem os blocos extra devolve null (o ecrã mostra «—»), e não rebenta com D vazio", () => {
    expect(PROC_CONTA["p.comp.ec_reserva"].f({})).toBeNull();
    expect(PROC_CONTA["p.fat.avisos"].f({})).toBeNull();
    for (const r of Object.values(PROC_CONTA)) expect(() => r.f({})).not.toThrow();
  });
});
