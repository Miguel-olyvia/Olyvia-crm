// 10/12/2026 (Rúben: «vamos às fotografias e anexos… colocar na área das obras, numa tab que diz documentos, permitir upload de fotos»).
// As fotografias e os ficheiros da obra (Estúdio da obra › Documentos): o caminho dos anexos que já existe (DocumentosParaCliente):
// o ficheiro vai para «documents-quarantine», a função validate-upload confirma o tipo pelos bytes e passa-o para «documents», e a linha
// em public.documents liga-o ao negócio (entity_type 'negocio', migration 20270137100000), com visible_to_client = false: o cliente não
// os vê. As fotografias são reduzidas antes de sair do telemóvel (lado maior 2400 px, JPEG): chegam depressa e servem de prova.
// Os do Infraspeak entram pelo mesmo sítio, com notes a começar por «Infraspeak».
// Vídeos (Rúben: «Sim, as duas»): até 200 MB, sem reduzir; validate-upload confirma o MP4/QuickTime pelos bytes.
// Miniaturas guardadas: cada fotografia ou vídeo leva ao lado uma miniatura JPEG (<ficheiro>.mini.jpg, 360 px, cortada ao quadrado),
// feita no browser quando entra. A grelha só lê essas miniaturas: as transformações de imagem do Storage contam para a quota
// do plano (100 imagens por mês) e por isso não se usam.
import { supabase } from "@/integrations/supabase/client";
import { getUploadErrorMessage, parseValidateUploadResponse, resolveValidateUploadErrorMessage } from "@/lib/uploadErrors";
import { generateSecureFileName } from "@/utils/secureFileUpload";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = supabase as any;

export const MAX_MB = 20;
export const MAX_MB_VIDEO = 200;
export const LADO_MAX = 2400;
export const ACEITA = "image/*,video/mp4,video/quicktime,.mp4,.mov,.m4v,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx";
export type TipoFicheiro = "foto" | "video" | "ficheiro";
export const DOC_FOTO = "obra_foto", DOC_VIDEO = "obra_video", DOC_FICHEIRO = "obra_ficheiro";

export interface FicheiroObra {
  id: string; nome: string; caminho: string; mime: string; tamanho: number; tipo: TipoFicheiro;
  nota: string | null; quando: string; deInfraspeak: boolean; autor: string | null;
}

/* ------------------------------------------------------------------ peças puras (testadas) */
const EXT_FOTO = /\.(jpe?g|png|gif|webp|heic|heif)$/i;
const EXT_VIDEO = /\.(mp4|mov|m4v)$/i;
/** Uma fotografia, um vídeo (pelo tipo ou, sem tipo, pela extensão) ou outro ficheiro. */
export function tipoDoFicheiro(mime: string | null | undefined, nome: string): TipoFicheiro {
  if (mime && /^image\//i.test(mime)) return "foto";
  if (mime && /^video\//i.test(mime)) return "video";
  if (mime && !/^application\/octet-stream$/i.test(mime) && mime.includes("/")) return "ficheiro";
  return EXT_FOTO.test(nome) ? "foto" : EXT_VIDEO.test(nome) ? "video" : "ficheiro";
}
/** Onde fica a miniatura de um ficheiro: ao lado, com «.mini.jpg» no lugar da extensão. */
export function caminhoMini(caminho: string): string {
  return `${caminho.replace(/\.[^./]+$/, "")}.mini.jpg`;
}
/** «1,2 MB», «340 KB». */
export function tamanhoLegivel(bytes: number): string {
  if (!bytes || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} MB`;
}
/** A etiqueta curta do formato: «PDF», «Word», «Excel», «PowerPoint», «JPEG»… */
export function formatoDe(nome: string, mime?: string | null): string {
  const ext = (nome.split(".").pop() ?? "").toLowerCase();
  if (ext === "pdf" || mime === "application/pdf") return "PDF";
  if (["doc", "docx"].includes(ext)) return "Word";
  if (["xls", "xlsx"].includes(ext)) return "Excel";
  if (["ppt", "pptx"].includes(ext)) return "PowerPoint";
  if (["jpg", "jpeg"].includes(ext)) return "JPEG";
  if (["mp4", "m4v"].includes(ext) || mime === "video/mp4") return "MP4";
  if (ext === "mov" || mime === "video/quicktime") return "Vídeo QuickTime";
  return ext ? ext.toUpperCase() : "Ficheiro";
}
/** As novas primeiro; no mesmo instante, pelo nome. */
export function ordenar(L: FicheiroObra[]): FicheiroObra[] {
  return [...L].sort((a, b) => (a.quando < b.quando ? 1 : a.quando > b.quando ? -1 : a.nome.localeCompare(b.nome, "pt")));
}
/** As medidas reduzidas (lado maior até `max`, sem aumentar). */
export function medidasReduzidas(w: number, h: number, max = LADO_MAX): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
/** Um nome .jpg para a fotografia reduzida (a original pode ser .png, .heic…). */
export const nomeJpeg = (nome: string) => `${nome.replace(/\.[^.]+$/, "") || "fotografia"}.jpg`;

/* ------------------------------------------------------------------ base */
const cacheNeg = new Map<string, string>();
/** O id (uuid) do negócio pelo número. */
export async function negocioIdDe(org: string, numero: number): Promise<string | null> {
  const k = `${org}:${numero}`;
  if (cacheNeg.has(k)) return cacheNeg.get(k)!;
  const r = await sb.from("negocios").select("id").eq("organization_id", org).eq("numero", numero).is("deleted_at", null).maybeSingle();
  if (r.error) throw r.error;
  const id = (r.data?.id as string | undefined) ?? null;
  if (id) cacheNeg.set(k, id);
  return id;
}

let euCache: string | undefined;
/** O anew_users.id de quem está a usar (uploaded_by), como nos outros anexos. Um erro não fica guardado: a próxima vez tenta outra vez. */
export async function quemSouEu(): Promise<string> {
  if (euCache) return euCache;
  const { data: u, error: eAuth } = await supabase.auth.getUser();
  if (eAuth || !u.user) throw new Error("A sessão terminou. Entre outra vez.");
  const r = await sb.from("anew_users").select("id").eq("auth_user_id", u.user.id).maybeSingle();
  if (r.error) throw new Error(`Não foi possível saber quem está a usar: ${r.error.message}`);
  if (!r.data?.id) throw new Error("Esta conta não tem ficha de utilizador na empresa.");
  euCache = r.data.id as string;
  return euCache;
}

interface LinhaDoc { id: string; file_name: string; file_url: string; file_type: string | null; file_size: number | null; document_type: string | null; notes: string | null; created_at: string; uploaded_by: string | null }
const deLinha = (x: LinhaDoc): FicheiroObra => ({
  id: x.id, nome: x.file_name, caminho: x.file_url, mime: x.file_type ?? "", tamanho: Number(x.file_size ?? 0),
  tipo: x.document_type === DOC_FOTO ? "foto" : x.document_type === DOC_VIDEO ? "video" : x.document_type === DOC_FICHEIRO ? "ficheiro" : tipoDoFicheiro(x.file_type, x.file_name),
  nota: x.notes, quando: x.created_at, deInfraspeak: /^Infraspeak/i.test(x.notes ?? ""), autor: x.uploaded_by,
});

/** As fotografias e os ficheiros do negócio (os mais recentes primeiro). */
export async function lerFicheiros(org: string, negId: string): Promise<FicheiroObra[]> {
  const r = await sb.from("documents").select("id, file_name, file_url, file_type, file_size, document_type, notes, created_at, uploaded_by")
    .eq("organization_id", org).eq("entity_type", "negocio").eq("entity_id", negId).order("created_at", { ascending: false }).limit(2000);
  if (r.error) throw r.error;
  return ordenar(((r.data ?? []) as LinhaDoc[]).map(deLinha));
}

/** Endereços assinados (1 h) para ver ou descarregar. Os que falham ficam de fora. */
export async function enderecos(caminhos: string[], descarregar = false): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < caminhos.length; i += 100) {
    const parte = caminhos.slice(i, i + 100);
    const r = await supabase.storage.from("documents").createSignedUrls(parte, 3600, descarregar ? { download: true } : undefined);
    if (r.error) throw r.error;
    for (const x of r.data ?? []) if (x.path && x.signedUrl) out[x.path] = x.signedUrl;
  }
  return out;
}

/** Lado da miniatura guardada (cortada ao quadrado). */
export const LADO_MINI = 360;

/**
 * As miniaturas guardadas (<ficheiro>.mini.jpg) dos ficheiros pedidos, com endereço assinado (1 h), num pedido por cada 100.
 * As que não existem (ficheiros antigos, ou a miniatura falhou) não vêm na resposta: quem chama mostra a fotografia inteira
 * ou o ícone. Sem transformações do Storage (contam para a quota do plano).
 */
export async function miniaturas(caminhos: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < caminhos.length; i += 100) {
    const parte = caminhos.slice(i, i + 100);
    const deMini = new Map(parte.map((c) => [caminhoMini(c), c]));
    // um lote que falha não deita fora os outros: as que ficaram sem endereço voltam a ser pedidas noutra altura
    const r = await supabase.storage.from("documents").createSignedUrls([...deMini.keys()], 3600).catch((e: unknown) => ({ data: null, error: e }));
    if (r.error) { console.warn("ficheirosObra: miniaturas sem endereço (lote)", r.error); continue; }
    for (const x of r.data ?? []) { const c = x.path ? deMini.get(x.path) : undefined; if (c && x.signedUrl && !x.error) out[c] = x.signedUrl; }
  }
  return out;
}

/** Desenha uma imagem (ou um fotograma) cortada ao quadrado em JPEG pequeno. */
function quadradoJpeg(fonte: CanvasImageSource, w: number, h: number, lado = LADO_MINI): Promise<Blob | null> {
  const c = document.createElement("canvas");
  c.width = lado; c.height = lado;
  const g = c.getContext("2d");
  if (!g || !w || !h) return Promise.resolve(null);
  const k = Math.min(w, h);
  g.drawImage(fonte, (w - k) / 2, (h - k) / 2, k, k, 0, 0, lado, lado);
  return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.72));
}

/** Espera por um evento do vídeo, no máximo `ms` (o relógio é desligado no fim). */
function esperarVideo(v: HTMLVideoElement, evento: "loadeddata" | "seeked", ms: number, antes?: () => void): Promise<void> {
  return new Promise<void>((ok, nao) => {
    const t = setTimeout(() => nao(new Error("vídeo demorou")), ms);
    v.addEventListener(evento, () => { clearTimeout(t); ok(); }, { once: true });
    v.addEventListener("error", () => { clearTimeout(t); nao(new Error("vídeo ilegível")); }, { once: true });
    antes?.();
  });
}

/** Um fotograma do vídeo (a 1 s, ou a meio se for mais curto). Sem conseguir ler o vídeo (formato que o browser não toca), null.
 *  No máximo ~16 s, para não atrasar o carregamento: sem fotograma, o vídeo fica com o ícone. */
async function fotogramaDoVideo(f: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(f);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto";
  try {
    await esperarVideo(v, "loadeddata", 8000, () => { v.src = url; });
    const t = Math.min(1, (v.duration || 0) / 2);
    await esperarVideo(v, "seeked", 8000, () => { v.currentTime = t; });
    return await quadradoJpeg(v, v.videoWidth, v.videoHeight);
  } finally { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
}

/** A miniatura de uma fotografia ou de um vídeo (JPEG 360×360). Null quando o browser não a consegue fazer. */
export async function fazerMiniatura(f: Blob, tipo: TipoFicheiro): Promise<Blob | null> {
  try {
    if (tipo === "video") return await fotogramaDoVideo(f);
    if (tipo !== "foto") return null;
    const bmp = await createImageBitmap(f);
    try { return await quadradoJpeg(bmp, bmp.width, bmp.height); } finally { bmp.close?.(); }
  } catch (e) { console.warn("ficheirosObra: miniatura por fazer", e); return null; }
}

/** Guarda a miniatura ao lado do ficheiro (quarentena → validate-upload, como os outros). Devolve true se ficou guardada. */
export async function guardarMiniatura(caminho: string, mini: Blob): Promise<boolean> {
  const alvo = caminhoMini(caminho);
  try {
    const up = await supabase.storage.from("documents-quarantine").upload(alvo, mini, { contentType: "image/jpeg" });
    if (up.error) { console.warn("ficheirosObra: miniatura não carregada", alvo, up.error.message); return false; }
    const v = await supabase.functions.invoke("validate-upload", { body: { quarantineBucket: "documents-quarantine", finalBucket: "documents", path: alvo } });
    const vr = parseValidateUploadResponse(v.data);
    if (v.error || !vr.ok) { console.warn("ficheirosObra: miniatura recusada", alvo, v.error ?? vr); return false; }
    return true;
  } catch (e) { console.warn("ficheirosObra: miniatura não guardada", alvo, e); return false; }
}

/** Reduz uma fotografia a JPEG (lado maior LADO_MAX). Um GIF passa como está. Sem conseguir ler (HEIC num computador), dá erro claro. */
export async function reduzirFoto(f: File): Promise<File> {
  if (/gif$/i.test(f.type)) return f;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(f); } catch {
    throw new Error(`Não consegui ler a fotografia «${f.name}». Guarde-a em JPEG ou PNG e tente outra vez.`);
  }
  const { w, h } = medidasReduzidas(bmp.width, bmp.height);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (!g) { bmp.close?.(); return f; }
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob: Blob | null = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  if (!blob) return f;
  // a reduzida só substitui se ficar mais pequena (um PNG pequeno pode crescer em JPEG)
  return blob.size < f.size || !/jpe?g|png|webp/i.test(f.type) ? new File([blob], nomeJpeg(f.name), { type: "image/jpeg" }) : f;
}

/** Junta um ficheiro à obra: quarentena → validate-upload → documents. Devolve a linha nova. Erro → mensagem em português. */
export async function juntarFicheiro(org: string, negId: string, original: File, nota?: string): Promise<FicheiroObra> {
  const tipo = tipoDoFicheiro(original.type, original.name);
  const foto = tipo === "foto";
  const f = foto ? await reduzirFoto(original) : original;
  const max = tipo === "video" ? MAX_MB_VIDEO : MAX_MB;
  if (f.size > max * 1024 * 1024) throw new Error(`«${original.name}» passa de ${max} MB.`);
  const caminho = `${org}/negocio/${negId}/${generateSecureFileName(f)}`;
  const quem = await quemSouEu();
  // upload e invoke podem rebentar (rede): a mensagem leva sempre o nome do ficheiro
  let up: Awaited<ReturnType<ReturnType<typeof supabase.storage.from>["upload"]>>;
  try { up = await supabase.storage.from("documents-quarantine").upload(caminho, f); }
  catch (e) { throw new Error(`«${original.name}» não foi carregado: ${getUploadErrorMessage(e)}`); }
  if (up.error) throw new Error(`«${original.name}» não foi carregado: ${getUploadErrorMessage(up.error)}`);
  let v: Awaited<ReturnType<typeof supabase.functions.invoke>>;
  try { v = await supabase.functions.invoke("validate-upload", { body: { quarantineBucket: "documents-quarantine", finalBucket: "documents", path: caminho } }); }
  catch (e) { throw new Error(`«${original.name}» não foi verificado: ${getUploadErrorMessage(e)}`); }
  const vr = parseValidateUploadResponse(v.data);
  if (v.error || !vr.ok) throw new Error(`«${original.name}» foi recusado: ${await resolveValidateUploadErrorMessage(vr, v.error)}`);
  const ins = await sb.from("documents").insert({
    organization_id: org, entity_type: "negocio", entity_id: negId, file_name: f.name, file_url: caminho,
    file_type: f.type || f.name.split(".").pop(), file_size: f.size, document_type: foto ? DOC_FOTO : tipo === "video" ? DOC_VIDEO : DOC_FICHEIRO,
    notes: nota ?? null, uploaded_by: quem, visible_to_client: false,
  }).select("id, file_name, file_url, file_type, file_size, document_type, notes, created_at, uploaded_by").single();
  if (ins.error || !ins.data) {
    const rm = await supabase.storage.from("documents").remove([caminho]).catch((e: unknown) => ({ data: null, error: e }));
    const solto = !!rm.error || !rm.data?.length;
    if (solto) console.error("ficheirosObra: ficheiro solto no armazenamento (documents)", caminho, rm.error);
    throw new Error(`«${original.name}» não foi gravado: ${getUploadErrorMessage(ins.error ?? new Error("sem resposta"))}${solto ? " (o ficheiro ficou solto no armazenamento)" : ""}`);
  }
  // a miniatura não impede o ficheiro: sem ela, a grelha mostra a fotografia inteira (ou o ícone do vídeo)
  if (tipo !== "ficheiro") { const mini = await fazerMiniatura(f, tipo); if (mini) await guardarMiniatura(caminho, mini); }
  return deLinha(ins.data as LinhaDoc);
}

/** Apaga a linha e o ficheiro. A linha primeiro: sem ela o ficheiro já não aparece; se o ficheiro falhar, fica só um objeto solto. */
export async function apagarFicheiro(x: FicheiroObra): Promise<void> {
  const r = await sb.from("documents").delete().eq("id", x.id);
  if (r.error) throw new Error(`Não foi possível apagar: ${getUploadErrorMessage(r.error)}`);
  const s = await supabase.storage.from("documents").remove(x.tipo === "ficheiro" ? [x.caminho] : [x.caminho, caminhoMini(x.caminho)]);
  // o ficheiro tem de vir na lista dos apagados (a miniatura pode não existir); senão o Storage não o deixou apagar: fica registado para limpar
  const apagados = new Set((s.data ?? []).map((o) => o.name));
  if (s.error || !apagados.has(x.caminho)) console.error("ficheirosObra: o ficheiro ficou no armazenamento (documents)", x.caminho, s.error);
}
