// O que já ficou guardado pinta-se de verde e o verde segue as coisas (regrasLido.ts, 23/12); o que falta fica a branco.
// A câmara do levantamento (22/12/2026, Rúben: «tirar fotos e gravar vídeos, mas com um scanner a verde que vai analisando tudo o que se
// está a tirar enquanto se grava»). Filma-se a andar; o scanner pinta os contornos, diz quando vai depressa ou está escuro, mostra que
// parte da sala já se viu e guarda sozinho os momentos bons, com a divisão e o lado para onde se olhava. É isso que deixa o Claude
// pôr as salas no sítio certo. O vídeo não se grava em lado nenhum nem sai do telemóvel: só ficam os momentos escolhidos, sem som.
import { useCallback, useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Camera, Check, DoorOpen, Minus, Plus, ScanLine, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ALT_MEDIDA, LARG_MEDIDA, cinzento, medir, relogio, type Medida } from "./momentos";
import { LADO_FOTOGRAMA, LADO_FOTOGRAMA_GRANDE, MAX_GRANDE, comLegenda, jpegAte, type ImagemPronta } from "./imagens";
import { FATIAS, NOMES_DIVISAO, conselho, contornos, eNovo, encher, fatiasVistas, ladoQueFalta, legenda, nomeDaDivisao, rumoDaCamara, salaVista, viragem, volta, type Conselho, type Contornos, type Divisao } from "./regrasCamara";
import { PARADO, escolherSemPerder, deOutraDivisao, juntarLido, juntarPassos, miniatura, novaVista, parteLida, passar, pontosDe, tamanhoDaGrelha, tirarLido, tonsGuardados, verAgora, type Lido, type Passagem, type Pontos, type Vista } from "./regrasLido";

/** Há câmara ao vivo neste browser? Sem ela fica a escolha de ficheiros, como antes. */
// eslint-disable-next-line react-refresh/only-export-components
export const temCamara = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

export interface Gravacao { id: string; imagens: ImagemPronta[]; segundos: number; divisoes: number; /** O número da última divisão. */ ultima: number }
/** «1:25 · 24 momentos · 5 divisões». */
// eslint-disable-next-line react-refresh/only-export-components
export const resumoDaGravacao = (g: Gravacao): string => [...(g.segundos ? [relogio(g.segundos)] : []), g.imagens.length === 1 ? "1 imagem" : `${g.imagens.length} imagens`, g.divisoes === 1 ? "1 divisão" : `${g.divisoes} divisões`].join(" · ");

const VERDE = "#4BFFA5", LADO = 1920, LADO_ENVIO = 1400, CADA_MEDIDA = 170, JANELA_BOA = 520, NO_MONTE = 150, FICAM_NO_MONTE = 100, MAX_JPEG = 210_000;
/** Segundos a reconhecer outra sala até o dizer, e quanto se espera depois de mudar de divisão: mais pela que se acabou de deixar, que ainda se vê pela porta. */
const MESMA = 1.2, SAIU = 6, ENTROU = 2;
const NENHUMA: ReadonlySet<number> = new Set();
interface Guardado extends Medida { t: number; rumo: number | null; divisao: Divisao; blob: Blob; lido: Lido | null }
type ComLicenca = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

const DIZ: Record<Conselho, string> = { boa: "A ler", devagar: "Mais devagar", escuro: "Está escuro", perto: "Um passo atrás" };

function ErroDaCamara(e: unknown): string {
  const n = (e as { name?: string } | null)?.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "A câmara está bloqueada neste browser. Nas definições do site, em Câmara, é escolher Permitir e tentar outra vez.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "Não se encontrou nenhuma câmara neste aparelho.";
  if (n === "NotReadableError") return "A câmara está a ser usada por outra aplicação. É fechá-la e tentar outra vez.";
  return "A câmara não abriu. Também serve um vídeo já gravado.";
}

// eslint-disable-next-line react-refresh/only-export-components
export const proximaDivisao = (gs: readonly Gravacao[]): number => Math.max(0, ...gs.map((g) => g.ultima)) + 1;
/** `max`: quantas imagens pode devolver. `primeira`: o número da primeira divisão, para outra gravação não repetir os da anterior. `pronta` recebe-as já com a legenda. */
export function CamaraLevantamento({ max, primeira = 1, pronta, fechar }: { max: number; primeira?: number; pronta: (g: Gravacao) => void; fechar: () => void }) {
  const video = useRef<HTMLVideoElement>(null), pintura = useRef<HTMLCanvasElement>(null);
  const [fase, setFase] = useState<"convite" | "a_abrir" | "aberta" | "a_preparar">("convite"), [erro, setErro] = useState<string | null>(null), [aSair, setASair] = useState(false);
  const [aFilmar, setAFilmar] = useState(false), [segundos, setSegundos] = useState(0), [n, setN] = useState(0), [flash, setFlash] = useState(0), [dica, setDica] = useState<Conselho | null>(null), [lido, setLido] = useState(false);
  const [divisoes, setDivisoes] = useState<Divisao[]>([{ n: primeira, nome: "", piso: 0 }]), [atual, setAtual] = useState(primeira), [aEscolher, setAEscolher] = useState(false), [vistas, setVistas] = useState<ReadonlySet<number>>(new Set()), [rumo, setRumo] = useState<number | null>(null);
  // o que o ciclo de desenho usa sem redesenhar o ecrã todo
  const vivo = useRef(true), fluxo = useRef<MediaStream | null>(null), inicio = useRef({ relogio: 0, hora: "" }), filmado = useRef({ total: 0, desde: 0 });
  const monte = useRef<Guardado[]>([]), fotos = useRef<Guardado[]>([]), guardado = useRef(-1e4), parar = useRef<() => void>(() => undefined), ultimo = useRef<Guardado | (Medida & { t: number; rumo: number | null }) | null>(null), porGuardar = useRef<Promise<void>[]>([]);
  const candidato = useRef<{ m: Medida & { t: number; rumo: number | null }; divisao: Divisao; desde: number; p: Pontos; tons: Float32Array; vista: Vista; /** Via-se bem: só assim conta como lido. */ nitido: boolean; /** Como a imagem andou desde ele. */ passos: Passagem | null } | null>(null), grande = useRef<HTMLCanvasElement | null>(null);
  const bruto = useRef<number | null>(null), zero = useRef<number | null>(null), filmar = useRef(false), divisao = useRef<Divisao>(divisoes[0]!), porSala = useRef(new Map<number, Set<number>>());
  // voltou-se a uma sala onde já se tinha estado, sem o dizer: sugere-se, nunca se troca sozinho (pela porta também se vê a sala do lado)
  const [mesma, setMesma] = useState<number | null>(null), volta0 = useRef<{ d: number | null; desde: number; visto: number }>({ d: null, desde: 0, visto: 0 }), naoE = useRef(new Set<number>()), entrou = useRef(0), vinhaDe = useRef<number | null>(null);
  // o que já se leu, ao alto e ao baixo: as imagens não se comparam umas com as outras
  const lidos = useRef<{ alto?: Vista; baixo?: Vista }>({});
  const vistaDe = (l: number, a: number): Vista => (l >= a ? (lidos.current.baixo ??= novaVista(l, a)) : (lidos.current.alto ??= novaVista(l, a)));
  /** O círculo da sala só fica verde com o que ficou mesmo guardado. */
  const contarVolta = useCallback((d: number, r: number | null, alto: boolean) => {
    if (r == null) return;
    const s = porSala.current.get(d) ?? new Set<number>(), antes = s.size;
    fatiasVistas(r, alto ? 38 : 50).forEach((f) => s.add(f)); porSala.current.set(d, s);
    if (s.size === antes) return;
    if (d === divisao.current.n) setVistas(new Set(s));
    if (salaVista(s) && antes < FATIAS - 2) navigator.vibrate?.(60);
  }, []);
  divisao.current = divisoes.find((d) => d.n === atual) ?? divisoes[0]!; filmar.current = aFilmar;

  const agora = () => (performance.now() - inicio.current.relogio) / 1000;
  const rumoJa = () => (bruto.current == null ? null : volta(bruto.current - (zero.current ??= bruto.current)));
  const tirarImagem = useCallback((c: HTMLCanvasElement): boolean => {
    const v = video.current;
    if (!v?.videoWidth) return false;
    const k = Math.min(1, LADO / Math.max(v.videoWidth, v.videoHeight)), l = Math.round(v.videoWidth * k), a = Math.round(v.videoHeight * k);
    if (c.width !== l || c.height !== a) { c.width = l; c.height = a; }
    c.getContext("2d")!.drawImage(v, 0, 0, l, a);
    return true;
  }, []);
  /** Passa o candidato (a imagem está em `grande`) para o monte. */
  const guardar = useCallback(() => {
    const c = candidato.current, g = grande.current;
    candidato.current = null;
    if (!c || !g) return;
    ultimo.current = c.m; guardado.current = performance.now();
    const k = c.nitido ? juntarLido(c.vista, { t: c.m.t, rumo: c.m.rumo, p: c.p, tons: c.tons, onde: c.divisao.n }, c.passos) : null;
    if (k) contarVolta(c.divisao.n, c.m.rumo, c.vista.a > c.vista.l);
    // copia-se: a tela volta a ser usada enquanto o JPEG se faz
    const copia = document.createElement("canvas"); copia.width = g.width; copia.height = g.height; copia.getContext("2d")!.drawImage(g, 0, 0);
    porGuardar.current.push(new Promise<void>((ok) => copia.toBlob((blob) => {
      if (blob) monte.current.push({ ...c.m, divisao: c.divisao, blob, lido: k }); else { console.warn("[câmara] um momento não se conseguiu guardar"); if (k) tirarLido(c.vista, k); }
      if (monte.current.length > NO_MONTE) { const ms = [...monte.current].sort((a, b) => a.t - b.t); monte.current = escolherSemPerder(ms, FICAM_NO_MONTE, 0.02).map((i) => ms[i]!); }
      ok();
    }, "image/jpeg", 0.85)));
    setN((x) => x + 1);
  }, [contarVolta]);

  useEffect(() => { vivo.current = true; return () => { vivo.current = false; fluxo.current?.getTracks().forEach((t) => t.stop()); }; }, []);

  async function abrir() {
    setErro(null); setFase("a_abrir");
    // no iPhone a bússola pede licença, e só a pode pedir dentro de um toque: antes de qualquer espera
    const D = typeof DeviceOrientationEvent === "undefined" ? null : (DeviceOrientationEvent as ComLicenca), licenca = D?.requestPermission?.().catch((e: unknown) => { console.warn("[câmara] sem direção", e); return "denied" as const; });
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      await licenca;
      if (!vivo.current) { s.getTracks().forEach((t) => t.stop()); return; }
      fluxo.current = s;
      s.getVideoTracks()[0]?.addEventListener("ended", () => { if (vivo.current) { if (filmar.current) parar.current(); setErro("A câmara parou. O que já se filmou está guardado: é só concluir."); } });
      const d = new Date();
      inicio.current = { relogio: performance.now(), hora: `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}` };
      setFase("aberta");
    } catch (e) { console.warn("[câmara] não abriu", e); if (vivo.current) { setErro(ErroDaCamara(e)); setFase("convite"); } }
  }

  // liga a imagem e mantém o ecrã aceso enquanto se filma
  useEffect(() => {
    if (fase !== "aberta") return;
    const v = video.current;
    if (v && fluxo.current) { v.srcObject = fluxo.current; v.play().catch((e: unknown) => console.warn("[câmara] a imagem não arrancou", e)); }
    let aceso: { release: () => Promise<void> } | null = null, fora = false;
    // o browser larga o ecrã aceso quando se sai da página (uma chamada, outra aplicação): pede-se outra vez ao voltar
    const acender = () => { if (document.visibilityState !== "visible") return; void (navigator as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen").then((l) => { if (fora) void l.release(); else aceso = l; }).catch((e: unknown) => console.warn("[câmara] o ecrã pode apagar-se", e)); };
    acender(); document.addEventListener("visibilitychange", acender);
    const virar = (e: DeviceOrientationEvent) => { bruto.current = rumoDaCamara(e.alpha, e.beta, e.gamma); };
    window.addEventListener("deviceorientation", virar);
    return () => { fora = true; document.removeEventListener("visibilitychange", acender); void aceso?.release().catch(() => undefined); window.removeEventListener("deviceorientation", virar); };
  }, [fase]);

  // o ciclo: mede cinco a seis vezes por segundo, pinta sempre
  useEffect(() => {
    if (fase !== "aberta") return;
    const pequeno = document.createElement("canvas"), pg = pequeno.getContext("2d", { willReadFrequently: true })!, quieto = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    grande.current ??= document.createElement("canvas");
    const manto = document.createElement("canvas"), mg = manto.getContext("2d")!;
    let espera = CADA_MEDIDA, vista: Vista | null = null, jaLido = false;
    let id = 0, medido = 0, traco: Contornos | null = null, melhor = 0, rumoAntes: { v: number; t: number } | null = null, velocidade = 0, dicaDesde = { d: null as Conselho | null, t: 0 };
    const ciclo = (ms: number) => {
      id = requestAnimationFrame(ciclo);
      const v = video.current, tela = pintura.current;
      if (!v?.videoWidth || !tela) return;
      if (ms - medido >= espera) {
        medido = ms; const comeco = performance.now();
        const deitado = v.videoWidth >= v.videoHeight, l = deitado ? LARG_MEDIDA : ALT_MEDIDA, a = deitado ? ALT_MEDIDA : LARG_MEDIDA;
        if (pequeno.width !== l || pequeno.height !== a) { pequeno.width = l; pequeno.height = a; }
        pg.drawImage(v, 0, 0, l, a);
        const cinza = cinzento(pg.getImageData(0, 0, l, a).data, l * a), m = medir(cinza, l, a), t = agora(), r = rumoJa();
        traco = contornos(cinza, l, a);
        const p = pontosDe(cinza, l, a), mini = miniatura(cinza, l, a);
        vista = vistaDe(l, a); verAgora(vista, p, mini, r);
        if (candidato.current) candidato.current.passos = candidato.current.vista === vista ? juntarPassos(candidato.current.passos, vista.passo) : null;
        cobrir(manto, mg, vista);
        const parte = parteLida(vista.verde); jaLido = parte > (jaLido ? 0.6 : 0.78); setLido(jaLido);
        const vv = volta0.current, outraVez = filmar.current && parte > 0.4 ? deOutraDivisao(vista, divisao.current.n, vv.d == null ? undefined : vv.desde) : null;
        if (outraVez != null && !naoE.current.has(outraVez)) { if (vv.d !== outraVez) volta0.current = { d: outraVez, desde: t, visto: t }; else { vv.visto = t; if (t - vv.desde > MESMA && t - entrou.current > (outraVez === vinhaDe.current ? SAIU : ENTROU)) setMesma(outraVez); } }
        else if (vv.d != null && t - vv.visto > (t - vv.desde > MESMA ? 4 : 1.2)) { volta0.current = { d: null, desde: 0, visto: 0 }; setMesma(null); }
        if (r != null) { if (rumoAntes) velocidade = velocidade * 0.6 + 0.4 * (Math.abs(viragem(rumoAntes.v, r)) / Math.max(0.05, t - rumoAntes.t)); rumoAntes = { v: r, t }; }
        const c = conselho(m, melhor, r == null ? null : velocidade);
        melhor = Math.max(m.nitidez, melhor * 0.985);
        // um conselho só muda se durar: senão pisca
        if (c !== dicaDesde.d) dicaDesde = { d: c, t: ms }; else if (ms - dicaDesde.t > 350) setDica(c);
        setRumo(r);
        if (filmar.current) {
          setSegundos(filmado.current.total + (performance.now() - filmado.current.desde) / 1000);
          // o que já se tinha lido da porta também conta para a volta desta divisão
          if (jaLido && c === "boa") contarVolta(divisao.current.n, r, a > l);
          const eu = { ...m, t, rumo: r };
          // de cada meio segundo fica a imagem mais nítida
          const k = candidato.current;
          if (eNovo(eu, ultimo.current) && (!k || m.nitidez > k.m.nitidez) && tirarImagem(grande.current!)) candidato.current = { m: eu, divisao: divisao.current, desde: k?.desde ?? ms, p, tons: tonsGuardados(mini, vista), vista, nitido: c === "boa", passos: PARADO };
          if (candidato.current && ms - candidato.current.desde >= JANELA_BOA) guardar();
        }
        // num telemóvel mais lento mede-se menos vezes, para a imagem não prender
        espera = Math.max(CADA_MEDIDA, (performance.now() - comeco) * 3.5);
      }
      pintar(tela, v, traco, vista && { vista, manto, desde: Math.min(1.3, (ms - medido) / espera) }, ms, quieto, filmar.current, 1 - (performance.now() - guardado.current) / 420);
    };
    id = requestAnimationFrame(ciclo);
    return () => cancelAnimationFrame(id);
  }, [fase, guardar, tirarImagem, contarVolta]);

  function trocarFilme() {
    if (filmar.current) { filmar.current = false; filmado.current.total += (performance.now() - filmado.current.desde) / 1000; guardar(); setAFilmar(false); }
    else { filmado.current.desde = performance.now(); setErro(null); setAFilmar(true); }
  }
  parar.current = trocarFilme;
  function fotografar() {
    const c = document.createElement("canvas"), v = video.current;
    if (!v || !tirarImagem(c)) return;
    if (fotos.current.length >= max) { setErro(`Já há ${max} fotografias. Para mais, é concluir e abrir outra vez a câmara.`); return; }
    const t = agora(), r = rumoJa(), d = divisao.current, p = document.createElement("canvas"), g = p.getContext("2d")!, deitada = c.width >= c.height;
    p.width = deitada ? LARG_MEDIDA : ALT_MEDIDA; p.height = deitada ? ALT_MEDIDA : LARG_MEDIDA; g.drawImage(c, 0, 0, p.width, p.height);
    const cinza = cinzento(g.getImageData(0, 0, p.width, p.height).data, p.width * p.height), m = medir(cinza, p.width, p.height), vista = vistaDe(p.width, p.height);
    const k = juntarLido(vista, { t, rumo: r, p: pontosDe(cinza, p.width, p.height), tons: tonsGuardados(miniatura(cinza, p.width, p.height), vista), onde: d.n }, PARADO);
    contarVolta(d.n, r, !deitada);
    porGuardar.current.push(new Promise<void>((ok) => c.toBlob((blob) => { if (blob) fotos.current.push({ ...m, t, rumo: r, divisao: d, blob, lido: k }); else { tirarLido(vista, k); setErro("Essa fotografia não ficou. É tirá-la outra vez."); } ok(); }, "image/jpeg", 0.9)));
    setN((x) => x + 1); setFlash((x) => x + 1); navigator.vibrate?.(20);
  }
  async function concluir() {
    if (aFilmar) trocarFilme();
    setFase("a_preparar"); setErro(null);
    try {
      await Promise.all(porGuardar.current);
      const ms = [...monte.current].sort((a, b) => a.t - b.t), ficam = [...fotos.current.map((f) => ({ ...f, foto: true })), ...escolherSemPerder(ms, max - fotos.current.length).map((i) => ({ ...ms[i]!, foto: false }))].sort((a, b) => a.t - b.t);
      if (!ficam.length) { setErro("Ainda não há nada que se veja bem. Falta filmar a andar pela sala, ou tirar uma fotografia."); setFase("aberta"); return; }
      const imagens: ImagemPronta[] = [];
      for (const f of ficam) {
        const b = await createImageBitmap(f.blob), c = document.createElement("canvas");
        c.width = b.width; c.height = b.height; c.getContext("2d")!.drawImage(b, 0, 0); b.close();
        // o nome da divisão pode ter sido dito depois
        const d = divisoes.find((x) => x.n === f.divisao.n) ?? f.divisao;
        // duas medidas: uma para a planta, com as imagens todas, e outra maior para ver cada sala de perto
        const dito = legenda({ t: f.t, divisao: d, rumo: f.rumo, foto: f.foto }, inicio.current.hora), em = (lado: number) => {
          const k = lado / Math.max(c.width, c.height), p = document.createElement("canvas");
          if (k >= 1) return c;
          p.width = Math.round(c.width * k); p.height = Math.round(c.height * k);
          const g = p.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, p.width, p.height);
          return p;
        }, p = em(f.foto ? LADO_ENVIO : LADO_FOTOGRAMA);
        imagens.push({ origem: f.foto ? "foto" : "video", dados: jpegAte(comLegenda(p, dito), 0.8, MAX_JPEG), ...(p !== c ? { grande: jpegAte(comLegenda(f.foto ? c : em(LADO_FOTOGRAMA_GRANDE), dito), 0.82, MAX_GRANDE) } : {}) });
      }
      if (vivo.current) pronta({ id: `${Date.now()}`, imagens, segundos: Math.round(filmado.current.total), ultima: divisoes[divisoes.length - 1]!.n, divisoes: new Set(ficam.map((f) => f.divisao.n)).size });
    } catch (e) { console.warn("[câmara] não se conseguiu preparar", e); if (vivo.current) { setErro("Não se conseguiu preparar as imagens. É concluir outra vez."); setFase("aberta"); } }
  }
  /** Outra divisão: a sugestão de antes já não serve. */
  const aoEntrar = () => { entrou.current = agora(); vinhaDe.current = atual; naoE.current.clear(); volta0.current = { d: null, desde: 0, visto: 0 }; setMesma(null); };
  const mudarDivisao = (d: Divisao) => { guardar(); aoEntrar(); divisao.current = d; setAtual(d.n); setVistas(new Set(porSala.current.get(d.n) ?? [])); setAEscolher(false); };
  function outra(nome: string, piso: number) {
    const vazia = divisoes.length === 1 && !divisoes[0]!.nome && !n;
    const nova: Divisao = { n: vazia ? primeira : Math.max(...divisoes.map((d) => d.n)) + 1, nome, piso };
    setDivisoes((l) => (vazia ? [nova] : [...l, nova]));
    guardar(); aoEntrar(); divisao.current = nova; setAtual(nova.n); setVistas(new Set()); setAEscolher(false);
  }
  /** Era mesmo a sala de antes: o que se filmou desde que se reconheceu passa para ela, e uma divisão que fique sem nada desaparece. */
  async function eAMesma(d: Divisao) {
    guardar();
    const daqui = atual, desde = volta0.current.desde - 1;
    mudarDivisao(d);
    await Promise.all(porGuardar.current);
    for (const l of [monte.current, fotos.current]) for (const g of l) if (g.divisao.n === daqui && g.t >= desde) { g.divisao = d; if (g.lido) g.lido.onde = d.n; }
    if (vivo.current && divisao.current.n !== daqui && ![...monte.current, ...fotos.current].some((g) => g.divisao.n === daqui)) setDivisoes((l) => l.filter((x) => x.n !== daqui));
  }
  const sair = () => { if (n && !aSair) setASair(true); else fechar(); };
  const completa = salaVista(vistas), falta = rumo == null ? null : ladoQueFalta(vistas, rumo), aqui = divisoes.find((d) => d.n === atual)!, antes = mesma == null || mesma === atual ? undefined : divisoes.find((d) => d.n === mesma);

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => { if (!o) sair(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content aria-describedby={undefined} onInteractOutside={(e) => e.preventDefault()} className="fixed inset-0 z-[1000] flex h-[100dvh] flex-col overflow-hidden bg-[#0B0F1E] text-white outline-none motion-safe:animate-in motion-safe:fade-in-0">
          <DialogPrimitive.Title className="sr-only">Câmara do levantamento</DialogPrimitive.Title>
          {fase === "convite" || fase === "a_abrir" ? <Convite erro={erro} aAbrir={fase === "a_abrir"} abrir={() => void abrir()} fechar={fechar} /> : <>
            <video ref={video} playsInline muted autoPlay aria-label="O que a câmara vê" className="absolute inset-0 h-full w-full object-cover" />
            <canvas ref={pintura} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
            {flash ? <span key={flash} aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white animate-out fade-out-0 duration-300 fill-mode-forwards" /> : null}

            <div className="relative flex items-start justify-between gap-3 bg-gradient-to-b from-black/60 to-transparent p-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
              <div className="min-w-0 space-y-2">
                <p className="flex w-fit items-center gap-2 rounded-full bg-black/55 px-4 py-2 text-sm font-bold tabular-nums"><span aria-hidden="true" className={cn("h-2.5 w-2.5 rounded-full", aFilmar ? "bg-[#FF5A5F] motion-safe:animate-pulse" : "bg-white/50")} />{relogio(segundos)}<span className="font-semibold text-white/80">{n === 1 ? "1 momento" : `${n} momentos`}</span></p>
                {dica && aFilmar ? <p role="status" className={cn("flex w-fit items-center gap-2 rounded-full px-4 py-2 text-sm font-bold", dica !== "boa" ? "bg-[#FFE27A] text-[#4A3200]" : lido ? "bg-[#4BFFA5] text-[#06351F]" : "bg-white text-[#22265A]")}>{dica === "boa" && lido ? <Check aria-hidden="true" className="h-4 w-4" /> : <ScanLine aria-hidden="true" className="h-4 w-4" />}{dica === "boa" && lido ? "Isto já está lido" : DIZ[dica]}</p> : null}
                {aFilmar || n ? <p className="flex w-fit items-center gap-3 rounded-full bg-black/55 px-4 py-2 text-xs font-semibold"><span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-3 rounded-full bg-[#4BFFA5]" />Já lido</span><span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-3 rounded-full border-2 border-white" />Falta ler</span></p> : null}
              </div>
              <button type="button" onClick={sair} aria-label="Fechar a câmara" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-black/55"><X aria-hidden="true" className="h-5 w-5" /></button>
            </div>

            <div className="flex-1" />
            <div className="relative space-y-4 bg-gradient-to-t from-black/80 via-black/55 to-transparent px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-10">
              {erro ? <p role="alert" className="mx-auto max-w-md rounded-3xl bg-white px-5 py-3 text-sm font-semibold text-[#8A1C22]">{erro}</p> : null}
              {aSair ? <div role="alertdialog" aria-label="Sair sem guardar" className="mx-auto flex max-w-md flex-wrap items-center justify-between gap-3 rounded-[1.75rem] bg-white p-4 text-[#22265A]"><p className="text-sm font-bold">Sair deita fora o que se filmou.</p><span className="flex gap-2"><button type="button" onClick={fechar} className="h-11 rounded-full px-4 text-sm font-semibold hover:bg-black/5">Sair</button><button type="button" onClick={() => setASair(false)} className="h-11 rounded-full bg-[#22265A] px-5 text-sm font-bold text-white">Ficar</button></span></div> : null}

              {antes && !aEscolher && !aSair ? <div role="status" className="mx-auto flex max-w-xl flex-wrap items-center gap-x-3 gap-y-2 rounded-[1.75rem] bg-[#4BFFA5] py-2 pl-5 pr-2 text-[#06351F]"><p className="min-w-0 flex-1 basis-40 text-sm font-bold">Já se passou por aqui: {nomeDaDivisao(antes)}.</p><span className="ml-auto flex gap-1"><button type="button" onClick={() => { naoE.current.add(antes.n); setMesma(null); }} className="h-11 rounded-full px-4 text-sm font-semibold hover:bg-black/5">Não é</button><button type="button" onClick={() => void eAMesma(antes)} className="h-11 rounded-full bg-[#06351F] px-5 text-sm font-bold text-white transition-transform active:scale-95">É a mesma</button></span></div> : null}
              {aEscolher ? <EscolherDivisao piso={aqui.piso} escolher={outra} fechar={() => setAEscolher(false)} /> : (
                <div className="mx-auto flex max-w-xl items-center gap-3">
                  {rumo != null ? <Volta vistas={vistas} rumo={rumo} completa={completa} /> : null}
                  <div className="min-w-0 flex-1">
                    <p className="text-balance text-sm font-semibold leading-snug">{completa ? "Já se deu a volta. Falta alguma coisa de perto? Senão, próxima divisão." : rumo != null ? (falta && vistas.size ? (falta === "em frente" ? "Falta ler aqui em frente, devagar." : `Falta ler ${falta}. Virar devagar.`) : "Uma volta devagar, até ficar tudo verde.") : "Mostrar as quatro paredes, devagar, até ficar tudo verde."}</p>
                    <div className="-mx-1 mt-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none]" role="group" aria-label="Em que divisão está">
                      <button type="button" onClick={() => setAEscolher(true)} className={cn("flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold", !antes && (completa || (!aqui.nome && !n)) ? "bg-[#4BFFA5] text-[#06351F]" : "bg-white text-[#22265A]")}><DoorOpen aria-hidden="true" className="h-4 w-4" />{!aqui.nome && !n ? "Que sala é esta?" : "Outra divisão"}</button>
                      {(aqui.nome || n ? [aqui, ...divisoes.filter((d) => d !== aqui).reverse()] : []).map((d) => <button key={d.n} type="button" aria-pressed={d.n === atual} onClick={() => mudarDivisao(d)} className={cn("flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold", d.n === atual ? "bg-white/30 ring-2 ring-white" : "bg-white/15")}>{salaVista(porSala.current.get(d.n) ?? NENHUMA) ? <Check aria-label="Toda lida" className="h-4 w-4 text-[#4BFFA5]" /> : null}{nomeDaDivisao(d)}{d.piso ? `, piso ${d.piso}` : ""}</button>)}
                    </div>
                  </div>
                </div>
              )}

              <div className={cn("mx-auto grid max-w-sm grid-cols-3 items-center", aEscolher && "[@media(max-height:480px)]:hidden")}>
                <button type="button" onClick={fotografar} disabled={fase !== "aberta"} aria-label="Tirar uma fotografia" className="grid h-14 w-14 place-items-center justify-self-start rounded-full bg-white/20 transition-transform active:scale-90 disabled:opacity-50"><Camera aria-hidden="true" className="h-6 w-6" /></button>
                <button type="button" onClick={trocarFilme} disabled={fase !== "aberta"} aria-label={aFilmar ? "Parar de filmar" : "Filmar"} className="grid h-20 w-20 place-items-center justify-self-center rounded-full border-4 border-white transition-transform active:scale-90 disabled:opacity-50"><span className={cn("block bg-[#FF5A5F] transition-all duration-200", aFilmar ? "h-8 w-8 rounded-lg" : "h-14 w-14 rounded-full")} /></button>
                <button type="button" onClick={() => void concluir()} disabled={!n || fase !== "aberta"} className="flex h-14 items-center gap-2 justify-self-end rounded-full bg-white px-4 text-sm font-bold text-[#22265A] transition-transform active:scale-95 disabled:opacity-40"><Check aria-hidden="true" className="h-5 w-5" />Concluir</button>
              </div>
            </div>
            {fase === "a_preparar" ? <div role="status" className="absolute inset-0 grid place-items-center bg-[#0B0F1E]/80 text-center font-bold">A escolher os melhores momentos…</div> : null}
          </>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** O convite para filmar, igual onde quer que se peça um levantamento. */
export function BotaoCamara({ outra, abrir }: { outra: boolean; abrir: () => void }) {
  return (
    <button type="button" onClick={abrir} className="bms-mola flex w-full items-center gap-4 rounded-[2rem] bg-[#22265A] p-5 text-left text-white shadow-cartao">
      <span aria-hidden="true" className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10"><Camera className="h-6 w-6" /><span className="absolute inset-x-2 h-0.5 rounded-full bg-[#4BFFA5] shadow-[0_0_10px_2px_rgba(75,255,165,.6)]" /></span>
      <span className="min-w-0"><span className="block text-lg font-bold">{outra ? "Filmar mais" : "Filmar com o scanner"}</span><span className="block text-sm text-white/85">É o que dá o 3D mais certo: diz o que falta ver em cada sala.</span></span>
    </button>
  );
}
export function ListaGravacoes({ gravacoes, aoTirar }: { gravacoes: readonly Gravacao[]; aoTirar: (id: string) => void }) {
  if (!gravacoes.length) return null;
  return <ul className="flex flex-wrap gap-2">{gravacoes.map((g) => <li key={g.id} className="flex max-w-full items-center gap-2 rounded-full bg-[hsl(var(--bms-menta))] pl-4 text-sm font-semibold text-[hsl(var(--bms-menta-t))]"><ScanLine aria-hidden="true" className="h-4 w-4 shrink-0" /><span className="truncate">{resumoDaGravacao(g)}</span><button type="button" aria-label={`Tirar a gravação de ${resumoDaGravacao(g)}`} onClick={() => aoTirar(g.id)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-foreground/[0.06]"><X aria-hidden="true" className="h-4 w-4" /></button></li>)}</ul>;
}

function Convite({ erro, aAbrir, abrir, fechar }: { erro: string | null; aAbrir: boolean; abrir: () => void; fechar: () => void }) {
  return (
    <div className="grid flex-1 place-items-center overflow-y-auto p-5">
      <div className="w-full max-w-md space-y-6 text-center">
        <span aria-hidden="true" className="relative mx-auto grid h-28 w-28 place-items-center overflow-hidden rounded-[2rem] bg-white/10"><Camera className="h-12 w-12" /><span className="absolute inset-x-3 h-1 rounded-full bg-[#4BFFA5] shadow-[0_0_18px_4px_rgba(75,255,165,.55)] motion-safe:animate-bounce" /></span>
        <h2 className="text-balance text-2xl font-bold">Filmar a andar pelas salas</h2>
        <ol className="space-y-2 text-left">{["Começar na entrada, com o telemóvel à altura dos olhos.", "Em cada sala, uma volta devagar. O que já está lido fica verde.", "Chegar perto do balcão, das vitrines e das prateleiras, e tirar uma fotografia.", "Ao mudar de sala, tocar em «Outra divisão». Ao voltar a uma, tocar no nome dela."].map((t, i) => <li key={t} className="flex items-center gap-3 rounded-3xl bg-white/10 px-4 py-3 text-sm font-semibold"><span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#4BFFA5] text-[#06351F]">{i + 1}</span>{t}</li>)}</ol>
        <p className="text-sm text-white/75">O vídeo não fica gravado: guardam-se só os melhores momentos, sem som.</p>
        {erro ? <p role="alert" className="rounded-3xl bg-white px-5 py-3 text-sm font-semibold text-[#8A1C22]">{erro}</p> : null}
        <div className="grid gap-2"><button type="button" autoFocus onClick={abrir} disabled={aAbrir} className="h-14 rounded-full bg-[#4BFFA5] px-6 text-base font-bold text-[#06351F] transition-transform active:scale-95 disabled:opacity-60">{aAbrir ? "A abrir a câmara…" : "Abrir a câmara"}</button><button type="button" onClick={fechar} className="h-12 rounded-full text-sm font-semibold text-white/85">Agora não</button></div>
      </div>
    </div>
  );
}

function EscolherDivisao({ piso: de, escolher, fechar }: { piso: number; escolher: (nome: string, piso: number) => void; fechar: () => void }) {
  const [piso, setPiso] = useState(de), [nome, setNome] = useState("");
  return (
    <section aria-label="Que divisão é?" className="mx-auto max-h-[52dvh] max-w-xl [@media(max-height:480px)]:max-h-[78dvh] space-y-4 overflow-y-auto rounded-[2rem] bg-white p-5 text-[#22265A]">
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold">Em que sala está agora?</h2><button type="button" onClick={fechar} aria-label="Voltar" className="-mr-2 grid h-11 w-11 place-items-center rounded-full hover:bg-black/5"><X aria-hidden="true" className="h-5 w-5" /></button></div>
      <div className="flex items-center justify-between gap-3"><span className="text-sm font-semibold">Piso</span><span className="flex items-center gap-1"><button type="button" aria-label="Piso abaixo" onClick={() => setPiso((p) => Math.max(-5, p - 1))} className="grid h-11 w-11 place-items-center rounded-full bg-[#F1EFF8]"><Minus aria-hidden="true" className="h-4 w-4" /></button><output className="w-28 text-center text-sm font-bold">{piso === 0 ? "Rés do chão" : piso < 0 ? `Cave ${-piso}` : `Piso ${piso}`}</output><button type="button" aria-label="Piso acima" onClick={() => setPiso((p) => Math.min(60, p + 1))} className="grid h-11 w-11 place-items-center rounded-full bg-[#F1EFF8]"><Plus aria-hidden="true" className="h-4 w-4" /></button></span></div>
      <div className="flex flex-wrap gap-2">{NOMES_DIVISAO.map((t) => <button key={t} type="button" onClick={() => escolher(t, piso)} className="h-11 rounded-full bg-[#EDE8FF] px-4 text-sm font-semibold text-[#4A3494] active:scale-95">{t}</button>)}</div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); /* a câmara pode estar dentro do formulário de uma janela */ e.stopPropagation(); escolher(nome.trim(), piso); }}>
        <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={40} aria-label="Outro nome" placeholder="Outro nome" className="h-12 min-w-0 flex-1 rounded-full bg-[#F1EFF8] px-5 text-base outline-none focus-visible:ring-2 focus-visible:ring-[#4A3494]" />
        <button type="submit" className="h-12 rounded-full bg-[#22265A] px-5 text-sm font-bold text-white">{nome.trim() ? "Usar" : "Sem nome"}</button>
      </form>
    </section>
  );
}

/** A volta à sala: cada fatia fica verde quando se viu. A seta é para onde se olha. */
function Volta({ vistas, rumo, completa }: { vistas: ReadonlySet<number>; rumo: number; completa: boolean }) {
  const p = (g: number, r: number) => `${(36 + r * Math.sin((g * Math.PI) / 180)).toFixed(1)} ${(36 - r * Math.cos((g * Math.PI) / 180)).toFixed(1)}`, d = 360 / FATIAS;
  return (
    <svg viewBox="0 0 72 72" role="img" aria-label={`Lidas ${vistas.size} de ${FATIAS} partes da sala`} className="h-[72px] w-[72px] shrink-0 drop-shadow">
      <circle cx="36" cy="36" r="35" fill="rgba(0,0,0,.45)" />
      {Array.from({ length: FATIAS }, (_, i) => <path key={i} d={`M${p(i * d + 3, 31)} A31 31 0 0 1 ${p((i + 1) * d - 3, 31)}`} fill="none" strokeWidth="6" strokeLinecap="round" stroke={vistas.has(i) ? VERDE : "rgba(255,255,255,.28)"} className="transition-[stroke] duration-300" />)}
      {completa ? <path d="M25 37l8 8 15-17" fill="none" stroke={VERDE} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M36 17l9 26-9-6-9 6z" fill="#fff" transform={`rotate(${rumo} 36 36)`} />}
    </svg>
  );
}

/** O verde do que já se leu, um ponto por quadradinho: ao esticar-se no ecrã fica com as bordas macias. */
function cobrir(c: HTMLCanvasElement, g: CanvasRenderingContext2D, v: Vista) {
  const { gl, ga } = tamanhoDaGrelha(v.l, v.a);
  if (c.width !== gl || c.height !== ga) { c.width = gl; c.height = ga; }
  const im = g.createImageData(gl, ga);
  for (let i = 0; i < v.verde.length; i++) { im.data[i * 4] = 75; im.data[i * 4 + 1] = 255; im.data[i * 4 + 2] = 165; im.data[i * 4 + 3] = Math.round(v.verde[i]! * 255); }
  g.putImageData(im, 0, 0);
}

/** O scanner (`clique`: de 1 a 0 logo a seguir a guardar um momento): a branco o que falta, a verde o que já se leu; os contornos ficam mais vivos por onde passa a luz. `desde`: a parte do caminho até à próxima medida, para o desenho não ficar para trás das coisas. */
function pintar(tela: HTMLCanvasElement, v: HTMLVideoElement, c: Contornos | null, visto: { vista: Vista; manto: HTMLCanvasElement; desde: number } | null, ms: number, quieto: boolean, aFilmar: boolean, clique: number) {
  const r = Math.min(2, window.devicePixelRatio || 1), l = tela.clientWidth, a = tela.clientHeight, g = tela.getContext("2d");
  if (!g || !l || !a) return;
  if (tela.width !== Math.round(l * r) || tela.height !== Math.round(a * r)) { tela.width = Math.round(l * r); tela.height = Math.round(a * r); }
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, l, a);
  const e = encher(v.videoWidth, v.videoHeight, l, a), forca = aFilmar ? 1 : 0.6, W = v.videoWidth * e.k, H = v.videoHeight * e.k;
  let ax = 0, ay = 0;
  if (visto?.vista.passo) { const { vista: { passo, l: vl, a: va }, desde } = visto, [x, y] = passar(passo, vl / 2, va / 2); ax = (x / vl - 0.5) * W * desde; ay = (y / va - 0.5) * H * desde; }
  const px = (x: number) => e.dx + ax + x * W, py = (y: number) => e.dy + ay + y * H, { gl, ga } = visto ? tamanhoDaGrelha(visto.vista.l, visto.vista.a) : { gl: 1, ga: 1 };
  const eVerde = (x: number, y: number) => !!visto && visto.vista.verde[Math.min(ga - 1, Math.floor(y * ga)) * gl + Math.min(gl - 1, Math.floor(x * gl))]! >= 0.5;
  if (visto) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.globalAlpha = 0.34 + (quieto ? 0 : 0.2 * Math.max(0, clique)); g.drawImage(visto.manto, px(0), py(0), W, H); }
  // a luz vai e vem de cima a baixo
  const fase = (ms % 4200) / 4200, y0 = quieto ? -999 : a * (0.08 + 0.84 * (0.5 - 0.5 * Math.cos(fase * 2 * Math.PI))), desce = fase < 0.5;
  if (c) {
    for (let i = 0; i < c.pontos.length; i += 2) {
      const x = px(c.pontos[i]!), y = py(c.pontos[i + 1]!);
      if (x < 0 || x > l || y < 0 || y > a) continue;
      const atras = desce ? y0 - y : y - y0, luz = quieto ? 0.4 : atras >= 0 && atras < 190 ? 1 - atras / 190 : 0, t = 1.7 + 1.7 * luz;
      // numa parede branca, o branco só se vê com uma sombra por baixo
      const falta = !eVerde(c.pontos[i]!, c.pontos[i + 1]!);
      if (falta) { g.globalAlpha = forca * 0.35; g.fillStyle = "#0B0F1E"; g.beginPath(); g.arc(x, y, t + 1.6, 0, 7); g.fill(); }
      g.fillStyle = falta ? "#fff" : VERDE; g.globalAlpha = forca * ((falta ? 0.75 : 0.4) + (falta ? 0.25 : 0.6) * luz);
      g.beginPath(); g.arc(x, y, t, 0, 7); g.fill();
    }
    // os riscos partem-se em bocados: o mesmo canto pode estar meio lido
    g.lineCap = "round"; g.lineWidth = 2.5; g.globalAlpha = forca * 0.8;
    for (const verde of [false, true]) {
      g.strokeStyle = verde ? VERDE : "#fff"; g.beginPath();
      for (const [x0, ya, x1, yb] of c.linhas) for (let k = 0; k < 10; k++) {
        const u0 = x0 + ((x1 - x0) * k) / 10, w0 = ya + ((yb - ya) * k) / 10, u1 = x0 + ((x1 - x0) * (k + 1)) / 10, w1 = ya + ((yb - ya) * (k + 1)) / 10;
        if (eVerde((u0 + u1) / 2, (w0 + w1) / 2) === verde) { g.moveTo(px(u0), py(w0)); g.lineTo(px(u1), py(w1)); }
      }
      g.stroke();
    }
  }
  if (!quieto && aFilmar) {
    // o rasto da luz é branco: verde é só o que já se leu
    const rasto = g.createLinearGradient(0, y0 - (desce ? 90 : -90), 0, y0);
    rasto.addColorStop(0, "rgba(255,255,255,0)"); rasto.addColorStop(1, "rgba(255,255,255,.16)");
    g.globalAlpha = 1; g.fillStyle = rasto; g.fillRect(0, desce ? y0 - 90 : y0, l, 90);
    g.shadowColor = VERDE; g.shadowBlur = 16; g.fillStyle = VERDE; g.fillRect(0, y0 - 1.5, l, 3); g.shadowBlur = 0;
  }
  // os cantos da moldura apertam-se quando fica um momento guardado
  const p = Math.max(0, clique), m = 18 + (quieto ? 0 : 10 * p), b = 30, y1 = 122 + m, y2 = a - 226 - m;
  if (aFilmar && y2 - y1 > 90) {
    g.globalAlpha = 0.55 + 0.45 * p; g.lineWidth = 3 + 2 * p; g.strokeStyle = VERDE; g.lineCap = "round"; g.lineJoin = "round";
    g.beginPath();
    for (const [x, y, sx, sy] of [[m, y1, 1, 1], [l - m, y1, -1, 1], [m, y2, 1, -1], [l - m, y2, -1, -1]] as const) { g.moveTo(x, y + sy * b); g.quadraticCurveTo(x, y, x + sx * b, y); }
    g.stroke();
  }
  g.globalAlpha = 1;
}
