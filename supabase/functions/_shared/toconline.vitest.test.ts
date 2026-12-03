/**
 * @vitest-environment node
 *
 * 03/12/2026: o cliente do TOConline (OAuth, documentos, estado do pagamento). O TOConline é simulado.
 */
import { describe, expect, it, vi } from "vitest";
import {
  baseApi, clienteToc, corpoV1, erroDaConfig, lerDocumento, lerEstado, leituraDoDocumento, tokenValido, totalDasLinhas,
  REDIRECT_PADRAO, type PedidoDoc, type SegredoToc,
} from "./toconline.ts";
import { corpoRascunho, linhaRascunho } from "./toconlineRascunho.ts";

const CFG: SegredoToc = { client_id: "cid", secret: "seg", oauth_url: "https://app10.toconline.pt/oauth", api_url: "https://api10.toconline.pt" };
const json = (o: unknown, status = 200, h: Record<string, string> = {}) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...h } });

/** Um TOConline de mentira: /auth dá 302 com o código, /token dá os tokens, o resto vem de `api`. */
function falso(api: (url: string, init?: RequestInit) => Response = () => json({})) {
  const chamadas: { url: string; init?: RequestInit }[] = [];
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    chamadas.push({ url, init });
    if (url.includes("/oauth/auth?")) return new Response(null, { status: 302, headers: { Location: `${REDIRECT_PADRAO}?code=COD123` } });
    if (url.endsWith("/oauth/token")) {
      const b = new URLSearchParams(String(init?.body));
      if (b.get("grant_type") === "refresh_token") return json({ access_token: "A2", expires_in: 14400, token_type: "Bearer" });
      return b.get("code") === "COD123" ? json({ access_token: "A1", refresh_token: "R1", expires_in: 14400 }) : json({ error: "invalid_grant" }, 400);
    }
    return api(url, init);
  });
  return { f, chamadas };
}

describe("a configuração (Dados API)", () => {
  it("pede https e o domínio toconline.pt", () => {
    expect(erroDaConfig(CFG)).toBeNull();
    expect(erroDaConfig({ ...CFG, oauth_url: "http://app10.toconline.pt/oauth" })).toMatch(/OAuth/);
    expect(erroDaConfig({ ...CFG, api_url: "https://api10.exemplo.pt" })).toMatch(/API/);
    expect(erroDaConfig({ ...CFG, secret: "" })).toMatch(/segredo/);
  });
  it("o API_URL serve com ou sem /api no fim", () => {
    expect(baseApi("https://api10.toconline.pt/api/")).toBe("https://api10.toconline.pt");
    expect(baseApi("https://api10.toconline.pt")).toBe("https://api10.toconline.pt");
  });
});

describe("tokenValido", () => {
  it("sem token: pede o código (sem seguir o redirect) e troca-o pelo token, com Basic", async () => {
    const { f, chamadas } = falso();
    const guardar = vi.fn(async () => {});
    const c = { ...CFG };
    expect(await tokenValido(c, f, guardar, 1_000)).toBe("A1");
    expect(chamadas[0].url).toContain("/oauth/auth?client_id=cid");
    expect(chamadas[0].init?.redirect).toBe("manual");
    expect((chamadas[1].init?.headers as Record<string, string>).Authorization).toBe("Basic " + btoa("cid:seg"));
    expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ access_token: "A1", refresh_token: "R1", access_expira: 1_000 + 14_400_000 }));
  });
  it("com o access válido não pede nada; perto do fim renova pelo refresh (e fica o refresh antigo)", async () => {
    const { f, chamadas } = falso();
    const c: SegredoToc = { ...CFG, access_token: "A0", access_expira: 10_000_000, refresh_token: "R0", refresh_expira: 20_000_000 };
    expect(await tokenValido(c, f, async () => {}, 1_000)).toBe("A0");
    expect(chamadas).toHaveLength(0);
    expect(await tokenValido(c, f, async () => {}, 9_900_000)).toBe("A2");
    expect(c.refresh_token).toBe("R0");
  });
  it("o refresh também expirado: volta ao código", async () => {
    const { f } = falso();
    const c: SegredoToc = { ...CFG, access_token: "A0", access_expira: 1, refresh_token: "R0", refresh_expira: 2 };
    expect(await tokenValido(c, f, async () => {}, 1_000_000)).toBe("A1");
  });
  it("o segredo errado dá uma mensagem clara", async () => {
    const f = vi.fn(async (url: string) => url.includes("/auth?") ? new Response(null, { status: 302, headers: { Location: "x?code=OUTRO" } }) : json({ error: "invalid_client" }, 401));
    await expect(tokenValido({ ...CFG }, f, async () => {})).rejects.toThrow(/recusou o identificador ou o segredo/);
  });
});

describe("clienteToc", () => {
  it("num 401 pede um token novo e repete uma vez", async () => {
    let n = 0;
    const { f } = falso(() => (n++ === 0 ? json({}, 401) : json({ data: [] })));
    const c: SegredoToc = { ...CFG, access_token: "VELHO", access_expira: Date.now() + 3_600_000 };
    const { pedir } = clienteToc(c, f, async () => {});
    expect(await pedir("GET", "/api/customers")).toEqual({ data: [] });
    expect(c.access_token).toBe("A1");
  });
  it("o erro do TOConline vem na mensagem", async () => {
    const { f } = falso(() => json({ errors: [{ detail: "Não pode usar a série TEST (FT) porque ainda não foi comunicada." }] }, 500));
    const { pedir } = clienteToc({ ...CFG }, f, async () => {});
    await expect(pedir("POST", "/api/v1/commercial_sales_documents", {}, true)).rejects.toThrow(/TOConline: Não pode usar a série TEST/);
  });
});

const PEDIDO: PedidoDoc = {
  tipo: "FT", data: "2026-12-03", vencimento: "2026-12-18", serie: "2026", referencia: "OLYVIA 1015 c:t1",
  cliente: { nif: "123456789", nome: "Cliente Teste", morada: "Rua A, 1", cp: "1000-001" },
  linhas: [{ descricao: "1.ª parcela · IVA a 6%", base: 1000, taxa: 6 }, { descricao: "1.ª parcela · IVA a 23%", base: 200, taxa: 23 }],
};

describe("os documentos", () => {
  it("a fatura (v1): cliente pelo NIF, linhas de serviço com a taxa, sem preços com IVA, a referência da Olyvia", () => {
    const c = corpoV1(PEDIDO);
    expect(c).toMatchObject({ document_type: "FT", document_series_prefix: "2026", customer_tax_registration_number: "123456789", customer_postcode: "1000-001",
      vat_included_prices: false, external_reference: "OLYVIA 1015 c:t1", due_date: "2026-12-18" });
    expect(c.lines).toEqual([
      { item_type: "Service", description: "1.ª parcela · IVA a 6%", quantity: 1, unit_price: 1000, tax_code: "RED", tax_percentage: 6, tax_country_region: "PT" },
      { item_type: "Service", description: "1.ª parcela · IVA a 23%", quantity: 1, unit_price: 200, tax_code: "NOR", tax_percentage: 23, tax_country_region: "PT" },
    ]);
    expect(c).not.toHaveProperty("parent_documents_ids");
    expect(totalDasLinhas(PEDIDO.linhas)).toBe(1306);
  });
  it("a nota de crédito liga-se à fatura (id e número); o motivo de isenção só com linhas a 0%", () => {
    const c = corpoV1({ ...PEDIDO, tipo: "NC", isencaoId: "7", origem: { id: "55", numero: "FT 2026/15" } });
    expect(c).toMatchObject({ document_type: "NC", parent_documents_ids: ["55"], parent_document_reference: "FT 2026/15" });
    expect(c).not.toHaveProperty("tax_exemption_reason_id");
    expect(corpoV1({ ...PEDIDO, isencaoId: "7", linhas: [{ descricao: "x", base: 10, taxa: 0 }] })).toMatchObject({ tax_exemption_reason_id: "7" });
  });
  it("o rascunho (API anterior) e as linhas que apontam a ele", () => {
    expect(corpoRascunho(PEDIDO)).toMatchObject({ data: { type: "commercial_sales_documents", attributes: { document_type: "FT", customer_tax_registration_number: "123456789", external_reference: "OLYVIA 1015 c:t1 TESTE" } } });
    expect(linhaRascunho("99", PEDIDO.linhas[0], "12")).toEqual({ data: { type: "commercial_sales_document_lines", attributes: { document_id: "99", item_type: "Service", description: "1.ª parcela · IVA a 6%", quantity: 1, unit_price: 1000, tax_id: "12" } } });
  });
  it("lê o documento nos dois formatos (v1 plano e JSON:API)", () => {
    const a = { document_no: "FT 2026/15", status: 1, gross_total: "1306.00", pending_total: 1306, customer_tax_registration_number: "123456789", date: "2026-12-03", due_date: "2026-12-18" };
    expect(lerDocumento({ data: { id: "55", type: "commercial_sales_documents", attributes: a } })).toMatchObject({ id: "55", numero: "FT 2026/15", total: 1306, emFalta: 1306 });
    expect(lerDocumento({ id: 55, ...a })).toMatchObject({ id: "55", numero: "FT 2026/15" });
    expect(lerDocumento({})).toBeNull();
  });
});

describe("o estado do pagamento (o formato que neg_erp_registar_leitura lê)", () => {
  const doc = (o: Partial<{ status: number; total: number; emFalta: number; vencimento: string }>) =>
    ({ id: "55", numero: "FT 2026/15", tipo: "FT", status: 1, data: "2026-12-03", vencimento: "2026-12-18", total: 1306, emFalta: 1306, nif: "123456789", atcud: "", referencia: "", recibos: [], anuladoMotivo: "", ...o });
  it("por pagar, vencida, paga em parte, paga, anulada", () => {
    expect(leituraDoDocumento(doc({}), "FT 2026/15", [], "2026-12-10")).toMatchObject({ encontrada: true, estado: "por pagar", pago: 0, emFalta: 1306, erp: "TOConline" });
    expect(leituraDoDocumento(doc({}), "FT 2026/15", [], "2026-12-20").estado).toBe("vencida");
    expect(leituraDoDocumento(doc({ emFalta: 306 }), "FT 2026/15").estado).toBe("paga em parte");
    expect(leituraDoDocumento(doc({ emFalta: 0, status: 3 }), "FT 2026/15")).toMatchObject({ estado: "paga", pago: 1306, total: 1306, nif: "123456789", erp_ref: "toconline:55" });
    expect(leituraDoDocumento(doc({ status: 4 }), "FT 2026/15").estado).toBe("anulada");
    expect(leituraDoDocumento(null, "FT 2026/99")).toMatchObject({ encontrada: false });
  });
  it("lerEstado procura pelo número (conferido) e junta os recibos", async () => {
    const { f, chamadas } = falso((url) => {
      if (url.includes("commercial_sales_documents?filter[document_no]")) return json({ data: [
        { id: "54", attributes: { document_no: "FT 2026/150", gross_total: 1, pending_total: 1 } },
        { id: "55", attributes: { document_no: "FT 2026/15", status: 3, gross_total: 1306, pending_total: 0, receipts_ids: [801], customer_tax_registration_number: "123456789" } },
      ] });
      if (url.endsWith("/commercial_sales_receipts/801")) return json({ data: { id: "801", attributes: { document_no: "RC 2026/9", date: "2026-12-05", gross_total: 1306, payment_mechanism: "TR" } } });
      return json({}, 404);
    });
    const { pedir } = clienteToc({ ...CFG }, f, async () => {});
    const l = await lerEstado(pedir, "FT 2026/15");
    expect(l).toMatchObject({ encontrada: true, estado: "paga", pago: 1306, recibos: [{ n: "RC 2026/9", data: "2026-12-05", valor: 1306, meio: "TR" }] });
    expect(chamadas.some((c) => c.url.includes("filter[document_no]=FT%202026%2F15"))).toBe(true);
  });
});
