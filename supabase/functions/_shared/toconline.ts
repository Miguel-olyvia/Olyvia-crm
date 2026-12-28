// 03/12/2026: o cliente da API do TOConline (Open API, OAuth2), para as Edge Functions erp-toconline, erp-fatura e
// erp-verificar-pagamentos. Sem imports: corre no Deno e nos testes (vitest, Node); o fetch e o guardar dos tokens vêm de fora.
//
// Autenticação (api-docs.toconline.pt, «Autenticação detalhada»): cada empresa dá, em Empresa › Configurações › Dados API, quatro
// valores: o client_id, o segredo, o OAUTH_URL (https://app<N>.toconline.pt/oauth) e o API_URL (https://api<N>.toconline.pt).
//   1. GET {OAUTH_URL}/auth?client_id=…&redirect_uri=…&response_type=code&scope=commercial responde 302 com ?code= no Location
//      (não se segue o redirect). Faz-se no servidor, sem browser.
//   2. POST {OAUTH_URL}/token (Basic client_id:segredo) grant_type=authorization_code → access_token (4 h) e refresh_token (8 h).
//   3. Depois, grant_type=refresh_token; passadas as 8 h, outra vez o passo 1.
// Os documentos: POST /api/v1/commercial_sales_documents emite a fatura (FT), a fatura-recibo (FR) ou a nota de crédito (NC) JÁ
// FINALIZADA (certificada pelo TOConline; não se apaga, só se anula ou corrige com uma NC). O rascunho é pela API anterior
// (/api/commercial_sales_documents, JSON:API): cria-se, lê-se e apaga-se, sem valor fiscal (é o modo de teste).
// O estado do pagamento lê-se no documento: pending_total (o que falta), status (4 = anulado), receipts_ids.

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** O que está no Vault (toconline:<org>): o cliente da API e os tokens em cache. */
export interface SegredoToc {
  client_id?: string;
  secret?: string;
  oauth_url?: string;
  api_url?: string;
  redirect_uri?: string;
  access_token?: string;
  access_expira?: number; // epoch ms
  refresh_token?: string;
  refresh_expira?: number; // epoch ms
}

export const REDIRECT_PADRAO = "https://oauth.pstmn.io/v1/callback";
const MARGEM_MS = 5 * 60_000;
const ACCESS_MS = 4 * 3600_000, REFRESH_MS = 8 * 3600_000;

export class ErroToc extends Error {
  constructor(msg: string, readonly status = 0, readonly detalhe = "") { super(msg); }
}

const semBarra = (u: string) => u.trim().replace(/\/+$/, "");
/** O API_URL pode vir com ou sem /api no fim: as rotas aqui começam todas por /api. */
export const baseApi = (u: string) => semBarra(u).replace(/\/api$/i, "");

/** Os quatro valores do Dados API: confere o formato (https, domínio toconline.pt). Devolve a mensagem do erro, ou null. */
export function erroDaConfig(c: SegredoToc): string | null {
  if (!c.client_id?.trim() || c.client_id.length > 200) return "Falta o identificador (client_id).";
  if (!c.secret?.trim() || c.secret.length > 500) return "Falta o segredo.";
  const dominio = (u?: string) => { try { const x = new URL(u ?? ""); return x.protocol === "https:" && /(^|\.)toconline\.pt$/i.test(x.hostname); } catch { return false; } };
  if (!dominio(c.oauth_url)) return "O endereço OAuth tem de ser https://app….toconline.pt/oauth (copie-o do Dados API).";
  if (!dominio(c.api_url)) return "O endereço da API tem de ser https://api….toconline.pt (copie-o do Dados API).";
  if (c.redirect_uri && !/^https:\/\//i.test(c.redirect_uri)) return "O endereço de redirect tem de começar por https://.";
  return null;
}

const basic = (c: SegredoToc) => "Basic " + btoa(`${c.client_id}:${c.secret}`);

async function pedirToken(c: SegredoToc, corpo: Record<string, string>, f: FetchLike, agora: number): Promise<SegredoToc> {
  const r = await f(`${semBarra(c.oauth_url!)}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", Authorization: basic(c) },
    body: new URLSearchParams({ ...corpo, scope: "commercial" }).toString(),
  });
  const j = await r.json().catch(() => null) as Record<string, unknown> | null;
  if (!r.ok || !j || typeof j.access_token !== "string") {
    throw new ErroToc(r.status === 401 || r.status === 400 ? "O TOConline recusou o identificador ou o segredo (confirme no Dados API)." : `O TOConline não deu o token (HTTP ${r.status}).`, r.status, typeof j?.error === "string" ? j.error : "");
  }
  const seg = Number(j.expires_in) > 0 ? Number(j.expires_in) * 1000 : ACCESS_MS;
  return {
    access_token: j.access_token,
    access_expira: agora + seg,
    // a renovação pode não trazer um refresh novo: fica o anterior (e a validade dele)
    ...(typeof j.refresh_token === "string" && j.refresh_token ? { refresh_token: j.refresh_token, refresh_expira: agora + REFRESH_MS } : {}),
  };
}

/** O passo 1: o código de autorização, pelo Location do 302 (sem seguir o redirect). */
async function pedirCodigo(c: SegredoToc, f: FetchLike): Promise<string> {
  const q = new URLSearchParams({ client_id: c.client_id!, redirect_uri: c.redirect_uri || REDIRECT_PADRAO, response_type: "code", scope: "commercial" });
  const r = await f(`${semBarra(c.oauth_url!)}/auth?${q}`, { method: "GET", redirect: "manual", headers: { Accept: "application/json" } });
  const loc = r.headers.get("location") ?? "";
  let code = "";
  try { code = new URL(loc, "https://x.invalid").searchParams.get("code") ?? ""; } catch { /* sem Location */ }
  if (!code) throw new ErroToc(r.status === 401 || r.status === 400 || r.status === 404 ? "O TOConline não reconheceu o identificador (client_id) ou o endereço de redirect." : `O TOConline não deu o código de autorização (HTTP ${r.status}).`, r.status);
  return code;
}

/** Um access_token válido: o da cache, renovado pelo refresh, ou um novo pelo código. `guardar` recebe o que mudou nos tokens. */
export async function tokenValido(c: SegredoToc, f: FetchLike, guardar: (novo: SegredoToc) => Promise<void>, agora = Date.now(), forcar = false): Promise<string> {
  if (!forcar && c.access_token && (c.access_expira ?? 0) - MARGEM_MS > agora) return c.access_token;
  let novo: SegredoToc | null = null;
  if (!forcar && c.refresh_token && (c.refresh_expira ?? 0) - MARGEM_MS > agora) {
    try { novo = await pedirToken(c, { grant_type: "refresh_token", refresh_token: c.refresh_token }, f, agora); } catch { novo = null; }
  }
  if (!novo) novo = await pedirToken(c, { grant_type: "authorization_code", code: await pedirCodigo(c, f), redirect_uri: c.redirect_uri || REDIRECT_PADRAO }, f, agora);
  Object.assign(c, novo);
  await guardar(novo);
  return novo.access_token!;
}

/** O cliente: pedidos autenticados, com uma nova tentativa (token novo) num 401. */
export function clienteToc(c: SegredoToc, f: FetchLike, guardar: (novo: SegredoToc) => Promise<void>) {
  const base = baseApi(c.api_url!);
  async function pedir(metodo: string, caminho: string, corpo?: unknown, json = false): Promise<Record<string, unknown> | null> {
    for (let i = 0; i < 2; i++) {
      const token = await tokenValido(c, f, guardar, Date.now(), i > 0);
      const r = await f(base + caminho, {
        method: metodo,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": json ? "application/json" : "application/vnd.api+json" },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(25_000),
      });
      if (r.status === 401 && i === 0) continue;
      const texto = await r.text();
      let j: Record<string, unknown> | null = null;
      try { j = texto ? JSON.parse(texto) : null; } catch { j = null; }
      if (!r.ok) throw new ErroToc(mensagemDoErro(j, r.status), r.status, texto.slice(0, 500));
      return j;
    }
    throw new ErroToc("O TOConline recusou a sessão (401).", 401);
  }
  return { pedir, base };
}

/** A mensagem do TOConline (JSON:API errors[].detail, ou message/error), curta. */
export function mensagemDoErro(j: Record<string, unknown> | null, status: number): string {
  const e = Array.isArray(j?.errors) ? (j!.errors as Record<string, unknown>[])[0] : null;
  const m = [e?.detail, e?.title, j?.message, j?.error].find((x) => typeof x === "string" && x.trim()) as string | undefined;
  return m ? `TOConline: ${m.slice(0, 300)}` : `O TOConline respondeu com erro (HTTP ${status}).`;
}

/* ------------------------------------------------------------------ os documentos */

export type TaxaIva = 0 | 6 | 23;
export interface LinhaDoc { descricao: string; base: number; taxa: TaxaIva }
export interface ClienteDoc { nif: string; nome: string; morada?: string; cp?: string; localidade?: string; email?: string }
export interface PedidoDoc {
  tipo: "FT" | "FR" | "NC";
  data: string; // aaaa-mm-dd
  vencimento?: string;
  cliente: ClienteDoc;
  linhas: LinhaDoc[];
  serie?: string; // o prefixo da série
  referencia: string; // external_reference (a chave da Olyvia)
  notas?: string;
  isencaoId?: string; // tax_exemption_reason_id (as linhas a 0%)
  origem?: { id: string; numero: string }; // NC: a fatura que corrige
}

const CODIGO: Record<TaxaIva, string> = { 23: "NOR", 6: "RED", 0: "ISE" };
const r2 = (x: number) => Math.round(x * 100) / 100;
export const totalDasLinhas = (L: readonly LinhaDoc[]) => r2(L.reduce((s, l) => s + l.base + r2((l.base * l.taxa) / 100), 0));

/** O corpo do POST /api/v1/commercial_sales_documents (JSON simples). */
export function corpoV1(p: PedidoDoc): Record<string, unknown> {
  const cp = (p.cliente.cp ?? "").trim();
  return {
    document_type: p.tipo,
    date: p.data,
    ...(p.vencimento ? { due_date: p.vencimento } : {}),
    ...(p.serie ? { document_series_prefix: p.serie } : {}),
    customer_tax_registration_number: p.cliente.nif,
    customer_business_name: p.cliente.nome,
    ...(p.cliente.morada ? { customer_address_detail: p.cliente.morada } : {}),
    ...(/^\d{4}-\d{3}$/.test(cp) ? { customer_postcode: cp } : {}),
    ...(p.cliente.localidade ? { customer_city: p.cliente.localidade } : {}),
    customer_country: "PT",
    vat_included_prices: false,
    external_reference: p.referencia,
    ...(p.notas ? { notes: p.notas } : {}),
    ...(p.isencaoId && p.linhas.some((l) => l.taxa === 0) ? { tax_exemption_reason_id: p.isencaoId } : {}),
    ...(p.tipo === "NC" && p.origem ? { parent_documents_ids: [p.origem.id], parent_document_reference: p.origem.numero } : {}),
    lines: p.linhas.map((l) => ({
      item_type: "Service", description: l.descricao.slice(0, 250), quantity: 1, unit_price: r2(l.base),
      tax_code: CODIGO[l.taxa], tax_percentage: l.taxa, tax_country_region: "PT",
    })),
  };
}

/** O documento como vem (v1: plano ou com data; API anterior: JSON:API), num só formato. */
export interface DocToc {
  id: string; numero: string; tipo: string; status: number; data: string; vencimento: string;
  total: number; emFalta: number; nif: string; atcud: string; referencia: string; recibos: string[]; anuladoMotivo: string;
}
const n = (x: unknown) => { const v = typeof x === "number" ? x : Number(String(x ?? "").replace(",", ".")); return Number.isFinite(v) ? v : 0; };
const s = (x: unknown) => (x == null ? "" : String(x));
export function lerDocumento(j: unknown): DocToc | null {
  const raiz = (j && typeof j === "object" ? j : null) as Record<string, unknown> | null;
  if (!raiz) return null;
  const d = (raiz.data && typeof raiz.data === "object" && !Array.isArray(raiz.data) ? raiz.data : raiz) as Record<string, unknown>;
  const a = (d.attributes && typeof d.attributes === "object" ? d.attributes : d) as Record<string, unknown>;
  const id = s(d.id ?? a.id);
  if (!id) return null;
  const rc = Array.isArray(a.receipts_ids) ? (a.receipts_ids as unknown[]).map(s).filter(Boolean) : [];
  return {
    id, numero: s(a.document_no), tipo: s(a.document_type), status: n(a.status), data: s(a.date).slice(0, 10), vencimento: s(a.due_date).slice(0, 10),
    total: n(a.gross_total), emFalta: n(a.pending_total), nif: s(a.customer_tax_registration_number), atcud: s(a.atcud ?? a.at_code ?? ""),
    referencia: s(a.external_reference), recibos: rc, anuladoMotivo: s(a.voided_reason),
  };
}
export const listaDocumentos = (j: unknown): DocToc[] => {
  const d = (j as { data?: unknown } | null)?.data;
  return Array.isArray(d) ? d.map(lerDocumento).filter((x): x is DocToc => !!x) : [];
};

/** A leitura no formato da ponte do Eticadata (o que neg_erp_registar_leitura e o ecrã já sabem ler). */
export interface ReciboLido { n: string; data: string; valor: number; meio: string }
export function leituraDoDocumento(doc: DocToc | null, numero: string, recibos: ReciboLido[] = [], hoje = new Date().toISOString().slice(0, 10), pagoPorRecibo: number | null = null) {
  if (!doc) return { encontrada: false, numero, bd: "TOConline", erp: "TOConline" };
  const pago = r2(Math.max(0, doc.total - doc.emFalta));
  const estado = doc.status === 4 ? "anulada"
    : doc.emFalta <= 0.009 && doc.total > 0 ? "paga"
    : pago > 0.009 ? "paga em parte"
    : doc.vencimento && doc.vencimento < hoje ? "vencida" : "por pagar";
  return {
    encontrada: true, numero: doc.numero || numero, nif: doc.nif, total: r2(doc.total), pago, emFalta: r2(doc.emFalta), estado,
    data: doc.data, vencimento: doc.vencimento, atcud: doc.atcud, recibos, pagoPorRecibo, temRecibos: doc.recibos.length > 0, bd: "TOConline", erp: "TOConline", erp_ref: `toconline:${doc.id}`,
    lidaEm: new Date().toISOString(),
  };
}

/** Um recibo (GET /api/v1/commercial_sales_receipts/{id}) no formato da leitura. */
export function lerRecibo(j: unknown): ReciboLido | null {
  const d = lerDocumento(j);
  if (!d) return null;
  const raiz = (j as Record<string, unknown>);
  const a = ((raiz.data as Record<string, unknown> | undefined)?.attributes ?? raiz.data ?? raiz) as Record<string, unknown>;
  return { n: d.numero || `recibo ${d.id}`, data: d.data, valor: r2(n(a.gross_total ?? a.received_value ?? a.total)), meio: s(a.payment_mechanism) };
}

/** O que este recibo diz que se recebeu DESTA fatura (um recibo pode pagar várias; a retenção na fonte também conta como paga). Null: não diz. */
export function recebidoDe(j: unknown, documentoId: string): number | null {
  const raiz = (j && typeof j === "object" ? j : {}) as Record<string, unknown>, d = (raiz.data ?? raiz) as Record<string, unknown>, a = (d.attributes ?? d) as Record<string, unknown>;
  if (n(a.status) === 4 || s(a.voided_reason)) return 0; // anulado
  const todas = Array.isArray(a.lines) ? a.lines as Record<string, unknown>[] : [], L = todas.filter((l) => s(l.receivable_id) === documentoId && (!l.receivable_type || s(l.receivable_type) === "Document"));
  // um encontro de contas (uma nota de crédito abatida no recibo): não se sabe quanto dinheiro entrou
  if (todas.some((l) => n(l.received_value) < 0 || (l.receivable_type && s(l.receivable_type) !== "Document"))) return null;
  return L.length ? r2(L.reduce((t, l) => t + n(l.received_value) + n(l.retention_total), 0)) : null;
}

/** Procura um documento de venda pelo número («FT 2026/15»), conferindo o número na resposta. */
export async function procurarPorNumero(pedir: ReturnType<typeof clienteToc>["pedir"], numero: string): Promise<DocToc | null> {
  const j = await pedir("GET", `/api/commercial_sales_documents?filter[document_no]=${encodeURIComponent(numero)}&page[size]=5`);
  const alvo = numero.replace(/\s+/g, " ").trim().toUpperCase();
  return listaDocumentos(j).find((d) => d.numero.replace(/\s+/g, " ").trim().toUpperCase() === alvo) ?? null;
}

/** Procura pela referência da Olyvia (external_reference), conferindo-a (o filtro não está documentado). */
export async function procurarPorReferencia(pedir: ReturnType<typeof clienteToc>["pedir"], ref: string): Promise<DocToc | null> {
  const j = await pedir("GET", `/api/commercial_sales_documents?filter[external_reference]=${encodeURIComponent(ref)}&page[size]=5`).catch(() => null);
  return listaDocumentos(j).find((d) => d.referencia === ref && d.status !== 4) ?? null;
}

/** Lê o estado de pagamento de uma fatura (pelo id, se o houver; senão pelo número), com os recibos. */
export async function lerEstado(pedir: ReturnType<typeof clienteToc>["pedir"], numero: string, id?: string | null) {
  let doc: DocToc | null = null;
  if (id) doc = lerDocumento(await pedir("GET", `/api/commercial_sales_documents/${encodeURIComponent(id)}`).catch(() => null));
  if (!doc) doc = await procurarPorNumero(pedir, numero);
  const recibos: ReciboLido[] = [];
  let pago: number | null = 0;
  const ids = doc?.recibos ?? [];
  if (ids.length > 20) pago = null;
  for (const rid of ids.slice(-20)) {
    const j = await pedir("GET", `/api/v1/commercial_sales_receipts/${encodeURIComponent(rid)}`)
      .catch((e) => { console.error("toconline: um recibo não se leu", rid, e instanceof ErroToc ? e.status : "sem resposta"); return null; });
    const r = lerRecibo(j), aqui = j ? recebidoDe(j, doc!.id) : null;
    if (r) recibos.push(r);
    // quem fecha a cobrança pelo recibo tem de saber que falta saber de um
    pago = pago === null || aqui === null ? null : r2(pago + aqui);
  }
  return leituraDoDocumento(doc, numero, recibos, undefined, pago);
}
