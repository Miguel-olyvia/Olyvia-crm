// BMLar Beta: a miniatura de um modelo do catálogo (a imagem pequena nos botões do catálogo do modo Construir).
// CONTRATO (18/12/2026): `MiniaturaModelo({ id, tamanho, className })`.
//  - os modelos de IA têm a miniatura feita de antemão (public/bmg-modelos/miniaturas, ModeloGlb.miniatura): mostra-se o ficheiro,
//    sem descarregar o modelo (cada um pesa ~400 KB);
//  - os outros desenham-se no browser, a 3/4, com luz simples e fundo transparente, num SÓ renderizador WebGL fora do ecrã, partilhado
//    por todas as miniaturas (há mais de 200 modelos; o browser só deixa ter uns 16 contextos WebGL abertos e o editor já tem um).
//    Cada miniatura pede-se quando o botão entra no ecrã e faz-se uma de cada vez, nos intervalos livres (requestIdleCallback), e
//    guarda-se numa cache (por id) que dura a sessão. Ao fim de 30 s sem pedidos, o renderizador liberta-se (e o seu contexto);
//  - sem WebGL (ou se o desenho falhar), fica a inicial do nome.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three-stdlib";
import { modeloPorId, type ModeloC } from "./catalogo";
import { geometriaDoModelo, libertarModelo, type GeometriasModelo } from "./geometrias";
import { ajustarCarregadorGlb, prepararCenaGlb } from "./ModeloGlb";
import { modeloGlbPorId } from "./modelosGlb";

export interface MiniaturaModeloProps {
  /** O id do modelo no catálogo. */
  id: string;
  /** O lado da imagem em píxeis CSS (por omissão 64). */
  tamanho?: number;
  className?: string;
}

/** O lado da imagem desenhada, em píxeis (2x de 64). */
export const LADO_MINIATURA = 128;
const PARADO_MS = 30_000;
const FALHOU = "falhou";
const GRAUS = Math.PI / 180;

// ---------------------------------------------------------------------------------------------------------------- o renderizador

interface Palco {
  renderer: THREE.WebGLRenderer;
  cena: THREE.Scene;
  camara: THREE.PerspectiveCamera;
}
let palco: Palco | null = null;
let semWebGL = false;
let paragem: number | undefined;

/** Materiais dos modelos de peças (a cor vem dos vértices), como os da cena (pecas3d.useRecursos). Um de cada, para sempre. */
let materiais: Record<"mate" | "metal" | "vidro" | "luz", THREE.Material> | null = null;
function materiaisPecas() {
  if (!materiais) {
    materiais = {
      mate: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.35 }),
      vidro: new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false, roughness: 0.12 }),
      luz: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    };
  }
  return materiais;
}

function abrirPalco(): Palco | null {
  if (palco) return palco;
  if (semWebGL || typeof document === "undefined") return null;
  try {
    const tela = document.createElement("canvas");
    tela.width = LADO_MINIATURA;
    tela.height = LADO_MINIATURA;
    const renderer = new THREE.WebGLRenderer({ canvas: tela, alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
    renderer.setPixelRatio(1);
    renderer.setSize(LADO_MINIATURA, LADO_MINIATURA, false);
    renderer.setClearColor(0x000000, 0);
    // como a cena do fiber: cores em sRGB e o mesmo tom
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const cena = new THREE.Scene();
    cena.add(new THREE.HemisphereLight("#FFFFFF", "#B9B2A3", 1.6));
    const sol = new THREE.DirectionalLight("#FFFFFF", 2.2);
    sol.position.set(3, 6, 5);
    cena.add(sol);
    const camara = new THREE.PerspectiveCamera(26, 1, 0.01, 100);
    palco = { renderer, cena, camara };
    return palco;
  } catch (e) {
    console.warn("[3D] sem WebGL para as miniaturas: ficam as iniciais.", e);
    semWebGL = true;
    return null;
  }
}

/** Liberta o renderizador e o seu contexto (volta a abrir-se ao próximo pedido). */
function fecharPalco() {
  if (!palco) return;
  palco.renderer.dispose();
  palco.renderer.forceContextLoss();
  palco = null;
}

function adiarParagem() {
  window.clearTimeout(paragem);
  paragem = window.setTimeout(() => { if (fila.length === 0 && !aDesenhar) fecharPalco(); }, PARADO_MS);
}

// ---------------------------------------------------------------------------------------------------------------- ficheiros

const ficheiros = new Map<string, Promise<THREE.Object3D>>();
/** Um ficheiro GLB carregado uma vez (com os materiais ajustados como na cena). Se falhar, o próximo pedido tenta de novo. */
function carregarGlb(url: string): Promise<THREE.Object3D> {
  let p = ficheiros.get(url);
  if (!p) {
    const loader = new GLTFLoader();
    ajustarCarregadorGlb(loader);
    p = loader.loadAsync(url).then((gltf) => { prepararCenaGlb(gltf.scene); return gltf.scene; });
    p.catch(() => ficheiros.delete(url));
    ficheiros.set(url, p);
  }
  return p;
}

// ---------------------------------------------------------------------------------------------------------------- desenhar

const CAIXA = new THREE.Box3();
const ESFERA = new THREE.Sphere();
const DIRECAO = new THREE.Vector3(0.72, 0.62, 1).normalize(); // a 3/4, de frente (z positivo) e um pouco de cima

/** O objeto de um modelo: o ficheiro (se tiver e carregar) ou as peças fundidas. `geos` fica com o que se tem de libertar. */
async function objetoDo(m: ModeloC, geos: GeometriasModelo[]): Promise<THREE.Object3D> {
  const g = m.glb ? modeloGlbPorId(m.glb) : undefined;
  if (g) {
    try {
      const cena = (await carregarGlb(g.ficheiro)).clone(true); // partilha geometrias e materiais
      cena.position.set(-g.cx, -g.y0, -g.cz);
      const grupo = new THREE.Group();
      grupo.rotation.y = g.rotY * GRAUS;
      grupo.scale.setScalar(g.escala * (m.escalaGlb ?? 1));
      grupo.add(cena);
      return grupo;
    } catch (e) {
      console.warn("[3D] miniatura: o ficheiro não carregou, ficam as peças.", g.ficheiro, e);
    }
  }
  const fundido = geometriaDoModelo(m.pecas);
  geos.push(fundido);
  const mats = materiaisPecas();
  const grupo = new THREE.Group();
  for (const k of ["mate", "metal", "vidro", "luz"] as const) {
    const geo = fundido[k];
    if (geo) grupo.add(new THREE.Mesh(geo, mats[k]));
  }
  return grupo;
}

/**
 * Desenha a miniatura de um modelo (sempre a partir do modelo, mesmo que haja miniatura estática) e devolve-a como imagem
 * (data: URL). `formato` serve à bancada que faz as miniaturas estáticas. Rejeita se não houver WebGL.
 */
export async function desenharMiniatura(id: string, opcoes: { formato?: "image/png" | "image/webp"; qualidade?: number } = {}): Promise<string> {
  const m = modeloPorId(id);
  if (!m) throw new Error(`miniatura: não há o modelo ${id}`);
  const geos: GeometriasModelo[] = [];
  const obj = await objetoDo(m, geos);
  const p = abrirPalco();
  if (!p) { geos.forEach(libertarModelo); throw new Error("sem WebGL"); }
  try {
    p.cena.add(obj);
    obj.updateMatrixWorld(true);
    CAIXA.setFromObject(obj);
    if (CAIXA.isEmpty()) throw new Error("modelo vazio");
    CAIXA.getBoundingSphere(ESFERA);
    const dist = (ESFERA.radius / Math.sin((p.camara.fov * GRAUS) / 2)) * 1.04;
    p.camara.position.copy(ESFERA.center).addScaledVector(DIRECAO, dist);
    p.camara.near = Math.max(0.01, dist - ESFERA.radius * 2);
    p.camara.far = dist + ESFERA.radius * 2;
    p.camara.updateProjectionMatrix();
    p.camara.lookAt(ESFERA.center);
    p.renderer.render(p.cena, p.camara);
    return p.renderer.domElement.toDataURL(opcoes.formato ?? "image/png", opcoes.qualidade);
  } finally {
    p.cena.remove(obj);
    geos.forEach(libertarModelo);
  }
}

// ---------------------------------------------------------------------------------------------------------------- fila e cache

const cache = new Map<string, string>();
const ouvintes = new Map<string, Set<(url: string) => void>>();
const fila: string[] = [];
let aDesenhar = false;

const quandoLivre = (fn: () => void) => {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 300 });
  else window.setTimeout(fn, 16);
};

function avisar(id: string, url: string) {
  cache.set(id, url);
  ouvintes.get(id)?.forEach((f) => f(url));
  ouvintes.delete(id);
}

/** Desenha o próximo da fila (um por intervalo livre, para não engasgar a página) e volta a agendar-se. */
function seguinte() {
  const id = fila.shift();
  if (!id) { aDesenhar = false; adiarParagem(); return; }
  if (cache.has(id) || !ouvintes.get(id)?.size) { quandoLivre(seguinte); return; } // já feita, ou ninguém a espera
  desenharMiniatura(id)
    .then((url) => avisar(id, url))
    .catch((e) => {
      if (!semWebGL) console.warn("[3D] miniatura falhou:", id, e);
      avisar(id, FALHOU);
    })
    .finally(() => quandoLivre(seguinte));
}

/** Pede a miniatura de um modelo; `f` é chamada quando estiver pronta. Devolve a função que desiste do pedido. */
function pedir(id: string, f: (url: string) => void): () => void {
  const feita = cache.get(id);
  if (feita) { f(feita); return () => {}; }
  let lista = ouvintes.get(id);
  if (!lista) { lista = new Set(); ouvintes.set(id, lista); }
  lista.add(f);
  if (!fila.includes(id)) fila.push(id);
  window.clearTimeout(paragem);
  if (!aDesenhar) { aDesenhar = true; quandoLivre(seguinte); }
  return () => { ouvintes.get(id)?.delete(f); };
}

// ---------------------------------------------------------------------------------------------------------------- o componente

/** A miniatura de um modelo: um espaço do tamanho certo, preenchido quando a imagem chega (só se pede quando aparece no ecrã). */
export function MiniaturaModelo({ id, tamanho = 64, className }: MiniaturaModeloProps) {
  const m = modeloPorId(id);
  const estatica = m?.glb ? modeloGlbPorId(m.glb)?.miniatura : undefined;
  const [estado, setEstado] = useState<{ id: string; url: string | null; estaticaFalhou: boolean }>(() => ({ id, url: cache.get(id) ?? null, estaticaFalhou: false }));
  const atual = estado.id === id ? estado : { id, url: cache.get(id) ?? null, estaticaFalhou: false };
  const caixa = useRef<HTMLSpanElement>(null);
  const usaEstatica = !!estatica && !atual.estaticaFalhou;
  const temUrl = !!atual.url;

  useEffect(() => {
    if (usaEstatica || temUrl || !m) return;
    const el = caixa.current;
    let desistir: (() => void) | null = null;
    const comecar = () => { if (!desistir) desistir = pedir(id, (url) => setEstado({ id, url, estaticaFalhou: true })); };
    if (!el || typeof IntersectionObserver === "undefined") { comecar(); return () => desistir?.(); }
    const obs = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) { obs.disconnect(); comecar(); }
    }, { rootMargin: "120px" });
    obs.observe(el);
    return () => { obs.disconnect(); desistir?.(); };
  }, [id, m, usaEstatica, temUrl]);

  const url = usaEstatica ? estatica : atual.url;
  const inicial = !m || url === FALHOU;
  return (
    <span
      ref={caixa}
      aria-hidden
      className={className}
      style={{ display: "inline-flex", width: tamanho, height: tamanho, alignItems: "center", justifyContent: "center", flex: "none", color: "#1B1D22", fontWeight: 600 }}
    >
      {inicial ? (
        <span style={{ display: "inline-flex", width: "100%", height: "100%", alignItems: "center", justifyContent: "center", background: "#EDE7DA" }}>
          {(m?.nome ?? "?").slice(0, 1)}
        </span>
      ) : url ? (
        <img
          src={url}
          alt=""
          width={tamanho}
          height={tamanho}
          draggable={false}
          decoding="async"
          style={{ width: tamanho, height: tamanho, objectFit: "contain" }}
          onError={usaEstatica ? () => setEstado({ id, url: cache.get(id) ?? null, estaticaFalhou: true }) : undefined}
        />
      ) : null}
    </span>
  );
}
