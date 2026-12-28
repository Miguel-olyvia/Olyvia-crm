// 28/12/2026: o que as funções que emitem no TOConline têm em comum (erp-toconline, da Mudelar, e bmg-toconline, da BMG Services).
// Saiu da erp-toconline tal como estava. Sem import do supabase-js (recebe o cliente), para correr no Deno e nos testes.
import { clienteToc, erroDaConfig, ErroToc, mensagemDoErro, type SegredoToc } from "./toconline.ts";

// deno-lint-ignore no-explicit-any
export type Sb = { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: any; error: any }>; from: (t: string) => any };

/** Um pedido que não segue, com a frase para quem o fez. */
export class Recusa extends Error { constructor(msg: string, readonly status = 400) { super(msg); } }

export type Ctx = { seg: SegredoToc; ligacao: Record<string, unknown>; toc: ReturnType<typeof clienteToc> };

/** A ligação da organização, pronta a usar; ou a frase a dizer que ainda não há. */
export async function abrir(sb: Sb, org: string, porLigar: string): Promise<Ctx | { erro: string }> {
  const [{ data: seg, error: eSeg }, { data: lig, error: eLig }] = await Promise.all([
    sb.rpc("fn_erp_toc_ler", { p_org: org }),
    sb.from("erp_ligacoes").select("*").eq("organization_id", org).maybeSingle(),
  ]);
  // uma leitura que falhou não é o mesmo que não haver ligação
  if (eSeg || eLig) throw new Error(`a ligação não se leu (${(eSeg ?? eLig)?.code ?? "?"})`);
  const s = (seg ?? null) as SegredoToc | null;
  if (!s || erroDaConfig(s) || !lig || lig.estado === "desligado") return { erro: porLigar };
  const toc = clienteToc(s, fetch, async (novo) => {
    const { error } = await sb.rpc("fn_erp_toc_gravar", { p_org: org, p_dados: novo });
    // o token novo serve na mesma para este pedido; o próximo volta a pedir outro
    if (error) console.error("toconline: o token novo não ficou guardado", error.code);
  });
  return { seg: s, ligacao: lig as Record<string, unknown>, toc };
}

/** As séries de FT, FR e NC (o prefixo, se está comunicada à AT e se é a de omissão). */
export async function lerSeries(pedir: Ctx["toc"]["pedir"]) {
  const j = await pedir("GET", "/api/commercial_document_series?page[size]=200");
  const L = Array.isArray(j?.data) ? j!.data as Record<string, unknown>[] : [];
  return L.map((x) => {
    const a = (x.attributes ?? {}) as Record<string, unknown>;
    return { id: String(x.id ?? ""), tipo: String(a.document_type ?? ""), prefixo: String(a.prefix ?? ""), at: String(a.at_status ?? ""),
      atcud: String(a.atcud_prefix ?? ""), omissao: a.is_default === true, ativa: a.active !== false && a.hidden !== true };
  }).filter((x) => ["FT", "FR", "NC"].includes(x.tipo));
}

export const hojeLisboa = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(new Date());

/** O id interno da taxa de IVA de Portugal continental (NOR 23%, RED 6%, ISE 0%). */
export async function idDaTaxa(pedir: Ctx["toc"]["pedir"], taxa: 0 | 6 | 23): Promise<string> {
  const cod = taxa === 23 ? "NOR" : taxa === 6 ? "RED" : "ISE";
  const j = await pedir("GET", `/api/taxes?filter[tax_code]=${cod}&filter[tax_country_region]=PT&filter[tax_percentage]=${taxa}`);
  const L = Array.isArray(j?.data) ? j!.data as Record<string, unknown>[] : [];
  const x = L.find((t) => { const a = (t.attributes ?? {}) as Record<string, unknown>; return String(a.tax_country_region) === "PT" && Number(a.tax_percentage) === taxa; }) ?? L[0];
  if (!x?.id) throw new ErroToc(`O TOConline não tem a taxa de IVA ${taxa}% (${cod}).`, 502);
  return String(x.id);
}

/** O id interno do motivo de isenção pelo código legal (M31, M35). */
export async function idDaIsencao(pedir: Ctx["toc"]["pedir"], codigo: string): Promise<string> {
  const j = await pedir("GET", `/api/tax_exemption_reasons?filter[code]=${encodeURIComponent(codigo)}`);
  const L = Array.isArray(j?.data) ? j!.data as Record<string, unknown>[] : [];
  const x = L.find((t) => String(((t.attributes ?? {}) as Record<string, unknown>).code ?? "").toUpperCase() === codigo.toUpperCase());
  if (!x?.id) throw new Recusa(`O TOConline não tem o motivo de isenção ${codigo}.`);
  return String(x.id);
}

/** O PDF de um documento emitido (base64). */
export async function pdf(ctx: Ctx, idDoc: unknown) {
  const id = typeof idDoc === "string" && /^\d{1,20}$/.test(idDoc) ? idDoc : null;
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
