// 30/11: o renderizador das miniaturas 3D da lista de produtos. É o ÚNICO ficheiro que importa o three e só se carrega por import() dinâmico (useMiniatura3D.ts), nunca de forma estática.
// UM só WebGLRenderer para a página toda, num canvas solto (fora do DOM), criado ao primeiro pedido e libertado (dispose + forceContextLoss) ao fim de INATIVIDADE_MS sem pedidos: nunca um
// contexto WebGL por linha. Os pedidos entram numa fila e corre UM render de cada vez, cada um com um tempo limite (TEMPO_PEDIDO_MS: um GLB ou uma foto que nunca responde não bloqueia a fila).
// A imagem sai em data: URL (a CSP de algumas rotas não tem blob: em img-src). A luz é a «fiel» (ILUMINACOES.fiel), a mesma da ficha, para a cor sair fiel ao hex.
// Qualquer falha (rede, GLB inválido, mais de 200 000 triângulos, foto que não abre, contexto perdido, tempo limite) dá null e a linha fica com o ícone; conta-se por motivo
// (estatisticasMiniaturas().falhas) e avisa-se UMA vez por motivo e por sessão (console.warn). Um pedido que já ninguém espera (a linha saiu do ecrã) salta-se sem se desenhar.
import * as THREE from "three";
import { ILUMINACOES } from "../planta3d/iluminacaoFiel";
import { carregarGlb, reterGlb, soltarGlb } from "../planta3d/modelosHtml/glb";
import { montarModeloProprio, type TexturaCarregada } from "../planta3d/montarModeloProprio";
import { enquadrarCaixa, FOV_PREVIA_GRAUS, PERFIS, type IdPerfil } from "../planta3d/vistaPrevia";
import { LADO_TEXTURA_CM, pedirTextura } from "../planta3d/texturaProduto";
import type { PedidoMiniatura } from "./pedidoMiniatura";

/** O lado da imagem em píxeis (a linha mostra-a a 64 px; 160 chega a ecrãs de densidade 2). */
export const LADO_PX = 160;
/** Sem pedidos durante este tempo (ms), o renderer e o contexto WebGL libertam-se. */
export const INATIVIDADE_MS = 60_000;
/** Quanto pode demorar UM pedido (carregar o GLB e a foto, montar e desenhar) antes de se desistir dele e a fila seguir (ms). */
export const TEMPO_PEDIDO_MS = 15_000;
/** Quanto tempo a foto de uma textura fica retida depois de a última miniatura a usar (ms): linhas seguidas com a mesma foto não a recarregam, como o GLB (LIBERTAR_APOS_MS). */
export const RETER_TEXTURA_MS = 10_000;

/** Porque é que uma miniatura não se desenhou. */
type Motivo = "glb" | "textura" | "montagem" | "contexto_perdido" | "tempo_limite" | "imagem_vazia" | "outro";
class FalhaMiniatura extends Error {
  constructor(readonly motivo: Motivo, readonly causa?: unknown) { super(`miniatura 3D: ${motivo}`); }
}

interface Estado { renderer: THREE.WebGLRenderer; cena: THREE.Scene; camera: THREE.PerspectiveCamera }
let estado: Estado | null = null;
let temporizador: ReturnType<typeof setTimeout> | undefined;
let fila: Promise<unknown> = Promise.resolve();
const contagem = { contextos: 0, renders: 0, msMax: 0 };
const falhas: Partial<Record<Motivo, number>> = {};
const avisados = new Set<Motivo>();

/** Para a medição ao vivo: quantos contextos WebGL se criaram, quantas imagens se desenharam, o render mais lento (ms) e as falhas por motivo. */
export function estatisticasMiniaturas(): { contextos: number; renders: number; msMax: number; falhas: Partial<Record<Motivo, number>> } { return { ...contagem, falhas: { ...falhas } }; }

function registarFalha(e: unknown): void {
  const f = e instanceof FalhaMiniatura ? e : new FalhaMiniatura("outro", e);
  falhas[f.motivo] = (falhas[f.motivo] ?? 0) + 1;
  if (avisados.has(f.motivo)) return;
  avisados.add(f.motivo);
  console.warn(`[miniatura 3D] não se desenhou (${f.motivo}); a linha fica com o ícone. Só se avisa uma vez por motivo e por sessão; o total está em estatisticasMiniaturas().falhas.`, f.causa ?? "");
}

function libertarRenderer(): void {
  const e = estado;
  estado = null;
  if (!e) return;
  try { e.renderer.dispose(); e.renderer.forceContextLoss(); } catch { /* o contexto já se perdeu */ }
}

/** O contexto WebGL já foi tirado ao canvas (memória da placa, separador em segundo plano)? Sem a API (ou se ela falha) conta como vivo. */
function contextoPerdido(r: THREE.WebGLRenderer): boolean {
  try { return r.getContext().isContextLost(); } catch { return false; }
}

function criarEstado(): Estado {
  const luz = ILUMINACOES.fiel;
  const canvas = document.createElement("canvas");
  canvas.width = LADO_PX; canvas.height = LADO_PX;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(LADO_PX, LADO_PX, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // se o browser tirar o contexto (memória), liberta-se tudo e o pedido seguinte recria-o
  canvas.addEventListener("webglcontextlost", (ev) => { ev.preventDefault(); if (estado?.renderer === renderer) libertarRenderer(); });
  const cena = new THREE.Scene();
  cena.add(new THREE.HemisphereLight(luz.hemisferio.ceu, luz.hemisferio.chao, luz.hemisferio.intensidade));
  const key = new THREE.DirectionalLight(luz.key.cor, luz.key.intensidade);
  key.position.set(2, 4, 3);
  cena.add(key);
  contagem.contextos += 1;
  return { renderer, cena, camera: new THREE.PerspectiveCamera(FOV_PREVIA_GRAUS, 1, 0.01, 100) };
}

/** Enquadra a caixa da peça pela vista do perfil do pedido (a genérica sem ele), com a mesma conta, o mesmo fov e a mesma margem da ficha (enquadrarCaixa); a imagem é quadrada (aspeto 1). */
function enquadrar(camera: THREE.PerspectiveCamera, caixa: THREE.Box3, vista: IdPerfil | undefined): void {
  const centro = caixa.getCenter(new THREE.Vector3()), tamanho = caixa.getSize(new THREE.Vector3());
  const e = enquadrarCaixa({ centro: [centro.x, centro.y, centro.z], meia: [tamanho.x / 2, tamanho.y / 2, tamanho.z / 2] }, PERFIS[vista ?? "generico"], { fovGraus: FOV_PREVIA_GRAUS, aspeto: 1 });
  camera.position.set(e.pos[0], e.pos[1], e.pos[2]);
  camera.near = e.near;
  camera.far = e.far;
  camera.updateProjectionMatrix();
  camera.lookAt(e.alvo[0], e.alvo[1], e.alvo[2]);
}

function medir(inicio: number, fim: number): void {
  contagem.renders += 1;
  contagem.msMax = Math.max(contagem.msMax, fim - inicio);
  // a medição fica em `contagem.msMax`; a entrada de desempenho do browser não se acumula (uma por imagem, centenas por sessão)
  try { performance.measure("miniatura3d", { start: inicio, end: fim }); performance.clearMeasures("miniatura3d"); } catch { /* sem a API de medição */ }
}

/* ------------------------------------------------------------------ a foto da textura, retida uns segundos */
interface TexturaRetida { promessa: Promise<THREE.Texture | null>; libertar: () => void; usos: number; temporizador?: ReturnType<typeof setTimeout> }
const texturas = new Map<string, TexturaRetida>();

/**
 * A foto de uma textura, partilhada entre pedidos seguidos: pede-se uma vez (pedirTextura) e, quando a última miniatura que a usa a larga, fica RETER_TEXTURA_MS à espera de outra antes de se
 * libertar (a mesma foto serve muitas linhas da mesma lista). `largar` é seguro de chamar duas vezes.
 */
function pedirTexturaRetida(url: string): { promessa: Promise<THREE.Texture | null>; largar: () => void } {
  let t = texturas.get(url);
  if (!t) {
    let libertar: () => void = () => undefined;
    const promessa = new Promise<THREE.Texture | null>((resolver) => { libertar = pedirTextura(url, resolver); });
    t = { promessa, libertar, usos: 0 };
    texturas.set(url, t);
  }
  const nossa = t;
  clearTimeout(nossa.temporizador); nossa.temporizador = undefined;
  nossa.usos += 1;
  let largada = false;
  return {
    promessa: nossa.promessa,
    largar: () => {
      if (largada) return;
      largada = true;
      nossa.usos -= 1;
      if (nossa.usos > 0) return;
      nossa.temporizador = setTimeout(() => {
        if (nossa.usos > 0 || texturas.get(url) !== nossa) return;
        nossa.libertar(); texturas.delete(url);
      }, RETER_TEXTURA_MS);
    },
  };
}

function libertarTexturas(): void {
  for (const t of texturas.values()) { clearTimeout(t.temporizador); t.libertar(); }
  texturas.clear();
}

/* ------------------------------------------------------------------ o desenho de um pedido */
/** O que um pedido reteve (o GLB, a foto) larga-se quando o pedido acaba, e TAMBÉM quando se desiste dele por tempo: um GLB ou uma foto que nunca responde deixaria `desenhar` parado para sempre. */
interface Passagem { cancelado: boolean; aindaPrecisa: () => boolean; aoFim: (larga: () => void) => void; limpar: () => void }
function novaPassagem(aindaPrecisa: () => boolean): Passagem {
  const larguras: (() => void)[] = [];
  const v: Passagem = {
    cancelado: false, aindaPrecisa,
    aoFim: (larga) => { if (v.cancelado) larga(); else larguras.push(larga); },
    limpar: () => { v.cancelado = true; for (const l of larguras.splice(0)) l(); },
  };
  return v;
}

async function desenhar(p: PedidoMiniatura, v: Passagem): Promise<string | null> {
  // um GLB próprio retém-se já marcado para validar: reter pode abrir a entrada da cache, e ela nunca pode abrir-se sem validação (glb.ts)
  reterGlb(p.glbUrl, { validar: true });
  v.aoFim(() => soltarGlb(p.glbUrl));
  let cena: THREE.Group;
  try { cena = await carregarGlb(p.glbUrl, { validar: true }); } catch (e) { throw new FalhaMiniatura("glb", e); }
  if (v.cancelado || !v.aindaPrecisa()) return null;
  let textura: TexturaCarregada | null = null;
  if (p.texturaUrl) {
    const pedida = pedirTexturaRetida(p.texturaUrl);
    v.aoFim(pedida.largar);
    const tex = await pedida.promessa;
    if (!tex) throw new FalhaMiniatura("textura"); // sem a foto não é a miniatura certa: não passa por sucesso
    textura = { tex, ladoCm: LADO_TEXTURA_CM, ...(p.tingir ? { tingir: true } : {}) };
    if (v.cancelado || !v.aindaPrecisa()) return null;
  }
  // as dimensões são as da ficha (pedidoMiniatura.ts); sem elas, o tamanho do ficheiro
  let m: ReturnType<typeof montarModeloProprio>;
  try { m = montarModeloProprio(cena, { medidas: p.medidas ?? null, cor: p.cor, textura }); } catch (e) { throw new FalhaMiniatura("montagem", e); }
  try {
    if (estado && contextoPerdido(estado.renderer)) libertarRenderer(); // o browser tirou-o entre pedidos: desenhar nele dava uma imagem vazia
    estado ??= criarEstado();
    const e = estado;
    e.cena.add(m.grupo);
    m.grupo.updateMatrixWorld(true);
    enquadrar(e.camera, new THREE.Box3().setFromObject(m.grupo), p.vista);
    const inicio = performance.now();
    e.renderer.render(e.cena, e.camera);
    if (contextoPerdido(e.renderer)) { libertarRenderer(); throw new FalhaMiniatura("contexto_perdido"); } // perdeu-se a meio: o que saiu é vazio
    const url = e.renderer.domElement.toDataURL("image/webp", 0.85);
    medir(inicio, performance.now());
    if (!url.startsWith("data:image/")) throw new FalhaMiniatura("imagem_vazia");
    return url;
  } finally {
    estado?.cena.remove(m.grupo);
    m.libertar();
  }
}

/**
 * A miniatura (data: URL) de um pedido, ou null se não se conseguiu desenhar (ou se já ninguém a esperava: `aindaPrecisa()` false quando a fila lhe chega). Entra numa fila: corre UM render
 * de cada vez, com o tempo limite TEMPO_PEDIDO_MS. Nunca lança. Ao fim de INATIVIDADE_MS sem pedidos liberta o renderer e o contexto WebGL.
 */
export function renderizarMiniatura(p: PedidoMiniatura, aindaPrecisa: () => boolean = () => true): Promise<string | null> {
  const r = fila.then(async () => {
    clearTimeout(temporizador);
    const v = novaPassagem(aindaPrecisa);
    let prazo: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!aindaPrecisa()) return null;
      const limite = new Promise<never>((_, rejeitar) => { prazo = setTimeout(() => rejeitar(new FalhaMiniatura("tempo_limite")), TEMPO_PEDIDO_MS); });
      return await Promise.race([desenhar(p, v), limite]);
    } catch (e) {
      registarFalha(e);
      return null;
    } finally {
      v.limpar(); // larga o GLB e a foto retidos (também se `desenhar` ficou parado) e o que ainda estiver a meio não desenha
      clearTimeout(prazo);
      temporizador = setTimeout(libertarRenderer, INATIVIDADE_MS);
    }
  });
  fila = r;
  return r;
}

/** Para os testes: liberta o renderer e as fotos retidas e põe os contadores a zero. */
export function reporRenderizador(): void {
  clearTimeout(temporizador);
  libertarRenderer();
  libertarTexturas();
  contagem.contextos = 0; contagem.renders = 0; contagem.msMax = 0;
  for (const k of Object.keys(falhas)) delete falhas[k as Motivo];
  avisados.clear();
}
