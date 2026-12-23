// BMG Services, o Mundo: do catálogo à geometria. Cada modelo (peças simples ou ficheiro GLB) vira uma só geometria com a cor em
// cada vértice, para se desenhar em instâncias: cem cadeiras são um só desenho. aMat = (rugosidade, brilho próprio, apanha a luz do
// interior à noite).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { modeloPorId, type ModeloC, type PecaModelo } from "../../tresd/catalogo";
import { modeloGlbPorId, type ModeloGlb } from "../../tresd/modelosGlb";
import { corDaVariante, corPrincipal, type IdCorObjeto } from "../../tresd/regrasVariantes";

const GRAUS = Math.PI / 180;
const RUG: Record<string, [number, number]> = { mate: [0.78, 0], metal: [0.36, 0], vidro: [0.12, 0.05], luz: [0.5, 1] };

/** Uma geometria sem índice, só com posição e normal, pintada de uma cor. */
function pintada(g: THREE.BufferGeometry, cor: THREE.Color, rug: number, brilho: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  for (const k of Object.keys(n.attributes)) if (k !== "position" && k !== "normal") n.deleteAttribute(k);
  const q = n.getAttribute("position").count, c = new Float32Array(q * 3), m = new Float32Array(q * 3);
  for (let i = 0; i < q; i++) { c.set([cor.r, cor.g, cor.b], i * 3); m.set([rug, brilho, 1], i * 3); }
  n.setAttribute("color", new THREE.BufferAttribute(c, 3));
  n.setAttribute("aMat", new THREE.BufferAttribute(m, 3));
  n.morphAttributes = {};
  return n;
}

/** Uma caixa com a aresta quebrada (a luz apanha o bordo, como numa maquete bem lixada). */
export function caixaMacia(l: number, a: number, p: number, raio = 0.02): THREE.BufferGeometry {
  const r = Math.min(raio, l * 0.24, a * 0.24, p * 0.24);
  return r < 0.004 ? new THREE.BoxGeometry(l, a, p) : new RoundedBoxGeometry(l, a, p, 1, r);
}

function geometriaDaPeca(p: PecaModelo): THREE.BufferGeometry {
  const { l, a, p: prof } = p;
  let g: THREE.BufferGeometry;
  if (p.f === "caixa") g = caixaMacia(l, a, prof, 0.018);
  else if (p.f === "arr") { const r = Math.min(0.09, l * 0.3, a * 0.42, prof * 0.3); g = r < 0.004 ? new THREE.BoxGeometry(l, a, prof) : new RoundedBoxGeometry(l, a, prof, 2, r); }
  else if (p.f === "cil") {
    const b = Math.min(0.012, a * 0.2, l * 0.1), r = 0.5;
    const pontos = [new THREE.Vector2(0, -a / 2), new THREE.Vector2(r - b / l, -a / 2), new THREE.Vector2(r, -a / 2 + b), new THREE.Vector2(r, a / 2 - b), new THREE.Vector2(r - b / l, a / 2), new THREE.Vector2(0, a / 2)];
    g = new THREE.LatheGeometry(pontos, Math.max(l, prof) > 0.5 ? 24 : 14).toNonIndexed();
    g.scale(l, 1, prof); g.computeVertexNormals();
    suavizar(g, 0.6);
  } else if (p.f === "esf") { g = new THREE.SphereGeometry(0.5, 16, 11); g.scale(l, a, prof); }
  else { g = new THREE.ConeGeometry(0.5, 1, 16); g.scale(l, a, prof); }
  if (p.rx) g.rotateX(p.rx * GRAUS);
  if (p.rz) g.rotateZ(p.rz * GRAUS);
  if (p.ry) g.rotateY(p.ry * GRAUS);
  g.translate(p.x, p.y + a / 2, p.z);
  return pintada(g, new THREE.Color(p.cor), ...RUG[p.mat ?? "mate"]!);
}

/** Alisa as normais entre faces que se dobram pouco (as tampas ficam vivas, os lados redondos). */
function suavizar(g: THREE.BufferGeometry, cosMin: number) {
  const pos = g.getAttribute("position"), nor = g.getAttribute("normal"), mapa = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const l = mapa.get(k); if (l) l.push(i); else mapa.set(k, [i]);
  }
  const orig = Float32Array.from(nor.array as ArrayLike<number>), n = (i: number) => [orig[i * 3]!, orig[i * 3 + 1]!, orig[i * 3 + 2]!] as const;
  mapa.forEach((l) => {
    for (const i of l) {
      const a = n(i); let x = 0, y = 0, z = 0;
      for (const j of l) { const b = n(j); if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > cosMin) { x += b[0]; y += b[1]; z += b[2]; } }
      const m = Math.hypot(x, y, z) || 1; nor.setXYZ(i, x / m, y / m, z / m);
    }
  });
}

/** A geometria de um modelo de peças, já com a variante de cor. */
function dePecas(m: ModeloC, cor: IdCorObjeto | null): THREE.BufferGeometry {
  const nova = corDaVariante(cor), principal = nova ? corPrincipal(m) : null;
  const gs = m.pecas.map((p) => geometriaDaPeca(principal && (!p.mat || p.mat === "mate") && p.cor.toLowerCase() === principal ? { ...p, cor: nova! } : p));
  const g = gs.length ? mergeGeometries(gs, false) : new THREE.BoxGeometry(0.01, 0.01, 0.01);
  gs.forEach((x) => x.dispose());
  return g;
}

// ---------------------------------------------------------------------------------------------------------------- ficheiros

const carregador = new GLTFLoader();
export const carregadorGlb = () => carregador;
// as texturas embutidas leem-se por <img> (blob: em img-src) e não por fetch, que a CSP de produção não deixa
carregador.register((parser) => {
  const p = parser as unknown as { textureLoader: THREE.Loader; options: { manager: THREE.LoadingManager; crossOrigin: string } };
  const t = new THREE.TextureLoader(p.options.manager);
  t.setCrossOrigin(p.options.crossOrigin);
  p.textureLoader = t;
  return { name: "bmg_textura_por_imagem" };
});
interface Ficheiro { geo: THREE.BufferGeometry; mapa: THREE.Texture | null; principal: THREE.Color | null }
const ficheiros = new Map<string, Promise<Ficheiro>>();

const matizada = new THREE.Color(), hsl = { h: 0, s: 0, l: 0 };
/** As cores lisas do conjunto de mobília, levadas para a paleta da maquete (menos cruas, mais quentes). */
function daPaleta(c: THREE.Color): THREE.Color {
  matizada.copy(c).getHSL(hsl);
  if (hsl.s > 0.05) matizada.setHSL(hsl.h, hsl.s * 0.82, Math.min(0.9, hsl.l * 0.96 + 0.02));
  else matizada.lerp(new THREE.Color("#F3EBDD"), 0.12);
  return matizada.clone();
}

function lerFicheiro(m: ModeloGlb): Promise<Ficheiro> {
  const ja = ficheiros.get(m.ficheiro);
  if (ja) return ja;
  const p = carregador.loadAsync(m.ficheiro).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const gs: THREE.BufferGeometry[] = []; let mapa: THREE.Texture | null = null;
    const area = new Map<string, { c: THREE.Color; s: number }>();
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    scene.traverse((o) => {
      const malha = o as THREE.Mesh;
      if (!malha.isMesh) return;
      const mats = (Array.isArray(malha.material) ? malha.material : [malha.material]) as THREE.MeshStandardMaterial[];
      const base = malha.geometry.index ? malha.geometry.toNonIndexed() : malha.geometry.clone();
      base.applyMatrix4(malha.matrixWorld);
      const grupos = base.groups.length ? base.groups : [{ start: 0, count: base.getAttribute("position").count, materialIndex: 0 }];
      const textura = mats[0]?.map ?? mats[0]?.emissiveMap ?? null;
      if (textura) mapa = textura;
      const q = base.getAttribute("position").count, cor = new Float32Array(q * 3), mat = new Float32Array(q * 3), pos = base.getAttribute("position");
      for (const gr of grupos) {
        const c = textura ? new THREE.Color(1, 1, 1) : daPaleta(mats[gr.materialIndex ?? 0]?.color ?? new THREE.Color("#DDD"));
        let s = 0;
        for (let i = gr.start; i < gr.start + gr.count && i < q; i++) { cor.set([c.r, c.g, c.b], i * 3); mat.set([0.72, 0, 1], i * 3); }
        for (let i = gr.start; i + 2 < gr.start + gr.count && i + 2 < q; i += 3) { A.fromBufferAttribute(pos, i); B.fromBufferAttribute(pos, i + 1).sub(A); C.fromBufferAttribute(pos, i + 2).sub(A); s += B.cross(C).length(); }
        const k = c.getHexString(), v = area.get(k); if (v) v.s += s; else area.set(k, { c, s });
      }
      for (const k of Object.keys(base.attributes)) if (k !== "position" && k !== "normal" && !(k === "uv" && textura)) base.deleteAttribute(k);
      if (!textura) base.computeVertexNormals();
      base.setAttribute("color", new THREE.BufferAttribute(cor, 3)); base.setAttribute("aMat", new THREE.BufferAttribute(mat, 3));
      base.clearGroups(); base.morphAttributes = {};
      gs.push(base);
    });
    const geo = mergeGeometries(gs, false);
    if (!geo) throw new Error(`o modelo ${m.id} não tem malhas que se possam juntar`);
    const maior = [...area.values()].sort((a, b) => b.s - a.s)[0]?.c ?? null;
    return { geo, mapa, principal: maior };
  });
  ficheiros.set(m.ficheiro, p);
  p.catch(() => ficheiros.delete(m.ficheiro)); // a próxima vez volta a tentar
  return p;
}

function deFicheiro(f: Ficheiro, m: ModeloGlb, escala: number, elev: number, cor: string | undefined, estica?: readonly [number, number, number]): THREE.BufferGeometry {
  const g = f.geo.clone();
  g.translate(-m.cx, -m.y0, -m.cz);
  g.scale(m.escala * escala, m.escala * escala, m.escala * escala);
  g.rotateY(m.rotY * GRAUS);
  if (estica) { g.scale(...estica); g.computeVertexNormals(); }
  g.translate(0, elev, 0);
  const nova = cor;
  if (nova && f.principal) {
    const c = g.getAttribute("color"), n = new THREE.Color(nova), p = f.principal;
    if (f.mapa) n.lerp(new THREE.Color(1, 1, 1), 0.3);
    for (let i = 0; i < c.count; i++) if (f.mapa || (Math.abs(c.getX(i) - p.r) < 0.002 && Math.abs(c.getY(i) - p.g) < 0.002 && Math.abs(c.getZ(i) - p.b) < 0.002)) c.setXYZ(i, n.r, n.g, n.b);
  }
  return g;
}

// ---------------------------------------------------------------------------------------------------------------- a estante

export interface PecaPronta { geo: THREE.BufferGeometry; mapa: THREE.Texture | null; reserva: boolean }

/** Guarda as geometrias já feitas. `ver` devolve logo o que houver (uma reserva simples) e avisa quando o ficheiro chega. */
export class Estante {
  private feitas = new Map<string, PecaPronta>();
  private aCaminho = new Set<string>();
  private falhou = new Set<string>();
  constructor(private aoChegar: (chave: string) => void) {}

  static chave = (modelo: string, cor?: IdCorObjeto | null) => `${modelo}|${cor ?? ""}`;

  ver(modelo: string, cor: IdCorObjeto | null = null): PecaPronta {
    const k = Estante.chave(modelo, cor), ja = this.feitas.get(k);
    if (ja && (!ja.reserva || this.aCaminho.has(k) || this.falhou.has(k))) return ja;
    const m = modeloPorId(modelo), g = m?.glb ? modeloGlbPorId(m.glb) : undefined;
    const pronta: PecaPronta = ja ?? { geo: m ? dePecas(m, cor) : caixaPintada(0.6, 0.6, 0.6, "#C9BFAE"), mapa: null, reserva: !!g };
    this.feitas.set(k, pronta);
    if (m && g) {
      this.aCaminho.add(k);
      lerFicheiro(g).then(
        (f) => { this.aCaminho.delete(k); pronta.geo.dispose(); this.feitas.set(k, { geo: deFicheiro(f, g, m.escalaGlb ?? 1, m.elev ?? 0, corDaVariante(cor) ?? m.corGlb, m.esticaGlb), mapa: f.mapa, reserva: false }); this.aoChegar(k); },
        (e: unknown) => { this.aCaminho.delete(k); this.falhou.add(k); console.warn("BMG 3D: um modelo não carregou; fica a forma simples.", modelo, e instanceof Error ? e.message : e); },
      );
    }
    return pronta;
  }
  get aEspera() { return this.aCaminho.size; }
  largar() { this.feitas.forEach((p) => p.geo.dispose()); this.feitas.clear(); }
}

export function caixaPintada(l: number, a: number, p: number, cor: string, x = 0, y = 0, z = 0, rug = 0.8, brilho = 0): THREE.BufferGeometry {
  const g = caixaMacia(l, a, p); g.translate(x, y + a / 2, z);
  return pintada(g, new THREE.Color(cor), rug, brilho);
}
export { pintada };
export const juntar = (gs: THREE.BufferGeometry[]): THREE.BufferGeometry => { const g = mergeGeometries(gs, false); gs.forEach((x) => x.dispose()); return g; };
