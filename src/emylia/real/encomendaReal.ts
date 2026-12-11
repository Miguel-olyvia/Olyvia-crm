// CRM (28/10/2026): a encomenda de cliente e as encomendas a fornecedor do negócio, lidas da base, nos ecrãs da Emylia (Materiais da obra,
// o resumo no Financeiro e na Obra, a receção). Na V1 vinham do Inventário de exemplo do browser (inventario/loja). Na Olyvia a encomenda
// de cliente é o contrato assinado com ec_emitida_em (20261231980000, 20261231999700: nasce com a fatura e o 1.º pagamento validados, e
// a base pede logo ao fornecedor o que falta). Aqui lê-se o documento da encomenda (rpc_get_client_order_document: as linhas com o
// reservado, o servido, o pedido e o recebido) e as encomendas a fornecedor do contrato (purchase_orders), e monta-se o mesmo resumo que
// os ecrãs já mostram (ResumoEcNeg). O resumo de um negócio com encomenda na base passa a ser este (inventario/ponteNegocios.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { EC_ESTADOS, type EstadoEc, type EstadoLinhaEc } from "../inventario/ec";
import type { FasePo, LinhaResumoNeg, PoResumoNeg, ResumoEcNeg } from "../inventario/ponteNegocios";
import { missingBlockReason } from "@/components/client-orders/missingCause";

export interface LinhaDocEc {
  quote_line_id: string; item_type: "product" | "service"; product_id: string | null; product_name: string | null; product_sku: string | null;
  quantity: number | null; unidade: string | null; line_status: string | null; purchase_order_id: string | null;
  qty_needed: number | null; qty_reserved: number | null; qty_ordered: number | null; qty_received: number | null; qty_missing: number | null;
  qty_served: number | null; has_preferred_supplier: boolean | null;
  /** 19/11 (20270124010000): porque é que a falta não se pode pedir ao fornecedor (no_preferred_supplier | incompatible_supplier_uom);
   *  null = pode; ausente = a base sem a migration (vale has_preferred_supplier). */
  request_block_reason?: string | null;
  /** A saída de stock (movimento «saida») que serviu a linha; null sem saída. Uma «venda» (a baixa no stock ao validar o pagamento)
   *  também conta como servida na base, mas o material ainda está no armazém. */
  stock_exit_movement_id?: string | null;
}
export interface DocEc { contract_id?: string; order_number: string | null; signed?: boolean; lines: LinhaDocEc[] }
export interface PoBase { id: string; order_number: string | null; status: string; expected_delivery: string | null; fornecedor: string | null;
  /** 30/10 (20270101410000): publicada no portal do fornecedor, e a data que ele lá prometeu. Sem o campo (leitura antiga), como antes. */
  publicada?: boolean; prometida?: string | null }

const n = (x: unknown): number => { const v = Number(x); return Number.isFinite(v) ? v : 0; };
const FASE: Record<string, FasePo> = {
  pending: "por aprovar", draft: "por aprovar", ordered: "no portal", sent: "no portal", partially_received: "parcial", received: "recebida", cancelled: "cancelada",
};

export const poResumo = (p: PoBase): PoResumoNeg => ({
  id: p.order_number ?? p.id, uuid: p.id, forn: p.fornecedor ?? "Fornecedor", estado: p.status,
  // 30/10: encomendada a um fornecedor sem portal (não publicada) não está "no portal do fornecedor"
  fase: (p.status === "ordered" || p.status === "sent") && p.publicada === false ? "por email" : FASE[p.status] ?? "no portal",
  prometida: p.prometida ? p.prometida.slice(0, 10) : null, prevista: (p.prometida ?? p.expected_delivery ?? "").slice(0, 10),
});

/** O estado de uma linha, como o Inventário da V1 o diz (servido, pronto a sair, à espera do fornecedor, sem fornecedor…). */
export function estadoDaLinha(l: LinhaDocEc): EstadoLinhaEc {
  if (l.item_type !== "product") return "service";
  const q = n(l.qty_needed) || n(l.quantity), servido = n(l.qty_served), res = n(l.qty_reserved), ped = n(l.qty_ordered), rec = n(l.qty_received);
  if (q > 0 && servido >= q) {
    // 2/11 (reunião, negócio 1014: "saiu para a obra, mas não saiu"): ao validar o pagamento, a base regista uma «venda» do que há em
    // stock e dá a linha como servida. Sem a saída de stock (stock_exit_movement_id), o material está pronto no armazém, não na obra.
    if ("stock_exit_movement_id" in l && !l.stock_exit_movement_id) return rec > 0 ? "recvpo" : "ready";
    return "served";
  }
  // 30/10 (visto no browser): como a base (rpc_get_client_order_document: "is_served = qty_served + qty_received >= qty_needed"), o que
  // chegou do fornecedor para esta linha conta; antes, com a receção feita e a reserva a 0, a linha ficava "parcial" e a obra não arrancava
  if (q > 0 && servido + Math.max(res, rec) >= q) return rec > 0 ? "recvpo" : "ready";
  if (ped > rec) return "waitpo";
  // 19/11: presa com o critério do pedido ao fornecedor (sem fornecedor preferido OU a unidade do fornecedor incompatível)
  if (n(l.qty_missing) > 0 && missingBlockReason(l)) return "nosup";
  if (res > 0 || servido > 0) return "partial";
  return "missing";
}

/** O resumo da encomenda de cliente da base, no formato dos ecrãs. */
export function resumoDaBase(doc: DocEc, pos: readonly PoBase[]): ResumoEcNeg {
  const porId = new Map(pos.map((p) => [p.id, poResumo(p)]));
  const ec = doc.order_number ?? "Encomenda de cliente";
  const linhas: LinhaResumoNeg[] = (doc.lines ?? []).filter((l) => l.item_type === "product").map((l) => {
    const st = estadoDaLinha(l), q = n(l.qty_needed) || n(l.quantity);
    const servido = n(l.qty_served), pronto = n(l.qty_reserved), aChegar = Math.max(0, n(l.qty_ordered) - n(l.qty_received));
    const semForn = st === "nosup" ? n(l.qty_missing) : 0;
    const po = l.purchase_order_id ? porId.get(l.purchase_order_id) : undefined;
    // 19/11: a causa concreta da linha presa, e o que se pode pedir ao fornecedor («Pedir o que falta ao fornecedor»)
    const causa = semForn > 0 ? missingBlockReason(l) ?? undefined : undefined;
    const pedir = st !== "nosup" && missingBlockReason(l) === null ? Math.max(0, n(l.qty_missing)) : 0;
    return {
      ec, id: l.quote_line_id, sku: l.product_sku ?? "", n: l.product_name ?? "Produto", q, un: l.unidade ?? "un", st, rotulo: l.line_status ?? st,
      aBordo: false, saida: servido, pronto, aChegar, semForn, pos: po ? [po] : [], ...(causa ? { causa } : {}), ...(pedir > 0 ? { pedir } : {}),
    };
  });
  const servidas = linhas.filter((l) => l.st === "served").length, prontas = linhas.filter((l) => l.st === "ready" || l.st === "recvpo").length;
  const aFornecedor = linhas.filter((l) => l.aChegar > 0).length, semForn = linhas.filter((l) => l.semForn > 0).length;
  const estado: EstadoEc = linhas.length && servidas === linhas.length ? "full" : semForn ? "nosup" : aFornecedor ? "waiting" : "partial";
  const pronta = linhas.every((l) => l.st === "served" || l.st === "ready" || l.st === "recvpo");
  return {
    // 30/10 (visto no browser): tudo garantido no armazém dizia "Parcialmente pendente"
    id: ec, eliminada: false, estado, rotulo: pronta && estado !== "full" && linhas.length ? "Pronta a sair para a obra" : EC_ESTADOS[estado], linhas, ajustes: [],
    tot: { linhas: linhas.length, servidas, prontas, aBordo: 0, aFornecedor, semForn }, pos: [...porId.values()],
    pronta,
  };
}

/* ------------------------------------------------------------------ 30/10: aprovar a encomenda a fornecedor */
// A encomenda a fornecedor nasce pendente (a base pede ao fornecedor o que falta quando emite a encomenda de cliente). Quem a aprova e a
// envia ao fornecedor é Compras e armazém (o papel do RH, 20270101340000, ou purchase_orders.approve): rpc_po_send_to_supplier. A página
// liga o aprovador (com a releitura das encomendas); fora dela não há botão.
type Aprovador = (uuid: string) => Promise<void>;
let aprovador: Aprovador | null = null;
export const definirAprovadorPo = (f: Aprovador | null): void => { aprovador = f; };
export const aprovadorPo = (): Aprovador | null => aprovador;

/** Aprova e envia ao fornecedor. A mensagem de erro da base volta tal como vem (sem fornecedor, sem linhas, sem permissão). */
export async function aprovarPoReal(sb: SupabaseClient, uuid: string): Promise<{ publicada: boolean; aviso: string | null }> {
  const { data, error } = await sb.rpc("rpc_po_send_to_supplier" as never, { p_po_id: uuid } as never);
  if (error) throw new Error(error.message || "Não foi possível aprovar a encomenda a fornecedor.");
  const r = (data ?? {}) as { published?: boolean; warning?: string | null };
  return { publicada: r.published === true, aviso: r.warning ?? null };
}

/* ------------------------------------------------------------------ 19/11: pedir o que falta ao fornecedor */
// O mesmo botão do Inventário (Encomendas de cliente, «Pedir o que falta ao fornecedor»), no passo Materiais da obra: a mesma RPC
// (rpc_request_missing_from_supplier, que exige purchase_orders.create e client_orders.view). A página liga quem pede (com a
// releitura das encomendas); fora dela não há botão.
export interface ResultadoPedido { criadas: number; linhas: number; semFornecedor: number; outras: number; erros: number }
type Pedidor = (contrato: string) => Promise<void>;
let pedidor: Pedidor | null = null;
export const definirPedidorFalta = (f: Pedidor | null): void => { pedidor = f; };
export const pedidorFalta = (): Pedidor | null => pedidor;

/** Pede ao fornecedor o que falta na encomenda de cliente (o contrato). A mensagem de erro da base volta tal como vem. */
export async function pedirFaltaReal(sb: SupabaseClient, contrato: string): Promise<ResultadoPedido> {
  const { data, error } = await sb.rpc("rpc_request_missing_from_supplier" as never, { p_contract_id: contrato } as never);
  if (error) throw new Error(error.message || "Não foi possível pedir o que falta ao fornecedor.");
  const r = (data ?? {}) as Record<string, unknown>;
  return { criadas: n(r.purchase_orders_created), linhas: n(r.items_created), semFornecedor: n(r.skipped_no_supplier), outras: n(r.skipped_other), erros: n(r.errors) };
}

/** O aviso do resultado, em palavras. */
export function textoPedido(r: ResultadoPedido): { msg: string; sub: string; kind: "ok" | "bad" } {
  const mat = (x: number) => `${x} ${x === 1 ? "material" : "materiais"}`;
  const presos = [r.semFornecedor ? `${mat(r.semFornecedor)} sem fornecedor preferido` : "", r.outras ? `${mat(r.outras)} com a unidade do fornecedor incompatível` : "",
    r.erros ? `${r.erros} com erro` : ""].filter(Boolean).join(", ");
  if (r.linhas > 0) {
    const novas = r.criadas ? ` em ${r.criadas === 1 ? "1 encomenda nova" : `${r.criadas} encomendas novas`}` : "";
    return { msg: "Pedido ao fornecedor", sub: `${mat(r.linhas)} pedidos${novas}, por aprovar nas Compras.${presos ? ` Ficaram de fora: ${presos}.` : ""}`, kind: "ok" };
  }
  return { msg: "Nada pedido ao fornecedor", sub: presos ? `Ficaram de fora: ${presos}. Resolva no Catálogo.` : "Não havia nada em falta para pedir.", kind: presos ? "bad" : "ok" };
}

/* ------------------------------------------------------------------ os resumos reais (pela referência do negócio) */
let reais = new Map<string, ResumoEcNeg>();
/** 25/11: já se leram as encomendas da base (antes disso, a obra não diz «sem materiais»: diz que está a ler) */
let lidas = false;
const ouvintes = new Set<() => void>();
/** Os resumos da base, pela referência do negócio na Emylia (refNegocio: "CT 2026/<n>"). null: volta ao Inventário do browser. */
export function definirEncomendasReais(m: Map<string, ResumoEcNeg> | null): void {
  reais = m ?? new Map();
  lidas = m !== null;
  for (const f of ouvintes) f();
}
export const encomendaReal = (ref: string | null | undefined): ResumoEcNeg | undefined => (ref ? reais.get(ref) : undefined);
/** 25/11 (1048: «Materiais: sem encomenda» durante uns segundos, com 38 materiais na encomenda): a encomenda de cliente desta obra ainda
 *  está a ser lida da base (conta real, encomenda emitida, leitura por chegar). */
export const encomendaPorLer = (ref: string | null | undefined, real: boolean): boolean => real && !!ref && !lidas;
export const subscreverEncomendasReais = (f: () => void): (() => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

type Consulta = { eq: (c: string, v: string) => Consulta; is: (c: string, v: null) => Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }> };

/** As encomendas a fornecedor como neg_ler_encomendas_fornecedor as devolve. */
function posDaFuncao(data: unknown): PoBase[] {
  return (Array.isArray(data) ? data as Record<string, unknown>[] : []).map((p) => ({
    id: String(p.id), order_number: (p.order_number as string | null) ?? null, status: String(p.status ?? ""),
    expected_delivery: (p.expected_delivery as string | null) ?? null, fornecedor: (p.fornecedor as string | null) ?? null,
    ...(typeof p.publicada === "boolean" ? { publicada: p.publicada } : {}), prometida: (p.prometida as string | null) ?? null,
  }));
}

/** Lê o documento e as encomendas a fornecedor de um contrato. */
export async function lerEncomendaReal(sb: SupabaseClient, org: string, contractId: string): Promise<ResumoEcNeg> {
  const { data, error } = await sb.rpc("rpc_get_client_order_document" as never, { p_contract_id: contractId } as never);
  if (error) throw new Error(error.message || "Não foi possível ler a encomenda de cliente.");
  // 30/10 (20270101360000): pela base, que aceita o papel do RH (Compras e armazém não lê purchase_orders pelo RLS do perfil da Olyvia);
  // sem a função (a migration por aplicar), da tabela, como antes
  const r = await sb.rpc("neg_ler_encomendas_fornecedor" as never, { p_org: org, p_contrato: contractId } as never);
  let pos: PoBase[];
  if (!r.error && Array.isArray(r.data)) {
    pos = posDaFuncao(r.data);
  } else {
    if (r.error && r.error.code !== "PGRST202" && r.error.code !== "42883") throw new Error(r.error.message || "Não foi possível ler as encomendas a fornecedor.");
    const tabela = sb.from("purchase_orders" as never) as unknown as { select: (c: string) => Consulta };
    const pq = await tabela.select("id, order_number, status, expected_delivery, suppliers(name)")
      .eq("organization_id", org).eq("source_type", "contract").eq("source_id", contractId).is("deleted_at", null);
    if (pq.error) throw new Error(pq.error.message);
    pos = (pq.data ?? []).map((p) => ({
      id: String(p.id), order_number: (p.order_number as string | null) ?? null, status: String(p.status ?? ""),
      expected_delivery: (p.expected_delivery as string | null) ?? null, fornecedor: (p.suppliers as { name?: string } | null)?.name ?? null,
    }));
  }
  return resumoDaBase((data ?? { order_number: null, lines: [] }) as DocEc, pos);
}

// 04/12 (Rúben: «sinto que a plataforma está lenta»): as encomendas lidas há pouco, por organização e contrato. Abrir /negocios lia as
// cerca de 30 encomendas da Mudelar, uma a uma (meio segundo cada na base), e voltar à página lia-as todas outra vez. Só a abertura
// aceita uma leitura recente (maxIdadeMs); as releituras depois de gravar leem sempre da base, e guardam o que leram.
const recentes = new Map<string, { t: number; r: ResumoEcNeg }>();

/** Quantos contratos vão em cada pedido de neg_ler_encomendas_varias (cada documento leva até meio segundo na base, e o pedido corta
 *  aos 8 segundos). 11/12 (desempenho): 20, o máximo da função (eram 6). Desde 20270137900000 cada documento leva ~85 ms e as reservas
 *  da organização leem-se uma vez por pedido: medido no testarh, 60 contratos em 2,7 s de base em grupos de 20 (4,0 s em grupos de 6). */
export const ENCOMENDAS_POR_PEDIDO = 20;
/** false depois de a base dizer que não tem neg_ler_encomendas_varias (a migration por aplicar): um pedido por contrato, como antes. */
let comLote = true;

/** Vários contratos num pedido só (neg_ler_encomendas_varias, 20270134900000): contrato → o resumo, ou o erro desse contrato. null: o
 *  pedido não correu (sem a função, ou falhou inteiro): lê-se um a um. */
async function lerLote(sb: SupabaseClient, org: string, contratos: readonly string[]): Promise<Map<string, ResumoEcNeg | Error> | null> {
  if (!comLote) return null;
  try {
    const { data, error } = await sb.rpc("neg_ler_encomendas_varias" as never, { p_org: org, p_contratos: contratos } as never);
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") comLote = false;
      return null;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const m = new Map<string, ResumoEcNeg | Error>();
    for (const [c, v] of Object.entries(data as Record<string, { doc?: unknown; pos?: unknown; erro?: string }>)) {
      if (!v || typeof v !== "object") continue;
      if (v.erro) { m.set(c, new Error(v.erro)); continue; }
      m.set(c, resumoDaBase((v.doc ?? { order_number: null, lines: [] }) as DocEc, posDaFuncao(v.pos)));
    }
    return m;
  } catch { return null; }
}

/** As encomendas emitidas de vários negócios (ref → contrato). Um erro num não impede os outros: volta na lista de erros.
 *  `maxIdadeMs`: aceita a de uma leitura feita há menos de tanto tempo (por omissão, nenhuma: lê da base).
 *  04/12: lidas da base em grupos de ENCOMENDAS_POR_PEDIDO (eram dois pedidos por contrato, 74 ao abrir /negocios na Mudelar). */
export async function lerEncomendasReais(
  sb: SupabaseClient, org: string, pares: readonly { ref: string; contrato: string }[], maxIdadeMs = 0,
): Promise<{ mapa: Map<string, ResumoEcNeg>; erros: string[] }> {
  const mapa = new Map<string, ResumoEcNeg>(), erros: string[] = [];
  const porLer: { ref: string; contrato: string }[] = [];
  for (const p of pares) {
    const ja = recentes.get(`${org}|${p.contrato}`);
    if (maxIdadeMs > 0 && ja && Date.now() - ja.t < maxIdadeMs) mapa.set(p.ref, ja.r); else porLer.push(p);
  }
  const guardar = (p: { ref: string; contrato: string }, r: ResumoEcNeg | Error) => {
    const k = `${org}|${p.contrato}`;
    if (r instanceof Error) { recentes.delete(k); erros.push(`${p.ref}: ${r.message}`); return; }
    recentes.set(k, { t: Date.now(), r });
    mapa.set(p.ref, r);
  };
  for (let i = 0; i < porLer.length; i += ENCOMENDAS_POR_PEDIDO) {
    const grupo = porLer.slice(i, i + ENCOMENDAS_POR_PEDIDO);
    const lote = await lerLote(sb, org, [...new Set(grupo.map((p) => p.contrato))]);
    for (const p of grupo) {
      const r = lote?.get(p.contrato);
      if (r) { guardar(p, r); continue; }
      // sem lote (ou o contrato não veio nele): um a um, como antes
      try { guardar(p, await lerEncomendaReal(sb, org, p.contrato)); } catch (e) { guardar(p, e as Error); }
    }
  }
  return { mapa, erros };
}
