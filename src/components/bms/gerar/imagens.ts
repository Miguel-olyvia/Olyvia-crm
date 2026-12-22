// O vídeo, as fotografias e os PDF que a pessoa escolheu, em imagens JPEG para o Claude ver (até 20 por vez). Tudo se faz no
// browser: o vídeo não sai do telemóvel, só alguns fotogramas dele.
export type Origem = "planta" | "foto" | "video";
export interface ImagemPronta { origem: Origem; dados: string }
export const MAX_IMAGENS = 20;
const LADO_MAX = 1400, PAGINAS_PDF = 6, QUALIDADE = 0.8, ESPERA_VIDEO = 20_000, MAX_TOTAL = 8_500_000;
/** As primeiras que cabem num só pedido ao gerador. */
export function ateCaber(imagens: readonly ImagemPronta[], max = MAX_TOTAL): ImagemPronta[] {
  let soma = 0;
  return imagens.filter((i) => { if (soma + i.dados.length > max) return false; soma += i.dados.length; return true; });
}

export function origemDoFicheiro(f: { name: string; type: string }): Origem | null {
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) return "planta";
  if (f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) return "foto";
  if (f.type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/i.test(f.name)) return "video";
  return null;
}

/** Quantas imagens cabem a cada um: primeiro as plantas, depois as fotografias; os vídeos ficam com o resto, e nunca com menos de 8. */
export function repartir(plantas: number, fotos: number, videos: number, max = MAX_IMAGENS): { plantas: number; fotos: number; porVideo: number } {
  const paraVideo = videos ? Math.min(max, Math.max(8, max - plantas - fotos)) : 0, resto = max - paraVideo;
  const p = Math.min(plantas, resto), f = Math.min(fotos, resto - p);
  return { plantas: p, fotos: f, porVideo: videos ? Math.max(1, Math.floor((max - p - f) / videos)) : 0 };
}

/** Os instantes de um vídeo a guardar: espalhados por igual, sem o primeiro nem o último (costumam sair tremidos). */
export function instantes(duracao: number, n: number): number[] {
  if (!Number.isFinite(duracao) || duracao <= 0 || n <= 0) return [];
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) / n) * duracao * 100) / 100);
}

function tela(larg: number, alt: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D; escala: number } {
  const escala = Math.min(1, LADO_MAX / Math.max(larg, alt)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(larg * escala)); c.height = Math.max(1, Math.round(alt * escala));
  const g = c.getContext("2d");
  if (!g) throw new Error("Este browser não consegue preparar as imagens.");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  return { c, g, escala };
}
const jpeg = (c: HTMLCanvasElement, q = QUALIDADE) => c.toDataURL("image/jpeg", q).split(",")[1] ?? "";

async function daFoto(f: File): Promise<string> {
  let b: ImageBitmap;
  try { b = await createImageBitmap(f); } catch { throw new Error(`«${f.name}» não abre neste browser. Em JPG já deve abrir.`); }
  try { const { c, g } = tela(b.width, b.height); g.drawImage(b, 0, 0, c.width, c.height); return jpeg(c); } finally { b.close(); }
}

type PaginaPdf = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> } };
async function doPdf(f: File): Promise<{ paginas: string[]; aMais: number }> {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const tarefa = getDocument({ data: new Uint8Array(await f.arrayBuffer()) });
  try {
    const doc = await tarefa.promise, out: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, PAGINAS_PDF); i++) {
      const p = (await doc.getPage(i)) as unknown as PaginaPdf, v = p.getViewport({ scale: 1 });
      const vp = p.getViewport({ scale: LADO_MAX / Math.max(v.width, v.height) }), { c, g } = tela(vp.width, vp.height);
      await p.render({ canvasContext: g, viewport: vp }).promise;
      out.push(jpeg(c, 0.88));
    }
    return { paginas: out, aMais: doc.numPages - out.length };
  } catch (e) {
    console.warn("[edificio 3d] o PDF não abriu", e);
    throw new Error(`«${f.name}» não se conseguiu abrir. O PDF pode ter palavra-passe.`);
  } finally { void tarefa.destroy(); }
}

const evento = (v: HTMLVideoElement, nome: string, fazer: () => void) => new Promise<void>((ok, mau) => {
  const fim = () => { clearTimeout(t); v.removeEventListener(nome, bom); v.removeEventListener("error", erro); };
  const bom = () => { fim(); ok(); }, erro = () => { fim(); mau(new Error("video")); }, t = setTimeout(erro, ESPERA_VIDEO);
  v.addEventListener(nome, bom); v.addEventListener("error", erro);
  fazer();
});
async function doVideo(f: File, n: number): Promise<string[]> {
  const v = document.createElement("video"), url = URL.createObjectURL(f);
  v.muted = true; v.playsInline = true; v.preload = "auto";
  try {
    await evento(v, "loadeddata", () => { v.src = url; v.load(); });
    // há gravações (webm) que só dizem a duração depois de se ir ao fim
    if (!Number.isFinite(v.duration)) await evento(v, "durationchange", () => { v.currentTime = 1e7; });
    const quando = instantes(v.duration, n), out: string[] = [];
    if (!quando.length || !v.videoWidth) throw new Error("video");
    for (const t of quando) {
      await evento(v, "seeked", () => { v.currentTime = t; });
      const { c, g } = tela(v.videoWidth, v.videoHeight);
      g.drawImage(v, 0, 0, c.width, c.height);
      out.push(jpeg(c, 0.76));
    }
    return out;
  } catch (e) {
    console.warn("[edificio 3d] o vídeo não abriu", e);
    throw new Error(`«${f.name}» não abre neste browser. Deve abrir no telemóvel que o gravou; fotografias também servem.`);
  } finally { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
}

/** Prepara tudo, pela ordem: plantas, fotografias e vídeos. `deFora`: quantas imagens não couberam. */
export async function prepararImagens(ficheiros: readonly File[], aoAndar?: (feitas: number, total: number) => void): Promise<{ imagens: ImagemPronta[]; deFora: number }> {
  const de = (o: Origem) => ficheiros.filter((f) => origemDoFicheiro(f) === o), pdfs = de("planta"), fotos = de("foto"), videos = de("video");
  const total = pdfs.length + fotos.length + videos.length;
  if (!total) throw new Error("Falta escolher um vídeo, fotografias ou uma planta.");
  let feitas = 0;
  const andou = () => aoAndar?.(++feitas, total), paginas: string[] = [];
  let aMais = 0;
  for (const f of pdfs) { const d = await doPdf(f); paginas.push(...d.paginas); aMais += d.aMais; andou(); }
  const r = repartir(paginas.length, fotos.length, videos.length), imagens: ImagemPronta[] = paginas.slice(0, r.plantas).map((dados) => ({ origem: "planta", dados }));
  for (const f of fotos.slice(0, r.fotos)) { imagens.push({ origem: "foto", dados: await daFoto(f) }); andou(); }
  for (const f of videos) { for (const dados of await doVideo(f, r.porVideo)) imagens.push({ origem: "video", dados }); andou(); }
  const ficam = imagens.slice(0, MAX_IMAGENS);
  if (ficam.reduce((t, i) => t + i.dados.length, 0) > MAX_TOTAL) throw new Error("As imagens ficaram grandes demais. Com menos fotografias já deve dar.");
  return { imagens: ficam, deFora: aMais + paginas.length - r.plantas + fotos.length - r.fotos + Math.max(0, imagens.length - ficam.length) };
}
