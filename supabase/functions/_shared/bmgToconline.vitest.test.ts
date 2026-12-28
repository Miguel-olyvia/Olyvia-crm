/**
 * @vitest-environment node
 *
 * 28/12/2026: as cobranças da BMG Services no TOConline. O TOConline e a base são simulados: aqui nada sai de verdade.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { verificarPagamentos } from "./erpVerificar.ts";
import { ErroToc, lerEstado, recebidoDe } from "./toconline.ts";
import type { Ctx, Sb } from "./toconlineServidor.ts";
import { comprasPorPagar, Duvida, emitir, erroDaBase, pedidoDaCobranca, procurarEmitida, recuperar, Saiu, SemProcura, testar, type DadosCobranca } from "./bmgToconline.ts";

const D: DadosCobranca = {
  fatura_id: "f1", org: "o1", estado: "preparada", documento: null, referencia: "OLYVIA BMG f1", linha: "Limpeza (01/01/2027 a 31/01/2027)",
  valor: "100.00", iva_taxa: 23, total: "123.00", data: "2026-12-28", vencimento: "2027-01-08", falta: null,
  cliente: { nif: "500000000", nome: "Cliente de Ensaio", morada: "Rua do Ensaio 1, 1000-001 Lisboa", cp: "1000-001" },
};
const SERIES = { data: [{ id: "1", attributes: { document_type: "FT", prefix: "2026", at_status: "active", atcud_prefix: "X", is_default: true } }] };
const doc = (o: Record<string, unknown> = {}) => ({ id: "77", attributes: { document_no: "FT 2026/1", gross_total: 123, pending_total: 123, status: 1, external_reference: D.referencia, ...o } });

type Rota = (metodo: string, caminho: string, corpo?: unknown) => unknown;
/** O TOConline: responde pelas rotas de `extra`; o que faltar tem uma resposta normal. */
function toc(extra: Rota = () => undefined, ligacao: Record<string, unknown> = {}) {
  const pedidos: string[] = [], corpos: unknown[] = [];
  const pedir = vi.fn(async (metodo: string, caminho: string, corpo?: unknown) => {
    pedidos.push(`${metodo} ${caminho.split("?")[0]}`); corpos.push(corpo);
    const r = extra(metodo, caminho, corpo);
    if (r instanceof Error) throw r;
    if (r !== undefined) return r;
    if (caminho.startsWith("/api/commercial_document_series")) return SERIES;
    if (caminho.startsWith("/api/taxes")) return { data: [{ id: "9", attributes: { tax_country_region: "PT", tax_percentage: 23 } }] };
    if (metodo === "GET" && caminho.includes("external_reference")) return { data: [] };
    if (metodo === "GET" && caminho.startsWith("/api/customers")) return { data: [{ id: "3" }] };
    if (metodo === "POST" && caminho === "/api/v1/commercial_sales_documents") return { ...doc().attributes, id: "77" };
    if (caminho.startsWith("/api/commercial_sales_documents")) return { data: doc() };
    return {};
  });
  return { ctx: { seg: {}, ligacao, toc: { pedir, base: "" } } as unknown as Ctx, pedidos, corpos };
}
/** A base: a reserva diz `acao`; `falha` faz falhar uma função. */
function base(acao: "emitir" | "ja" | "a_meio" = "emitir", o: { dados?: Partial<DadosCobranca>; pedidoEm?: string; falha?: string } = {}) {
  const chamadas: { f: string; a: Record<string, unknown> }[] = [];
  const sb = { from: () => null, rpc: async (f: string, a: Record<string, unknown>) => {
    chamadas.push({ f, a });
    if (o.falha === f) return { data: null, error: { code: "08006", message: "sem base" } };
    return { data: f === "bmg_beta_toc_reservar" ? { acao, dados: { ...D, ...o.dados }, documento: { numero: "FT 2026/1", erp_id: "77", total: 123, pedido_em: o.pedidoEm ?? "2026-12-28T10:00:00Z" } } : null, error: null };
  } } as unknown as Sb;
  return { sb, nomes: () => chamadas.map((c) => c.f), chamadas };
}
const AGORA = Date.parse("2026-12-28T10:10:00Z"), POST = "POST /api/v1/commercial_sales_documents";
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("o pedido", () => {
  it("leva o que a base diz, sem inventar nada", () => {
    expect(pedidoDaCobranca(D, "2026")).toMatchObject({ tipo: "FT", serie: "2026", referencia: "OLYVIA BMG f1", linhas: [{ base: 100, taxa: 23 }], cliente: { nif: "500000000", cp: "1000-001" } });
  });
  it("recusa um total que não bate e um IVA que não existe", () => {
    expect(() => pedidoDaCobranca({ ...D, total: 120 }, null)).toThrow(/total/);
    expect(() => pedidoDaCobranca({ ...D, iva_taxa: 13 }, null)).toThrow(/IVA/);
  });
});

describe("emitir", () => {
  it("reserva, emite uma vez e guarda", async () => {
    const t = toc(), b = base();
    expect(await emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).toEqual({ numero: "FT 2026/1", id: "77", total: 123, repetida: false });
    expect(t.pedidos.filter((p) => p === POST)).toHaveLength(1);
    expect(b.nomes()).toEqual(["bmg_beta_toc_reservar", "bmg_beta_toc_emitida"]);
    expect(b.chamadas[0].a).toEqual({ p_fatura: "f1", p_uid: "u1" });
  });
  it("não reserva nada sem o total que a pessoa viu, sem série, com uma série errada ou com dados em falta", async () => {
    const casos: [DadosCobranca, unknown, Rota?, Record<string, unknown>?][] = [
      [D, 120], [D, undefined], [D, 123, (_m, c) => (c.startsWith("/api/commercial_document_series") ? { data: [] } : undefined)], [D, 123, undefined, { serie_ft: "OUTRA" }],
      [{ ...D, falta: "Falta o NIF do cliente. Escreve-o na ficha dele." }, 123], [{ ...D, iva_taxa: 0, total: 100 }, 100],
    ];
    for (const [d, visto, rota, lig] of casos) {
      const t = toc(rota, lig), b = base();
      await expect(emitir(b.sb, t.ctx, d, visto, "u1", AGORA)).rejects.toThrow();
      expect(b.nomes()).toEqual([]); expect(t.pedidos).not.toContain(POST);
    }
  });
  it("com o TOConline em baixo, pára antes de reservar", async () => {
    const t = toc(() => new TypeError("fetch failed")), b = base();
    await expect(emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).rejects.toThrow("fetch failed");
    expect(b.nomes()).toEqual([]);
  });
  it("recusada pelo TOConline: fica anotada e pode tentar-se outra vez", async () => {
    const t = toc((m, c) => (m === "POST" && c.includes("/v1/") ? new ErroToc("TOConline: a série não está comunicada", 422) : undefined)), b = base();
    await expect(emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).rejects.toThrow(/série/);
    expect(b.nomes()).toEqual(["bmg_beta_toc_reservar", "bmg_beta_toc_recusada"]);
  });
  it.each([["tempo esgotado", new TypeError("timeout")], ["erro 500", new ErroToc("x", 500)], ["408", new ErroToc("x", 408)]])("sem resposta certa (%s): dúvida, e nunca se dá por recusada", async (_n, falha) => {
    const t = toc((m, c) => (m === "POST" && c.includes("/v1/") ? falha : undefined)), b = base();
    await expect(emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).rejects.toBeInstanceOf(Duvida);
    expect(b.nomes()).toEqual(["bmg_beta_toc_reservar"]);
    expect(t.pedidos.filter((p) => p === POST)).toHaveLength(1);
  });
  it("sem resposta, mas afinal saiu: encontra-a pela referência e guarda-a", async () => {
    let saiu = false;
    const t = toc((m, c) => { if (m === "POST" && c.includes("/v1/")) { saiu = true; return new TypeError("timeout"); } return saiu && c.includes("external_reference") ? { data: [doc()] } : undefined; }), b = base();
    expect((await emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).numero).toBe("FT 2026/1");
    expect(b.nomes()).toEqual(["bmg_beta_toc_reservar", "bmg_beta_toc_emitida"]);
  });
  it("já existia uma com a nossa referência: usa-a e não emite outra", async () => {
    const t = toc((_m, c) => (c.includes("external_reference") ? { data: [doc()] } : undefined)), b = base();
    expect(await emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).toMatchObject({ numero: "FT 2026/1", repetida: true });
    expect(t.pedidos).not.toContain(POST);
  });
  it("se o TOConline não responder à procura, não emite nem reserva", async () => {
    for (const falha of [new ErroToc("x", 500), new ErroToc("x", 429), new TypeError("rede")]) {
      const t = toc((_m, c) => (c.includes("external_reference") ? falha : undefined)), b = base();
      await expect(emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).rejects.toThrow();
      expect(b.nomes()).toEqual([]); expect(t.pedidos).not.toContain(POST);
    }
  });
  it("a meio e com o TOConline em baixo: diz que não se sabe, sem oferecer «não saiu»; e procura mesmo que a ficha tenha mudado", async () => {
    const t = toc((_m, c) => (c.includes("external_reference") ? new ErroToc("x", 503) : undefined)), b = base("a_meio"), e = await emitir(b.sb, t.ctx, { ...D, a_meio: true, falta: "O NIF está errado." }, 123, "u1", AGORA).catch((x) => x);
    expect(e).not.toBeInstanceOf(Duvida); expect(e.message).toMatch(/não se sabe/);
    const t2 = toc((_m, c) => (c.includes("external_reference") ? { data: [doc()] } : undefined)), b2 = base("a_meio");
    expect((await emitir(b2.sb, t2.ctx, { ...D, a_meio: true, falta: "O NIF está errado." }, 123, "u1", AGORA)).numero).toBe("FT 2026/1");
  });
  it("se o TOConline não aceitar nenhum filtro da referência, emite na mesma", async () => {
    const t = toc((_m, c) => (c.includes("external_reference") ? new ErroToc("filtro", 400) : undefined)), b = base();
    expect((await emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).numero).toBe("FT 2026/1");
  });
  it("saiu e a base falhou a guardar: diz o número e não deixa emitir outra", async () => {
    const b = base("emitir", { falha: "bmg_beta_toc_emitida" }), e = await emitir(b.sb, toc().ctx, D, 123, "u1", AGORA).catch((x) => x);
    expect(e).toBeInstanceOf(Saiu); expect(e.numero).toBe("FT 2026/1"); expect(b.nomes()).not.toContain("bmg_beta_toc_recusada");
  });
  it("já emitida: devolve a mesma sem falar com o TOConline", async () => {
    const t = toc(), b = base("ja");
    expect(await emitir(b.sb, t.ctx, { ...D, documento: "FT 2026/1" }, 123, "u1", AGORA)).toMatchObject({ numero: "FT 2026/1", repetida: true });
    expect(t.pedidos).toEqual([]);
  });
  it("a meio: nunca emite. Há pouco tempo pede para esperar, depois diz que há dúvida", async () => {
    const t = toc(), b = base("a_meio");
    await expect(emitir(b.sb, t.ctx, D, 123, "u1", Date.parse("2026-12-28T10:01:00Z"))).rejects.toThrow(/dois minutos/);
    await expect(emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).rejects.toBeInstanceOf(Duvida);
    expect(t.pedidos).not.toContain(POST);
  });
  it("a cobrança mudou entre o que se viu e a reserva: não emite e larga a reserva", async () => {
    const t = toc(), b = base("emitir", { dados: { total: 246 } });
    await expect(emitir(b.sb, t.ctx, D, 123, "u1", AGORA)).rejects.toThrow(/mudou/);
    expect(t.pedidos).not.toContain(POST); expect(b.nomes()).toEqual(["bmg_beta_toc_reservar", "bmg_beta_toc_recusada"]);
  });
});

describe("procurar pela referência", () => {
  it("não aceita uma anulada nem outra referência, e uma falha não passa por «não existe»", async () => {
    const com = (l: unknown) => toc((_m, c) => (c.includes("external_reference") ? l : undefined)).ctx.toc.pedir;
    expect(await procurarEmitida(com({ data: [doc({ status: 4 }), doc({ status: 0 })] }), D.referencia)).toBeNull();
    expect(await procurarEmitida(com({ data: [] }), D.referencia)).toBeNull();
    // filtro ignorado, ou uma resposta que não é uma lista: não se sabe
    await expect(procurarEmitida(com({ data: [doc({ external_reference: "OUTRA" })] }), D.referencia)).rejects.toBeInstanceOf(SemProcura);
    await expect(procurarEmitida(com({}), D.referencia)).rejects.toBeInstanceOf(SemProcura);
    await expect(procurarEmitida(com(new ErroToc("x", 500)), D.referencia)).rejects.toThrow();
  });
});

it("recuperar: guarda as que saíram e nunca emite", async () => {
  const t = toc((_m, c) => (c.includes("external_reference") && c.includes("f1") ? { data: [doc()] } : undefined)), b = base();
  expect(await recuperar(b.sb, t.ctx.toc.pedir, [{ fatura_id: "f1", referencia: D.referencia }, { fatura_id: "f2", referencia: "OLYVIA BMG x2" }])).toBe(1);
  expect(b.nomes()).toEqual(["bmg_beta_toc_emitida"]); expect(t.pedidos).not.toContain(POST);
});

describe("testar", () => {
  it("cria o rascunho, lê o total e apaga-o. Nunca chama a rota que emite", async () => {
    const t = toc();
    expect(await testar(t.ctx, D)).toMatchObject({ total: 123, esperado: 123, bate: true, apagado: true, clienteExiste: true });
    expect(t.pedidos).not.toContain(POST);
    expect(t.pedidos.at(-1)).toBe("DELETE /api/commercial_sales_documents/77");
  });
  it("se não o conseguir apagar, diz", async () => {
    const t = toc((m) => (m === "DELETE" ? new ErroToc("x", 403) : undefined));
    expect(await testar(t.ctx, D)).toMatchObject({ apagado: false, rascunho: "77" });
  });
  it("se uma linha falhar, apaga o rascunho na mesma e conta o que se passou", async () => {
    const t = toc((m, c) => (c.endsWith("document_lines") ? new ErroToc("linha recusada", 422) : undefined));
    await expect(testar(t.ctx, D)).rejects.toThrow("linha recusada");
    expect(t.pedidos.at(-1)).toMatch(/^DELETE/);
  });
});

describe("as compras", () => {
  it("só o que falta pagar, por data, sem rascunhos nem anuladas", async () => {
    const c = (id: string, a: Record<string, unknown>) => ({ id, attributes: { document_no: `FC ${id}`, supplier_business_name: "Fornecedor", gross_total: 50, pending_total: 50, status: 1, due_date: "2027-01-10", ...a } });
    const t = toc(() => ({ data: [c("1", {}), c("2", { pending_total: 0 }), c("3", { status: 4 }), c("4", { status: 0 }), c("5", { due_date: "2026-12-30" })] }));
    const r = await comprasPorPagar(t.ctx.toc.pedir);
    expect(r.compras.map((x) => x.id)).toEqual(["5", "1"]); expect(r.haMais).toBe(false);
    expect(t.pedidos).toEqual(["GET /api/commercial_purchases_documents"]);
  });
  it("uma resposta sem lista é uma falha, não «nada por pagar»", async () => {
    await expect(comprasPorPagar(toc(() => ({})).ctx.toc.pedir)).rejects.toThrow(/compras/);
  });
});

describe("os erros da base", () => {
  it("as frases passam sem o código; o que falta diz o que é", () => {
    expect(erroDaBase({ code: "42501", message: "BMS104: sem permissão." })).toMatchObject({ message: "Sem permissão.", status: 403 });
    expect(erroDaBase({ code: "PGRST202", message: "x" }).message).toMatch(/BMG 28/);
    expect(erroDaBase({ code: "57014", message: "segredo interno" }).message).not.toMatch(/segredo/);
  });
});

describe("o que o recibo diz desta fatura", () => {
  const recibo = (o: Record<string, unknown> = {}) => ({ id: 2, document_no: "RC 2026/1", gross_total: 500, lines: [{ receivable_type: "Document", receivable_id: 77, received_value: 10 }, { receivable_type: "Document", receivable_id: 78, received_value: 490 }], ...o });
  it("só a parte desta fatura, com a retenção; anulado não conta; sem a linha não se sabe", () => {
    expect(recebidoDe(recibo(), "77")).toBe(10);
    expect(recebidoDe(recibo({ lines: [{ receivable_id: "77", received_value: 100, retention_total: 23 }] }), "77")).toBe(123);
    expect(recebidoDe({ data: { id: "2", attributes: recibo({ status: 4 }) } }, "77")).toBe(0);
    expect(recebidoDe(recibo({ lines: undefined }), "77")).toBeNull();
    // encontro de contas com uma nota de crédito: não entrou dinheiro que se saiba
    expect(recebidoDe(recibo({ gross_total: 0, lines: [{ receivable_type: "Document", receivable_id: 77, received_value: 123 }, { receivable_type: "Document", receivable_id: 90, received_value: -123 }] }), "77")).toBeNull();
  });
  it("lerEstado: um recibo que não se lê deixa o pago por saber", async () => {
    const pedir = (r: unknown) => toc((_m, c) => (c.includes("receipts") ? r : { data: [doc({ pending_total: 0, receipts_ids: [2] })] })).ctx.toc.pedir;
    expect(await lerEstado(pedir(recibo()), "FT 2026/1")).toMatchObject({ emFalta: 0, pagoPorRecibo: 10, temRecibos: true });
    expect(await lerEstado(pedir(new ErroToc("x", 403)), "FT 2026/1")).toMatchObject({ pagoPorRecibo: null, temRecibos: true });
    expect(await lerEstado(toc(() => ({ data: [doc({ pending_total: 0 })] })).ctx.toc.pedir, "FT 2026/1")).toMatchObject({ pagoPorRecibo: 0, temRecibos: false });
  });
});

it("um número recusado não pára a fila; uma falha do TOConline pára", async () => {
  const lidas: string[] = [], recusadas: string[] = [], o = { pendentes: ["a", "b", "c"].map((x) => ({ fatura_id: x, numero: x })), intervaloMs: 0, registar: async (f: string) => { lidas.push(f); return { acao: "por_pagar" }; }, recusada: async (f: string) => { recusadas.push(f); } };
  const r = await verificarPagamentos({ ...o, ler: async (n) => (n === "a" ? { ok: false, erro: "número", recusada: true } : n === "c" ? { ok: false, erro: "em baixo" } : { ok: true, resposta: {} }) });
  expect(recusadas).toEqual(["a"]); expect(lidas).toEqual(["b"]); expect(r.parou).toBe("em baixo");
});
