// 28/12/2026: as cobranças da BMG Services no TOConline (Edge Function bmg-toconline). Sem imports de fora: corre no Deno e nos testes.
// Os valores, o NIF e a morada vêm sempre da base (bmg_beta_toc_dados); do ecrã só chega qual é a cobrança e o total que a pessoa viu.
// Um documento emitido fica certificado e não se apaga. Por isso, quando não se sabe se saiu, nunca se tenta outra vez sozinho: diz-se
// (codigo «duvida») e é uma pessoa que vai ver ao TOConline.
import { corpoV1, ErroToc, lerDocumento, totalDasLinhas, type DocToc, type PedidoDoc, type TaxaIva } from "./toconline.ts";
import { corpoRascunho, linhaRascunho } from "./toconlineRascunho.ts";
import { idDaIsencao, idDaTaxa, lerSeries, Recusa, type Ctx, type Sb } from "./toconlineServidor.ts";

type Pedir = Ctx["toc"]["pedir"];

/** O que a base diz que vai na fatura (bmg_beta_toc_dados). */
export interface DadosCobranca {
  fatura_id: string; org: string; estado: string; documento: string | null; referencia: string; linha: string; /** Um pedido anterior ficou sem resposta. */ a_meio?: boolean;
  valor: number | string; iva_taxa: number | string; total: number | string; data: string; vencimento: string; falta: string | null;
  cliente: { nif: string; nome: string; morada: string | null; cp: string | null };
}
export interface Emitida { numero: string; id: string; total: number; repetida: boolean }

/** Um pedido que ficou sem resposta certa. O ecrã mostra o caminho para o resolver. */
export class Duvida extends Recusa {
  readonly codigo = "duvida";
  constructor(msg = "Não se sabe se a fatura saiu. Vê no TOConline antes de tentar outra vez.") { super(msg, 409); }
}

/** Saiu mesmo, mas a Olyvia não o guardou. O ecrã mostra o número e nunca oferece emitir outra vez. */
export class Saiu extends Recusa {
  readonly codigo = "saiu";
  constructor(readonly numero: string) { super(`A fatura ${numero} saiu no TOConline, mas a Olyvia não a conseguiu guardar. Não a emitas outra vez.`, 409); }
}

/** O erro da base: «BMSnnn: …» é uma frase para a pessoa; o resto é uma falha. */
export function erroDaBase(e: { code?: string; message?: string }): Error {
  const m = /^BMS\d{3}: ([\s\S]+)$/.exec(e.message ?? "");
  if (m) return new Recusa(m[1].charAt(0).toUpperCase() + m[1].slice(1), e.code === "42501" ? 403 : 409);
  if (e.code === "PGRST202" || e.code === "42883") return new Recusa("Falta correr o SQL «BMG 28» nesta base.", 409);
  return new Error(`a base respondeu com erro (${e.code ?? "?"})`);
}
async function base<T>(sb: Sb, funcao: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb.rpc(funcao, args);
  if (error) throw erroDaBase(error);
  return data as T;
}

const igual = (a: number, b: number) => Math.abs(a - b) <= 0.01;

/** O documento a pedir ao TOConline. */
export function pedidoDaCobranca(d: DadosCobranca, serie: string | null, isencaoId?: string): PedidoDoc {
  const taxa = Number(d.iva_taxa);
  if (![0, 6, 23].includes(taxa)) throw new Recusa("O IVA desta cobrança não é 0, 6 nem 23%.");
  const p: PedidoDoc = {
    tipo: "FT", data: d.data, vencimento: d.vencimento, referencia: d.referencia, serie: serie || undefined, isencaoId,
    cliente: { nif: d.cliente.nif, nome: d.cliente.nome, morada: d.cliente.morada ?? undefined, cp: d.cliente.cp ?? undefined },
    linhas: [{ descricao: d.linha, base: Number(d.valor), taxa: taxa as TaxaIva }],
  };
  if (!igual(totalDasLinhas(p.linhas), Number(d.total))) throw new Recusa("O total da fatura não bate com o da cobrança.");
  return p;
}

/** Antes de reservar: a ligação responde, a série existe e o motivo de isenção também. Se algo falhar aqui, nada saiu nem ficou a meio. */
async function preparar(ctx: Ctx, d: DadosCobranca): Promise<PedidoDoc> {
  if (d.falta) throw new Recusa(d.falta);
  const serie = typeof ctx.ligacao.serie_ft === "string" && ctx.ligacao.serie_ft ? ctx.ligacao.serie_ft : null;
  const series = (await lerSeries(ctx.toc.pedir)).filter((s) => s.tipo === "FT" && s.ativa);
  if (!series.length) throw new Recusa("O TOConline não tem nenhuma série de faturas ativa. Pede ao contabilista que a crie e comunique à AT.");
  if (serie && !series.some((s) => s.prefixo === serie)) throw new Recusa(`O TOConline não tem a série de faturas «${serie}». Corrige-a na ligação.`);
  let isencaoId: string | undefined;
  if (Number(d.iva_taxa) === 0) {
    const codigo = typeof ctx.ligacao.isencao === "string" ? ctx.ligacao.isencao : "";
    if (!codigo) throw new Recusa("Esta cobrança não tem IVA: falta o motivo de isenção na ligação ao TOConline.");
    isencaoId = await idDaIsencao(ctx.toc.pedir, codigo);
  }
  return pedidoDaCobranca(d, serie, isencaoId);
}

/** O TOConline não deixa procurar pela referência (não aceitou nenhum dos filtros, ou ignorou-os). Não é o mesmo que «não existe». */
export class SemProcura extends Error {}

/** Procura pela nossa referência. Primeiro com o filtro geral da documentação («Filtro de parâmetros»), depois com o filtro simples. Uma falha de
 *  rede, de sessão ou do lado deles sobe tal como veio: nunca passa por «não existe». */
export async function procurarEmitida(pedir: Pedir, referencia: string): Promise<DocToc | null> {
  if (!/^[\w -]{1,80}$/.test(referencia)) throw new SemProcura("referência com letras que não se podem procurar");
  const filtros = [`filter=${encodeURIComponent(`"documents.external_reference='${referencia}'"`)}`, `filter[external_reference]=${encodeURIComponent(referencia)}`];
  for (const f of filtros) {
    let j: Record<string, unknown> | null;
    try { j = await pedir("GET", `/api/commercial_sales_documents?${f}&page[size]=20`); }
    catch (e) { if (e instanceof ErroToc && [400, 404, 422].includes(e.status)) continue; throw e; }
    if (!Array.isArray(j?.data)) continue;
    const l = (j!.data as unknown[]).map(lerDocumento).filter((x): x is DocToc => !!x);
    // vieram outras: o filtro foi ignorado, e a nossa pode estar mais à frente
    if (l.some((x) => x.referencia !== referencia)) continue;
    // 0 é rascunho e 4 é anulada
    return l.find((x) => x.status !== 4 && x.status !== 0 && x.numero) ?? null;
  }
  throw new SemProcura("o TOConline não deixou procurar pela referência");
}

/* ------------------------------------------------------------------ testar */

export interface Teste { total: number; esperado: number; bate: boolean; apagado: boolean; rascunho: string; serie: string; clienteExiste: boolean | null }

/** Sem valor fiscal: cria um rascunho no TOConline, lê o total que ele calculou e apaga-o. */
export async function testar(ctx: Ctx, d: DadosCobranca): Promise<Teste> {
  const { pedir } = ctx.toc, p = await preparar(ctx, d), taxId = await idDaTaxa(pedir, p.linhas[0].taxa);
  // só para avisar: sem ficha, o TOConline cria o cliente quando a fatura sair
  const clienteExiste = await pedir("GET", `/api/customers?filter[tax_registration_number]=${encodeURIComponent(p.cliente.nif)}`)
    .then((j) => (Array.isArray(j?.data) ? j!.data.length > 0 : null)).catch(() => null);
  const doc = lerDocumento(await pedir("POST", "/api/commercial_sales_documents", corpoRascunho(p)));
  if (!doc) throw new ErroToc("O TOConline não devolveu o rascunho. Vê se ficou lá algum por apagar.", 502);
  let lido: DocToc | null = null, falha: unknown = null, apagado = true;
  try {
    for (const l of p.linhas) await pedir("POST", "/api/commercial_sales_document_lines", linhaRascunho(doc.id, l, taxId));
    lido = lerDocumento(await pedir("GET", `/api/commercial_sales_documents/${encodeURIComponent(doc.id)}`));
  } catch (e) { falha = e; }
  try { await pedir("DELETE", `/api/commercial_sales_documents/${encodeURIComponent(doc.id)}`); }
  catch (e) { apagado = false; console.error("bmg-toconline: o rascunho ficou por apagar", doc.id, e instanceof Error ? e.message : e); }
  if (falha || !lido) {
    const m = falha instanceof Error ? falha.message : "O TOConline não deixou ler o rascunho.";
    throw new ErroToc(apagado ? m : `${m} O rascunho ${doc.id} ficou por apagar no TOConline.`, 502);
  }
  const esperado = Number(d.total);
  return { total: lido.total, esperado, bate: igual(lido.total, esperado), apagado, rascunho: doc.id, serie: p.serie ?? "", clienteExiste };
}

/* ------------------------------------------------------------------ emitir */

interface Reserva { acao: "emitir" | "ja" | "a_meio"; dados: DadosCobranca; documento: { numero: string | null; erp_id: string | null; total: number | string | null; pedido_em: string | null } }
const ESPERA_MS = 2 * 60_000;

/** Guarda na base o que saiu. Se não conseguir, a pessoa fica a saber o número. */
async function guardar(sb: Sb, fatura: string, doc: DocToc): Promise<Emitida> {
  const { error } = await sb.rpc("bmg_beta_toc_emitida", { p_fatura: fatura, p_doc: { id: doc.id, numero: doc.numero, total: doc.total || null, atcud: doc.atcud, data: doc.data } });
  if (error) {
    console.error("bmg-toconline: a fatura saiu e não ficou guardada", fatura, doc.id, error.code);
    throw new Saiu(doc.numero);
  }
  return { numero: doc.numero, id: doc.id, total: doc.total, repetida: false };
}

/** FICA CERTIFICADA. O mesmo pedido outra vez devolve a mesma fatura. `visto`: o total que a pessoa confirmou no ecrã. */
export async function emitir(sb: Sb, ctx: Ctx, d: DadosCobranca, visto: unknown, uid: string, agora = Date.now()): Promise<Emitida> {
  if (typeof visto !== "number" || !igual(visto, Number(d.total))) throw new Recusa("O valor desta cobrança mudou entretanto. Fecha, volta a abrir e confirma.", 409);
  const { pedir } = ctx.toc;
  // com uma a meio não se prepara nada: primeiro sabe-se o que lhe aconteceu
  const aMeio = async (r: Reserva): Promise<Emitida> => {
    let doc: DocToc | null = null;
    try { doc = await procurarEmitida(pedir, r.dados.referencia); } catch (e) {
      console.error("bmg-toconline: não se conseguiu procurar", d.fatura_id, e instanceof ErroToc ? e.status : e instanceof Error ? e.message : e);
      if (!(e instanceof SemProcura)) throw new Recusa("O TOConline não está a responder e não se sabe se esta fatura saiu. Espera um pouco e tenta outra vez. Não a emitas por outro lado.", 502);
    }
    if (doc) return { ...(await guardar(sb, d.fatura_id, doc)), repetida: true };
    if (agora - new Date(r.documento.pedido_em ?? 0).getTime() < ESPERA_MS) throw new Recusa("Esta fatura já está a ser emitida. Espera dois minutos e volta a abrir.", 409);
    throw new Duvida();
  };
  const p = d.documento || d.a_meio ? null : await preparar(ctx, d);
  // alguém pode ter dito «não saiu» de uma que afinal saiu: procura-se sempre antes. Só se segue sem isso quando o TOConline não deixa
  // mesmo procurar; qualquer outra falha pára aqui, ainda sem nada reservado
  const antes = !p ? null : await procurarEmitida(pedir, d.referencia).catch((e) => {
    if (e instanceof SemProcura) { console.error("bmg-toconline:", e.message); return null; }
    throw e;
  });
  const r = await base<Reserva>(sb, "bmg_beta_toc_reservar", { p_fatura: d.fatura_id, p_uid: uid });
  if (r.acao === "ja") return { numero: r.documento.numero ?? "", id: r.documento.erp_id ?? "", total: Number(r.documento.total), repetida: true };
  if (r.acao === "a_meio") return aMeio(r);

  if (antes) return { ...(await guardar(sb, d.fatura_id, antes)), repetida: true };

  const recusar = async (porque: string) => {
    const { error } = await sb.rpc("bmg_beta_toc_recusada", { p_fatura: d.fatura_id, p_erro: porque });
    if (error) console.error("bmg-toconline: a recusa não ficou anotada", d.fatura_id, error.code);
  };
  // entre o que se viu e a reserva a base pode ter mudado: aqui ainda nada saiu
  if (!p || !igual(Number(r.dados.total), visto) || r.dados.cliente.nif !== p.cliente.nif) {
    await recusar("A cobrança mudou enquanto se emitia.");
    throw new Recusa("Esta cobrança mudou entretanto. Fecha, volta a abrir e confirma.", 409);
  }
  let doc: DocToc | null;
  try {
    doc = lerDocumento(await pedir("POST", "/api/v1/commercial_sales_documents", corpoV1(p), true));
  } catch (e) {
    // recusada pelo TOConline: nada saiu. Tudo o resto (sem rede, tempo esgotado, erro do lado deles) fica em dúvida
    if (e instanceof ErroToc && e.status >= 400 && e.status < 500 && e.status !== 408) { await recusar(e.message); throw e; }
    console.error("bmg-toconline: a emissão ficou sem resposta certa", d.fatura_id, e instanceof Error ? e.message : e);
    doc = null;
  }
  // a resposta do v1 não está documentada: sem número, procura-se pela nossa referência
  if (!doc?.id || !doc.numero) doc = await procurarEmitida(pedir, r.dados.referencia).catch((e) => { console.error("bmg-toconline: não se conseguiu procurar a que se emitiu", d.fatura_id, e instanceof Error ? e.message : e); return null; });
  if (!doc) throw new Duvida();
  return guardar(sb, d.fatura_id, doc);
}

/** As que ficaram a meio: procuram-se no TOConline e guardam-se as que saíram. Nunca emite. Devolve quantas se encontraram. */
export async function recuperar(sb: Sb, pedir: Pedir, aMeio: readonly { fatura_id: string; referencia: string }[]): Promise<number> {
  let n = 0;
  for (const x of aMeio) {
    try {
      const doc = await procurarEmitida(pedir, x.referencia);
      if (doc) { await guardar(sb, x.fatura_id, doc); n++; }
    } catch (e) {
      // uma que a base não aceita não pára as outras; se for o TOConline a falhar, volta-se daqui a pouco
      if (!(e instanceof Saiu)) throw e;
      console.error("bmg-toconline: a fatura que saiu não ficou guardada", x.fatura_id);
    }
  }
  return n;
}

/* ------------------------------------------------------------------ as compras, só para ver */

export interface Compra { id: string; numero: string; fornecedor: string; nif: string; data: string; vencimento: string; total: number; emFalta: number }
const num = (x: unknown) => { const v = Number(String(x ?? "").replace(",", ".")); return Number.isFinite(v) ? v : 0; };
const txt = (x: unknown) => (x == null ? "" : String(x));

/** O que falta pagar aos fornecedores, pelas faturas de compra lançadas no TOConline. */
export async function comprasPorPagar(pedir: Pedir): Promise<{ compras: Compra[]; haMais: boolean }> {
  const TAM = 200, filtro = encodeURIComponent('"purchases_documents.pending_total>0"');
  const j = await pedir("GET", `/api/commercial_purchases_documents?filter=${filtro}&page[size]=${TAM}`);
  if (!Array.isArray(j?.data)) throw new ErroToc("O TOConline não devolveu a lista das compras.", 502);
  const lista = j!.data as Record<string, unknown>[];
  const compras = lista.map((x) => {
    const a = (x.attributes ?? x) as Record<string, unknown>;
    return { estado: num(a.status), id: txt(x.id), numero: txt(a.document_no), fornecedor: txt(a.supplier_business_name), nif: txt(a.supplier_tax_registration_number),
      data: txt(a.date).slice(0, 10), vencimento: txt(a.due_date).slice(0, 10), total: num(a.gross_total), emFalta: num(a.pending_total) };
    // o filtro é do lado deles; confere-se aqui na mesma. Estado 0 é rascunho e 4 é anulada
  }).filter((c) => c.emFalta > 0 && c.numero && c.estado !== 0 && c.estado !== 4)
    .sort((a, b) => (a.vencimento || "9").localeCompare(b.vencimento || "9")).map(({ estado: _e, ...c }) => c);
  return { compras, haMais: lista.length >= TAM };
}
