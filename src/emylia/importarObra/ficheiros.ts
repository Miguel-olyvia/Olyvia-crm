// 9/12: os ficheiros de uma obra preparados para a função importar-obra. A proposta em PDF com texto vai como texto (mais leve e os números
// ficam exatos); um PDF digitalizado (o contrato assinado) vai como PDF; uma planta em PowerPoint vai pelo texto dos diapositivos (as plantas
// da Mudelar são formas e texto: as medidas, o pé direito, os m², a base e o móvel escolhidos); imagens vão reduzidas. Também lê as fotografias
// para o pedido «fotos» (pequenas: só para dizer de que divisão são).
import { fotoParaEnvio } from "../real/conversaReal";

export type Papel = "contrato" | "planta" | "foto";
export type ParteEnvio = { nome: string; texto: string } | { nome: string; mime: "application/pdf" | "image/jpeg" | "image/png" | "image/webp"; b64: string };

const MIN_TEXTO_PDF = 300;
const MIN_TEXTO_PAGINA = 400;

export const ehPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
export const ehPptx = (f: File) => /\.pptx$/i.test(f.name) || f.type === "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export const ehImagem = (f: File) => /^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name);

function b64DeBytes(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** O texto de um PDF, página a página (linhas pela posição). Vazio num PDF digitalizado. */
export async function textoDoPdf(f: File): Promise<string> {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const pdf = await getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
  const paginas: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const c = await (await pdf.getPage(i)).getTextContent();
    let y: number | null = null, linha = "";
    const out: string[] = [];
    for (const it of c.items as { str?: string; transform?: number[] }[]) {
      if (typeof it.str !== "string") continue;
      const yy = it.transform?.[5] ?? null;
      if (y !== null && yy !== null && Math.abs(yy - y) > 2) { if (linha.trim()) out.push(linha.trim()); linha = ""; }
      linha += (linha && !linha.endsWith(" ") ? " " : "") + it.str;
      y = yy;
    }
    if (linha.trim()) out.push(linha.trim());
    paginas.push(`--- página ${i} ---\n${out.join("\n")}`);
  }
  return paginas.join("\n");
}

/* ---------- um leitor de zip mínimo (para o .pptx), com o DecompressionStream do browser ---------- */
async function inflar(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export async function lerZip(buf: ArrayBuffer): Promise<Map<string, () => Promise<Uint8Array>>> {
  const v = new DataView(buf), b = new Uint8Array(buf), out = new Map<string, () => Promise<Uint8Array>>();
  let fim = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65_557); i--) if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
  if (fim < 0) throw new Error("O ficheiro não é um .pptx válido.");
  const n = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const dec = new TextDecoder();
  for (let k = 0; k < n && v.getUint32(p, true) === 0x02014b50; k++) {
    const metodo = v.getUint16(p + 10, true), comp = v.getUint32(p + 20, true);
    const ln = v.getUint16(p + 28, true), le = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const nome = dec.decode(b.subarray(p + 46, p + 46 + ln));
    out.set(nome, async () => {
      const ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const dados = b.subarray(ini, ini + comp);
      return metodo === 0 ? dados : inflar(dados);
    });
    p += 46 + ln + le + lc;
  }
  return out;
}
const entidades = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, "&");
/** O texto de cada diapositivo de um .pptx (um parágrafo por linha). */
export async function textoDoPptx(f: File): Promise<string> {
  const z = await lerZip(await f.arrayBuffer());
  const slides = [...z.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort((a, b) => Number(/(\d+)\.xml/.exec(a)![1]) - Number(/(\d+)\.xml/.exec(b)![1]));
  const out: string[] = [];
  for (const k of slides) {
    const xml = new TextDecoder().decode(await z.get(k)!());
    const pars = xml.split(/<\/a:p>/).map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => entidades(m[1])).join("").trim()).filter(Boolean);
    out.push(`--- diapositivo ${/(\d+)\.xml/.exec(k)![1]} ---\n${pars.join("\n")}`);
  }
  return out.join("\n");
}

/** Um ficheiro (contrato, proposta ou planta) como parte do pedido «documentos». */
export async function parteDoFicheiro(f: File, papel: Papel): Promise<ParteEnvio> {
  const nome = `${papel === "planta" ? "Planta" : "Contrato ou proposta"}: ${f.name}`;
  if (ehPptx(f)) return { nome, texto: (await textoDoPptx(f)) || "(diapositivo sem texto)" };
  if (ehPdf(f)) {
    // sem texto legível (digitalizado, protegido ou estragado): vai o PDF inteiro, e o Gemini lê-o como imagem
    const t = await textoDoPdf(f).catch((e) => { console.warn("[importar-obra] texto do PDF", f.name, e); return ""; });
    // por página: um contrato digitalizado tem só o cabeçalho e o rodapé em texto (o CC-2026-0336: ~200 caracteres por página), e as
    // cláusulas ficavam de fora; esse vai inteiro, como PDF
    const pags = Math.max(1, (t.match(/--- página \d+ ---/g) ?? []).length);
    if (t.replace(/--- página \d+ ---/g, "").trim().length >= Math.max(MIN_TEXTO_PDF, pags * MIN_TEXTO_PAGINA)) return { nome, texto: t };
    return { nome, mime: "application/pdf", b64: b64DeBytes(new Uint8Array(await f.arrayBuffer())) };
  }
  if (ehImagem(f)) { const x = await fotoParaEnvio(f, 2000); return { nome, mime: x.mime as "image/jpeg", b64: x.b64 }; }
  if (/\.(txt|md|csv)$/i.test(f.name)) return { nome, texto: await f.text() };
  throw new Error(`«${f.name}» não é um PDF, uma imagem nem um PowerPoint (.pptx).`);
}

/** Uma fotografia pequena para o pedido «fotos». */
export async function fotoPequena(f: File): Promise<{ nome: string; mime: "image/jpeg"; b64: string }> {
  const x = await fotoParaEnvio(f, 768);
  return { nome: f.name, mime: x.mime as "image/jpeg", b64: x.b64 };
}
