// O vídeo, as fotografias e os PDF que a pessoa escolheu, em imagens JPEG para o Claude ver. Tudo se faz no browser: o vídeo não
// sai do telemóvel, só alguns fotogramas dele (os nítidos e diferentes: momentos.ts).
import { escolherParaDesenho } from "../percurso/regrasVias";
import { ALT_MEDIDA, LARG_MEDIDA, cinzento, escolherMomentos, espreitar, medir, relogio, type Momento } from "./momentos";

export type Origem = "planta" | "foto" | "video";
/** `grande`: a mesma imagem com mais pormenor, para ver cada sala de perto (fica só nesta janela). */
export interface ImagemPronta { origem: Origem; dados: string; grande?: string }
export const LADO_GRANDE = 2000, MAX_GRANDE = 460_000;
/** Os fotogramas vão mais pequenos do que as fotografias: são muitos, e na bancada leu-se o mesmo (46 de 49 coisas) com um terço menos de custo. Uma fotografia tira-se de propósito, para se ler uma marca: fica grande. */
export const LADO_FOTOGRAMA = 1120, LADO_FOTOGRAMA_GRANDE = 1568;
/** O que o cliente manda de cada vez pelo portal (a base não aceita mais). */
export const MAX_IMAGENS = 20;
/** O que segue para um desenho. */
export const MAX_DESENHO = 40;
const LADO_MAX = 1400, PAGINAS_PDF = 6, QUALIDADE = 0.8, ESPERA_VIDEO = 20_000, MAX_TOTAL = 8_500_000;
/** Uma planta tem letras pequenas: com poucas imagens, vão maiores. */
const LADO_PLANTA = 2000, POUCAS = 6;
/** O tempo que se gasta a espreitar um vídeo antes de escolher com o que já se viu. */
const TEMPO_ESPREITAR = 30_000, ESPREITAR_MAX = 170;

export const peso = (imagens: readonly ImagemPronta[]): number => imagens.reduce((t, i) => t + i.dados.length, 0);
/** As que cabem ao lado das que já lá estão (`ja`, em letras), tirando por igual ao longo do percurso: nunca as últimas salas todas. */
export function espalhar(imagens: readonly ImagemPronta[], quantas: number, ja = 0, max = MAX_TOTAL): ImagemPronta[] {
  for (let n = Math.min(quantas, imagens.length); n > 0; n--) { const f = escolherParaDesenho(imagens, n); if (ja + peso(f) <= max) return f; }
  return [];
}
/** O espaço para os ficheiros, quando também se filmou: pelo menos um terço do pedido. */
export const espacoParaFicheiros = (filmadas: readonly ImagemPronta[]): number => Math.max(MAX_TOTAL / 3, MAX_TOTAL - peso(filmadas));

/** «A preparar as imagens… 45%». */
export const aPreparar = (feitas: number, total: number): string => `A preparar as imagens… ${Math.min(99, Math.round((100 * feitas) / Math.max(1, total)))}%`;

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

function tela(larg: number, alt: number, max = LADO_MAX): { c: HTMLCanvasElement; g: CanvasRenderingContext2D; escala: number } {
  const escala = Math.min(1, max / Math.max(larg, alt)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(larg * escala)); c.height = Math.max(1, Math.round(alt * escala));
  const g = c.getContext("2d");
  if (!g) throw new Error("Este browser não consegue preparar as imagens.");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  return { c, g, escala };
}
const jpeg = (c: HTMLCanvasElement, q = QUALIDADE) => c.toDataURL("image/jpeg", q).split(",")[1] ?? "";

/** A imagem num tamanho que ainda deixa caber as outras: se for preciso, perde qualidade em vez de ficar de fora. */
export function jpegAte(c: HTMLCanvasElement, q: number, max: number): string {
  let d = jpeg(c, q);
  for (const k of [0.62, 0.48, 0.36]) { if (d.length <= max) break; d = jpeg(c, k); }
  return d;
}
/** Escreve a legenda numa faixa por baixo da imagem (não tapa nada): vai com ela para onde for, também pelo portal do cliente. */
export function comLegenda(c: HTMLCanvasElement, texto: string): HTMLCanvasElement {
  const alto = Math.max(26, Math.round(Math.max(c.width, c.height) * 0.028)), f = document.createElement("canvas"), g = f.getContext("2d");
  if (!g || !texto) return c;
  f.width = c.width; f.height = c.height + alto;
  g.fillStyle = "#fff"; g.fillRect(0, 0, f.width, f.height); g.drawImage(c, 0, 0);
  g.fillStyle = "#111"; g.font = `600 ${Math.round(alto * 0.66)}px sans-serif`; g.textBaseline = "middle";
  g.fillText(texto, 10, c.height + alto / 2, f.width - 20);
  return f;
}

type DuasMedidas = Pick<ImagemPronta, "dados" | "grande">;
async function daFoto(f: File, lado: number, max: number): Promise<DuasMedidas> {
  let b: ImageBitmap;
  try { b = await createImageBitmap(f); } catch { throw new Error(`«${f.name}» não abre neste browser. Em JPG já deve abrir.`); }
  const em = (l: number, limite: number) => { const { c, g } = tela(b.width, b.height, l); g.drawImage(b, 0, 0, c.width, c.height); return jpegAte(c, QUALIDADE, limite); };
  try { return { dados: em(lado, max), ...(Math.max(b.width, b.height) > lado && lado < LADO_GRANDE ? { grande: em(LADO_GRANDE, MAX_GRANDE) } : {}) }; } finally { b.close(); }
}

type PaginaPdf = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> } };
async function doPdf(f: File, lado: number): Promise<{ paginas: string[]; aMais: number }> {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const tarefa = getDocument({ data: new Uint8Array(await f.arrayBuffer()) });
  try {
    const doc = await tarefa.promise, out: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, PAGINAS_PDF); i++) {
      const p = (await doc.getPage(i)) as unknown as PaginaPdf, v = p.getViewport({ scale: 1 });
      const vp = p.getViewport({ scale: lado / Math.max(v.width, v.height) }), { c, g } = tela(vp.width, vp.height, lado);
      await p.render({ canvasContext: g, viewport: vp }).promise;
      out.push(jpegAte(c, 0.88, 1_350_000));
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
/** Quantos momentos valem a pena de um vídeo curto: acima de três em cada dois segundos já não se vê nada de novo (medido na bancada), só se paga mais. */
export const quantasDe = (duracao: number, max: number): number => Math.min(max, Math.max(12, Math.ceil(duracao * 1.5)));
/** Os ficheiros mudaram a meio: não se acaba o que já não serve. */
const seguir = (sinal?: AbortSignal) => { if (sinal?.aborted) throw new DOMException("Os ficheiros mudaram.", "AbortError"); };
async function doVideo(f: File, n: number, max: number, duas: boolean, aoVer?: (parte: number) => void, sinal?: AbortSignal): Promise<DuasMedidas[]> {
  const v = document.createElement("video"), url = URL.createObjectURL(f);
  v.muted = true; v.playsInline = true; v.preload = "auto";
  try {
    await evento(v, "loadeddata", () => { v.src = url; v.load(); });
    // há gravações (webm) que só dizem a duração depois de se ir ao fim
    if (!Number.isFinite(v.duration)) await evento(v, "durationchange", () => { v.currentTime = 1e7; });
    if (!Number.isFinite(v.duration) || v.duration <= 0 || !v.videoWidth) throw new Error("video");
    const ir = (t: number) => evento(v, "seeked", () => { v.currentTime = t; });
    // 1. espreita-se tudo em pequeno e escolhe-se
    const p = document.createElement("canvas"), pg = p.getContext("2d", { willReadFrequently: true }), deitado = v.videoWidth >= v.videoHeight;
    if (!pg) throw new Error("video");
    p.width = deitado ? LARG_MEDIDA : ALT_MEDIDA; p.height = deitado ? ALT_MEDIDA : LARG_MEDIDA;
    const vistos: Momento[] = [], quando = espreitar(v.duration, n, Math.max(n, ESPREITAR_MAX)), inicio = performance.now();
    for (const [i, t] of quando.entries()) {
      seguir(sinal);
      if (i >= n && performance.now() - inicio > TEMPO_ESPREITAR) break;
      try { await ir(t); } catch (e) {
        // um ponto estragado do vídeo não deita fora o que já se viu
        if (vistos.length < 4) throw e;
        console.warn("[edificio 3d] o vídeo parou de responder aos", t); break;
      }
      pg.drawImage(v, 0, 0, p.width, p.height);
      vistos.push({ t, ...medir(cinzento(pg.getImageData(0, 0, p.width, p.height).data, p.width * p.height), p.width, p.height) });
      aoVer?.((0.8 * (i + 1)) / quando.length);
    }
    vistos.sort((a, b) => a.t - b.t);
    // 2. volta-se aos escolhidos, em grande
    const ficam = escolherMomentos(vistos, quantasDe(v.duration, n)), out: DuasMedidas[] = []; let falhas = 0;
    for (const [i, k] of ficam.entries()) {
      const { t } = vistos[k]!;
      seguir(sinal);
      try { await ir(t); } catch (e) { if (++falhas > 2 && !out.length) throw e; console.warn("[edificio 3d] um momento do vídeo não abriu", t); continue; }
      const em = (l: number, q: number, limite: number) => { const { c, g } = tela(v.videoWidth, v.videoHeight, l); g.drawImage(v, 0, 0, c.width, c.height); return jpegAte(comLegenda(c, `Vídeo, aos ${relogio(t)}`), q, limite); };
      out.push(duas && Math.max(v.videoWidth, v.videoHeight) > LADO_FOTOGRAMA ? { dados: em(LADO_FOTOGRAMA, 0.78, max), grande: em(LADO_FOTOGRAMA_GRANDE, 0.8, MAX_GRANDE) } : { dados: em(LADO_MAX, 0.76, max) });
      aoVer?.(0.8 + (0.2 * (i + 1)) / ficam.length);
    }
    if (!out.length) throw new Error("video");
    return out;
  } catch (e) {
    if (sinal?.aborted) throw e;
    console.warn("[edificio 3d] o vídeo não abriu", e);
    throw new Error(`«${f.name}» não abre neste browser. Deve abrir no telemóvel que o gravou; fotografias também servem.`);
  } finally { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
}

/** Prepara tudo, pela ordem: plantas, fotografias e vídeos. `max`: quantas imagens cabem. `duas`: os fotogramas vão em dois tamanhos (para desenhar já); sem isso vai um só, que serve para tudo (o que o cliente manda fica guardado). `deFora`: quantas não couberam. `sinal`: para parar a meio, quando os ficheiros mudaram. */
export async function prepararImagens(ficheiros: readonly File[], aoAndar?: (feitas: number, total: number) => void, max = MAX_IMAGENS, espaco = MAX_TOTAL, duas = false, sinal?: AbortSignal): Promise<{ imagens: ImagemPronta[]; deFora: number }> {
  const de = (o: Origem) => ficheiros.filter((f) => origemDoFicheiro(f) === o), pdfs = de("planta"), fotos = de("foto"), videos = de("video");
  const total = pdfs.length + fotos.length + videos.length;
  if (!total) throw new Error("Falta escolher um vídeo, fotografias ou uma planta.");
  let feitas = 0;
  const andou = () => aoAndar?.(++feitas, total), paginas: string[] = [];
  let aMais = 0;
  const grandes = !videos.length && fotos.length + pdfs.length <= POUCAS ? LADO_PLANTA : LADO_MAX;
  for (const f of pdfs) { seguir(sinal); const d = await doPdf(f, LADO_PLANTA); paginas.push(...d.paginas); aMais += d.aMais; andou(); }
  const r = repartir(paginas.length, fotos.length, videos.length, max), imagens: ImagemPronta[] = paginas.slice(0, r.plantas).map((dados) => ({ origem: "planta", dados }));
  // o que sobra do pedido divide-se por igual pelas fotografias e pelos fotogramas
  const livre = espaco - imagens.reduce((t, i) => t + i.dados.length, 0), cada = Math.min(1_350_000, livre / Math.max(1, r.fotos + r.porVideo * videos.length));
  for (const f of fotos.slice(0, r.fotos)) { seguir(sinal); imagens.push({ origem: "foto", ...(await daFoto(f, grandes, cada)) }); andou(); }
  for (const f of videos) { for (const medidas of await doVideo(f, r.porVideo, cada, duas, (parte) => aoAndar?.(Math.round((feitas + Math.min(parte, 0.99)) * 100) / 100, total), sinal)) imagens.push({ origem: "video", ...medidas }); andou(); }
  const ficam = imagens.slice(0, max);
  if (ficam.reduce((t, i) => t + i.dados.length, 0) > MAX_TOTAL) throw new Error("As imagens ficaram grandes demais. Com menos fotografias já deve dar.");
  return { imagens: ficam, deFora: aMais + paginas.length - r.plantas + fotos.length - r.fotos + Math.max(0, imagens.length - ficam.length) };
}
