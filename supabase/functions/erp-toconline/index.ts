// Edge Function erp-toconline (Deno), 03/12/2026: a ligação da Olyvia ao TOConline (o ERP que substitui a Eticadata).
// Ações (POST { acao, organizacao_id, … }), todas com a sessão de quem pede:
//   · configurar: grava no Vault os 4 valores do Dados API (client_id, segredo, OAUTH_URL, API_URL; e o redirect, se mudou) e a série,
//     e testa logo a ligação (pede um token e lê as séries). Pede pessoas.config ou system admin. Os segredos nunca voltam ao browser.
//   · testar: o teste sem valor fiscal. Cria a fatura do negócio como RASCUNHO no TOConline (API anterior), lê o total que o TOConline
//     calculou e apaga o rascunho. Diz se o cliente, a série, as taxas e o total estão certos. Pede negocios.registar_fatura.
//   · emitir: emite a fatura (FT ou FR) de uma parcela, ou a nota de crédito (NC) de uma fatura. FICA CERTIFICADA no TOConline.
//     Idempotente (erp_documentos, por negócio e chave): o mesmo pedido outra vez devolve o mesmo documento. A fatura só sai com o
//     total que a base espera para a parcela (fn_neg_erp_valor_esperado). Pede negocios.registar_fatura.
//   · pdf: o PDF de um documento emitido (base64), para a nota de crédito ir ao portal do cliente pelo caminho que já existe.
// A leitura do estado de pagamento é a da erp-fatura e da erp-verificar-pagamentos (as mesmas de antes, agora também pelo TOConline).
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.80.0";
import { getCorsHeaders } from "../_shared/cors.ts";
import {
  clienteToc, corpoV1, ErroToc, erroDaConfig, lerDocumento, mensagemDoErro, procurarPorNumero, procurarPorReferencia, totalDasLinhas,
  REDIRECT_PADRAO, type ClienteDoc, type LinhaDoc, type PedidoDoc, type SegredoToc,
} from "../_shared/toconline.ts";
import { corpoRascunho, linhaRascunho } from "../_shared/toconlineRascunho.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHAVE_RE = /^(c:(unica|[tp]\d{1,3})|a:[\w .\-/]{1,60}:\d{1,2}|nc:[\w.\-]{1,60})$/;

type Corpo = Record<string, unknown>;

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = getCorsHeaders(req);
  const resp = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return resp(405, { erro: "Método não permitido." });

  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !chave) return resp(500, { erro: "Serviço indisponível. Tente mais tarde." });
  const token = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) return resp(401, { erro: "Sessão em falta. Inicie sessão novamente." });
  const eu = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: sessao, error: eSessao } = await eu.auth.getUser(token);
  if (eSessao || !sessao?.user) return resp(401, { erro: "Sessão inválida ou expirada." });
  const sb = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });

  let corpo: Corpo | null = null;
  try { corpo = await req.json(); } catch { corpo = null; }
  const acao = typeof corpo?.acao === "string" ? corpo.acao : "", org = corpo?.organizacao_id;
  if (typeof org !== "string" || !UUID_RE.test(org)) return resp(400, { erro: "Pedido inválido." });

  const uid = sessao.user.id;
  const pode = async (perms: string[]) => {
    const rs = await Promise.all([
      ...perms.map((p) => eu.rpc("has_anew_permission_in_org", { _auth_uid: uid, _permission_code: p, _organization_id: org })),
      eu.rpc("is_system_admin_user", { _user_id: uid }),
    ]);
    return rs.some((r) => r.data === true && !r.error);
  };
  const quem = async (): Promise<string | null> => {
    const { data } = await eu.rpc("current_business_user_id");
    return typeof data === "string" ? data : null;
  };

  try {
    if (acao === "configurar") {
      if (!(await pode(["pessoas.config"]))) return resp(403, { erro: "Sem permissão para configurar o TOConline (pessoas.config)." });
      return resp(200, await configurar(sb, org, corpo!, await quem()));
    }
    if (!(await pode(["negocios.registar_fatura"]))) return resp(403, { erro: "Sem permissão para faturar (negocios.registar_fatura)." });
    const ctx = await abrir(sb, org);
    if ("erro" in ctx) return resp(409, { erro: ctx.erro });
    if (acao === "testar") return resp(200, await testar(sb, ctx, org, corpo!));
    if (acao === "emitir") return resp(200, await emitir(sb, ctx, org, corpo!, await quem()));
    if (acao === "pdf") return resp(200, await pdf(ctx, corpo!));
    return resp(400, { erro: "Ação desconhecida." });
  } catch (e) {
    if (e instanceof Recusa) return resp(e.status, { erro: e.message });
    if (e instanceof ErroToc) {
      console.error("erp-toconline:", acao, e.status, e.detalhe.slice(0, 300));
      await sb.from("erp_ligacoes").update({ ultimo_erro: e.message.slice(0, 500), ultimo_erro_em: new Date().toISOString() }).eq("organization_id", org);
      return resp(502, { erro: e.message });
    }
    console.error("erp-toconline: erro", acao, e instanceof Error ? e.message : e);
    return resp(500, { erro: "Não foi possível falar com o TOConline." });
  }
});

class Recusa extends Error { constructor(msg: string, readonly status = 400) { super(msg); } }

/* ------------------------------------------------------------------ a ligação */

type Ctx = { seg: SegredoToc; ligacao: Record<string, unknown>; toc: ReturnType<typeof clienteToc> };

async function abrir(sb: SupabaseClient, org: string): Promise<Ctx | { erro: string }> {
  const [{ data: seg }, { data: lig }] = await Promise.all([
    sb.rpc("fn_erp_toc_ler", { p_org: org }),
    sb.from("erp_ligacoes").select("*").eq("organization_id", org).maybeSingle(),
  ]);
  const s = (seg ?? null) as SegredoToc | null;
  if (!s || erroDaConfig(s) || !lig || lig.estado === "desligado") return { erro: "O TOConline ainda não está ligado a esta empresa (Pessoas › Workflow › Pagamentos)." };
  const toc = clienteToc(s, fetch, async (novo) => { await sb.rpc("fn_erp_toc_gravar", { p_org: org, p_dados: novo }); });
  return { seg: s, ligacao: lig as Record<string, unknown>, toc };
}

async function configurar(sb: SupabaseClient, org: string, c: Corpo, uid: string | null) {
  const txt = (k: string) => (typeof c[k] === "string" ? (c[k] as string).trim() : "");
  const { data: antes } = await sb.rpc("fn_erp_toc_ler", { p_org: org });
  const velho = (antes ?? {}) as SegredoToc;
  // o segredo em branco fica o que já lá estava (o ecrã nunca o recebe de volta)
  const novo: SegredoToc = {
    client_id: txt("client_id") || velho.client_id, secret: txt("secret") || velho.secret,
    oauth_url: txt("oauth_url") || velho.oauth_url, api_url: txt("api_url") || velho.api_url,
    redirect_uri: txt("redirect_uri") || velho.redirect_uri || REDIRECT_PADRAO,
  };
  const erro = erroDaConfig(novo);
  if (erro) throw new Recusa(erro);
  const mudouCliente = novo.client_id !== velho.client_id || novo.secret !== velho.secret || novo.oauth_url !== velho.oauth_url;
  // com outro cliente da API, os tokens antigos já não servem
  await sb.rpc("fn_erp_toc_gravar", { p_org: org, p_dados: { ...novo, ...(mudouCliente ? { access_token: null, access_expira: null, refresh_token: null, refresh_expira: null } : {}) } });
  const linha = {
    organization_id: org, erp: "toconline", api_url: novo.api_url, configurado_por: uid, configurado_em: new Date().toISOString(),
    serie_ft: txt("serie_ft") || null, serie_nc: txt("serie_nc") || null, isencao: /^M\d{2}$/i.test(txt("isencao")) ? txt("isencao").toUpperCase() : null, atualizado_em: new Date().toISOString(),
  };
  await sb.from("erp_ligacoes").upsert(linha, { onConflict: "organization_id" });

  // o teste: um token e as séries de faturas e notas de crédito
  const seg = { ...velho, ...novo, ...(mudouCliente ? { access_token: undefined, refresh_token: undefined } : {}) };
  const toc = clienteToc(seg, fetch, async (t) => { await sb.rpc("fn_erp_toc_gravar", { p_org: org, p_dados: t }); });
  try {
    const series = await lerSeries(toc.pedir);
    await sb.from("erp_ligacoes").update({ estado: "ligado", ligado_por: uid, ligado_em: new Date().toISOString(), ultimo_erro: null, ultimo_erro_em: null }).eq("organization_id", org);
    return { ok: true, series };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Não foi possível ligar ao TOConline.";
    await sb.from("erp_ligacoes").update({ estado: "erro", ultimo_erro: msg.slice(0, 500), ultimo_erro_em: new Date().toISOString() }).eq("organization_id", org);
    throw e;
  }
}

/** As séries de FT, FR e NC (o prefixo, se está comunicada à AT e se é a de omissão). */
async function lerSeries(pedir: Ctx["toc"]["pedir"]) {
  const j = await pedir("GET", "/api/commercial_document_series?page[size]=200");
  const L = Array.isArray(j?.data) ? j!.data as Record<string, unknown>[] : [];
  return L.map((x) => {
    const a = (x.attributes ?? {}) as Record<string, unknown>;
    return { id: String(x.id ?? ""), tipo: String(a.document_type ?? ""), prefixo: String(a.prefix ?? ""), at: String(a.at_status ?? ""),
      atcud: String(a.atcud_prefix ?? ""), omissao: a.is_default === true, ativa: a.active !== false && a.hidden !== true };
  }).filter((x) => ["FT", "FR", "NC"].includes(x.tipo));
}

/* ------------------------------------------------------------------ o documento de um negócio */

interface DadosNegocio { id: string; numero: number; cliente: ClienteDoc }

async function negocio(sb: SupabaseClient, org: string, numero: unknown): Promise<DadosNegocio> {
  if (typeof numero !== "number" || !Number.isInteger(numero) || numero <= 0) throw new Recusa("Negócio inválido.");
  const { data: neg } = await sb.from("negocios").select("id, numero, nome, anulado_em, fluxo_emylia")
    .eq("organization_id", org).eq("numero", numero).is("deleted_at", null).maybeSingle();
  if (!neg) throw new Recusa("Negócio não encontrado nesta organização.", 404);
  if (neg.anulado_em) throw new Recusa("O contrato deste negócio foi anulado: já não se fatura.");
  const { data: R } = await sb.from("negocio_respostas").select("campo_chave, valor").eq("negocio_id", neg.id).eq("divisao", "")
    .in("campo_chave", ["nome_fiscal", "nif_fat", "morada_fiscal_igual", "morada_fiscal", "morada", "cp", "email_fat"]);
  const f: Record<string, string> = {};
  for (const r of R ?? []) f[r.campo_chave as string] = String(r.valor ?? "").trim();
  const nif = (f.nif_fat ?? "").replace(/\D/g, "");
  if (!/^\d{9}$/.test(nif)) throw new Recusa("O negócio não tem o NIF de faturação (9 dígitos). Preencha os dados de faturação primeiro.");
  const nome = f.nome_fiscal || String(neg.nome ?? "").trim();
  if (!nome) throw new Recusa("O negócio não tem o nome fiscal. Preencha os dados de faturação primeiro.");
  const fiscalIgual = (f.morada_fiscal_igual ?? "Sim") !== "Não";
  const morada = fiscalIgual ? f.morada : f.morada_fiscal;
  const cp = /\b(\d{4}-\d{3})\b/.exec(fiscalIgual ? (f.cp ?? "") : (f.morada_fiscal ?? ""))?.[1];
  return { id: neg.id, numero: neg.numero, cliente: { nif, nome: nome.slice(0, 200), morada: morada?.slice(0, 200) || undefined, cp, email: f.email_fat || undefined } };
}

/** As linhas que vêm do ecrã: descrição, base (> 0, cêntimos) e taxa (0, 6 ou 23). */
function linhasDoPedido(x: unknown): LinhaDoc[] {
  if (!Array.isArray(x) || !x.length || x.length > 20) throw new Recusa("O documento não tem linhas.");
  return x.map((l) => {
    const o = (l ?? {}) as Record<string, unknown>;
    const base = Number(o.base), taxa = Number(o.taxa), d = typeof o.descricao === "string" ? o.descricao.trim() : "";
    if (!d || d.length > 250 || !(base > 0) || base > 10_000_000 || Math.round(base * 100) !== base * 100 && Math.abs(Math.round(base * 100) - base * 100) > 1e-6 || ![0, 6, 23].includes(taxa)) {
      throw new Recusa("Uma linha do documento é inválida.");
    }
    return { descricao: d, base: Math.round(base * 100) / 100, taxa: taxa as 0 | 6 | 23 };
  });
}

/** A chave do pagamento no negócio ('c:t1', 'a:<adenda>:0') na chave do neg_registar_fatura ('t1', '<adenda>#0'). */
const chaveDaBase = (k: string) => (k.startsWith("c:") ? k.slice(2) : k.startsWith("a:") ? k.slice(2).replace(/:(\d+)$/, "#$1") : null);

const hojeLisboa = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date());
const somarDias = (iso: string, dias: number) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };

async function montar(sb: SupabaseClient, ctx: Ctx, org: string, c: Corpo): Promise<{ neg: DadosNegocio; chave: string; pedido: PedidoDoc }> {
  const chave = typeof c.chave === "string" ? c.chave.trim() : "";
  if (!CHAVE_RE.test(chave)) throw new Recusa("Pagamento inválido.");
  const tipo = c.tipo === "FR" ? "FR" : c.tipo === "NC" ? "NC" : "FT";
  if ((tipo === "NC") !== chave.startsWith("nc:")) throw new Recusa("O tipo do documento não bate com o pagamento.");
  const neg = await negocio(sb, org, c.negocio);
  const linhas = linhasDoPedido(c.linhas);
  const total = totalDasLinhas(linhas);
  if (tipo !== "NC") {
    const { data: esperado } = await sb.rpc("fn_neg_erp_valor_esperado", { p_org: org, p_negocio: neg.id, p_chave: chaveDaBase(chave) });
    if (typeof esperado !== "number" && typeof esperado !== "string") throw new Recusa("A base não conhece esta parcela (a proposta aceite ou a adenda assinada).");
    if (Math.abs(Number(esperado) - total) > 0.02) throw new Recusa(`O total do documento (${total.toFixed(2)} €) não bate com o da parcela na Olyvia (${Number(esperado).toFixed(2)} €).`);
  }
  let origem: PedidoDoc["origem"];
  if (tipo === "NC") {
    const numOrigem = typeof c.origem === "string" ? c.origem.trim() : "";
    if (!numOrigem) throw new Recusa("Indique a fatura que a nota de crédito corrige.");
    const { data: ft } = await sb.from("faturas").select("numero, total").eq("organization_id", org).eq("negocio_id", neg.id).eq("numero", numOrigem).neq("estado", "anulada").maybeSingle();
    if (!ft) throw new Recusa(`A fatura ${numOrigem} não é deste negócio.`);
    if (total > Number(ft.total) + 0.01) throw new Recusa(`A nota de crédito (${total.toFixed(2)} €) passa do total da fatura ${numOrigem}.`);
    const doc = await procurarPorNumero(ctx.toc.pedir, numOrigem);
    if (!doc) throw new Recusa(`A fatura ${numOrigem} não está no TOConline: a nota de crédito emite-se lá à mão.`);
    origem = { id: doc.id, numero: doc.numero };
  }
  let isencaoId: string | undefined;
  if (linhas.some((l) => l.taxa === 0)) {
    const cod = typeof ctx.ligacao.isencao === "string" ? ctx.ligacao.isencao : "";
    if (!cod) throw new Recusa("Há linhas a 0% (autoliquidação): falta o motivo de isenção (M31 ou M35) na ligação ao TOConline.");
    isencaoId = await idDaIsencao(ctx.toc.pedir, cod);
  }
  const data = hojeLisboa(), dias = Number(c.vencimento_dias);
  const serie = tipo === "NC" ? ctx.ligacao.serie_nc : ctx.ligacao.serie_ft;
  return {
    neg, chave,
    pedido: {
      tipo, data, vencimento: dias > 0 && dias <= 120 ? somarDias(data, dias) : undefined, cliente: neg.cliente, linhas,
      serie: typeof serie === "string" && serie ? serie : undefined,
      referencia: `OLYVIA ${neg.numero} ${chave}`.slice(0, 60),
      notas: typeof c.notas === "string" ? c.notas.trim().slice(0, 500) || undefined : undefined,
      isencaoId, origem,
    },
  };
}

/** O id interno da taxa de IVA de Portugal continental (NOR 23%, RED 6%, ISE 0%). */
async function idDaTaxa(pedir: Ctx["toc"]["pedir"], taxa: 0 | 6 | 23): Promise<string> {
  const cod = taxa === 23 ? "NOR" : taxa === 6 ? "RED" : "ISE";
  const j = await pedir("GET", `/api/taxes?filter[tax_code]=${cod}&filter[tax_country_region]=PT&filter[tax_percentage]=${taxa}`);
  const L = Array.isArray(j?.data) ? j!.data as Record<string, unknown>[] : [];
  const x = L.find((t) => { const a = (t.attributes ?? {}) as Record<string, unknown>; return String(a.tax_country_region) === "PT" && Number(a.tax_percentage) === taxa; }) ?? L[0];
  if (!x?.id) throw new ErroToc(`O TOConline não tem a taxa de IVA ${taxa}% (${cod}).`, 502);
  return String(x.id);
}

/** O id interno do motivo de isenção pelo código legal (M31, M35). */
async function idDaIsencao(pedir: Ctx["toc"]["pedir"], codigo: string): Promise<string> {
  const j = await pedir("GET", `/api/tax_exemption_reasons?filter[code]=${encodeURIComponent(codigo)}`);
  const L = Array.isArray(j?.data) ? j!.data as Record<string, unknown>[] : [];
  const x = L.find((t) => String(((t.attributes ?? {}) as Record<string, unknown>).code ?? "").toUpperCase() === codigo.toUpperCase());
  if (!x?.id) throw new Recusa(`O TOConline não tem o motivo de isenção ${codigo}.`);
  return String(x.id);
}

/* ------------------------------------------------------------------ o teste (rascunho) */

async function testar(sb: SupabaseClient, ctx: Ctx, org: string, c: Corpo) {
  const { pedido } = await montar(sb, ctx, org, c);
  if (pedido.tipo === "NC") throw new Recusa("O teste é com a fatura de uma parcela.");
  const { pedir } = ctx.toc;
  const cab = await pedir("POST", "/api/commercial_sales_documents", corpoRascunho(pedido));
  const doc = lerDocumento(cab);
  if (!doc) throw new ErroToc("O TOConline não devolveu o rascunho.", 502);
  let lido = doc;
  try {
    for (const l of pedido.linhas) await pedir("POST", "/api/commercial_sales_document_lines", linhaRascunho(doc.id, l, await idDaTaxa(pedir, l.taxa)));
    lido = lerDocumento(await pedir("GET", `/api/commercial_sales_documents/${encodeURIComponent(doc.id)}`)) ?? doc;
  } finally {
    // sem valor fiscal: o rascunho apaga-se sempre
    await pedir("DELETE", `/api/commercial_sales_documents/${encodeURIComponent(doc.id)}`).catch((e) => console.error("erp-toconline: o rascunho ficou por apagar", doc.id, e instanceof Error ? e.message : e));
  }
  const esperado = totalDasLinhas(pedido.linhas);
  return { ok: true, rascunho: doc.id, apagado: true, cliente: pedido.cliente, linhas: pedido.linhas, serie: pedido.serie ?? "a de omissão",
    total: lido.total, esperado, bate: Math.abs(lido.total - esperado) <= 0.01 };
}

/* ------------------------------------------------------------------ emitir */

async function emitir(sb: SupabaseClient, ctx: Ctx, org: string, c: Corpo, uid: string | null) {
  const { neg, chave, pedido } = await montar(sb, ctx, org, c);
  const { pedir } = ctx.toc;
  const resposta = (d: Record<string, unknown>) => ({ ok: true, id: d.erp_id, numero: d.numero, total: Number(d.total), atcud: d.atcud ?? "", data: d.data, tipo: d.tipo, repetido: true });

  // o mesmo pedido outra vez: o documento que já saiu
  const { data: ja } = await sb.from("erp_documentos").select("*").eq("organization_id", org).eq("negocio_id", neg.id).eq("chave", chave).maybeSingle();
  if (ja?.estado === "emitido") return resposta(ja);
  if (ja?.estado === "a_emitir") {
    // um pedido anterior ficou a meio (a rede caiu depois do POST?): o TOConline já o tem?
    const doc = await procurarPorReferencia(pedir, pedido.referencia);
    if (doc) {
      const fim = { estado: "emitido", erp_id: doc.id, numero: doc.numero, total: doc.total, atcud: doc.atcud || null, data: doc.data || pedido.data, emitido_em: new Date().toISOString(), erro: null };
      await sb.from("erp_documentos").update(fim).eq("id", ja.id);
      return resposta({ ...ja, ...fim });
    }
    if (Date.now() - new Date(ja.criado_em).getTime() < 60_000) throw new Recusa("Este documento já está a ser emitido. Espere um minuto e volte a abrir o negócio.", 409);
  }
  const reg = { organization_id: org, negocio_id: neg.id, chave, tipo: pedido.tipo, estado: "a_emitir", total: totalDasLinhas(pedido.linhas),
    origem: pedido.origem?.numero ?? null, pedido_por: uid, criado_em: new Date().toISOString(), erro: null };
  const { data: linha, error: eReg } = ja
    ? await sb.from("erp_documentos").update(reg).eq("id", ja.id).select().single()
    : await sb.from("erp_documentos").insert(reg).select().single();
  if (eReg || !linha) throw new Recusa(eReg?.code === "23505" ? "Este documento já está a ser emitido." : "Não foi possível preparar o documento.", 409);

  let doc;
  try {
    doc = lerDocumento(await pedir("POST", "/api/v1/commercial_sales_documents", corpoV1(pedido), true));
    // a resposta do v1 não está documentada: sem número, lê-se pela referência
    if (!doc?.numero) doc = (await procurarPorReferencia(pedir, pedido.referencia)) ?? doc;
  } catch (e) {
    // recusado pelo TOConline: nada foi emitido (fica 'erro' e pode tentar-se outra vez)
    if (e instanceof ErroToc && e.status >= 400 && e.status < 500) {
      await sb.from("erp_documentos").update({ estado: "erro", erro: e.message.slice(0, 500) }).eq("id", linha.id);
    }
    throw e;
  }
  if (!doc?.id || !doc.numero) throw new ErroToc("O TOConline não confirmou o documento. Veja no TOConline antes de tentar outra vez.", 502);
  const fim = { estado: "emitido", erp_id: doc.id, numero: doc.numero, total: doc.total || reg.total, atcud: doc.atcud || null, data: doc.data || pedido.data, emitido_em: new Date().toISOString() };
  await sb.from("erp_documentos").update(fim).eq("id", linha.id);
  await sb.from("erp_ligacoes").update({ ultimo_erro: null, ultimo_erro_em: null }).eq("organization_id", org);
  return { ...resposta({ ...linha, ...fim }), repetido: false };
}

/* ------------------------------------------------------------------ o PDF */

async function pdf(ctx: Ctx, c: Corpo) {
  const id = typeof c.id === "string" && /^\d{1,20}$/.test(c.id) ? c.id : null;
  if (!id) throw new Recusa("Documento inválido.");
  const j = await ctx.toc.pedir("GET", `/api/url_for_print/${id}?filter[type]=Document&filter[copies]=1`);
  const u = ((j?.data as Record<string, unknown> | undefined)?.attributes as Record<string, unknown> | undefined)?.url as Record<string, unknown> | undefined;
  if (!u?.host || !u?.path) throw new ErroToc(mensagemDoErro(j, 502), 502);
  const endereco = `${u.scheme ?? "https"}://${u.host}${u.path}`;
  if (!/^https:\/\/[\w.-]+\.toconline\.pt\//i.test(endereco)) throw new ErroToc("O TOConline deu um endereço de PDF inesperado.", 502);
  const r = await fetch(endereco, { signal: AbortSignal.timeout(25_000) });
  const b = new Uint8Array(await r.arrayBuffer());
  if (!r.ok || b.length < 5 || String.fromCharCode(...b.slice(0, 4)) !== "%PDF") throw new ErroToc("O TOConline não deu o PDF.", 502);
  if (b.length > 15 * 1024 * 1024) throw new ErroToc("O PDF do TOConline é grande demais.", 502);
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return { ok: true, pdf: btoa(bin) };
}
